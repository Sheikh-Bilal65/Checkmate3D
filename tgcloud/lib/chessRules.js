// Self-contained pure-JS Chess & Variant Rules Validator for Telegram Serverless V8 isolates.
// Supports Standard FIDE, Chess960 (Fischer Random), Three-Check, King of the Hill, Horde, and Atomic.

export const INITIAL_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
export const HORDE_INITIAL_FEN = 'rnbqkbnr/pppppppp/8/1PP2PP1/PPPPPPPP/PPPPPPPP/PPPPPPPP/PPPPPPPP w kq - 0 1';

export const CHESS_VARIANTS = ['standard', 'chess960', 'three_check', 'king_of_the_hill', 'horde', 'atomic'];

const FILES = 'abcdefgh';

function isUpper(ch) {
  return ch >= 'A' && ch <= 'Z';
}

function squareToRC(sq) {
  if (typeof sq !== 'string' || sq.length !== 2) return null;
  const f = FILES.indexOf(sq[0]);
  const r = 8 - Number(sq[1]);
  if (f < 0 || f > 7 || !Number.isInteger(r) || r < 0 || r > 7) return null;
  return { r, c: f };
}

function rcToSquare(r, c) {
  return `${FILES[c]}${8 - r}`;
}

export function positionKey(fen) {
  const parts = fen.split(' ');
  return `${parts[0]} ${parts[1]} ${parts[2]} ${parts[3]}`;
}

// Generates a valid Scharnagl Chess960 starting FEN from seed index 0..959
export function generateChess960Fen(seedIndex) {
  const idx = Number.isInteger(seedIndex) ? ((seedIndex % 960) + 960) % 960 : Math.floor(Math.random() * 960);
  const rank = Array(8).fill('');
  let rem = idx;
  const b1 = rem % 4;
  rem = Math.floor(rem / 4);
  rank[b1 * 2 + 1] = 'b';
  const b2 = rem % 4;
  rem = Math.floor(rem / 4);
  rank[b2 * 2] = 'b';

  const empty = () => rank.map((v, i) => (v === '' ? i : -1)).filter((i) => i >= 0);

  const qPos = rem % 6;
  rem = Math.floor(rem / 6);
  rank[empty()[qPos]] = 'q';

  const knightPatterns = [
    [0, 1], [0, 2], [0, 3], [0, 4],
    [1, 2], [1, 3], [1, 4], [2, 3], [2, 4], [3, 4],
  ];
  const [n1, n2] = knightPatterns[rem % 10];
  const eAfterQ = empty();
  rank[eAfterQ[n1]] = 'n';
  rank[eAfterQ[n2]] = 'n';

  const rkr = empty();
  rank[rkr[0]] = 'r';
  rank[rkr[1]] = 'k';
  rank[rkr[2]] = 'r';

  const blackBack = rank.join('');
  const whiteBack = blackBack.toUpperCase();
  return `${blackBack}/pppppppp/8/8/8/8/PPPPPPPP/${whiteBack} w KQkq - 0 1`;
}

export function initialFenForVariant(variant = 'standard', seed960) {
  if (variant === 'horde') return HORDE_INITIAL_FEN;
  if (variant === 'chess960') return generateChess960Fen(seed960);
  return INITIAL_FEN;
}

export function parseFen(fen) {
  const parts = String(fen || INITIAL_FEN).trim().split(/\s+/);
  const rows = parts[0].split('/');
  if (rows.length !== 8) throw new Error('Invalid FEN');
  const board = Array.from({ length: 8 }, () => Array(8).fill(null));
  for (let r = 0; r < 8; r += 1) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '8') {
        c += Number(ch);
      } else {
        board[r][c] = {
          color: isUpper(ch) ? 'w' : 'b',
          type: ch.toLowerCase(),
        };
        c += 1;
      }
    }
    if (c !== 8) throw new Error('Invalid FEN row width');
  }
  return {
    board,
    turn: parts[1] === 'b' ? 'b' : 'w',
    castling: parts[2] || '-',
    ep: parts[3] || '-',
    halfmove: Number.parseInt(parts[4] || '0', 10) || 0,
    fullmove: Number.parseInt(parts[5] || '1', 10) || 1,
  };
}

