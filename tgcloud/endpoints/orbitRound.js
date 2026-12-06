import { db, EndpointError } from 'sdk';
import { and, desc, eq, gte, sql } from 'sdk/db';
import { orbitRounds, players } from '../schema.js';
import { deriveCrashMultiplier, randomHex, sha256Hex } from '../lib/fairness.js';
import { ORBIT_SECTORS } from '../lib/progression.js';
import { awardSeasonXp } from '../lib/seasons.js';
import {
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  normalizeQuestStats,
  normalizeUnlocked,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

const ROUND_EXPIRY_SEC = 24 * 60 * 60;

// Orbit multiplier curve — MUST match the frontend curve in
// frontend/components/games/OrbitCrash3D.tsx:
//   1 + (elapsedSec * 0.42) ^ 1.55
// The server recomputes the multiplier from the elapsed flight time the
// client reports, so a modified client cannot under-report its multiplier
// to dodge a crash or over-report it to cash out early.
function multiplierAtElapsedSec(elapsedSec) {
  return 1 + Math.pow(elapsedSec * 0.42, 1.55);
}

// The multiplier the server trusts for a probe/settle: the largest of the
// client's displayed number and the time-derived one. A client that lies
// low is caught by time; a client that lies high only hurts itself.
function trustedMultiplier(input) {
  const current = Number(input?.currentMultiplier ?? input?.cashoutMultiplier ?? 1);
  const elapsedSec = Number(input?.elapsedSec);
  if (!Number.isFinite(elapsedSec) || elapsedSec < 0 || elapsedSec > 3600) return current;
  return Math.max(current, multiplierAtElapsedSec(elapsedSec));
}

// A committed round older than 24h expires: settled with payout 0 and the
// wager refunded once. The status transition (WHERE status='committed')
// picks a single winner, so only the caller that flipped the row refunds.
// Returns the (possibly expired) row, with _expired set when this call
// performed the expiry, or null when the round is not stale.
async function expireStaleOrbitRound(round) {
  if (!round || round.status !== 'committed') return null;
  if (Math.floor(Date.now() / 1000) - Number(round.createdAt || 0) <= ROUND_EXPIRY_SEC) return null;
  const expired = await db.update(orbitRounds)
    .set({ status: 'settled', cashedOutMultiplier: 0, payout: 0 })
    .where(and(eq(orbitRounds.roundId, round.roundId), eq(orbitRounds.status, 'committed')))
    .returning()
    .run();
  if (!expired.rows?.length) return round; // settled concurrently; caller re-reads via the settled branch
  await db.update(players)
    .set({ coins: sql`${players.coins} + ${round.wager}` })
    .where(eq(players.userId, round.userId))
    .run();
  return { ...expired.rows[0], _expired: true };
}

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const player = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  const action = typeof input?.action === 'string' ? input.action : '';

  if (action === 'history') {
    const rows = await db.select()
      .from(orbitRounds)
      .where(and(eq(orbitRounds.userId, userId), eq(orbitRounds.status, 'settled')))
      .orderBy(desc(orbitRounds.createdAt))
      .limit(10)
      .all();
    return { history: rows };
  }

  if (action === 'commit') {
    const wager = Number.parseInt(String(input?.wager ?? 0), 10);
    if (!Number.isSafeInteger(wager) || wager < 25 || wager > 25000) {
      throw new EndpointError('Wager must be between 25 and 25,000 Coins.', { code: 'INVALID_WAGER' });
    }

    const clientSeedRaw = typeof input?.clientSeed === 'string' ? input.clientSeed.trim() : '';
    const clientSeed = (clientSeedRaw || `orbit_${randomHex(4)}`).slice(0, 48);

    const deducted = await db.update(players)
      .set({ coins: sql`${players.coins} - ${wager}` })
      .where(and(eq(players.userId, userId), gte(players.coins, wager)))
      .returning()
      .run();

    if (!deducted.rows?.length) {
      throw new EndpointError('Insufficient Arcade Coins. Win Chess or claim emergency refill if below 150!', { code: 'NO_COINS' });
    }

    const roundId = `orb_${Date.now()}_${randomHex(5)}`;
    const serverSeed = randomHex(32);
    const serverSeedHash = await sha256Hex(serverSeed);
    const nonce = Math.floor(Math.random() * 900000) + 100000;
    const crashMultiplier = await deriveCrashMultiplier(serverSeed, clientSeed, nonce);

    await db.insert(orbitRounds)
      .values({
        roundId,
        userId,
        wager,
        serverSeed,
        serverSeedHash,
        clientSeed,
        nonce,
        crashMultiplier,
        cashedOutMultiplier: 0,
        payout: 0,
        status: 'committed',
        createdAt: Math.floor(Date.now() / 1000),
      })
      .run();

    return {
      roundId,
      serverSeedHash,
      clientSeed,
      nonce,
      wager,
      profile: publicProfile(deducted.rows[0]),
    };
  }

  if (action === 'probe') {
    const roundId = typeof input?.roundId === 'string' ? input.roundId.trim() : '';
    const currentMultiplier = trustedMultiplier(input);
    let round = await db.select()
      .from(orbitRounds)
      .where(and(eq(orbitRounds.roundId, roundId), eq(orbitRounds.userId, userId)))
      .get();

    if (!round) throw new EndpointError('Orbit round not found.', { code: 'NOT_FOUND' });
    const maybeExpired = await expireStaleOrbitRound(round);
    if (maybeExpired) round = maybeExpired;
    if (round.status === 'settled') {
      return {
        crashed: round.payout === 0,
        settled: true,
        won: round.payout > 0,
        payout: round.payout,
        expired: Boolean(round._expired),
        crashMultiplier: round.crashMultiplier,
        serverSeed: round.serverSeed,
        serverSeedHash: round.serverSeedHash,
        clientSeed: round.clientSeed,
        nonce: round.nonce,
      };
    }

    if (Number.isFinite(currentMultiplier) && currentMultiplier >= round.crashMultiplier) {
      await db.update(orbitRounds)
        .set({ status: 'settled', cashedOutMultiplier: 0, payout: 0 })
        .where(and(eq(orbitRounds.roundId, roundId), eq(orbitRounds.status, 'committed')))
        .run();

      return {
        crashed: true,
        settled: true,
        won: false,
        payout: 0,
        xpGain: 0,
        crashMultiplier: round.crashMultiplier,
        serverSeed: round.serverSeed,
        serverSeedHash: round.serverSeedHash,
        clientSeed: round.clientSeed,
        nonce: round.nonce,
        profile: publicProfile(player),
      };
    }

    return { crashed: false };
  }

  if (action === 'settle') {
    const roundId = typeof input?.roundId === 'string' ? input.roundId.trim() : '';
    let round = await db.select()
      .from(orbitRounds)
      .where(and(eq(orbitRounds.roundId, roundId), eq(orbitRounds.userId, userId)))
      .get();

    if (!round) throw new EndpointError('Orbit round not found.', { code: 'NOT_FOUND' });
    const maybeExpired = await expireStaleOrbitRound(round);
    if (maybeExpired) round = maybeExpired;
    if (round.status === 'settled') {
      return {
        roundId: round.roundId,
        won: round.payout > 0,
        payout: round.payout,
        expired: Boolean(round._expired),
        crashMultiplier: round.crashMultiplier,
        cashedOutMultiplier: round.cashedOutMultiplier,
        serverSeed: round.serverSeed,
        serverSeedHash: round.serverSeedHash,
        clientSeed: round.clientSeed,
        nonce: round.nonce,
        profile: publicProfile(player),
      };
    }

    const requestedCashout = Number(input?.cashoutMultiplier ?? 0);
    // Cap the cashout at the time-derived multiplier (+0.02 tolerance for
    // the client's 2-decimal rounding) so a client cannot claim a 5x
    // cashout two seconds into the flight.
    const elapsedSec = Number(input?.elapsedSec);
    const timeCap = Number.isFinite(elapsedSec) && elapsedSec >= 0 && elapsedSec <= 3600
      ? multiplierAtElapsedSec(elapsedSec) + 0.02
      : Infinity;
    const validCashout = Number.isFinite(requestedCashout) && requestedCashout >= 1.01
      ? Math.min(Number(requestedCashout.toFixed(2)), timeCap)
      : 0;

    const won = validCashout >= 1.01 && validCashout <= round.crashMultiplier;
    let payout = won ? Math.round(round.wager * validCashout) : 0;
    // Prevent low-risk 1.01x XP farming: must extract at >= 1.25x for XP
    let baseXp = won && validCashout >= 1.25 ? Math.min(18, Math.round(validCashout * 3)) : 0;

    // P1 skill-based clears: a sector clears after `clearsNeeded`
    // cashouts at/above `clearAt` (counted server-side in questStats from
    // the stored round — the crash RNG is unchanged). Sectors 1-3 need one
    // clear, Sector 4 needs two at 5.0x, Sector 5 needs three at 6.0x.
    const currentStage = Number(player.orbitStage || 1);
    const activeSector = ORBIT_SECTORS.find((s) => s.stage === currentStage);
    let stageCleared = false;
    let nextStage = currentStage;
    let bonusUnlockedItem = '';
    let questStatsPatch = null;
    const clearAt = activeSector ? Number(activeSector.clearAt ?? activeSector.targetMult) : 0;
    const clearsNeeded = activeSector ? Number(activeSector.clearsNeeded || 1) : 1;
    if (won && activeSector && validCashout >= clearAt && round.wager >= activeSector.minWager) {
      const qs = normalizeQuestStats(player.questStats);
      const key = `orbitClears_${currentStage}`;
      const clears = Number(qs[key] || 0) + 1;
      qs[key] = clears;
      questStatsPatch = qs;
      if (clears >= clearsNeeded) {
        stageCleared = true;
        payout += activeSector.coins;
        baseXp += activeSector.xp;
        nextStage = Math.min(ORBIT_SECTORS.length + 1, currentStage + 1);
        if (activeSector.unlockItem) bonusUnlockedItem = activeSector.unlockItem;
      }
    }

    const settled = await db.update(orbitRounds)
      .set({
        status: 'settled',
        cashedOutMultiplier: won ? validCashout : 0,
        payout,
      })
      .where(and(eq(orbitRounds.roundId, roundId), eq(orbitRounds.status, 'committed')))
      .returning()
      .run();

    if (!settled.rows?.length) {
      throw new EndpointError('Round already settled.', { code: 'ALREADY_SETTLED' });
    }

    const xpGain = baseXp;
    const unlocked = normalizeUnlocked(player.unlockedItems);
    if (bonusUnlockedItem && !unlocked.includes(bonusUnlockedItem)) {
      unlocked.push(bonusUnlockedItem);
    }

    const updatedPlayer = await db.update(players)
      .set({
        coins: sql`${players.coins} + ${payout}`,
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        orbitStage: nextStage,
        unlockedItems: unlocked,
        ...(questStatsPatch ? { questStats: questStatsPatch } : {}),
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    await awardSeasonXp(userId, xpGain);
    const finalPlayer = await grantRankUnlocksIfEligible(updatedPlayer.rows?.[0] || player);

    return {
      roundId: round.roundId,
      won,
      payout,
      xpGain,
      stageCleared,
      clearedStageNumber: stageCleared ? currentStage : 0,
      bonusUnlockedItem,
      crashMultiplier: round.crashMultiplier,
      cashedOutMultiplier: won ? validCashout : 0,
      serverSeed: round.serverSeed,
      serverSeedHash: round.serverSeedHash,
      clientSeed: round.clientSeed,
      nonce: round.nonce,
      profile: publicProfile(finalPlayer),
    };
  }

  throw new EndpointError('Unknown Orbit action.', { code: 'BAD_ACTION' });
}
