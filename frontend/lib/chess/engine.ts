import { Chess, type Move, type PieceSymbol } from "chess.js";
import type { ChessVariant } from "@/lib/telegram";
import {
  applyVariantMove,
  findKingRC,
  generateLegalVariantMoves,
  parseBoardFromFen,
  type ParsedFenState,
} from "./variants";

export type AiTier = "rookie" | "club" | "tactician" | "master" | "grandmaster";

export interface EngineAnalysis {
  bestMoveUci: string;
  bestMoveSan: string;
  evalCp: number; // From White's perspective (+ means White advantage)
  mateIn?: number; // Positive = White mates in N, Negative = Black mates in N
  depthReached: number;
  nodes: number;
  bookHit?: boolean;
}

const PIECE_VALUES: Record<PieceSymbol, number> = {
  p: 100,
  n: 320,
  b: 335,
  r: 500,
  q: 900,
  k: 20000,
};

const PAWN_PST = [
  0, 0, 0, 0, 0, 0, 0, 0,
  50, 50, 50, 50, 50, 50, 50, 50,
  12, 14, 22, 32, 32, 22, 14, 12,
  5, 6, 14, 28, 28, 14, 6, 5,
  0, 0, 4, 24, 24, 4, 0, 0,
  5, -4, -10, 0, 0, -10, -4, 5,
  5, 10, 10, -22, -22, 10, 10, 5,
  0, 0, 0, 0, 0, 0, 0, 0,
];

const KNIGHT_PST = [
  -50, -40, -30, -30, -30, -30, -40, -50,
  -40, -20, 0, 2, 2, 0, -20, -40,
  -30, 4, 14, 18, 18, 14, 4, -30,
  -30, 6, 18, 24, 24, 18, 6, -30,
  -30, 4, 18, 24, 24, 18, 4, -30,
  -30, 6, 12, 16, 16, 12, 6, -30,
  -40, -20, 0, 6, 6, 0, -20, -40,
  -50, -40, -30, -30, -30, -30, -40, -50,
];

const BISHOP_PST = [
  -20, -10, -10, -10, -10, -10, -10, -20,
  -10, 4, 0, 0, 0, 0, 4, -10,
  -10, 10, 10, 12, 12, 10, 10, -10,
  -10, 2, 10, 14, 14, 10, 2, -10,
  -10, 6, 6, 14, 14, 6, 6, -10,
  -10, 4, 8, 8, 8, 8, 4, -10,
  -10, 10, 0, 0, 0, 0, 10, -10,
  -20, -10, -10, -10, -10, -10, -10, -20,
];

const ROOK_PST = [
  0, 0, 4, 8, 8, 4, 0, 0,
  10, 16, 16, 16, 16, 16, 16, 10,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  -5, 0, 0, 0, 0, 0, 0, -5,
  0, 0, 2, 8, 8, 6, 0, 0,
];

const QUEEN_PST = [
  -20, -10, -10, -5, -5, -10, -10, -20,
  -10, 0, 0, 0, 0, 0, 0, -10,
  -10, 0, 6, 6, 6, 6, 0, -10,
  -5, 0, 6, 8, 8, 6, 0, -5,
  0, 0, 6, 8, 8, 6, 0, -5,
  -10, 5, 6, 6, 6, 6, 0, -10,
  -10, 0, 5, 0, 0, 0, 0, -10,
  -20, -10, -10, -5, -5, -10, -10, -20,
];

const KING_MID_PST = [
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -30, -40, -40, -50, -50, -40, -40, -30,
  -20, -30, -30, -40, -40, -30, -30, -20,
  -10, -20, -20, -20, -20, -20, -20, -10,
  20, 20, 0, 0, 0, 0, 20, 20,
  20, 32, 10, 0, 0, 10, 32, 20,
];

const KING_END_PST = [
  -50, -40, -30, -20, -20, -30, -40, -50,
  -30, -20, -10, 0, 0, -10, -20, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 30, 40, 40, 30, -10, -30,
  -30, -10, 20, 30, 30, 20, -10, -30,
  -30, -30, 0, 0, 0, 0, -30, -30,
  -50, -30, -30, -30, -30, -30, -30, -50,
];

