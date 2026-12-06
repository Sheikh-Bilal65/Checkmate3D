import {
  applyLocalChessMove,
  computeMinesMultiplier,
  deriveCrashMultiplier,
  deriveMinePositions,
  getLocalArcadeDuels,
  getLocalMinesRecord,
  getLocalOrbitHistory,
  getLocalProfile,
  getLocalProfileById,
  getLocalPvpMatches,
  getLocalSequenceState,
  listAllLocalProfiles,
  LOCAL_CATALOG,
  randomHex,
  saveLocalArcadeDuels,
  saveLocalMinesRecord,
  saveLocalOrbitHistory,
  saveLocalProfile,
  saveLocalPvpMatches,
  saveLocalSequenceState,
  sha256Hex,
  utcDay,
} from "@/lib/localFairness";
import { initialFenForVariant } from "@/lib/chess/variants";
import { CHESS_PUZZLES, getDailyPuzzle } from "@/lib/chess/puzzles";
import { MISSIONS, ORBIT_SECTORS, PULSE_STAGES, VAULT_FLOORS } from "@/lib/progression";
import { broadcastSync } from "@/lib/accounts";
import {
  callTelegramServerless,
  getTelegramWebApp,
  isTelegramServerlessReady,
  type ArcadeDuel,
  type CatalogItem,
  type ChessVariant,
  type PlayerProfile,
  type PvpMatch,
} from "@/lib/telegram";

export type ApiSource = "telegram" | "local";

export interface LeaderboardEntry {
  userId: number;
  displayName: string;
  chessElo: number;
  chessWins: number;
  totalXp: number;
  level: number;
  prestige?: number;
  seasonXp?: number;
  coins: number;
  bestSequenceScore: number;
  equippedFrame: string;
}

export interface TournamentStandingEntry {
  rank: number;
  userId: number;
  displayName: string;
  equippedFrame: string;
  points: number;
  wins: number;
  draws: number;
  losses: number;
}

export interface LeaderboardResponse {
  viewerId: number;
  chess: LeaderboardEntry[];
  xp: LeaderboardEntry[];
  coins: LeaderboardEntry[];
  sequence: LeaderboardEntry[];
  weekly?: {
    tournament: TournamentStandingEntry[];
    season: LeaderboardEntry[];
    weekId: string;
  };
}

// Season / tournament payloads come from the server (seasonAction /
// tournamentAction). The frontend never computes rewards, progress or
// standings — it only renders what the server returns.
export interface SeasonTierReward {
  coins: number;
  hints: number;
  shields: number;
  itemIds: string[];
}
export interface SeasonTierState {
  tier: number;
  xpRequired: number;
  free: SeasonTierReward & { claimed: boolean };
  premium: SeasonTierReward & { claimed: boolean };
}
export interface SeasonMissionState {
  id: string;
  title: string;
  metric: string;
  target: number;
  rewardXp: number;
  rewardCoins: number;
  current: number;
  complete: boolean;
  claimed: boolean;
}
export interface SeasonAchievementState {
  id: string;
  title: string;
  description: string;
  rewardCoins: number;
  complete: boolean;
  claimed: boolean;
}
export interface SeasonStatus {
  season: { id: string; name: string; startsAt: number; endsAt: number; active: boolean; tierXp: number; tierCount: number };
  profile: PlayerProfile;
  seasonXp: number;
  tier: number;
  seasonPass: boolean;
  prestige: number;
  prestigeAvailable: boolean;
  prestigeNextXp: number;
  daily: SeasonMissionState[];
  weekly: SeasonMissionState[];
  achievements: SeasonAchievementState[];
  tiers: SeasonTierState[];
}
export interface TournamentStatus {
  tournament: { tournamentId: string; weekId: string; startsAt: number; endsAt: number; ended: boolean; secondsRemaining: number };
  standings: TournamentStandingEntry[];
  myEntry: (TournamentStandingEntry & { rank: number | null }) | null;
  myRank: number | null;
  profile: PlayerProfile;
}

export async function seasonActionApi(source: ApiSource, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (source === "telegram") {
    return callTelegramServerless<Record<string, unknown>>("seasonAction", payload);
  }
  // Local demo: seasons are server-owned. Show the season shape with the
  // local profile's level/XP, but claims are disabled — opening in
  // Telegram is required to earn season rewards.
  if (payload.action === "status" || !payload.action) {
    const p = getLocalProfile();
    return {
      season: { id: "S1", name: "Season 1 — Crown Rising", startsAt: 0, endsAt: 0, active: true, tierXp: 100, tierCount: 30 },
      profile: p,
      seasonXp: 0,
      tier: 0,
      seasonPass: false,
      prestige: p.prestige || 0,
      prestigeAvailable: false,
      prestigeNextXp: 5500,
      daily: [],
      weekly: [],
      achievements: [],
      tiers: [],
    } as unknown as Record<string, unknown>;
  }
  throw new Error("Seasons need Telegram — open Checkmate3D in Telegram to claim season rewards.");
}

export async function tournamentActionApi(source: ApiSource, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (source === "telegram") {
    return callTelegramServerless<Record<string, unknown>>("tournamentAction", payload);
  }
  if (payload.action === "status" || !payload.action) {
    const p = getLocalProfile();
    return {
      tournament: { tournamentId: "t_local", weekId: "local", startsAt: 0, endsAt: 0, ended: false, secondsRemaining: 0 },
      standings: [],
      myEntry: null,
      myRank: null,
      profile: p,
    } as unknown as Record<string, unknown>;
  }
  throw new Error("Tournaments need Telegram — open Checkmate3D in Telegram to play.");
}

// Single source of truth for the daily emergency coin refill. The server
// grants the same amount (tgcloud/endpoints/claimDailyCoins.js:
// DAILY_COIN_GRANT = 120) and claimDailyCoinsApi returns the granted amount;
// UI copy must use this constant / the returned `granted` value, never +400.
export const DAILY_REFILL_COINS = 120;

function withVipXp(_p: PlayerProfile, baseXp: number): number {
  // VIP is cosmetic-only: the Crown VIP frame grants no XP bonus. Any
  // caller that used to inflate XP for crown_vip owners now gets base XP.
  return Math.max(0, baseXp);
}

export async function getInitialSession(startParam = ""): Promise<{
  source: ApiSource;
  profile: PlayerProfile | null;
  catalog: CatalogItem[];
  botUsername: string;
  error?: string;
}> {
  const tg = getTelegramWebApp();
  const tgName = tg?.initDataUnsafe?.user?.first_name?.slice(0, 24) || "Guest";
  // A Telegram WebApp object being present means we were opened inside
  // Telegram: never silently fall back to a writable local profile there.
  // Only a plain browser with no Telegram WebApp at all is a genuine
  // outside-Telegram open, and that is the only case that gets the local
  // demo profile (the UI must label it as a demo that does not sync).
  const openedInsideTelegram = Boolean(tg);

  if (isTelegramServerlessReady()) {
    try {
      const res = await callTelegramServerless<{
        profile: PlayerProfile;
        catalog: CatalogItem[];
        botUsername: string;
      }>("getProfile", { startParam });
      saveLocalProfile(res.profile);
      return { source: "telegram", ...res };
    } catch (err) {
      return {
        source: "telegram",
        profile: null,
        catalog: [],
        botUsername: "",
        error: err instanceof Error ? err.message : "Could not load your Telegram profile. Check your connection and tap Retry.",
      };
    }
  }

  if (openedInsideTelegram) {
    return {
      source: "telegram",
      profile: null,
      catalog: [],
      botUsername: "",
      error: "Telegram session is unavailable (no initData). Open the app from Telegram and tap Retry.",
    };
  }

  return {
    source: "local",
    profile: getLocalProfile(tgName),
    catalog: LOCAL_CATALOG,
    botUsername: "",
  };
}

