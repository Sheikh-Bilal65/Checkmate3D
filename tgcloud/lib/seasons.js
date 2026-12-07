// P1 seasons, rotating missions, achievements and prestige.
//
// Design rules (P0 patterns, do not weaken them):
// - NOTHING here trusts the client. Mission/achievement progress is
//   computed server-side from server-stored tables (chessMatches,
//   puzzleSessions, aiGames, orbitRounds, minesGames, sequenceRuns,
//   pulseChallenges, rushSessions) for the UTC day/week window.
// - Every reward is granted at most once via the rewardLedger
//   (unique userId+rewardKey, credit only on insert) — see seasonAction.js.
// - Season XP is separate from lifetime XP and is awarded only by
//   awardSeasonXp(), called from the server reward paths after they have
//   already validated the game. No XP is sold: the premium track is
//   cosmetic skins/frames + coins only, never an XP multiplier or a
//   gameplay advantage (VIP stays cosmetic-only, see P0).
import { db } from 'sdk';
import { and, desc, eq, gte, sql } from 'sdk/db';
import {
  aiGames,
  chessMatches,
  minesGames,
  orbitRounds,
  players,
  pulseChallenges,
  puzzleSessions,
  rushSessions,
  sequenceRuns,
} from '../schema.js';
import { utcDay } from './profile.js';
import { SEASON_ID } from './config.js';

// Season S1: 6 weeks, Mon 2026-12-14 00:00 UTC – Mon 2027-01-25 00:00 UTC.
// To start the next season, bump SEASON_ID in tgcloud/lib/config.js and
// these dates, and add the new pass SKU to tgcloud/lib/catalog.js. Season
// XP is per-season (see awardSeasonXp / ensureSeasonXp): a new SEASON_ID
// resets everyone's seasonXp to 0 on first award/load.
export const SEASON_NAME = 'Season 1 — Crown Rising';
export const SEASON_START_ISO = '2026-12-14T00:00:00Z';
export const SEASON_END_ISO = '2027-01-25T00:00:00Z';
export const SEASON_START_SEC = Math.floor(Date.parse(SEASON_START_ISO) / 1000);
export const SEASON_END_SEC = Math.floor(Date.parse(SEASON_END_ISO) / 1000);
export const SEASON_TIER_XP = 100;
export const SEASON_TIER_COUNT = 30;

export function seasonInfo(nowMs = Date.now()) {
  return {
    id: SEASON_ID,
    name: SEASON_NAME,
    startsAt: SEASON_START_SEC,
    endsAt: SEASON_END_SEC,
    active: nowMs >= SEASON_START_SEC * 1000 && nowMs < SEASON_END_SEC * 1000,
    tierXp: SEASON_TIER_XP,
    tierCount: SEASON_TIER_COUNT,
  };
}

// Tier rewards. Free track: coins + occasional hints/shields. Premium
// track (season pass, Stars): more coins + the same consumables + cosmetic
// skins/frames at tiers 15/25/30 — the only exclusive items in the season.
// No tier grants XP, XP multipliers, or any gameplay advantage.
export function seasonTierReward(tier, track) {
  const t = Math.max(1, Math.min(SEASON_TIER_COUNT, Number(tier) || 1));
  if (track === 'premium') {
    return {
      coins: 60 + t * 15,
      hints: t % 5 === 0 ? 3 : 0,
      shields: t % 10 === 0 ? 2 : 0,
      itemIds:
        t === 15 ? ['solar_flare']
        : t === 25 ? ['imperial_marble']
        : t === 30 ? ['cyber_emerald', 'crown_vip']
        : [],
    };
  }
  return {
    coins: 40 + t * 10,
    hints: t % 5 === 0 ? 2 : 0,
    shields: t % 10 === 0 ? 1 : 0,
    itemIds: [],
  };
}

export function seasonTierForXp(seasonXp) {
  return Math.max(0, Math.min(SEASON_TIER_COUNT, Math.floor(Math.max(0, Number(seasonXp) || 0) / SEASON_TIER_XP)));
}

