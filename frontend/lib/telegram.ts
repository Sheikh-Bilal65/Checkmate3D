export type ChessSkinId =
  | "obsidian_volt"
  | "crimson_velvet"
  | "royal_rosewood"
  | "arctic_sapphire"
  | "imperial_marble"
  | "cyber_emerald";

export type RocketSkinId = "solar_carbon" | "aurora_ion" | "solar_flare" | "void_plasma";

export type ChessVariant =
  | "standard"
  | "chess960"
  | "three_check"
  | "king_of_the_hill"
  | "horde"
  | "atomic";

export interface CatalogItem {
  sku: string;
  title: string;
  description: string;
  category: "chess_skin" | "rocket_skin" | "frame" | "feature" | "consumable";
  stars: number;
  coinPrice?: number;
  freeAtLevel?: number;
  freeAtStage?: string;
  equipSlot?: "equippedChessSkin" | "equippedRocketSkin" | "equippedFrame";
  itemId?: string;
  grantField?: "streakShields" | "hintsBalance" | "xpSurge";
  grantAmount?: number;
  previewAccent: string;
}

export interface PlayerProfile {
  userId: number;
  username?: string;
  displayName: string;
  bio?: string;
  totalXp: number;
  level: number;
  prestige: number;
  seasonXp: number;
  seasonPass: boolean;
  tournamentWins: number;
  totalRuns: number;
  dailyStreak: number;
  lastDailyDay: string | null;
  dailyClaimed: boolean;
  coins: number;
  chessElo: number;
  chessWins: number;
  chessLosses: number;
  chessDraws: number;
  puzzlesSolved: number;
  dailyPuzzleClaimed: boolean;
  dailyRefillClaimed: boolean;
  streakShields: number;
  hintsBalance: number;
  equippedChessSkin: ChessSkinId;
  equippedRocketSkin: RocketSkinId;
  equippedFrame: "standard" | "crown_vip";
  unlockedItems: string[];
  bestSequenceScore: number;
  bestPulseMs: number;
  bestPuzzleRush: number;
  chessStage: number;
  orbitStage: number;
  minesStage: number;
  pulseStage: number;
  variantsWon: number;
  coachUnlocked: boolean;
  defeatedBots: string[];
  claimedMissions: string[];
  questStats: Record<string, number>;
}

export interface PvpMatch {
  matchId: string;
  whiteId: number;
  blackId: number;
  whiteName: string;
  blackName: string;
  variant?: ChessVariant;
  initialFen?: string;
  fen: string;
  moves: Array<{ san: string; uci: string; fenAfter: string; by: "w" | "b"; at: number }>;
  turn: "w" | "b";
  whiteChecks?: number;
  blackChecks?: number;
  status: "waiting" | "active" | "finished" | "aborted";
  winner: "w" | "b" | "draw" | "";
  rematchOfferBy?: number;
  rematchOfferAt?: number;
  rematchOf?: string;
  endReason: string;
  timeControlSec: number;
  incrementSec: number;
  whiteTimeMs: number;
  blackTimeMs: number;
  lastMoveAt: number;
  version: number;
  createdAt: number;
}

export interface ArcadeDuel {
  duelId: string;
  gameType: "mines" | "orbit" | "pulse";
  seed?: string;
  serverSeedHash: string;
  // Public duel fields returned by the server (tgcloud/endpoints/arenaDuel.js
  // publicDuel): the server never returns seed/configJson, only these.
  mineCount?: number | null;
  subMode?: "sequence" | "sprint" | null;
  configJson: {
    mineCount?: number;
    minePositions?: number[];
    crashMultiplier?: number;
    subMode?: "sequence" | "sprint";
    sequence?: number[];
  };
  creatorId: number;
  creatorName: string;
  challengerId: number;
  challengerName: string;
  wager: number;
  creatorScore: number;
  challengerScore: number;
  winnerId: number;
  status: "waiting" | "active" | "finished";
  version: number;
  createdAt: number;
}

export interface TelegramWebAppUser {
  id?: number;
  first_name?: string;
  username?: string;
}