export async function accountActionApi(source: ApiSource, payload: Record<string, unknown>) {
  if (source === "telegram") {
    return callTelegramServerless<{ ok: boolean; profile: PlayerProfile }>("accountAction", payload);
  }
  const current = getLocalProfile();
  const updated = saveLocalProfile({
    ...current,
    username: typeof payload.username === "string" ? payload.username.slice(0, 20) : current.username,
    displayName: typeof payload.displayName === "string" && payload.displayName.trim() ? payload.displayName.trim().slice(0, 24) : current.displayName,
    bio: typeof payload.bio === "string" ? payload.bio.slice(0, 80) : current.bio,
  });
  return { ok: true, profile: updated };
}

export async function claimDailyRunApi(source: ApiSource) {
  if (source === "telegram") {
    return callTelegramServerless<PlayerProfile & { awarded: boolean; usedShield?: boolean; xpAwarded: number; coinsAwarded: number }>("claimDailyRun");
  }
  const today = utcDay();
  const yesterday = utcDay(new Date(Date.now() - 24 * 60 * 60 * 1000));
  const current = getLocalProfile();
  if (current.lastDailyDay === today) {
    return { ...current, awarded: false, xpAwarded: 0, coinsAwarded: 0 };
  }
  let nextStreak = 1;
  let shields = current.streakShields;
  let usedShield = false;
  if (current.lastDailyDay === yesterday) {
    nextStreak = current.dailyStreak + 1;
  } else if (current.lastDailyDay && current.dailyStreak > 0 && shields > 0) {
    nextStreak = current.dailyStreak + 1;
    shields -= 1;
    usedShield = true;
  }
  const xpAward = withVipXp(current, 30);
  const next = saveLocalProfile({
    ...current,
    totalXp: current.totalXp + xpAward,
    coins: current.coins + 80,
    totalRuns: current.totalRuns + 1,
    dailyStreak: nextStreak,
    streakShields: shields,
    lastDailyDay: today,
    dailyClaimed: true,
  });
  return { ...next, awarded: true, usedShield, xpAwarded: xpAward, coinsAwarded: 80 };
}

export async function claimDailyCoinsApi(source: ApiSource) {
  if (source === "telegram") {
    return callTelegramServerless<{ profile: PlayerProfile; granted: number; alreadyClaimed: boolean }>("claimDailyCoins");
  }
  const today = utcDay();
  const current = getLocalProfile();
  if (current.coins >= 150) {
    throw new Error("Free emergency refill is only available when your balance is under 150 Coins.");
  }
  if (current.dailyRefillClaimed) {
    return { profile: current, granted: 0, alreadyClaimed: true };
  }
  const next = saveLocalProfile(
    {
      ...current,
      coins: current.coins + DAILY_REFILL_COINS,
      dailyRefillClaimed: true,
    },
    { lastRefillDay: today }
  );
  return { profile: next, granted: DAILY_REFILL_COINS, alreadyClaimed: false };
}

export async function equipItemApi(source: ApiSource, slot: string, itemId: string) {
  if (source === "telegram") {
    return callTelegramServerless<{ profile: PlayerProfile }>("equipItem", { slot, itemId });
  }
  const current = getLocalProfile();
  if (!current.unlockedItems.includes(itemId)) {
    throw new Error("Unlock this item before equipping.");
  }
  const next = saveLocalProfile({ ...current, [slot]: itemId } as PlayerProfile);
  return { profile: next };
}

export async function createStarInvoiceApi(source: ApiSource, sku: string) {
  if (source === "telegram") {
    return callTelegramServerless<{ invoiceLink: string; orderId: string; sku: string; stars: number }>("createStarInvoice", { sku });
  }
  throw new Error("Telegram Stars checkout is available when launched inside Telegram.");
}

export async function progressionActionApi(source: ApiSource, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (source === "telegram") {
    return callTelegramServerless<Record<string, unknown>>("progressionAction", payload);
  }

  const action = String(payload.action || "");
  const current = getLocalProfile();

  if (action === "buyWithCoins") {
    const sku = String(payload.sku || "");
    const item = LOCAL_CATALOG.find((i) => i.sku === sku);
    if (!item || !item.coinPrice) {
      throw new Error("This item unlocks via Telegram Stars or Rank progress.");
    }
    if (item.category !== "consumable" && item.itemId && current.unlockedItems.includes(item.itemId)) {
      throw new Error("You already own this item.");
    }
    if (current.coins < item.coinPrice) {
      throw new Error(`Need ${item.coinPrice.toLocaleString()} Arcade Coins to unlock ${item.title}.`);
    }

    let next: PlayerProfile = { ...current, coins: current.coins - item.coinPrice };
    if (item.category === "consumable") {
      const amount = item.grantAmount || 1;
      if (item.grantField === "streakShields") next.streakShields += amount;
      else if (item.grantField === "hintsBalance") next.hintsBalance += amount;
      else if (item.grantField === "xpSurge") {
        // XP Surge no longer exists: the pack was removed from the catalog.
        // Never grant its +180 XP / +300 coins, even if a stale local
        // profile somehow still references it. Demo-only, never synced.
        throw new Error("XP Surge is no longer available.");
      }
    } else if (item.itemId) {
      next.unlockedItems = [...next.unlockedItems, item.itemId];
      if (item.equipSlot) {
        next = { ...next, [item.equipSlot]: item.itemId } as PlayerProfile;
      }
    }
    const saved = saveLocalProfile(next);
    return { ok: true, item, profile: saved };
  }

  if (action === "claimMission") {
    const missionId = String(payload.missionId || "");
    const m = MISSIONS.find((x) => x.id === missionId);
    if (!m) throw new Error("Mission not found.");
    if (current.claimedMissions.includes(missionId)) throw new Error("Mission already claimed.");
    const prog = m.progress(current);
    if (prog.current < prog.target) throw new Error("Complete the mission objective first.");

    const xpGain = withVipXp(current, m.rewardXp);
    const saved = saveLocalProfile({
      ...current,
      claimedMissions: [...current.claimedMissions, missionId],
      totalXp: current.totalXp + xpGain,
      coins: current.coins + m.rewardCoins,
      hintsBalance: current.hintsBalance + m.rewardHints,
      streakShields: current.streakShields + m.rewardShields,
    });
    return { ok: true, missionId, xpGain, coinGain: m.rewardCoins, profile: saved };
  }

  throw new Error("Unsupported progression action");
}

// Local demo session state (in-memory only, never synced). Puzzle Rush
// answers accumulate here so the local finish step can pay out like the
// server does from its own rush transcript.
const localRushSessions = new Map<string, { score: number; index: number }>();

