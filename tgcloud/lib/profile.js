import { db, EndpointError } from 'sdk';
import { eq, sql } from 'sdk/db';
import { players } from '../schema.js';
import { DEFAULT_UNLOCKED } from './catalog.js';

export const LEVEL_THRESHOLDS = [
  0,     // Lv 1
  120,   // Lv 2
  300,   // Lv 3
  580,   // Lv 4
  980,   // Lv 5
  1500,  // Lv 6
  2200,  // Lv 7
  3100,  // Lv 8
  4200,  // Lv 9
  5500,  // Lv 10
];

export function computeLevel(totalXp) {
  const xp = Math.max(0, Number(totalXp || 0));
  let lvl = 1;
  for (let i = 1; i < LEVEL_THRESHOLDS.length; i += 1) {
    if (xp >= LEVEL_THRESHOLDS[i]) lvl = i + 1;
    else break;
  }
  if (xp > LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1]) {
    lvl = LEVEL_THRESHOLDS.length + Math.floor((xp - LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1]) / 1500);
  }
  return lvl;
}

export function utcDay(date = new Date()) {
  return date.toISOString().slice(0, 10);
}

export function yesterdayUtcDay() {
  return utcDay(new Date(Date.now() - 24 * 60 * 60 * 1000));
}

export function telegramUserId(ctx) {
  const userId = ctx?.initData?.user?.id;
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new EndpointError('Open Checkmate3D inside Telegram to sync your profile.', { code: 'UNAUTHORIZED' });
  }
  return userId;
}

export function extractDisplayName(user) {
  if (!user) return 'Player';
  const first = typeof user.first_name === 'string' ? user.first_name.trim() : '';
  const username = typeof user.username === 'string' ? user.username.trim() : '';
  const label = first || (username ? `@${username}` : 'Player');
  return label.slice(0, 28);
}

export function normalizeJsonArray(raw, fallback = []) {
  let list = [];
  if (Array.isArray(raw)) list = raw;
  else if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = [];
    }
  }
  const set = new Set([...fallback, ...list]);
  return [...set];
}

export function normalizeUnlocked(raw) {
  return normalizeJsonArray(raw, DEFAULT_UNLOCKED);
}

export function normalizeQuestStats(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return { ...raw };
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
    } catch {
      return {};
    }
  }
  return {};
}

export async function getOrCreatePlayer(userId, displayName = '') {
  await db.insert(players)
    .values({
      userId,
      username: '',
      displayName: displayName || `Player ${String(userId).slice(-4)}`,
      bio: '',
      totalXp: 0,
      totalRuns: 0,
      dailyStreak: 0,
      lastDailyDay: '',
      coins: 250,
      chessElo: 1200,
      streakShields: 0,
      hintsBalance: 1,
      equippedChessSkin: 'obsidian_volt',
      equippedRocketSkin: 'solar_carbon',
      equippedFrame: 'standard',
      unlockedItems: DEFAULT_UNLOCKED,
      defeatedBots: [],
      claimedMissions: [],
      questStats: {},
    })
    .onConflictDoNothing()
    .run();

  const existing = await db.select().from(players).where(eq(players.userId, userId)).get();
  if (displayName && existing && !existing.username) {
    await db.update(players)
      .set({ displayName })
      .where(eq(players.userId, userId))
      .run();
    return { ...existing, displayName };
  }

  return existing;
}

export function applyVipXpBonus(playerRow, baseXp) {
  if (!baseXp || baseXp <= 0) return 0;
  return playerRow?.equippedFrame === 'crown_vip' ? Math.ceil(baseXp * 1.25) : baseXp;
}

