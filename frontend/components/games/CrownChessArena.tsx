"use client";

import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Color, PieceSymbol, Square } from "chess.js";
import confetti from "canvas-confetti";
import {
  BookOpen,
  Bot,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Copy,
  Crown,
  Eye,
  Flame,
  FlipHorizontal2,
  GraduationCap,
  Heart,
  Lightbulb,
  Lock,
  Puzzle,
  RefreshCw,
  RotateCcw,
  Share2,
  Sparkles,
  Swords,
  Timer,
  Trophy,
  Undo2,
  Users,
  Zap,
} from "lucide-react";
import type { BoardQuality, CameraPreset, ChessThemeId } from "@/components/chess/ChessBoard3D";
import { detectDefaultBoardQuality } from "@/components/chess/ChessBoard3D";
import {
  classifyMoveDelta,
  ENGINE_TIER_BUDGET_MS,
  type AiTier,
  type EngineAnalysis,
  type MoveQuality,
} from "@/lib/chess/engine";
import { detectOpening } from "@/lib/chess/openings";
import { CHESS_PUZZLES, ENDGAME_DRILLS, getDailyPuzzle, type ChessPuzzle, type EndgameDrill } from "@/lib/chess/puzzles";
import {
  applyVariantMove,
  computeCapturedDiff,
  findKingRC,
  generateLegalVariantMoves,
  INITIAL_STANDARD_FEN,
  initialFenForVariant,
  isInCheckVariant,
  parseBoardFromFen,
  VARIANT_INFO,
} from "@/lib/chess/variants";
import { chessActionApi, type ApiSource } from "@/lib/api";
import { BOT_ROSTER, LEVEL_THRESHOLDS, type BotPersonality } from "@/lib/progression";
import { sounds } from "@/lib/sound";
import {
  buildShareLink,
  getTelegramWebApp,
  type ChessVariant,
  type PlayerProfile,
  type PvpMatch,
} from "@/lib/telegram";

const ChessBoard3D = dynamic(
  () => import("@/components/chess/ChessBoard3D").then((m) => m.ChessBoard3D),
  {
    ssr: false,
    loading: () => (
      <div className="chess-3d-loading" role="status">
        Loading 3D Staunton Arena…
      </div>
    ),
  }
);

type ChessMode = "play" | "variants" | "puzzles" | "endgames" | "pvp";
type TimePreset = "untimed" | "1+0" | "1+1" | "2+1" | "3+0" | "3+2" | "5+0" | "10+0" | "15+10";
type PuzzleSubMode = "tactics" | "rush";

interface MoveLogEntry {
  san: string;
  uci: string;
  fenAfter: string;
  whiteChecks: number;
  blackChecks: number;
  cpBefore?: number;
  cpAfter?: number;
  cpLoss?: number;
  quality?: MoveQuality;
}

const TIME_PRESETS: Record<TimePreset, { label: string; ms: number; incMs: number; pvpKey: "untimed" | "bullet" | "blitz" | "rapid" }> = {
  "3+2": { label: "3+2 Blitz", ms: 180_000, incMs: 2_000, pvpKey: "blitz" },
  "1+0": { label: "1+0 Bullet", ms: 60_000, incMs: 0, pvpKey: "bullet" },
  "1+1": { label: "1+1 Bullet", ms: 60_000, incMs: 1_000, pvpKey: "bullet" },
  "2+1": { label: "2+1 Bullet", ms: 120_000, incMs: 1_000, pvpKey: "bullet" },
  "3+0": { label: "3+0 Blitz", ms: 180_000, incMs: 0, pvpKey: "blitz" },
  "5+0": { label: "5+0 Blitz", ms: 300_000, incMs: 0, pvpKey: "blitz" },
  "10+0": { label: "10+0 Rapid", ms: 600_000, incMs: 0, pvpKey: "rapid" },
  "15+10": { label: "15+10 Rapid", ms: 900_000, incMs: 10_000, pvpKey: "rapid" },
  untimed: { label: "Untimed", ms: 0, incMs: 0, pvpKey: "untimed" },
};

