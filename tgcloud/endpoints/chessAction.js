import { api, db, EndpointError } from 'sdk';
import { and, desc, eq, gt, gte, lt, ne, or, sql } from 'sdk/db';
import { aiGames, chessMatches, players, puzzleSessions, rushSessions } from '../schema.js';
import {
  CHESS_VARIANTS,
  INITIAL_FEN,
  initialFenForVariant,
  validateAndApplyMove,
} from '../lib/chessRules.js';
import { buildMiniAppDeepLink, getBotUsername } from '../lib/config.js';
import { randomHex } from '../lib/fairness.js';
import { clampPuzzleRating, findPuzzle, getDailyPuzzle, getRushPuzzles, puzzleForRating } from '../lib/puzzles.js';
import { checkGameStartLimit, checkRateLimit } from '../lib/rateLimit.js';
import { awardSeasonXp } from '../lib/seasons.js';
import { recordTournamentResult } from '../lib/tournaments.js';
import {
  claimRewardLedger,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  normalizeJsonArray,
  normalizeQuestStats,
  publicProfile,
  telegramUserId,
  utcDay,
} from '../lib/profile.js';

const TIME_CONTROLS = {
  untimed: { sec: 0, inc: 0 },
  bullet: { sec: 60, inc: 0 },
  blitz: { sec: 180, inc: 2 },
  rapid: { sec: 600, inc: 0 },
};

// PvP economy + anti-farming policy (documented in docs/SECURITY_AND_REVENUE.md):
// - Every PvP match costs a 25-coin entry per player, deducted at creation
//   (creator) / join (joiner) and refunded only if the match never starts
//   (waiting expiry / waiting abort). Winner +120 coins, loser +15, draw
//   +45 — those payouts are net of the stake (the stake itself is not
//   returned on top of them).
// - quickMatch only joins an open seat within +/-200 Elo of the player.
// - At most 3 rewarded games per opponent per UTC day: the 4th+ game vs the
//   same opponent still updates Elo but pays 0 coins / 0 XP.
// - Waiting matches older than 24h are aborted (creator's stake refunded
//   once); active matches idle for 7 days are aborted with no payout.
const PVP_ENTRY_STAKE = 25;
const PVP_ELO_BAND = 200;
const PVP_MAX_REWARDED_PER_OPPONENT_PER_DAY = 3;
const PVP_WAITING_EXPIRY_SEC = 24 * 60 * 60;
const PVP_ACTIVE_IDLE_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

// AI ladder (matches frontend BOT_ROSTER order). A bot may only be started
// once every earlier bot is in player.defeatedBots; replaying a defeated
// bot is always allowed.
const BOT_ORDER = [
  'bot_rookie',
  'bot_club',
  'bot_blitz_viper',
  'bot_tactician',
  'bot_warden',
  'bot_master',
  'bot_grandmaster',
  'bot_crown_boss',
];

const BOT_TIER = {
  bot_rookie: { xp: 10, coins: 25 },
  bot_club: { xp: 18, coins: 45 },
  bot_blitz_viper: { xp: 24, coins: 65 },
  bot_tactician: { xp: 30, coins: 85 },
  bot_warden: { xp: 40, coins: 110 },
  bot_master: { xp: 52, coins: 145 },
  bot_grandmaster: { xp: 65, coins: 185 },
  bot_crown_boss: { xp: 85, coins: 240 },
};

// Accept a UCI string ('h5f7', 'f7e8q') or a {from, to, promotion?} object.
function parseUciMove(move) {
  if (typeof move === 'string') {
    const m = move.trim().toLowerCase();
    if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)) {
      return { from: m.slice(0, 2), to: m.slice(2, 4), promotion: m.slice(4) || undefined };
    }
    return null;
  }
  if (move && typeof move === 'object') {
    const from = typeof move.from === 'string' ? move.from.toLowerCase() : '';
    const to = typeof move.to === 'string' ? move.to.toLowerCase() : '';
    if (/^[a-h][1-8]$/.test(from) && /^[a-h][1-8]$/.test(to)) {
      const promotion = typeof move.promotion === 'string' && /^[qrbn]$/.test(move.promotion.toLowerCase())
        ? move.promotion.toLowerCase()
        : undefined;
      return { from, to, promotion };
    }
  }
  return null;
}

function uciOf(move) {
  return `${move.from}${move.to}${move.promotion || ''}`;
}

// Replay a stored move list from startFen with the server rules validator.
// Returns { ok, fen, isGameOver, winner, endReason, moveCount } or
// { ok: false, error } on the first illegal move. This is what makes an AI
// result trustworthy: the reward path never trusts a client-supplied
// outcome or move count, only this replay.
function replayAiMoves(startFen, moves, variant) {
  let fen = startFen;
  const historyFens = [startFen];
  let last = null;
  for (const stored of moves || []) {
    const move = parseUciMove(stored);
    if (!move) return { ok: false, error: 'Stored transcript contains an invalid move.' };
    const applied = validateAndApplyMove(fen, move, historyFens, { variant });
    if (!applied.ok) return { ok: false, error: 'Stored transcript contains an illegal move.' };
    fen = applied.fen;
    historyFens.push(fen);
    last = applied;
  }
  return {
    ok: true,
    fen,
    isGameOver: Boolean(last?.isGameOver),
    winner: last?.winner || '',
    endReason: last?.endReason || '',
    moveCount: (moves || []).length,
  };
}

function computeEloDelta(ratingA, ratingB, scoreA, k = 32) {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  return Math.round(k * (scoreA - expectedA));
}

