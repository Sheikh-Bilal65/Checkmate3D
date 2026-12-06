import type { PieceSymbol } from "chess.js";
import { applyVariantMove, INITIAL_STANDARD_FEN } from "@/lib/chess/variants";
import { computeLevelFromXp } from "@/lib/progression";
import type {
  ArcadeDuel,
  CatalogItem,
  ChessVariant,
  PlayerProfile,
  PvpMatch,
} from "@/lib/telegram";

const HEX_CHARS = "0123456789abcdef";
const DEFAULT_UNLOCKED = ["obsidian_volt", "solar_carbon", "standard"];

const ACTIVE_ACCOUNT_KEY = "clash99_active_account_id_v1";
const ACCOUNTS_REGISTRY_KEY = "clash99_accounts_registry_v1";
const SHARED_PVP_KEY = "clash99_shared_pvp_v4";
const SHARED_DUELS_KEY = "clash99_shared_duels_v4";

export const LOCAL_CATALOG: CatalogItem[] = [
  {
    sku: "chess_crimson_velvet",
    title: "Crimson Velvet & Pewter",
    description: "Deep burgundy tournament felt trim with brushed pewter & ivory Staunton pieces. Free at Level 3 or 3,200 Coins.",
    category: "chess_skin",
    stars: 45,
    coinPrice: 3200,
    freeAtLevel: 3,
    equipSlot: "equippedChessSkin",
    itemId: "crimson_velvet",
    previewAccent: "#dc4b5c",
  },
  {
    sku: "chess_royal_rosewood",
    title: "Royal Rosewood Tournament",
    description: "Hand-rubbed mahogany & boxwood Staunton 3D board. Free at Level 5 or 6,500 Coins.",
    category: "chess_skin",
    stars: 65,
    coinPrice: 6500,
    freeAtLevel: 5,
    equipSlot: "equippedChessSkin",
    itemId: "royal_rosewood",
    previewAccent: "#d98c5f",
  },
  {
    sku: "chess_arctic_sapphire",
    title: "Arctic Sapphire & Chrome",
    description: "Glacier blue board inlay with satin steel & frosted white Staunton pieces. Free at Level 7 or 11,000 Coins.",
    category: "chess_skin",
    stars: 85,
    coinPrice: 11000,
    freeAtLevel: 7,
    equipSlot: "equippedChessSkin",
    itemId: "arctic_sapphire",
    previewAccent: "#38bdf8",
  },
  {
    sku: "chess_imperial_marble",
    title: "Imperial Marble & 24k Gold",
    description: "Carrara veined 3D marble board with brushed 24k gold and lacquered obsidian Staunton pieces.",
    category: "chess_skin",
    stars: 95,
    equipSlot: "equippedChessSkin",
    itemId: "imperial_marble",
    previewAccent: "#f0c44d",
  },
  {
    sku: "chess_cyber_emerald",
    title: "Cyber Emerald Holo Glass",
    description: "Translucent neon emerald glass 3D pieces with titanium circuit board inlays.",
    category: "chess_skin",
    stars: 120,
    equipSlot: "equippedChessSkin",
    itemId: "cyber_emerald",
    previewAccent: "#2ee58d",
  },
  {
    sku: "rocket_aurora_ion",
    title: "Aurora Ion Cruiser",
    description: "Emerald aurora hull with ion thruster halo for Orbit Crash 3D. Earned at Orbit Sector 3 or 4,500 Coins.",
    category: "rocket_skin",
    stars: 45,
    coinPrice: 4500,
    freeAtStage: "Orbit Sector 3",
    equipSlot: "equippedRocketSkin",
    itemId: "aurora_ion",
    previewAccent: "#34d399",
  },
  {
    sku: "rocket_solar_flare",
    title: "Solar Flare Mk.II Ship",
    description: "Gold-plated heatshield hull with amber plasma thruster trails for Orbit Crash 3D.",
    category: "rocket_skin",
    stars: 60,
    coinPrice: 7500,
    equipSlot: "equippedRocketSkin",
    itemId: "solar_flare",
    previewAccent: "#ff9d3b",
  },
  {
    sku: "rocket_void_plasma",
    title: "Void Plasma Interceptor",
    description: "Stealth obsidian interceptor with cyan ion afterburners for Orbit Crash 3D.",
    category: "rocket_skin",
    stars: 90,
    equipSlot: "equippedRocketSkin",
    itemId: "void_plasma",
    previewAccent: "#38bdf8",
  },
  {
    sku: "pass_grandmaster_coach",
    title: "Grandmaster Coach Pass",
    description: "Unlocks live Chess Coach Blunder Guard, post-game CAPS accuracy breakdown, early Boss & Quantum Vault access + 10 Hints.",
    category: "feature",
    stars: 149,
    freeAtLevel: 4,
    itemId: "coach_pro",
    previewAccent: "#38bdf8",
  },
  {
    sku: "frame_crown_vip",
    title: "Grandmaster Crown VIP",
    description: "Championship gold profile border, leaderboard crown flair & +25% bonus XP across every arena.",
    category: "frame",
    stars: 150,
    equipSlot: "equippedFrame",
    itemId: "crown_vip",
    previewAccent: "#f0c44d",
  },
  {
    sku: "pack_xp_surge",
    title: "XP Surge & Coin Crate",
    description: "+180 XP toward your next Level Unlock plus +300 Arcade Coins.",
    category: "consumable",
    stars: 40,
    coinPrice: 2400,
    grantField: "xpSurge",
    grantAmount: 180,
    previewAccent: "#a4eb67",
  },
  {
    sku: "pack_streak_shields_2",
    title: "Streak Shield (x2)",
    description: "Automatically protects your Daily Streak if you miss a UTC day.",
    category: "consumable",
    stars: 25,
    coinPrice: 1200,
    grantField: "streakShields",
    grantAmount: 2,
    previewAccent: "#a4eb67",
  },
  {
    sku: "pack_chess_hints_10",
    title: "Engine Hint Pack (x10)",
    description: "10 Grandmaster best-move hints for Chess AI battles, Variants, and Daily Puzzles.",
    category: "consumable",
    stars: 35,
    coinPrice: 1400,
    grantField: "hintsBalance",
    grantAmount: 10,
    previewAccent: "#60a5fa",
  },
];