function formatClock(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

// cp === null means "not evaluated yet" — the bar renders neutral and the
// label shows an em dash instead of a fabricated +0.1.
function formatEvalLabel(cp: number | null, mateIn?: number): string {
  if (mateIn !== undefined) return `${mateIn > 0 ? "+" : "-"}M${Math.abs(mateIn)}`;
  if (cp === null) return "—";
  const pawns = cp / 100;
  return `${pawns >= 0 ? "+" : ""}${pawns.toFixed(1)}`;
}

function evalToWhitePercent(cp: number | null, mateIn?: number): number {
  if (mateIn !== undefined) return mateIn > 0 ? 96 : 4;
  if (cp === null) return 50;
  const clamped = Math.max(-900, Math.min(900, cp));
  return 50 + (clamped / 900) * 44;
}

interface CrownChessArenaProps {
  source: ApiSource;
  profile: PlayerProfile;
  botUsername: string;
  initialMatchId?: string;
  isActive: boolean;
  // Shop preview: a skin applied temporarily to the real 3D board without
  // equipping it. Null = the player's equipped skin.
  previewTheme?: ChessThemeId | null;
  onClearPreview?: () => void;
  onProfileUpdate: (profile: PlayerProfile) => void;
  onOpenShop: (tab?: string) => void;
  onNotify: (msg: string) => void;
}

export function CrownChessArena({
  source,
  profile,
  botUsername,
  initialMatchId,
  isActive,
  previewTheme = null,
  onClearPreview,
  onProfileUpdate,
  onOpenShop,
  onNotify,
}: CrownChessArenaProps) {
  const [mode, setMode] = useState<ChessMode>(initialMatchId ? "pvp" : "play");
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("3d");
  // 3D render quality (High / Balanced / Low), persisted locally. Default
  // is Balanced on mobile / Telegram WebView and Low on low-end devices.
  const [boardQuality, setBoardQuality] = useState<BoardQuality>(() => {
    try {
      const saved = window.localStorage.getItem("checkmate3d_board_quality");
      if (saved === "high" || saved === "balanced" || saved === "low") return saved;
    } catch {
      // storage unavailable — fall through to detection
    }
    return detectDefaultBoardQuality();
  });
  const changeBoardQuality = (q: BoardQuality) => {
    setBoardQuality(q);
    try {
      window.localStorage.setItem("checkmate3d_board_quality", q);
    } catch {
      // storage unavailable — quality still applies for this session
    }
  };
  const [flipped, setFlipped] = useState(false);

  // Play / Variants / Endgames core board state
  const [selectedBot, setSelectedBot] = useState<BotPersonality>(BOT_ROSTER[0]); // S1 Pawn Scout default
  const [localPassAndPlay, setLocalPassAndPlay] = useState(false);
  const [variant, setVariant] = useState<ChessVariant>("standard");
  const [playerColor, setPlayerColor] = useState<Color>("w");
  const [timePreset, setTimePreset] = useState<TimePreset>("3+2");
  const [initialBoardFen, setInitialBoardFen] = useState(INITIAL_STANDARD_FEN);
  const [fen, setFen] = useState(INITIAL_STANDARD_FEN);
  const [checks, setChecks] = useState({ whiteChecks: 0, blackChecks: 0 });
  const [moveLog, setMoveLog] = useState<MoveLogEntry[]>([]);
  const [whiteMs, setWhiteMs] = useState(TIME_PRESETS["3+2"].ms);
  const [blackMs, setBlackMs] = useState(TIME_PRESETS["3+2"].ms);
  const [gameResult, setGameResult] = useState<{ winner: "w" | "b" | "draw"; reason: string } | null>(null);
  const [thinking, setThinking] = useState(false);
  const [evalState, setEvalState] = useState<{ cp: number | null; mateIn?: number }>({ cp: null });
  // Engine health: set when the worker errors/times out. Bot play pauses
  // while this is set (see the bot-move effect guard) until the player
  // retries, instead of hanging on "thinking" forever.
  const [engineError, setEngineError] = useState<string | null>(null);
  // Post-game blunder report, filled by the game-over analysis effect.
  const [blunderReport, setBlunderReport] = useState<{ san: string; bestSan: string; cpLoss: number }[] | null>(null);
  const [reviewIdx, setReviewIdx] = useState<number | null>(null);
  const [aiRewardBanner, setAiRewardBanner] = useState("");
  const [coachAlert, setCoachAlert] = useState("");
  const recordedGameRef = useRef(false);

  // Server-recorded AI sessions (Telegram mode only). The server replays
  // the stored transcript before paying anything, so every half-move must
  // be reported via moveAi and the result claimed with ONLY { sessionId }.
  // Variants / endgames / pass-and-play / Black-side games have no server
  // bot session and are unrecorded (no reward) in Telegram mode.
  const aiSessionIdRef = useRef<string | null>(null);
  const [aiStarting, setAiStarting] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Server puzzle / rush sessions (Telegram mode only).
  const puzzleSessionIdRef = useRef<string | null>(null);
  const puzzleCreditRef = useRef<{ xpGain: number; coinGain: number } | null>(null);
  const rushSessionIdRef = useRef<string | null>(null);
  const rushFinishedRef = useRef(false);
  const [rushPuzzleInfo, setRushPuzzleInfo] = useState<{ title: string; theme: string; hint: string } | null>(null);

  // Endgame drill selection
  const [selectedEndgame, setSelectedEndgame] = useState<EndgameDrill>(ENDGAME_DRILLS[0]);

  // Selection & Hints
  const [selected, setSelected] = useState<Square | null>(null);
  const [legalTargets, setLegalTargets] = useState<Square[]>([]);
  const [hintMove, setHintMove] = useState<{ from: Square; to: Square } | null>(null);
  // Hint in flight: the button is disabled while a hint is being computed
  // so a double-tap cannot debit two hints for one suggestion.
  const [hintBusy, setHintBusy] = useState(false);
  const [pendingPromo, setPendingPromo] = useState<{ from: Square; to: Square } | null>(null);
  const promoDialogRef = useRef<HTMLDialogElement | null>(null);

  // PvP State
  const [pvpMatches, setPvpMatches] = useState<PvpMatch[]>([]);
  // P1: 1s tick for the server PvP clocks, and bot-while-waiting state.
  // The clocks below are derived from the server's stored whiteTimeMs /
  // blackTimeMs minus elapsed since lastMoveAt — the client never owns
  // the clock; claimTimeout asks the server to settle a timeout.
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [botWaitingMatchId, setBotWaitingMatchId] = useState<string | null>(null);
  const [openLobby, setOpenLobby] = useState<PvpMatch[]>([]);
  const [activePvp, setActivePvp] = useState<PvpMatch | null>(null);
  const [pvpInviteLink, setPvpInviteLink] = useState("");
  const [pvpBusy, setPvpBusy] = useState(false);
  const [pvpTimeControl, setPvpTimeControl] = useState<"untimed" | "bullet" | "blitz" | "rapid">("blitz");
  const [pvpVariant, setPvpVariant] = useState<ChessVariant>("standard");

  // Puzzles & Puzzle Rush State
  const dailyPuzzle = useMemo(() => getDailyPuzzle(), []);
  const [puzzleSubMode, setPuzzleSubMode] = useState<PuzzleSubMode>("tactics");
  const [puzzleIdx, setPuzzleIdx] = useState(() => Math.max(0, CHESS_PUZZLES.findIndex((p) => p.id === dailyPuzzle.id)));
  // Server-picked adaptive puzzle (Telegram mode only): the FEN/title come
  // from startPuzzle with no puzzleId, so the client bundle solution is
  // never involved. Null when browsing the daily/tactics list.
  const [adaptivePuzzle, setAdaptivePuzzle] = useState<{ title: string; theme: string; rating: number } | null>(null);
  const currentPuzzle: ChessPuzzle = CHESS_PUZZLES[Math.max(0, puzzleIdx)] || dailyPuzzle;
  const [puzzleFen, setPuzzleFen] = useState(currentPuzzle.fen);
  const [puzzleStep, setPuzzleStep] = useState(0);
  const [puzzleStatus, setPuzzleStatus] = useState<"solving" | "solved" | "wrong">("solving");
  const [puzzleStreak, setPuzzleStreak] = useState(0);
  const [puzzleShowHintText, setPuzzleShowHintText] = useState(false);

  // Puzzle Rush (3m Blitz, 3 Strikes)
  const [rushActive, setRushActive] = useState(false);
  const [rushSecLeft, setRushSecLeft] = useState(180);
  const [rushScore, setRushScore] = useState(0);
  const [rushStrikes, setRushStrikes] = useState(0);

  const workerRef = useRef<Worker | null>(null);
  const pendingWorkerIdRef = useRef(0);
  const workerCallbacksRef = useRef(new Map<number, (res: EngineAnalysis | null) => void>());

  // (Re)create the engine worker. A worker failure rejects every pending
  // request with null (so no caller hangs on "thinking"), surfaces a
  // user-visible error, and drops the dead worker; the next call falls back
  // to the capped main-thread search until the player retries.
  const createEngineWorker = useCallback((): Worker | null => {
    try {
      const worker = new Worker(new URL("../../lib/chess/chessEngine.worker.ts", import.meta.url));
      worker.onmessage = (e: MessageEvent<{ id: number; result: EngineAnalysis | null }>) => {
        const cb = workerCallbacksRef.current.get(e.data.id);
        if (cb) {
          workerCallbacksRef.current.delete(e.data.id);
          cb(e.data.result);
        }
      };
      const failWorker = () => {
        workerCallbacksRef.current.forEach((cb) => cb(null));
        workerCallbacksRef.current.clear();
        if (workerRef.current === worker) workerRef.current = null;
        setEngineError("Engine unavailable — tap Retry to restart it.");
        worker.terminate();
      };
      worker.onerror = failWorker;
      worker.onmessageerror = failWorker;
      workerRef.current = worker;
      return worker;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    const worker = createEngineWorker();
    return () => {
      worker?.terminate();
      if (workerRef.current === worker) workerRef.current = null;
    };
  }, [createEngineWorker]);

  const retryEngine = useCallback(() => {
    setEngineError(null);
    createEngineWorker();
  }, [createEngineWorker]);

  const runEngine = useCallback(
    (
      targetFen: string,
      targetTier: AiTier,
      targetVariant: ChessVariant = "standard",
      targetChecks = { whiteChecks: 0, blackChecks: 0 }
    ): Promise<EngineAnalysis | null> => {
      const worker = workerRef.current;
      if (!worker) {
        // Main-thread fallback: capped at the tactician budget (320ms) so
        // a grandmaster-tier request cannot block the UI for 800ms. The
        // search itself is identical, only the depth/time budget is lower.
        const fallbackTier: AiTier = (ENGINE_TIER_BUDGET_MS[targetTier] ?? 320) > 320 ? "tactician" : targetTier;
        return import("@/lib/chess/engine").then((m) => m.analyzePosition(targetFen, fallbackTier, targetVariant, targetChecks));
      }
      return new Promise((resolve) => {
        const id = ++pendingWorkerIdRef.current;
        const budgetMs = ENGINE_TIER_BUDGET_MS[targetTier] ?? 320;
        const timer = window.setTimeout(() => {
          workerCallbacksRef.current.delete(id);
          setEngineError("Engine timed out — tap Retry to restart it.");
          resolve(null);
        }, Math.max(500, budgetMs * 2));
        workerCallbacksRef.current.set(id, (res) => {
          window.clearTimeout(timer);
          resolve(res);
        });
        worker.postMessage({ id, fen: targetFen, tier: targetTier, variant: targetVariant, checks: targetChecks });
      });
    },
    []
  );

  // Open promotion dialog safely
  useEffect(() => {
    const dlg = promoDialogRef.current;
    if (!dlg) return;
    if (pendingPromo && !dlg.open) dlg.showModal();
    else if (!pendingPromo && dlg.open) dlg.close();
  }, [pendingPromo]);

  // Puzzle Rush countdown timer
  useEffect(() => {
    if (!isActive || mode !== "puzzles" || puzzleSubMode !== "rush" || !rushActive) return;
    const t = window.setInterval(() => {
      if (document.hidden) return;
      setRushSecLeft((prev) => {
        if (prev <= 1) {
          setRushActive(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(t);
  }, [isActive, mode, puzzleSubMode, rushActive]);

  // Finish Puzzle Rush when timer hits 0 or 3 strikes reached. The old
  // recordPuzzleRush { score } call is deleted server-side: in Telegram
  // mode the server pays only when its 10-puzzle rush is fully answered
  // (via answerRush), so an early timer/strike end earns nothing extra.
  // In local demo mode the accumulated answers are finalized here.
  const rushSubmittedRef = useRef(false);
  useEffect(() => {
    if (puzzleSubMode !== "rush" || rushActive || rushSubmittedRef.current) return;
    if (rushSecLeft === 0 || rushStrikes >= 3) {
      rushSubmittedRef.current = true;
      if (rushFinishedRef.current) return; // Server rush already completed & paid via answerRush.
      if (source === "local" && rushSessionIdRef.current) {
        chessActionApi(source, { action: "answerRush", sessionId: rushSessionIdRef.current, finish: true })
          .then((res) => {
            if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
            sounds.playWin();
            onNotify(`Puzzle Rush ended! Score ${rushScore} • +${res.xpGain} XP • +${res.coinGain} Coins`);
          })
          .catch(() => undefined);
      } else if (source === "telegram") {
        onNotify(`Puzzle Rush ended early — score ${rushScore}. Finish all 10 rush puzzles to earn the rush reward.`);
      }
    }
  }, [puzzleSubMode, rushActive, rushSecLeft, rushStrikes, rushScore, source, onProfileUpdate, onNotify]);

  // PvP deep-link & polling
  useEffect(() => {
    if (!initialMatchId) return;
    setMode("pvp");
    chessActionApi(source, { action: "join", matchId: initialMatchId })
      .then((res) => {
        if (res.match) {
          const m = res.match as PvpMatch;
          setActivePvp(m);
          setFlipped(m.blackId === profile.userId);
        }
      })
      .catch((err) => onNotify(err instanceof Error ? err.message : "Could not open duel."));
  }, [initialMatchId, source, profile.userId, onNotify]);

  const refreshPvpList = useCallback(() => {
    chessActionApi(source, { action: "list" })
      .then((res) => {
        if (Array.isArray(res.matches)) setPvpMatches(res.matches as PvpMatch[]);
        if (Array.isArray(res.lobby)) setOpenLobby(res.lobby as PvpMatch[]);
      })
      .catch(() => undefined);
  }, [source]);

  useEffect(() => {
    if (!isActive || mode !== "pvp") return;
    refreshPvpList();

    const syncMatchOrList = () => {
      if (activePvp && activePvp.status !== "finished" && activePvp.status !== "aborted") {
        chessActionApi(source, { action: "get", matchId: activePvp.matchId })
          .then((res) => {
            if (res.match) setActivePvp(res.match as PvpMatch);
          })
          .catch(() => undefined);
      } else {
        refreshPvpList();
      }
    };

    const timer = window.setInterval(() => {
      if (!document.hidden) syncMatchOrList();
    }, 3500);

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        bc = new BroadcastChannel("clash99_online_sync");
        bc.onmessage = () => syncMatchOrList();
      } catch {
        bc = null;
      }
    }

    return () => {
      window.clearInterval(timer);
      bc?.close();
    };
  }, [isActive, mode, activePvp, source, refreshPvpList]);

  // Tick the PvP server clocks once a second while a timed PvP game is
  // active (the 3.5s poll refreshes the stored values underneath).
  useEffect(() => {
    if (mode !== "pvp" || !activePvp || activePvp.status !== "active" || activePvp.timeControlSec <= 0) return;
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [mode, activePvp]);

  // Bot-while-waiting: while a Quick Match table is waiting, the player
  // can play a bot game. This poll watches the waiting match; when a
  // human joins (status active) the bot session is resigned (recorded as
  // a loss, no reward — so no double-count) and we switch back to PvP.
  useEffect(() => {
    if (!botWaitingMatchId || !isActive) return;
    const timer = window.setInterval(() => {
      chessActionApi(source, { action: "get", matchId: botWaitingMatchId })
        .then((res) => {
          const m = res.match as PvpMatch | undefined;
          if (!m) return;
          if (m.status === "active") {
            const sid = aiSessionIdRef.current;
            if (sid) void chessActionApi(source, { action: "resignAi", sessionId: sid }).catch(() => undefined);
            aiSessionIdRef.current = null;
            setBotWaitingMatchId(null);
            setActivePvp(m);
            setFlipped(m.blackId === profile.userId);
            setMode("pvp");
            onNotify(`Matched online vs ${m.whiteId === profile.userId ? m.blackName : m.whiteName}! Bot game abandoned.`);
          } else if (m.status === "finished" || m.status === "aborted") {
            setBotWaitingMatchId(null);
          }
        })
        .catch(() => undefined);
    }, 3500);
    return () => window.clearInterval(timer);
  }, [botWaitingMatchId, isActive, source, profile.userId, onNotify]);

  const effectiveVariant: ChessVariant = useMemo(() => {
    if (mode === "variants") return variant;
    if (mode === "pvp" && activePvp?.variant) return activePvp.variant;
    return "standard";
  }, [mode, variant, activePvp]);

  const activeFen = useMemo(() => {
    if (mode === "puzzles") return puzzleFen;
    if (mode === "pvp" && activePvp) return activePvp.fen;
    if ((mode === "play" || mode === "variants" || mode === "endgames") && reviewIdx !== null && moveLog[reviewIdx]) {
      return moveLog[reviewIdx].fenAfter;
    }
    return fen;
  }, [mode, puzzleFen, activePvp, fen, reviewIdx, moveLog]);

  const activeTurn = useMemo(() => parseBoardFromFen(activeFen).turn, [activeFen]);

  // Server-derived PvP clocks: stored ms minus elapsed since the server's
  // lastMoveAt, only while it is that side's turn. Refreshed by the 3.5s
  // poll and ticked locally for display only.
  const pvpClock = useMemo(() => {
    if (mode !== "pvp" || !activePvp || activePvp.status !== "active" || activePvp.timeControlSec <= 0) return null;
    const elapsed = activePvp.lastMoveAt > 0 ? Math.max(0, nowMs - activePvp.lastMoveAt) : 0;
    return {
      whiteMs: Math.max(0, activePvp.whiteTimeMs - (activePvp.turn === "w" ? elapsed : 0)),
      blackMs: Math.max(0, activePvp.blackTimeMs - (activePvp.turn === "b" ? elapsed : 0)),
    };
  }, [mode, activePvp, nowMs]);
  const myPvpColor: "w" | "b" = activePvp?.whiteId === profile.userId ? "w" : "b";
  const opponentClockOut =
    pvpClock && activePvp && activePvp.status === "active" && activePvp.turn !== myPvpColor
      ? (activePvp.turn === "w" ? pvpClock.whiteMs : pvpClock.blackMs) === 0
      : false;
  const isLocalArenaMode = mode === "play" || mode === "variants" || mode === "endgames";

  const capturedData = useMemo(() => {
    const startFen = mode === "pvp" && activePvp ? activePvp.initialFen || INITIAL_STANDARD_FEN : mode === "puzzles" ? currentPuzzle.fen : initialBoardFen;
    return computeCapturedDiff(activeFen, startFen);
  }, [activeFen, mode, activePvp, currentPuzzle.fen, initialBoardFen]);

  const capturedPiecesProp = useMemo(
    () => ({ white: capturedData.capturedWhite, black: capturedData.capturedBlack }),
    [capturedData.capturedWhite, capturedData.capturedBlack]
  );

  const openingMatch = useMemo(() => {
    if (effectiveVariant !== "standard" || mode !== "play") return null;
    return detectOpening(moveLog.map((m) => m.san));
  }, [effectiveVariant, mode, moveLog]);

  // Clocks for Play / Variants — deadline-based: the deadline is fixed
  // when the turn starts (each move re-creates the effect via `fen`) and
  // every tick recomputes remaining = deadline - now, so drift and
  // throttled timers cannot accumulate error. The timeout transition
  // happens in the interval body, never inside a state updater.
  // Hidden-tab policy: same as the server PvP clocks — backgrounding does
  // NOT pause a timed game. A player who backgrounds the app can still
  // flag; the clock keeps running while the tab is hidden.
  useEffect(() => {
    if (!isActive || (mode !== "play" && mode !== "variants") || timePreset === "untimed" || gameResult || moveLog.length === 0) {
      return;
    }
    const curTurn = parseBoardFromFen(fen).turn;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deadline is
    // intentionally captured once per turn; whiteMs/blackMs are not deps
    // or the deadline would reset on every tick.
    const deadline = Date.now() + (curTurn === "w" ? whiteMs : blackMs);
    const interval = window.setInterval(() => {
      const remaining = Math.max(0, deadline - Date.now());
      if (curTurn === "w") setWhiteMs(remaining);
      else setBlackMs(remaining);
      if (remaining <= 0) {
        window.clearInterval(interval);
        setGameResult({ winner: curTurn === "w" ? "b" : "w", reason: "timeout" });
      }
    }, 250);
    return () => window.clearInterval(interval);
  }, [isActive, mode, timePreset, gameResult, fen, moveLog.length]);

  // Record finished AI / Variant / Endgame completion reward. In Telegram
  // mode the result is claimed with ONLY { sessionId }: the server replays
  // its stored move transcript and credits via a ledger (first-clear only
  // for the next ladder bot, under the 8/day cap). Games without a server
  // session (variants, endgames, pass-and-play, Black-side) earn nothing
  // server-side. In local demo mode the outcome is passed to the local
  // branch, which only touches localStorage (demo-only, never synced).
  useEffect(() => {
    if (!isLocalArenaMode || !gameResult || recordedGameRef.current || localPassAndPlay) return;
    recordedGameRef.current = true;

    const outcome: "win" | "draw" | "loss" =
      gameResult.winner === "draw" ? "draw" : gameResult.winner === playerColor ? "win" : "loss";

    if (outcome === "win") {
      sounds.playWin();
      void confetti({ particleCount: 75, spread: 70, origin: { y: 0.65 }, colors: ["#a4eb67", "#f0c44d", "#ffffff"] });
    } else if (outcome === "loss") {
      sounds.playLoss();
    }

    const claimReward = async () => {
      const sessionId = aiSessionIdRef.current;
      if (source === "telegram") {
        if (!sessionId) return; // Unrecorded game: no server session, no reward.
        try {
          const res = await chessActionApi(source, { action: "recordAiResult", sessionId });
          if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
          if (Number(res.coinGain) > 0 || Number(res.xpGain) > 0) {
            const chestNote = res.firstClearBot ? " · First Clear Chest!" : "";
            setAiRewardBanner(`+${res.xpGain} XP • +${res.coinGain} Coins${chestNote}`);
          }
        } catch (err) {
          // Timeout/resignation losses can leave the server session still
          // active; resign it server-side, then claim once. Any other
          // failure means the result stays unrecorded — never invent one.
          if (outcome === "loss") {
            try {
              await chessActionApi(source, { action: "resignAi", sessionId });
              const res = await chessActionApi(source, { action: "recordAiResult", sessionId });
              if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
              if (Number(res.coinGain) > 0 || Number(res.xpGain) > 0) {
                setAiRewardBanner(`+${res.xpGain} XP • +${res.coinGain} Coins`);
              }
            } catch {
              onNotify(err instanceof Error ? err.message : "AI result could not be recorded.");
            }
          } else {
            onNotify(err instanceof Error ? err.message : "AI result could not be recorded.");
          }
        }
        return;
      }

      chessActionApi(source, {
        action: "recordAiResult",
        outcome,
        moveCount: moveLog.length,
        botId: mode === "play" ? selectedBot.id : mode === "endgames" ? selectedEndgame.id : `var_${variant}`,
        variant: effectiveVariant,
      })
        .then((res) => {
          if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
          if (Number(res.coinGain) > 0 || Number(res.xpGain) > 0) {
            const chestNote = res.firstClearBot ? " · First Clear Chest!" : "";
            setAiRewardBanner(`+${res.xpGain} XP • +${res.coinGain} Coins${chestNote}`);
          }
        })
        .catch(() => undefined);
    };
    void claimReward();
  }, [isLocalArenaMode, gameResult, localPassAndPlay, playerColor, source, mode, selectedBot.id, selectedEndgame.id, variant, effectiveVariant, moveLog.length, onProfileUpdate, onNotify]);

  const playSoundFromResult = (san: string, captured: boolean, inCheck: boolean, v: ChessVariant) => {
    if (v === "atomic" && captured) sounds.playMineBlast();
    else if (inCheck) sounds.playChessCheck();
    else if (san.includes("=")) sounds.playChessPromote();
    else if (san.startsWith("O-O")) sounds.playChessCastle();
    else if (captured) sounds.playChessCapture();
    else sounds.playChessMove();
  };

  // Report one half-move to the server transcript (Telegram mode). Reports
  // are serialized through a promise chain so a bot reply can never be
  // recorded before the human move that precedes it. Returns false — and
  // blocks further play via aiError — when the move could not be recorded,
  // so the game never continues unrecorded. Games without a server session
  // (variants / endgames / Black-side / pass-and-play) report nothing.
  const aiReportChainRef = useRef(Promise.resolve());
  const reportAiMove = useCallback(
    async (move: { from: Square; to: Square; promotion?: PieceSymbol }): Promise<boolean> => {
      const run = aiReportChainRef.current.then(async () => {
        if (source !== "telegram") return true;
        const sessionId = aiSessionIdRef.current;
        if (!sessionId) return true;
        try {
          const res = await chessActionApi(source, { action: "moveAi", sessionId, move });
          if (res.isGameOver) {
            const w = String(res.winner || "");
            if (w === "w" || w === "b" || w === "draw") {
              setGameResult({ winner: w, reason: String(res.endReason || "checkmate") });
            }
          }
          return true;
        } catch (err) {
          const msg = err instanceof Error ? err.message : "AI move could not be recorded by the server.";
          setAiError(msg);
          onNotify(msg);
          return false;
        }
      });
      aiReportChainRef.current = run.then(
        () => undefined,
        () => undefined
      );
      return run;
    },
    [source, onNotify]
  );

  // Start a server-recorded AI session for a bot-ladder game (Telegram
  // mode). On failure the game is blocked (aiError) instead of playing an
  // unrecorded game.
  const beginAiSession = useCallback(
    (botId: string, targetVariant: ChessVariant) => {
      if (source !== "telegram") return;
      aiSessionIdRef.current = null;
      setAiError(null);
      setAiStarting(true);
      chessActionApi(source, { action: "startAiGame", botId, variant: targetVariant })
        .then((res) => {
          aiSessionIdRef.current = String(res.sessionId || "");
          setAiStarting(false);
        })
        .catch((err) => {
          setAiStarting(false);
          const msg = err instanceof Error ? err.message : "Could not start a recorded AI game.";
          setAiError(msg);
          onNotify(msg);
        });
    },
    [source, onNotify]
  );

  // AI Bot Move Trigger
  useEffect(() => {
    if (!isActive || !isLocalArenaMode || localPassAndPlay || gameResult || reviewIdx !== null || aiError || engineError) {
      setThinking(false);
      return;
    }
    const turnNow = parseBoardFromFen(fen).turn;
    const aiColor: Color = playerColor === "w" ? "b" : "w";
    if (turnNow !== aiColor) {
      setThinking(false);
      return;
    }

    let cancelled = false;
    setThinking(true);
    const prevEvalCp = evalState.cp;
    const tierToUse: AiTier = mode === "endgames" ? "master" : selectedBot.engineTier;

    const timer = window.setTimeout(async () => {
      const analysis = await runEngine(fen, tierToUse, effectiveVariant, checks);
      if (cancelled) return;
      if (analysis) {
        const from = analysis.bestMoveUci.slice(0, 2) as Square;
        const to = analysis.bestMoveUci.slice(2, 4) as Square;
        const promo = analysis.bestMoveUci[4] as PieceSymbol | undefined;
        const histFens = [initialBoardFen, ...moveLog.map((m) => m.fenAfter)];
        const applied = applyVariantMove(fen, { from, to, promotion: promo }, effectiveVariant, checks, histFens);
        if (applied.ok) {
          // Record the bot half-move server-side before continuing; a
          // failed report blocks the game (aiError) instead of playing on
          // unrecorded.
          const recorded = await reportAiMove({ from, to, promotion: promo });
          if (cancelled) return;
          if (!recorded) {
            setThinking(false);
            return;
          }
          playSoundFromResult(applied.san, applied.captured, applied.inCheck, effectiveVariant);
          setFen(applied.fen);
          setChecks({ whiteChecks: applied.whiteChecks, blackChecks: applied.blackChecks });
          // Record the bot half-move's eval drop too, so the move
          // history, accuracy and post-game report cover both sides.
          const botCpLoss =
            prevEvalCp === null
              ? undefined
              : aiColor === "w"
                ? Math.max(0, prevEvalCp - analysis.evalCp)
                : Math.max(0, analysis.evalCp - prevEvalCp);
          const botQuality = botCpLoss === undefined ? undefined : classifyMoveDelta(botCpLoss);
          setMoveLog((prev) => [
            ...prev,
            {
              san: applied.san,
              uci: applied.uci,
              fenAfter: applied.fen,
              whiteChecks: applied.whiteChecks,
              blackChecks: applied.blackChecks,
              cpBefore: prevEvalCp ?? undefined,
              cpAfter: analysis.evalCp,
              cpLoss: botCpLoss,
              quality: botQuality,
            },
          ]);
          setEvalState({ cp: analysis.evalCp, mateIn: analysis.mateIn });
          if (applied.isGameOver && applied.winner) {
            setGameResult({ winner: applied.winner, reason: applied.endReason });
          }
          if (timePreset !== "untimed" && mode !== "endgames") {
            const inc = TIME_PRESETS[timePreset].incMs;
            if (aiColor === "w") setWhiteMs((v) => v + inc);
            else setBlackMs((v) => v + inc);
          }
        }
      }
      setThinking(false);
    }, 220);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isActive,
    isLocalArenaMode,
    localPassAndPlay,
    gameResult,
    reviewIdx,
    fen,
    playerColor,
    mode,
    selectedBot.engineTier,
    effectiveVariant,
    checks,
    initialBoardFen,
    moveLog,
    timePreset,
    runEngine,
    aiError,
    engineError,
    evalState.cp,
    reportAiMove,
  ]);

  // Resign a bot-ladder game: in Telegram mode the session is resigned
  // server-side first, then the local result is set so the record effect
  // can claim it with ONLY { sessionId }.
  const handleAiResign = async () => {
    if (gameResult || !isLocalArenaMode || localPassAndPlay) return;
    const sessionId = aiSessionIdRef.current;
    if (source === "telegram" && sessionId) {
      try {
        await chessActionApi(source, { action: "resignAi", sessionId });
      } catch (err) {
        onNotify(err instanceof Error ? err.message : "Could not resign the recorded game.");
        return;
      }
    }
    setGameResult({ winner: playerColor === "w" ? "b" : "w", reason: "resignation" });
  };

  const startBoard = (opts: {
    targetMode?: ChessMode;
    v?: ChessVariant;
    side?: Color;
    customFen?: string;
    resetPassPlay?: boolean;
  } = {}) => {
    const nextVariant = opts.v ?? (opts.targetMode === "variants" ? variant : "standard");
    const nextSide = opts.side ?? playerColor;
    const nextPassPlay = opts.resetPassPlay !== undefined ? opts.resetPassPlay : localPassAndPlay;
    const nextMode = opts.targetMode ?? mode;
    const startFen = opts.customFen ?? initialFenForVariant(nextVariant);
    recordedGameRef.current = false;
    aiSessionIdRef.current = null;
    setAiError(null);
    setAiStarting(false);
    setInitialBoardFen(startFen);
    setFen(startFen);
    setPlayerColor(nextSide);
    setFlipped(nextSide === "b");
    setChecks({ whiteChecks: 0, blackChecks: 0 });
    setMoveLog([]);
    setReviewIdx(null);
    setSelected(null);
    setLegalTargets([]);
    setHintMove(null);
    setGameResult(null);
    setAiRewardBanner("");
    setCoachAlert("");
    setBlunderReport(null);
    // No fabricated eval: the bar starts neutral (cp null) and is seeded
    // from a real club-tier engine eval of the starting position.
    setEvalState({ cp: null });
    if (nextVariant === "standard") {
      void runEngine(startFen, "club", "standard").then((post) => {
        if (post) setEvalState({ cp: post.evalCp, mateIn: post.mateIn });
      });
    }
    setWhiteMs(TIME_PRESETS[timePreset].ms);
    setBlackMs(TIME_PRESETS[timePreset].ms);
    if (opts.resetPassPlay !== undefined) setLocalPassAndPlay(opts.resetPassPlay);
    if (source === "telegram" && nextMode === "play" && !nextPassPlay && nextSide === "w") {
      beginAiSession(selectedBot.id, nextVariant);
    } else if (source === "telegram" && nextMode === "play" && !nextPassPlay && nextSide === "b") {
      // The server records the human as White; a Black-side bot game has no
      // session and earns no AI reward.
      onNotify("Playing Black vs the bot is unrecorded — AI rewards require playing White.");
    }
  };

  // Start a recorded AI session for the initial bot game (startBoard is
  // otherwise only called from UI handlers).
  const initialAiSessionRef = useRef(false);
  useEffect(() => {
    if (initialAiSessionRef.current || initialMatchId || mode !== "play") return;
    initialAiSessionRef.current = true;
    startBoard({ targetMode: "play", v: "standard", side: "w", resetPassPlay: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const undoTurn = () => {
    // Never undo after the game is over: it would clear the recorded
    // result and re-arm the reward.
    if (gameResult) return;
    if (thinking || moveLog.length === 0 || !isLocalArenaMode) return;
    const sliceCount = localPassAndPlay ? 1 : parseBoardFromFen(fen).turn === playerColor && moveLog.length >= 2 ? 2 : 1;
    const trimmed = moveLog.slice(0, moveLog.length - sliceCount);
    const last = trimmed[trimmed.length - 1];
    recordedGameRef.current = false;
    setGameResult(null);
    setReviewIdx(null);
    setCoachAlert("");
    setMoveLog(trimmed);
    setFen(last ? last.fenAfter : initialBoardFen);
    setChecks(last ? { whiteChecks: last.whiteChecks, blackChecks: last.blackChecks } : { whiteChecks: 0, blackChecks: 0 });
    setSelected(null);
    setLegalTargets([]);
    setHintMove(null);
  };

  const selectPuzzle = useCallback((idx: number, autoHint = false, opts: { forRush?: boolean } = {}) => {
    const safeIdx = ((idx % CHESS_PUZZLES.length) + CHESS_PUZZLES.length) % CHESS_PUZZLES.length;
    const p = CHESS_PUZZLES[safeIdx];
    setAdaptivePuzzle(null);
    setPuzzleIdx(safeIdx);
    setPuzzleFen(p.fen);
    setPuzzleStep(0);
    setPuzzleStatus("solving");
    setPuzzleShowHintText(autoHint);
    setSelected(null);
    setLegalTargets([]);
    setHintMove(null);
    setFlipped(parseBoardFromFen(p.fen).turn === "b");
    puzzleSessionIdRef.current = null;
    puzzleCreditRef.current = null;
    // Telegram tactics mode: open a server puzzle session and play from
    // the returned FEN; the solution never leaves the server and credit
    // comes only from solvePuzzle. Rush puzzles come from startRush, so no
    // startPuzzle call there.
    if (source === "telegram" && !opts.forRush) {
      chessActionApi(source, { action: "startPuzzle", puzzleId: p.id })
        .then((res) => {
          puzzleSessionIdRef.current = String(res.sessionId || "");
          if (typeof res.fen === "string" && res.fen) setPuzzleFen(res.fen);
        })
        .catch((err) => {
          onNotify(err instanceof Error ? err.message : "Could not start a recorded puzzle.");
        });
    }
  }, [source, onNotify]);

  // Adaptive training puzzle: the server picks the puzzle closest to the
  // player's stored puzzle rating (moves +25 on a solve, -15 on a miss).
  // In local demo mode this just picks a random bundle puzzle (demo-only).
  const selectAdaptivePuzzle = useCallback(async () => {
    setPuzzleStep(0);
    setPuzzleStatus("solving");
    setPuzzleShowHintText(false);
    setSelected(null);
    setLegalTargets([]);
    setHintMove(null);
    puzzleSessionIdRef.current = null;
    puzzleCreditRef.current = null;
    if (source === "telegram") {
      try {
        const res = await chessActionApi(source, { action: "startPuzzle" });
        puzzleSessionIdRef.current = String(res.sessionId || "");
        if (typeof res.fen === "string" && res.fen) {
          setPuzzleFen(res.fen);
          setFlipped(parseBoardFromFen(res.fen).turn === "b");
        }
        setAdaptivePuzzle({
          title: typeof res.title === "string" ? res.title : "Adaptive Puzzle",
          theme: typeof res.theme === "string" ? res.theme : "",
          rating: Number(res.puzzleDifficulty || 0),
        });
      } catch (err) {
        onNotify(err instanceof Error ? err.message : "Could not start an adaptive puzzle.");
      }
      return;
    }
    selectPuzzle(Math.floor(Math.random() * CHESS_PUZZLES.length));
  }, [source, onNotify, selectPuzzle]);

  const startPuzzleRush = async () => {
    rushSubmittedRef.current = false;
    rushFinishedRef.current = false;
    setPuzzleSubMode("rush");
    setRushScore(0);
    setRushStrikes(0);
    setRushSecLeft(180);
    setRushActive(true);
    setPuzzleStreak(0);
    setRushPuzzleInfo(null);
    if (source === "telegram") {
      try {
        const res = await chessActionApi(source, { action: "startRush" });
        rushSessionIdRef.current = String(res.sessionId || "");
        const first = res.puzzle as { puzzleId?: string; fen?: string; title?: string; theme?: string; hint?: string } | null;
        if (first?.fen) {
          const localIdx = CHESS_PUZZLES.findIndex((p) => p.id === first.puzzleId);
          if (localIdx >= 0) setPuzzleIdx(localIdx);
          setPuzzleFen(first.fen);
          setRushPuzzleInfo({ title: first.title || "", theme: first.theme || "", hint: first.hint || "" });
          setFlipped(parseBoardFromFen(first.fen).turn === "b");
        }
        setPuzzleStep(0);
        setPuzzleStatus("solving");
      } catch (err) {
        setRushActive(false);
        onNotify(err instanceof Error ? err.message : "Could not start Puzzle Rush.");
      }
      return;
    }
    try {
      const res = await chessActionApi(source, { action: "startRush" });
      rushSessionIdRef.current = String(res.sessionId || "");
    } catch {
      rushSessionIdRef.current = null;
    }
    selectPuzzle(0, false, { forRush: true });
  };

  const executePlayerMove = useCallback(
    async (from: Square, to: Square, promotion?: PieceSymbol) => {
      setSelected(null);
      setLegalTargets([]);
      setHintMove(null);
      setPendingPromo(null);

      if (isLocalArenaMode) {
        if (reviewIdx !== null) return;
        const prevEvalCp = evalState.cp;
        const histFens = [initialBoardFen, ...moveLog.map((m) => m.fenAfter)];
        const applied = applyVariantMove(fen, { from, to, promotion }, effectiveVariant, checks, histFens);
        if (!applied.ok) return;

        playSoundFromResult(applied.san, applied.captured, applied.inCheck, effectiveVariant);
        if (timePreset !== "untimed" && mode !== "endgames") {
          const inc = TIME_PRESETS[timePreset].incMs;
          if (parseBoardFromFen(fen).turn === "w") setWhiteMs((v) => v + inc);
          else setBlackMs((v) => v + inc);
        }

        setFen(applied.fen);
        setChecks({ whiteChecks: applied.whiteChecks, blackChecks: applied.blackChecks });
        const nextEntry: MoveLogEntry = {
          san: applied.san,
          uci: applied.uci,
          fenAfter: applied.fen,
          whiteChecks: applied.whiteChecks,
          blackChecks: applied.blackChecks,
        };
        setMoveLog((prev) => [...prev, nextEntry]);

        // Record the human half-move server-side; a failed report blocks
        // further play (aiError) instead of continuing unrecorded.
        const recorded = await reportAiMove({ from, to, promotion });
        if (!recorded) return;

        if (applied.isGameOver && applied.winner) {
          setGameResult({ winner: applied.winner, reason: applied.endReason });
        }

        if (effectiveVariant === "standard") {
          void runEngine(applied.fen, "club", "standard").then((post) => {
            if (!post) return;
            setEvalState({ cp: post.evalCp, mateIn: post.mateIn });
            // No baseline yet (eval was still null): record the eval but
            // do not classify the move against a fabricated number.
            if (prevEvalCp === null) {
              setMoveLog((prev) => {
                const copy = [...prev];
                const idx = copy.length - 1;
                if (idx >= 0 && copy[idx].fenAfter === applied.fen) {
                  copy[idx] = { ...copy[idx], cpBefore: undefined, cpAfter: post.evalCp };
                }
                return copy;
              });
              return;
            }
            const cpLoss = playerColor === "w" ? Math.max(0, prevEvalCp - post.evalCp) : Math.max(0, post.evalCp - prevEvalCp);
            const quality = classifyMoveDelta(cpLoss);
            if ((profile.coachUnlocked || profile.level >= 4) && quality === "Blunder") {
              setCoachAlert(`Coach Warning: ${applied.san} was a blunder (-${(cpLoss / 100).toFixed(1)}). You can Undo & retry!`);
            } else {
              setCoachAlert("");
            }
            setMoveLog((prev) => {
              const copy = [...prev];
              const idx = copy.length - 1;
              if (idx >= 0 && copy[idx].fenAfter === applied.fen) {
                copy[idx] = { ...copy[idx], cpBefore: prevEvalCp, cpAfter: post.evalCp, cpLoss, quality };
              }
              return copy;
            });
          });
        }
        return;
      }

      if (mode === "pvp" && activePvp) {
        try {
          const optimistic = applyVariantMove(
            activePvp.fen,
            { from, to, promotion },
            effectiveVariant,
            { whiteChecks: activePvp.whiteChecks || 0, blackChecks: activePvp.blackChecks || 0 }
          );
          if (!optimistic.ok) {
            onNotify(optimistic.error || "Illegal move.");
            return;
          }
          playSoundFromResult(optimistic.san, optimistic.captured, optimistic.inCheck, effectiveVariant);
          setPvpBusy(true);
          const res = await chessActionApi(source, {
            action: "move",
            matchId: activePvp.matchId,
            move: { from, to, ...(promotion ? { promotion } : {}) },
          });
          if (res.match) {
            const nextM = res.match as PvpMatch;
            setActivePvp(nextM);
            if (
              nextM.status === "finished" &&
              ((nextM.winner === "w" && nextM.whiteId === profile.userId) ||
                (nextM.winner === "b" && nextM.blackId === profile.userId))
            ) {
              sounds.playWin();
              void confetti({ particleCount: 70, spread: 70, origin: { y: 0.65 } });
            }
          }
        } catch (err) {
          onNotify(err instanceof Error ? err.message : "Move rejected by server.");
        } finally {
          setPvpBusy(false);
        }
        return;
      }

      if (mode === "puzzles" && puzzleStatus === "solving") {
        const attemptedUci = `${from}${to}${promotion ?? ""}`;

        // --- Puzzle Rush (server-driven in Telegram mode) ---
        if (puzzleSubMode === "rush" && rushActive) {
          if (source === "telegram") {
            const sessionId = rushSessionIdRef.current;
            if (!sessionId) {
              onNotify("Puzzle Rush session is unavailable — restart the rush.");
              return;
            }
            try {
              const r = await chessActionApi(source, { action: "answerRush", sessionId, move: attemptedUci });
              const correct = Boolean(r.correct);
              const nextFen = typeof r.nextFen === "string" ? r.nextFen : null;
              const nextPuzzle = r.nextPuzzle as { puzzleId?: string; fen?: string; title?: string; theme?: string; hint?: string } | null;
              if (correct) {
                const appliedRush = applyVariantMove(puzzleFen, { from, to, promotion }, "standard", { whiteChecks: 0, blackChecks: 0 });
                if (appliedRush.ok) {
                  playSoundFromResult(appliedRush.san, appliedRush.captured, appliedRush.inCheck, "standard");
                  setPuzzleFen(appliedRush.fen);
                }
                setRushScore(Number(r.score ?? rushScore + 1));
                setPuzzleStreak((s) => s + 1);
                sounds.playWin();
              } else {
                sounds.playPulseTrap();
                const nextStrikes = rushStrikes + 1;
                setRushStrikes(nextStrikes);
                setPuzzleStreak(0);
                if (nextStrikes >= 3) {
                  setRushActive(false);
                  return;
                }
              }
              if (r.finished) {
                rushFinishedRef.current = true;
                setRushActive(false);
                if (r.profile) onProfileUpdate(r.profile as PlayerProfile);
                sounds.playWin();
                onNotify(`Puzzle Rush complete! Score ${r.score} • +${r.xpGain} XP • +${r.coinGain} Coins`);
                return;
              }
              window.setTimeout(() => {
                if (nextFen) {
                  const localIdx = CHESS_PUZZLES.findIndex((p) => p.id === nextPuzzle?.puzzleId);
                  if (localIdx >= 0) setPuzzleIdx(localIdx);
                  setPuzzleFen(nextFen);
                  setRushPuzzleInfo(nextPuzzle ? { title: nextPuzzle.title || "", theme: nextPuzzle.theme || "", hint: nextPuzzle.hint || "" } : null);
                  setPuzzleStep(0);
                  setPuzzleStatus("solving");
                  setFlipped(parseBoardFromFen(nextFen).turn === "b");
                }
              }, correct ? 240 : 0);
            } catch (err) {
              onNotify(err instanceof Error ? err.message : "Rush answer was rejected.");
            }
            return;
          }
          // Local demo rush: local solution check drives the UI; each
          // finished/failed puzzle is recorded via the local answerRush
          // branch (demo-only, never synced).
          const expectedRushUci = currentPuzzle.solutionUci[puzzleStep];
          if (attemptedUci !== expectedRushUci) {
            sounds.playPulseTrap();
            if (rushSessionIdRef.current) {
              void chessActionApi(source, { action: "answerRush", sessionId: rushSessionIdRef.current, move: attemptedUci, correct: false }).catch(() => undefined);
            }
            const nextStrikes = rushStrikes + 1;
            setRushStrikes(nextStrikes);
            setPuzzleStreak(0);
            if (nextStrikes >= 3) {
              setRushActive(false);
            } else {
              selectPuzzle(puzzleIdx + 1, false, { forRush: true });
            }
            return;
          }
          const appliedRushLocal = applyVariantMove(puzzleFen, { from, to, promotion }, "standard", { whiteChecks: 0, blackChecks: 0 });
          if (!appliedRushLocal.ok) return;
          playSoundFromResult(appliedRushLocal.san, appliedRushLocal.captured, appliedRushLocal.inCheck, "standard");
          if (puzzleStep + 1 >= currentPuzzle.solutionUci.length) {
            setPuzzleFen(appliedRushLocal.fen);
            setPuzzleStep(puzzleStep + 1);
            setPuzzleStreak((s) => s + 1);
            sounds.playWin();
            if (rushSessionIdRef.current) {
              chessActionApi(source, { action: "answerRush", sessionId: rushSessionIdRef.current, move: attemptedUci, correct: true })
                .then((r) => setRushScore(Number(r.score ?? rushScore + 1)))
                .catch(() => setRushScore((s) => s + 1));
            } else {
              setRushScore((s) => s + 1);
            }
            window.setTimeout(() => selectPuzzle(puzzleIdx + 1, false, { forRush: true }), 240);
            return;
          }
          setPuzzleFen(appliedRushLocal.fen);
          setPuzzleStep(puzzleStep + 1);
          const rushReplyUci = currentPuzzle.solutionUci[puzzleStep + 1];
          window.setTimeout(() => {
            const reply = applyVariantMove(
              appliedRushLocal.fen,
              {
                from: rushReplyUci.slice(0, 2),
                to: rushReplyUci.slice(2, 4),
                promotion: rushReplyUci[4] as PieceSymbol | undefined,
              },
              "standard",
              { whiteChecks: 0, blackChecks: 0 }
            );
            if (reply.ok) {
              playSoundFromResult(reply.san, reply.captured, reply.inCheck, "standard");
              setPuzzleFen(reply.fen);
              setPuzzleStep(puzzleStep + 2);
            }
          }, 280);
          return;
        }

        // --- Daily & Tactics ---
        // Telegram mode: the server is the ONLY judge. The client bundle
        // solution is never consulted here — it ships in the JS bundle and
        // could be read by a cheater. The server checks the key move
        // against its own copy, credits the solve, and moves the stored
        // puzzle rating (+25 solve / -15 miss). A correct key move
        // completes the puzzle (the server credits on the key move).
        if (source === "telegram" && puzzleStep === 0 && puzzleSessionIdRef.current) {
          try {
            const r = await chessActionApi(source, { action: "solvePuzzle", sessionId: puzzleSessionIdRef.current, move: attemptedUci });
            if (!r.correct) {
              sounds.playPulseTrap();
              setPuzzleStatus("wrong");
              setPuzzleStreak(0);
              return;
            }
            if (r.profile) onProfileUpdate(r.profile as PlayerProfile);
            puzzleCreditRef.current = { xpGain: Number(r.xpGain || 0), coinGain: Number(r.coinGain || 0) };
          } catch (err) {
            onNotify(err instanceof Error ? err.message : "Puzzle could not be verified by the server.");
            return;
          }
          const res = applyVariantMove(puzzleFen, { from, to, promotion }, "standard", { whiteChecks: 0, blackChecks: 0 });
          if (!res.ok) return;
          playSoundFromResult(res.san, res.captured, res.inCheck, "standard");
          setPuzzleFen(res.fen);
          setPuzzleStep(1);
          setPuzzleStreak((s) => s + 1);
          sounds.playWin();
          setPuzzleStatus("solved");
          void confetti({ particleCount: 60, spread: 60, origin: { y: 0.65 }, colors: ["#a4eb67", "#f0c44d"] });
          const credit = puzzleCreditRef.current;
          onNotify(credit ? `Puzzle solved! +${credit.xpGain} XP • +${credit.coinGain} Coins` : "Puzzle solved! (No server session — no reward was recorded.)");
          return;
        }

        // Local demo mode only: the bundle solution drives the UI (demo
        // rewards are never synced). The Telegram path above returns first.
        const expectedUci = currentPuzzle.solutionUci[puzzleStep];
        if (attemptedUci !== expectedUci) {
          sounds.playPulseTrap();
          setPuzzleStatus("wrong");
          setPuzzleStreak(0);
          return;
        }

        const res = applyVariantMove(puzzleFen, { from, to, promotion }, "standard", { whiteChecks: 0, blackChecks: 0 });
        if (!res.ok) return;
        playSoundFromResult(res.san, res.captured, res.inCheck, "standard");
        const nextStep = puzzleStep + 1;

        if (nextStep >= currentPuzzle.solutionUci.length) {
          setPuzzleFen(res.fen);
          setPuzzleStep(nextStep);
          setPuzzleStreak((s) => s + 1);
          sounds.playWin();

          setPuzzleStatus("solved");
          void confetti({ particleCount: 60, spread: 60, origin: { y: 0.65 }, colors: ["#a4eb67", "#f0c44d"] });
          if (source === "telegram") {
            const credit = puzzleCreditRef.current;
            if (credit) {
              onNotify(`Puzzle solved! +${credit.xpGain} XP • +${credit.coinGain} Coins`);
            } else {
              onNotify("Puzzle solved! (No server session — no reward was recorded.)");
            }
          } else {
            chessActionApi(source, { action: "solvePuzzle", sessionId: puzzleSessionIdRef.current || undefined, puzzleId: currentPuzzle.id })
              .then((r) => {
                if (r.profile) onProfileUpdate(r.profile as PlayerProfile);
                onNotify(`Puzzle solved! +${r.xpGain} XP • +${r.coinGain} Coins`);
              })
              .catch(() => undefined);
          }
          return;
        }

        setPuzzleFen(res.fen);
        setPuzzleStep(nextStep);
        const replyUci = currentPuzzle.solutionUci[nextStep];
        window.setTimeout(() => {
          const reply = applyVariantMove(
            res.fen,
            {
              from: replyUci.slice(0, 2),
              to: replyUci.slice(2, 4),
              promotion: replyUci[4] as PieceSymbol | undefined,
            },
            "standard",
            { whiteChecks: 0, blackChecks: 0 }
          );
          if (reply.ok) {
            playSoundFromResult(reply.san, reply.captured, reply.inCheck, "standard");
            setPuzzleFen(reply.fen);
            setPuzzleStep(nextStep + 1);
          }
        }, 280);
      }
    },
    [
      isLocalArenaMode,
      reviewIdx,
      evalState.cp,
      initialBoardFen,
      moveLog,
      fen,
      effectiveVariant,
      checks,
      timePreset,
      mode,
      runEngine,
      playerColor,
      profile.coachUnlocked,
      profile.level,
      profile.userId,
      activePvp,
      source,
      onNotify,
      puzzleStatus,
      currentPuzzle,
      puzzleStep,
      puzzleSubMode,
      rushActive,
      rushStrikes,
      rushScore,
      selectPuzzle,
      puzzleIdx,
      puzzleFen,
      onProfileUpdate,
      reportAiMove,
    ]
  );

  const canMoveSide = useMemo(() => {
    if (isLocalArenaMode) {
      if (thinking || gameResult || reviewIdx !== null || aiError) return null;
      // While a recorded AI session is still starting, no moves yet: the
      // first move must be recorded, so it must wait for the session.
      if (source === "telegram" && mode === "play" && !localPassAndPlay && playerColor === "w" && aiStarting) return null;
      if (localPassAndPlay) return activeTurn;
      return activeTurn === playerColor ? playerColor : null;
    }
    if (mode === "pvp" && activePvp) {
      if (pvpBusy || (activePvp.status !== "active" && !(activePvp.status === "waiting" && activePvp.moves.length === 0))) {
        return null;
      }
      if (activeTurn === "w" && activePvp.whiteId === profile.userId) return "w";
      if (activeTurn === "b" && activePvp.blackId === profile.userId) return "b";
      return null;
    }
    if (mode === "puzzles") {
      if (puzzleSubMode === "rush" && !rushActive) return null;
      return puzzleStatus === "solving" ? activeTurn : null;
    }
    return null;
  }, [isLocalArenaMode, thinking, gameResult, reviewIdx, localPassAndPlay, activeTurn, playerColor, mode, activePvp, pvpBusy, source, profile.userId, puzzleSubMode, rushActive, puzzleStatus, aiError, aiStarting]);

  const handleSquareClick = useCallback(
    (square: Square) => {
      if (!canMoveSide || pendingPromo) return;
      const legal = generateLegalVariantMoves(activeFen, effectiveVariant);

      if (selected && legalTargets.includes(square)) {
        const matches = legal.filter((m) => m.from === selected && m.to === square);
        if (matches.some((m) => m.promotion)) {
          setPendingPromo({ from: selected, to: square });
          return;
        }
        void executePlayerMove(selected, square);
        return;
      }

      if (selected === square) {
        setSelected(null);
        setLegalTargets([]);
        return;
      }

      const parsed = parseBoardFromFen(activeFen);
      const sqR = 8 - Number(square[1]);
      const sqC = square.charCodeAt(0) - 97;
      const piece = parsed.board[sqR]?.[sqC];
      if (piece && piece.color === canMoveSide) {
        setSelected(square);
        setLegalTargets(legal.filter((m) => m.from === square).map((m) => m.to));
      } else {
        setSelected(null);
        setLegalTargets([]);
      }
    },
    [canMoveSide, pendingPromo, activeFen, effectiveVariant, selected, legalTargets, executePlayerMove]
  );

  const handleUseHint = async () => {
    // Double-charge guard: while a hint is in flight the button is
    // disabled, so a double-tap cannot debit two hints for one suggestion.
    if (hintBusy) return;
    if (profile.hintsBalance <= 0) {
      onOpenShop("pack_chess_hints_10");
      return;
    }
    setHintBusy(true);
    try {
      if (mode === "puzzles") {
        const res = await chessActionApi(source, { action: "useHint" });
        if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
        // Telegram puzzles: show only the hint text the server already
        // returned — never reveal the key move from the client bundle.
        // Local demo mode still reveals the move (demo-only).
        if (source === "telegram") {
          setPuzzleShowHintText(true);
          return;
        }
        const uci = currentPuzzle.solutionUci[puzzleStep];
        if (uci) {
          setHintMove({ from: uci.slice(0, 2) as Square, to: uci.slice(2, 4) as Square });
          setPuzzleShowHintText(true);
        }
        return;
      }

      // Play modes: compute the hint BEFORE debiting, so an engine
      // failure never consumes a hint. Debit only once a suggestion
      // exists; if the debit then fails, nothing is shown.
      const analysis = await runEngine(activeFen, "master", effectiveVariant, checks);
      if (!analysis) {
        onNotify("Engine unavailable — hint not used. Tap Retry on the engine banner.");
        return;
      }
      const res = await chessActionApi(source, { action: "useHint" });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      setHintMove({
        from: analysis.bestMoveUci.slice(0, 2) as Square,
        to: analysis.bestMoveUci.slice(2, 4) as Square,
      });
      onNotify(`Coach suggests: ${analysis.bestMoveSan}`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not load hint.");
    } finally {
      setHintBusy(false);
    }
  };

  const handleCreatePvp = async () => {
    setPvpBusy(true);
    try {
      const res = await chessActionApi(source, {
        action: "create",
        timeControl: pvpTimeControl,
        variant: pvpVariant,
      });
      const created = res.match as PvpMatch;
      const link = String(res.inviteLink || buildShareLink(botUsername, `challenge_${created.matchId}`));
      setActivePvp(created);
      setPvpInviteLink(link);
      setFlipped(false);
      refreshPvpList();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not create PvP duel.");
    } finally {
      setPvpBusy(false);
    }
  };

  const handleQuickMatch = async () => {
    setPvpBusy(true);
    try {
      const res = await chessActionApi(source, {
        action: "quickMatch",
        timeControl: pvpTimeControl,
        variant: pvpVariant,
      });
      if (res.match) {
        const m = res.match as PvpMatch;
        setActivePvp(m);
        setFlipped(m.blackId === profile.userId);
        const link = String(res.inviteLink || buildShareLink(botUsername, `challenge_${m.matchId}`));
        const isMatched = Boolean(res.matched);
        setPvpInviteLink(isMatched ? "" : link);
        onNotify(
          isMatched
            ? `Matched online vs ${m.whiteId === profile.userId ? m.blackName : m.whiteName}!`
            : `Waiting in public lobby (Elo band ±${res.eloBand || 200}) — share a challenge link or play a bot while you wait!`
        );
        refreshPvpList();
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not join matchmaking queue.");
    } finally {
      setPvpBusy(false);
    }
  };

  const handleClaimTimeout = async () => {
    if (!activePvp) return;
    setPvpBusy(true);
    try {
      const res = await chessActionApi(source, { action: "claimTimeout", matchId: activePvp.matchId });
      if (res.match) setActivePvp(res.match as PvpMatch);
      onNotify(res.timedOut ? "Opponent flagged on time — you win!" : "Opponent still has time on the server clock.");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not claim timeout.");
    } finally {
      setPvpBusy(false);
    }
  };

  const handleRematch = async (kind: "offer" | "accept" | "cancel") => {
    if (!activePvp) return;
    setPvpBusy(true);
    try {
      const action = kind === "offer" ? "offerRematch" : kind === "accept" ? "acceptRematch" : "cancelRematch";
      const res = await chessActionApi(source, { action, matchId: activePvp.matchId });
      if (res.match) {
        const m = res.match as PvpMatch;
        // acceptRematch returns the NEW match (rematchOf links it); offer /
        // cancel return the finished match with the offer state updated.
        setActivePvp(m);
        if (kind === "accept") {
          setFlipped(m.blackId === profile.userId);
          onNotify("Rematch accepted — colours swapped, good luck!");
        } else if (kind === "offer") {
          onNotify("Rematch offered — opponent has 60s to accept.");
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not arrange a rematch.");
    } finally {
      setPvpBusy(false);
    }
  };

  const handlePlayBotWhileWaiting = () => {
    if (!activePvp || activePvp.status !== "waiting") return;
    setBotWaitingMatchId(activePvp.matchId);
    onNotify("Searching… playing a bot game while you wait. It ends the moment a human match is found.");
    startBoard({ targetMode: "play", v: "standard", side: "w", resetPassPlay: false });
  };

  const handleCancelWaitingSearch = async () => {
    if (!activePvp) return;
    setPvpBusy(true);
    try {
      // resign on a waiting match aborts it and refunds the 25-coin stake
      // once (server-side, ledger-guarded).
      const res = await chessActionApi(source, { action: "resign", matchId: activePvp.matchId });
      if (res.match) setActivePvp(res.match as PvpMatch);
      setBotWaitingMatchId(null);
      onNotify("Search cancelled — your 25-coin stake was refunded.");
      refreshPvpList();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not cancel the search.");
    } finally {
      setPvpBusy(false);
    }
  };

  const handleJoinLobbyMatch = async (matchId: string) => {
    setPvpBusy(true);
    try {
      const res = await chessActionApi(source, { action: "join", matchId });
      if (res.match) {
        const m = res.match as PvpMatch;
        setActivePvp(m);
        setFlipped(m.blackId === profile.userId);
        refreshPvpList();
        onNotify(`Joined ${m.whiteName} vs ${m.blackName}!`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not join table.");
    } finally {
      setPvpBusy(false);
    }
  };

  const shareInviteLink = (link: string) => {
    const text = "I challenge you to a 3D Chess duel on Checkmate3D! Tap to join as Black:";
    const tg = getTelegramWebApp();
    if (tg?.openTelegramLink) {
      tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`);
      return;
    }
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(`${text} ${link}`).then(() => onNotify("Challenge link copied!"));
    }
  };

  const lastMoveForBoard = useMemo(() => {
    if (mode === "pvp" && activePvp?.moves.length) {
      const m = activePvp.moves[activePvp.moves.length - 1];
      return { from: m.uci.slice(0, 2) as Square, to: m.uci.slice(2, 4) as Square };
    }
    if (isLocalArenaMode) {
      const entry = reviewIdx !== null ? moveLog[reviewIdx] : moveLog[moveLog.length - 1];
      if (entry) return { from: entry.uci.slice(0, 2) as Square, to: entry.uci.slice(2, 4) as Square };
    }
    return null;
  }, [mode, activePvp, isLocalArenaMode, moveLog, reviewIdx]);

  const checkedSquare = useMemo(() => {
    const parsed = parseBoardFromFen(activeFen);
    if (!isInCheckVariant(parsed.board, parsed.turn, effectiveVariant)) return null;
    const rc = findKingRC(parsed.board, parsed.turn);
    return rc ? (`${String.fromCharCode(97 + rc.c)}${8 - rc.r}` as Square) : null;
  }, [activeFen, effectiveVariant]);

  // Player-only accuracy: the mover's own half-moves (both sides in
  // pass-and-play). Bot moves are excluded — they used to inflate this.
  // Experimental: estimated from the device's depth-2 club engine, not a
  // master analysis. See the post-game report below.
  const accuracyPct = useMemo(() => {
    const playerMoves = moveLog.filter((m, idx) => localPassAndPlay || (playerColor === "w" ? idx % 2 === 0 : idx % 2 === 1));
    const classified = playerMoves.filter((m) => m.quality);
    if (!classified.length) return null;
    const weights: Record<MoveQuality, number> = { Best: 100, Good: 88, Inaccuracy: 68, Mistake: 42, Blunder: 15 };
    return Math.round(classified.reduce((acc, m) => acc + weights[m.quality!], 0) / classified.length);
  }, [moveLog, localPassAndPlay, playerColor]);

  // Post-game analysis: when a standard bot/variant game ends, ask the
  // club engine for the best move in the position before each of the
  // player's blunders (max 3). Best-move suggestions are real engine
  // output, not guesses; accuracy above is the experimental estimate.
  useEffect(() => {
    if (!gameResult || !isLocalArenaMode || effectiveVariant !== "standard") return;
    const playerBlunders = moveLog
      .map((m, idx) => ({ m, idx }))
      .filter(({ idx }) => localPassAndPlay || (playerColor === "w" ? idx % 2 === 0 : idx % 2 === 1))
      .filter(({ m }) => m.quality === "Blunder" && typeof m.cpLoss === "number")
      .slice(0, 3);
    if (!playerBlunders.length) {
      setBlunderReport([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const out: { san: string; bestSan: string; cpLoss: number }[] = [];
      for (const { m, idx } of playerBlunders) {
        const beforeFen = idx === 0 ? initialBoardFen : moveLog[idx - 1].fenAfter;
        const analysis = await runEngine(beforeFen, "club", "standard");
        if (cancelled) return;
        out.push({ san: m.san, bestSan: analysis?.bestMoveSan ?? "—", cpLoss: m.cpLoss ?? 0 });
      }
      if (!cancelled) setBlunderReport(out);
    })();
    return () => {
      cancelled = true;
    };
  }, [gameResult, isLocalArenaMode, effectiveVariant, moveLog, playerColor, localPassAndPlay, initialBoardFen, runEngine]);

  const statusText = useMemo(() => {
    if (mode === "puzzles") {
      if (puzzleSubMode === "rush") {
        if (!rushActive && (rushSecLeft === 0 || rushStrikes >= 3)) {
          return `Puzzle Rush Complete — Score ${rushScore} (${rushStrikes}/3 strikes).`;
        }
        return rushActive
          ? `Rush Active: Find ${activeTurn === "w" ? "White" : "Black"}'s best move!`
          : "Tap Start 3m Rush to sprint through escalating tactics.";
      }
      if (puzzleStatus === "solved") return "Solved! Next tactic ready.";
      if (puzzleStatus === "wrong") return "Not quite — retry or tap Hint.";
      return `Find the sharpest move for ${activeTurn === "w" ? "White" : "Black"}.`;
    }
    if (mode === "pvp") {
      if (!activePvp) return "Create a 1v1 challenge link (Standard or Variants) or pick a duel below.";
      if (activePvp.status === "waiting") return "Waiting for opponent to open your invite link (you can play White's 1st move now).";
      if (activePvp.status === "finished") {
        const reason = activePvp.endReason.replace(/_/g, " ");
        if (activePvp.winner === "draw") return `Match drawn (${reason}).`;
        return `${activePvp.winner === "w" ? activePvp.whiteName : activePvp.blackName} wins by ${reason}!`;
      }
      return activeTurn === "w" ? `${activePvp.whiteName} (White) to move` : `${activePvp.blackName} (Black) to move`;
    }
    if (gameResult) {
      const reason = gameResult.reason.replace(/_/g, " ");
      if (gameResult.winner === "draw") return `Game Drawn (${reason}).`;
      if (localPassAndPlay) return `${gameResult.winner === "w" ? "White" : "Black"} wins by ${reason}!`;
      return gameResult.winner === playerColor ? `Victory by ${reason}!` : `Defeated by ${reason}.`;
    }
    if (thinking) return `${mode === "endgames" ? "Endgame Master" : selectedBot.name} is calculating…`;
    if (localPassAndPlay) return `${activeTurn === "w" ? "White" : "Black"}'s move (2P Pass & Play)`;
    return activeTurn === playerColor ? "Your move." : "Opponent's turn.";
  }, [
    mode,
    puzzleSubMode,
    rushActive,
    rushSecLeft,
    rushStrikes,
    rushScore,
    activeTurn,
    puzzleStatus,
    activePvp,
    gameResult,
    localPassAndPlay,
    playerColor,
    thinking,
    selectedBot.name,
  ]);

  const whiteBarPct = evalToWhitePercent(evalState.cp, evalState.mateIn);
  const openingUnlocked = profile.level >= 2 || profile.coachUnlocked;
  const coachAnalyticsUnlocked = profile.level >= 4 || profile.coachUnlocked;

  return (
    <section className="arena-panel" aria-label="Checkmate3D Chess Arena">
      {/* Sub-mode Switcher */}
      <div className="submode-bar no-scrollbar" role="tablist" aria-label="Chess game modes">
        {[
          { id: "play" as ChessMode, label: "Play & Bots", icon: Bot },
          { id: "variants" as ChessMode, label: "Variants", icon: Sparkles },
          { id: "puzzles" as ChessMode, label: "Puzzle Rush", icon: Puzzle },
          { id: "endgames" as ChessMode, label: "Endgames", icon: GraduationCap },
          { id: "pvp" as ChessMode, label: "1v1 Duels", icon: Swords },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = mode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              className={active ? "is-active" : ""}
              onClick={() => {
                setMode(tab.id);
                setSelected(null);
                setLegalTargets([]);
                setHintMove(null);
                if (tab.id === "play") startBoard({ targetMode: "play", v: "standard" });
                else if (tab.id === "variants") startBoard({ targetMode: "variants", v: variant === "standard" ? "three_check" : variant });
                else if (tab.id === "endgames") {
                  startBoard({ targetMode: "endgames", v: "standard", side: "w", customFen: selectedEndgame.fen, resetPassPlay: false });
                } else if (tab.id === "puzzles") {
                  setFlipped(parseBoardFromFen(puzzleFen).turn === "b");
                }
              }}
            >
              <Icon size={14} aria-hidden="true" /> {tab.label}
            </button>
          );
        })}
      </div>

      {/* Mode Controls: Play & Bots */}
      {mode === "play" && (
        <div className="chess-toolbar">
          <div className="chess-select-group">
            <label>
              <span>Rival</span>
              <select
                value={selectedBot.id}
                onChange={(e) => {
                  const found = BOT_ROSTER.find((b) => b.id === e.target.value);
                  if (!found) return;
                  const missingStage = found.requiresBotId && !profile.defeatedBots.includes(found.requiresBotId) ? found.requiresBotId : null;
                  const levelLocked = Boolean(found.minLevel && profile.level < found.minLevel);
                  if ((levelLocked || missingStage) && !profile.coachUnlocked) {
                    if (missingStage) {
                      const reqBot = BOT_ROSTER.find((b) => b.id === missingStage);
                      onNotify(`Beat S${reqBot?.stage ?? ""} ${reqBot?.name ?? missingStage} first (or unlock Coach Pass) to challenge ${found.name}.`);
                    } else {
                      onNotify(`${found.name} unlocks at Level ${found.minLevel} or with Grandmaster Coach Pass.`);
                    }
                    return;
                  }
                  setSelectedBot(found);
                  setLocalPassAndPlay(false);
                }}
              >
                {BOT_ROSTER.map((b) => {
                  const stageLocked = Boolean(b.requiresBotId && !profile.defeatedBots.includes(b.requiresBotId));
                  const levelLocked = Boolean(b.minLevel && profile.level < b.minLevel);
                  const locked = (stageLocked || levelLocked) && !profile.coachUnlocked;
                  const cleared = profile.defeatedBots.includes(b.id);
                  return (
                    <option key={b.id} value={b.id}>
                      {locked ? (stageLocked ? `[Stage S${b.stage - 1}] ` : `[Lv.${b.minLevel}] `) : cleared ? "✓ " : ""}
                      S{b.stage} {b.name} ({b.elo})
                    </option>
                  );
                })}
              </select>
            </label>
            <label>
              <span>Clock</span>
              <select
                value={timePreset}
                onChange={(e) => {
                  const nextPreset = e.target.value as TimePreset;
                  setTimePreset(nextPreset);
                  setWhiteMs(TIME_PRESETS[nextPreset].ms);
                  setBlackMs(TIME_PRESETS[nextPreset].ms);
                }}
              >
                {(Object.keys(TIME_PRESETS) as TimePreset[]).map((p) => (
                  <option key={p} value={p}>
                    {TIME_PRESETS[p].label}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <div className="chess-action-pills">
            <button
              type="button"
              className={localPassAndPlay ? "btn-volt-sm" : "btn-ghost-sm"}
              onClick={() => startBoard({ targetMode: "play", v: "standard", side: "w", resetPassPlay: !localPassAndPlay })}
              title="Play two players on the same screen"
            >
              <Users size={14} aria-hidden="true" /> 2P
            </button>
            <button type="button" className="btn-primary-sm" onClick={() => startBoard({ side: "w", resetPassPlay: false })}>
              <RotateCcw size={14} aria-hidden="true" /> White
            </button>
            <button type="button" className="btn-ghost-sm" onClick={() => startBoard({ side: "b", resetPassPlay: false })}>
              Black
            </button>
            <button type="button" className="btn-ghost-sm" onClick={undoTurn} disabled={thinking || moveLog.length === 0}>
              <Undo2 size={14} aria-hidden="true" />
            </button>
            {!localPassAndPlay && moveLog.length > 0 && !gameResult && (
              <button type="button" className="btn-ghost-sm" onClick={() => void handleAiResign()} disabled={thinking}>
                Resign
              </button>
            )}
          </div>
        </div>
      )}

      {/* Mode Controls: Chess Variants */}
      {mode === "variants" && (
        <div className="variant-controls-wrap">
          <div className="chip-row" role="group" aria-label="Select Chess Variant">
            {(["chess960", "three_check", "king_of_the_hill", "horde", "atomic"] as ChessVariant[]).map((v) => (
              <button
                key={v}
                type="button"
                className={`chip-btn ${variant === v ? "is-active" : ""}`}
                onClick={() => {
                  setVariant(v);
                  startBoard({ targetMode: "variants", v, side: "w" });
                }}
              >
                {VARIANT_INFO[v].label}
              </button>
            ))}
          </div>
          <div className="variant-rule-bar">
            <span>{VARIANT_INFO[effectiveVariant].ruleSummary}</span>
            <div className="chess-action-pills">
              {effectiveVariant === "three_check" && (
                <span className="mult-pill">
                  Checks W:{checks.whiteChecks}/3 · B:{checks.blackChecks}/3
                </span>
              )}
              <button
                type="button"
                className={localPassAndPlay ? "btn-volt-sm" : "btn-ghost-xs"}
                onClick={() => startBoard({ targetMode: "variants", v: effectiveVariant, side: "w", resetPassPlay: !localPassAndPlay })}
              >
                <Users size={13} /> {localPassAndPlay ? "2P On" : "vs AI"}
              </button>
              <button
                type="button"
                className="btn-primary-sm"
                onClick={() => startBoard({ targetMode: "variants", v: effectiveVariant, side: playerColor })}
              >
                <RotateCcw size={13} /> New {effectiveVariant === "chess960" ? "Seed" : "Game"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mode Controls: Puzzle Rush & Daily Tactics */}
      {mode === "puzzles" && (
        <div className="chess-toolbar">
          <div className="chess-action-pills">
            <button
              type="button"
              className={`chip-btn ${puzzleSubMode === "tactics" ? "is-active" : ""}`}
              onClick={() => { setPuzzleSubMode("tactics"); setRushActive(false); selectPuzzle(puzzleIdx); }}
            >
              Daily &amp; Tactics
            </button>
            <button
              type="button"
              className={`chip-btn ${puzzleSubMode === "rush" ? "is-active" : ""}`}
              onClick={startPuzzleRush}
            >
              <Timer size={13} aria-hidden="true" /> 3m Puzzle Rush
            </button>
          </div>

          {puzzleSubMode === "rush" ? (
            <div className="chess-action-pills">
              <div className="puzzle-meta">
                <strong>{rushPuzzleInfo?.title || currentPuzzle.title}</strong>
              </div>
              <span className="mult-pill"><Flame size={13} /> {rushScore}</span>
              <span className="streak-chip">{formatClock(rushSecLeft * 1000)}</span>
              <span className="rush-hearts" aria-label={`${3 - rushStrikes} lives remaining`}>
                {[0, 1, 2].map((i) => (
                  <Heart key={i} size={13} fill={i < 3 - rushStrikes ? "#ef5f57" : "none"} className={i < 3 - rushStrikes ? "text-coral" : "text-muted"} />
                ))}
              </span>
              {!rushActive && (
                <button type="button" className="btn-volt-sm" onClick={startPuzzleRush}>Restart Rush</button>
              )}
            </div>
          ) : (
            <div className="chess-action-pills">
              <div className="puzzle-meta">
                <strong>{adaptivePuzzle ? `${adaptivePuzzle.title} (${adaptivePuzzle.rating})` : `${currentPuzzle.title} (${currentPuzzle.rating})`}</strong>
              </div>
              <button type="button" className="btn-ghost-sm" onClick={() => void selectAdaptivePuzzle()}>Adaptive</button>
              <span className="streak-chip">Best Rush {profile.bestPuzzleRush}</span>
              {puzzleStatus === "wrong" && (
                <button type="button" className="btn-primary-sm" onClick={() => selectPuzzle(puzzleIdx)}>Retry</button>
              )}
              <button type="button" className="btn-ghost-sm" onClick={() => selectPuzzle(puzzleIdx + 1)}>Next</button>
            </div>
          )}
        </div>
      )}

      {/* Mode Controls: Endgame Drills */}
      {mode === "endgames" && (
        <div className="variant-controls-wrap">
          <div className="chip-row" role="group" aria-label="Select Endgame Drill">
            {ENDGAME_DRILLS.map((eg) => (
              <button
                key={eg.id}
                type="button"
                className={`chip-btn ${selectedEndgame.id === eg.id ? "is-active" : ""}`}
                onClick={() => {
                  setSelectedEndgame(eg);
                  startBoard({ targetMode: "endgames", v: "standard", side: parseBoardFromFen(eg.fen).turn, customFen: eg.fen, resetPassPlay: false });
                }}
              >
                {profile.defeatedBots.includes(eg.id) ? "✓ " : ""}{eg.title}
              </button>
            ))}
          </div>
          <div className="variant-rule-bar">
            <span><strong>{selectedEndgame.difficulty}:</strong> {selectedEndgame.goal}</span>
            <button
              type="button"
              className="btn-primary-sm"
              onClick={() => startBoard({ targetMode: "endgames", v: "standard", side: parseBoardFromFen(selectedEndgame.fen).turn, customFen: selectedEndgame.fen, resetPassPlay: false })}
            >
              <RotateCcw size={13} /> Reset Drill
            </button>
          </div>
        </div>
      )}

      {/* Mode Controls: 1v1 Server-Validated Duels */}
      {mode === "pvp" && (
        <div className="chess-toolbar">
          <div className="chess-select-group">
            <label>
              <span>Variant</span>
              <select value={pvpVariant} onChange={(e) => setPvpVariant(e.target.value as ChessVariant)}>
                {(Object.keys(VARIANT_INFO) as ChessVariant[]).map((v) => (
                  <option key={v} value={v}>{VARIANT_INFO[v].label}</option>
                ))}
              </select>
            </label>
            <label>
              <span>Clock</span>
              <select value={pvpTimeControl} onChange={(e) => setPvpTimeControl(e.target.value as "untimed" | "bullet" | "blitz" | "rapid")}>
                <option value="blitz">3+2 Blitz</option>
                <option value="rapid">10+0 Rapid</option>
                <option value="bullet">1+0 Bullet</option>
                <option value="untimed">Daily Async</option>
              </select>
            </label>
            <button type="button" className="btn-volt-sm" onClick={handleQuickMatch} disabled={pvpBusy}>
              <Zap size={14} aria-hidden="true" /> Quick Match
            </button>
            <button type="button" className="btn-primary-sm" onClick={handleCreatePvp} disabled={pvpBusy}>
              <Swords size={14} aria-hidden="true" /> Host Link
            </button>
          </div>
          {activePvp && (
            <div className="chess-action-pills">
              {activePvp.variant === "three_check" && (
                <span className="mult-pill">Checks W:{activePvp.whiteChecks || 0}/3 · B:{activePvp.blackChecks || 0}/3</span>
              )}
              {pvpInviteLink && activePvp.status === "waiting" && (
                <button type="button" className="btn-volt-sm" onClick={() => shareInviteLink(pvpInviteLink)}>
                  <Share2 size={14} aria-hidden="true" /> Challenge Friend
                </button>
              )}
              {activePvp.status === "waiting" && (
                <>
                  <button type="button" className="btn-primary-sm" onClick={handlePlayBotWhileWaiting} disabled={pvpBusy}>
                    <Bot size={14} aria-hidden="true" /> Play Bot While You Wait
                  </button>
                  <button type="button" className="btn-ghost-sm" onClick={() => void handleCancelWaitingSearch()} disabled={pvpBusy}>
                    Cancel Search
                  </button>
                </>
              )}
              {activePvp.status === "active" && opponentClockOut && (
                <button type="button" className="btn-volt-sm" onClick={() => void handleClaimTimeout()} disabled={pvpBusy}>
                  <Clock3 size={14} aria-hidden="true" /> Claim Timeout
                </button>
              )}
              {activePvp.status === "active" && pvpClock && (
                <span className="mult-pill" title="Timed game — the clock comes from the server, not your device.">Server clock</span>
              )}
              {activePvp.status === "active" && (
                <button
                  type="button"
                  className="btn-danger-sm"
                  onClick={() => chessActionApi(source, { action: "resign", matchId: activePvp.matchId }).then((r) => r.match && setActivePvp(r.match as PvpMatch))}
                >
                  Resign
                </button>
              )}
              {activePvp.status === "finished" && (
                <>
                  {activePvp.rematchOfferBy === profile.userId ? (
                    <>
                      <span className="mult-pill">Rematch offered — waiting for opponent (60s)</span>
                      <button type="button" className="btn-ghost-sm" onClick={() => void handleRematch("cancel")} disabled={pvpBusy}>
                        Cancel Offer
                      </button>
                    </>
                  ) : activePvp.rematchOfferBy && activePvp.rematchOfferAt && Date.now() - activePvp.rematchOfferAt < 60000 ? (
                    <>
                      <span className="mult-pill">Opponent offered a rematch!</span>
                      <button type="button" className="btn-volt-sm" onClick={() => void handleRematch("accept")} disabled={pvpBusy}>
                        Accept Rematch
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn-volt-sm" onClick={() => void handleRematch("offer")} disabled={pvpBusy}>
                      <RefreshCw size={14} aria-hidden="true" /> Offer Rematch
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}

      {/* Live Opening Explorer Bar (Earned @ Level 2!) */}
      {mode === "play" && moveLog.length > 0 && (
        <div className="opening-explorer-bar">
          <BookOpen size={14} className="text-volt" aria-hidden="true" />
          {openingUnlocked ? (
            <span>
              {openingMatch ? <strong>{openingMatch.eco} · {openingMatch.name}</strong> : "Middlegame / Custom Structure"}
            </span>
          ) : (
            <span className="text-muted">
              <Lock size={12} aria-hidden="true" /> Opening Book &amp; ECO Names unlock FREE at Level 2 ({Math.max(0, (LEVEL_THRESHOLDS[1] ?? 120) - profile.totalXp)} XP left)
            </span>
          )}
        </div>
      )}

      {/* Player & Clock Strip */}
      <div className="chess-clock-strip">
        <div className={`clock-pill ${activeTurn === (flipped ? "w" : "b") ? "is-turn" : ""}`}>
          <span>
            {mode === "play"
              ? (localPassAndPlay ? "Black Seat" : `${selectedBot.name} (${selectedBot.elo})`)
              : mode === "variants"
                ? `${VARIANT_INFO[effectiveVariant].badge} AI`
                : mode === "endgames"
                  ? "Endgame Master"
                  : mode === "pvp" && activePvp
                    ? (flipped ? activePvp.whiteName : activePvp.blackName)
                    : currentPuzzle.theme}
          </span>
          {(mode === "play" || mode === "variants") && timePreset !== "untimed" && (
            <strong>{formatClock(flipped ? whiteMs : blackMs)}</strong>
          )}
          {mode === "pvp" && activePvp && pvpClock && (
            <strong title="Server clock — remaining time comes from the server.">{formatClock(flipped ? pvpClock.whiteMs : pvpClock.blackMs)}</strong>
          )}
        </div>

        <div className="camera-pills" role="group" aria-label="Camera angle and tools">
          {(["3d", "cinematic", "top"] as CameraPreset[]).map((cam) => (
            <button
              key={cam}
              type="button"
              className={cameraPreset === cam ? "is-active" : ""}
              onClick={() => setCameraPreset(cam)}
            >
              {cam === "3d" ? "3D" : cam === "cinematic" ? "Low" : "2D"}
            </button>
          ))}
          <span className="quality-pills" role="group" aria-label="3D quality">
            {(["high", "balanced", "low"] as BoardQuality[]).map((q) => (
              <button
                key={q}
                type="button"
                className={boardQuality === q ? "is-active" : ""}
                onClick={() => changeBoardQuality(q)}
                title={q === "high" ? "High: full resolution and shadows" : q === "balanced" ? "Balanced: capped resolution, 512px shadows" : "Low: DPR 1, no antialias, basic shadows"}
              >
                {q === "high" ? "HQ" : q === "balanced" ? "Bal" : "Low"}
              </button>
            ))}
          </span>
          <button type="button" onClick={() => setFlipped((f) => !f)} aria-label="Flip board" title="Flip board">
            <FlipHorizontal2 size={14} aria-hidden="true" />
          </button>
          <button type="button" className="hint-pill-btn" onClick={handleUseHint} disabled={hintBusy} title="Use Engine Hint">
            <Lightbulb size={14} aria-hidden="true" /> {profile.hintsBalance}
          </button>
        </div>
      </div>

      {/* Main 3D Stage + Live Eval Bar */}
      <div className="chess-stage-row">
        {(mode === "play" || mode === "variants" || mode === "endgames") && (
          <div className="eval-bar" aria-label={`Position evaluation ${formatEvalLabel(evalState.cp, evalState.mateIn)}`}>
            <div className="eval-bar-fill" style={{ height: `${whiteBarPct}%` }} />
            <span className="eval-bar-score">{formatEvalLabel(evalState.cp, evalState.mateIn)}</span>
          </div>
        )}

        <ChessBoard3D
          fen={activeFen}
          flipped={flipped}
          theme={(previewTheme ?? profile.equippedChessSkin) as ChessThemeId}
          variant={effectiveVariant}
          cameraPreset={cameraPreset}
          selectedSquare={selected}
          legalTargets={legalTargets}
          lastMove={lastMoveForBoard}
          checkedSquare={checkedSquare}
          hintMove={hintMove}
          capturedPieces={capturedPiecesProp}
          disabled={!canMoveSide}
          isActive={isActive}
          quality={boardQuality}
          onSquareClick={handleSquareClick}
        />
      </div>

      {/* Bottom Player Strip + Material Advantage + Board Skins */}
      <div className="chess-clock-strip">
        <div className={`clock-pill ${activeTurn === (flipped ? "b" : "w") ? "is-turn" : ""}`}>
          <span>
            {profile.displayName} ({profile.chessElo} ELO)
            {capturedData.materialAdvantage !== 0 && (
              <em className="mat-lead"> {capturedData.materialAdvantage > 0 ? `+${capturedData.materialAdvantage}` : capturedData.materialAdvantage}</em>
            )}
          </span>
          {(mode === "play" || mode === "variants") && timePreset !== "untimed" && (
            <strong>{formatClock(flipped ? blackMs : whiteMs)}</strong>
          )}
          {mode === "pvp" && activePvp && pvpClock && (
            <strong title="Server clock — remaining time comes from the server.">{formatClock(flipped ? pvpClock.blackMs : pvpClock.whiteMs)}</strong>
          )}
        </div>
        <button type="button" className="btn-star-link" onClick={() => onOpenShop("chess_skin")}>
          <Sparkles size={13} aria-hidden="true" /> 3D Board Skins
        </button>
      </div>

      {/* Coach Blunder Guard Banner */}
      {coachAlert && (
        <div className="coach-alert-bar" role="status">
          <Crown size={14} aria-hidden="true" />
          <span>{coachAlert}</span>
        </div>
      )}

      {/* Recorded-game error: the AI session could not start / a move could
          not be recorded, so play is blocked rather than unrecorded. */}
      {aiError && (
        <div className="coach-alert-bar" role="alert">
          <span>Recorded game unavailable: {aiError}</span>
          <button type="button" className="btn-primary-sm" onClick={() => startBoard({ targetMode: "play", v: "standard", side: "w", resetPassPlay: false })}>
            Retry
          </button>
        </div>
      )}

      {/* Engine unavailable: worker error/timeout. Bot play pauses until
          the player retries; nothing hangs on "thinking" forever. */}
      {engineError && (
        <div className="coach-alert-bar" role="alert">
          <span>{engineError}</span>
          <button type="button" className="btn-primary-sm" onClick={retryEngine}>
            Retry Engine
          </button>
        </div>
      )}

      {/* Shop skin preview: the board is showing a skin the player has
          not equipped. Nothing is bought or equipped by previewing. */}
      {previewTheme && (
        <div className="coach-alert-bar" role="status">
          <span>Previewing {previewTheme.replace(/_/g, " ")} — not equipped yet.</span>
          <button type="button" className="btn-primary-sm" onClick={() => onOpenShop("chess_skin")}>
            Open Shop
          </button>
          <button type="button" className="btn-ghost-sm" onClick={() => onClearPreview?.()}>
            Clear Preview
          </button>
        </div>
      )}

      {/* Bot-while-waiting banner: the Quick Match table is still waiting
          while the player plays a bot game. */}
      {botWaitingMatchId && mode !== "pvp" && (
        <div className="coach-alert-bar" role="status">
          <Bot size={14} aria-hidden="true" />
          <span>Searching for a human opponent… playing a bot game while you wait. The bot game ends the moment a match is found.</span>
          <button type="button" className="btn-ghost-sm" onClick={() => setBotWaitingMatchId(null)}>
            Keep Playing Bot
          </button>
        </div>
      )}

      {/* Status + Reward + Puzzle Hint Strip */}
      <div className="chess-status-banner" role="status" aria-live="polite">
        <div className="status-main">
          {gameResult || activePvp?.status === "finished" ? (
            <Trophy size={16} className="text-gold" aria-hidden="true" />
          ) : (
            <span className={`live-pulse-dot ${thinking ? "is-thinking" : ""}`} aria-hidden="true" />
          )}
          <span>{statusText}</span>
        </div>
        {aiRewardBanner && <span className="reward-pill">{aiRewardBanner}</span>}
        {puzzleShowHintText && mode === "puzzles" && (
          <p className="puzzle-hint-note">{currentPuzzle.hint}</p>
        )}
      </div>

      {/* Post-Game Analysis (experimental): player-only accuracy plus the
          engine's preferred move for each blunder. Accuracy is estimated
          from this device's depth-2 club engine, not a master analysis. */}
      {gameResult && isLocalArenaMode && coachAnalyticsUnlocked && (
        <div className="review-strip" aria-label="Post-game analysis">
          <div className="review-controls">
            <span>Post-game analysis (experimental)</span>
            {accuracyPct !== null && <span className="accuracy-chip">Your accuracy {accuracyPct}%</span>}
          </div>
          {blunderReport === null ? (
            <span className="text-muted">Analysing blunders…</span>
          ) : blunderReport.length === 0 ? (
            <span className="text-muted">No blunders — clean game.</span>
          ) : (
            <ul className="analysis-list">
              {blunderReport.map((b) => (
                <li key={b.san}>
                  <strong>{b.san}</strong> lost {(b.cpLoss / 100).toFixed(1)} pawns — engine preferred <strong>{b.bestSan}</strong> instead.
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Post-Game Review & Move History Stepper */}
      {isLocalArenaMode && moveLog.length > 0 && (
        <div className="review-strip">
          <div className="review-controls">
            <button
              type="button"
              className="btn-icon-sm"
              aria-label="Previous move"
              onClick={() => setReviewIdx((idx) => (idx === null ? moveLog.length - 2 : Math.max(0, idx - 1)))}
              disabled={reviewIdx === 0}
            >
              <ChevronLeft size={15} />
            </button>
            <button
              type="button"
              className="btn-icon-sm"
              aria-label="Next move"
              onClick={() => setReviewIdx((idx) => (idx === null || idx >= moveLog.length - 1 ? null : idx + 1))}
              disabled={reviewIdx === null}
            >
              <ChevronRight size={15} />
            </button>
            <button type="button" className="btn-ghost-xs" onClick={() => setReviewIdx(null)} disabled={reviewIdx === null}>
              <Eye size={13} aria-hidden="true" /> Live
            </button>
            {coachAnalyticsUnlocked && accuracyPct !== null ? (
              <span className="accuracy-chip">Accuracy {accuracyPct}%</span>
            ) : (
              <button type="button" className="btn-ghost-xs" onClick={() => onOpenShop("feature")}>
                <Lock size={12} aria-hidden="true" /> Coach @ Lv.4 / VIP
              </button>
            )}
          </div>
          <div className="move-chip-rail no-scrollbar">
            {moveLog.map((m, idx) => (
              <button
                key={`${idx}-${m.uci}`}
                type="button"
                className={`move-chip ${reviewIdx === idx ? "is-active" : ""} ${coachAnalyticsUnlocked && m.quality ? `quality-${m.quality.toLowerCase()}` : ""}`}
                onClick={() => setReviewIdx(idx === moveLog.length - 1 ? null : idx)}
              >
                {idx % 2 === 0 ? `${Math.floor(idx / 2) + 1}. ` : ""}
                {m.san}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Public Online Matchmaking Lobby & Personal Duels */}
      {mode === "pvp" && (openLobby.length > 0 || pvpMatches.length > 0) && (
        <div className="pvp-list">
          {openLobby.length > 0 && (
            <>
              <div className="pvp-list-head">
                <span>Open Online Tables ({openLobby.length})</span>
                <button type="button" className="btn-ghost-xs" onClick={refreshPvpList}>
                  Refresh
                </button>
              </div>
              <div className="pvp-items">
                {openLobby.slice(0, 5).map((m) => (
                  <button
                    key={`lobby-${m.matchId}`}
                    type="button"
                    className="pvp-item"
                    onClick={() => void handleJoinLobbyMatch(m.matchId)}
                    disabled={pvpBusy}
                  >
                    <span>
                      Host: <strong>{m.whiteName}</strong> · {VARIANT_INFO[m.variant || "standard"].badge} ({m.timeControlSec ? `${Math.round(m.timeControlSec / 60)}m` : "Async"})
                    </span>
                    <small className="text-volt">Join as Black →</small>
                  </button>
                ))}
              </div>
            </>
          )}

          {pvpMatches.length > 0 && (
            <>
              <div className="pvp-list-head">
                <span>Your 1v1 Duels</span>
                {pvpInviteLink && (
                  <button type="button" className="btn-ghost-xs" onClick={() => shareInviteLink(pvpInviteLink)}>
                    <Copy size={12} aria-hidden="true" /> Copy Last Invite
                  </button>
                )}
              </div>
              <div className="pvp-items">
                {pvpMatches.slice(0, 5).map((m) => (
                  <button
                    key={m.matchId}
                    type="button"
                    className={`pvp-item ${activePvp?.matchId === m.matchId ? "is-selected" : ""}`}
                    onClick={() => {
                      setActivePvp(m);
                      setFlipped(m.blackId === profile.userId);
                    }}
                  >
                    <span>
                      {m.whiteName} vs {m.blackName}
                      {m.variant && m.variant !== "standard" ? ` · ${VARIANT_INFO[m.variant].badge}` : ""}
                    </span>
                    <small>
                      <Clock3 size={12} aria-hidden="true" /> {m.status === "finished" ? `Done (${m.winner})` : m.turn === "w" ? "White turn" : "Black turn"}
                    </small>
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      {/* Native Accessible Pawn Promotion Dialog */}
      <dialog
        ref={promoDialogRef}
        className="clash-dialog"
        aria-labelledby="promo-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          setPendingPromo(null);
        }}
      >
        <h2 id="promo-dialog-title">Promote Pawn</h2>
        <p>Select your promotion piece:</p>
        <div className="promo-grid">
          {(["q", "r", "b", "n"] as PieceSymbol[]).map((p) => (
            <button
              key={p}
              type="button"
              className="btn-primary-sm"
              onClick={() => {
                if (pendingPromo) void executePlayerMove(pendingPromo.from, pendingPromo.to, p);
              }}
            >
              {p === "q" ? "Queen" : p === "r" ? "Rook" : p === "b" ? "Bishop" : "Knight"}
            </button>
          ))}
        </div>
      </dialog>
    </section>
  );
}
