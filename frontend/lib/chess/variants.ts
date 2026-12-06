import type { Color, PieceSymbol, Square } from "chess.js";
import type { ChessVariant } from "@/lib/telegram";

export const INITIAL_STANDARD_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";
export const HORDE_START_FEN = "rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP w kq - 0 1";

export const VARIANT_INFO: Record<ChessVariant, { label: string; badge: string; ruleSummary: string }> = {
  standard: {
    label: "Standard Chess",
    badge: "Classic FIDE",
    ruleSummary: "Standard rules with tournament time controls & accuracy review.",
  },
  chess960: {
    label: "Chess960 (Fischer)",
    badge: "960 Setups",
    ruleSummary: "Randomized back ranks with legal Chess960 castling (g/c or onto rook).",
  },
  three_check: {
    label: "Three-Check",
    badge: "3 Checks Win",
    ruleSummary: "Deliver 3 checks to your opponent's King to win immediately.",
  },
  king_of_the_hill: {
    label: "King of the Hill",
    badge: "Control Center",
    ruleSummary: "March your King safely to d4, e4, d5, or e5 (or checkmate) to win.",
  },
  horde: {
    label: "Horde (36 Pawns)",
    badge: "Asymmetric",
    ruleSummary: "White commands a 36-pawn swarm; Black wins only by wiping every pawn.",
  },
  atomic: {
    label: "Atomic Blast",
    badge: "Explosive",
    ruleSummary: "Every capture explodes adjacent non-pawn pieces. Protect your King!",
  },
};

export interface BoardCell {
  color: Color;
  type: PieceSymbol;
}

export interface ParsedFenState {
  board: Array<Array<BoardCell | null>>;
  turn: Color;
  castling: string;
  ep: string;
  halfmove: number;
  fullmove: number;
}

export interface VariantMove {
  fromR: number;
  fromC: number;
  toR: number;
  toC: number;
  from: Square;
  to: Square;
  piece: PieceSymbol;
  promotion?: PieceSymbol;
  isCastle?: "k" | "q";
  castleRookFromC?: number;
  isEnPassant?: boolean;
  captured?: boolean;
  san: string;
  uci: string;
  nextState: ParsedFenState;
}

export interface VariantApplyResult {
  ok: boolean;
  error?: string;
  fen: string;
  san: string;
  uci: string;
  turn: Color;
  captured: boolean;
  inCheck: boolean;
  whiteChecks: number;
  blackChecks: number;
  isGameOver: boolean;
  winner: "w" | "b" | "draw" | "";
  endReason: string;
}

const FILES = "abcdefgh";

export function squareToRC(sq: string): { r: number; c: number } | null {
  if (!sq || sq.length !== 2) return null;
  const f = FILES.indexOf(sq[0]);
  const r = 8 - Number(sq[1]);
  if (f < 0 || f > 7 || !Number.isInteger(r) || r < 0 || r > 7) return null;
  return { r, c: f };
}

export function rcToSquare(r: number, c: number): Square {
  return `${FILES[c]}${8 - r}` as Square;
}

export function generateChess960Fen(seedIndex?: number): string {
  const idx =
    typeof seedIndex === "number" && Number.isInteger(seedIndex)
      ? ((seedIndex % 960) + 960) % 960
      : Math.floor(Math.random() * 960);
  const rank = Array(8).fill("");
  let rem = idx;
  const b1 = rem % 4;
  rem = Math.floor(rem / 4);
  rank[b1 * 2 + 1] = "b";
  const b2 = rem % 4;
  rem = Math.floor(rem / 4);
  rank[b2 * 2] = "b";

  const empty = () => rank.map((v, i) => (v === "" ? i : -1)).filter((i) => i >= 0);

  const qPos = rem % 6;
  rem = Math.floor(rem / 6);
  rank[empty()[qPos]] = "q";

  const knightPatterns = [
    [0, 1], [0, 2], [0, 3], [0, 4],
    [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4],
  ];
  const [n1, n2] = knightPatterns[rem % 10];
  const eAfterQ = empty();
  rank[eAfterQ[n1]] = "n";
  rank[eAfterQ[n2]] = "n";

  const rkr = empty();
  rank[rkr[0]] = "r";
  rank[rkr[1]] = "k";
  rank[rkr[2]] = "r";

  const blackBack = rank.join("");
  return `${blackBack}/pppppppp/8/8/8/8/PPPPPPPP/${blackBack.toUpperCase()} w KQkq - 0 1`;
}