// --- Season XP ------------------------------------------------------------
// Award season XP after a server-validated reward. Best-effort: a season
// failure must never break the underlying game reward, so callers wrap this
// in try/catch. The two-step update handles season rollover: the first
// award in a new season resets seasonXp instead of adding to the old
// season's total. A race between two first-awards in a new season can
// under-count by one award — accepted, season XP is a progression display,
// and the lifetime-XP ledger guards are the hard guarantees.
export async function awardSeasonXp(userId, xp) {
  const amount = Math.max(0, Math.floor(Number(xp) || 0));
  if (!amount) return;
  try {
    const bumped = await db.update(players)
      .set({ seasonXp: sql`${players.seasonXp} + ${amount}` })
      .where(and(eq(players.userId, userId), eq(players.seasonXpSeason, SEASON_ID)))
      .returning()
      .run();
    if (bumped.rows?.length) return;
    await db.update(players)
      .set({ seasonXp: amount, seasonXpSeason: SEASON_ID })
      .where(and(eq(players.userId, userId), sql`${players.seasonXpSeason} != ${SEASON_ID}`))
      .run();
  } catch {
    // Best-effort: season XP must never fail a game reward.
  }
}

// Reset a stale season on profile load so a new season starts at 0.
export async function ensureSeasonXp(row) {
  if (!row || row.seasonXpSeason === SEASON_ID) return row;
  try {
    const updated = await db.update(players)
      .set({ seasonXp: 0, seasonXpSeason: SEASON_ID })
      .where(and(eq(players.userId, row.userId), eq(players.seasonXpSeason, row.seasonXpSeason || '')))
      .returning()
      .run();
    return updated.rows?.[0] || { ...row, seasonXp: 0, seasonXpSeason: SEASON_ID };
  } catch {
    return row;
  }
}

// --- Week helpers ----------------------------------------------------------
export function mondayOfWeek(date = new Date()) {
  const d = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const dow = (d.getUTCDay() + 6) % 7; // Mon = 0
  d.setUTCDate(d.getUTCDate() - dow);
  return d;
}

export function weekIdFor(date = new Date()) {
  return mondayOfWeek(date).toISOString().slice(0, 10);
}

export function weekWindowSec(date = new Date()) {
  const start = Math.floor(mondayOfWeek(date).getTime() / 1000);
  return { start, end: start + 7 * 24 * 60 * 60 };
}

export function dayWindowSec(date = new Date()) {
  const start = Math.floor(Date.parse(`${utcDay(date)}T00:00:00Z`) / 1000);
  return { start, end: start + 24 * 60 * 60 };
}

// --- Server-derived activity counters --------------------------------------
// Every counter reads ONLY server-stored tables for the window. `sinceSec`
// is a UTC epoch; counts are deliberately computed in JS over the window's
// rows (bounded by limit 200) so the sdk's limited query API is not a
// blocker. At launch scale this is fine; if a window ever exceeds 200 rows
// for one player, counts saturate — progress can only under-count, never
// over-pay beyond the ledger-guarded claim.
async function countRows(table, userIdCol, userId, sinceSec, extraFilter) {
  try {
    const rows = await db.select()
      .from(table)
      .where(and(eq(userIdCol, userId), gte(table.createdAt, sinceSec)))
      .limit(200)
      .all();
    return extraFilter ? rows.filter(extraFilter) : rows;
  } catch {
    return [];
  }
}