export interface TelegramWebApp {
  initData?: string;
  initDataUnsafe?: {
    user?: TelegramWebAppUser;
    start_param?: string;
  };
  ready?: () => void;
  expand?: () => void;
  requestFullscreen?: () => void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  openTelegramLink?: (url: string) => void;
  openInvoice?: (url: string, callback?: (status: "paid" | "cancelled" | "failed" | "pending") => void) => void;
  HapticFeedback?: {
    impactOccurred?: (style: "light" | "medium" | "heavy" | "rigid" | "soft") => void;
    notificationOccurred?: (type: "error" | "success" | "warning") => void;
  };
  BackButton?: {
    show?: () => void;
    hide?: () => void;
    onClick?: (cb: () => void) => void;
    offClick?: (cb: () => void) => void;
  };
  Serverless?: {
    call: (
      name: string,
      input: Record<string, unknown>,
      callback: (error: Error | null, result?: unknown) => void,
    ) => void;
  };
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
    Adsgram?: {
      init?: (opts: { blockId: string }) => { show: () => Promise<{ done: boolean }> };
    };
  }
}

export function getTelegramWebApp(): TelegramWebApp | undefined {
  if (typeof window === "undefined") return undefined;
  return window.Telegram?.WebApp;
}

export function isTelegramServerlessReady(): boolean {
  const tg = getTelegramWebApp();
  return Boolean(tg?.Serverless?.call && tg.initData && tg.initData.length > 0);
}

export function callTelegramServerless<T>(name: string, input: Record<string, unknown> = {}) {
  const serverless = getTelegramWebApp()?.Serverless;
  if (!serverless) return Promise.reject(new Error("Telegram Serverless is unavailable."));

  return new Promise<T>((resolve, reject) => {
    serverless.call(name, input, (error, result) => {
      if (error) reject(error);
      else resolve(result as T);
    });
  });
}

// Telegram BackButton helpers. setupBackButton shows the native back button
// and wires it to onBack(): returning true means the app handled the back
// navigation (e.g. went back a tab) and the button stays visible; returning
// false means we are at the root, so the button is hidden. Returns a cleanup
// that hides the button and detaches the handler. Everything is guarded so
// it is a no-op when tg.BackButton is absent (e.g. local demo mode).
let backButtonHandler: (() => void) | null = null;

export function setupBackButton(onBack: () => boolean): () => void {
  const bb = getTelegramWebApp()?.BackButton;
  if (!bb?.show || !bb.onClick) return () => undefined;
  if (backButtonHandler && bb.offClick) {
    try {
      bb.offClick(backButtonHandler);
    } catch {
      // Ignore detach errors; the old handler is replaced below.
    }
  }
  backButtonHandler = () => {
    let handled = false;
    try {
      handled = onBack();
    } catch {
      handled = false;
    }
    if (!handled) hideBackButton();
  };
  bb.onClick(backButtonHandler);
  bb.show();
  return hideBackButton;
}

export function hideBackButton(): void {
  const bb = getTelegramWebApp()?.BackButton;
  if (backButtonHandler && bb?.offClick) {
    try {
      bb.offClick(backButtonHandler);
    } catch {
      // Ignore detach errors.
    }
    backButtonHandler = null;
  }
  bb?.hide?.();
}

export function getStartParam(): string {
  if (typeof window === "undefined") return "";
  const tgParam = getTelegramWebApp()?.initDataUnsafe?.start_param;
  if (typeof tgParam === "string" && tgParam.trim()) return tgParam.trim();

  const search = new URLSearchParams(window.location.search);
  const qStart = search.get("startapp") || search.get("tgWebAppStartParam");
  if (qStart) return qStart.trim();
  const game = search.get("game");
  if (game) return game.trim();
  const match = search.get("match");
  if (match) return `chess_${match.trim()}`;
  return "";
}

export function buildShareLink(botUsername: string, startParam: string): string {
  if (botUsername) {
    return `https://t.me/${botUsername}?startapp=${encodeURIComponent(startParam)}`;
  }
  const url = new URL(window.location.pathname, window.location.origin);
  url.searchParams.set("startapp", startParam);
  return url.toString();
}