export function initialFenForVariant(variant: ChessVariant, seed960?: number): string {
  if (variant === "horde") return HORDE_START_FEN;
  if (variant === "chess960") return generateChess960Fen(seed960);
  return INITIAL_STANDARD_FEN;
}

export function parseBoardFromFen(fen: string): ParsedFenState {
  const parts = String(fen || INITIAL_STANDARD_FEN).trim().split(/\s+/);
  const rows = (parts[0] || "").split("/");
  const board: Array<Array<BoardCell | null>> = Array.from({ length: 8 }, () => Array(8).fill(null));
  for (let r = 0; r < 8; r += 1) {
    let c = 0;
    const row = rows[r] || "8";
    for (const ch of row) {
      if (ch >= "1" && ch <= "8") {
        c += Number(ch);
      } else if (c < 8) {
        board[r][c] = {
          color: ch >= "A" && ch <= "Z" ? "w" : "b",
          type: ch.toLowerCase() as PieceSymbol,
        };
        c += 1;
      }
    }
  }
  return {
    board,
    turn: parts[1] === "b" ? "b" : "w",
    castling: parts[2] || "-",
    ep: parts[3] || "-",
    halfmove: Number.parseInt(parts[4] || "0", 10) || 0,
    fullmove: Number.parseInt(parts[5] || "1", 10) || 1,
  };
}

export function serializeFen(state: ParsedFenState): string {
  const rows: string[] = [];
  for (let r = 0; r < 8; r += 1) {
    let row = "";
    let empty = 0;
    for (let c = 0; c < 8; c += 1) {
      const p = state.board[r][c];
      if (!p) {
        empty += 1;
      } else {
        if (empty > 0) {
          row += String(empty);
          empty = 0;
        }
        row += p.color === "w" ? p.type.toUpperCase() : p.type;
      }
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }
  return `${rows.join("/")} ${state.turn} ${state.castling || "-"} ${state.ep || "-"} ${state.halfmove} ${state.fullmove}`;
}

export function findKingRC(board: Array<Array<BoardCell | null>>, color: Color): { r: number; c: number } | null {
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (p && p.color === color && p.type === "k") return { r, c };
    }
  }
  return null;
}

export function isSquareAttacked(
  board: Array<Array<BoardCell | null>>,
  targetR: number,
  targetC: number,
  byColor: Color
): boolean {
  const pawnDir = byColor === "w" ? 1 : -1;
  const pawnRow = targetR + pawnDir;
  if (pawnRow >= 0 && pawnRow < 8) {
    for (const dc of [-1, 1]) {
      const pc = targetC + dc;
      if (pc >= 0 && pc < 8) {
        const p = board[pawnRow][pc];
        if (p && p.color === byColor && p.type === "p") return true;
      }
    }
  }

  for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
    const nr = targetR + dr;
    const nc = targetC + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p && p.color === byColor && p.type === "n") return true;
    }
  }

  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const nr = targetR + dr;
      const nc = targetC + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr][nc];
        if (p && p.color === byColor && p.type === "k") return true;
      }
    }
  }

  for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === "r" || p.type === "q")) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  for (const [dr, dc] of [[-1, -1], [-1, 1], [1, -1], [1, 1]]) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === "b" || p.type === "q")) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function isInCheckVariant(board: Array<Array<BoardCell | null>>, color: Color, variant: ChessVariant): boolean {
  const k = findKingRC(board, color);
  if (!k) return false;
  if (variant === "atomic") {
    const ek = findKingRC(board, color === "w" ? "b" : "w");
    if (ek && Math.abs(ek.r - k.r) <= 1 && Math.abs(ek.c - k.c) <= 1) return false;
  }
  return isSquareAttacked(board, k.r, k.c, color === "w" ? "b" : "w");
}

