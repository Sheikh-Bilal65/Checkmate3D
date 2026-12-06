import type { PlayerProfile } from "@/lib/telegram";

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

export function computeLevelFromXp(totalXp: number): number {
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

export function levelProgress(totalXp: number): { level: number; intoLevel: number; neededForNext: number; pct: number } {
  const level = computeLevelFromXp(totalXp);
  const baseXp = level <= LEVEL_THRESHOLDS.length ? LEVEL_THRESHOLDS[level - 1] : LEVEL_THRESHOLDS[LEVEL_THRESHOLDS.length - 1] + (level - LEVEL_THRESHOLDS.length) * 1500;
  const nextXp = level < LEVEL_THRESHOLDS.length ? LEVEL_THRESHOLDS[level] : baseXp + 1500;
  const intoLevel = Math.max(0, totalXp - baseXp);
  const neededForNext = Math.max(1, nextXp - baseXp);
  return {
    level,
    intoLevel,
    neededForNext,
    pct: Math.min(100, Math.max(4, Math.round((intoLevel / neededForNext) * 100))),
  };
}

export interface LevelRewardTier {
  level: number;
  title: string;
  perk: string;
  badgeColor: string;
}

export const LEVEL_ROADMAP: LevelRewardTier[] = [
  { level: 1, title: "Initiate", perk: "Obsidian & Volt 3D Board + Bot Ladder Stage 1", badgeColor: "#9ba3aa" },
  { level: 2, title: "Strategist", perk: "Unlocks Live Opening Book ECO Name Detector", badgeColor: "#60a5fa" },
  { level: 3, title: "Challenger", perk: "Earns Crimson Velvet 3D Board Skin FREE", badgeColor: "#dc4b5c" },
  { level: 4, title: "Tactician", perk: "Unlocks Grandmaster Coach Blunder Guard & Quantum 9+ Mine Vaults", badgeColor: "#38bdf8" },
  { level: 5, title: "Master", perk: "Earns Royal Rosewood Tournament 3D Board Skin FREE", badgeColor: "#d98c5f" },
  { level: 7, title: "Grandmaster", perk: "Earns Arctic Sapphire & Chrome 3D Board Skin FREE", badgeColor: "#a4eb67" },
  { level: 10, title: "Legend", perk: "Apex Hall Prestige Honor & Legendary Status", badgeColor: "#f0c44d" },
];

export interface OrbitSectorSpec {
  stage: number;
  name: string;
  targetMult: number;
  // P1 skill-based clears: `clearAt` is the cashout threshold and
  // `clearsNeeded` is how many such cashouts clear the sector (was a
  // single 12.0x cashout for Sector 5 — a lottery ticket).
  clearAt: number;
  clearsNeeded: number;
  minWager: number;
  coins: number;
  xp: number;
  unlockItem?: string;
}

export const ORBIT_SECTORS: OrbitSectorSpec[] = [
  { stage: 1, name: "Leo Escape", targetMult: 1.8, clearAt: 1.8, clearsNeeded: 1, minWager: 50, coins: 75, xp: 35 },
  { stage: 2, name: "Lunar Transfer", targetMult: 2.8, clearAt: 2.8, clearsNeeded: 1, minWager: 100, coins: 150, xp: 60 },
  { stage: 3, name: "Mars Slingshot", targetMult: 4.5, clearAt: 4.5, clearsNeeded: 1, minWager: 150, coins: 260, xp: 100, unlockItem: "aurora_ion" },
  { stage: 4, name: "Titan Halo", targetMult: 7.5, clearAt: 5.0, clearsNeeded: 2, minWager: 200, coins: 420, xp: 150 },
  { stage: 5, name: "Deep Void Apex", targetMult: 12.0, clearAt: 6.0, clearsNeeded: 3, minWager: 300, coins: 750, xp: 240 },
];

export interface VaultFloorSpec {
  stage: number;
  name: string;
  // P1 skill-based floors: clear by revealing `minSafe` safe gems on a
  // board with AT MOST `maxMines` mines (was a minimum mine count — a
  // luck gate). `minMines` is kept as 0 for backwards compat.
  minMines: number;
  maxMines: number;
  minSafe: number;
  minWager: number;
  coins: number;
  xp: number;
  extraNote?: string;
}

export const VAULT_FLOORS: VaultFloorSpec[] = [
  { stage: 1, name: "Perimeter Vault", minMines: 0, maxMines: 5, minSafe: 4, minWager: 50, coins: 65, xp: 30 },
  { stage: 2, name: "Treasury Vault", minMines: 0, maxMines: 5, minSafe: 6, minWager: 100, coins: 130, xp: 55 },
  { stage: 3, name: "Obsidian Core", minMines: 0, maxMines: 7, minSafe: 8, minWager: 150, coins: 240, xp: 90, extraNote: "+1 Streak Shield" },
  { stage: 4, name: "Quantum Safe", minMines: 0, maxMines: 7, minSafe: 10, minWager: 200, coins: 400, xp: 145 },
  { stage: 5, name: "Singularity Core", minMines: 0, maxMines: 9, minSafe: 12, minWager: 250, coins: 700, xp: 240, extraNote: "+2 Engine Hints" },
];

export interface PulseStageSpec {
  stage: number;
  title: string;
  rule: string;
  coins: number;
  xp: number;
}

export const PULSE_STAGES: PulseStageSpec[] = [
  { stage: 1, title: "Pattern Spark", rule: "Reach Sequence Score 5+ (8-note memory)", coins: 60, xp: 30 },
  { stage: 2, title: "Decoy Shield", rule: "Score 85+ pts in 25s Trap Matrix", coins: 110, xp: 50 },
  { stage: 3, title: "Kinetic Focus", rule: "Sprint Avg <= 265ms with 0 misses", coins: 160, xp: 75 },
  { stage: 4, title: "Neural Matrix", rule: "Reach Sequence Score 8+", coins: 260, xp: 110 },
  { stage: 5, title: "Hyper Reflex", rule: "Sprint Avg <= 225ms with 0 misses", coins: 450, xp: 180 },
];

export interface MissionDef {
  id: string;
  title: string;
  description: string;
  rewardXp: number;
  rewardCoins: number;
  rewardHints: number;
  rewardShields: number;
  progress: (p: PlayerProfile) => { current: number; target: number };
}

export const MISSIONS: MissionDef[] = [
  {
    id: "m_first_chess",
    title: "Prove Your Opening",
    description: "Defeat 2 Chess AI stages or win 2 rated matches.",
    rewardXp: 70,
    rewardCoins: 160,
    rewardHints: 0,
    rewardShields: 0,
    progress: (p) => ({ current: Math.min(2, Math.max(p.defeatedBots.length, p.chessWins)), target: 2 }),
  },
  {
    id: "m_variant_master",
    title: "Variant Specialist",
    description: "Win 3 Chess Variant matches (960, Three-Check, KOTH, Horde, Atomic).",
    rewardXp: 110,
    rewardCoins: 240,
    rewardHints: 2,
    rewardShields: 0,
    progress: (p) => ({ current: Math.min(3, p.variantsWon), target: 3 }),
  },
  {
    id: "m_puzzle_hunter",
    title: "Tactical Blitz",
    description: "Solve 12 puzzles cleanly or hit 8+ in 3m Puzzle Rush.",
    rewardXp: 100,
    rewardCoins: 220,
    rewardHints: 2,
    rewardShields: 0,
    progress: (p) => ({ current: Math.min(12, Math.max(p.puzzlesSolved, p.bestPuzzleRush >= 8 ? 12 : 0)), target: 12 }),
  },
  {
    id: "m_orbit_pilot",
    title: "Escape Velocity",
    description: "Clear Orbit Sector 2 (2.80x+ cashout on 100+ Coins).",
    rewardXp: 90,
    rewardCoins: 200,
    rewardHints: 0,
    rewardShields: 0,
    progress: (p) => ({ current: Math.min(2, Math.max(0, p.orbitStage - 1)), target: 2 }),
  },
  {
    id: "m_vault_cracker",
    title: "Master Safecracker",
    description: "Clear Vault Floor 2 (reveal 6 safe gems on a board with at most 5 mines).",
    rewardXp: 100,
    rewardCoins: 240,
    rewardHints: 0,
    rewardShields: 1,
    progress: (p) => ({ current: Math.min(2, Math.max(0, p.minesStage - 1)), target: 2 }),
  },
  {
    id: "m_pulse_ace",
    title: "Synapse Elite",
    description: "Clear Pulse Neural Stage 3 (<=265ms clean Sprint).",
    rewardXp: 95,
    rewardCoins: 200,
    rewardHints: 1,
    rewardShields: 0,
    progress: (p) => ({ current: Math.min(3, Math.max(0, p.pulseStage - 1)), target: 3 }),
  },
  {
    id: "m_streak_defender",
    title: "Veteran Grinder",
    description: "Reach a 5-day streak or complete 15 arena runs.",
    rewardXp: 160,
    rewardCoins: 380,
    rewardHints: 0,
    rewardShields: 2,
    progress: (p) => ({
      current: Math.min(5, Math.max(p.dailyStreak, Math.floor(p.totalRuns / 3))),
      target: 5,
    }),
  },
];

export interface BotPersonality {
  id: string;
  stage: number;
  name: string;
  // Honest strength: `elo` is now an approximate midpoint of the
  // calibrated range in TIER_STRENGTH_LABELS (engine.ts) — it is NOT a
  // measured FIDE Elo, and no bot is a grandmaster. `strengthLabel` is
  // what the UI should show (e.g. "Strong club · ≈1300–1500").
  elo: number;
  strengthLabel: string;
  engineTier: "rookie" | "club" | "tactician" | "master" | "grandmaster";
  tagline: string;
  requiresBotId?: string;
  minLevel?: number;
}

export const BOT_ROSTER: BotPersonality[] = [
  { id: "bot_rookie", stage: 1, name: "Pawn Scout", elo: 800, strengthLabel: "Beginner · ≈700–900", engineTier: "rookie", tagline: "Stage 1 Gatekeeper" },
  { id: "bot_club", stage: 2, name: "Club Strategist", elo: 1100, strengthLabel: "Club · ≈1000–1200", engineTier: "club", tagline: "Clear Stage 1 to challenge", requiresBotId: "bot_rookie" },
  { id: "bot_blitz_viper", stage: 3, name: "Blitz Viper", elo: 1400, strengthLabel: "Strong club · ≈1300–1500", engineTier: "tactician", tagline: "Clear Stage 2 to challenge", requiresBotId: "bot_club" },
  { id: "bot_tactician", stage: 4, name: "Iron Tactician", elo: 1400, strengthLabel: "Strong club · ≈1300–1500", engineTier: "tactician", tagline: "Clear Stage 3 to challenge", requiresBotId: "bot_blitz_viper" },
  { id: "bot_warden", stage: 5, name: "Endgame Warden", elo: 1700, strengthLabel: "Expert club · ≈1600–1800", engineTier: "master", tagline: "Clear Stage 4 to challenge", requiresBotId: "bot_tactician" },
  { id: "bot_master", stage: 6, name: "Club Master", elo: 1700, strengthLabel: "Expert club · ≈1600–1800", engineTier: "master", tagline: "Clear Stage 5 to challenge", requiresBotId: "bot_warden" },
  { id: "bot_grandmaster", stage: 7, name: "Solaris", elo: 1900, strengthLabel: "Top club · ≈1800–2000", engineTier: "grandmaster", tagline: "Clear Stage 6 to challenge", requiresBotId: "bot_master" },
  { id: "bot_crown_boss", stage: 8, name: "Supreme Crown", elo: 1900, strengthLabel: "Top club · ≈1800–2000", engineTier: "grandmaster", tagline: "Final Boss (Clear Stage 7 or Lv.4+VIP)", requiresBotId: "bot_grandmaster", minLevel: 4 },
];
