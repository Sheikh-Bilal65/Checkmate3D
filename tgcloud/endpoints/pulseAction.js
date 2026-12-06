import { db, EndpointError } from 'sdk';
import { and, eq, sql } from 'sdk/db';
import { players, sequenceRuns } from '../schema.js';
import { deriveSequence, randomHex } from '../lib/fairness.js';
import { PULSE_STAGES } from '../lib/progression.js';
import {
  applyVipXpBonus,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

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

    const xpReward = applyVipXpBonus(player, baseXp);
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

  if (action === 'recordPulse') {
    const avgMs = Number.parseInt(String(input?.avgMs ?? 0), 10);
    const trapScore = Number.parseInt(String(input?.trapScore ?? 0), 10);
    const cleanSprint = Boolean(input?.cleanSprint);
    const safeAvg = Number.isFinite(avgMs) && avgMs >= 80 && avgMs <= 2000 ? avgMs : 0;

    let coinGain = safeAvg > 0 ? (cleanSprint && safeAvg <= 265 ? 55 : cleanSprint ? 25 : 10) : (trapScore >= 40 ? Math.min(50, Math.floor(trapScore / 2)) : 0);
    let baseXp = safeAvg > 0 ? (cleanSprint && safeAvg <= 265 ? 14 : 6) : (trapScore >= 40 ? Math.min(18, Math.floor(trapScore / 8)) : 0);

    const currentStage = Number(player.pulseStage || 1);
    let nextStage = currentStage;
    let stageCleared = false;

    if (currentStage === 2 && trapScore >= 85) {
      const s = PULSE_STAGES[1];
      stageCleared = true;
      nextStage = 3;
      coinGain += s.coins;
      baseXp += s.xp;
    } else if (currentStage === 3 && cleanSprint && safeAvg > 0 && safeAvg <= 265) {
      const s = PULSE_STAGES[2];
      stageCleared = true;
      nextStage = 4;
      coinGain += s.coins;
      baseXp += s.xp;
    } else if (currentStage === 5 && cleanSprint && safeAvg > 0 && safeAvg <= 225) {
      const s = PULSE_STAGES[4];
      stageCleared = true;
      nextStage = 6;
      coinGain += s.coins;
      baseXp += s.xp;
    }

    const xpGain = applyVipXpBonus(player, baseXp);
    const updated = await db.update(players)
      .set({
        bestPulseMs: cleanSprint && safeAvg > 0
          ? (player.bestPulseMs > 0 ? Math.min(player.bestPulseMs, safeAvg) : safeAvg)
          : player.bestPulseMs,
        coins: sql`${players.coins} + ${coinGain}`,
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        pulseStage: nextStage,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    const finalPlayer = await grantRankUnlocksIfEligible(updated.rows?.[0] || player);
    return {
      profile: publicProfile(finalPlayer),
      coinGain,
      xpGain,
      stageCleared,
      clearedStageNumber: stageCleared ? currentStage : 0,
    };
  }

  throw new EndpointError('Unknown Pulse action.', { code: 'BAD_ACTION' });
}