export function serializeFen(state) {
  const rows = [];
  for (let r = 0; r < 8; r += 1) {
    let row = '';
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
        row += p.color === 'w' ? p.type.toUpperCase() : p.type;
      }
    }
    if (empty > 0) row += String(empty);
    rows.push(row);
  }
  return `${rows.join('/')} ${state.turn} ${state.castling || '-'} ${state.ep || '-'} ${state.halfmove} ${state.fullmove}`;
}

function cloneBoard(board) {
  return board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));
}

function findKing(board, color) {
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (p && p.color === color && p.type === 'k') return { r, c };
    }
  }
  return null;
}

function countColorPieces(board, color) {
  let count = 0;
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      if (board[r][c]?.color === color) count += 1;
    }
  }
  return count;
}

export function isSquareAttacked(board, targetR, targetC, byColor) {
  const pawnDir = byColor === 'w' ? 1 : -1;
  const pawnRow = targetR + pawnDir;
  if (pawnRow >= 0 && pawnRow < 8) {
    for (const dc of [-1, 1]) {
      const pc = targetC + dc;
      if (pc >= 0 && pc < 8) {
        const p = board[pawnRow][pc];
        if (p && p.color === byColor && p.type === 'p') return true;
      }
    }
  }

  const knightOffsets = [
    [-2, -1], [-2, 1], [-1, -2], [-1, 2],
    [1, -2], [1, 2], [2, -1], [2, 1],
  ];
  for (const [dr, dc] of knightOffsets) {
    const nr = targetR + dr;
    const nc = targetC + dc;
    if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p && p.color === byColor && p.type === 'n') return true;
    }
  }

  for (let dr = -1; dr <= 1; dr += 1) {
    for (let dc = -1; dc <= 1; dc += 1) {
      if (dr === 0 && dc === 0) continue;
      const nr = targetR + dr;
      const nc = targetC + dc;
      if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
        const p = board[nr][nc];
        if (p && p.color === byColor && p.type === 'k') return true;
      }
    }
  }

  const orthoDirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of orthoDirs) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === 'r' || p.type === 'q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  const diagDirs = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
  for (const [dr, dc] of diagDirs) {
    let nr = targetR + dr;
    let nc = targetC + dc;
    while (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
      const p = board[nr][nc];
      if (p) {
        if (p.color === byColor && (p.type === 'b' || p.type === 'q')) return true;
        break;
      }
      nr += dr;
      nc += dc;
    }
  }

  return false;
}

export function isInCheck(board, color, variant = 'standard') {
  const k = findKing(board, color);
  if (!k) return false;
  if (variant === 'atomic') {
    const enemy = color === 'w' ? 'b' : 'w';
    const ek = findKing(board, enemy);
    // In Atomic chess, touching kings cannot capture each other so check does not exist when kings touch
    if (ek && Math.abs(ek.r - k.r) <= 1 && Math.abs(ek.c - k.c) <= 1) return false;
  }
  return isSquareAttacked(board, k.r, k.c, color === 'w' ? 'b' : 'w');
}

function findCastlingRooks(board, color, homeRow) {
  let leftC = -1;
  let rightC = -1;
  let kingC = -1;
  for (let c = 0; c < 8; c += 1) {
    const p = board[homeRow][c];
    if (p && p.color === color && p.type === 'k') kingC = c;
  }
  if (kingC < 0) return { kingC: -1, leftC: -1, rightC: -1 };
  for (let c = 0; c < kingC; c += 1) {
    const p = board[homeRow][c];
    if (p && p.color === color && p.type === 'r' && leftC < 0) leftC = c;
  }
  for (let c = 7; c > kingC; c -= 1) {
    const p = board[homeRow][c];
    if (p && p.color === color && p.type === 'r' && rightC < 0) rightC = c;
  }
  return { kingC, leftC, rightC };
}

