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
  coins: number;
  bestSequenceScore: number;
  equippedFrame: string;
}

export interface LeaderboardResponse {
  viewerId: number;
  chess: LeaderboardEntry[];
  xp: LeaderboardEntry[];
  coins: LeaderboardEntry[];
  sequence: LeaderboardEntry[];
}

function withVipXp(p: PlayerProfile, baseXp: number): number {
  if (baseXp <= 0) return 0;
  return p.equippedFrame === "crown_vip" ? Math.ceil(baseXp * 1.25) : baseXp;
}

export async function getInitialSession(startParam = ""): Promise<{
  source: ApiSource;
  profile: PlayerProfile;
  catalog: CatalogItem[];
  botUsername: string;
}> {
  const tg = getTelegramWebApp();
  const tgName = tg?.initDataUnsafe?.user?.first_name?.slice(0, 24) || "Guest";

  if (isTelegramServerlessReady()) {
    try {
      const res = await callTelegramServerless<{
        profile: PlayerProfile;
        catalog: CatalogItem[];
        botUsername: string;
      }>("getProfile", { startParam });
      saveLocalProfile(res.profile);
      return { source: "telegram", ...res };
    } catch {
      // Fall back to local web accounts mode
    }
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
      coins: current.coins + 120,
      dailyRefillClaimed: true,
    },
    { lastRefillDay: today }
  );
  return { profile: next, granted: 120, alreadyClaimed: false };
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
        next.totalXp += withVipXp(current, amount);
        next.coins += 300;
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

  if (action === "recordPuzzleRush") {
    const score = Math.max(0, Math.min(60, Math.floor(Number(payload.score || 0))));
    const xpGain = withVipXp(current, score >= 3 ? Math.min(90, score * 6) : score * 2);
    const coinGain = score >= 3 ? Math.min(220, score * 14) : 0;
    const next = saveLocalProfile({
      ...current,
      puzzlesSolved: current.puzzlesSolved + score,
      bestPuzzleRush: Math.max(current.bestPuzzleRush, score),
      totalXp: current.totalXp + xpGain,
      coins: current.coins + coinGain,
    });
    return { profile: next, xpGain, coinGain, score };
  }

  if (action === "recordAiResult") {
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

  if (action === "submit") {
    const all = getLocalArcadeDuels();
    const idx = all.findIndex((d) => d.duelId === payload.duelId);
    if (idx < 0) throw new Error("Duel not found.");
    const d = all[idx];
    const score = Math.max(0, Number(payload.score || 0));
    const isCreator = d.creatorId === current.userId;
    const nextDuel: ArcadeDuel = {
      ...d,
      creatorScore: isCreator ? score : d.creatorScore,
      challengerScore: !isCreator ? score : d.challengerScore,
      version: d.version + 1,
    };

    if (nextDuel.creatorScore >= 0 && nextDuel.challengerScore >= 0) {
      nextDuel.status = "finished";
      if (d.gameType === "pulse" && d.configJson.subMode === "sprint") {
        nextDuel.winnerId =
          nextDuel.creatorScore < nextDuel.challengerScore
            ? d.creatorId
            : nextDuel.challengerScore < nextDuel.creatorScore
              ? d.challengerId
              : 0;
      } else {
        nextDuel.winnerId =
          nextDuel.creatorScore > nextDuel.challengerScore
            ? d.creatorId
            : nextDuel.challengerScore > nextDuel.creatorScore
              ? d.challengerId
              : 0;
      }
      const pot = d.wager * 2;
      if (nextDuel.winnerId === 0) {
        const p1 = getLocalProfileById(d.creatorId);
        const p2 = getLocalProfileById(d.challengerId);
        saveLocalProfile({ ...p1, coins: p1.coins + d.wager, totalXp: p1.totalXp + 10 });
        saveLocalProfile({ ...p2, coins: p2.coins + d.wager, totalXp: p2.totalXp + 10 });
      } else {
        const winProf = getLocalProfileById(nextDuel.winnerId);
        saveLocalProfile({ ...winProf, coins: winProf.coins + pot, totalXp: winProf.totalXp + withVipXp(winProf, 35) });
      }
    }
    all[idx] = nextDuel;
    saveLocalArcadeDuels(all);
    broadcastSync("duel_update", { duelId: nextDuel.duelId });
    return { duel: nextDuel, profile: getLocalProfile() };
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

    if (won && sector && reqMult >= sector.targetMult && Number(r.wager) >= sector.minWager) {
      stageCleared = true;
      payout += sector.coins;
      baseXp += sector.xp;
      nextStage = Math.min(ORBIT_SECTORS.length + 1, currentStage + 1);
      if (sector.unlockItem) bonusUnlockedItem = sector.unlockItem;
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
  if (floor && mineCount >= floor.minMines && safeRevealed >= floor.minSafe && wager >= floor.minWager) {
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

  if (action === "recordPulse") {
    const avgMs = Math.floor(Number(payload.avgMs || 0));
    const trapScore = Math.floor(Number(payload.trapScore || 0));
    const cleanSprint = Boolean(payload.cleanSprint);
    const safeAvg = avgMs >= 80 && avgMs <= 2000 ? avgMs : 0;

    let coinGain = safeAvg > 0 ? (cleanSprint && safeAvg <= 265 ? 55 : cleanSprint ? 25 : 10) : (trapScore >= 40 ? Math.min(50, Math.floor(trapScore / 2)) : 0);
    let baseXp = safeAvg > 0 ? (cleanSprint && safeAvg <= 265 ? 14 : 6) : (trapScore >= 40 ? Math.min(18, Math.floor(trapScore / 8)) : 0);

    const curStage = current.pulseStage || 1;
    let nextStage = curStage;
    let stageCleared = false;

    if (curStage === 2 && trapScore >= 85) {
      stageCleared = true;
      nextStage = 3;
      coinGain += PULSE_STAGES[1].coins;
      baseXp += PULSE_STAGES[1].xp;
    } else if (curStage === 3 && cleanSprint && safeAvg > 0 && safeAvg <= 265) {
      stageCleared = true;
      nextStage = 4;
      coinGain += PULSE_STAGES[2].coins;
      baseXp += PULSE_STAGES[2].xp;
    } else if (curStage === 5 && cleanSprint && safeAvg > 0 && safeAvg <= 225) {
      stageCleared = true;
      nextStage = 6;
      coinGain += PULSE_STAGES[4].coins;
      baseXp += PULSE_STAGES[4].xp;
    }

    const xpGain = withVipXp(current, baseXp);
    const next = saveLocalProfile({
      ...current,
      bestPulseMs: cleanSprint && safeAvg > 0 ? (current.bestPulseMs > 0 ? Math.min(current.bestPulseMs, safeAvg) : safeAvg) : current.bestPulseMs,
      coins: current.coins + coinGain,
      totalXp: current.totalXp + xpGain,
      pulseStage: nextStage,
    });
    return { profile: next, coinGain, xpGain, stageCleared, clearedStageNumber: stageCleared ? curStage : 0 };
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
  };
}