const OPENING_BOOK: Record<string, string[]> = {
  "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq": ["e2e4", "d2d4", "c2c4", "g1f3"],
  "rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq": ["c7c5", "e7e5", "e7e6", "c7c6"],
  "rnbqkbnr/pppppppp/8/8/3P4/8/PPP1PPPP/RNBQKBNR b KQkq": ["d7d5", "g8f6", "e7e6"],
  "rnbqkbnr/pp1ppppp/8/2p5/4P3/8/PPPP1PPP/RNBQKBNR w KQkq": ["g1f3", "c2c3", "b1c3"],
  "rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq": ["g1f3", "f1c4"],
  "rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq": ["b8c6", "g8f6"],
  "r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq": ["f1b5", "f1c4", "d2d4"],
  "r1bqkbnr/pppp1ppp/2n5/1B2p3/4P3/5N2/PPPP1PPP/RNBQK2R b KQkq": ["a7a6", "g8f6"],
  "r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/5N2/PPPP1PPP/RNBQK2R b KQkq": ["f8c5", "g8f6"],
  "rnbqkbnr/ppp1pppp/8/3p4/3P4/8/PPP1PPPP/RNBQKBNR w KQkq": ["c2c4", "g1f3", "c1f4"],
  "rnbqkbnr/ppp1pppp/8/3p4/2PP4/8/PP2PPPP/RNBQKBNR b KQkq": ["e7e6", "c7c6", "d5c4"],
  "rnbqkb1r/pppppppp/5n2/8/3P4/8/PPP1PPPP/RNBQKBNR w KQkq": ["c2c4", "g1f3", "c1f4"],
  "rnbqkb1r/pppppppp/5n2/8/2PP4/8/PP2PPPP/RNBQKBNR b KQkq": ["g7g6", "e7e6", "c7c5"],
};

function bookKey(fen: string): string {
  const parts = fen.split(" ");
  return `${parts[0]} ${parts[1]} ${parts[2]}`;
}

export function evaluateStatic(game: Chess): number {
  if (game.isCheckmate()) {
    return game.turn() === "w" ? -99000 : 99000;
  }
  if (game.isDraw()) return 0;

  const board = game.board();
  let nonPawnMaterial = 0;
  let wBishops = 0;
  let bBishops = 0;

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (!p || p.type === "k" || p.type === "p") continue;
      nonPawnMaterial += PIECE_VALUES[p.type];
      if (p.type === "b") {
        if (p.color === "w") wBishops += 1;
        else bBishops += 1;
      }
    }
  }

  const isEndgame = nonPawnMaterial <= 2600;
  let score = 0;
  if (wBishops >= 2) score += 30;
  if (bBishops >= 2) score -= 30;

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (!p) continue;
      const isWhite = p.color === "w";
      const sign = isWhite ? 1 : -1;
      const idx = isWhite ? r * 8 + c : (7 - r) * 8 + c;

      let pst = 0;
      if (p.type === "p") pst = PAWN_PST[idx];
      else if (p.type === "n") pst = KNIGHT_PST[idx];
      else if (p.type === "b") pst = BISHOP_PST[idx];
      else if (p.type === "r") pst = ROOK_PST[idx];
      else if (p.type === "q") pst = QUEEN_PST[idx];
      else if (p.type === "k") pst = isEndgame ? KING_END_PST[idx] : KING_MID_PST[idx];

      score += sign * (PIECE_VALUES[p.type] + pst);
    }
  }

  score += game.turn() === "w" ? 10 : -10;
  return score;
}

function evaluateVariantState(
  state: ParsedFenState,
  variant: ChessVariant,
  checks: { whiteChecks: number; blackChecks: number }
): number {
  let score = 0;
  let nonPawn = 0;

  if (variant === "three_check") {
    score += (checks.whiteChecks - checks.blackChecks) * 240;
  }

  const wKing = findKingRC(state.board, "w");
  const bKing = findKingRC(state.board, "b");
  if (variant === "atomic") {
    if (!bKing) return 99000;
    if (!wKing) return -99000;
  }

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = state.board[r][c];
      if (!p) continue;
      if (p.type !== "k" && p.type !== "p") nonPawn += PIECE_VALUES[p.type];
    }
  }
  const isEndgame = nonPawn <= 2600;

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = state.board[r][c];
      if (!p) continue;
      const isWhite = p.color === "w";
      const sign = isWhite ? 1 : -1;
      const idx = isWhite ? r * 8 + c : (7 - r) * 8 + c;
      let pst = 0;
      if (p.type === "p") pst = PAWN_PST[idx];
      else if (p.type === "n") pst = KNIGHT_PST[idx];
      else if (p.type === "b") pst = BISHOP_PST[idx];
      else if (p.type === "r") pst = ROOK_PST[idx];
      else if (p.type === "q") pst = QUEEN_PST[idx];
      else if (p.type === "k") {
        pst = isEndgame || variant === "king_of_the_hill" ? KING_END_PST[idx] : KING_MID_PST[idx];
        if (variant === "king_of_the_hill") {
          const distCenter = Math.abs(r - 3.5) + Math.abs(c - 3.5);
          pst += Math.round((7 - distCenter) * 42);
        }
      }
      score += sign * (PIECE_VALUES[p.type] + pst);
    }
  }

  score += state.turn === "w" ? 10 : -10;
  return score;
}

