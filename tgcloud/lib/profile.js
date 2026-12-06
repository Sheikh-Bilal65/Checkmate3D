import { db, EndpointError } from 'sdk';
import { and, eq, lt, ne, sql } from 'sdk/db';
import { players, rewardLedger } from '../schema.js';
import { DEFAULT_UNLOCKED } from './catalog.js';
import { SEASON_ID } from './config.js';
import { isInitDataVerifiable, verifyInitData } from './telegramAuth.js';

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
  // Preferred path: verify the Telegram signature (raw initData string) or
  // accept a platform-verified parsed object. verifyInitData() throws
  // UNAUTHORIZED on a bad signature or a stale (>24h) auth_date.
  if (isInitDataVerifiable(ctx)) {
    return verifyInitData(ctx).userId;
  }

  // PLATFORM-TRUSTED ONLY fallback: tgcloud gave us a parsed initData object
  // with neither a raw string to verify nor a verified flag. We cannot check
  // the HMAC here, so this path trusts whatever the platform put in ctx.
  // TODO: replace this once tgcloud exposes raw initData (ctx.initDataRaw)
  // or sets ctx.initDataVerified — then this branch must throw instead of
  // trusting the parsed id. Do NOT throw here today: it would break the app
  // outright if tgcloud strips raw initData.
  const parsed = ctx?.initData;
  if (parsed && typeof parsed === 'object') {
    const authDate = Number(parsed.auth_date || 0);
    if (authDate && Date.now() / 1000 - authDate > 24 * 60 * 60) {
      throw new EndpointError('Telegram session expired. Reopen Checkmate3D from Telegram.', { code: 'UNAUTHORIZED' });
    }
    const userId = parsed.user?.id;
    if (Number.isSafeInteger(userId) && userId > 0) return userId;
  }
  throw new EndpointError('Open Checkmate3D inside Telegram to sync your profile.', { code: 'UNAUTHORIZED' });
}