function applyRawMove(state, move, variant = 'standard') {
  const board = cloneBoard(state.board);
  const { fromR, fromC, toR, toC, promotion, isCastle, isEnPassant, castleRookFromC } = move;
  const piece = board[fromR][fromC];
  const captured = isEnPassant ? board[fromR][toC] : board[toR][toC];

  board[fromR][fromC] = null;
  if (isEnPassant) {
    board[fromR][toC] = null;
  }

  if (isCastle) {
    const rookCol = Number.isInteger(castleRookFromC)
      ? castleRookFromC
      : isCastle === 'k'
        ? 7
        : 0;
    const rookPiece = board[fromR][rookCol];
    board[fromR][rookCol] = null;
    const kingDestC = isCastle === 'k' ? 6 : 2;
    const rookDestC = isCastle === 'k' ? 5 : 3;
    board[fromR][kingDestC] = { ...piece };
    board[fromR][rookDestC] = rookPiece || { color: piece.color, type: 'r' };
  } else {
    board[toR][toC] = promotion
      ? { color: piece.color, type: promotion }
      : { ...piece };
  }

  if (variant === 'atomic' && captured) {
    board[toR][toC] = null;
    for (let dr = -1; dr <= 1; dr += 1) {
      for (let dc = -1; dc <= 1; dc += 1) {
        if (dr === 0 && dc === 0) continue;
        const nr = toR + dr;
        const nc = toC + dc;
        if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
          const adj = board[nr][nc];
          if (adj && adj.type !== 'p') {
            board[nr][nc] = null;
          }
        }
      }
    }
  }

  let castling = state.castling === '-' ? '' : state.castling;
  const removeRight = (r) => { castling = castling.replace(r, ''); };
  if (piece.type === 'k') {
    if (piece.color === 'w') { removeRight('K'); removeRight('Q'); }
    else { removeRight('k'); removeRight('q'); }
  }
  if (piece.type === 'r') {
    if (variant === 'chess960') {
      const homeRow = piece.color === 'w' ? 7 : 0;
      const { rightC, leftC } = findCastlingRooks(state.board, piece.color, homeRow);
      if (fromR === homeRow && fromC === rightC) removeRight(piece.color === 'w' ? 'K' : 'k');
      if (fromR === homeRow && fromC === leftC) removeRight(piece.color === 'w' ? 'Q' : 'q');
    } else {
      if (fromR === 7 && fromC === 7) removeRight('K');
      if (fromR === 7 && fromC === 0) removeRight('Q');
      if (fromR === 0 && fromC === 7) removeRight('k');
      if (fromR === 0 && fromC === 0) removeRight('q');
    }
  }
  if (captured && captured.type === 'r') {
    if (variant === 'chess960') {
      const enemy = piece.color === 'w' ? 'b' : 'w';
      const homeRow = enemy === 'w' ? 7 : 0;
      const { rightC, leftC } = findCastlingRooks(state.board, enemy, homeRow);
      if (toR === homeRow && toC === rightC) removeRight(enemy === 'w' ? 'K' : 'k');
      if (toR === homeRow && toC === leftC) removeRight(enemy === 'w' ? 'Q' : 'q');
    } else {
      if (toR === 7 && toC === 7) removeRight('K');
      if (toR === 7 && toC === 0) removeRight('Q');
      if (toR === 0 && toC === 7) removeRight('k');
      if (toR === 0 && toC === 0) removeRight('q');
    }
  }

  let ep = '-';
  const nextTurn = state.turn === 'w' ? 'b' : 'w';
  if (piece.type === 'p' && Math.abs(toR - fromR) === 2) {
    const epR = (fromR + toR) / 2;
    const epSq = rcToSquare(epR, fromC);
    if (variant === 'standard') {
      const enemyColor = nextTurn;
      let hasLegalEp = false;
      for (const dc of [-1, 1]) {
        const adjC = fromC + dc;
        if (adjC < 0 || adjC >= 8) continue;
        const adjPiece = board[toR][adjC];
        if (adjPiece && adjPiece.color === enemyColor && adjPiece.type === 'p') {
          const testBoard = cloneBoard(board);
          testBoard[toR][adjC] = null;
          testBoard[toR][fromC] = null;
          testBoard[epR][fromC] = { color: enemyColor, type: 'p' };
          if (!isInCheck(testBoard, enemyColor, variant)) {
            hasLegalEp = true;
            break;
          }
        }
      }
      if (hasLegalEp) ep = epSq;
    } else {
      ep = epSq;
    }
  }

  const halfmove = piece.type === 'p' || captured ? 0 : state.halfmove + 1;
  const fullmove = state.turn === 'b' ? state.fullmove + 1 : state.fullmove;

  return {
    board,
    turn: nextTurn,
    castling: castling || '-',
    ep,
    halfmove,
    fullmove,
    captured: Boolean(captured),
  };
}