function findCastlingRooks(board: Array<Array<BoardCell | null>>, color: Color, homeRow: number) {
  let kingC = -1;
  let leftC = -1;
  let rightC = -1;
  for (let c = 0; c < 8; c += 1) {
    const p = board[homeRow][c];
    if (p && p.color === color && p.type === "k") kingC = c;
  }
  if (kingC < 0) return { kingC: -1, leftC: -1, rightC: -1 };
  for (let c = 0; c < kingC; c += 1) {
    if (board[homeRow][c]?.color === color && board[homeRow][c]?.type === "r" && leftC < 0) leftC = c;
  }
  for (let c = 7; c > kingC; c -= 1) {
    if (board[homeRow][c]?.color === color && board[homeRow][c]?.type === "r" && rightC < 0) rightC = c;
  }
  return { kingC, leftC, rightC };
}

function cloneBoard(board: Array<Array<BoardCell | null>>): Array<Array<BoardCell | null>> {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function applyRawMove(
  state: ParsedFenState,
  fromR: number,
  fromC: number,
  toR: number,
  toC: number,
  variant: ChessVariant,
  extra: { promotion?: PieceSymbol; isCastle?: "k" | "q"; castleRookFromC?: number; isEnPassant?: boolean }
): { nextState: ParsedFenState; captured: boolean } {
  const board = cloneBoard(state.board);
  const piece = board[fromR][fromC]!;
  const capturedPiece = extra.isEnPassant ? board[fromR][toC] : board[toR][toC];

  board[fromR][fromC] = null;
  if (extra.isEnPassant) board[fromR][toC] = null;

  if (extra.isCastle) {
    const rookCol = typeof extra.castleRookFromC === "number" ? extra.castleRookFromC : extra.isCastle === "k" ? 7 : 0;
    const rookPiece = board[fromR][rookCol];
    board[fromR][rookCol] = null;
    board[fromR][extra.isCastle === "k" ? 6 : 2] = { ...piece };
    board[fromR][extra.isCastle === "k" ? 5 : 3] = rookPiece || { color: piece.color, type: "r" };
  } else {
    board[toR][toC] = extra.promotion ? { color: piece.color, type: extra.promotion } : { ...piece };
  }

  if (variant === "atomic" && capturedPiece) {
    board[toR][toC] = null;
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dr === 0 && dc === 0) continue;
        const nr = toR + dr;
        const nc = toC + dc;
        if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const adj = board[nr][nc];
          if (adj && adj.type !== "p") board[nr][nc] = null;
        }
      }
    }
  }

  let castling = state.castling === "-" ? "" : state.castling;
  const remRight = (ch: string) => {
    castling = castling.replace(ch, "");
  };
  if (piece.type === "k") {
    if (piece.color === "w") { remRight("K"); remRight("Q"); }
    else { remRight("k"); remRight("q"); }
  }
  if (piece.type === "r") {
    if (variant === "chess960") {
      const homeRow = piece.color === "w" ? 7 : 0;
      const { leftC, rightC } = findCastlingRooks(state.board, piece.color, homeRow);
      if (fromR === homeRow && fromC === rightC) remRight(piece.color === "w" ? "K" : "k");
      if (fromR === homeRow && fromC === leftC) remRight(piece.color === "w" ? "Q" : "q");
    } else {
      if (fromR === 7 && fromC === 7) remRight("K");
      if (fromR === 7 && fromC === 0) remRight("Q");
      if (fromR === 0 && fromC === 7) remRight("k");
      if (fromR === 0 && fromC === 0) remRight("q");
    }
  }
  if (capturedPiece && capturedPiece.type === "r") {
    const enemy = piece.color === "w" ? "b" : "w";
    if (variant === "chess960") {
      const homeRow = enemy === "w" ? 7 : 0;
      const { leftC, rightC } = findCastlingRooks(state.board, enemy, homeRow);
      if (toR === homeRow && toC === rightC) remRight(enemy === "w" ? "K" : "k");
      if (toR === homeRow && toC === leftC) remRight(enemy === "w" ? "Q" : "q");
    } else {
      if (toR === 7 && toC === 7) remRight("K");
      if (toR === 7 && toC === 0) remRight("Q");
      if (toR === 0 && toC === 7) remRight("k");
      if (toR === 0 && toC === 0) remRight("q");
    }
  }

  let ep = "-";
  const nextTurn: Color = state.turn === "w" ? "b" : "w";
  if (piece.type === "p" && Math.abs(toR - fromR) === 2) {
    ep = rcToSquare((fromR + toR) / 2, fromC);
  }

  return {
    nextState: {
      board,
      turn: nextTurn,
      castling: castling || "-",
      ep,
      halfmove: piece.type === "p" || capturedPiece ? 0 : state.halfmove + 1,
      fullmove: state.turn === "b" ? state.fullmove + 1 : state.fullmove,
    },
    captured: Boolean(capturedPiece),
  };
}