export async function grantRankUnlocksIfEligible(row) {
  const level = computeLevel(row.totalXp);
  const unlocked = normalizeUnlocked(row.unlockedItems);
  let coachUnlocked = Boolean(row.coachUnlocked);
  let changed = false;

  const grantItem = (id) => {
    if (!unlocked.includes(id)) {
      unlocked.push(id);
      changed = true;
    }
  };

  if (level >= 3) grantItem('crimson_velvet');
  if (level >= 4) {
    grantItem('coach_pro');
    if (!coachUnlocked) {
      coachUnlocked = true;
      changed = true;
    }
  }
  if (level >= 5) grantItem('royal_rosewood');
  if (level >= 7) grantItem('arctic_sapphire');
  if (Number(row.orbitStage || 1) >= 4) grantItem('aurora_ion');

  if (changed) {
    await db.update(players)
      .set({
        unlockedItems: unlocked,
        coachUnlocked,
      })
      .where(eq(players.userId, row.userId))
      .run();
    return { ...row, unlockedItems: unlocked, coachUnlocked };
  }
  return { ...row, unlockedItems: unlocked, coachUnlocked };
}

export async function processReferralIfNeeded(player, startParam) {
  if (!startParam || typeof startParam !== 'string' || !startParam.startsWith('ref_')) return player;
  const referrerId = Number.parseInt(startParam.slice(4), 10);
  if (!Number.isSafeInteger(referrerId) || referrerId <= 0 || referrerId === player.userId) return player;
  if (player.referralRewarded || player.referredBy > 0) return player;

  const referrer = await db.select().from(players).where(eq(players.userId, referrerId)).get();
  if (!referrer) return player;

  const updated = await db.update(players)
    .set({
      referredBy: referrerId,
      referralRewarded: true,
      coins: sql`${players.coins} + 100`,
      totalXp: sql`${players.totalXp} + 40`,
    })
    .where(eq(players.userId, player.userId))
    .returning()
    .run();

  await db.update(players)
    .set({
      coins: sql`${players.coins} + 100`,
      totalXp: sql`${players.totalXp} + 40`,
    })
    .where(eq(players.userId, referrerId))
    .run();

  return updated.rows?.[0] || player;
}

export function publicProfile(row, today = utcDay()) {
  const unlocked = normalizeUnlocked(row.unlockedItems);
  const level = computeLevel(row.totalXp);
  const defeatedBots = normalizeJsonArray(row.defeatedBots, []);
  const claimedMissions = normalizeJsonArray(row.claimedMissions, []);
  const questStats = normalizeQuestStats(row.questStats);

  return {
    userId: row.userId,
    username: row.username || '',
    displayName: row.displayName || `Player ${String(row.userId).slice(-4)}`,
    bio: row.bio || '',
    totalXp: row.totalXp,
    level,
    totalRuns: row.totalRuns,
    dailyStreak: row.dailyStreak,
    lastDailyDay: row.lastDailyDay || null,
    dailyClaimed: row.lastDailyDay === today,
    coins: row.coins,
    chessElo: row.chessElo,
    chessWins: row.chessWins,
    chessLosses: row.chessLosses,
    chessDraws: row.chessDraws,
    puzzlesSolved: row.puzzlesSolved,
    dailyPuzzleClaimed: row.lastPuzzleDay === today,
    dailyRefillClaimed: row.lastRefillDay === today,
    streakShields: row.streakShields,
    hintsBalance: row.hintsBalance,
    equippedChessSkin: row.equippedChessSkin,
    equippedRocketSkin: row.equippedRocketSkin,
    equippedFrame: row.equippedFrame,
    unlockedItems: unlocked,
    bestSequenceScore: row.bestSequenceScore,
    bestPulseMs: row.bestPulseMs,
    bestPuzzleRush: Number(row.bestPuzzleRush || 0),
    chessStage: Number(row.chessStage || 1),
    orbitStage: Number(row.orbitStage || 1),
    minesStage: Number(row.minesStage || 1),
    pulseStage: Number(row.pulseStage || 1),
    variantsWon: Number(row.variantsWon || 0),
    coachUnlocked: Boolean(row.coachUnlocked) || unlocked.includes('coach_pro') || level >= 4,
    defeatedBots,
    claimedMissions,
    questStats,
  };
}
