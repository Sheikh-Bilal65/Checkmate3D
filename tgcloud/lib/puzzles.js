// Server-side copy of the puzzle data from frontend/lib/chess/puzzles.ts.
// The server is the authority on solutions: the client never receives
// solutionUci (startPuzzle returns fen/title/theme/hint only), and
// solvePuzzle/answerRush compare the submitted move against this list.
// Keep in sync with the frontend copy when puzzles are added/changed.
import { sha256Hex } from './fairness.js';

export const PUZZLES = [
  { id: 'pz_scholars', title: "Scholar's Finale", theme: 'Mate in 1', rating: 780, fen: 'r1bqk1nr/pppp1ppp/2n5/2b1p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1', solutionUci: ['h5f7'], hint: 'Target the weak f7 square with Queen backed by your c4 Bishop.' },
  { id: 'pz_backrank', title: 'Corridor Strike', theme: 'Back-Rank Mate', rating: 900, fen: '6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1', solutionUci: ['d1d8'], hint: "Black's king has zero escape squares on the 8th rank." },
  { id: 'pz_hook', title: 'Knight Guarded Corridor', theme: 'Mate in 1', rating: 960, fen: '6k1/5pp1/5N2/8/8/8/8/4R1K1 w - - 0 1', solutionUci: ['e1e8'], hint: 'The knight on f6 covers h7 so the king cannot escape.' },
  { id: 'pz_arabian', title: 'Arabian Corner', theme: 'Knight & Rook Mate', rating: 980, fen: '7k/2R5/5N2/8/8/8/8/6K1 w - - 0 1', solutionUci: ['c7h7'], hint: 'Your knight guards h7 and traps the king away from g8.' },
  { id: 'pz_epaulette', title: 'Epaulette Mate', theme: 'Blocked Flanks', rating: 1020, fen: '3rkr2/8/8/8/8/8/4Q3/6K1 w - - 0 1', solutionUci: ['e2e6'], hint: "Black's own rooks block the king's side escapes." },
  { id: 'pz_ladder_rook', title: 'Rook Roller', theme: 'Ladder Mate', rating: 1040, fen: '4k3/1R6/8/R7/8/8/8/6K1 w - - 0 1', solutionUci: ['a5a8'], hint: 'Your rook on b7 seals the entire 7th rank; deliver mate on a8.' },
  { id: 'pz_fork_rook', title: 'Outpost Fork', theme: 'Knight Fork', rating: 1050, fen: 'r3k3/5p2/8/3N4/8/8/5PPP/4K3 w - - 0 1', solutionUci: ['d5c7', 'e8d7', 'c7a8'], hint: 'Fork the king and the rook from c7.' },
  { id: 'pz_promo', title: 'Capture Promotion', theme: 'Promotion Mate', rating: 1100, fen: '4r1k1/5Ppp/8/8/8/8/6PP/6K1 w - - 0 1', solutionUci: ['f7e8q'], hint: 'Capture the rook and promote directly to a Queen!' },
  { id: 'pz_lolli', title: "Lolli's Wedge", theme: 'Mate in 1', rating: 1150, fen: '6k1/5p2/5PpQ/8/8/8/8/6K1 w - - 0 1', solutionUci: ['h6g7'], hint: 'Your f6 pawn protects the g7 square directly in front of Black\'s king.' },
  { id: 'pz_greek', title: 'Queen & Bishop Hunt', theme: 'Forced Mate in 2', rating: 1220, fen: '6k1/5p2/6p1/6N1/4B2Q/8/8/6K1 w - - 0 1', solutionUci: ['h4h7', 'g8f8', 'h7f7'], hint: 'Drive the king to f8 with check on h7, then finish on f7.' },
  { id: 'pz_queen_bishop_corner', title: 'Diagonal Sledgehammer', theme: 'Forced Mate in 2', rating: 1290, fen: '6k1/5ppp/8/8/2B5/5Q2/8/6K1 w - - 0 1', solutionUci: ['f3f7', 'g8h8', 'f7g8'], hint: 'Capture f7 with check backed by your Bishop, then finish on g8.' },
  { id: 'pz_bodens', title: 'Boden Crossfire', theme: 'Two Bishops Mate', rating: 1340, fen: '2kr4/pp1n4/2n5/8/5B2/2Q5/PPP5/2KR1B2 w - - 0 1', solutionUci: ['c3c6', 'b7c6', 'f1a6'], hint: 'Shatter the c6 defense with your queen, then slice diagonally with the bishop.' },
  { id: 'pz_morphy', title: 'Opera House Finale', theme: 'Queen Sacrifice Mate', rating: 1360, fen: '3rkb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 1', solutionUci: ['b3b8', 'd7b8', 'd1d8'], hint: 'Sacrifice the queen on b8 to open the d-file for your rook.' },
  { id: 'pz_smothered', title: 'Royal Suffocation', theme: 'Smothered Mate', rating: 1380, fen: '5r1k/6pp/7N/8/8/8/Q7/6K1 w - - 0 1', solutionUci: ['a2g8', 'f8g8', 'h6f7'], hint: "Sacrifice your queen on g8 so Black's rook seals their own king inside." },
  { id: 'pz_anastasia', title: "Anastasia's Trap", theme: 'Queen Sac & Rook Mate', rating: 1420, fen: '6rk/4N1p1/8/7Q/8/4R3/5PPP/6K1 w - - 0 1', solutionUci: ['h5h7', 'h8h7', 'e3h3'], hint: 'Sacrifice the queen on h7 — the knight on e7 already seals g8 and g6!' },
  { id: 'pz_discovered_q', title: 'Masked Battery', theme: 'Discovered Check', rating: 1180, fen: '4k3/4q3/8/8/4B3/8/4R3/4K3 w - - 0 1', solutionUci: ['e4c6', 'e8d8', 'e2e7'], hint: 'Move the bishop with check while uncovering your rook on the Black queen.' },
  { id: 'pz_damiano', title: "Damiano's Storm", theme: 'Forced Mate in 2', rating: 1520, fen: '4n1k1/6p1/5PP1/7Q/8/8/8/6K1 w - - 0 1', solutionUci: ['h5h7', 'g8f8', 'h7h8'], hint: 'Your f6 and g6 pawns trap the king\'s flight squares — strike on h7 and finish on h8.' },
  { id: 'pz_swallowtail', title: "Swallow's Tail", theme: 'Queen & Rook Mate', rating: 1460, fen: '3r1r2/4k3/8/8/8/4Q3/4R3/6K1 w - - 0 1', solutionUci: ['e3e6'], hint: 'Place your queen right on e6 supported by your rook — Black\'s own rooks trap their king.' },
  { id: 'pz_greco_mate', title: "Greco's Battery", theme: 'Bishop & Queen Mate', rating: 1380, fen: '7k/6p1/8/8/2B5/8/6Q1/6K1 w - - 0 1', solutionUci: ['g2h3'], hint: 'Your bishop already cuts off g8; swing the queen onto the open h-file.' },
  { id: 'pz_rook_corner', title: 'Corridor Clearance', theme: 'Queen Sacrifice Back-Rank', rating: 1700, fen: '2r3k1/5ppp/8/8/8/8/4QPPP/4R1K1 w - - 0 1', solutionUci: ['e2e8', 'c8e8', 'e1e8'], hint: "Sacrifice your queen on e8 to deflect Black's defender off the back rank." },
  {
    id: 'pz_rook_a8',
    title: 'Back-Rank Rook A',
    theme: 'Mate in 1',
    rating: 850,
    fen: '6k1/5ppp/8/8/8/8/5PPP/R3K3 w - - 0 1',
    solutionUci: ['a1a8'],
    hint: 'The rook on a1 seals the whole 8th rank — deliver mate on a8.',
  },
  {
    id: 'pz_rook_h8',
    title: 'Back-Rank Rook H',
    theme: 'Mate in 1',
    rating: 880,
    fen: '6k1/5p2/5B2/8/8/8/5PP1/3K3R w - - 0 1',
    solutionUci: ['h1h8'],
    hint: 'The rook on h1 seals the whole 8th rank — deliver mate on h8.',
  },
  {
    id: 'pz_queen_a8',
    title: 'Back-Rank Queen A',
    theme: 'Mate in 1',
    rating: 900,
    fen: '6k1/5ppp/8/8/8/8/5PPP/Q3K3 w - - 0 1',
    solutionUci: ['a1a8'],
    hint: 'The queen on a1 seals the whole 8th rank — deliver mate on a8.',
  },
  {
    id: 'pz_rook_e8',
    title: 'Back-Rank Rook E',
    theme: 'Mate in 1',
    rating: 920,
    fen: '6k1/5ppp/8/8/8/8/5PPP/4R1K1 w - - 0 1',
    solutionUci: ['e1e8'],
    hint: 'The rook on e1 seals the whole 8th rank — deliver mate on e8.',
  },
  {
    id: 'pz_queen_g7_pawn',
    title: 'Pawn-Guarded Queen',
    theme: 'Mate in 1',
    rating: 920,
    fen: '6k1/5pp1/5P2/8/8/8/8/6QK w - - 0 1',
    solutionUci: ['g1g7'],
    hint: 'Your f6 pawn guards g7 — the queen is safe there and the king has no escape.',
  },
  {
    id: 'pz_queen_e8_rook',
    title: 'Rook-Guarded Queen',
    theme: 'Mate in 1',
    rating: 950,
    fen: '6k1/5ppp/8/8/8/8/4QPPP/4R1K1 w - - 0 1',
    solutionUci: ['e2e8'],
    hint: 'The rook on e1 guards e8 — the queen cannot be captured there.',
  },
  {
    id: 'pz_queen_f7_bishop',
    title: 'Bishop-Guarded f7',
    theme: 'Mate in 1',
    rating: 1000,
    fen: '6k1/5pp1/8/8/2B5/8/6P1/5QKR w - - 0 1',
    solutionUci: ['f1f7'],
    hint: 'Your bishop on c4 guards f7 — take it with the queen.',
  },
  {
    id: 'pz_queen_d8_pawn',
    title: 'Pawn-Sealed d8',
    theme: 'Mate in 1',
    rating: 1000,
    fen: '6k1/5ppp/8/4P3/8/8/5PPP/3Q1RK1 w - - 0 1',
    solutionUci: ['d1d8'],
    hint: 'Your e6 pawn seals f7 — the queen on d8 covers the rest of the 8th rank.',
  },
  {
    id: 'pz_queen_h7_bishop',
    title: 'Back-Rank Queen A8',
    theme: 'Mate in 1',
    rating: 1020,
    fen: '6k1/Q4ppp/8/8/8/3B4/5PPP/6K1 w - - 0 1',
    solutionUci: ['a7a8'],
    hint: 'The queen on a7 seals the whole 8th rank — deliver mate on a8.',
  },
  {
    id: 'pz_fork_c7',
    title: 'Royal Fork',
    theme: 'Knight Fork',
    rating: 1050,
    fen: 'r3k3/8/8/3N4/8/8/5PPP/4K3 w - - 0 1',
    solutionUci: ['d5c7'],
    hint: 'Fork the king on e8 and the rook on a8 from c7.',
  },
  {
    id: 'pz_promo_g8',
    title: 'Promotion Mate',
    theme: 'Promotion Mate',
    rating: 1100,
    fen: '7k/6P1/8/8/8/8/6PP/5RK1 w - - 0 1',
    solutionUci: ['g7g8q'],
    hint: 'Promote on g8 — your rook on g1 guards the new queen.',
  },
  {
    id: 'pz_bishop_f7_queen',
    title: 'Queen Takes f7',
    theme: 'Mate in 1',
    rating: 1120,
    fen: '6k1/5pp1/4Q3/8/2B5/8/5PP1/6KR w - - 0 1',
    solutionUci: ['e6f7'],
    hint: 'Take f7 with the queen — your bishop on c4 already guards it.',
  },
  {
    id: 'pz_promo_e8',
    title: 'Pawn Bridge Mate',
    theme: 'Promotion Mate',
    rating: 1150,
    fen: '3k4/4P3/3P4/8/8/8/8/4RK2 w - - 0 1',
    solutionUci: ['e7e8q'],
    hint: 'Promote on e8 — your rook guards the queen and your d6 pawn seals c7.',
  },
  {
    id: 'pz_queen_h7_rook',
    title: 'Rook-Guarded h7',
    theme: 'Mate in 1',
    rating: 1150,
    fen: '6k1/7p/6P1/7Q/8/8/6PP/5RK1 w - - 0 1',
    solutionUci: ['h5h7'],
    hint: 'Your rook on f1 guards f8 — the queen on h7 covers the rest.',
  },
  {
    id: 'pz_discovered_h5',
    title: 'Uncovered Battery',
    theme: 'Discovered Check',
    rating: 1180,
    fen: '4k3/8/8/8/8/8/4B3/4RK2 w - - 0 1',
    solutionUci: ['e2h5'],
    hint: 'Move the bishop with check — it uncovers your rook on the king too.',
  },
  {
    id: 'pz_skewer_b8',
    title: 'Rook Skewer',
    theme: 'Skewer',
    rating: 1200,
    fen: '1r2k3/8/8/8/8/8/8/3RK3 w - - 0 1',
    solutionUci: ['d1d8'],
    hint: 'Check on d8, then take the rook on b8 once the king moves.',
  },
  {
    id: 'pz_queen_d7_bishop',
    title: 'Bishop-Guarded d7',
    theme: 'Mate in 1',
    rating: 1250,
    fen: '4k3/8/8/8/B7/8/8/3Q1RK1 w - - 0 1',
    solutionUci: ['d1d7'],
    hint: 'Your bishop on a2 guards d7 and your rook guards f8 — the queen mates.',
  },
  {
    id: 'pz_bishop_f7_rook',
    title: 'Bishop Takes f7',
    theme: 'Mate in 1',
    rating: 1300,
    fen: '6k1/5pB1/5BPN/8/2B5/8/8/3KQ1R1 w - - 0 1',
    solutionUci: ['c4f7'],
    hint: 'Take f7 with the bishop — the queen guards it and the rook guards h8.',
  },
  {
    id: 'pz_queen_sac_d8',
    title: 'Queen Takes Rook Mate',
    theme: 'Mate in 1',
    rating: 1350,
    fen: '3r2k1/5ppp/8/8/8/8/3Q1PPP/3R2K1 w - - 0 1',
    solutionUci: ['d2d8'],
    hint: 'Take the rook on d8 — your rook on d1 guards the queen.',
  },
  {
    id: 'pz_queen_d8_pawn2',
    title: 'Sealed d8 Again',
    theme: 'Mate in 1',
    rating: 1080,
    fen: '4k3/8/1B2P3/8/8/8/8/3QK3 w - - 0 1',
    solutionUci: ['d1d8'],
    hint: 'Your bishop on b6 guards d8 and your e6 pawn seals f7.',
  },
];