export function generateLegalVariantMoves(fenOrState: string | ParsedFenState, variant: ChessVariant): VariantMove[] {
  const state = typeof fenOrState === "string" ? parseBoardFromFen(fenOrState) : fenOrState;
  const color = state.turn;
  const enemy: Color = color === "w" ? "b" : "w";
  const rawList: Array<{
    fromR: number;
    fromC: number;
    toR: number;
    toC: number;
    piece: PieceSymbol;
    promotion?: PieceSymbol;
    isCastle?: "k" | "q";
    castleRookFromC?: number;
    isEnPassant?: boolean;
    captured: boolean;
    nextState: ParsedFenState;
  }> = [];

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = state.board[r][c];
      if (!p || p.color !== color) continue;

      const pushIfLegal = (
        toR: number,
        toC: number,
        extra: { promotion?: PieceSymbol; isCastle?: "k" | "q"; castleRookFromC?: number; isEnPassant?: boolean } = {}
      ) => {
        const { nextState, captured } = applyRawMove(state, r, c, toR, toC, variant, extra);
        if (variant === "atomic") {
          const hadMyKing = Boolean(findKingRC(state.board, color));
          const hasMyKing = Boolean(findKingRC(nextState.board, color));
          if (hadMyKing && !hasMyKing) return;
          const hasEnemyKing = Boolean(findKingRC(nextState.board, enemy));
          if (!hasEnemyKing || !isInCheckVariant(nextState.board, color, "atomic")) {
            rawList.push({ fromR: r, fromC: c, toR, toC, piece: p.type, ...extra, captured, nextState });
          }
          return;
        }
        if (!isInCheckVariant(nextState.board, color, variant)) {
          rawList.push({ fromR: r, fromC: c, toR, toC, piece: p.type, ...extra, captured, nextState });
        }
      };

      if (p.type === "p") {
        const dir = color === "w" ? -1 : 1;
        const startRows = variant === "horde" && color === "w" ? [6, 7] : [color === "w" ? 6 : 1];
        const promoRow = color === "w" ? 0 : 7;
        const f1 = r + dir;

        if (f1 >= 0 && f1 < 8 && !state.board[f1][c]) {
          if (f1 === promoRow) {
            for (const promo of ["q", "r", "b", "n"] as PieceSymbol[]) pushIfLegal(f1, c, { promotion: promo });
          } else {
            pushIfLegal(f1, c);
            const f2 = r + dir * 2;
            if (startRows.includes(r) && f2 >= 0 && f2 < 8 && !state.board[f2][c] && (r !== 7 || variant === "horde")) {
              pushIfLegal(f2, c);
            }
          }
        }

        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (nc < 0 || nc >= 8 || f1 < 0 || f1 >= 8) continue;
          const target = state.board[f1][nc];
          if (target && target.color === enemy) {
            if (f1 === promoRow) {
              for (const promo of ["q", "r", "b", "n"] as PieceSymbol[]) pushIfLegal(f1, nc, { promotion: promo });
            } else {
              pushIfLegal(f1, nc);
            }
          } else if (state.ep !== "-" && rcToSquare(f1, nc) === state.ep) {
            pushIfLegal(f1, nc, { isEnPassant: true });
          }
        }
      } else if (p.type === "n") {
        for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
            const target = state.board[nr][nc];
            if (!target || target.color === enemy) pushIfLegal(nr, nc);
          }
        }
      } else if (p.type === "k") {
        for (let dr = -1; dr <= 1; dr += 1) {
          for (let dc = -1; dc <= 1; dc += 1) {
            if (dr === 0 && dc === 0) continue;
            const nr = r + dr;
            const nc = c + dc;
            if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
              const target = state.board[nr][nc];
              if (!target || target.color === enemy) pushIfLegal(nr, nc);
            }
          }
        }
        const homeRow = color === "w" ? 7 : 0;
        const kSide = color === "w" ? "K" : "k";
        const qSide = color === "w" ? "Q" : "q";
        if (variant !== "chess960") {
          if (r === homeRow && c === 4 && !isInCheckVariant(state.board, color, variant)) {
            if (
              state.castling.includes(kSide) &&
              !state.board[homeRow][5] &&
              !state.board[homeRow][6] &&
              state.board[homeRow][7]?.type === "r" &&
              state.board[homeRow][7]?.color === color &&
              !isSquareAttacked(state.board, homeRow, 5, enemy) &&
              !isSquareAttacked(state.board, homeRow, 6, enemy)
            ) {
              pushIfLegal(homeRow, 6, { isCastle: "k", castleRookFromC: 7 });
            }
            if (
              state.castling.includes(qSide) &&
              !state.board[homeRow][3] &&
              !state.board[homeRow][2] &&
              !state.board[homeRow][1] &&
              state.board[homeRow][0]?.type === "r" &&
              state.board[homeRow][0]?.color === color &&
              !isSquareAttacked(state.board, homeRow, 3, enemy) &&
              !isSquareAttacked(state.board, homeRow, 2, enemy)
            ) {
              pushIfLegal(homeRow, 2, { isCastle: "q", castleRookFromC: 0 });
            }
          }
        } else if (r === homeRow && !isInCheckVariant(state.board, color, variant)) {
          const { leftC, rightC } = findCastlingRooks(state.board, color, homeRow);
          const canCastle960 = (rookC: number, kingDestC: number, rookDestC: number) => {
            if (rookC < 0) return false;
            const lo = Math.min(c, rookC, kingDestC, rookDestC);
            const hi = Math.max(c, rookC, kingDestC, rookDestC);
            for (let cc = lo; cc <= hi; cc += 1) {
              if (cc === c || cc === rookC) continue;
              if (state.board[homeRow][cc]) return false;
            }
            const step = kingDestC >= c ? 1 : -1;
            for (let cc = c; ; cc += step) {
              if (isSquareAttacked(state.board, homeRow, cc, enemy)) return false;
              if (cc === kingDestC) break;
            }
            return true;
          };
          if (state.castling.includes(kSide) && canCastle960(rightC, 6, 5)) {
            pushIfLegal(homeRow, c === 6 ? rightC : 6, { isCastle: "k", castleRookFromC: rightC });
          }
          if (state.castling.includes(qSide) && canCastle960(leftC, 2, 3)) {
            pushIfLegal(homeRow, c === 2 ? leftC : 2, { isCastle: "q", castleRookFromC: leftC });
          }
        }
      } else {
        const dirs: Array<[number, number]> = [];
        if (p.type === "b" || p.type === "q") dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
        if (p.type === "r" || p.type === "q") dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
        for (const [dr, dc] of dirs) {
          let nr = r + dr;
          let nc = c + dc;
          while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
            const target = state.board[nr][nc];
            if (!target) {
              pushIfLegal(nr, nc);
            } else {
              if (target.color === enemy) pushIfLegal(nr, nc);
              break;
            }
            nr += dr;
            nc += dc;
          }
        }
      }
    }
  }

  return rawList.map((m) => {
    const from = rcToSquare(m.fromR, m.fromC);
    const to = rcToSquare(m.toR, m.toC);
    const promo = m.promotion ? `=${m.promotion.toUpperCase()}` : "";
    let san = "";
    if (m.isCastle === "k") san = "O-O";
    else if (m.isCastle === "q") san = "O-O-O";
    else if (m.piece === "p") san = `${m.captured ? `${FILES[m.fromC]}x` : ""}${to}${promo}`;
    else {
      const same = rawList.filter(
        (o) => o.piece === m.piece && o.toR === m.toR && o.toC === m.toC && (o.fromR !== m.fromR || o.fromC !== m.fromC)
      );
      let dis = "";
      if (same.length > 0) {
        if (!same.some((o) => o.fromC === m.fromC)) dis = FILES[m.fromC];
        else if (!same.some((o) => o.fromR === m.fromR)) dis = String(8 - m.fromR);
        else dis = from;
      }
      san = `${m.piece.toUpperCase()}${dis}${m.captured ? "x" : ""}${to}${promo}`;
    }
    return {
      ...m,
      from,
      to,
      uci: `${from}${to}${m.promotion ?? ""}`,
      san,
    };
  });
}