export async function activityCounters(userId, sinceSec) {
  const [whiteMatches, blackMatches, puzzles, ai, orbit, mines, seq, pulse, rush] = await Promise.all([
    countRows(chessMatches, chessMatches.whiteId, userId, sinceSec, (m) => m.status === 'finished'),
    // Chess matches where the player was Black are in a different column;
    // count those too and merge (dedup by matchId).
    countRows(chessMatches, chessMatches.blackId, userId, sinceSec, (m) => m.status === 'finished'),
    countRows(puzzleSessions, puzzleSessions.userId, userId, sinceSec, (s) => s.status === 'completed'),
    countRows(aiGames, aiGames.userId, userId, sinceSec, (g) => g.status === 'finished'),
    countRows(orbitRounds, orbitRounds.userId, userId, sinceSec, (r) => r.status === 'settled'),
    countRows(minesGames, minesGames.userId, userId, sinceSec, (g) => g.status !== 'active'),
    countRows(sequenceRuns, sequenceRuns.userId, userId, sinceSec, () => true),
    countRows(pulseChallenges, pulseChallenges.userId, userId, sinceSec, (c) => c.status === 'completed'),
    countRows(rushSessions, rushSessions.userId, userId, sinceSec, (s) => s.status === 'completed'),
  ]);
  // Merge white/black match lists without double-counting.
  const byId = new Map();
  for (const m of [...whiteMatches, ...blackMatches]) byId.set(m.matchId, m);
  const finishedMatches = [...byId.values()];
  const pvpWins = finishedMatches.filter((m) => {
    const wonAsWhite = m.whiteId === userId && m.winner === 'w';
    const wonAsBlack = m.blackId === userId && m.winner === 'b';
    return wonAsWhite || wonAsBlack;
  }).length;
  const bestRush = rush.length ? Math.max(...rush.map((r) => Number(r.score) || 0)) : 0;
  return {
    pvpMatches: finishedMatches.length,
    pvpWins,
    puzzlesSolved: puzzles.length,
    aiWins: ai.filter((g) => g.outcome === 'win').length,
    aiGames: ai.length,
    orbitCashouts: orbit.filter((r) => Number(r.cashedOutMultiplier || 0) >= 2).length,
    orbitRounds: orbit.length,
    arcadeGames: orbit.length + mines.length + seq.length + pulse.length,
    bestRush,
    rushFinished: rush.length,
  };
}

// --- Daily missions --------------------------------------------------------
// Pool of 8; 3 are picked per UTC day by a deterministic hash of the date,
// so every player gets the same daily set and no client can choose an
// easier one. Progress is server-derived (see activityCounters).
export const DAILY_MISSION_POOL = [
  { id: 'd_pvp_win', title: 'Win 1 rated PvP match', metric: 'pvpWins', target: 1, rewardXp: 40, rewardCoins: 100 },
  { id: 'd_puzzle_2', title: 'Solve 2 puzzles', metric: 'puzzlesSolved', target: 2, rewardXp: 35, rewardCoins: 90 },
  { id: 'd_bot_win', title: 'Win 1 AI bot game', metric: 'aiWins', target: 1, rewardXp: 30, rewardCoins: 80 },
  { id: 'd_arcade_3', title: 'Play 3 arcade games', metric: 'arcadeGames', target: 3, rewardXp: 25, rewardCoins: 70 },
  { id: 'd_orbit_2x', title: 'Cash out an Orbit round at 2x or higher', metric: 'orbitCashouts', target: 1, rewardXp: 30, rewardCoins: 80 },
  { id: 'd_rush_3', title: 'Score 3 or more in a Puzzle Rush', metric: 'bestRush', target: 3, rewardXp: 35, rewardCoins: 90 },
  { id: 'd_pvp_2', title: 'Play 2 rated PvP matches', metric: 'pvpMatches', target: 2, rewardXp: 30, rewardCoins: 80 },
  { id: 'd_daily', title: 'Claim your daily run', metric: 'dailyClaimed', target: 1, rewardXp: 20, rewardCoins: 50 },
];

export function dailyMissionsFor(day) {
  let hash = 0;
  for (const ch of String(day)) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  const picked = [];
  const used = new Set();
  for (let k = 0; k < 3; k += 1) {
    let idx = (hash + k * 3 + 5) % DAILY_MISSION_POOL.length;
    while (used.has(idx)) idx = (idx + 1) % DAILY_MISSION_POOL.length;
    used.add(idx);
    picked.push(DAILY_MISSION_POOL[idx]);
  }
  return picked;
}