function scoreMoveOrder(move: Move, ttBestUci?: string, killerUci?: string): number {
  const uci = `${move.from}${move.to}${move.promotion ?? ""}`;
  if (ttBestUci && uci === ttBestUci) return 1_000_000;
  if (move.captured) return 100_000 + PIECE_VALUES[move.captured] * 10 - PIECE_VALUES[move.piece];
  if (move.promotion) return 90_000 + PIECE_VALUES[move.promotion];
  if (killerUci && uci === killerUci) return 50_000;
  if (move.san.endsWith("+") || move.san.endsWith("#")) return 20_000;
  if (move.san === "O-O" || move.san === "O-O-O") return 15_000;
  return 0;
}

interface SearchContext {
  nodes: number;
  deadline: number;
  aborted: boolean;
  tt: Map<string, { depth: number; score: number; flag: "exact" | "lower" | "upper"; bestUci: string }>;
  killers: Map<number, string>;
  // History heuristic: quiet moves that caused cutoffs, scored by depth^2.
  // Cheap, safe strength gain — ordering only, never changes legality.
  history: Map<string, number>;
}

function ttKey(game: Chess): string {
  const parts = game.fen().split(" ");
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
}

function quiescence(game: Chess, alpha: number, beta: number, maximizing: boolean, qDepth: number, ctx: SearchContext): number {
  ctx.nodes += 1;
  if ((ctx.nodes & 255) === 0 && performance.now() > ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }

  const standPat = evaluateStatic(game);
  if (qDepth <= 0 || game.isGameOver()) return standPat;

  if (maximizing) {
    if (standPat >= beta) return beta;
    if (alpha < standPat) alpha = standPat;
    const captures = game
      .moves({ verbose: true })
      .filter((m) => m.captured || m.promotion)
      .sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));

    for (const move of captures) {
      game.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
      const score = quiescence(game, alpha, beta, false, qDepth - 1, ctx);
      game.undo();
      if (ctx.aborted) return 0;
      if (score >= beta) return beta;
      if (score > alpha) alpha = score;
    }
    return alpha;
  } else {
    if (standPat <= alpha) return alpha;
    if (beta > standPat) beta = standPat;
    const captures = game
      .moves({ verbose: true })
      .filter((m) => m.captured || m.promotion)
      .sort((a, b) => scoreMoveOrder(b) - scoreMoveOrder(a));

    for (const move of captures) {
      game.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
      const score = quiescence(game, alpha, beta, true, qDepth - 1, ctx);
      game.undo();
      if (ctx.aborted) return 0;
      if (score <= alpha) return alpha;
      if (score < beta) beta = score;
    }
    return beta;
  }
}