export async function chessActionApi(source: ApiSource, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (source === "telegram") {
    return callTelegramServerless<Record<string, unknown>>("chessAction", payload);
  }

  const action = String(payload.action || "");
  const current = getLocalProfile();
  const today = utcDay();

  if (action === "useHint") {
    if (current.hintsBalance <= 0) throw new Error("Out of hints. Get a Hint Pack in Armory & Shop!");
    const next = saveLocalProfile({ ...current, hintsBalance: current.hintsBalance - 1 });
    return { profile: next };
  }

  // Local demo branch: solvePuzzle. Demo-only, never synced — the reward
  // here only touches localStorage; in Telegram mode the payload is
  // forwarded to the server, which checks the move against its own copy of
  // the solution and pays once per puzzleId.
  if (action === "solvePuzzle") {
    const isFirst = !current.dailyPuzzleClaimed;
    const xpGain = withVipXp(current, isFirst ? 35 : 8);
    const coinGain = isFirst ? 60 : 15;
    const next = saveLocalProfile(
      {
        ...current,
        puzzlesSolved: current.puzzlesSolved + 1,
        dailyPuzzleClaimed: true,
        totalXp: current.totalXp + xpGain,
        coins: current.coins + coinGain,
      },
      { lastPuzzleDay: today }
    );
    return { profile: next, xpGain, coinGain, dailyBonus: isFirst };
  }

  // Local demo branches for the new server-recorded chess sessions.
  // Demo-only, never synced: they only touch localStorage. In Telegram
  // mode these actions are forwarded to the server above.
  if (action === "startAiGame") {
    const botId = typeof payload.botId === "string" ? payload.botId : "";
    const variant = (typeof payload.variant === "string" ? payload.variant : "standard") as ChessVariant;
    return { sessionId: `local_ai_${Date.now()}_${randomHex(4)}`, botId, variant, fen: initialFenForVariant(variant) };
  }

  if (action === "moveAi") {
    return { sessionId: String(payload.sessionId || ""), fen: "", isGameOver: false, winner: "", endReason: "", outcome: "" };
  }

  if (action === "resignAi") {
    return { sessionId: String(payload.sessionId || ""), outcome: "loss", resigned: true };
  }

  if (action === "startPuzzle") {
    const puzzleId = typeof payload.puzzleId === "string" ? payload.puzzleId : "";
    const puzzle = CHESS_PUZZLES.find((p) => p.id === puzzleId) || getDailyPuzzle();
    return { sessionId: `local_pz_${Date.now()}_${randomHex(4)}`, puzzleId: puzzle.id, fen: puzzle.fen, title: puzzle.title, theme: puzzle.theme, hint: puzzle.hint };
  }

  if (action === "startRush") {
    const sessionId = `local_rush_${Date.now()}_${randomHex(4)}`;
    localRushSessions.set(sessionId, { score: 0, index: 0 });
    return { sessionId, index: 0, total: 10, puzzle: null };
  }

  if (action === "answerRush") {
    const sessionId = String(payload.sessionId || "");
    const state = localRushSessions.get(sessionId) || { score: 0, index: 0 };
    if (payload.correct) state.score += 1;
    state.index += 1;
    localRushSessions.set(sessionId, state);
    if (payload.finish) {
      // Demo-only rush payout, mirroring the old local economics; the
      // server pays a rush only once per UTC day, from its own transcript.
      const score = state.score;
      const xpGain = score >= 3 ? Math.min(90, score * 6) : score * 2;
      const coinGain = score >= 3 ? Math.min(220, score * 14) : 0;
      localRushSessions.delete(sessionId);
      const next = saveLocalProfile({
        ...current,
        puzzlesSolved: current.puzzlesSolved + score,
        bestPuzzleRush: Math.max(current.bestPuzzleRush, score),
        totalXp: current.totalXp + xpGain,
        coins: current.coins + coinGain,
      });
      return { correct: Boolean(payload.correct), score, index: state.index, finished: true, nextFen: null, nextPuzzle: null, xpGain, coinGain, profile: next };
    }
    return { correct: Boolean(payload.correct), score: state.score, index: state.index, finished: false, nextFen: null, nextPuzzle: null, xpGain: 0, coinGain: 0, profile: current };
  }

  if (action === "recordAiResult") {
    // Local demo branch: the caller passes outcome/moveCount/botId because
    // there is no server transcript in demo mode. Demo-only, never synced.
    // In Telegram mode recordAiResult takes ONLY { sessionId } and the
    // server replays its stored transcript; extra fields are never sent.
    const outcome = payload.outcome;
    const moveCount = Math.floor(Number(payload.moveCount || 0));
    const botId = typeof payload.botId === "string" ? payload.botId : "";
    const variant = (typeof payload.variant === "string" ? payload.variant : "standard") as ChessVariant;

    const botTierMap: Record<string, { xp: number; coins: number }> = {
      bot_rookie: { xp: 10, coins: 25 },
      bot_club: { xp: 18, coins: 45 },
      bot_blitz_viper: { xp: 24, coins: 65 },
      bot_tactician: { xp: 30, coins: 85 },
      bot_warden: { xp: 40, coins: 110 },
      bot_master: { xp: 52, coins: 145 },
      bot_grandmaster: { xp: 65, coins: 185 },
      bot_crown_boss: { xp: 85, coins: 240 },
    };
    const rw = botTierMap[botId] || { xp: 22, coins: 55 };

    let baseXp = 0;
    let coinGain = 0;
    if (moveCount >= 4) {
      if (outcome === "win") {
        baseXp = rw.xp;
        coinGain = rw.coins;
      } else if (outcome === "draw") {
        baseXp = Math.max(4, Math.floor(rw.xp * 0.4));
        coinGain = Math.max(10, Math.floor(rw.coins * 0.35));
      } else {
        baseXp = 2;
      }
    }

    const defeatedBots = [...current.defeatedBots];
    let firstClearBot = false;
    let chessStage = current.chessStage || 1;
    if (outcome === "win" && moveCount >= 4 && botId && !defeatedBots.includes(botId)) {
      defeatedBots.push(botId);
      firstClearBot = true;
      baseXp += 35;
      coinGain += 90;
      chessStage = Math.max(chessStage, defeatedBots.length + 1);
    }

    const variantWinInc = outcome === "win" && variant !== "standard" ? 1 : 0;
    if (variantWinInc > 0) {
      baseXp += 18;
      coinGain += 45;
    }

    const xpGain = withVipXp(current, baseXp);
    const next = saveLocalProfile({
      ...current,
      totalXp: current.totalXp + xpGain,
      coins: current.coins + coinGain,
      defeatedBots,
      chessStage,
      variantsWon: current.variantsWon + variantWinInc,
      chessWins: current.chessWins + (outcome === "win" ? 1 : 0),
      chessLosses: current.chessLosses + (outcome === "loss" ? 1 : 0),
      chessDraws: current.chessDraws + (outcome === "draw" ? 1 : 0),
    });
    return { profile: next, xpGain, coinGain, firstClearBot, capped: false };
  }

  if (action === "list" || action === "lobby") {
    const all = getLocalPvpMatches();
    const myMatches = all.filter((m) => m.whiteId === current.userId || m.blackId === current.userId);
    const openLobby = all.filter((m) => m.status === "waiting" && m.blackId === 0 && m.whiteId !== current.userId);
    return { matches: myMatches, lobby: openLobby };
  }

  if (action === "quickMatch") {
    const tc = String(payload.timeControl || "blitz");
    const variant = (typeof payload.variant === "string" ? payload.variant : "standard") as ChessVariant;
    const sec = tc === "bullet" ? 60 : tc === "rapid" ? 600 : tc === "untimed" ? 0 : 180;
    const inc = tc === "blitz" ? 2 : 0;

    const all = getLocalPvpMatches();
    const openIdx = all.findIndex(
      (m) =>
        m.status === "waiting" &&
        m.blackId === 0 &&
        m.whiteId !== current.userId &&
        (m.variant || "standard") === variant &&
        m.timeControlSec === sec
    );
    if (openIdx >= 0) {
      all[openIdx] = {
        ...all[openIdx],
        blackId: current.userId,
        blackName: current.displayName,
        status: "active",
        lastMoveAt: Date.now(),
        version: all[openIdx].version + 1,
      };
      saveLocalPvpMatches(all);
      broadcastSync("chess_update", { matchId: all[openIdx].matchId });
      return { match: all[openIdx], matched: true };
    }

    const matchId = `m_${randomHex(4)}`;
    const startFen = initialFenForVariant(variant);
    const match: PvpMatch = {
      matchId,
      whiteId: current.userId,
      blackId: 0,
      whiteName: current.displayName,
      blackName: "Searching online…",
      variant,
      initialFen: startFen,
      fen: startFen,
      moves: [],
      turn: "w",
      whiteChecks: 0,
      blackChecks: 0,
      status: "waiting",
      winner: "",
      endReason: "",
      timeControlSec: sec,
      incrementSec: inc,
      whiteTimeMs: sec * 1000,
      blackTimeMs: sec * 1000,
      lastMoveAt: 0,
      version: 0,
      createdAt: Math.floor(Date.now() / 1000),
    };
    saveLocalPvpMatches([match, ...all]);
    broadcastSync("chess_update", { matchId });
    return { match, matched: false, inviteLink: `${window.location.origin}/?startapp=chess_${matchId}` };
  }

  if (action === "create") {
    const tc = String(payload.timeControl || "blitz");
    const variant = (typeof payload.variant === "string" ? payload.variant : "standard") as ChessVariant;
    const sec = tc === "bullet" ? 60 : tc === "rapid" ? 600 : tc === "untimed" ? 0 : 180;
    const inc = tc === "blitz" ? 2 : 0;
    const matchId = `m_${randomHex(4)}`;
    const startFen = initialFenForVariant(variant);
    const match: PvpMatch = {
      matchId,
      whiteId: current.userId,
      blackId: 0,
      whiteName: current.displayName,
      blackName: "Open Seat",
      variant,
      initialFen: startFen,
      fen: startFen,
      moves: [],
      turn: "w",
      whiteChecks: 0,
      blackChecks: 0,
      status: "waiting",
      winner: "",
      endReason: "",
      timeControlSec: sec,
      incrementSec: inc,
      whiteTimeMs: sec * 1000,
      blackTimeMs: sec * 1000,
      lastMoveAt: 0,
      version: 0,
      createdAt: Math.floor(Date.now() / 1000),
    };
    saveLocalPvpMatches([match, ...getLocalPvpMatches()]);
    broadcastSync("chess_update", { matchId });
    return { match, inviteLink: `${window.location.origin}/?startapp=chess_${matchId}` };
  }

  if (action === "get" || action === "join") {
    const all = getLocalPvpMatches();
    const idx = all.findIndex((m) => m.matchId === payload.matchId);
    if (idx < 0) throw new Error("Match not found.");
    if (action === "join" && all[idx].status === "waiting" && all[idx].blackId === 0 && all[idx].whiteId !== current.userId) {
      all[idx] = {
        ...all[idx],
        blackId: current.userId,
        blackName: current.displayName,
        status: "active",
        lastMoveAt: Date.now(),
        version: all[idx].version + 1,
      };
      saveLocalPvpMatches(all);
      broadcastSync("chess_update", { matchId: all[idx].matchId });
    }
    return { match: all[idx] };
  }

  if (action === "move") {
    const all = getLocalPvpMatches();
    const idx = all.findIndex((m) => m.matchId === payload.matchId);
    if (idx < 0) throw new Error("Match not found.");
    const m = all[idx];
    const expectedId = m.turn === "w" ? m.whiteId : m.blackId;
    if (m.blackId !== 0 && expectedId !== current.userId) {
      throw new Error("It is not your turn (sign into the other account tab to move Black).");
    }
    const updated = applyLocalChessMove(m, payload.move as { from: string; to: string; promotion?: string });
    all[idx] = updated;
    saveLocalPvpMatches(all);
    broadcastSync("chess_update", { matchId: updated.matchId });
    return { match: updated };
  }

  if (action === "resign") {
    const all = getLocalPvpMatches();
    const idx = all.findIndex((m) => m.matchId === payload.matchId);
    if (idx < 0) throw new Error("Match not found.");
    const winner = all[idx].whiteId === current.userId ? "b" : "w";
    const updated: PvpMatch = { ...all[idx], status: "finished", winner, endReason: "resignation" };
    all[idx] = updated;
    saveLocalPvpMatches(all);
    broadcastSync("chess_update", { matchId: updated.matchId });
    return { match: updated };
  }

  throw new Error("Unsupported local chess action");
}

