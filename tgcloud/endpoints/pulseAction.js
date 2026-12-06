import { db, EndpointError } from 'sdk';
import { and, eq, sql } from 'sdk/db';
import { players, pulseChallenges, sequenceRuns } from '../schema.js';
import { deriveSequence, randomHex, sha256Hex } from '../lib/fairness.js';
import { PULSE_STAGES } from '../lib/progression.js';
import { awardSeasonXp } from '../lib/seasons.js';
import {
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

// Timing rules shared by submitPulse (and duplicated inline in arenaDuel's
// duelPulseTaps — see the comment there — because importing an endpoint
// from another endpoint risks a circular import).
const MIN_REACTION_MS = 120; // faster than this after a cue is not human
const MAX_REACTION_MS = 2000;
const TRAP_WINDOW_MS = 20 * 1200 + MAX_REACTION_MS;
const SPRINT_WINDOW_MS = 800 + 4 * 1500 + MAX_REACTION_MS;

// Sprint: cues are server-issued. For each cue, the first tap at/after the
// cue time counts; its latency must be 120–2000ms. Any tap before the first
// cue, or any cue with no valid tap, fails the sprint (avgMs 0, clean false).
function scoreSprintTaps(cues, taps) {
  const sorted = [...taps].sort((a, b) => a.atMs - b.atMs);
  if (sorted.length > 0 && sorted[0].atMs < cues[0].atMs) {
    return { avgMs: 0, clean: false };
  }
  const latencies = [];
  for (const cue of cues) {
    const tap = sorted.find((t) => t.atMs >= cue.atMs);
    if (!tap) return { avgMs: 0, clean: false };
    const latency = tap.atMs - cue.atMs;
    if (latency < MIN_REACTION_MS || latency > MAX_REACTION_MS) return { avgMs: 0, clean: false };
    latencies.push(latency);
  }
  const avgMs = Math.round(latencies.reduce((sum, v) => sum + v, 0) / latencies.length);
  return { avgMs, clean: true };
}

// Trap: +5 per trap cell tapped in its 120–2000ms window (once per entry),
// -3 per decoy cell tapped in its window, clamped to 0..100. Taps outside
// every entry window are ignored.
function scoreTrapTaps(schedule, taps) {
  let score = 0;
  for (const entry of schedule) {
    const hit = taps.some(
      (t) =>
        Number(t.cell) === Number(entry.cell)
        && t.atMs >= entry.atMs + MIN_REACTION_MS
        && t.atMs <= entry.atMs + MAX_REACTION_MS,
    );
    if (!hit) continue;
    score += entry.isTrap ? 5 : -3;
  }
  return Math.max(0, Math.min(100, score));
}

function normalizeTaps(input) {
  if (!Array.isArray(input)) return null;
  const taps = [];
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') return null;
    const atMs = Number(raw.atMs);
    if (!Number.isFinite(atMs) || atMs < 0) return null;
    const tap = { atMs: Math.round(atMs) };
    if (raw.cell !== undefined) {
      const cell = Number(raw.cell);
      if (!Number.isInteger(cell) || cell < 0 || cell > 8) return null;
      tap.cell = cell;
    }
    taps.push(tap);
  }
  // Taps must be monotonic (non-decreasing) — a shuffled/replayed tap list
  // is rejected outright.
  for (let i = 1; i < taps.length; i += 1) {
    if (taps[i].atMs < taps[i - 1].atMs) return null;
  }
  return taps;
}

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const player = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  const action = typeof input?.action === 'string' ? input.action : '';

  if (action === 'startSequence') {
    const runId = `seq_${Date.now()}_${randomHex(4)}`;
    const seed = randomHex(16);
    const sequence = await deriveSequence(seed, 30);

    await db.insert(sequenceRuns)
      .values({
        runId,
        userId,
        seed,
        sequence,
        status: 'active',
        score: 0,
        createdAt: Math.floor(Date.now() / 1000),
      })
      .run();

    return {
      runId,
      round: 1,
      pattern: sequence.slice(0, 3),
    };
  }

  if (action === 'submitSequence') {
    const runId = typeof input?.runId === 'string' ? input.runId.trim() : '';
    const taps = Array.isArray(input?.taps) ? input.taps : [];
    const run = await db.select()
      .from(sequenceRuns)
      .where(and(eq(sequenceRuns.runId, runId), eq(sequenceRuns.userId, userId)))
      .get();

    if (!run || run.status !== 'active') {
      throw new EndpointError('Sequence run is no longer active.', { code: 'NOT_ACTIVE' });
    }

    const expectedLen = run.score + 3;
    const expected = Array.isArray(run.sequence) ? run.sequence.slice(0, expectedLen) : [];
    const valid =
      taps.length === expected.length &&
      expected.every((val, idx) => Number(taps[idx]) === val);

    if (!valid) {
      await db.update(sequenceRuns)
        .set({ status: 'completed' })
        .where(eq(sequenceRuns.runId, runId))
        .run();

      return {
        ok: false,
        gameOver: true,
        finalScore: run.score,
        expectedPattern: expected,
        profile: publicProfile(player),
      };
    }

    const nextScore = run.score + 1;
    const clearedAll = nextScore + 3 > run.sequence.length;
    // Rounds 1-2 warmups pay small amounts; real payouts ramp at Round 3+
    let coinReward = nextScore >= 3 ? 18 + nextScore * 3 : 5;
    let baseXp = nextScore >= 3 ? 6 : 1;

    const currentStage = Number(player.pulseStage || 1);
    let nextStage = currentStage;
    let stageCleared = false;
    let bonusHints = 0;

    if (currentStage === 1 && nextScore >= 5) {
      const s = PULSE_STAGES[0];
      stageCleared = true;
      nextStage = 2;
      coinReward += s.coins;
      baseXp += s.xp;
    } else if (currentStage === 4 && nextScore >= 8) {
      const s = PULSE_STAGES[3];
      stageCleared = true;
      nextStage = 5;
      coinReward += s.coins;
      baseXp += s.xp;
      bonusHints = s.grantHints || 0;
    }

    await db.update(sequenceRuns)
      .set({
        score: nextScore,
        status: clearedAll ? 'completed' : 'active',
      })
      .where(eq(sequenceRuns.runId, runId))
      .run();

    const xpReward = baseXp;
    const updatedPlayer = await db.update(players)
      .set({
        coins: sql`${players.coins} + ${coinReward}`,
        totalXp: sql`${players.totalXp} + ${xpReward}`,
        pulseStage: nextStage,
        hintsBalance: sql`${players.hintsBalance} + ${bonusHints}`,
        bestSequenceScore: sql`MAX(${players.bestSequenceScore}, ${nextScore})`,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    await awardSeasonXp(userId, xpReward);
    const finalPlayer = await grantRankUnlocksIfEligible(updatedPlayer.rows?.[0] || player);
    return {
      ok: true,
      gameOver: clearedAll,
      score: nextScore,
      round: nextScore + 1,
      coinReward,
      xpReward,
      stageCleared,
      clearedStageNumber: stageCleared ? currentStage : 0,
      nextPattern: clearedAll ? [] : run.sequence.slice(0, nextScore + 3),
      profile: publicProfile(finalPlayer),
    };
  }

  if (action === 'startPulseChallenge') {
    const kind = input?.kind === 'sprint' ? 'sprint' : 'trap';
    const seed = randomHex(16);
    let schedule;
    if (kind === 'sprint') {
      schedule = Array.from({ length: 5 }, (_, i) => ({ atMs: 800 + i * 1500 }));
    } else {
      schedule = [];
      for (let i = 0; i < 20; i += 1) {
        const hash = await sha256Hex(`${seed}:trap:${i}`);
        schedule.push({
          cell: parseInt(hash.slice(0, 8), 16) % 9,
          isTrap: parseInt(hash.slice(8, 16), 16) % 5 < 3, // ~60% traps
          atMs: i * 1200,
        });
      }
    }
    const challengeId = `pls_${Date.now()}_${randomHex(4)}`;
    await db.insert(pulseChallenges)
      .values({
        challengeId,
        userId,
        kind,
        schedule,
        issuedAt: Date.now(),
        status: 'active',
        createdAt: Math.floor(Date.now() / 1000),
      })
      .run();
    return { challengeId, kind, schedule };
  }

  if (action === 'submitPulse') {
    const challengeId = typeof input?.challengeId === 'string' ? input.challengeId.trim() : '';
    const challenge = await db.select()
      .from(pulseChallenges)
      .where(and(eq(pulseChallenges.challengeId, challengeId), eq(pulseChallenges.userId, userId)))
      .get();
    if (!challenge) throw new EndpointError('Pulse challenge not found.', { code: 'NOT_FOUND' });
    if (challenge.status !== 'active') throw new EndpointError('Pulse challenge already submitted.', { code: 'NOT_ACTIVE' });

    const taps = normalizeTaps(input?.taps);
    if (!taps) throw new EndpointError('Invalid taps.', { code: 'BAD_TAPS' });
    const windowMs = challenge.kind === 'sprint' ? SPRINT_WINDOW_MS : TRAP_WINDOW_MS;
    if (taps.some((t) => t.atMs > windowMs)) {
      throw new EndpointError('Taps outside the challenge window.', { code: 'BAD_TAPS' });
    }

    const schedule = Array.isArray(challenge.schedule) ? challenge.schedule : [];
    let avgMs = 0;
    let cleanSprint = false;
    let trapScore = 0;
    if (challenge.kind === 'sprint') {
      const result = scoreSprintTaps(schedule, taps);
      avgMs = result.avgMs;
      cleanSprint = result.clean;
    } else {
      trapScore = scoreTrapTaps(schedule, taps);
    }

    // Close the challenge atomically: only the first submitter gets credit.
    const closed = await db.update(pulseChallenges)
      .set({ status: 'completed' })
      .where(and(eq(pulseChallenges.challengeId, challengeId), eq(pulseChallenges.status, 'active')))
      .returning()
      .run();
    if (!closed.rows?.length) throw new EndpointError('Pulse challenge already submitted.', { code: 'CONFLICT' });

    // Rewards mirror the old recordPulse economics, but every input is
    // server-computed now. A failed sprint (avgMs 0 / not clean) earns no
    // sprint stage credit.
    let coinGain = 0;
    let baseXp = 0;
    if (challenge.kind === 'sprint' && cleanSprint && avgMs > 0) {
      coinGain = avgMs <= 265 ? 55 : 25;
      baseXp = avgMs <= 265 ? 14 : 6;
    } else if (challenge.kind === 'trap' && trapScore >= 40) {
      coinGain = Math.min(50, Math.floor(trapScore / 2));
      baseXp = Math.min(18, Math.floor(trapScore / 8));
    }

    const currentStage = Number(player.pulseStage || 1);
    let nextStage = currentStage;
    let stageCleared = false;

    if (currentStage === 2 && challenge.kind === 'trap' && trapScore >= 85) {
      const s = PULSE_STAGES[1];
      stageCleared = true;
      nextStage = 3;
      coinGain += s.coins;
      baseXp += s.xp;
    } else if (currentStage === 3 && challenge.kind === 'sprint' && cleanSprint && avgMs > 0 && avgMs <= 265) {
      const s = PULSE_STAGES[2];
      stageCleared = true;
      nextStage = 4;
      coinGain += s.coins;
      baseXp += s.xp;
    } else if (currentStage === 5 && challenge.kind === 'sprint' && cleanSprint && avgMs > 0 && avgMs <= 225) {
      const s = PULSE_STAGES[4];
      stageCleared = true;
      nextStage = 6;
      coinGain += s.coins;
      baseXp += s.xp;
    }

    const xpGain = baseXp;
    const updated = await db.update(players)
      .set({
        bestPulseMs: cleanSprint && avgMs > 0
          ? (player.bestPulseMs > 0 ? Math.min(player.bestPulseMs, avgMs) : avgMs)
          : player.bestPulseMs,
        coins: sql`${players.coins} + ${coinGain}`,
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        pulseStage: nextStage,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    await awardSeasonXp(userId, xpGain);
    const finalPlayer = await grantRankUnlocksIfEligible(updated.rows?.[0] || player);
    return {
      profile: publicProfile(finalPlayer),
      coinGain,
      xpGain,
      avgMs,
      trapScore,
      cleanSprint,
      stageCleared,
      clearedStageNumber: stageCleared ? currentStage : 0,
    };
  }

  if (action === 'recordPulse') {
    throw new EndpointError('recordPulse removed: scores are server-recorded. Use startPulseChallenge/submitPulse.', { code: 'BAD_ACTION' });
  }

  throw new EndpointError('Unknown Pulse action.', { code: 'BAD_ACTION' });
}