export function randomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  if (typeof globalThis.crypto?.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < byteLength; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    out += HEX_CHARS[(bytes[i] >> 4) & 15] + HEX_CHARS[bytes[i] & 15];
  }
  return out;
}

function sha256Fallback(ascii: string): string {
  const rightRotate = (value: number, amount: number) => (value >>> amount) | (value << (32 - amount));
  const mathPow = Math.pow;
  const maxWord = mathPow(2, 32);
  let result = "";
  const words: number[] = [];
  const asciiBitLength = ascii.length * 8;
  const hash: number[] = [];
  const k: number[] = [];
  let primeCounter = 0;
  const isComposite: Record<number, number> = {};

  for (let candidate = 2; primeCounter < 64; candidate += 1) {
    if (!isComposite[candidate]) {
      for (let i = 0; i < 313; i += candidate) isComposite[i] = candidate;
      hash[primeCounter] = (mathPow(candidate, 0.5) * maxWord) | 0;
      k[primeCounter] = (mathPow(candidate, 1 / 3) * maxWord) | 0;
      primeCounter += 1;
    }
  }

  ascii += "\x80";
  while ((ascii.length % 64) - 56) ascii += "\x00";
  for (let i = 0; i < ascii.length; i += 1) {
    const j = ascii.charCodeAt(i);
    words[i >> 2] |= j << (((3 - i) % 4) * 8);
  }
  words[words.length] = (asciiBitLength / maxWord) | 0;
  words[words.length] = asciiBitLength;

  for (let j = 0; j < words.length;) {
    const w = words.slice(j, (j += 16));
    const oldHash = hash.slice(0);
    for (let i = 0; i < 64; i += 1) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = hash[0];
      const e = hash[4];
      const temp1 =
        hash[7] +
        (rightRotate(e, 6) ^ rightRotate(e, 11) ^ rightRotate(e, 25)) +
        ((e & hash[5]) ^ (~e & hash[6])) +
        k[i] +
        (w[i] =
          i < 16
            ? w[i]
            : (w[i - 16] +
                (rightRotate(w15, 7) ^ rightRotate(w15, 18) ^ (w15 >>> 3)) +
                w[i - 7] +
                (rightRotate(w2, 17) ^ rightRotate(w2, 19) ^ (w2 >>> 10))) |
              0);
      const temp2 =
        (rightRotate(a, 2) ^ rightRotate(a, 13) ^ rightRotate(a, 22)) +
        ((a & hash[1]) ^ (a & hash[2]) ^ (hash[1] & hash[2]));
      hash[7] = hash[6];
      hash[6] = hash[5];
      hash[5] = hash[4];
      hash[4] = (hash[3] + temp1) | 0;
      hash[3] = hash[2];
      hash[2] = hash[1];
      hash[1] = hash[0];
      hash[0] = (temp1 + temp2) | 0;
    }
    for (let i = 0; i < 8; i += 1) {
      hash[i] = (hash[i] + oldHash[i]) | 0;
    }
  }

  for (let i = 0; i < 8; i += 1) {
    for (let j = 3; j + 1; j -= 1) {
      const b = (hash[i] >> (j * 8)) & 255;
      result += (b < 16 ? "0" : "") + b.toString(16);
    }
  }
  return result;
}

