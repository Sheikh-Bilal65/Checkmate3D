import { api, db, EndpointError } from 'sdk';
import { and, desc, eq, gte, ne, or, sql } from 'sdk/db';
import { arcadeDuels, players } from '../schema.js';
import { deriveCrashMultiplier, deriveMinePositions, deriveSequence, randomHex, sha256Hex } from '../lib/fairness.js';
import { buildMiniAppDeepLink, getBotUsername } from '../lib/config.js';
import {
  applyVipXpBonus,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

const GAME_TYPES = ['mines', 'orbit', 'pulse'];

async function settleDuelIfReady(duel) {
  if (duel.creatorScore < 0 || duel.challengerScore < 0 || duel.status === 'finished') {
    return duel;
  }

  let winnerId = 0; // 0 = tie -> refund both
  if (duel.gameType === 'pulse' && duel.configJson?.subMode === 'sprint') {
    // Lower ms is better unless missed (score >= 9999)
    if (duel.creatorScore < duel.challengerScore) winnerId = duel.creatorId;
    else if (duel.challengerScore < duel.creatorScore) winnerId = duel.challengerId;
  } else {
    if (duel.creatorScore > duel.challengerScore) winnerId = duel.creatorId;
    else if (duel.challengerScore > duel.creatorScore) winnerId = duel.challengerId;
  }

  const finished = await db.update(arcadeDuels)
    .set({
      status: 'finished',
      winnerId,
      version: sql`${arcadeDuels.version} + 1`,
    })
    .where(and(eq(arcadeDuels.duelId, duel.duelId), ne(arcadeDuels.status, 'finished')))
    .returning()
    .run();

  if (!finished.rows?.length) return duel;

  const pot = duel.wager * 2;
  if (winnerId === 0) {
    // Exact tie: refund wagers + tiny XP
    await Promise.all([
      db.update(players).set({ coins: sql`${players.coins} + ${duel.wager}`, totalXp: sql`${players.totalXp} + 10` }).where(eq(players.userId, duel.creatorId)).run(),
      db.update(players).set({ coins: sql`${players.coins} + ${duel.wager}`, totalXp: sql`${players.totalXp} + 10` }).where(eq(players.userId, duel.challengerId)).run(),
    ]);
  } else {
    const loserId = winnerId === duel.creatorId ? duel.challengerId : duel.creatorId;
    const winnerRow = await db.select().from(players).where(eq(players.userId, winnerId)).get();
    const winXp = applyVipXpBonus(winnerRow, 35);
    await Promise.all([
      db.update(players)
        .set({ coins: sql`${players.coins} + ${pot}`, totalXp: sql`${players.totalXp} + ${winXp}` })
        .where(eq(players.userId, winnerId))
        .run(),
      db.update(players)
        .set({ totalXp: sql`${players.totalXp} + 5` })
        .where(eq(players.userId, loserId))
        .run(),
    ]);
  }

  try {
    const msg = winnerId === 0
      ? `Online ${duel.gameType.toUpperCase()} Duel ended in a tie! Wagers returned.`
      : `${winnerId === duel.creatorId ? duel.creatorName : duel.challengerName} won the ${duel.gameType.toUpperCase()} Duel (${pot} Coins)!`;
    await Promise.allSettled([
      api.sendMessage({ chat_id: duel.creatorId, text: msg }),
      api.sendMessage({ chat_id: duel.challengerId, text: msg }),
    ]);
  } catch {
    // Non-fatal
  }

  return finished.rows[0];
}

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const displayName = extractDisplayName(ctx?.initData?.user);
  const player = await getOrCreatePlayer(userId, displayName);
  const action = typeof input?.action === 'string' ? input.action : '';

  if (action === 'lobby') {
    const gameType = GAME_TYPES.includes(input?.gameType) ? input.gameType : 'mines';
    const [openSeats, mineList] = await Promise.all([
      db.select()
        .from(arcadeDuels)
        .where(and(eq(arcadeDuels.gameType, gameType), eq(arcadeDuels.status, 'waiting'), ne(arcadeDuels.creatorId, userId)))
        .orderBy(desc(arcadeDuels.createdAt))
        .limit(10)
        .all(),
      db.select()
        .from(arcadeDuels)
        .where(and(eq(arcadeDuels.gameType, gameType), or(eq(arcadeDuels.creatorId, userId), eq(arcadeDuels.challengerId, userId))))
        .orderBy(desc(arcadeDuels.createdAt))
        .limit(10)
        .all(),
    ]);
    return { openDuels: openSeats, myDuels: mineList };
  }

  if (action === 'create') {
    const gameType = GAME_TYPES.includes(input?.gameType) ? input.gameType : 'mines';
    const wager = Number.parseInt(String(input?.wager ?? 50), 10);
    if (!Number.isSafeInteger(wager) || wager < 25 || wager > 5000) {
      throw new EndpointError('Duel stake must be between 25 and 5,000 Coins.', { code: 'INVALID_WAGER' });
    }

    const deducted = await db.update(players)
      .set({ coins: sql`${players.coins} - ${wager}` })
      .where(and(eq(players.userId, userId), gte(players.coins, wager)))
      .returning()
      .run();

    if (!deducted.rows?.length) {
      throw new EndpointError('Not enough Coins for this duel stake.', { code: 'NO_COINS' });
    }

    const seed = randomHex(24);
    const serverSeedHash = await sha256Hex(seed);
    let configJson = {};
    if (gameType === 'mines') {
      const mineCount = [5, 7, 9].includes(Number(input?.mineCount)) ? Number(input.mineCount) : 5;
      const mines = await deriveMinePositions(seed, 'duel_mines', mineCount);
      configJson = { mineCount, minePositions: mines };
    } else if (gameType === 'orbit') {
      const crashPoint = await deriveCrashMultiplier(seed, 'duel_orbit', Math.floor(Math.random() * 90000) + 10000);
      configJson = { crashMultiplier: crashPoint };
    } else {
      const seq = await deriveSequence(seed, 25);
      configJson = { subMode: input?.subMode === 'sprint' ? 'sprint' : 'sequence', sequence: seq };
    }

    const duelId = `d_${Date.now()}_${randomHex(4)}`;
    const inserted = await db.insert(arcadeDuels)
      .values({
        duelId,
        gameType,
        seed,
        serverSeedHash,
        configJson,
        creatorId: userId,
        creatorName: player.displayName || displayName,
        challengerId: 0,
        challengerName: 'Open Seat',
        wager,
        creatorScore: -1,
        challengerScore: -1,
        winnerId: 0,
        status: 'waiting',
        version: 0,
        createdAt: Math.floor(Date.now() / 1000),
      })
      .returning()
      .run();

    const botUsername = await getBotUsername();
    return {
      duel: inserted.rows?.[0],
      inviteLink: buildMiniAppDeepLink(botUsername, `${gameType}_${duelId}`),
      profile: publicProfile(deducted.rows[0]),
    };
  }

  if (action === 'join') {
    const duelId = typeof input?.duelId === 'string' ? input.duelId.trim() : '';
    const duel = await db.select().from(arcadeDuels).where(eq(arcadeDuels.duelId, duelId)).get();
    if (!duel) throw new EndpointError('Duel not found.', { code: 'NOT_FOUND' });
    if (duel.creatorId === userId || duel.challengerId === userId) {
      return { duel, profile: publicProfile(player) };
    }
    if (duel.status !== 'waiting' || duel.challengerId !== 0) {
      throw new EndpointError('This duel seat is already filled.', { code: 'SEAT_TAKEN' });
    }

    const deducted = await db.update(players)
      .set({ coins: sql`${players.coins} - ${duel.wager}` })
      .where(and(eq(players.userId, userId), gte(players.coins, duel.wager)))
      .returning()
      .run();
    if (!deducted.rows?.length) {
      throw new EndpointError(`Need ${duel.wager} Coins to join this duel.`, { code: 'NO_COINS' });
    }

    const updated = await db.update(arcadeDuels)
      .set({
        challengerId: userId,
        challengerName: player.displayName || displayName,
        status: 'active',
        version: sql`${arcadeDuels.version} + 1`,
      })
      .where(and(eq(arcadeDuels.duelId, duelId), eq(arcadeDuels.challengerId, 0)))
      .returning()
      .run();

    if (!updated.rows?.length) {
      // Refund if race
      await db.update(players).set({ coins: sql`${players.coins} + ${duel.wager}` }).where(eq(players.userId, userId)).run();
      throw new EndpointError('Duel joined concurrently.', { code: 'CONFLICT' });
    }

    return { duel: updated.rows[0], profile: publicProfile(deducted.rows[0]) };
  }

  if (action === 'submit') {
    const duelId = typeof input?.duelId === 'string' ? input.duelId.trim() : '';
    const score = Math.max(0, Number(input?.score ?? 0));
    const duel = await db.select().from(arcadeDuels).where(eq(arcadeDuels.duelId, duelId)).get();
    if (!duel) throw new EndpointError('Duel not found.', { code: 'NOT_FOUND' });
    if (duel.creatorId !== userId && duel.challengerId !== userId) {
      throw new EndpointError('You are not a participant in this duel.', { code: 'FORBIDDEN' });
    }

    const isCreator = duel.creatorId === userId;
    if (isCreator && duel.creatorScore >= 0) return { duel };
    if (!isCreator && duel.challengerScore >= 0) return { duel };

    const patch = isCreator
      ? { creatorScore: score, version: sql`${arcadeDuels.version} + 1` }
      : { challengerScore: score, version: sql`${arcadeDuels.version} + 1` };

    const updated = await db.update(arcadeDuels)
      .set(patch)
      .where(eq(arcadeDuels.duelId, duelId))
      .returning()
      .run();

    const settled = await settleDuelIfReady(updated.rows?.[0] || duel);
    const freshPlayer = await grantRankUnlocksIfEligible(await getOrCreatePlayer(userId));
    return { duel: settled, profile: publicProfile(freshPlayer) };
  }

  throw new EndpointError('Unknown duel action.', { code: 'BAD_ACTION' });
}