// Local demo duel helpers. Demo-only, never synced: the local duel's
// configJson lives in localStorage and mirrors what the server keeps
// server-side (mine positions, crash point, pulse sequence). The game
// components never read it — only these demo branches do.
function settleLocalDuelIfReady(duel: ArcadeDuel): ArcadeDuel {
  if (duel.creatorScore < 0 || duel.challengerScore < 0 || duel.status === "finished") return duel;
  let winnerId = 0;
  if (duel.gameType === "pulse" && duel.configJson.subMode === "sprint") {
    if (duel.creatorScore < duel.challengerScore) winnerId = duel.creatorId;
    else if (duel.challengerScore < duel.creatorScore) winnerId = duel.challengerId;
  } else if (duel.creatorScore > duel.challengerScore) {
    winnerId = duel.creatorId;
  } else if (duel.challengerScore > duel.creatorScore) {
    winnerId = duel.challengerId;
  }
  const finished: ArcadeDuel = { ...duel, status: "finished", winnerId, version: duel.version + 1 };
  const pot = duel.wager * 2;
  if (winnerId === 0) {
    const p1 = getLocalProfileById(duel.creatorId);
    const p2 = getLocalProfileById(duel.challengerId);
    saveLocalProfile({ ...p1, coins: p1.coins + duel.wager, totalXp: p1.totalXp + 10 });
    saveLocalProfile({ ...p2, coins: p2.coins + duel.wager, totalXp: p2.totalXp + 10 });
  } else {
    const winProf = getLocalProfileById(winnerId);
    saveLocalProfile({ ...winProf, coins: winProf.coins + pot, totalXp: winProf.totalXp + 35 });
  }
  return finished;
}

function loadLocalDuelForPlay(duelId: string, userId: number, gameType: string) {
  const all = getLocalArcadeDuels();
  const idx = all.findIndex((d) => d.duelId === duelId);
  if (idx < 0) throw new Error("Duel not found.");
  const duel = all[idx];
  if (duel.creatorId !== userId && duel.challengerId !== userId) throw new Error("You are not a participant in this duel.");
  if (duel.status !== "active") throw new Error("This duel is not active.");
  if (duel.gameType !== gameType) throw new Error("This duel is a different game.");
  return { all, idx, duel };
}

function saveLocalDuel(all: ArcadeDuel[], idx: number, duel: ArcadeDuel): ArcadeDuel {
  all[idx] = duel;
  saveLocalArcadeDuels(all);
  broadcastSync("duel_update", { duelId: duel.duelId });
  return duel;
}