export async function sha256Hex(message: string): Promise<string> {
  if (typeof globalThis.crypto?.subtle?.digest === "function") {
    const encoded = new TextEncoder().encode(message);
    const digest = await globalThis.crypto.subtle.digest("SHA-256", encoded);
    const bytes = new Uint8Array(digest);
    let hex = "";
    for (let i = 0; i < bytes.length; i += 1) {
      hex += HEX_CHARS[(bytes[i] >> 4) & 15] + HEX_CHARS[bytes[i] & 15];
    }
    return hex;
  }
  const utf8 = unescape(encodeURIComponent(message));
  return sha256Fallback(utf8);
}

export async function deriveCrashMultiplier(serverSeed: string, clientSeed: string, nonce: number): Promise<number> {
  const hash = await sha256Hex(`${serverSeed}:${clientSeed}:${nonce}`);
  const h = parseInt(hash.slice(0, 13), 16);
  const e = 4503599627370496;
  if (h % 33 === 0) return 1.0;
  const raw = Math.floor((100 * e - h) / (e - h)) / 100;
  return Math.max(1.01, Math.min(100, Number(raw.toFixed(2))));
}

export async function deriveMinePositions(serverSeed: string, clientSeed: string, mineCount: number): Promise<number[]> {
  const deck = Array.from({ length: 25 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i -= 1) {
    const hash = await sha256Hex(`${serverSeed}:${clientSeed}:mine:${i}`);
    const val = parseInt(hash.slice(0, 8), 16);
    const j = val % (i + 1);
    const tmp = deck[i];
    deck[i] = deck[j];
    deck[j] = tmp;
  }
  return deck.slice(0, mineCount).sort((a, b) => a - b);
}

export function computeMinesMultiplier(revealedSafeCount: number, mineCount: number): number {
  if (revealedSafeCount <= 0) return 1;
  let prob = 1;
  for (let i = 0; i < revealedSafeCount; i += 1) {
    prob *= (25 - mineCount - i) / (25 - i);
  }
  const mult = 0.97 / Math.max(prob, 1e-9);
  return Math.max(1.01, Number(mult.toFixed(2)));
}

export function utcDay(date = new Date()): string {
  return date.toISOString().slice(0, 10);
}

interface StoredProfileBundle {
  profile: PlayerProfile;
  lastPuzzleDay?: string;
  lastRefillDay?: string;
}

function readJson<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeJson(key: string, val: unknown): void {
  if (typeof window === "undefined") return;
  try {
    if (val === null || val === undefined) {
      window.localStorage.removeItem(key);
    } else {
      window.localStorage.setItem(key, JSON.stringify(val));
    }
  } catch {
    // Ignore quota errors
  }
}

function activeAccountUserId(): number {
  if (typeof window === "undefined") return 1;
  try {
    const raw = window.localStorage.getItem(ACTIVE_ACCOUNT_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 1;
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : 1;
  } catch {
    return 1;
  }
}

function findAccountMeta(userId: number): { username?: string; displayName?: string; bio?: string } | null {
  const list = readJson<Array<{ userId: number; username?: string; displayName?: string; bio?: string }>>(ACCOUNTS_REGISTRY_KEY, []);
  return list.find((a) => a.userId === userId) || null;
}

function profileStorageKey(userId: number): string {
  return `clash99_profile_uid_${userId}_v4`;
}

function applyProgressUnlocks(p: PlayerProfile, lastPuzzleDay?: string, lastRefillDay?: string): PlayerProfile {
  const today = utcDay();
  const level = computeLevelFromXp(p.totalXp);
  const unlocked = new Set<string>([...DEFAULT_UNLOCKED, ...(p.unlockedItems || [])]);
  for (const item of LOCAL_CATALOG) {
    if (item.freeAtLevel && item.itemId && level >= item.freeAtLevel) {
      unlocked.add(item.itemId);
    }
  }
  if ((p.orbitStage || 1) >= 4) {
    unlocked.add("aurora_ion");
  }
  const coachUnlocked = Boolean(p.coachUnlocked || unlocked.has("coach_pro") || level >= 4);
  if (coachUnlocked) unlocked.add("coach_pro");

  return {
    ...p,
    level,
    dailyClaimed: p.lastDailyDay === today,
    dailyPuzzleClaimed: lastPuzzleDay === today || Boolean(p.dailyPuzzleClaimed && p.lastDailyDay === today),
    dailyRefillClaimed: lastRefillDay === today,
    unlockedItems: Array.from(unlocked),
    coachUnlocked,
  };
}

function buildDefaultProfile(userId: number, fallbackName = "Guest"): PlayerProfile {
  const meta = findAccountMeta(userId);
  return {
    userId,
    username: meta?.username || "",
    displayName: meta?.displayName || (fallbackName || `Player ${userId}`).slice(0, 24),
    bio: meta?.bio || "",
    totalXp: 0,
    level: 1,
    totalRuns: 0,
    dailyStreak: 0,
    lastDailyDay: null,
    dailyClaimed: false,
    coins: 250,
    chessElo: 1200,
    chessWins: 0,
    chessLosses: 0,
    chessDraws: 0,
    puzzlesSolved: 0,
    dailyPuzzleClaimed: false,
    dailyRefillClaimed: false,
    streakShields: 0,
    hintsBalance: 1,
    equippedChessSkin: "obsidian_volt",
    equippedRocketSkin: "solar_carbon",
    equippedFrame: "standard",
    unlockedItems: [...DEFAULT_UNLOCKED],
    bestSequenceScore: 0,
    bestPulseMs: 0,
    bestPuzzleRush: 0,
    chessStage: 1,
    orbitStage: 1,
    minesStage: 1,
    pulseStage: 1,
    variantsWon: 0,
    coachUnlocked: false,
    defeatedBots: [],
    claimedMissions: [],
    questStats: {},
  };
}

export function getLocalProfileById(userId: number, guestLabel = "Guest"): PlayerProfile {
  const key = profileStorageKey(userId);
  const stored = readJson<StoredProfileBundle | null>(key, null);
  if (!stored?.profile) {
    const fresh = applyProgressUnlocks(buildDefaultProfile(userId, guestLabel));
    writeJson(key, { profile: fresh });
    return fresh;
  }
  const normalized = applyProgressUnlocks(
    { ...buildDefaultProfile(userId, guestLabel), ...stored.profile, userId },
    stored.lastPuzzleDay,
    stored.lastRefillDay
  );
  return normalized;
}

export function getLocalProfile(guestLabel = "Guest"): PlayerProfile {
  return getLocalProfileById(activeAccountUserId(), guestLabel);
}

export function saveLocalProfile(
  profile: PlayerProfile,
  extraMeta?: { lastPuzzleDay?: string; lastRefillDay?: string }
): PlayerProfile {
  const key = profileStorageKey(profile.userId);
  const prev = readJson<StoredProfileBundle | null>(key, null);
  const lastPuzzleDay = extraMeta?.lastPuzzleDay ?? prev?.lastPuzzleDay;
  const lastRefillDay = extraMeta?.lastRefillDay ?? prev?.lastRefillDay;
  const normalized = applyProgressUnlocks(profile, lastPuzzleDay, lastRefillDay);
  writeJson(key, { profile: normalized, lastPuzzleDay, lastRefillDay });
  return normalized;
}

export function listAllLocalProfiles(): PlayerProfile[] {
  if (typeof window === "undefined") return [];
  const results: PlayerProfile[] = [];
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (k && k.startsWith("clash99_profile_uid_") && k.endsWith("_v4")) {
        const bundle = readJson<StoredProfileBundle | null>(k, null);
        if (bundle?.profile) {
          results.push(applyProgressUnlocks(bundle.profile, bundle.lastPuzzleDay, bundle.lastRefillDay));
        }
      }
    }
  } catch {
    // Ignore storage iteration issues
  }
  return results;
}