// Settle a PvP match atomically. This is the SOLE finisher: callers must
// NOT pre-finish the match (no status='finished' update of their own) —
// they pass the still-active match and use the returned { settled, match }.
// The guarded UPDATE (matchId + version + status not already finished /
// aborted) flips exactly one caller to 'finished'; Elo/coins/XP are
// credited ONLY if that update affected 1 row, so a timeout, a resignation
// and a game-over move racing each other can pay out at most once. The sdk
// has no transactions, so this conditional update is the atomicity
// mechanism. Returns { settled: boolean, match }.
// XP here is the base value — no VIP multiplier (VIP is cosmetic-only).
async function applyPvpMatchResult(match, winner, endReason) {
  if (!match?.matchId || !match.whiteId || !match.blackId || match.whiteId === match.blackId) {
    return { settled: false, match };
  }
  if (match.status === 'finished' || match.status === 'aborted') {
    return { settled: false, match };
  }

  // Anti-farming: count finished matches TODAY (UTC) between these two
  // players BEFORE this match finishes — 3 prior finished matches means
  // this is the 4th+ vs the same opponent today, so it still updates Elo
  // but pays 0 coins / 0 XP. (A race between two simultaneous finishes
  // can miscount by one; accepted — the ledger/conditional-update guards
  // are the hard guarantees, this cap is abuse friction.)
  const todayStartSec = Math.floor(Date.parse(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`) / 1000);
  let priorFinishedToday = 0;
  try {
    const prior = await db.select()
      .from(chessMatches)
      .where(and(
        gte(chessMatches.createdAt, todayStartSec),
        eq(chessMatches.status, 'finished'),
        or(
          and(eq(chessMatches.whiteId, match.whiteId), eq(chessMatches.blackId, match.blackId)),
          and(eq(chessMatches.whiteId, match.blackId), eq(chessMatches.blackId, match.whiteId)),
        ),
      ))
      .all();
    priorFinishedToday = prior.length;
  } catch {
    priorFinishedToday = 0;
  }
  const farmingCapped = priorFinishedToday >= PVP_MAX_REWARDED_PER_OPPONENT_PER_DAY;

  // The loser's clock reads 0 on a timeout finish; otherwise keep the
  // clocks from the match row passed in.
  const finishPatch = {
    status: 'finished',
    winner: winner === 'draw' ? 'draw' : winner,
    endReason,
    version: sql`${chessMatches.version} + 1`,
  };
  if (endReason === 'timeout') {
    if (winner === 'w') finishPatch.blackTimeMs = 0;
    else if (winner === 'b') finishPatch.whiteTimeMs = 0;
  }
  const finished = await db.update(chessMatches)
    .set(finishPatch)
    .where(and(
      eq(chessMatches.matchId, match.matchId),
      eq(chessMatches.version, match.version),
      ne(chessMatches.status, 'finished'),
      ne(chessMatches.status, 'aborted'),
    ))
    .returning()
    .run();
  if (!finished.rows?.length) {
    const fresh = await db.select().from(chessMatches).where(eq(chessMatches.matchId, match.matchId)).get();
    return { settled: false, match: fresh || match };
  }
  const finalMatch = finished.rows[0];

  const [whitePlayer, blackPlayer] = await Promise.all([
    db.select().from(players).where(eq(players.userId, match.whiteId)).get(),
    db.select().from(players).where(eq(players.userId, match.blackId)).get(),
  ]);
  if (!whitePlayer || !blackPlayer) return { settled: true, match: finalMatch };

  const whiteScore = winner === 'w' ? 1 : winner === 'b' ? 0 : 0.5;
  const deltaW = computeEloDelta(whitePlayer.chessElo, blackPlayer.chessElo, whiteScore);
  const deltaB = -deltaW;

  // Payouts are net of the 25-coin entry stake (stake is not returned on
  // top). Farming-capped (4th+ vs same opponent today): Elo only, 0/0.
  const whiteCoins = farmingCapped ? 0 : winner === 'w' ? 120 : winner === 'draw' ? 45 : 15;
  const blackCoins = farmingCapped ? 0 : winner === 'b' ? 120 : winner === 'draw' ? 45 : 15;
  const whiteXp = farmingCapped ? 0 : winner === 'w' ? 45 : 15;
  const blackXp = farmingCapped ? 0 : winner === 'b' ? 45 : 15;

  await Promise.all([
    db.update(players)
      .set({
        chessElo: Math.max(400, whitePlayer.chessElo + deltaW),
        chessWins: sql`${players.chessWins} + ${winner === 'w' ? 1 : 0}`,
        chessLosses: sql`${players.chessLosses} + ${winner === 'b' ? 1 : 0}`,
        chessDraws: sql`${players.chessDraws} + ${winner === 'draw' ? 1 : 0}`,
        coins: sql`${players.coins} + ${whiteCoins}`,
        totalXp: sql`${players.totalXp} + ${whiteXp}`,
      })
      .where(eq(players.userId, match.whiteId))
      .run(),
    db.update(players)
      .set({
        chessElo: Math.max(400, blackPlayer.chessElo + deltaB),
        chessWins: sql`${players.chessWins} + ${winner === 'b' ? 1 : 0}`,
        chessLosses: sql`${players.chessLosses} + ${winner === 'w' ? 1 : 0}`,
        chessDraws: sql`${players.chessDraws} + ${winner === 'draw' ? 1 : 0}`,
        coins: sql`${players.coins} + ${blackCoins}`,
        totalXp: sql`${players.totalXp} + ${blackXp}`,
      })
      .where(eq(players.userId, match.blackId))
      .run(),
  ]);

  // P1: weekly tournament points (server-settled only) + season XP for
  // both players. Best-effort — a tournament/season failure must never
  // break a PvP settle that already paid out.
  try { await recordTournamentResult(match.whiteId, match.blackId, winner); } catch {}
  await awardSeasonXp(match.whiteId, whiteXp);
  await awardSeasonXp(match.blackId, blackXp);

  // Best-effort game finished notice to both players
  try {
    const label =
      winner === 'draw'
        ? `Draw by ${endReason.replace(/_/g, ' ')}`
        : `${winner === 'w' ? match.whiteName : match.blackName} won by ${endReason.replace(/_/g, ' ')}`;
    await Promise.allSettled([
      api.sendMessage({ chat_id: match.whiteId, text: `Checkmate3D Chess match finished: ${label}.` }),
      api.sendMessage({ chat_id: match.blackId, text: `Checkmate3D Chess match finished: ${label}.` }),
    ]);
  } catch {
    // Non-fatal if bot chat is blocked
  }

  return { settled: true, match: finalMatch };
}

// PvP entry stake (25 coins). Deduct with a guarded UPDATE (coins >= 25);
// throws NO_COINS when the player cannot afford it. Callers refund on a
// race failure (join/create lost) — see quickMatch / join below.
async function deductPvpStake(userId) {
  const deducted = await db.update(players)
    .set({ coins: sql`${players.coins} - ${PVP_ENTRY_STAKE}` })
    .where(and(eq(players.userId, userId), gte(players.coins, PVP_ENTRY_STAKE)))
    .returning()
    .run();
  if (!deducted.rows?.length) {
    throw new EndpointError(`PvP entry costs ${PVP_ENTRY_STAKE} Arcade Coins — you do not have enough.`, { code: 'NO_COINS' });
  }
}

// Refund a match's stake at most once: the rewardLedger row
// 'pvp_stake_refund_<matchId>' is the second guard (mirrors arenaDuel's
// duel_refund), so a crash between the abort transition and the refund
// cannot double-pay. Used for waiting-match expiry / waiting abort only —
// active matches aborted for idleness pay nothing.
async function refundPvpStakeOnce(match) {
  if (!match?.matchId || !match.whiteId) return;
  if (await claimRewardLedger(match.whiteId, `pvp_stake_refund_${match.matchId}`)) {
    await db.update(players)
      .set({ coins: sql`${players.coins} + ${PVP_ENTRY_STAKE}` })
      .where(eq(players.userId, match.whiteId))
      .run();
  }
}

// Server expiry, run best-effort at the start of 'list'/'lobby' and 'get':
// - 'waiting' matches older than 24h become 'aborted' and the creator's
//   25-coin stake is refunded once (guarded by the status flip + ledger).
// - 'active' matches with no move in 7 days become 'aborted' with no
//   payout (stakes are forfeit) — a stale game never pays out.
async function expireStaleMatches() {
  const nowSec = Math.floor(Date.now() / 1000);
  const nowMs = Date.now();
  try {
    const staleWaiting = await db.select()
      .from(chessMatches)
      .where(and(eq(chessMatches.status, 'waiting'), lt(chessMatches.createdAt, nowSec - PVP_WAITING_EXPIRY_SEC)))
      .limit(20)
      .all();
    for (const m of staleWaiting) {
      const aborted = await db.update(chessMatches)
        .set({ status: 'aborted', endReason: 'expired', version: sql`${chessMatches.version} + 1` })
        .where(and(eq(chessMatches.matchId, m.matchId), eq(chessMatches.status, 'waiting')))
        .returning()
        .run();
      if (aborted.rows?.length) await refundPvpStakeOnce(aborted.rows[0]);
    }
  } catch {
    // Best-effort: expiry must never break list/get.
  }
  try {
    const active = await db.select()
      .from(chessMatches)
      .where(eq(chessMatches.status, 'active'))
      .limit(20)
      .all();
    for (const m of active) {
      const lastActivityMs = Number(m.lastMoveAt || 0) > 0
        ? Number(m.lastMoveAt)
        : Number(m.createdAt || 0) * 1000;
      if (nowMs - lastActivityMs <= PVP_ACTIVE_IDLE_EXPIRY_MS) continue;
      await db.update(chessMatches)
        .set({ status: 'aborted', endReason: 'expired', version: sql`${chessMatches.version} + 1` })
        .where(and(eq(chessMatches.matchId, m.matchId), eq(chessMatches.status, 'active')))
        .run();
    }
  } catch {
    // Best-effort.
  }
}

async function notifyOpponentTurn(match, nextPlayerId, moverName, san) {
  if (!nextPlayerId) return;
  try {
    const botUsername = await getBotUsername();
    const deepLink = buildMiniAppDeepLink(botUsername, `chess_${match.matchId}`);
    const opts = deepLink
      ? { reply_markup: { inline_keyboard: [[{ text: 'Open Board & Reply', url: deepLink }]] } }
      : {};
    await api.sendMessage({
      chat_id: nextPlayerId,
      text: `${moverName} played ${san} in Checkmate3D Chess. It is your turn!`,
      ...opts,
    });
  } catch {
    // User may not have started the bot yet
  }
}

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  // Best-effort (fail-open in the helper): 30 chess actions / minute.
  await checkRateLimit(userId, 'chessAction', { limit: 30, windowSec: 60 });
  const displayName = extractDisplayName(ctx?.initData?.user);
  const player = await getOrCreatePlayer(userId, displayName);
  const action = typeof input?.action === 'string' ? input.action : '';

  if (action === 'list' || action === 'lobby') {
    await expireStaleMatches();
    const [myMatches, openLobby] = await Promise.all([
      db.select()
        .from(chessMatches)
        .where(or(eq(chessMatches.whiteId, userId), eq(chessMatches.blackId, userId)))
        .orderBy(desc(chessMatches.createdAt))
        .limit(12)
        .all(),
      db.select()
        .from(chessMatches)
        .where(and(eq(chessMatches.status, 'waiting'), ne(chessMatches.whiteId, userId), eq(chessMatches.blackId, 0)))
        .orderBy(desc(chessMatches.createdAt))
        .limit(12)
        .all(),
    ]);
    return { matches: myMatches, lobby: openLobby };
  }

  if (action === 'quickMatch') {
    await checkGameStartLimit(userId);
    const tcKey = typeof input?.timeControl === 'string' && TIME_CONTROLS[input.timeControl]
      ? input.timeControl
      : 'blitz';
    const tc = TIME_CONTROLS[tcKey];
    const variant = CHESS_VARIANTS.includes(input?.variant) ? input.variant : 'standard';

    // Elo-banded matching: only join an open seat whose creator is within
    // +/-200 Elo. Seats whose creator row is missing are skipped, and if
    // no seat is in band a new waiting seat is created instead of joining
    // out-of-band (which would let a strong player farm a weak one).
    const openSeats = await db.select()
      .from(chessMatches)
      .where(
        and(
          eq(chessMatches.status, 'waiting'),
          eq(chessMatches.blackId, 0),
          ne(chessMatches.whiteId, userId),
          eq(chessMatches.variant, variant),
          eq(chessMatches.timeControlSec, tc.sec)
        )
      )
      .orderBy(desc(chessMatches.createdAt))
      .limit(12)
      .all();

    // P1 widening Elo band: start at +/-200, widen by +100 every 30s a
    // seat has waited (capped at +/-600), so a player is never instantly
    // matched against a far stronger/weaker opponent, but also never waits
    // forever. The band is computed server-side from the seat's createdAt.
    const nowSec = Math.floor(Date.now() / 1000);
    let openSeat = null;
    let matchedBand = PVP_ELO_BAND;
    for (const seat of openSeats) {
      const creator = await db.select().from(players).where(eq(players.userId, seat.whiteId)).get();
      if (!creator) continue;
      const waitedSec = Math.max(0, nowSec - Number(seat.createdAt || nowSec));
      const band = Math.min(600, PVP_ELO_BAND + Math.floor(waitedSec / 30) * 100);
      if (Math.abs(Number(player.chessElo || 1200) - Number(creator.chessElo || 1200)) <= band) {
        openSeat = seat;
        matchedBand = band;
        break;
      }
    }

    if (openSeat) {
      // Joiner pays the 25-coin entry stake first; if the seat was taken
      // in a race, the stake is refunded and we fall through to creating
      // a new seat (which charges its own creator stake).
      await deductPvpStake(userId);
      const now = Date.now();
      const joined = await db.update(chessMatches)
        .set({
          blackId: userId,
          blackName: player.displayName || displayName,
          status: 'active',
          lastMoveAt: now,
          version: sql`${chessMatches.version} + 1`,
        })
        .where(and(eq(chessMatches.matchId, openSeat.matchId), eq(chessMatches.blackId, 0)))
        .returning()
        .run();

      if (joined.rows?.length) {
        return { match: joined.rows[0], matched: true, eloBand: matchedBand };
      }
      await refundPvpStakeOnce({ matchId: openSeat.matchId, whiteId: userId });
    }

    // Creator pays the 25-coin entry stake before the seat is created.
    await deductPvpStake(userId);
    const startFen = initialFenForVariant(variant);
    const matchId = `m_${randomHex(5)}`;
    const now = Date.now();
    const initialMs = tc.sec * 1000;
    let inserted;
    try {
      inserted = await db.insert(chessMatches)
        .values({
          matchId,
          whiteId: userId,
          blackId: 0,
          whiteName: player.displayName || displayName,
          blackName: 'Searching online…',
          variant,
          initialFen: startFen,
          fen: startFen,
          moves: [],
          turn: 'w',
          whiteChecks: 0,
          blackChecks: 0,
          status: 'waiting',
          winner: '',
          endReason: '',
          timeControlSec: tc.sec,
          incrementSec: tc.inc,
          whiteTimeMs: initialMs,
          blackTimeMs: initialMs,
          lastMoveAt: 0,
          version: 0,
          createdAt: Math.floor(now / 1000),
        })
        .returning()
        .run();
    } catch {
      await db.update(players)
        .set({ coins: sql`${players.coins} + ${PVP_ENTRY_STAKE}` })
        .where(eq(players.userId, userId))
        .run();
      throw new EndpointError('Could not create a PvP match. Your entry stake was refunded.', { code: 'MATCH_CREATE_FAILED' });
    }

    const botUsername = await getBotUsername();
    return {
      match: inserted.rows?.[0],
      matched: false,
      eloBand: PVP_ELO_BAND,
      waitingSeconds: 0,
      inviteLink: buildMiniAppDeepLink(botUsername, `chess_${matchId}`),
    };
  }

  if (action === 'create') {
    await checkGameStartLimit(userId);
    const tcKey = typeof input?.timeControl === 'string' && TIME_CONTROLS[input.timeControl]
      ? input.timeControl
      : 'blitz';
    const tc = TIME_CONTROLS[tcKey];
    const variant = CHESS_VARIANTS.includes(input?.variant) ? input.variant : 'standard';
    const startFen = initialFenForVariant(variant);
    const matchId = `m_${randomHex(5)}`;
    const now = Date.now();
    const initialMs = tc.sec * 1000;

    // Creator pays the 25-coin entry stake before the seat is created.
    await deductPvpStake(userId);
    let inserted;
    try {
      inserted = await db.insert(chessMatches)
        .values({
          matchId,
          whiteId: userId,
          blackId: 0,
          whiteName: displayName,
          blackName: 'Waiting for opponent',
          variant,
          initialFen: startFen,
          fen: startFen,
          moves: [],
          turn: 'w',
          whiteChecks: 0,
          blackChecks: 0,
          status: 'waiting',
          winner: '',
          endReason: '',
          timeControlSec: tc.sec,
          incrementSec: tc.inc,
          whiteTimeMs: initialMs,
          blackTimeMs: initialMs,
          lastMoveAt: 0,
          version: 0,
          createdAt: Math.floor(now / 1000),
        })
        .returning()
        .run();
    } catch {
      await db.update(players)
        .set({ coins: sql`${players.coins} + ${PVP_ENTRY_STAKE}` })
        .where(eq(players.userId, userId))
        .run();
      throw new EndpointError('Could not create a PvP match. Your entry stake was refunded.', { code: 'MATCH_CREATE_FAILED' });
    }

    const botUsername = await getBotUsername();
    return {
      match: inserted.rows?.[0],
      inviteLink: buildMiniAppDeepLink(botUsername, `chess_${matchId}`),
    };
  }

  if (action === 'get' || action === 'join') {
    await expireStaleMatches();
    const matchId = typeof input?.matchId === 'string' ? input.matchId.trim() : '';
    if (!matchId) throw new EndpointError('Missing match ID.', { code: 'BAD_MATCH_ID' });

    const match = await db.select().from(chessMatches).where(eq(chessMatches.matchId, matchId)).get();
    if (!match) throw new EndpointError('Chess match not found.', { code: 'NOT_FOUND' });

    if (
      action === 'join' &&
      match.status === 'waiting' &&
      match.blackId === 0 &&
      match.whiteId !== userId
    ) {
      // Joiner pays the 25-coin entry stake first (direct invite joins
      // are explicit, so no Elo band applies here — only quickMatch is
      // Elo-banded). If the seat was taken in a race, refund the stake.
      await deductPvpStake(userId);
      const now = Date.now();
      const updated = await db.update(chessMatches)
        .set({
          blackId: userId,
          blackName: displayName,
          status: 'active',
          lastMoveAt: now,
          version: sql`${chessMatches.version} + 1`,
        })
        .where(and(eq(chessMatches.matchId, matchId), eq(chessMatches.blackId, 0)))
        .returning()
        .run();

      if (!updated.rows?.length) {
        await refundPvpStakeOnce({ matchId, whiteId: userId });
        return { match };
      }

      const nextMatch = updated.rows?.[0] || match;
      try {
        await api.sendMessage({
          chat_id: match.whiteId,
          text: `${displayName} joined your Checkmate3D Chess duel!`,
        });
      } catch {
        // Ignore chat errors
      }
      return { match: nextMatch };
    }

    return { match };
  }

  if (action === 'move') {
    const matchId = typeof input?.matchId === 'string' ? input.matchId.trim() : '';
    const match = await db.select().from(chessMatches).where(eq(chessMatches.matchId, matchId)).get();
    if (!match) throw new EndpointError('Match not found.', { code: 'NOT_FOUND' });

    const canWhiteOpening = match.status === 'waiting' && match.turn === 'w' && match.moves.length === 0;
    if (match.status !== 'active' && !canWhiteOpening) {
      throw new EndpointError('This match is not active.', { code: 'MATCH_NOT_ACTIVE' });
    }

    const expectedSeatId = match.turn === 'w' ? match.whiteId : match.blackId;
    if (expectedSeatId !== userId) {
      throw new EndpointError('It is not your turn.', { code: 'NOT_YOUR_TURN' });
    }

    const now = Date.now();
    let whiteTimeMs = match.whiteTimeMs;
    let blackTimeMs = match.blackTimeMs;

    if (match.timeControlSec > 0 && match.status === 'active' && match.lastMoveAt > 0) {
      const elapsed = Math.max(0, now - match.lastMoveAt);
      if (match.turn === 'w') {
        whiteTimeMs = Math.max(0, whiteTimeMs - elapsed);
        if (whiteTimeMs === 0) {
          // No pre-finish here: applyPvpMatchResult is the sole finisher
          // (it also zeroes the loser's clock) and settles at most once.
          const result = await applyPvpMatchResult(match, 'b', 'timeout');
          return { match: result.match, timedOut: result.settled };
        }
        whiteTimeMs += match.incrementSec * 1000;
      } else {
        blackTimeMs = Math.max(0, blackTimeMs - elapsed);
        if (blackTimeMs === 0) {
          const result = await applyPvpMatchResult(match, 'w', 'timeout');
          return { match: result.match, timedOut: result.settled };
        }
        blackTimeMs += match.incrementSec * 1000;
      }
    }

    const moves = Array.isArray(match.moves) ? match.moves : [];
    const baseFen = match.initialFen || INITIAL_FEN;
    const historyFens = [baseFen, ...moves.map((m) => m.fenAfter)];
    const matchVariant = CHESS_VARIANTS.includes(match.variant) ? match.variant : 'standard';
    const applied = validateAndApplyMove(match.fen, input?.move, historyFens, {
      variant: matchVariant,
      whiteChecks: match.whiteChecks || 0,
      blackChecks: match.blackChecks || 0,
    });
    if (!applied.ok) {
      throw new EndpointError(applied.error || 'Illegal move.', { code: 'ILLEGAL_MOVE' });
    }

    const nextMoves = [
      ...moves,
      {
        san: applied.san,
        uci: applied.uci,
        fenAfter: applied.fen,
        by: match.turn,
        at: now,
      },
    ];

    // The move update records the new position but does NOT finish the
    // match itself — applyPvpMatchResult below is the sole finisher, so a
    // game-over move can never pay out twice.
    const nextStatus = match.status;
    const updated = await db.update(chessMatches)
      .set({
        fen: applied.fen,
        moves: nextMoves,
        turn: applied.turn,
        whiteChecks: applied.whiteChecks || 0,
        blackChecks: applied.blackChecks || 0,
        status: nextStatus,
        winner: applied.winner,
        endReason: applied.endReason,
        whiteTimeMs,
        blackTimeMs,
        lastMoveAt: now,
        version: sql`${chessMatches.version} + 1`,
      })
      .where(and(eq(chessMatches.matchId, matchId), eq(chessMatches.version, match.version)))
      .returning()
      .run();

    if (!updated.rows?.length) {
      throw new EndpointError('Match updated concurrently. Refreshing board.', { code: 'CONFLICT' });
    }

    const nextMatch = updated.rows[0];
    if (applied.isGameOver) {
      const result = await applyPvpMatchResult(nextMatch, applied.winner, applied.endReason);
      return { match: result.match };
    }
    if (nextMatch.status === 'active') {
      const oppId = nextMatch.turn === 'w' ? nextMatch.whiteId : nextMatch.blackId;
      await notifyOpponentTurn(nextMatch, oppId, displayName, applied.san);
    }

    return { match: nextMatch };
  }

  if (action === 'resign') {
    const matchId = typeof input?.matchId === 'string' ? input.matchId.trim() : '';
    const match = await db.select().from(chessMatches).where(eq(chessMatches.matchId, matchId)).get();
    if (!match) throw new EndpointError('Match not found.', { code: 'NOT_FOUND' });
    if (match.status !== 'active' && match.status !== 'waiting') {
      return { match };
    }
    if (match.whiteId !== userId && match.blackId !== userId) {
      throw new EndpointError('You are not a player in this match.', { code: 'FORBIDDEN' });
    }

    if (match.status === 'waiting') {
      // Never started: abort once (guarded by the status flip) and refund
      // the creator's 25-coin entry stake once via the ledger guard.
      const aborted = await db.update(chessMatches)
        .set({ status: 'aborted', endReason: 'aborted', version: sql`${chessMatches.version} + 1` })
        .where(and(eq(chessMatches.matchId, matchId), eq(chessMatches.status, 'waiting')))
        .returning()
        .run();
      const abortedMatch = aborted.rows?.[0] || match;
      if (aborted.rows?.length) await refundPvpStakeOnce(abortedMatch);
      return { match: abortedMatch };
    }

    const winner = match.whiteId === userId ? 'b' : 'w';
    // No pre-finish: applyPvpMatchResult is the sole finisher.
    const result = await applyPvpMatchResult(match, winner, 'resignation');
    return { match: result.match };
  }

  if (action === 'claimTimeout') {
    const matchId = typeof input?.matchId === 'string' ? input.matchId.trim() : '';
    const match = await db.select().from(chessMatches).where(eq(chessMatches.matchId, matchId)).get();
    if (!match) throw new EndpointError('Match not found.', { code: 'NOT_FOUND' });
    if (match.whiteId !== userId && match.blackId !== userId) {
      throw new EndpointError('You are not a player in this match.', { code: 'FORBIDDEN' });
    }
    if (match.status !== 'active' || match.timeControlSec <= 0 || !match.lastMoveAt) {
      return { match, timedOut: false };
    }
    // Remaining time for the player to move, from the stored clock minus
    // the time elapsed since the last move.
    const elapsed = Math.max(0, Date.now() - Number(match.lastMoveAt));
    const toMoveMs = match.turn === 'w' ? Number(match.whiteTimeMs || 0) : Number(match.blackTimeMs || 0);
    const remainingMs = toMoveMs - elapsed;
    if (remainingMs > 0) {
      return { match, timedOut: false, remainingMs };
    }
    const winner = match.turn === 'w' ? 'b' : 'w';
    const result = await applyPvpMatchResult(match, winner, 'timeout');
    return { match: result.match, timedOut: result.settled };
  }

  // --- P1 rematch ---------------------------------------------------------
  // After a finished PvP game, either player can offer a rematch; if the
  // other accepts within 60s, the server creates a new match (colors
  // swapped, same variant/time control) and deducts the 25-coin entry
  // stake from both players. No client score is involved — the new match
  // is a fresh server-owned match linked via rematchOf.
  const REMATCH_WINDOW_MS = 60 * 1000;
  if (action === 'offerRematch' || action === 'cancelRematch') {
    const matchId = typeof input?.matchId === 'string' ? input.matchId.trim() : '';
    const match = await db.select().from(chessMatches).where(eq(chessMatches.matchId, matchId)).get();
    if (!match) throw new EndpointError('Match not found.', { code: 'NOT_FOUND' });
    if (match.status !== 'finished') throw new EndpointError('Rematch is only available after a finished match.', { code: 'NOT_FINISHED' });
    if (match.whiteId !== userId && match.blackId !== userId) {
      throw new EndpointError('You are not a player in this match.', { code: 'FORBIDDEN' });
    }
    const patch = action === 'offerRematch'
      ? { rematchOfferBy: userId, rematchOfferAt: Date.now() }
      : { rematchOfferBy: 0, rematchOfferAt: 0 };
    const updated = await db.update(chessMatches)
      .set(patch)
      .where(eq(chessMatches.matchId, matchId))
      .returning()
      .run();
    return { match: updated.rows?.[0] || match };
  }

  if (action === 'acceptRematch') {
    const matchId = typeof input?.matchId === 'string' ? input.matchId.trim() : '';
    const match = await db.select().from(chessMatches).where(eq(chessMatches.matchId, matchId)).get();
    if (!match) throw new EndpointError('Match not found.', { code: 'NOT_FOUND' });
    if (match.status !== 'finished') throw new EndpointError('Rematch is only available after a finished match.', { code: 'NOT_FINISHED' });
    if (match.whiteId !== userId && match.blackId !== userId) {
      throw new EndpointError('You are not a player in this match.', { code: 'FORBIDDEN' });
    }
    if (!match.rematchOfferBy || match.rematchOfferBy === userId) {
      throw new EndpointError('No rematch offer to accept.', { code: 'NO_OFFER' });
    }
    if (Date.now() - Number(match.rematchOfferAt || 0) > REMATCH_WINDOW_MS) {
      throw new EndpointError('The rematch offer expired (60s).', { code: 'OFFER_EXPIRED' });
    }
    // Clear the offer first (guarded by the offer state) so it can be
    // accepted at most once.
    const cleared = await db.update(chessMatches)
      .set({ rematchOfferBy: 0, rematchOfferAt: 0 })
      .where(and(eq(chessMatches.matchId, matchId), eq(chessMatches.rematchOfferBy, match.rematchOfferBy)))
      .returning()
      .run();
    if (!cleared.rows?.length) throw new EndpointError('Rematch offer already used.', { code: 'CONFLICT' });

    // Colors swap: the previous Black becomes White and moves first.
    const newWhiteId = match.blackId;
    const newBlackId = match.whiteId;
    const newWhiteName = match.blackName;
    const newBlackName = match.whiteName;
    // Both players pay the 25-coin entry stake for the rematch. If the
    // second deduction fails, refund the first so nobody pays for a match
    // that never starts.
    await deductPvpStake(newWhiteId);
    try {
      await deductPvpStake(newBlackId);
    } catch (err) {
      await db.update(players)
        .set({ coins: sql`${players.coins} + ${PVP_ENTRY_STAKE}` })
        .where(eq(players.userId, newWhiteId))
        .run();
      throw err;
    }
    const newMatchId = `m_${randomHex(5)}`;
    const now = Date.now();
    const initialMs = Number(match.timeControlSec || 0) * 1000;
    const inserted = await db.insert(chessMatches)
      .values({
        matchId: newMatchId,
        whiteId: newWhiteId,
        blackId: newBlackId,
        whiteName: newWhiteName,
        blackName: newBlackName,
        variant: match.variant,
        initialFen: match.initialFen,
        fen: match.initialFen,
        moves: [],
        turn: 'w',
        whiteChecks: 0,
        blackChecks: 0,
        status: 'active',
        winner: '',
        endReason: '',
        timeControlSec: Number(match.timeControlSec || 0),
        incrementSec: Number(match.incrementSec || 0),
        whiteTimeMs: initialMs,
        blackTimeMs: initialMs,
        lastMoveAt: now,
        version: 0,
        createdAt: Math.floor(now / 1000),
        rematchOfferBy: 0,
        rematchOfferAt: 0,
        rematchOf: matchId,
      })
      .returning()
      .run();
    const newMatch = inserted.rows?.[0];
    try {
      await api.sendMessage({ chat_id: match.rematchOfferBy, text: `${displayName} accepted your rematch!` });
    } catch {
      // Ignore chat errors
    }
    return { match: newMatch };
  }

  if (action === 'useHint') {
    const updated = await db.update(players)
      .set({ hintsBalance: sql`${players.hintsBalance} - 1` })
      .where(and(eq(players.userId, userId), gt(players.hintsBalance, 0)))
      .returning()
      .run();

    if (!updated.rows?.length) {
      throw new EndpointError('Out of hints. Get a Hint Pack in the Stars Shop!', { code: 'NO_HINTS' });
    }
    return { profile: publicProfile(updated.rows[0]) };
  }

  // --- AI games (server-recorded sessions) ---------------------------------
  // The human is always White. The client engine generates the bot's reply
  // locally, but every half-move — human or bot — must pass through moveAi
  // and be validated for legality against the server-stored FEN, and the
  // reward path replays the full stored transcript before paying anything.
  // That stops result farming (a client can no longer just claim "win vs
  // bot_crown_boss"); it does NOT stop a player using Stockfish assistance
  // against the AI — that cannot be fully prevented, only farming is.
  if (action === 'startAiGame') {
    await checkGameStartLimit(userId);
    const botId = typeof input?.botId === 'string' ? input.botId.slice(0, 32) : '';
    if (!BOT_TIER[botId]) throw new EndpointError('Unknown AI opponent.', { code: 'BAD_BOT' });
    const variant = CHESS_VARIANTS.includes(input?.variant) ? input.variant : 'standard';
    const defeatedBots = normalizeJsonArray(player.defeatedBots, []);
    const botIdx = BOT_ORDER.indexOf(botId);
    const ladderLocked = BOT_ORDER.slice(0, botIdx).some((earlier) => !defeatedBots.includes(earlier));
    if (ladderLocked) {
      throw new EndpointError('Defeat the earlier AI opponents first to unlock this bot.', { code: 'LADDER_LOCKED' });
    }

    const startFen = initialFenForVariant(variant);
    const sessionId = `ai_${Date.now()}_${randomHex(4)}`;
    await db.insert(aiGames)
      .values({
        sessionId,
        userId,
        botId,
        variant,
        startFen,
        fen: startFen,
        moves: [],
        status: 'active',
        outcome: '',
        createdAt: Math.floor(Date.now() / 1000),
        rewarded: false,
      })
      .run();
    return { sessionId, botId, variant, fen: startFen };
  }

  if (action === 'moveAi') {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId.trim() : '';
    const game = await db.select()
      .from(aiGames)
      .where(and(eq(aiGames.sessionId, sessionId), eq(aiGames.userId, userId)))
      .get();
    if (!game) throw new EndpointError('AI game not found.', { code: 'NOT_FOUND' });
    if (game.status !== 'active') throw new EndpointError('This AI game is already finished.', { code: 'NOT_ACTIVE' });

    const move = parseUciMove(input?.move);
    if (!move) throw new EndpointError('Invalid move.', { code: 'BAD_MOVE' });
    const moves = Array.isArray(game.moves) ? game.moves : [];
    const historyFens = [game.startFen, ...moves.map((m) => m.fenAfter)];
    const applied = validateAndApplyMove(game.fen, move, historyFens, { variant: game.variant });
    if (!applied.ok) throw new EndpointError(applied.error || 'Illegal move.', { code: 'ILLEGAL_MOVE' });

    const nextMoves = [
      ...moves,
      { from: move.from, to: move.to, promotion: move.promotion || '', san: applied.san, uci: applied.uci, fenAfter: applied.fen, by: game.fen.split(' ')[1] || 'w', at: Date.now() },
    ];
    // Human is White: a White win is a player win, a Black win is a loss.
    const outcome = applied.isGameOver
      ? (applied.winner === 'w' ? 'win' : applied.winner === 'b' ? 'loss' : 'draw')
      : '';
    const updated = await db.update(aiGames)
      .set({
        fen: applied.fen,
        moves: nextMoves,
        status: applied.isGameOver ? 'finished' : 'active',
        outcome,
      })
      .where(and(eq(aiGames.sessionId, sessionId), eq(aiGames.status, 'active')))
      .returning()
      .run();
    if (!updated.rows?.length) throw new EndpointError('AI game updated concurrently.', { code: 'CONFLICT' });
    const nextGame = updated.rows[0];
    return {
      sessionId,
      fen: nextGame.fen,
      san: applied.san,
      isGameOver: applied.isGameOver,
      winner: applied.winner,
      endReason: applied.endReason,
      outcome: nextGame.outcome,
    };
  }

  if (action === 'resignAi') {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId.trim() : '';
    const resigned = await db.update(aiGames)
      .set({ status: 'finished', outcome: 'loss' })
      .where(and(eq(aiGames.sessionId, sessionId), eq(aiGames.userId, userId), eq(aiGames.status, 'active')))
      .returning()
      .run();
    if (!resigned.rows?.length) throw new EndpointError('AI game not found or already finished.', { code: 'NOT_ACTIVE' });
    return { sessionId, outcome: 'loss', resigned: true };
  }

  if (action === 'recordAiResult') {
    // Session-only: the client sends NO outcome, NO moves, NO move count.
    // Everything is replayed from the server-stored transcript. A client
    // that sends moves/outcome anyway has them ignored.
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId.trim() : '';
    if (!sessionId) throw new EndpointError('Missing AI session ID.', { code: 'BAD_SESSION' });
    const game = await db.select()
      .from(aiGames)
      .where(and(eq(aiGames.sessionId, sessionId), eq(aiGames.userId, userId)))
      .get();
    if (!game) throw new EndpointError('AI game not found.', { code: 'NOT_FOUND' });
    if (game.status !== 'finished') {
      throw new EndpointError('Finish the AI game (or resign) before claiming a result.', { code: 'GAME_NOT_OVER' });
    }

    const replay = replayAiMoves(game.startFen, game.moves, game.variant);
    if (!replay.ok) throw new EndpointError(replay.error, { code: 'BAD_TRANSCRIPT' });
    if (replay.fen !== game.fen) {
      throw new EndpointError('Stored AI transcript does not match the stored board.', { code: 'BAD_TRANSCRIPT' });
    }
    // If the replayed game is over, its winner must match the stored
    // outcome. If it is NOT over, the only legal finished state is a
    // resignation, which resignAi records as outcome 'loss'.
    if (replay.isGameOver) {
      const expected = replay.winner === 'w' ? 'win' : replay.winner === 'b' ? 'loss' : 'draw';
      if (expected !== game.outcome) {
        throw new EndpointError('Stored AI outcome does not match the replayed game.', { code: 'BAD_TRANSCRIPT' });
      }
    } else if (game.outcome !== 'loss') {
      throw new EndpointError('AI game is not over.', { code: 'GAME_NOT_OVER' });
    }

    const today = utcDay();
    const outcome = game.outcome;
    const moveCount = replay.moveCount;
    const botId = game.botId;
    const tierReward = BOT_TIER[botId] || { xp: 22, coins: 55 };

    // One payment per session, ever — the ledger insert decides.
    if (!(await claimRewardLedger(userId, `ai_${sessionId}`))) {
      const fresh = await getOrCreatePlayer(userId);
      return { profile: publicProfile(fresh, today), xpGain: 0, coinGain: 0, firstClearBot: false, capped: false, alreadyCredited: true };
    }

    const countToday = player.aiRewardDay === today ? player.aiRewardsToday : 0;
    const underCap = countToday < 8;
    // Require >= 4 half-moves so instant restarts grant nothing.
    const qualifies = moveCount >= 4 && underCap;

    let baseXp = 0;
    let coinGain = 0;
    if (qualifies) {
      if (outcome === 'win') {
        baseXp = tierReward.xp;
        coinGain = tierReward.coins;
      } else if (outcome === 'draw') {
        baseXp = Math.max(4, Math.floor(tierReward.xp * 0.4));
        coinGain = Math.max(10, Math.floor(tierReward.coins * 0.35));
      } else {
        baseXp = 2; // Tiny consolation XP for real games played
      }
    }

    const variant = game.variant;
    const defeatedBots = normalizeJsonArray(player.defeatedBots, []);
    let firstClearBot = false;
    let nextChessStage = Number(player.chessStage || 1);

    // First-clear bonus (+35 XP / +90 coins) only when the bot is the next
    // undefeated bot in ladder order, and only while under the 8/day cap:
    // when capped, no first-clear is recorded at all.
    const botIdx = BOT_ORDER.indexOf(botId);
    const isNextUndefeated = botId && !defeatedBots.includes(botId)
      && BOT_ORDER.slice(0, botIdx).every((earlier) => defeatedBots.includes(earlier));
    if (outcome === 'win' && qualifies && isNextUndefeated) {
      defeatedBots.push(botId);
      firstClearBot = true;
      baseXp += 35;
      coinGain += 90;
      nextChessStage = Math.max(nextChessStage, defeatedBots.length + 1);
    }

    const variantWinInc = outcome === 'win' && qualifies && variant !== 'standard' ? 1 : 0;
    if (variantWinInc > 0) {
      baseXp += 18;
      coinGain += 45;
    }

    const xpGain = baseXp;

    await db.update(aiGames)
      .set({ rewarded: qualifies && (xpGain > 0 || coinGain > 0) })
      .where(eq(aiGames.sessionId, sessionId))
      .run();

    const updated = await db.update(players)
      .set({
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        coins: sql`${players.coins} + ${coinGain}`,
        aiRewardDay: today,
        aiRewardsToday: qualifies ? countToday + 1 : countToday,
        defeatedBots,
        chessStage: nextChessStage,
        variantsWon: sql`${players.variantsWon} + ${variantWinInc}`,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    const finalRow = await grantRankUnlocksIfEligible(updated.rows?.[0] || player);
    await awardSeasonXp(userId, xpGain);
    return {
      profile: publicProfile(finalRow, today),
      xpGain,
      coinGain,
      firstClearBot,
      capped: !underCap,
    };
  }

  // --- Puzzles (server-side sessions; solution never leaves the server) -----
  if (action === 'startPuzzle') {
    await checkGameStartLimit(userId);
    const today = utcDay();
    let puzzle = null;
    if (typeof input?.puzzleId === 'string' && input.puzzleId) {
      puzzle = findPuzzle(input.puzzleId);
      if (!puzzle) throw new EndpointError('Puzzle not found.', { code: 'NOT_FOUND' });
    } else {
      // Adaptive training puzzle: closest to the player's stored puzzle
      // rating (players.questStats.puzzleRating, default 1000). The daily
      // puzzle is the only deterministic rotation; adaptive picks vary by
      // rating and day so the pool is not exhausted in one sitting.
      const qs = normalizeQuestStats(player.questStats);
      const rating = clampPuzzleRating(Number(qs.puzzleRating));
      puzzle = puzzleForRating(rating, today);
    }
    const sessionId = `pz_${Date.now()}_${randomHex(4)}`;
    await db.insert(puzzleSessions)
      .values({
        sessionId,
        userId,
        puzzleId: puzzle.id,
        fen: puzzle.fen,
        solutionUci: puzzle.solutionUci,
        status: 'active',
        createdAt: Math.floor(Date.now() / 1000),
      })
      .run();
    // NOTE: solutionUci is intentionally NOT returned.
    const qs = normalizeQuestStats(player.questStats);
    return { sessionId, puzzleId: puzzle.id, fen: puzzle.fen, title: puzzle.title, theme: puzzle.theme, hint: puzzle.hint, puzzleRating: clampPuzzleRating(Number(qs.puzzleRating)), puzzleDifficulty: puzzle.rating };
  }

  if (action === 'solvePuzzle') {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId.trim() : '';
    if (!sessionId) throw new EndpointError('Start a puzzle first (startPuzzle).', { code: 'BAD_SESSION' });
    const session = await db.select()
      .from(puzzleSessions)
      .where(and(eq(puzzleSessions.sessionId, sessionId), eq(puzzleSessions.userId, userId)))
      .get();
    if (!session) throw new EndpointError('Puzzle session not found.', { code: 'NOT_FOUND' });
    if (session.status !== 'active') throw new EndpointError('This puzzle session is already solved.', { code: 'NOT_ACTIVE' });

    const move = parseUciMove(input?.move);
    if (!move) throw new EndpointError('Invalid move. Send a UCI move like "h5f7".', { code: 'BAD_MOVE' });
    const solution = Array.isArray(session.solutionUci) ? session.solutionUci : [];
    // For multi-move puzzles, solutionUci[0] is the key move; accepting it
    // credits the solve. Full-line validation (every reply) is a follow-up.
    const correct = solution.length > 0 && uciOf(move) === String(solution[0]).toLowerCase();
    if (!correct) {
      // Wrong answer: no reward, session stays active so the player can
      // retry. Credit is ledger-gated per puzzleId, so retries cannot
      // double-pay; brute-forcing the key move is rate-limited by
      // checkGameStartLimit on startPuzzle (new sessions) — see report.
      // Adaptive difficulty: a wrong answer lowers the stored puzzle
      // rating by 15 (floor 600) so the next adaptive pick is easier.
      const qs = normalizeQuestStats(player.questStats);
      const nextRating = clampPuzzleRating(Number(qs.puzzleRating) - 15);
      const fresh = (await db.update(players)
        .set({ questStats: { ...qs, puzzleRating: nextRating } })
        .where(eq(players.userId, userId))
        .returning()
        .run()).rows?.[0] || player;
      return { correct: false, profile: publicProfile(fresh), puzzleRating: nextRating };
    }

    const closed = await db.update(puzzleSessions)
      .set({ status: 'completed' })
      .where(and(eq(puzzleSessions.sessionId, sessionId), eq(puzzleSessions.status, 'active')))
      .returning()
      .run();
    if (!closed.rows?.length) throw new EndpointError('Puzzle session already solved.', { code: 'CONFLICT' });

    // One credit per puzzleId per user, ever.
    if (!(await claimRewardLedger(userId, `puzzle_${session.puzzleId}`))) {
      const fresh = await getOrCreatePlayer(userId);
      return { correct: true, profile: publicProfile(fresh), xpGain: 0, coinGain: 0, dailyBonus: false, alreadySolved: true };
    }

    const today = utcDay();
    const isFirstDaily = player.lastPuzzleDay !== today;
    const xpGain = isFirstDaily ? 35 : 8;
    const coinGain = isFirstDaily ? 60 : 15;

    // Adaptive difficulty: a correct solve raises the stored puzzle
    // rating by 25 (cap 1800) so the next adaptive pick is harder. The
    // rating lives in players.questStats (JSON) — no schema migration.
    const qsSolved = normalizeQuestStats(player.questStats);
    const solvedRating = clampPuzzleRating(Number(qsSolved.puzzleRating) + 25);
    const updated = await db.update(players)
      .set({
        puzzlesSolved: sql`${players.puzzlesSolved} + 1`,
        lastPuzzleDay: today,
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        coins: sql`${players.coins} + ${coinGain}`,
        questStats: { ...qsSolved, puzzleRating: solvedRating },
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    const finalRow = await grantRankUnlocksIfEligible(updated.rows?.[0] || player);
    await awardSeasonXp(userId, xpGain);
    return {
      correct: true,
      profile: publicProfile(finalRow, today),
      xpGain,
      coinGain,
      dailyBonus: isFirstDaily,
      puzzleRating: solvedRating,
    };
  }

  // --- Puzzle Rush (server-driven: 10 server-picked puzzles, one answer
  // at a time; score is computed server-side from the answers) --------------
  if (action === 'startRush') {
    await checkGameStartLimit(userId);
    const today = utcDay();
    const seed = randomHex(16);
    const rushPuzzles = await getRushPuzzles(seed, 10);
    const sessionId = `rush_${Date.now()}_${randomHex(4)}`;
    await db.insert(rushSessions)
      .values({
        sessionId,
        userId,
        puzzleIds: rushPuzzles.map((p) => p.id),
        index: 0,
        score: 0,
        status: 'active',
        createdAt: Math.floor(Date.now() / 1000),
        day: today,
      })
      .run();
    const first = rushPuzzles[0];
    return {
      sessionId,
      index: 0,
      total: rushPuzzles.length,
      puzzle: first ? { puzzleId: first.id, fen: first.fen, title: first.title, theme: first.theme, hint: first.hint } : null,
    };
  }

  if (action === 'answerRush') {
    const sessionId = typeof input?.sessionId === 'string' ? input.sessionId.trim() : '';
    if (!sessionId) throw new EndpointError('Start a rush first (startRush).', { code: 'BAD_SESSION' });
    const session = await db.select()
      .from(rushSessions)
      .where(and(eq(rushSessions.sessionId, sessionId), eq(rushSessions.userId, userId)))
      .get();
    if (!session) throw new EndpointError('Rush session not found.', { code: 'NOT_FOUND' });
    if (session.status !== 'active') throw new EndpointError('This rush is already finished.', { code: 'NOT_ACTIVE' });

    const puzzleIds = Array.isArray(session.puzzleIds) ? session.puzzleIds : [];
    const idx = Number(session.index || 0);
    if (idx >= puzzleIds.length) throw new EndpointError('This rush is already finished.', { code: 'NOT_ACTIVE' });
    const puzzle = findPuzzle(puzzleIds[idx]);
    if (!puzzle) throw new EndpointError('Rush puzzle not found.', { code: 'NOT_FOUND' });

    const move = parseUciMove(input?.move);
    if (!move) throw new EndpointError('Invalid move. Send a UCI move like "h5f7".', { code: 'BAD_MOVE' });
    const correct = puzzle.solutionUci.length > 0 && uciOf(move) === String(puzzle.solutionUci[0]).toLowerCase();
    const nextScore = (Number(session.score) || 0) + (correct ? 1 : 0);
    const nextIndex = idx + 1;
    const finished = nextIndex >= puzzleIds.length;

    const advanced = await db.update(rushSessions)
      .set({ index: nextIndex, score: nextScore, status: finished ? 'completed' : 'active' })
      .where(and(eq(rushSessions.sessionId, sessionId), eq(rushSessions.status, 'active')))
      .returning()
      .run();
    if (!advanced.rows?.length) throw new EndpointError('Rush updated concurrently.', { code: 'CONFLICT' });

    const nextPuzzle = finished ? null : findPuzzle(puzzleIds[nextIndex]);
    let xpGain = 0;
    let coinGain = 0;
    let profile = publicProfile(player);
    if (finished) {
      // One paid rush per UTC day; later rushes still update bestPuzzleRush
      // but pay 0. The ledger key is per-day, not per-session.
      const paid = await claimRewardLedger(userId, `rush_${session.day}`);
      if (paid) {
        const score = nextScore;
        const baseXp = score >= 3 ? Math.min(90, score * 6) : score * 2;
        xpGain = baseXp;
        coinGain = score >= 3 ? Math.min(220, score * 14) : 0;
      }
      const updated = await db.update(players)
        .set({
          puzzlesSolved: sql`${players.puzzlesSolved} + ${nextScore}`,
          bestPuzzleRush: sql`MAX(${players.bestPuzzleRush}, ${nextScore})`,
          totalXp: sql`${players.totalXp} + ${xpGain}`,
          coins: sql`${players.coins} + ${coinGain}`,
        })
        .where(eq(players.userId, userId))
        .returning()
        .run();
      const finalRow = await grantRankUnlocksIfEligible(updated.rows?.[0] || player);
      profile = publicProfile(finalRow);
      await awardSeasonXp(userId, xpGain);
    }

    return {
      correct,
      score: nextScore,
      index: nextIndex,
      finished,
      nextFen: nextPuzzle ? nextPuzzle.fen : null,
      nextPuzzle: nextPuzzle ? { puzzleId: nextPuzzle.id, fen: nextPuzzle.fen, title: nextPuzzle.title, theme: nextPuzzle.theme, hint: nextPuzzle.hint } : null,
      xpGain,
      coinGain,
      profile,
    };
  }

  throw new EndpointError('Unknown chess action.', { code: 'BAD_ACTION' });
}