export async function arenaDuelApi(source: ApiSource, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (source === "telegram") {
    return callTelegramServerless<Record<string, unknown>>("arenaDuel", payload);
  }
  const action = String(payload.action || "");
  const current = getLocalProfile();
  const gameType = (["mines", "orbit", "pulse"].includes(String(payload.gameType)) ? String(payload.gameType) : "mines") as "mines" | "orbit" | "pulse";

  if (action === "lobby") {
    const all = getLocalArcadeDuels().filter((d) => d.gameType === gameType);
    return {
      openDuels: all.filter((d) => d.status === "waiting" && d.creatorId !== current.userId),
      myDuels: all.filter((d) => d.creatorId === current.userId || d.challengerId === current.userId),
    };
  }

  if (action === "create") {
    const wager = Math.max(25, Math.min(5000, Math.floor(Number(payload.wager || 50))));
    if (current.coins < wager) throw new Error("Insufficient Arcade Coins for duel stake.");
    const nextProf = saveLocalProfile({ ...current, coins: current.coins - wager });

    const seed = randomHex(20);
    const serverSeedHash = await sha256Hex(seed);
    let configJson: ArcadeDuel["configJson"] = {};
    if (gameType === "mines") {
      const mc = [5, 7, 9].includes(Number(payload.mineCount)) ? Number(payload.mineCount) : 5;
      configJson = { mineCount: mc, minePositions: await deriveMinePositions(seed, "duel_mines", mc) };
    } else if (gameType === "orbit") {
      configJson = { crashMultiplier: await deriveCrashMultiplier(seed, "duel_orbit", Math.floor(Math.random() * 90000) + 10000) };
    } else {
      const sequence = Array.from({ length: 20 }, (_, i) => ((seed.charCodeAt(i % seed.length) + i * 7) % 4));
      configJson = { subMode: payload.subMode === "sprint" ? "sprint" : "sequence", sequence };
    }

    const duel: ArcadeDuel = {
      duelId: `d_${Date.now()}_${randomHex(3)}`,
      gameType,
      seed,
      serverSeedHash,
      // Mirror the server's public duel shape: mineCount/subMode at top
      // level, so components never need to read configJson.
      mineCount: typeof configJson.mineCount === "number" ? configJson.mineCount : null,
      subMode: configJson.subMode === "sprint" ? "sprint" : configJson.subMode === "sequence" ? "sequence" : null,
      configJson,
      creatorId: current.userId,
      creatorName: current.displayName,
      challengerId: 0,
      challengerName: "Open Seat",
      wager,
      creatorScore: -1,
      challengerScore: -1,
      winnerId: 0,
      status: "waiting",
      version: 0,
      createdAt: Math.floor(Date.now() / 1000),
    };
    saveLocalArcadeDuels([duel, ...getLocalArcadeDuels()]);
    broadcastSync("duel_update", { duelId: duel.duelId });
    return { duel, inviteLink: `${window.location.origin}/?startapp=${gameType}_${duel.duelId}`, profile: nextProf };
  }

  if (action === "join") {
    const all = getLocalArcadeDuels();
    const idx = all.findIndex((d) => d.duelId === payload.duelId);
    if (idx < 0) throw new Error("Duel not found.");
    const d = all[idx];
    if (d.creatorId === current.userId || d.challengerId === current.userId) return { duel: d, profile: current };
    if (d.status !== "waiting" || d.challengerId !== 0) throw new Error("Duel seat already filled.");
    if (current.coins < d.wager) throw new Error(`Need ${d.wager} Coins to join this duel.`);
    const nextProf = saveLocalProfile({ ...current, coins: current.coins - d.wager });
    all[idx] = { ...d, challengerId: current.userId, challengerName: current.displayName, status: "active", version: d.version + 1 };
    saveLocalArcadeDuels(all);
    broadcastSync("duel_update", { duelId: d.duelId });
    return { duel: all[idx], profile: nextProf };
  }

  // Server-recorded duel play (local demo mirrors). Demo-only, never
  // synced. The old `submit` action (client-supplied score) is deleted
  // server-side and removed here too: scores come only from these play
  // actions, validated against the stored duel config.
  if (action === "duelMinesReveal") {
    const { all, idx, duel } = loadLocalDuelForPlay(String(payload.duelId || ""), current.userId, "mines");
    const cfg = (duel.configJson || {}) as Record<string, unknown>;
    const isCreator = duel.creatorId === current.userId;
    if (Boolean(isCreator ? cfg.doneCreator : cfg.doneChallenger)) return { duel, done: true };
    const tile = Math.floor(Number(payload.tile ?? -1));
    if (!Number.isInteger(tile) || tile < 0 || tile >= 25) throw new Error("Invalid tile index.");
    const mines = Array.isArray(cfg.minePositions) ? (cfg.minePositions as number[]) : [];
    const revealedKey = isCreator ? "revealedCreator" : "revealedChallenger";
    const doneKey = isCreator ? "doneCreator" : "doneChallenger";
    const revealed = Array.isArray(cfg[revealedKey]) ? [...(cfg[revealedKey] as number[])] : [];
    if (revealed.includes(tile)) throw new Error("Tile already revealed.");
    const hitMine = mines.includes(tile);
    let done = false;
    let nextScore = -1;
    let nextRevealed = revealed;
    if (hitMine) {
      nextScore = revealed.length;
      done = true;
    } else {
      nextRevealed = [...revealed, tile];
      if (nextRevealed.length >= 25 - mines.length) {
        nextScore = nextRevealed.length;
        done = true;
      }
    }
    const nextCfg = { ...cfg, [revealedKey]: nextRevealed, [doneKey]: done } as ArcadeDuel["configJson"];
    let updated: ArcadeDuel = { ...duel, configJson: nextCfg, version: duel.version + 1 };
    if (done) {
      updated = settleLocalDuelIfReady({ ...updated, creatorScore: isCreator ? nextScore : duel.creatorScore, challengerScore: !isCreator ? nextScore : duel.challengerScore });
    }
    saveLocalDuel(all, idx, updated);
    return { duel: updated, hitMine, tile, revealedTiles: nextRevealed, score: done ? nextScore : nextRevealed.length, done };
  }

  if (action === "duelMinesCashout") {
    const { all, idx, duel } = loadLocalDuelForPlay(String(payload.duelId || ""), current.userId, "mines");
    const cfg = (duel.configJson || {}) as Record<string, unknown>;
    const isCreator = duel.creatorId === current.userId;
    if (Boolean(isCreator ? cfg.doneCreator : cfg.doneChallenger)) return { duel, done: true };
    const revealedKey = isCreator ? "revealedCreator" : "revealedChallenger";
    const doneKey = isCreator ? "doneCreator" : "doneChallenger";
    const revealed = Array.isArray(cfg[revealedKey]) ? (cfg[revealedKey] as number[]) : [];
    const score = revealed.length;
    const nextCfg = { ...cfg, [doneKey]: true } as ArcadeDuel["configJson"];
    const updated = settleLocalDuelIfReady({
      ...duel,
      configJson: nextCfg,
      creatorScore: isCreator ? score : duel.creatorScore,
      challengerScore: !isCreator ? score : duel.challengerScore,
      version: duel.version + 1,
    });
    saveLocalDuel(all, idx, updated);
    return { duel: updated, score, done: true };
  }

  if (action === "duelOrbitCashout") {
    const { all, idx, duel } = loadLocalDuelForPlay(String(payload.duelId || ""), current.userId, "orbit");
    const cfg = (duel.configJson || {}) as Record<string, unknown>;
    const isCreator = duel.creatorId === current.userId;
    if (Boolean(isCreator ? cfg.doneCreator : cfg.doneChallenger)) return { duel, done: true };
    const crash = Number(cfg.crashMultiplier);
    const requested = Number(payload.cashoutMultiplier ?? 0);
    if (!Number.isFinite(requested) || requested < 1.01) throw new Error("Cashout multiplier must be at least 1.01x.");
    const cashout = Number(requested.toFixed(2));
    const score = cashout <= crash ? cashout : 0;
    const doneKey = isCreator ? "doneCreator" : "doneChallenger";
    const nextCfg = { ...cfg, [doneKey]: true } as ArcadeDuel["configJson"];
    const updated = settleLocalDuelIfReady({
      ...duel,
      configJson: nextCfg,
      creatorScore: isCreator ? score : duel.creatorScore,
      challengerScore: !isCreator ? score : duel.challengerScore,
      version: duel.version + 1,
    });
    saveLocalDuel(all, idx, updated);
    return { duel: updated, score, crashed: score === 0, done: true };
  }

  if (action === "duelOrbitProbe") {
    const { all, idx, duel } = loadLocalDuelForPlay(String(payload.duelId || ""), current.userId, "orbit");
    const cfg = (duel.configJson || {}) as Record<string, unknown>;
    const isCreator = duel.creatorId === current.userId;
    if (Boolean(isCreator ? cfg.doneCreator : cfg.doneChallenger)) return { duel, crashed: false, done: true };
    const crash = Number(cfg.crashMultiplier);
    const currentMult = Number(payload.currentMultiplier ?? 1);
    if (!Number.isFinite(crash) || !Number.isFinite(currentMult) || currentMult < crash) {
      return { duel, crashed: false, done: false };
    }
    const doneKey = isCreator ? "doneCreator" : "doneChallenger";
    const nextCfg = { ...cfg, [doneKey]: true } as ArcadeDuel["configJson"];
    const updated = settleLocalDuelIfReady({
      ...duel,
      configJson: nextCfg,
      creatorScore: isCreator ? 0 : duel.creatorScore,
      challengerScore: !isCreator ? 0 : duel.challengerScore,
      version: duel.version + 1,
    });
    saveLocalDuel(all, idx, updated);
    return { duel: updated, crashed: true, done: true, score: 0 };
  }

  if (action === "duelPulseTaps") {
    const { all, idx, duel } = loadLocalDuelForPlay(String(payload.duelId || ""), current.userId, "pulse");
    const cfg = (duel.configJson || {}) as Record<string, unknown>;
    const isCreator = duel.creatorId === current.userId;
    if (Boolean(isCreator ? cfg.doneCreator : cfg.doneChallenger)) return { duel, done: true };
    const doneKey = isCreator ? "doneCreator" : "doneChallenger";
    const taps = Array.isArray(payload.taps) ? (payload.taps as unknown[]) : [];
    let score = 0;
    let avgMs = 0;
    let clean = false;
    if (cfg.subMode === "sequence") {
      const sequence = Array.isArray(cfg.sequence) ? (cfg.sequence as number[]) : [];
      for (let i = 0; i < Math.min(taps.length, sequence.length, 25); i += 1) {
        if (Number(taps[i]) === Number(sequence[i])) score += 1;
        else break;
      }
    } else {
      // Sprint: the caller passes the challenge schedule it received from
      // startPulseChallenge (local demo only; the server re-derives it
      // from its stored challenge and ignores this field).
      const schedule = Array.isArray(payload.schedule)
        ? (payload.schedule as Array<{ atMs?: number }>)
        : [];
      const atMsList = taps
        .map((t) => Number((t as { atMs?: unknown })?.atMs))
        .filter((n) => Number.isFinite(n) && n >= 0);
      if (schedule.length === 5 && atMsList.length > 0 && atMsList[0] >= Number(schedule[0]?.atMs || 0)) {
        const latencies: number[] = [];
        let valid = true;
        for (const cue of schedule) {
          const tap = atMsList.find((t) => t >= Number(cue.atMs || 0));
          if (!tap) { valid = false; break; }
          const latency = tap - Number(cue.atMs || 0);
          if (latency < 120 || latency > 2000) { valid = false; break; }
          latencies.push(latency);
        }
        if (valid && latencies.length === 5) {
          avgMs = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
          clean = true;
        }
      }
      score = clean ? avgMs : 9999;
    }
    const nextCfg = { ...cfg, [doneKey]: true } as ArcadeDuel["configJson"];
    const updated = settleLocalDuelIfReady({
      ...duel,
      configJson: nextCfg,
      creatorScore: isCreator ? score : duel.creatorScore,
      challengerScore: !isCreator ? score : duel.challengerScore,
      version: duel.version + 1,
    });
    saveLocalDuel(all, idx, updated);
    return { duel: updated, score, avgMs, clean, done: true };
  }

  throw new Error("Unsupported duel action");
}

