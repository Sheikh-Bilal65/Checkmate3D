// Hardcore-balanced Stage Clear & Mission definitions for Telegram Serverless endpoints.
import { normalizeJsonArray, normalizeQuestStats } from './profile.js';

// P1 skill-based stage clears (was luck-based: a single 12.0x cashout).
// Each sector now clears after `clearsNeeded` cashouts at or above
// `clearAt` (with at least `minWager` staked). Clearing is counted
// server-side in tgcloud/endpoints/orbitRound.js from the stored round —
// cashing out at 6.0x three times is a repeatable skill, a single 12.0x
// cashout was a lottery ticket. The crash RNG itself is unchanged.
export const ORBIT_SECTORS = [
  { stage: 1, name: 'Leo Escape', targetMult: 1.8, clearAt: 1.8, clearsNeeded: 1, minWager: 50, coins: 75, xp: 35 },
  { stage: 2, name: 'Lunar Transfer', targetMult: 2.8, clearAt: 2.8, clearsNeeded: 1, minWager: 100, coins: 150, xp: 60 },
  { stage: 3, name: 'Mars Slingshot', targetMult: 4.5, clearAt: 4.5, clearsNeeded: 1, minWager: 150, coins: 260, xp: 100, unlockItem: 'aurora_ion' },
  { stage: 4, name: 'Titan Halo', targetMult: 7.5, clearAt: 5.0, clearsNeeded: 2, minWager: 200, coins: 420, xp: 150 },
  { stage: 5, name: 'Deep Void Apex', targetMult: 12.0, clearAt: 6.0, clearsNeeded: 3, minWager: 300, coins: 750, xp: 240 },
];

// P1 skill-based vault floors (was luck-based: a minimum mine count).
// A floor now clears by revealing `minSafe` safe gems on a board with AT
// MOST `maxMines` mines — more safe reveals is a decision skill, and
// playing a lower-mine board no longer blocks progress. The mine RNG
// itself is unchanged.
export const VAULT_FLOORS = [
  { stage: 1, name: 'Perimeter Vault', minMines: 0, maxMines: 5, minSafe: 4, minWager: 50, coins: 65, xp: 30 },
  { stage: 2, name: 'Treasury Vault', minMines: 0, maxMines: 5, minSafe: 6, minWager: 100, coins: 130, xp: 55 },
  { stage: 3, name: 'Obsidian Core', minMines: 0, maxMines: 7, minSafe: 8, minWager: 150, coins: 240, xp: 90, grantShields: 1 },
  { stage: 4, name: 'Quantum Safe', minMines: 0, maxMines: 7, minSafe: 10, minWager: 200, coins: 400, xp: 145 },
  { stage: 5, name: 'Singularity Core', minMines: 0, maxMines: 9, minSafe: 12, minWager: 250, coins: 700, xp: 240, grantHints: 2 },
];

export const PULSE_STAGES = [
  { stage: 1, title: 'Pattern Spark', rule: 'Reach Sequence Score 5+ (8-note memory)', coins: 60, xp: 30 },
  { stage: 2, title: 'Decoy Shield', rule: 'Score 85+ pts in 25s Trap Matrix', coins: 110, xp: 50 },
  { stage: 3, title: 'Kinetic Focus', rule: 'Sprint Avg <= 265ms with 0 misses', coins: 160, xp: 75 },
  { stage: 4, title: 'Neural Matrix', rule: 'Reach Sequence Score 8+', coins: 260, xp: 110, grantHints: 2 },
  { stage: 5, title: 'Hyper Reflex', rule: 'Sprint Avg <= 225ms with 0 misses', coins: 450, xp: 180 },
];

export const MISSIONS = [
  {
    id: 'm_first_chess',
    title: 'Prove Your Opening',
    description: 'Defeat 2 Chess AI stages or win 2 rated matches.',
    rewardXp: 70,
    rewardCoins: 160,
    rewardHints: 0,
    rewardShields: 0,
    isComplete: (row) => normalizeJsonArray(row.defeatedBots, []).length >= 2 || Number(row.chessWins || 0) >= 2,
  },
  {
    id: 'm_variant_master',
    title: 'Variant Specialist',
    description: 'Win 3 Chess Variant matches (960, Three-Check, KOTH, Horde, Atomic).',
    rewardXp: 110,
    rewardCoins: 240,
    rewardHints: 2,
    rewardShields: 0,
    isComplete: (row) => Number(row.variantsWon || 0) >= 3,
  },
  {
    id: 'm_puzzle_hunter',
    title: 'Tactical Blitz',
    description: 'Solve 12 puzzles cleanly or hit 8+ in 3m Puzzle Rush.',
    rewardXp: 100,
    rewardCoins: 220,
    rewardHints: 2,
    rewardShields: 0,
    isComplete: (row) => Number(row.puzzlesSolved || 0) >= 12 || Number(row.bestPuzzleRush || 0) >= 8,
  },
  {
    id: 'm_orbit_pilot',
    title: 'Escape Velocity',
    description: 'Clear Orbit Sector 2 (2.80x+ cashout on 100+ Coins).',
    rewardXp: 90,
    rewardCoins: 200,
    rewardHints: 0,
    rewardShields: 0,
    isComplete: (row) => Number(row.orbitStage || 1) >= 3,
  },
  {
    id: 'm_vault_cracker',
    title: 'Master Safecracker',
    description: 'Clear Vault Floor 2 (reveal 6 safe gems on a board with at most 5 mines).',
    rewardXp: 100,
    rewardCoins: 240,
    rewardHints: 0,
    rewardShields: 1,
    isComplete: (row) => Number(row.minesStage || 1) >= 3,
  },
  {
    id: 'm_pulse_ace',
    title: 'Synapse Elite',
    description: 'Clear Pulse Neural Stage 3 (<=265ms clean Sprint).',
    rewardXp: 95,
    rewardCoins: 200,
    rewardHints: 1,
    rewardShields: 0,
    isComplete: (row) => Number(row.pulseStage || 1) >= 4,
  },
  {
    id: 'm_streak_defender',
    title: 'Veteran Grinder',
    description: 'Reach a 5-day streak or complete 15 online/arena runs.',
    rewardXp: 160,
    rewardCoins: 380,
    rewardHints: 0,
    rewardShields: 2,
    isComplete: (row) => {
      const qs = normalizeQuestStats(row.questStats);
      return Number(row.dailyStreak || 0) >= 5 || Number(row.totalRuns || 0) >= 15 || Number(qs.gamesCompleted || 0) >= 15;
    },
  },
];

export function findMission(id) {
  return MISSIONS.find((m) => m.id === id) || null;
}
