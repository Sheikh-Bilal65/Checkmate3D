// P1 weekly tournament endpoint: status, register, claimPrize.
//
// Points are server-computed from settled PvP results (see
// tgcloud/lib/tournaments.js) — no client score is ever read. Prizes are
// cosmetic items + coins only, claimed once per tournament via the
// rewardLedger (`tourney_<weekId>_prize`) after the week ends.
import { db, EndpointError } from 'sdk';
import { eq, sql } from 'sdk/db';
import { players } from '../schema.js';
import { findUnlockableByItemId } from '../lib/catalog.js';
import { checkRateLimit } from '../lib/rateLimit.js';
import {
  currentTournamentWeek,
  getEntry,
  getOrCreateTournament,
  getStandings,
  prizeForRank,
  registerEntry,
} from '../lib/tournaments.js';
import {
  claimRewardLedger,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  normalizeUnlocked,
  publicProfile,
  telegramUserId,
  utcDay,
} from '../lib/profile.js';

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  await checkRateLimit(userId, 'tournamentAction', { limit: 30, windowSec: 60 });
  const player = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  const action = typeof input?.action === 'string' ? input.action : 'status';
  const today = utcDay();

  const tournament = await getOrCreateTournament();
  const { weekId, endsAt } = currentTournamentWeek();
  const nowSec = Math.floor(Date.now() / 1000);
  const ended = nowSec >= endsAt;

  if (action === 'status') {
    const standings = await getStandings(tournament.tournamentId, 15);
    const entry = await getEntry(tournament.tournamentId, userId);
    const myRank = entry ? standings.findIndex((s) => s.userId === userId) + 1 : 0;
    return {
      tournament: {
        tournamentId: tournament.tournamentId,
        weekId,
        startsAt: tournament.startsAt,
        endsAt,
        ended,
        secondsRemaining: Math.max(0, endsAt - nowSec),
      },
      standings,
      myEntry: entry ? { ...entry, rank: myRank || null } : null,
      myRank: myRank || null,
      profile: publicProfile(player, today),
    };
  }

  if (action === 'register') {
    if (ended) throw new EndpointError('This week\'s tournament has ended — the next one starts Monday.', { code: 'TOURNAMENT_ENDED' });
    const entry = await registerEntry(tournament.tournamentId, userId);
    return { ok: true, entry, profile: publicProfile(player, today) };
  }

  if (action === 'claimPrize') {
    if (!ended) {
      throw new EndpointError('Prizes unlock when the week ends (Monday 00:00 UTC).', { code: 'TOURNAMENT_ACTIVE' });
    }
    const standings = await getStandings(tournament.tournamentId, 10);
    const rank = standings.findIndex((s) => s.userId === userId) + 1;
    if (!rank) throw new EndpointError('You did not finish in the Top 10 this week.', { code: 'NO_PRIZE' });
    const prize = prizeForRank(rank);
    if (!prize) throw new EndpointError('No prize for this rank.', { code: 'NO_PRIZE' });
    if (!(await claimRewardLedger(userId, `tourney_${weekId}_prize`))) {
      throw new EndpointError('Tournament prize already claimed.', { code: 'ALREADY_CLAIMED' });
    }
    let row = player;
    if (prize.itemIds?.length) {
      const unlocked = normalizeUnlocked(row.unlockedItems);
      const patch = { coins: sql`${players.coins} + ${prize.coins}` };
      for (const itemId of prize.itemIds) {
        const item = findUnlockableByItemId(itemId);
        if (!item) continue;
        if (!unlocked.includes(itemId)) unlocked.push(itemId);
        if (item.equipSlot) patch[item.equipSlot] = itemId;
      }
      patch.unlockedItems = unlocked;
      if (rank === 1) patch.tournamentWins = sql`${players.tournamentWins} + 1`;
      const updated = await db.update(players).set(patch).where(eq(players.userId, userId)).returning().run();
      row = updated.rows?.[0] || row;
    } else {
      const updated = await db.update(players)
        .set({ coins: sql`${players.coins} + ${prize.coins}` })
        .where(eq(players.userId, userId))
        .returning()
        .run();
      row = updated.rows?.[0] || row;
    }
    const finalRow = await grantRankUnlocksIfEligible(row);
    return {
      ok: true,
      rank,
      prize,
      profile: publicProfile(finalRow, today),
    };
  }

  throw new EndpointError('Unknown tournament action.', { code: 'BAD_ACTION' });
}