export const WEEKLY_MISSIONS = [
  { id: 'w_pvp_5', title: 'Win 5 rated PvP matches this week', metric: 'pvpWins', target: 5, rewardXp: 100, rewardCoins: 300 },
  { id: 'w_puzzle_10', title: 'Solve 10 puzzles this week', metric: 'puzzlesSolved', target: 10, rewardXp: 90, rewardCoins: 250 },
  { id: 'w_arcade_15', title: 'Play 15 arcade games this week', metric: 'arcadeGames', target: 15, rewardXp: 80, rewardCoins: 220 },
];

// --- Achievements ----------------------------------------------------------
// 12 server-tracked achievements. `check` reads the player row (+ the
// counters passed in) — never client input. Rewards are coins only, so an
// achievement can never become a pay-to-win vector.
export const ACHIEVEMENTS = [
  { id: 'ach_first_win', title: 'First Blood', description: 'Win your first rated PvP match.', rewardCoins: 100, check: (r) => Number(r.chessWins || 0) >= 1 },
  { id: 'ach_pvp_25', title: 'Duelist', description: 'Win 25 rated PvP matches.', rewardCoins: 250, check: (r) => Number(r.chessWins || 0) >= 25 },
  { id: 'ach_pvp_100', title: 'Arena Legend', description: 'Win 100 rated PvP matches.', rewardCoins: 500, check: (r) => Number(r.chessWins || 0) >= 100 },
  { id: 'ach_elo_1600', title: '1600 Club', description: 'Reach 1600 Chess Elo.', rewardCoins: 300, check: (r) => Number(r.chessElo || 0) >= 1600 },
  { id: 'ach_puzzle_50', title: 'Tactician', description: 'Solve 50 puzzles.', rewardCoins: 250, check: (r) => Number(r.puzzlesSolved || 0) >= 50 },
  { id: 'ach_rush_8', title: 'Rush Master', description: 'Score 8 or more in a Puzzle Rush.', rewardCoins: 200, check: (r) => Number(r.bestPuzzleRush || 0) >= 8 },
  { id: 'ach_bot_ladder', title: 'Bot Slayer', description: 'Defeat all 8 AI ladder bots.', rewardCoins: 400, check: (r) => (Array.isArray(r.defeatedBots) ? r.defeatedBots.length : 0) >= 8 },
  { id: 'ach_streak_5', title: 'On Fire', description: 'Reach a 5-day daily streak.', rewardCoins: 200, check: (r) => Number(r.dailyStreak || 0) >= 5 },
  { id: 'ach_streak_14', title: 'Unstoppable', description: 'Reach a 14-day daily streak.', rewardCoins: 400, check: (r) => Number(r.dailyStreak || 0) >= 14 },
  { id: 'ach_tourney_win', title: 'Champion', description: 'Finish #1 in a weekly tournament.', rewardCoins: 500, check: (r) => Number(r.tournamentWins || 0) >= 1 },
  { id: 'ach_season_10', title: 'Seasoned', description: 'Reach Season Tier 10.', rewardCoins: 250, check: (r) => seasonTierForXp(Number(r.seasonXp || 0)) >= 10 },
  { id: 'ach_prestige_1', title: 'Reborn', description: 'Prestige once after Level 10.', rewardCoins: 500, check: (r) => Number(r.prestige || 0) >= 1 },
];

// Prestige: each prestige level needs 1500 XP past Level 10 (5500 XP).
// Prestige n is available when totalXp >= 5500 + n*1500. Prestiging resets
// lifetime XP to 0 (level back to 1) but KEEPS coins, Elo, stats, unlocked
// items and season XP — the prestige badge/frame is the permanent reward.
export const PRESTIGE_XP_BASE = 5500;
export const PRESTIGE_XP_PER_LEVEL = 1500;

export function prestigeAvailable(row) {
  const prestige = Number(row?.prestige || 0);
  return Number(row?.totalXp || 0) >= PRESTIGE_XP_BASE + prestige * PRESTIGE_XP_PER_LEVEL;
}

export async function topSeasonPlayers(limit = 15) {
  try {
    const rows = await db.select()
      .from(players)
      .where(eq(players.seasonXpSeason, SEASON_ID))
      .orderBy(desc(players.seasonXp))
      .limit(limit)
      .all();
    return rows;
  } catch {
    return [];
  }
}