export function generateLegalMoves(state, variant = 'standard') {
  const color = state.turn;
  const enemy = color === 'w' ? 'b' : 'w';
  const moves = [];

  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = state.board[r][c];
      if (!p || p.color !== color) continue;

      const pushIfLegal = (toR, toC, extra = {}) => {
        const candidate = { fromR: r, fromC: c, toR, toC, piece: p.type, ...extra };
        const nextState = applyRawMove(state, candidate, variant);
        if (variant === 'atomic') {
          const hadMyKing = Boolean(findKing(state.board, color));
          const hasMyKing = Boolean(findKing(nextState.board, color));
          if (hadMyKing && !hasMyKing) return; // Never blow up your own king
          const hasEnemyKing = Boolean(findKing(nextState.board, enemy));
          if (!hasEnemyKing || !isInCheck(nextState.board, color, 'atomic')) {
            moves.push({ ...candidate, nextState });
          }
          return;
        }
        if (!isInCheck(nextState.board, color, variant)) {
          moves.push({ ...candidate, nextState });
        }
      };

      if (p.type === 'p') {
        const dir = color === 'w' ? -1 : 1;
        const startRows = variant === 'horde' && color === 'w' ? [6, 7] : [color === 'w' ? 6 : 1];
        const promoRow = color === 'w' ? 0 : 7;
        const f1 = r + dir;

        if (f1 >= 0 && f1 < 8 && !state.board[f1][c]) {
          if (f1 === promoRow) {
            for (const promo of ['q', 'r', 'b', 'n']) pushIfLegal(f1, c, { promotion: promo });
          } else {
            pushIfLegal(f1, c);
            const f2 = r + dir * 2;
            if (startRows.includes(r) && f2 >= 0 && f2 < 8 && !state.board[f2][c]) {
              // Standard pawns on rank 1 in Horde cannot jump 2 onto occupied, or on rank 2 jump to rank 4
              if (r !== 7 || variant === 'horde') {
                pushIfLegal(f2, c);
              }
            }
          }
        }

        for (const dc of [-1, 1]) {
          const nc = c + dc;
          if (nc < 0 || nc >= 8 || f1 < 0 || f1 >= 8) continue;
          const target = state.board[f1][nc];
          if (target && target.color === enemy) {
            if (f1 === promoRow) {
              for (const promo of ['q', 'r', 'b', 'n']) pushIfLegal(f1, nc, { promotion: promo });
            } else {
              pushIfLegal(f1, nc);
            }
          } else if (state.ep !== '-' && rcToSquare(f1, nc) === state.ep) {
            pushIfLegal(f1, nc, { isEnPassant: true });
          }
        }
      } else if (p.type === 'n') {
        for (const [dr, dc] of [[-2, -1], [-2, 1], [-1, -2], [-1, 2], [1, -2], [1, 2], [2, -1], [2, 1]]) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr >= 0 && nr < 8 && nc >= 0 && nc < 8) {
            const target = state.board[nr][nc];
            if (!target || target.color === enemy) pushIfLegal(nr, nc);
          }
        }
      } else if (p.type === 'k') {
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

        const homeRow = color === 'w' ? 7 : 0;
        const kSide = color === 'w' ? 'K' : 'k';
        const qSide = color === 'w' ? 'Q' : 'q';
        if (variant !== 'chess960') {
          if (r === homeRow && c === 4 && !isInCheck(state.board, color, variant)) {
            if (
              state.castling.includes(kSide) &&
              !state.board[homeRow][5] &&
              !state.board[homeRow][6] &&
              state.board[homeRow][7]?.type === 'r' &&
              state.board[homeRow][7]?.color === color &&
              !isSquareAttacked(state.board, homeRow, 5, enemy) &&
              !isSquareAttacked(state.board, homeRow, 6, enemy)
            ) {
              pushIfLegal(homeRow, 6, { isCastle: 'k', castleRookFromC: 7 });
            }
            if (
              state.castling.includes(qSide) &&
              !state.board[homeRow][3] &&
              !state.board[homeRow][2] &&
              !state.board[homeRow][1] &&
              state.board[homeRow][0]?.type === 'r' &&
              state.board[homeRow][0]?.color === color &&
              !isSquareAttacked(state.board, homeRow, 3, enemy) &&
              !isSquareAttacked(state.board, homeRow, 2, enemy)
            ) {
              pushIfLegal(homeRow, 2, { isCastle: 'q', castleRookFromC: 0 });
            }
          }
        } else if (r === homeRow && !isInCheck(state.board, color, variant)) {
          const { leftC, rightC } = findCastlingRooks(state.board, color, homeRow);
          const canCastle960 = (rookC, kingDestC, rookDestC) => {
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
            const targetCol = c === 6 ? rightC : 6;
            pushIfLegal(homeRow, targetCol, { isCastle: 'k', castleRookFromC: rightC });
          }
          if (state.castling.includes(qSide) && canCastle960(leftC, 2, 3)) {
            const targetCol = c === 2 ? leftC : 2;
            pushIfLegal(homeRow, targetCol, { isCastle: 'q', castleRookFromC: leftC });
          }
        }
      } else {
        const dirs = [];
        if (p.type === 'b' || p.type === 'q') dirs.push([-1, -1], [-1, 1], [1, -1], [1, 1]);
        if (p.type === 'r' || p.type === 'q') dirs.push([-1, 0], [1, 0], [0, -1], [0, 1]);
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
  return moves;
}

