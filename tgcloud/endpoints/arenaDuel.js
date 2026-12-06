import { api, db, EndpointError } from 'sdk';
import { and, desc, eq, gte, ne, or, sql } from 'sdk/db';
import { arcadeDuels, players, pulseChallenges } from '../schema.js';
import { deriveCrashMultiplier, deriveMinePositions, deriveSequence, randomHex, sha256Hex } from '../lib/fairness.js';
import { buildMiniAppDeepLink, getBotUsername } from '../lib/config.js';
import {
  claimRewardLedger,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

const GAME_TYPES = ['mines', 'orbit', 'pulse'];
const DUEL_EXPIRY_SEC = 24 * 60 * 60;
// Sprint timing rules, duplicated from pulseAction.js (see duelPulseTaps):
// importing an endpoint module from another endpoint risks a circular
// import, so the small validation is copied here with this comment.
const SPRINT_MIN_MS = 120;
const SPRINT_MAX_MS = 2000;

// Public view of a duel. The stored row contains the server seed and the
// full configJson (mine positions, crash multiplier, pulse sequence) —
// NEVER return the row itself. Only this shape leaves the server.
export function publicDuel(duel) {
  if (!duel) return null;
  const cfg = duel.configJson && typeof duel.configJson === 'object' ? duel.configJson : {};
  return {
    duelId: duel.duelId,
    gameType: duel.gameType,
    creatorId: duel.creatorId,
    creatorName: duel.creatorName,
    challengerId: duel.challengerId,
    challengerName: duel.challengerName,
    wager: duel.wager,
    creatorScore: duel.creatorScore,
    challengerScore: duel.challengerScore,
    winnerId: duel.winnerId,
    status: duel.status,
    version: duel.version,
    createdAt: duel.createdAt,
    serverSeedHash: duel.serverSeedHash,
    mineCount: typeof cfg.mineCount === 'number' ? cfg.mineCount : null,
    subMode: typeof cfg.subMode === 'string' ? cfg.subMode : null,
  };
}

// A duel older than 24h that never finished is expired: both stakes are
// refunded once and the status flips to 'expired'. The status transition
// (WHERE status != finished/expired) picks a single winner; the
// rewardLedger 'duel_refund_<duelId>' row is the second guard so a crash
// between the transition and the refund cannot double-pay.
async function expireDuelIfStale(duel) {
  if (!duel || (duel.status !== 'waiting' && duel.status !== 'active')) return duel;
  if (Math.floor(Date.now() / 1000) - Number(duel.createdAt || 0) <= DUEL_EXPIRY_SEC) return duel;
  const expired = await db.update(arcadeDuels)
    .set({ status: 'expired', version: sql`${arcadeDuels.version} + 1` })
    .where(and(
      eq(arcadeDuels.duelId, duel.duelId),
      ne(arcadeDuels.status, 'finished'),
      ne(arcadeDuels.status, 'expired'),
    ))
    .returning()
    .run();
  if (!expired.rows?.length) return duel;
  const row = expired.rows[0];
  if (await claimRewardLedger(row.creatorId, `duel_refund_${row.duelId}`)) {
    const refunds = [
      db.update(players)
        .set({ coins: sql`${players.coins} + ${row.wager}` })
        .where(eq(players.userId, row.creatorId))
        .run(),
    ];
    if (row.challengerId) {
      refunds.push(
        db.update(players)
          .set({ coins: sql`${players.coins} + ${row.wager}` })
          .where(eq(players.userId, row.challengerId))
          .run(),
      );
    }
    await Promise.all(refunds);
  }
  return row;
}

// Settle once both players have a server-recorded score (>= 0) and the
// duel is not finished yet. Scores come ONLY from server state (duel play
// actions below) — never from client input. The status guard makes the
// settle atomic: only the first caller flips 'finished' and pays out.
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
    const winXp = 35;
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

function duelConfig(duel) {
  const cfg = duel?.configJson;
  return cfg && typeof cfg === 'object' ? cfg : {};
}

function isDone(cfg, isCreator) {
  return Boolean(isCreator ? cfg.doneCreator : cfg.doneChallenger);
}

// Guarded write of one player's done state + score. The version check
// makes concurrent reveals/cashouts from the same player serialize: the
// loser gets CONFLICT and must re-read. Returns the updated row or null.
async function setPlayerResult(duel, isCreator, score, nextConfig) {
  const patch = isCreator
    ? { creatorScore: score, configJson: nextConfig, version: sql`${arcadeDuels.version} + 1` }
    : { challengerScore: score, configJson: nextConfig, version: sql`${arcadeDuels.version} + 1` };
  const updated = await db.update(arcadeDuels)
    .set(patch)
    .where(and(eq(arcadeDuels.duelId, duel.duelId), eq(arcadeDuels.version, duel.version)))
    .returning()
    .run();
  return updated.rows?.[0] || null;
}

async function loadActiveDuelForUser(duelId, userId) {
  const duel = await db.select().from(arcadeDuels).where(eq(arcadeDuels.duelId, duelId)).get();
  if (!duel) throw new EndpointError('Duel not found.', { code: 'NOT_FOUND' });
  const fresh = await expireDuelIfStale(duel);
  if (fresh.status === 'expired') throw new EndpointError('This duel expired after 24h and stakes were refunded.', { code: 'DUEL_EXPIRED' });
  if (fresh.creatorId !== userId && fresh.challengerId !== userId) {
    throw new EndpointError('You are not a participant in this duel.', { code: 'FORBIDDEN' });
  }
  if (fresh.status !== 'active') {
    throw new EndpointError('This duel is not active.', { code: 'NOT_ACTIVE' });
  }
  return fresh;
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
    const settledOpen = await Promise.all(openSeats.map((d) => expireDuelIfStale(d)));
    const settledMine = await Promise.all(mineList.map((d) => expireDuelIfStale(d)));
    return {
      openDuels: settledOpen.filter((d) => d.status === 'waiting').map(publicDuel),
      myDuels: settledMine.map(publicDuel),
    };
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
      configJson = { mineCount, minePositions: mines, revealedCreator: [], revealedChallenger: [], doneCreator: false, doneChallenger: false };
    } else if (gameType === 'orbit') {
      const crashPoint = await deriveCrashMultiplier(seed, 'duel_orbit', Math.floor(Math.random() * 90000) + 10000);
      configJson = { crashMultiplier: crashPoint, doneCreator: false, doneChallenger: false };
    } else {
      const seq = await deriveSequence(seed, 25);
      configJson = { subMode: input?.subMode === 'sprint' ? 'sprint' : 'sequence', sequence: seq, doneCreator: false, doneChallenger: false };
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
      duel: publicDuel(inserted.rows?.[0]),
      inviteLink: buildMiniAppDeepLink(botUsername, `${gameType}_${duelId}`),
      profile: publicProfile(deducted.rows[0]),
    };
  }

  if (action === 'join') {
    const duelId = typeof input?.duelId === 'string' ? input.duelId.trim() : '';
    const duel = await db.select().from(arcadeDuels).where(eq(arcadeDuels.duelId, duelId)).get();
    if (!duel) throw new EndpointError('Duel not found.', { code: 'NOT_FOUND' });
    const fresh = await expireDuelIfStale(duel);
    if (fresh.status === 'expired') throw new EndpointError('This duel expired after 24h and stakes were refunded.', { code: 'DUEL_EXPIRED' });
    if (fresh.creatorId === userId || fresh.challengerId === userId) {
      return { duel: publicDuel(fresh), profile: publicProfile(player) };
    }
    if (fresh.status !== 'waiting' || fresh.challengerId !== 0) {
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

    return { duel: publicDuel(updated.rows[0]), profile: publicProfile(deducted.rows[0]) };
  }

  if (action === 'submit') {
    throw new EndpointError('submit removed: scores are server-recorded.', { code: 'BAD_ACTION' });
  }

  // --- Server-recorded duel play -------------------------------------------
  // Each action validates the move against the duel's stored seed/configJson
  // (server-side only) and records that player's score. A player's score
  // stays -1 until they are done, so settleDuelIfReady only fires once both
  // players have finished. No client-supplied score is ever accepted.

  if (action === 'duelMinesReveal') {
    const duelId = typeof input?.duelId === 'string' ? input.duelId.trim() : '';
    const duel = await loadActiveDuelForUser(duelId, userId);
    if (duel.gameType !== 'mines') throw new EndpointError('This duel is not a mines duel.', { code: 'BAD_GAME' });
    const tile = Number.parseInt(String(input?.tile ?? -1), 10);
    if (!Number.isInteger(tile) || tile < 0 || tile >= 25) {
      throw new EndpointError('Invalid tile index.');
    }
    const isCreator = duel.creatorId === userId;
    const cfg = duelConfig(duel);
    if (isDone(cfg, isCreator)) return { duel: publicDuel(duel), done: true };
    const mines = Array.isArray(cfg.minePositions) ? cfg.minePositions : [];
    const revealedKey = isCreator ? 'revealedCreator' : 'revealedChallenger';
    const doneKey = isCreator ? 'doneCreator' : 'doneChallenger';
    const revealed = Array.isArray(cfg[revealedKey]) ? [...cfg[revealedKey]] : [];
    if (revealed.includes(tile)) throw new EndpointError('Tile already revealed.', { code: 'BAD_TILE' });

    const hitMine = mines.includes(tile);
    let nextScore = -1;
    let done = false;
    let nextRevealed = revealed;
    if (hitMine) {
      // Score = safe reveals so far; the player is done.
      nextScore = revealed.length;
      done = true;
    } else {
      nextRevealed = [...revealed, tile];
      if (nextRevealed.length >= 25 - mines.length) {
        nextScore = nextRevealed.length;
        done = true;
      }
    }
    const nextConfig = { ...cfg, [revealedKey]: nextRevealed, [doneKey]: done };
    let updated;
    if (done) {
      updated = await setPlayerResult(duel, isCreator, nextScore, nextConfig);
    } else {
      const interim = await db.update(arcadeDuels)
        .set({ configJson: nextConfig, version: sql`${arcadeDuels.version} + 1` })
        .where(and(eq(arcadeDuels.duelId, duel.duelId), eq(arcadeDuels.version, duel.version)))
        .returning()
        .run();
      updated = interim.rows?.[0] || null;
    }
    if (!updated) throw new EndpointError('Duel updated concurrently. Refresh and retry.', { code: 'CONFLICT' });
    const settled = done ? await settleDuelIfReady(updated) : updated;
    return {
      duel: publicDuel(settled),
      hitMine,
      tile,
      revealedTiles: nextRevealed,
      score: done ? nextScore : nextRevealed.length,
      done,
    };
  }

  if (action === 'duelMinesCashout') {
    const duelId = typeof input?.duelId === 'string' ? input.duelId.trim() : '';
    const duel = await loadActiveDuelForUser(duelId, userId);
    if (duel.gameType !== 'mines') throw new EndpointError('This duel is not a mines duel.', { code: 'BAD_GAME' });
    const isCreator = duel.creatorId === userId;
    const cfg = duelConfig(duel);
    if (isDone(cfg, isCreator)) return { duel: publicDuel(duel), done: true };
    const revealedKey = isCreator ? 'revealedCreator' : 'revealedChallenger';
    const doneKey = isCreator ? 'doneCreator' : 'doneChallenger';
    const revealed = Array.isArray(cfg[revealedKey]) ? cfg[revealedKey] : [];
    const score = revealed.length; // safe reveals so far
    const nextConfig = { ...cfg, [doneKey]: true };
    const updated = await setPlayerResult(duel, isCreator, score, nextConfig);
    if (!updated) throw new EndpointError('Duel updated concurrently. Refresh and retry.', { code: 'CONFLICT' });
    const settled = await settleDuelIfReady(updated);
    return { duel: publicDuel(settled), score, done: true };
  }

// Orbit multiplier curve (must match the frontend and orbitRound.js):
// 1 + (elapsedSec * 0.42) ^ 1.55. Used to judge duel probes/cashouts on
// elapsed flight time, not the client's displayed number.
function orbitMultiplierAtElapsedSec(elapsedSec) {
  return 1 + Math.pow(elapsedSec * 0.42, 1.55);
}

  if (action === 'duelOrbitCashout') {
    const duelId = typeof input?.duelId === 'string' ? input.duelId.trim() : '';
    const duel = await loadActiveDuelForUser(duelId, userId);
    if (duel.gameType !== 'orbit') throw new EndpointError('This duel is not an orbit duel.', { code: 'BAD_GAME' });
    const isCreator = duel.creatorId === userId;
    const cfg = duelConfig(duel);
    if (isDone(cfg, isCreator)) return { duel: publicDuel(duel), done: true };
    const crash = Number(cfg.crashMultiplier);
    if (!Number.isFinite(crash)) throw new EndpointError('Duel is missing its crash point.', { code: 'BAD_DUEL' });
    const requested = Number(input?.cashoutMultiplier ?? 0);
    if (!Number.isFinite(requested) || requested < 1.01) {
      throw new EndpointError('Cashout multiplier must be at least 1.01x.', { code: 'BAD_CASHOUT' });
    }
    // Cap at the time-derived multiplier (+0.02 rounding tolerance) so a
    // client cannot claim a cashout higher than the flight time allows.
    const elapsedSec = Number(input?.elapsedSec);
    const timeCap = Number.isFinite(elapsedSec) && elapsedSec >= 0 && elapsedSec <= 3600
      ? orbitMultiplierAtElapsedSec(elapsedSec) + 0.02
      : Infinity;
    const cashout = Math.min(Number(requested.toFixed(2)), timeCap);
    // Cashing out past the stored crash point scores 0 (crashed).
    const score = cashout <= crash ? cashout : 0;
    const doneKey = isCreator ? 'doneCreator' : 'doneChallenger';
    const updated = await setPlayerResult(duel, isCreator, score, { ...cfg, [doneKey]: true });
    if (!updated) throw new EndpointError('Duel updated concurrently. Refresh and retry.', { code: 'CONFLICT' });
    const settled = await settleDuelIfReady(updated);
    return { duel: publicDuel(settled), score, crashed: score === 0, done: true };
  }

  if (action === 'duelOrbitProbe') {
    const duelId = typeof input?.duelId === 'string' ? input.duelId.trim() : '';
    const duel = await loadActiveDuelForUser(duelId, userId);
    if (duel.gameType !== 'orbit') throw new EndpointError('This duel is not an orbit duel.', { code: 'BAD_GAME' });
    const isCreator = duel.creatorId === userId;
    const cfg = duelConfig(duel);
    if (isDone(cfg, isCreator)) return { duel: publicDuel(duel), crashed: false, done: true };
    const crash = Number(cfg.crashMultiplier);
    const current = Number(input?.currentMultiplier ?? 1);
    // Time-derived multiplier: a client under-reporting its multiplier
    // is still caught when the elapsed flight time passes the crash.
    const elapsedSec = Number(input?.elapsedSec);
    const timeMult = Number.isFinite(elapsedSec) && elapsedSec >= 0 && elapsedSec <= 3600
      ? orbitMultiplierAtElapsedSec(elapsedSec)
      : 1;
    const effective = Math.max(current, timeMult);
    if (!Number.isFinite(crash) || !Number.isFinite(effective) || effective < crash) {
      return { duel: publicDuel(duel), crashed: false, done: false };
    }
    const doneKey = isCreator ? 'doneCreator' : 'doneChallenger';
    const updated = await setPlayerResult(duel, isCreator, 0, { ...cfg, [doneKey]: true });
    if (!updated) throw new EndpointError('Duel updated concurrently. Refresh and retry.', { code: 'CONFLICT' });
    const settled = await settleDuelIfReady(updated);
    return { duel: publicDuel(settled), crashed: true, done: true, score: 0 };
  }

  if (action === 'duelPulseTaps') {
    const duelId = typeof input?.duelId === 'string' ? input.duelId.trim() : '';
    const duel = await loadActiveDuelForUser(duelId, userId);
    if (duel.gameType !== 'pulse') throw new EndpointError('This duel is not a pulse duel.', { code: 'BAD_GAME' });
    const isCreator = duel.creatorId === userId;
    const cfg = duelConfig(duel);
    if (isDone(cfg, isCreator)) return { duel: publicDuel(duel), done: true };
    const doneKey = isCreator ? 'doneCreator' : 'doneChallenger';

    if (cfg.subMode === 'sequence') {
      const taps = Array.isArray(input?.taps) ? input.taps : [];
      const sequence = Array.isArray(cfg.sequence) ? cfg.sequence : [];
      let score = 0;
      for (let i = 0; i < Math.min(taps.length, sequence.length, 25); i += 1) {
        if (Number(taps[i]) === Number(sequence[i])) score += 1;
        else break;
      }
      const updated = await setPlayerResult(duel, isCreator, score, { ...cfg, [doneKey]: true });
      if (!updated) throw new EndpointError('Duel updated concurrently. Refresh and retry.', { code: 'CONFLICT' });
      const settled = await settleDuelIfReady(updated);
      return { duel: publicDuel(settled), score, done: true };
    }

    // Sprint sub-mode: the player must first complete a server-issued
    // pulse challenge (startPulseChallenge kind 'sprint'); the duel score
    // is the server-validated average latency, or 9999 on a miss.
    // Sprint validation duplicated from pulseAction.js (see header comment):
    // for each server cue, the first tap at/after the cue must land
    // 120–2000ms later; any tap before the first cue fails the sprint.
    const challengeId = typeof input?.challengeId === 'string' ? input.challengeId.trim() : '';
    if (!challengeId) {
      throw new EndpointError('Sprint duels need a pulse challenge: call startPulseChallenge first.', { code: 'BAD_CHALLENGE' });
    }
    const challenge = await db.select()
      .from(pulseChallenges)
      .where(and(eq(pulseChallenges.challengeId, challengeId), eq(pulseChallenges.userId, userId)))
      .get();
    if (!challenge || challenge.kind !== 'sprint') {
      throw new EndpointError('Pulse challenge not found.', { code: 'NOT_FOUND' });
    }
    if (challenge.status !== 'active') throw new EndpointError('Pulse challenge already submitted.', { code: 'NOT_ACTIVE' });
    const rawTaps = Array.isArray(input?.taps) ? input.taps : [];
    const taps = rawTaps
      .map((t) => ({ atMs: Number(t?.atMs) }))
      .filter((t) => Number.isFinite(t.atMs) && t.atMs >= 0);
    if (taps.length !== rawTaps.length) throw new EndpointError('Invalid taps.', { code: 'BAD_TAPS' });
    for (let i = 1; i < taps.length; i += 1) {
      if (taps[i].atMs < taps[i - 1].atMs) throw new EndpointError('Invalid taps.', { code: 'BAD_TAPS' });
    }
    const cues = Array.isArray(challenge.schedule) ? challenge.schedule : [];
    let avgMs = 0;
    let clean = false;
    if (taps.length > 0 && taps[0].atMs >= Number(cues[0]?.atMs || 0) && cues.length === 5) {
      const latencies = [];
      let valid = true;
      for (const cue of cues) {
        const tap = taps.find((t) => t.atMs >= Number(cue.atMs));
        if (!tap) { valid = false; break; }
        const latency = tap.atMs - Number(cue.atMs);
        if (latency < SPRINT_MIN_MS || latency > SPRINT_MAX_MS) { valid = false; break; }
        latencies.push(latency);
      }
      if (valid && latencies.length === 5) {
        avgMs = Math.round(latencies.reduce((sum, v) => sum + v, 0) / latencies.length);
        clean = true;
      }
    }
    const closed = await db.update(pulseChallenges)
      .set({ status: 'completed' })
      .where(and(eq(pulseChallenges.challengeId, challengeId), eq(pulseChallenges.status, 'active')))
      .returning()
      .run();
    if (!closed.rows?.length) throw new EndpointError('Pulse challenge already submitted.', { code: 'CONFLICT' });

    const score = clean ? avgMs : 9999;
    const updated = await setPlayerResult(duel, isCreator, score, { ...cfg, [doneKey]: true });
    if (!updated) throw new EndpointError('Duel updated concurrently. Refresh and retry.', { code: 'CONFLICT' });
    const settled = await settleDuelIfReady(updated);
    const freshPlayer = await grantRankUnlocksIfEligible(await getOrCreatePlayer(userId));
    return { duel: publicDuel(settled), score, avgMs, clean, done: true, profile: publicProfile(freshPlayer) };
  }

  throw new EndpointError('Unknown duel action.', { code: 'BAD_ACTION' });
}