function alphaBeta(
  game: Chess,
  depth: number,
  ply: number,
  alpha: number,
  beta: number,
  useQuiescence: boolean,
  ctx: SearchContext
): number {
  ctx.nodes += 1;
  if ((ctx.nodes & 255) === 0 && performance.now() > ctx.deadline) {
    ctx.aborted = true;
    return 0;
  }

  if (game.isCheckmate()) return game.turn() === "w" ? -99000 + ply : 99000 - ply;
  if (game.isDraw()) return 0;
  if (depth <= 0) {
    // Check extension: searching one ply deeper when in check avoids
    // horizon blunders on forced lines. Capped by the caller's depth.
    if (game.inCheck()) {
      return alphaBeta(game, 1, ply, alpha, beta, useQuiescence, ctx);
    }
    return useQuiescence ? quiescence(game, alpha, beta, game.turn() === "w", 4, ctx) : evaluateStatic(game);
  }

  const key = ttKey(game);
  const cached = ctx.tt.get(key);
  if (cached && cached.depth >= depth) {
    if (cached.flag === "exact") return cached.score;
    if (cached.flag === "lower" && cached.score > alpha) alpha = cached.score;
    else if (cached.flag === "upper" && cached.score < beta) beta = cached.score;
    if (alpha >= beta) return cached.score;
  }

  const maximizing = game.turn() === "w";
  const killerUci = ctx.killers.get(ply);
  const hist = (m: Move) => ctx.history.get(`${m.from}${m.to}${m.promotion ?? ""}`) ?? 0;
  const moves = game
    .moves({ verbose: true })
    .sort((a, b) => scoreMoveOrder(b, cached?.bestUci, killerUci) + hist(b) - (scoreMoveOrder(a, cached?.bestUci, killerUci) + hist(a)));

  const origAlpha = alpha;
  const origBeta = beta;
  let bestMoveUci = "";
  let bestScore = maximizing ? -Infinity : Infinity;

  for (const move of moves) {
    game.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
    const score = alphaBeta(game, depth - 1, ply + 1, alpha, beta, useQuiescence, ctx);
    game.undo();
    if (ctx.aborted) return 0;

    const uci = `${move.from}${move.to}${move.promotion ?? ""}`;
    if (maximizing) {
      if (score > bestScore) { bestScore = score; bestMoveUci = uci; }
      if (bestScore > alpha) alpha = bestScore;
    } else {
      if (score < bestScore) { bestScore = score; bestMoveUci = uci; }
      if (bestScore < beta) beta = bestScore;
    }
    if (beta <= alpha) {
      if (!move.captured) {
        ctx.killers.set(ply, uci);
        ctx.history.set(uci, (ctx.history.get(uci) ?? 0) + depth * depth);
      }
      break;
    }
  }

  const flag: "exact" | "lower" | "upper" =
    bestScore <= origAlpha ? "upper" : bestScore >= origBeta ? "lower" : "exact";
  if (ctx.tt.size < 25_000) ctx.tt.set(key, { depth, score: bestScore, flag, bestUci: bestMoveUci });
  return bestScore;
}

// Per-tier search budgets, exported so the UI can size engine timeouts
// (2x budget) and cap the main-thread fallback. Budgets are the same
// values TIER_CONFIG uses for its search deadlines.
export const ENGINE_TIER_BUDGET_MS: Record<AiTier, number> = {
  rookie: 80,
  club: 180,
  tactician: 320,
  master: 520,
  grandmaster: 800,
};

const TIER_CONFIG: Record<AiTier, { maxDepth: number; budgetMs: number; quiescence: boolean; useBook: boolean; noiseCp: number }> = {
  rookie: { maxDepth: 1, budgetMs: 80, quiescence: false, useBook: false, noiseCp: 95 },
  club: { maxDepth: 2, budgetMs: 180, quiescence: true, useBook: false, noiseCp: 35 },
  tactician: { maxDepth: 3, budgetMs: 320, quiescence: true, useBook: true, noiseCp: 10 },
  master: { maxDepth: 4, budgetMs: 520, quiescence: true, useBook: true, noiseCp: 0 },
  grandmaster: { maxDepth: 5, budgetMs: 800, quiescence: true, useBook: true, noiseCp: 0 },
};

// Honest strength calibration — DO NOT claim GM/Stockfish strength.
// This is a hand-written alpha-beta engine, not Stockfish. The ranges
// below are approximate club-play estimates derived from the search
// parameters, not measured FIDE Elo: depth-1 with +/-95cp blunder noise
// plays like a casual beginner, depth-5 with no noise plays like a strong
// club player. No tier is a grandmaster (a real GM is ~2500+; depth-5
// alpha-beta on a phone-class CPU is nowhere near that). BOT_ROSTER in
// lib/progression.ts must use TIER_STRENGTH_LABELS, never a bare Elo.
export const TIER_STRENGTH_LABELS: Record<AiTier, { label: string; approxEloRange: string; method: string }> = {
  rookie: { label: "Beginner", approxEloRange: "≈700–900", method: "depth 1, no quiescence, ±95cp noise" },
  club: { label: "Club", approxEloRange: "≈1000–1200", method: "depth 2, quiescence, ±35cp noise" },
  tactician: { label: "Strong club", approxEloRange: "≈1300–1500", method: "depth 3, book, ±10cp noise" },
  master: { label: "Expert club", approxEloRange: "≈1600–1800", method: "depth 4, book, no noise" },
  grandmaster: { label: "Top club", approxEloRange: "≈1800–2000", method: "depth 5, book, no noise — NOT a grandmaster" },
};