function isInsufficientMaterial(board, variant = 'standard') {
  if (variant === 'horde' || variant === 'atomic') return false;
  const pieces = [];
  for (let r = 0; r < 8; r += 1) {
    for (let c = 0; c < 8; c += 1) {
      const p = board[r][c];
      if (p && p.type !== 'k') pieces.push({ ...p, sqColor: (r + c) % 2 });
    }
  }
  if (pieces.length === 0) return true;
  if (pieces.length === 1 && (pieces[0].type === 'n' || pieces[0].type === 'b')) return true;
  if (
    pieces.length === 2 &&
    pieces[0].type === 'b' &&
    pieces[1].type === 'b' &&
    pieces[0].sqColor === pieces[1].sqColor
  ) {
    return true;
  }
  return false;
}

function formatSan(move, allMoves, oppInCheck, oppMovesCount, variant = 'standard') {
  const suffix = oppInCheck ? (oppMovesCount === 0 ? '#' : '+') : '';
  if (move.isCastle === 'k') return `O-O${suffix}`;
  if (move.isCastle === 'q') return `O-O-O${suffix}`;

  const toSq = rcToSquare(move.toR, move.toC);
  const promoStr = move.promotion ? `=${move.promotion.toUpperCase()}` : '';
  const captureStr = move.nextState.captured ? (variant === 'atomic' ? 'x💥' : 'x') : '';

  if (move.piece === 'p') {
    const prefix = move.nextState.captured ? FILES[move.fromC] : '';
    return `${prefix}${move.nextState.captured ? 'x' : ''}${toSq}${promoStr}${suffix}`;
  }

  const samePieceMatches = allMoves.filter(
    (m) =>
      m.piece === move.piece &&
      m.toR === move.toR &&
      m.toC === move.toC &&
      (m.fromR !== move.fromR || m.fromC !== move.fromC)
  );
  let disambig = '';
  if (samePieceMatches.length > 0) {
    const sameFile = samePieceMatches.some((m) => m.fromC === move.fromC);
    const sameRank = samePieceMatches.some((m) => m.fromR === move.fromR);
    if (!sameFile) disambig = FILES[move.fromC];
    else if (!sameRank) disambig = String(8 - move.fromR);
    else disambig = rcToSquare(move.fromR, move.fromC);
  }
  return `${move.piece.toUpperCase()}${disambig}${captureStr.replace('💥', '')}${toSq}${promoStr}${suffix}`;
}