export function getLocalPvpMatches(): PvpMatch[] {
  return readJson<PvpMatch[]>(SHARED_PVP_KEY, []);
}

export function saveLocalPvpMatches(matches: PvpMatch[]): void {
  writeJson(SHARED_PVP_KEY, matches.slice(0, 40));
}

export function getLocalArcadeDuels(): ArcadeDuel[] {
  return readJson<ArcadeDuel[]>(SHARED_DUELS_KEY, []);
}

export function saveLocalArcadeDuels(duels: ArcadeDuel[]): void {
  writeJson(SHARED_DUELS_KEY, duels.slice(0, 40));
}

export function getLocalOrbitHistory(): Array<Record<string, unknown>> {
  return readJson<Array<Record<string, unknown>>>(`clash99_orbit_uid_${activeAccountUserId()}_v4`, []);
}

export function saveLocalOrbitHistory(history: Array<Record<string, unknown>>): void {
  writeJson(`clash99_orbit_uid_${activeAccountUserId()}_v4`, history.slice(0, 30));
}

export function getLocalMinesRecord(): Record<string, unknown> | null {
  return readJson<Record<string, unknown> | null>(`clash99_mines_uid_${activeAccountUserId()}_v4`, null);
}

export function saveLocalMinesRecord(rec: Record<string, unknown> | null): void {
  writeJson(`clash99_mines_uid_${activeAccountUserId()}_v4`, rec);
}