export async function orbitActionApi(source: ApiSource, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (source === "telegram") {
    return callTelegramServerless<Record<string, unknown>>("orbitRound", payload);
  }
  const action = String(payload.action || "");
  if (action === "history") {
    return { history: getLocalOrbitHistory() };
  }
  const current = getLocalProfile();
  if (action === "commit") {
    const wager = Math.floor(Number(payload.wager || 0));
    if (wager < 25 || wager > current.coins) throw new Error("Wager must be at least 25 Coins.");
    const next = saveLocalProfile({ ...current, coins: current.coins - wager });

    const serverSeed = randomHex(32);
    const serverSeedHash = await sha256Hex(serverSeed);
    const clientSeed = String(payload.clientSeed || `orbit_${randomHex(4)}`);
    const nonce = Math.floor(Math.random() * 900000) + 100000;
    const crashMultiplier = await deriveCrashMultiplier(serverSeed, clientSeed, nonce);
    const roundId = `orb_${Date.now()}_${randomHex(4)}`;

    const history = getLocalOrbitHistory();
    history.unshift({
      roundId,
      wager,
      serverSeed,
      serverSeedHash,
      clientSeed,
      nonce,
      crashMultiplier,
      cashedOutMultiplier: 0,
      payout: 0,
      status: "committed",
    });
    saveLocalOrbitHistory(history);

    return { roundId, serverSeedHash, clientSeed, nonce, wager, profile: next };
  }

  if (action === "probe") {
    const history = getLocalOrbitHistory();
    const idx = history.findIndex((r) => r.roundId === payload.roundId);
    if (idx < 0) throw new Error("Round not found.");
    const r = history[idx];
    const currentMult = Number(payload.currentMultiplier || 1);
    const crashMult = Number(r.crashMultiplier);
    if (r.status === "settled") {
      return {
        crashed: Number(r.payout) === 0,
        settled: true,
        crashMultiplier: crashMult,
        serverSeed: r.serverSeed,
        serverSeedHash: r.serverSeedHash,
        clientSeed: r.clientSeed,
        nonce: r.nonce,
      };
    }
    if (currentMult >= crashMult) {
      history[idx] = { ...r, status: "settled", cashedOutMultiplier: 0, payout: 0 };
      saveLocalOrbitHistory(history);
      return {
        crashed: true,
        settled: true,
        won: false,
        payout: 0,
        xpGain: 0,
        crashMultiplier: crashMult,
        serverSeed: r.serverSeed,
        serverSeedHash: r.serverSeedHash,
        clientSeed: r.clientSeed,
        nonce: r.nonce,
        profile: current,
      };
    }
    return { crashed: false };
  }

  if (action === "settle") {
    const history = getLocalOrbitHistory();
    const idx = history.findIndex((r) => r.roundId === payload.roundId);
    if (idx < 0) throw new Error("Round not found.");
    const r = history[idx];
    if (r.status === "settled") return { ...r, won: Number(r.payout) > 0, profile: current };

    const reqMult = Number(payload.cashoutMultiplier || 0);
    const crashMult = Number(r.crashMultiplier);
    const won = reqMult >= 1.01 && reqMult <= crashMult;
    let payout = won ? Math.round(Number(r.wager) * reqMult) : 0;
    let baseXp = won && reqMult >= 1.25 ? Math.min(18, Math.round(reqMult * 3)) : 0;

    const currentStage = current.orbitStage || 1;
    const sector = ORBIT_SECTORS.find((s) => s.stage === currentStage);
    let stageCleared = false;
    let nextStage = currentStage;
    let bonusUnlockedItem = "";

    // Local demo mirrors the server's skill-based clears (see
    // tgcloud/lib/progression.js): count qualifying cashouts in questStats.
    const clearAt = sector ? Number(sector.clearAt ?? sector.targetMult) : 0;
    const clearsNeeded = sector ? Number(sector.clearsNeeded || 1) : 1;
    const questStats = { ...(current.questStats || {}) };
    if (won && sector && reqMult >= clearAt && Number(r.wager) >= sector.minWager) {
      const clears = Number(questStats[`orbitClears_${currentStage}`] || 0) + 1;
      questStats[`orbitClears_${currentStage}`] = clears;
      if (clears >= clearsNeeded) {
        stageCleared = true;
        payout += sector.coins;
        baseXp += sector.xp;
        nextStage = Math.min(ORBIT_SECTORS.length + 1, currentStage + 1);
        if (sector.unlockItem) bonusUnlockedItem = sector.unlockItem;
      }
    }

    const xpGain = withVipXp(current, baseXp);
    history[idx] = { ...r, status: "settled", cashedOutMultiplier: won ? reqMult : 0, payout };
    saveLocalOrbitHistory(history);

    const unlocked = new Set(current.unlockedItems);
    if (bonusUnlockedItem) unlocked.add(bonusUnlockedItem);

    const next = saveLocalProfile({
      ...current,
      coins: current.coins + payout,
      totalXp: current.totalXp + xpGain,
      orbitStage: nextStage,
      questStats,
      unlockedItems: Array.from(unlocked),
    });
    return {
      roundId: r.roundId,
      won,
      payout,
      xpGain,
      stageCleared,
      clearedStageNumber: stageCleared ? currentStage : 0,
      bonusUnlockedItem,
      crashMultiplier: crashMult,
      cashedOutMultiplier: won ? reqMult : 0,
      serverSeed: r.serverSeed,
      serverSeedHash: r.serverSeedHash,
      clientSeed: r.clientSeed,
      nonce: r.nonce,
      profile: next,
    };
  }
  throw new Error("Unsupported orbit action");
}