export function findPuzzle(id) {
  return PUZZLES.find((p) => p.id === id) || null;
}

// Same date -> puzzle mapping as the frontend getDailyPuzzle(), so the
// server's default daily puzzle matches what the client used to show.
export function getDailyPuzzle(dateStr) {
  const utcDate = typeof dateStr === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)
    ? dateStr
    : new Date().toISOString().slice(0, 10);
  let hash = 0;
  for (let i = 0; i < utcDate.length; i += 1) {
    hash = (hash * 31 + utcDate.charCodeAt(i)) | 0;
  }
  return PUZZLES[Math.abs(hash) % PUZZLES.length];
}

// Adaptive puzzle rating: stored in players.questStats.puzzleRating
// (default 1000, floor 600, cap 1800). +25 on a solve, -15 on a wrong
// answer (applied in chessAction solvePuzzle). Daily / adaptive picks
// return the puzzle whose rating is closest to the player's rating, so
// the set rotates over all 40 puzzles instead of a fixed 20.
export function clampPuzzleRating(r) {
  const n = Number(r) || 1000;
  return Math.max(600, Math.min(1800, n));
}
export function puzzleForRating(rating, dateStr) {
  const target = clampPuzzleRating(rating);
  let best = PUZZLES[0];
  let bestDist = Infinity;
  // Deterministic tie-break by date so the same rating gets the same
  // puzzle on a given day, but a different one the next day.
  const day = typeof dateStr === 'string' ? dateStr : new Date().toISOString().slice(0, 10);
  let hash = 0;
  for (let i = 0; i < day.length; i += 1) hash = (hash * 31 + day.charCodeAt(i)) | 0;
  const sorted = [...PUZZLES].sort((a, b) => Math.abs(a.rating - target) - Math.abs(b.rating - target) || a.id.localeCompare(b.id));
  const near = sorted.filter((pz) => Math.abs(pz.rating - target) <= 150);
  const pool = near.length ? near : sorted.slice(0, 8);
  return pool[Math.abs(hash) % pool.length];
}

// Deterministic rush set: seedHex (server-issued per session) picks `count`
// distinct puzzles via sha256(seedHex:rush:i). Same seed => same set, so a
// session's puzzle list is reproducible server-side without trusting the client.
export async function getRushPuzzles(seedHex, count = 10) {
  const seed = typeof seedHex === 'string' && seedHex ? seedHex : 'rush';
  const picked = [];
  const used = new Set();
  let i = 0;
  while (picked.length < Math.min(count, PUZZLES.length) && i < PUZZLES.length * 4) {
    const hash = await sha256Hex(`${seed}:rush:${i}`);
    const idx = parseInt(hash.slice(0, 8), 16) % PUZZLES.length;
    if (!used.has(idx)) {
      used.add(idx);
      picked.push(PUZZLES[idx]);
    }
    i += 1;
  }
  return picked;
}