function analyzeVariantPosition(
  fen: string,
  tier: AiTier,
  variant: ChessVariant,
  checks: { whiteChecks: number; blackChecks: number }
): EngineAnalysis | null {
  const cfg = TIER_CONFIG[tier];
  const state = parseBoardFromFen(fen);
  const legal = generateLegalVariantMoves(state, variant);
  if (!legal.length) return null;

  const deadline = performance.now() + Math.min(450, cfg.budgetMs);
  let nodes = 0;

  const searchVar = (
    curFen: string,
    curChecks: { whiteChecks: number; blackChecks: number },
    depth: number,
    ply: number,
    alpha: number,
    beta: number
  ): number => {
    nodes += 1;
    const curState = parseBoardFromFen(curFen);
    if (depth <= 0 || ((nodes & 127) === 0 && performance.now() > deadline)) {
      return evaluateVariantState(curState, variant, curChecks);
    }
    const moves = generateLegalVariantMoves(curState, variant)
      .sort((a, b) => (b.captured ? 1 : 0) - (a.captured ? 1 : 0))
      .slice(0, 28);
    if (!moves.length) {
      return evaluateVariantState(curState, variant, curChecks);
    }

    const maximizing = curState.turn === "w";
    let best = maximizing ? -Infinity : Infinity;
    for (const m of moves) {
      const res = applyVariantMove(curFen, { from: m.from, to: m.to, promotion: m.promotion }, variant, curChecks);
      if (!res.ok) continue;
      let sc = 0;
      if (res.isGameOver) {
        sc = res.winner === "w" ? 99000 - ply : res.winner === "b" ? -99000 + ply : 0;
      } else {
        sc = searchVar(res.fen, { whiteChecks: res.whiteChecks, blackChecks: res.blackChecks }, depth - 1, ply + 1, alpha, beta);
      }
      if (maximizing) {
        if (sc > best) best = sc;
        alpha = Math.max(alpha, best);
      } else {
        if (sc < best) best = sc;
        beta = Math.min(beta, best);
      }
      if (beta <= alpha) break;
    }
    return best;
  };

  const depth = Math.min(2, cfg.maxDepth);
  const maximizing = state.turn === "w";
  let bestMove = legal[0];
  let bestScore = maximizing ? -Infinity : Infinity;
  const scored: Array<{ move: typeof legal[0]; score: number }> = [];

  for (const m of legal) {
    const res = applyVariantMove(fen, { from: m.from, to: m.to, promotion: m.promotion }, variant, checks);
    if (!res.ok) continue;
    const score = res.isGameOver
      ? res.winner === "w" ? 99000 : res.winner === "b" ? -99000 : 0
      : searchVar(res.fen, { whiteChecks: res.whiteChecks, blackChecks: res.blackChecks }, depth - 1, 1, -Infinity, Infinity);
    scored.push({ move: m, score });
    if (maximizing ? score > bestScore : score < bestScore) {
      bestScore = score;
      bestMove = m;
    }
    if (Math.abs(bestScore) >= 98000) break;
  }

  if (cfg.noiseCp > 0 && scored.length > 1) {
    const near = scored.filter((c) => Math.abs(c.score - bestScore) <= cfg.noiseCp);
    if (near.length > 0) {
      const picked = near[Math.floor(Math.random() * near.length)];
      bestMove = picked.move;
      bestScore = picked.score;
    }
  }

  return {
    bestMoveUci: bestMove.uci,
    bestMoveSan: bestMove.san,
    evalCp: bestScore,
    depthReached: depth,
    nodes,
  };
}