function evalLocalMinesStage(current: PlayerProfile, mineCount: number, safeRevealed: number, wager: number) {
  const curStage = current.minesStage || 1;
  const floor = VAULT_FLOORS.find((f) => f.stage === curStage);
  if (floor && mineCount <= Number(floor.maxMines ?? 99) && safeRevealed >= floor.minSafe && wager >= floor.minWager) {
    return {
      stageCleared: true,
      clearedStageNumber: curStage,
      nextStage: Math.min(VAULT_FLOORS.length + 1, curStage + 1),
      bonusCoins: floor.coins,
      bonusXp: floor.xp,
      bonusShields: curStage === 3 ? 1 : 0,
      bonusHints: curStage === 5 ? 2 : 0,
    };
  }
  return { stageCleared: false, clearedStageNumber: 0, nextStage: curStage, bonusCoins: 0, bonusXp: 0, bonusShields: 0, bonusHints: 0 };
}

export async function minesActionApi(source: ApiSource, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (source === "telegram") {
    return callTelegramServerless<Record<string, unknown>>("minesGame", payload);
  }
  const action = String(payload.action || "");
  const current = getLocalProfile();

  if (action === "active") {
    const rec = getLocalMinesRecord();
    if (!rec || rec.status !== "active") return { game: null };
    const revealed = (rec.revealedTiles as number[]) || [];
    const mult = computeMinesMultiplier(revealed.length, Number(rec.mineCount));
    return {
      game: {
        gameId: rec.gameId,
        wager: rec.wager,
        mineCount: rec.mineCount,
        revealedTiles: revealed,
        serverSeedHash: rec.serverSeedHash,
        clientSeed: rec.clientSeed,
        multiplier: mult,
        potentialPayout: Math.round(Number(rec.wager) * mult),
      },
    };
  }

  if (action === "start") {
    const wager = Math.floor(Number(payload.wager || 0));
    const mineCount = Number(payload.mineCount || 5);
    if (mineCount >= 9 && current.level < 4 && !current.coachUnlocked) {
      throw new Error("9+ Mine Quantum Vaults unlock at Level 4 or Grandmaster Pass.");
    }
    if (wager < 25 || wager > current.coins) throw new Error("Wager must be at least 25 Coins.");
    const next = saveLocalProfile({ ...current, coins: current.coins - wager });

    const serverSeed = randomHex(32);
    const serverSeedHash = await sha256Hex(serverSeed);
    const clientSeed = String(payload.clientSeed || `mines_${randomHex(4)}`);
    const minePositions = await deriveMinePositions(serverSeed, clientSeed, mineCount);
    const gameId = `min_${Date.now()}_${randomHex(4)}`;
    saveLocalMinesRecord({
      gameId,
      wager,
      mineCount,
      minePositions,
      revealedTiles: [],
      serverSeed,
      serverSeedHash,
      clientSeed,
      status: "active",
    });
    return { gameId, wager, mineCount, serverSeedHash, clientSeed, revealedTiles: [], profile: next };
  }

  if (action === "reveal") {
    const rec = getLocalMinesRecord();
    if (!rec || rec.status !== "active") throw new Error("No active board.");
    const tile = Number(payload.tile);
    const mines = rec.minePositions as number[];
    const revealed = rec.revealedTiles as number[];
    if (mines.includes(tile)) {
      saveLocalMinesRecord(null);
      return {
        hitMine: true,
        tile,
        revealedTiles: revealed,
        minePositions: mines,
        serverSeed: rec.serverSeed,
        serverSeedHash: rec.serverSeedHash,
        clientSeed: rec.clientSeed,
        payout: 0,
        xpGain: 0,
        profile: current,
      };
    }
    const nextRevealed = [...revealed, tile];
    const mult = computeMinesMultiplier(nextRevealed.length, Number(rec.mineCount));
    const potentialPayout = Math.round(Number(rec.wager) * mult);
    const clearedBoard = nextRevealed.length >= 25 - Number(rec.mineCount);

    if (clearedBoard) {
      saveLocalMinesRecord(null);
      const st = evalLocalMinesStage(current, Number(rec.mineCount), nextRevealed.length, Number(rec.wager));
      const xpGain = withVipXp(current, 30 + st.bonusXp);
      const totalPayout = potentialPayout + st.bonusCoins;
      const next = saveLocalProfile({
        ...current,
        coins: current.coins + totalPayout,
        totalXp: current.totalXp + xpGain,
        minesStage: st.nextStage,
        streakShields: current.streakShields + st.bonusShields,
        hintsBalance: current.hintsBalance + st.bonusHints,
      });
      return {
        hitMine: false,
        clearedBoard: true,
        tile,
        revealedTiles: nextRevealed,
        multiplier: mult,
        payout: totalPayout,
        xpGain,
        stageCleared: st.stageCleared,
        clearedStageNumber: st.clearedStageNumber,
        minePositions: mines,
        serverSeed: rec.serverSeed,
        serverSeedHash: rec.serverSeedHash,
        clientSeed: rec.clientSeed,
        profile: next,
      };
    }
    saveLocalMinesRecord({ ...rec, revealedTiles: nextRevealed });
    return { hitMine: false, clearedBoard: false, tile, revealedTiles: nextRevealed, multiplier: mult, potentialPayout };
  }

  if (action === "cashout") {
    const rec = getLocalMinesRecord();
    if (!rec || rec.status !== "active") throw new Error("No active board.");
    const revealed = rec.revealedTiles as number[];
    if (!revealed.length) throw new Error("Reveal at least 1 crystal first.");
    const mult = computeMinesMultiplier(revealed.length, Number(rec.mineCount));
    const st = evalLocalMinesStage(current, Number(rec.mineCount), revealed.length, Number(rec.wager));
    const payout = Math.round(Number(rec.wager) * mult) + st.bonusCoins;
    const baseXp = (revealed.length >= 2 ? Math.min(20, revealed.length * 3) : 0) + st.bonusXp;
    const xpGain = withVipXp(current, baseXp);
    saveLocalMinesRecord(null);
    const next = saveLocalProfile({
      ...current,
      coins: current.coins + payout,
      totalXp: current.totalXp + xpGain,
      minesStage: st.nextStage,
      streakShields: current.streakShields + st.bonusShields,
      hintsBalance: current.hintsBalance + st.bonusHints,
    });
    return {
      cashedOut: true,
      payout,
      xpGain,
      multiplier: mult,
      stageCleared: st.stageCleared,
      clearedStageNumber: st.clearedStageNumber,
      minePositions: rec.minePositions,
      serverSeed: rec.serverSeed,
      serverSeedHash: rec.serverSeedHash,
      clientSeed: rec.clientSeed,
      profile: next,
    };
  }
  throw new Error("Unsupported mines action");
}

// Local demo pulse challenges (in-memory only, never synced). The schedule
// is generated here in demo mode; in Telegram mode it comes from the
// server and taps are scored server-side.
const localPulseChallenges = new Map<string, { kind: "trap" | "sprint"; schedule: Array<{ cell?: number; isTrap?: boolean; atMs: number }> }>();