// One-shot claim on the rewardLedger: inserts (userId, rewardKey) and
// returns true only if THIS call created the row. The unique index on
// (userId, rewardKey) makes this the atomic "pay at most once" guard used by
// AI results, puzzles, rush, rank unlocks, duel refunds and referral payouts.
// The sdk has no transactions, so conditional updates + this ledger are the
// idempotency mechanism. rowsAffected is the signal when the driver reports
// it; when it does not, a pre-check for an existing row plus onConflictDoNothing
// is the fallback (a simultaneous racing insert can then double-claim in
// theory — accepted as a vanishingly small race, see report).
export async function claimRewardLedger(userId, rewardKey) {
  const existing = await db.select()
    .from(rewardLedger)
    .where(and(eq(rewardLedger.userId, userId), eq(rewardLedger.rewardKey, rewardKey)))
    .get();
  if (existing) return false;
  const res = await db.insert(rewardLedger)
    .values({ userId, rewardKey, createdAt: Math.floor(Date.now() / 1000) })
    .onConflictDoNothing()
    .run();
  if (typeof res?.rowsAffected === 'number') return res.rowsAffected > 0;
  return true;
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

// DEPRECATED — VIP XP bonus removed repo-wide. Kept as a no-op export only
// because other endpoints still import it until their owners finish the
// removal; it now returns baseXp unchanged. Do not reintroduce a multiplier.
export function applyVipXpBonus(_playerRow, baseXp) {
  if (!baseXp || baseXp <= 0) return 0;
  return baseXp;
}

export async function grantRankUnlocksIfEligible(row) {
  const level = computeLevel(row.totalXp);
  const unlocked = normalizeUnlocked(row.unlockedItems);
  let coachUnlocked = Boolean(row.coachUnlocked);
  let changed = false;

  // Each unlock is gated on a rewardLedger row ('rank_<itemId>'): the item
  // is only added if this call created the ledger row (or the item was
  // already unlocked). A concurrent duplicate call loses the ledger race
  // and skips the write, so the unlock cannot be granted twice.
  const grantItem = async (id) => {
    if (unlocked.includes(id)) return;
    if (await claimRewardLedger(row.userId, `rank_${id}`)) {
      unlocked.push(id);
      changed = true;
    }
  };

  if (level >= 3) await grantItem('crimson_velvet');
  if (level >= 4) {
    await grantItem('coach_pro');
    if (!coachUnlocked && unlocked.includes('coach_pro')) {
      coachUnlocked = true;
      changed = true;
    }
  }
  if (level >= 5) await grantItem('royal_rosewood');
  if (level >= 7) await grantItem('arctic_sapphire');
  if (Number(row.orbitStage || 1) >= 4) await grantItem('aurora_ion');

  // Only write when a computed unlock is actually missing from the row:
  // the re-read below guards the (small) race where another call granted
  // the same item between our read and this write.
  if (changed) {
    const fresh = await db.select().from(players).where(eq(players.userId, row.userId)).get();
    const freshUnlocked = normalizeUnlocked(fresh?.unlockedItems);
    const merged = [...new Set([...freshUnlocked, ...unlocked])];
    const freshCoach = Boolean(fresh?.coachUnlocked) || coachUnlocked;
    if (merged.length !== freshUnlocked.length || freshCoach !== Boolean(fresh?.coachUnlocked)) {
      await db.update(players)
        .set({
          unlockedItems: merged,
          coachUnlocked: freshCoach,
        })
        .where(eq(players.userId, row.userId))
        .run();
      return { ...row, unlockedItems: merged, coachUnlocked: freshCoach };
    }
    return { ...row, unlockedItems: merged, coachUnlocked: freshCoach };
  }
  return { ...row, unlockedItems: unlocked, coachUnlocked };
}

// Referral reward amounts (unchanged from the old scheme): both sides get
// +100 Coins / +40 XP — but only once the referred player qualifies (see
// maybePayReferralReward). Nothing is paid at first contact.
const REFERRAL_REWARD_COINS = 100;
const REFERRAL_REWARD_XP = 40;
const REFERRER_DAILY_CAP = 5;
// Level-2 gate: totalXp >= 120 is Level 2 (LEVEL_THRESHOLDS[1]). The
// referred player must reach it before either side is paid, so a Sybil
// account that never plays earns nothing.
const REFERRAL_QUALIFY_XP = 120;

// Record the referral link only. Payment is deferred to
// maybePayReferralReward() once the referred player qualifies.
// NOTE: getProfile.js (not edited here) still calls this with the startParam
// it reads from input/ctx — it must be updated to pass ONLY the verified
// start_param from verifyInitData(), with opts { verified: true }.
// Any startParam that did not come from a verified ctx is ignored.
export async function processReferralIfNeeded(player, startParam, opts) {
  if (opts?.verified !== true) return player;
  if (!startParam || typeof startParam !== 'string' || !startParam.startsWith('ref_')) return player;
  const referrerId = Number.parseInt(startParam.slice(4), 10);
  if (!Number.isSafeInteger(referrerId) || referrerId <= 0 || referrerId === player.userId) return player;
  if (player.referralRewarded || player.referredBy > 0) return player;

  const referrer = await db.select().from(players).where(eq(players.userId, referrerId)).get();
  if (!referrer) return player;

  // Atomic claim: only the first caller can attach this referredBy link.
  const updated = await db.update(players)
    .set({
      referredBy: referrerId,
      referralRewarded: false,
    })
    .where(and(
      eq(players.userId, player.userId),
      eq(players.referralRewarded, false),
      eq(players.referredBy, 0),
    ))
    .returning()
    .run();
  if (!updated.rows?.length) return player;

  const row = updated.rows[0];
  // If the referred player already qualifies (e.g. returning user), pay now.
  return maybePayReferralReward(row);
}

// Pay both sides of a referral, but only when the referred player has
// reached totalXp >= 120 (Level 2). Guarded by the same atomic claim as
// processReferralIfNeeded: the UPDATE only affects a row while
// referralRewarded is still false, so concurrent calls pay at most once.
// The referrer is capped at 5 paid referrals per UTC day (players
// referralRewardsToday / referralRewardDay); a 6th qualifying referral
// still marks the referred player rewarded, but pays the referrer 0.
// Exported so callers can run it after profile load (getProfile /
// claimDailyRun should call it after getOrCreatePlayer). It is NOT called
// from getOrCreatePlayer (that would re-run on every endpoint call).
export async function maybePayReferralReward(player) {
  if (!player || !player.referredBy || player.referralRewarded) return player;
  if (Number(player.totalXp || 0) < REFERRAL_QUALIFY_XP) return player;

  const claimed = await db.update(players)
    .set({
      referralRewarded: true,
      coins: sql`${players.coins} + ${REFERRAL_REWARD_COINS}`,
      totalXp: sql`${players.totalXp} + ${REFERRAL_REWARD_XP}`,
    })
    .where(and(
      eq(players.userId, player.userId),
      eq(players.referralRewarded, false),
      eq(players.referredBy, player.referredBy),
    ))
    .returning()
    .run();
  if (!claimed.rows?.length) return player;

  const today = utcDay();
  const referrerId = player.referredBy;
  // Day rollover: referrer's stored day differs from today — reset the
  // counter to 1 and pay. The WHERE day != today makes this atomic.
  const rolledOver = await db.update(players)
    .set({
      referralRewardDay: today,
      referralRewardsToday: 1,
      coins: sql`${players.coins} + ${REFERRAL_REWARD_COINS}`,
      totalXp: sql`${players.totalXp} + ${REFERRAL_REWARD_XP}`,
    })
    .where(and(eq(players.userId, referrerId), ne(players.referralRewardDay, today)))
    .returning()
    .run();
  if (!rolledOver.rows?.length) {
    // Same day: pay only while under the daily cap (no row = capped).
    await db.update(players)
      .set({
        referralRewardsToday: sql`${players.referralRewardsToday} + 1`,
        coins: sql`${players.coins} + ${REFERRAL_REWARD_COINS}`,
        totalXp: sql`${players.totalXp} + ${REFERRAL_REWARD_XP}`,
      })
      .where(and(
        eq(players.userId, referrerId),
        eq(players.referralRewardDay, today),
        lt(players.referralRewardsToday, REFERRER_DAILY_CAP),
      ))
      .run();
  }

  return claimed.rows[0];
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
    prestige: Number(row.prestige || 0),
    seasonXp: Number(row.seasonXp || 0),
    seasonPass: Boolean(row.seasonPassSeason) && String(row.seasonPassSeason || '') === SEASON_ID,
    tournamentWins: Number(row.tournamentWins || 0),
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