export function validateAndApplyMove(fen, moveInput, historyFens = [], options = {}) {
  const variant = CHESS_VARIANTS.includes(options?.variant) ? options.variant : 'standard';
  let whiteChecks = Number(options?.whiteChecks || 0);
  let blackChecks = Number(options?.blackChecks || 0);

  const state = parseFen(fen);
  const fromRC = squareToRC(moveInput?.from);
  const toRC = squareToRC(moveInput?.to);
  if (!fromRC || !toRC) return { ok: false, error: 'Invalid square coordinates.' };

  const promo = moveInput?.promotion ? String(moveInput.promotion).toLowerCase() : undefined;
  const legal = generateLegalMoves(state, variant);
  const match = legal.find(
    (m) =>
      m.fromR === fromRC.r &&
      m.fromC === fromRC.c &&
      m.toR === toRC.r &&
      m.toC === toRC.c &&
      (m.promotion || undefined) === promo
  );

  if (!match) return { ok: false, error: 'Illegal chess move.' };

  const nextFen = serializeFen(match.nextState);
  const oppColor = match.nextState.turn;
  const oppLegal = generateLegalMoves(match.nextState, variant);
  const oppInCheck = isInCheck(match.nextState.board, oppColor, variant);
  if (oppInCheck) {
    if (state.turn === 'w') whiteChecks += 1;
    else blackChecks += 1;
  }

  const san = formatSan(match, legal, oppInCheck, oppLegal.length, variant);
  const uci = `${moveInput.from}${moveInput.to}${promo || ''}`;

  let isGameOver = false;
  let winner = '';
  let endReason = '';

  // Variant win checks
  if (variant === 'atomic' && !findKing(match.nextState.board, oppColor)) {
    isGameOver = true;
    winner = state.turn;
    endReason = 'atomic_blast';
  } else if (variant === 'horde' && state.turn === 'b' && countColorPieces(match.nextState.board, 'w') === 0) {
    isGameOver = true;
    winner = 'b';
    endReason = 'horde_eliminated';
  } else if (
    variant === 'king_of_the_hill' &&
    match.piece === 'k' &&
    (match.toR === 3 || match.toR === 4) &&
    (match.toC === 3 || match.toC === 4)
  ) {
    isGameOver = true;
    winner = state.turn;
    endReason = 'king_of_the_hill';
  } else if (variant === 'three_check' && (whiteChecks >= 3 || blackChecks >= 3)) {
    isGameOver = true;
    winner = whiteChecks >= 3 ? 'w' : 'b';
    endReason = 'three_check';
  } else if (oppLegal.length === 0) {
    isGameOver = true;
    if (variant === 'horde' && oppColor === 'w') {
      winner = 'b';
      endReason = 'horde_stalemate';
    } else if (oppInCheck) {
      winner = state.turn;
      endReason = 'checkmate';
    } else {
      winner = 'draw';
      endReason = 'stalemate';
    }
  } else if (match.nextState.halfmove >= 100) {
    isGameOver = true;
    winner = 'draw';
    endReason = 'fifty_moves';
  } else if (isInsufficientMaterial(match.nextState.board, variant)) {
    isGameOver = true;
    winner = 'draw';
    endReason = 'insufficient_material';
  } else {
    const nextKey = positionKey(nextFen);
    let repeats = 1;
    for (const prevFen of historyFens) {
      if (positionKey(prevFen) === nextKey) repeats += 1;
    }
    if (repeats >= 3) {
      isGameOver = true;
      winner = 'draw';
      endReason = 'threefold_repetition';
    }
  }

  return {
    ok: true,
    fen: nextFen,
    san,
    uci,
    turn: oppColor,
    whiteChecks,
    blackChecks,
    inCheck: oppInCheck,
    captured: match.nextState.captured,
    isGameOver,
    winner,
    endReason,
  };
}
