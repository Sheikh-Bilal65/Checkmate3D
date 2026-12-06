// P1 seasons endpoint: season status, tier claims, daily/weekly missions,
// achievements and prestige. All rewards are server-derived and
// ledger-guarded (rewardLedger, credit only on insert). No client input
// ever decides a reward amount or completion — progress is computed from
// server tables (see tgcloud/lib/seasons.js activityCounters).
import { db, EndpointError } from 'sdk';
import { and, eq, sql } from 'sdk/db';
import { players, rewardLedger } from '../schema.js';
import { findUnlockableByItemId } from '../lib/catalog.js';
import { checkRateLimit } from '../lib/rateLimit.js';
import {
  ACHIEVEMENTS,
  PRESTIGE_XP_BASE,
  PRESTIGE_XP_PER_LEVEL,
  WEEKLY_MISSIONS,
  activityCounters,
  awardSeasonXp,
  dailyMissionsFor,
  dayWindowSec,
  ensureSeasonXp,
  prestigeAvailable,
  seasonInfo,
  seasonTierForXp,
  seasonTierReward,
  weekIdFor,
  weekWindowSec,
} from '../lib/seasons.js';
import {
  claimRewardLedger,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  normalizeJsonArray,
  normalizeUnlocked,
  publicProfile,
  telegramUserId,
  utcDay,
} from '../lib/profile.js';

async function claimedKeys(userId) {
  try {
    const rows = await db.select().from(rewardLedger).where(eq(rewardLedger.userId, userId)).limit(500).all();
    return new Set(rows.map((r) => r.rewardKey));
  } catch {
    return new Set();
  }
}

async function grantCoinsXp(userId, coins, xp) {
  const updated = await db.update(players)
    .set({
      coins: sql`${players.coins} + ${Math.max(0, coins || 0)}`,
      totalXp: sql`${players.totalXp} + ${Math.max(0, xp || 0)}`,
    })
    .where(eq(players.userId, userId))
    .returning()
    .run();
  return updated.rows?.[0] || null;
}