export function getLocalSequenceState(): { runId: string; sequence: number[]; score: number } | null {
  return readJson<{ runId: string; sequence: number[]; score: number } | null>(
    `clash99_seq_uid_${activeAccountUserId()}_v4`,
    null
  );
}

export function saveLocalSequenceState(state: { runId: string; sequence: number[]; score: number } | null): void {
  writeJson(`clash99_seq_uid_${activeAccountUserId()}_v4`, state);
}

export function applyLocalChessMove(
  match: PvpMatch,
  move: { from: string; to: string; promotion?: string }
): PvpMatch {
  const variant = (match.variant || "standard") as ChessVariant;
  const hist = [match.initialFen || INITIAL_STANDARD_FEN, ...(match.moves || []).map((m) => m.fenAfter)];
  const applied = applyVariantMove(
    match.fen,
    { from: move.from, to: move.to, promotion: move.promotion as PieceSymbol | undefined },
    variant,
    { whiteChecks: match.whiteChecks || 0, blackChecks: match.blackChecks || 0 },
    hist
  );
  if (!applied.ok) {
    throw new Error(applied.error || "Illegal move.");
  }

  const now = Date.now();
  const nextTurn = applied.turn as "w" | "b";
  const nextMoves = [
    ...(match.moves || []),
    {
      san: applied.san,
      uci: applied.uci,
      fenAfter: applied.fen,
      by: match.turn,
      at: now,
    },
  ];

  return {
    ...match,
    fen: applied.fen,
    turn: nextTurn,
    whiteChecks: applied.whiteChecks,
    blackChecks: applied.blackChecks,
    moves: nextMoves,
    status: applied.isGameOver ? "finished" : match.status === "waiting" && match.blackId === 0 ? "waiting" : "active",
    winner: (applied.winner as "w" | "b" | "draw" | "") || "",
    endReason: applied.endReason || "",
    lastMoveAt: now,
    version: match.version + 1,
  };
}