export async function pulseActionApi(source: ApiSource, payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  if (source === "telegram") {
    return callTelegramServerless<Record<string, unknown>>("pulseAction", payload);
  }
  const action = String(payload.action || "");
  const current = getLocalProfile();

  if (action === "startSequence") {
    const sequence = Array.from({ length: 30 }, () => Math.floor(Math.random() * 4));
    const runId = `seq_${Date.now()}`;
    saveLocalSequenceState({ runId, sequence, score: 0 });
    return { runId, round: 1, pattern: sequence.slice(0, 3) };
  }

  if (action === "submitSequence") {
    const state = getLocalSequenceState();
    const taps = (payload.taps as number[]) || [];
    if (!state || state.runId !== payload.runId) throw new Error("Sequence expired.");
    const expected = state.sequence.slice(0, state.score + 3);
    const ok = taps.length === expected.length && expected.every((v, i) => Number(taps[i]) === v);
    if (!ok) {
      saveLocalSequenceState(null);
      return { ok: false, gameOver: true, finalScore: state.score, expectedPattern: expected, profile: current };
    }
    const nextScore = state.score + 1;
    const cleared = nextScore + 3 > state.sequence.length;
    saveLocalSequenceState(cleared ? null : { ...state, score: nextScore });

    let coinReward = nextScore >= 3 ? 18 + nextScore * 3 : 5;
    let baseXp = nextScore >= 3 ? 6 : 1;
    const curStage = current.pulseStage || 1;
    let nextStage = curStage;
    let stageCleared = false;
    let bonusHints = 0;

    if (curStage === 1 && nextScore >= 5) {
      stageCleared = true;
      nextStage = 2;
      coinReward += PULSE_STAGES[0].coins;
      baseXp += PULSE_STAGES[0].xp;
    } else if (curStage === 4 && nextScore >= 8) {
      stageCleared = true;
      nextStage = 5;
      coinReward += PULSE_STAGES[3].coins;
      baseXp += PULSE_STAGES[3].xp;
      bonusHints = 2;
    }

    const xpReward = withVipXp(current, baseXp);
    const next = saveLocalProfile({
      ...current,
      coins: current.coins + coinReward,
      totalXp: current.totalXp + xpReward,
      pulseStage: nextStage,
      hintsBalance: current.hintsBalance + bonusHints,
      bestSequenceScore: Math.max(current.bestSequenceScore, nextScore),
    });
    return {
      ok: true,
      gameOver: cleared,
      score: nextScore,
      round: nextScore + 1,
      coinReward,
      xpReward,
      stageCleared,
      clearedStageNumber: stageCleared ? curStage : 0,
      nextPattern: cleared ? [] : state.sequence.slice(0, nextScore + 3),
      profile: next,
    };
  }

  // Server-issued pulse challenges (local demo mirror). Demo-only, never
  // synced: the schedule is generated here and taps are scored with the
  // same rules the server uses (trap +5/-3 per window, sprint latencies
  // 120–2000ms). The old recordPulse action (client-supplied avgMs /
  // trapScore) is deleted server-side and removed here too.
  if (action === "startPulseChallenge") {
    const kind = payload.kind === "sprint" ? "sprint" : "trap";
    let schedule: Array<{ cell?: number; isTrap?: boolean; atMs: number }>;
    if (kind === "sprint") {
      schedule = Array.from({ length: 5 }, (_, i) => ({ atMs: 800 + i * 1500 }));
    } else {
      schedule = Array.from({ length: 20 }, (_, i) => ({
        cell: Math.floor(Math.random() * 9),
        isTrap: Math.random() < 0.6,
        atMs: i * 1200,
      }));
    }
    const challengeId = `local_pls_${Date.now()}_${randomHex(4)}`;
    localPulseChallenges.set(challengeId, { kind, schedule });
    return { challengeId, kind, schedule };
  }

  if (action === "submitPulse") {
    const challengeId = String(payload.challengeId || "");
    const challenge = localPulseChallenges.get(challengeId);
    if (!challenge) throw new Error("Pulse challenge not found.");
    localPulseChallenges.delete(challengeId);
    const rawTaps = Array.isArray(payload.taps) ? (payload.taps as Array<{ cell?: unknown; atMs?: unknown }>) : [];
    const taps = rawTaps.map((t) => ({ cell: t.cell !== undefined ? Number(t.cell) : undefined, atMs: Number(t.atMs) || 0 }));
    let avgMs = 0;
    let cleanSprint = false;
    let trapScore = 0;
    if (challenge.kind === "sprint") {
      const cues = challenge.schedule;
      const sorted = [...taps].sort((a, b) => a.atMs - b.atMs);
      let ok = sorted.length > 0 && sorted[0].atMs >= (cues[0]?.atMs || 0);
      const latencies: number[] = [];
      if (ok) {
        for (const cue of cues) {
          const tap = sorted.find((t) => t.atMs >= (cue.atMs || 0));
          if (!tap) { ok = false; break; }
          const latency = tap.atMs - (cue.atMs || 0);
          if (latency < 120 || latency > 2000) { ok = false; break; }
          latencies.push(latency);
        }
      }
      if (ok && latencies.length === cues.length) {
        avgMs = Math.round(latencies.reduce((a, b) => a + b, 0) / latencies.length);
        cleanSprint = true;
      }
    } else {
      let score = 0;
      for (const entry of challenge.schedule) {
        const hit = taps.some(
          (t) => t.cell === entry.cell && t.atMs >= (entry.atMs || 0) + 120 && t.atMs <= (entry.atMs || 0) + 2000
        );
        if (hit) score += entry.isTrap ? 5 : -3;
      }
      trapScore = Math.max(0, Math.min(100, score));
    }

    let coinGain = 0;
    let baseXp = 0;
    if (challenge.kind === "sprint" && cleanSprint && avgMs > 0) {
      coinGain = avgMs <= 265 ? 55 : 25;
      baseXp = avgMs <= 265 ? 14 : 6;
    } else if (challenge.kind === "trap" && trapScore >= 40) {
      coinGain = Math.min(50, Math.floor(trapScore / 2));
      baseXp = Math.min(18, Math.floor(trapScore / 8));
    }
    const curStage = current.pulseStage || 1;
    let nextStage = curStage;
    let stageCleared = false;
    if (curStage === 2 && challenge.kind === "trap" && trapScore >= 85) {
      stageCleared = true;
      nextStage = 3;
      coinGain += PULSE_STAGES[1].coins;
      baseXp += PULSE_STAGES[1].xp;
    } else if (curStage === 3 && challenge.kind === "sprint" && cleanSprint && avgMs > 0 && avgMs <= 265) {
      stageCleared = true;
      nextStage = 4;
      coinGain += PULSE_STAGES[2].coins;
      baseXp += PULSE_STAGES[2].xp;
    } else if (curStage === 5 && challenge.kind === "sprint" && cleanSprint && avgMs > 0 && avgMs <= 225) {
      stageCleared = true;
      nextStage = 6;
      coinGain += PULSE_STAGES[4].coins;
      baseXp += PULSE_STAGES[4].xp;
    }
    const xpGain = withVipXp(current, baseXp);
    const next = saveLocalProfile({
      ...current,
      bestPulseMs: cleanSprint && avgMs > 0 ? (current.bestPulseMs > 0 ? Math.min(current.bestPulseMs, avgMs) : avgMs) : current.bestPulseMs,
      coins: current.coins + coinGain,
      totalXp: current.totalXp + xpGain,
      pulseStage: nextStage,
    });
    return { profile: next, coinGain, xpGain, avgMs, trapScore, cleanSprint, stageCleared, clearedStageNumber: stageCleared ? curStage : 0 };
  }

  throw new Error("Unsupported pulse action");
}

export async function getLeaderboardApi(source: ApiSource): Promise<LeaderboardResponse> {
  if (source === "telegram") {
    return callTelegramServerless<LeaderboardResponse>("getLeaderboard");
  }
  const cur = getLocalProfile();
  const all = listAllLocalProfiles();
  const list = (all.length ? all : [cur]).map((p) => ({
    userId: p.userId,
    displayName: p.userId === cur.userId ? `${p.displayName} (You)` : p.displayName,
    chessElo: p.chessElo,
    chessWins: p.chessWins,
    totalXp: p.totalXp,
    level: p.level,
    coins: p.coins,
    bestSequenceScore: p.bestSequenceScore,
    equippedFrame: p.equippedFrame,
  }));
  return {
    viewerId: cur.userId,
    chess: [...list].sort((a, b) => b.chessElo - a.chessElo),
    xp: [...list].sort((a, b) => b.totalXp - a.totalXp),
    coins: [...list].sort((a, b) => b.coins - a.coins),
    sequence: [...list].sort((a, b) => b.bestSequenceScore - a.bestSequenceScore),
    weekly: { tournament: [], season: [], weekId: "local" },
  };
}
