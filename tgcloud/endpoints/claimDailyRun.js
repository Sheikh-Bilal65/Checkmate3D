import { db, EndpointError } from 'sdk';
import { and, eq, ne, sql } from 'sdk/db';
import { players } from '../schema.js';
import {
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  maybePayReferralReward,
  publicProfile,
  telegramUserId,
  utcDay,
  yesterdayUtcDay,
} from '../lib/profile.js';
import { awardSeasonXp } from '../lib/seasons.js';

const DAILY_XP = 30;
const DAILY_COINS = 120;

export default async function (_input, ctx) {
  const userId = telegramUserId(ctx);
  let existing = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  if (!existing) throw new EndpointError('Could not load your Checkmate3D profile.');
  // Pay a pending referral (both sides) once this referred player
  // qualifies (Level 2), even if getProfile was never re-called.
  existing = await maybePayReferralReward(existing);

  const today = utcDay();
  const yesterday = yesterdayUtcDay();

  let nextStreak = 1;
  let usedShield = false;
  if (existing.lastDailyDay === yesterday) {
    nextStreak = existing.dailyStreak + 1;
  } else if (existing.lastDailyDay && existing.dailyStreak > 0 && existing.streakShields > 0) {
    // Consume one Streak Shield automatically to preserve an existing streak
    nextStreak = existing.dailyStreak + 1;
    usedShield = true;
  }

  const update = await db.update(players)
    .set({
      totalXp: sql`${players.totalXp} + ${DAILY_XP}`,
      coins: sql`${players.coins} + ${DAILY_COINS}`,
      totalRuns: sql`${players.totalRuns} + 1`,
      dailyStreak: nextStreak,
      lastDailyDay: today,
      ...(usedShield ? { streakShields: sql`MAX(0, ${players.streakShields} - 1)` } : {}),
    })
    .where(and(eq(players.userId, userId), ne(players.lastDailyDay, today)))
    .returning()
    .run();

  const updatedRow = update.rows?.[0] ?? await getOrCreatePlayer(userId);
  if (!updatedRow) throw new EndpointError('Could not save your daily run.');
  if (update.rowsAffected > 0) await awardSeasonXp(userId, DAILY_XP);
  const finalRow = await grantRankUnlocksIfEligible(updatedRow);

  return {
    ...publicProfile(finalRow, today),
    awarded: update.rowsAffected > 0,
    usedShield,
    xpAwarded: update.rowsAffected > 0 ? DAILY_XP : 0,
    coinsAwarded: update.rowsAffected > 0 ? DAILY_COINS : 0,
  };
}