async function grantTierItems(userId, itemIds, row) {
  const unlocked = normalizeUnlocked(row.unlockedItems);
  const patch = {};
  let changed = false;
  for (const itemId of itemIds || []) {
    const item = findUnlockableByItemId(itemId);
    if (!item) continue;
    if (!unlocked.includes(itemId)) {
      unlocked.push(itemId);
      changed = true;
    }
    if (item.equipSlot) {
      patch[item.equipSlot] = itemId;
      changed = true;
    }
  }
  if (!changed) return row;
  patch.unlockedItems = unlocked;
  const updated = await db.update(players).set(patch).where(eq(players.userId, userId)).returning().run();
  return updated.rows?.[0] || row;
}

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  await checkRateLimit(userId, 'seasonAction', { limit: 30, windowSec: 60 });
  let player = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  player = await ensureSeasonXp(player);
  const action = typeof input?.action === 'string' ? input.action : 'status';
  const today = utcDay();
  const weekId = weekIdFor();

  if (action === 'status') {
    const dayWin = dayWindowSec();
    const weekWin = weekWindowSec();
    const [dayCounters, weekCounters] = await Promise.all([
      activityCounters(userId, dayWin.start),
      activityCounters(userId, weekWin.start),
    ]);
    const claimed = await claimedKeys(userId);
    const seasonXp = Number(player.seasonXp || 0);
    const tier = seasonTierForXp(seasonXp);
    const dailyClaimed = player.lastDailyDay === today;
    const daily = dailyMissionsFor(today).map((m) => {
      const current = m.metric === 'dailyClaimed' ? (dailyClaimed ? 1 : 0) : Math.min(m.target, Number(dayCounters[m.metric] || 0));
      return { ...m, current, complete: current >= m.target, claimed: claimed.has(`daily_${today}_${m.id}`) };
    });
    const weekly = WEEKLY_MISSIONS.map((m) => {
      const current = Math.min(m.target, Number(weekCounters[m.metric] || 0));
      return { ...m, current, complete: current >= m.target, claimed: claimed.has(`weekly_${weekId}_${m.id}`) };
    });
    const achievements = ACHIEVEMENTS.map((a) => ({
      id: a.id,
      title: a.title,
      description: a.description,
      rewardCoins: a.rewardCoins,
      complete: a.check(player),
      claimed: claimed.has(`ach_${a.id}`),
    }));
    const tiers = [];
    for (let t = 1; t <= 30; t += 1) {
      tiers.push({
        tier: t,
        xpRequired: t * 100,
        free: { ...seasonTierReward(t, 'free'), claimed: claimed.has(`season_${seasonInfo().id}_tier_${t}_free`) },
        premium: { ...seasonTierReward(t, 'premium'), claimed: claimed.has(`season_${seasonInfo().id}_tier_${t}_premium`) },
      });
    }
    return {
      season: seasonInfo(),
      profile: publicProfile(player, today),
      seasonXp,
      tier,
      seasonPass: Boolean(player.seasonPassSeason) && String(player.seasonPassSeason || '') === seasonInfo().id,
      prestige: Number(player.prestige || 0),
      prestigeAvailable: prestigeAvailable(player),
      prestigeNextXp: PRESTIGE_XP_BASE + Number(player.prestige || 0) * PRESTIGE_XP_PER_LEVEL,
      daily,
      weekly,
      achievements,
      tiers,
    };
  }

  if (action === 'claimTier') {
    const tier = Number(input?.tier || 0);
    const track = input?.track === 'premium' ? 'premium' : 'free';
    if (!Number.isInteger(tier) || tier < 1 || tier > 30) {
      throw new EndpointError('Unknown season tier.', { code: 'BAD_TIER' });
    }
    if (seasonTierForXp(Number(player.seasonXp || 0)) < tier) {
      throw new EndpointError('Reach this season tier first.', { code: 'NOT_COMPLETE' });
    }
    if (track === 'premium') {
      const hasPass = Boolean(player.seasonPassSeason) && String(player.seasonPassSeason || '') === seasonInfo().id;
      if (!hasPass) throw new EndpointError('The Season Pass unlocks the premium track.', { code: 'NO_PASS' });
    }
    const reward = seasonTierReward(tier, track);
    if (!(await claimRewardLedger(userId, `season_${seasonInfo().id}_tier_${tier}_${track}`))) {
      throw new EndpointError('Season tier already claimed.', { code: 'ALREADY_CLAIMED' });
    }
    let row = await grantCoinsXp(userId, reward.coins, 0);
    row = await grantTierItems(userId, reward.itemIds, row || player);
    if (reward.hints > 0 || reward.shields > 0) {
      const patched = await db.update(players)
        .set({
          hintsBalance: sql`${players.hintsBalance} + ${reward.hints}`,
          streakShields: sql`${players.streakShields} + ${reward.shields}`,
        })
        .where(eq(players.userId, userId))
        .returning()
        .run();
      row = patched.rows?.[0] || row;
    }
    const finalRow = await grantRankUnlocksIfEligible(row || player);
    return { ok: true, tier, track, reward, profile: publicProfile(finalRow, today) };
  }

  if (action === 'claimDaily' || action === 'claimWeekly') {
    const isDaily = action === 'claimDaily';
    const missionId = typeof input?.missionId === 'string' ? input.missionId.trim() : '';
    const pool = isDaily ? dailyMissionsFor(today) : WEEKLY_MISSIONS;
    const mission = pool.find((m) => m.id === missionId);
    if (!mission) throw new EndpointError('Mission not found for this period.', { code: 'NOT_FOUND' });
    const win = isDaily ? dayWindowSec() : weekWindowSec();
    const counters = await activityCounters(userId, win.start);
    const current = mission.metric === 'dailyClaimed'
      ? (player.lastDailyDay === today ? 1 : 0)
      : Math.min(mission.target, Number(counters[mission.metric] || 0));
    if (current < mission.target) {
      throw new EndpointError('Complete the mission objective first.', { code: 'NOT_COMPLETE' });
    }
    const key = isDaily ? `daily_${today}_${missionId}` : `weekly_${weekId}_${missionId}`;
    if (!(await claimRewardLedger(userId, key))) {
      throw new EndpointError('Mission reward already claimed.', { code: 'ALREADY_CLAIMED' });
    }
    const row = await grantCoinsXp(userId, mission.rewardCoins, mission.rewardXp);
    // Mission XP also counts as season XP (earned in-season, server-side).
    await awardSeasonXp(userId, mission.rewardXp);
    const finalRow = await grantRankUnlocksIfEligible(row || player);
    return { ok: true, missionId, xpGain: mission.rewardXp, coinGain: mission.rewardCoins, profile: publicProfile(finalRow, today) };
  }

  if (action === 'claimAchievement') {
    const achievementId = typeof input?.achievementId === 'string' ? input.achievementId.trim() : '';
    const achievement = ACHIEVEMENTS.find((a) => a.id === achievementId);
    if (!achievement) throw new EndpointError('Achievement not found.', { code: 'NOT_FOUND' });
    if (!achievement.check(player)) {
      throw new EndpointError('Achievement not earned yet.', { code: 'NOT_COMPLETE' });
    }
    if (!(await claimRewardLedger(userId, `ach_${achievementId}`))) {
      throw new EndpointError('Achievement reward already claimed.', { code: 'ALREADY_CLAIMED' });
    }
    const row = await grantCoinsXp(userId, achievement.rewardCoins, 0);
    const finalRow = await grantRankUnlocksIfEligible(row || player);
    return { ok: true, achievementId, coinGain: achievement.rewardCoins, profile: publicProfile(finalRow, today) };
  }

  if (action === 'prestige') {
    const prestige = Number(player.prestige || 0);
    const requiredXp = PRESTIGE_XP_BASE + prestige * PRESTIGE_XP_PER_LEVEL;
    if (Number(player.totalXp || 0) < requiredXp) {
      throw new EndpointError(`Reach ${requiredXp.toLocaleString()} XP to prestige (Level 10 and beyond).`, { code: 'NOT_COMPLETE' });
    }
    if (!(await claimRewardLedger(userId, `prestige_${prestige + 1}`))) {
      throw new EndpointError('Prestige already claimed for this level.', { code: 'ALREADY_CLAIMED' });
    }
    // Guarded reset: only the row still at this prestige level and above
    // the XP threshold is reset, so a racing prestige call cannot reset
    // twice. Lifetime XP goes to 0 (level 1); coins, Elo, stats, unlocked
    // items and season XP are kept.
    const updated = await db.update(players)
      .set({ totalXp: 0, prestige: prestige + 1 })
      .where(and(eq(players.userId, userId), eq(players.prestige, prestige)))
      .returning()
      .run();
    if (!updated.rows?.length) {
      throw new EndpointError('Prestige already applied.', { code: 'CONFLICT' });
    }
    return { ok: true, prestige: prestige + 1, profile: publicProfile(updated.rows[0], today) };
  }

  throw new EndpointError('Unknown season action.', { code: 'BAD_ACTION' });
}