export function analyzePosition(
  fen: string,
  tier: AiTier = "tactician",
  variant: ChessVariant = "standard",
  checks: { whiteChecks: number; blackChecks: number } = { whiteChecks: 0, blackChecks: 0 }
): EngineAnalysis | null {
  if (variant !== "standard") {
    return analyzeVariantPosition(fen, tier, variant, checks);
  }

  const game = new Chess(fen);
  const legal = game.moves({ verbose: true });
  if (!legal.length) return null;

  const cfg = TIER_CONFIG[tier];
  const evalNow = evaluateStatic(game);

  if (cfg.useBook) {
    const bookMoves = OPENING_BOOK[bookKey(fen)];
    if (bookMoves?.length) {
      const choiceUci = bookMoves[Math.floor(Math.random() * bookMoves.length)];
      const match = legal.find((m) => `${m.from}${m.to}${m.promotion ?? ""}` === choiceUci);
      if (match) {
        return {
          bestMoveUci: choiceUci,
          bestMoveSan: match.san,
          evalCp: evalNow,
          depthReached: 0,
          nodes: 1,
          bookHit: true,
        };
      }
    }
  }

  const ctx: SearchContext = {
    nodes: 0,
    deadline: performance.now() + cfg.budgetMs,
    aborted: false,
    tt: new Map(),
    killers: new Map(),
    history: new Map(),
  };

  const maximizing = game.turn() === "w";
  let bestOverallMove = legal[0];
  let bestOverallScore = maximizing ? -Infinity : Infinity;
  let depthReached = 1;

  for (let d = 1; d <= cfg.maxDepth; d += 1) {
    let iterBestMove = legal[0];
    let iterBestScore = maximizing ? -Infinity : Infinity;
    let alpha = -Infinity;
    let beta = Infinity;

    const ordered = [...legal].sort((a, b) => {
      const aUci = `${a.from}${a.to}${a.promotion ?? ""}`;
      const bUci = `${b.from}${b.to}${b.promotion ?? ""}`;
      const prevBest = `${bestOverallMove.from}${bestOverallMove.to}${bestOverallMove.promotion ?? ""}`;
      return scoreMoveOrder(b, prevBest) - scoreMoveOrder(a, prevBest) || (aUci === prevBest ? -1 : bUci === prevBest ? 1 : 0);
    });

    const scoredCandidates: Array<{ move: Move; score: number }> = [];

    for (const move of ordered) {
      game.move({ from: move.from, to: move.to, ...(move.promotion ? { promotion: move.promotion } : {}) });
      const score = alphaBeta(game, d - 1, 1, alpha, beta, cfg.quiescence, ctx);
      game.undo();
      if (ctx.aborted) break;

      scoredCandidates.push({ move, score });

      if (maximizing) {
        if (score > iterBestScore) { iterBestScore = score; iterBestMove = move; }
        alpha = Math.max(alpha, iterBestScore);
      } else {
        if (score < iterBestScore) { iterBestScore = score; iterBestMove = move; }
        beta = Math.min(beta, iterBestScore);
      }
    }

    if (ctx.aborted) break;

    bestOverallMove = iterBestMove;
    bestOverallScore = iterBestScore;
    depthReached = d;

    if (cfg.noiseCp > 0 && d === cfg.maxDepth && scoredCandidates.length > 1) {
      const nearBest = scoredCandidates.filter((c) => Math.abs(c.score - iterBestScore) <= cfg.noiseCp);
      if (nearBest.length > 0) {
        const picked = nearBest[Math.floor(Math.random() * nearBest.length)];
        bestOverallMove = picked.move;
        bestOverallScore = picked.score;
      }
    }

    if (Math.abs(bestOverallScore) > 90000) break;
  }

  let mateIn: number | undefined;
  if (Math.abs(bestOverallScore) > 90000) {
    const plies = 99000 - Math.abs(bestOverallScore);
    const fullMoves = Math.max(1, Math.ceil(plies / 2));
    mateIn = bestOverallScore > 0 ? fullMoves : -fullMoves;
  }

  return {
    bestMoveUci: `${bestOverallMove.from}${bestOverallMove.to}${bestOverallMove.promotion ?? ""}`,
    bestMoveSan: bestOverallMove.san,
    evalCp: bestOverallScore,
    mateIn,
    depthReached,
    nodes: ctx.nodes,
  };
}

export type MoveQuality = "Best" | "Good" | "Inaccuracy" | "Mistake" | "Blunder";

export function classifyMoveDelta(cpLoss: number): MoveQuality {
  if (cpLoss <= 20) return "Best";
  if (cpLoss <= 60) return "Good";
  if (cpLoss <= 130) return "Inaccuracy";
  if (cpLoss <= 260) return "Mistake";
  return "Blunder";
}