function countColorPieces(board: Array<Array<BoardCell | null>>, color: Color): number {
  let n = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (board[r][c]?.color === color) n += 1;
    }
  }
  return n;
}

export function applyVariantMove(
  fen: string,
  move: { from: string; to: string; promotion?: PieceSymbol },
  variant: ChessVariant,
  checks: { whiteChecks: number; blackChecks: number },
  historyFens: string[] = []
): VariantApplyResult {
  const fromRC = squareToRC(move.from);
  const toRC = squareToRC(move.to);
  if (!fromRC || !toRC) {
    return { ok: false, error: "Invalid square", fen, san: "", uci: "", turn: "w", captured: false, inCheck: false, ...checks, isGameOver: false, winner: "", endReason: "" };
  }

  const state = parseBoardFromFen(fen);
  const legal = generateLegalVariantMoves(state, variant);
  const match = legal.find(
    (m) =>
      m.fromR === fromRC.r &&
      m.fromC === fromRC.c &&
      m.toR === toRC.r &&
      m.toC === toRC.c &&
      (m.promotion || undefined) === move.promotion
  );
  if (!match) {
    return { ok: false, error: "Illegal move", fen, san: "", uci: "", turn: state.turn, captured: false, inCheck: false, ...checks, isGameOver: false, winner: "", endReason: "" };
  }

  const nextFen = serializeFen(match.nextState);
  const oppColor = match.nextState.turn;
  const oppInCheck = isInCheckVariant(match.nextState.board, oppColor, variant);
  let whiteChecks = checks.whiteChecks;
  let blackChecks = checks.blackChecks;
  if (oppInCheck) {
    if (state.turn === "w") whiteChecks += 1;
    else blackChecks += 1;
  }

  const oppLegal = generateLegalVariantMoves(match.nextState, variant);
  const checkSuffix = oppInCheck ? (oppLegal.length === 0 ? "#" : "+") : "";
  const san = `${match.san}${checkSuffix}`;

  let isGameOver = false;
  let winner: "w" | "b" | "draw" | "" = "";
  let endReason = "";

  if (variant === "atomic" && !findKingRC(match.nextState.board, oppColor)) {
    isGameOver = true;
    winner = state.turn;
    endReason = "atomic_blast";
  } else if (variant === "horde" && state.turn === "b" && countColorPieces(match.nextState.board, "w") === 0) {
    isGameOver = true;
    winner = "b";
    endReason = "horde_eliminated";
  } else if (variant === "king_of_the_hill" && match.piece === "k" && (match.toR === 3 || match.toR === 4) && (match.toC === 3 || match.toC === 4)) {
    isGameOver = true;
    winner = state.turn;
    endReason = "king_of_the_hill";
  } else if (variant === "three_check" && (whiteChecks >= 3 || blackChecks >= 3)) {
    isGameOver = true;
    winner = whiteChecks >= 3 ? "w" : "b";
    endReason = "three_check";
  } else if (oppLegal.length === 0) {
    isGameOver = true;
    if (variant === "horde" && oppColor === "w") {
      winner = "b";
      endReason = "horde_stalemate";
    } else if (oppInCheck) {
      winner = state.turn;
      endReason = "checkmate";
    } else {
      winner = "draw";
      endReason = "stalemate";
    }
  } else if (match.nextState.halfmove >= 100) {
    isGameOver = true;
    winner = "draw";
    endReason = "fifty_moves";
  } else {
    const key = nextFen.split(" ").slice(0, 4).join(" ");
    let repeats = 1;
    for (const h of historyFens) {
      if (h.split(" ").slice(0, 4).join(" ") === key) repeats += 1;
    }
    if (repeats >= 3) {
      isGameOver = true;
      winner = "draw";
      endReason = "threefold_repetition";
    }
  }

  return {
    ok: true,
    fen: nextFen,
    san,
    uci: match.uci,
    turn: oppColor,
    captured: Boolean(match.captured),
    inCheck: oppInCheck,
    whiteChecks,
    blackChecks,
    isGameOver,
    winner,
    endReason,
  };
}

export function computeCapturedDiff(
  fen: string,
  startFen = INITIAL_STANDARD_FEN
): { capturedWhite: PieceSymbol[]; capturedBlack: PieceSymbol[]; materialAdvantage: number } {
  const countFen = (f: string) => {
    const parsed = parseBoardFromFen(f);
    const counts = {
      w: { q: 0, r: 0, b: 0, n: 0, p: 0, k: 0 },
      b: { q: 0, r: 0, b: 0, n: 0, p: 0, k: 0 },
    };
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const cell = parsed.board[r][c];
        if (cell) counts[cell.color][cell.type] += 1;
      }
    }
    return counts;
  };

  const base = countFen(startFen);
  const cur = countFen(fen);
  const order: PieceSymbol[] = ["q", "r", "b", "n", "p"];
  const vals: Record<PieceSymbol, number> = { q: 9, r: 5, b: 3, n: 3, p: 1, k: 0 };

  const capturedWhite: PieceSymbol[] = [];
  const capturedBlack: PieceSymbol[] = [];
  let wMat = 0;
  let bMat = 0;

  for (const t of order) {
    wMat += cur.w[t] * vals[t];
    bMat += cur.b[t] * vals[t];
    const diffW = Math.max(0, base.w[t] - cur.w[t]);
    const diffB = Math.max(0, base.b[t] - cur.b[t]);
    for (let i = 0; i < diffW; i += 1) capturedWhite.push(t);
    for (let i = 0; i < diffB; i += 1) capturedBlack.push(t);
  }

  return { capturedWhite, capturedBlack, materialAdvantage: wMat - bMat };
}
