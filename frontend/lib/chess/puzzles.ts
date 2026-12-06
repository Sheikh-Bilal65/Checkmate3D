export interface ChessPuzzle {
  id: string;
  title: string;
  theme: string;
  rating: number;
  fen: string;
  solutionUci: string[]; // Alternating player move, forced reply, player move...
  hint: string;
}

export interface EndgameDrill {
  id: string;
  title: string;
  difficulty: string;
  goal: string;
  fen: string;
  targetOutcome: "win" | "draw";
}

export const CHESS_PUZZLES: ChessPuzzle[] = [
  {
    id: "pz_scholars",
    title: "Scholar's Finale",
    theme: "Mate in 1",
    rating: 780,
    fen: "r1bqk1nr/pppp1ppp/2n5/2b1p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 0 1",
    solutionUci: ["h5f7"],
    hint: "Target the weak f7 square with Queen backed by your c4 Bishop.",
  },
  {
    id: "pz_backrank",
    title: "Corridor Strike",
    theme: "Back-Rank Mate",
    rating: 900,
    fen: "6k1/5ppp/8/8/8/8/5PPP/3R2K1 w - - 0 1",
    solutionUci: ["d1d8"],
    hint: "Black's king has zero escape squares on the 8th rank.",
  },
  {
    id: "pz_hook",
    title: "Knight Guarded Corridor",
    theme: "Mate in 1",
    rating: 960,
    fen: "6k1/5pp1/5N2/8/8/8/8/4R1K1 w - - 0 1",
    solutionUci: ["e1e8"],
    hint: "The knight on f6 covers h7 so the king cannot escape.",
  },
  {
    id: "pz_arabian",
    title: "Arabian Corner",
    theme: "Knight & Rook Mate",
    rating: 980,
    fen: "7k/2R5/5N2/8/8/8/8/6K1 w - - 0 1",
    solutionUci: ["c7h7"],
    hint: "Your knight guards h7 and traps the king away from g8.",
  },
  {
    id: "pz_epaulette",
    title: "Epaulette Mate",
    theme: "Blocked Flanks",
    rating: 1020,
    fen: "3rkr2/8/8/8/8/8/4Q3/6K1 w - - 0 1",
    solutionUci: ["e2e6"],
    hint: "Black's own rooks block the king's side escapes.",
  },
  {
    id: "pz_ladder_rook",
    title: "Rook Roller",
    theme: "Ladder Mate",
    rating: 1040,
    fen: "4k3/1R6/8/R7/8/8/8/6K1 w - - 0 1",
    solutionUci: ["a5a8"],
    hint: "Your rook on b7 seals the entire 7th rank; deliver mate on a8.",
  },
  {
    id: "pz_fork_rook",
    title: "Outpost Fork",
    theme: "Knight Fork",
    rating: 1050,
    fen: "r3k3/5p2/8/3N4/8/8/5PPP/4K3 w - - 0 1",
    solutionUci: ["d5c7", "e8d7", "c7a8"],
    hint: "Fork the king and the rook from c7.",
  },
  {
    id: "pz_promo",
    title: "Capture Promotion",
    theme: "Promotion Mate",
    rating: 1100,
    fen: "4r1k1/5Ppp/8/8/8/8/6PP/6K1 w - - 0 1",
    solutionUci: ["f7e8q"],
    hint: "Capture the rook and promote directly to a Queen!",
  },
  {
    id: "pz_lolli",
    title: "Lolli's Wedge",
    theme: "Mate in 1",
    rating: 1150,
    fen: "6k1/5p2/5PpQ/8/8/8/8/6K1 w - - 0 1",
    solutionUci: ["h6g7"],
    hint: "Your f6 pawn protects the g7 square directly in front of Black's king.",
  },
  {
    id: "pz_greek",
    title: "Queen & Bishop Hunt",
    theme: "Forced Mate in 2",
    rating: 1220,
    fen: "6k1/5p2/6p1/6N1/4B2Q/8/8/6K1 w - - 0 1",
    solutionUci: ["h4h7", "g8f8", "h7f7"],
    hint: "Drive the king to f8 with check on h7, then finish on f7.",
  },
  {
    id: "pz_queen_bishop_corner",
    title: "Diagonal Sledgehammer",
    theme: "Forced Mate in 2",
    rating: 1290,
    fen: "6k1/5ppp/8/8/2B5/5Q2/8/6K1 w - - 0 1",
    solutionUci: ["f3f7", "g8h8", "f7g8"],
    hint: "Capture f7 with check backed by your Bishop, then finish on g8.",
  },
  {
    id: "pz_bodens",
    title: "Boden Crossfire",
    theme: "Two Bishops Mate",
    rating: 1340,
    fen: "2kr4/pp1n4/2n5/8/5B2/2Q5/PPP5/2KR1B2 w - - 0 1",
    solutionUci: ["c3c6", "b7c6", "f1a6"],
    hint: "Shatter the c6 defense with your queen, then slice diagonally with the bishop.",
  },
  {
    id: "pz_morphy",
    title: "Opera House Finale",
    theme: "Queen Sacrifice Mate",
    rating: 1360,
    fen: "3rkb1r/p2n1ppp/4q3/4p1B1/4P3/1Q6/PPP2PPP/2KR4 w k - 0 1",
    solutionUci: ["b3b8", "d7b8", "d1d8"],
    hint: "Sacrifice the queen on b8 to open the d-file for your rook.",
  },
  {
    id: "pz_smothered",
    title: "Royal Suffocation",
    theme: "Smothered Mate",
    rating: 1380,
    fen: "5r1k/6pp/7N/8/8/8/Q7/6K1 w - - 0 1",
    solutionUci: ["a2g8", "f8g8", "h6f7"],
    hint: "Sacrifice your queen on g8 so Black's rook seals their own king inside.",
  },
  {
    id: "pz_anastasia",
    title: "Anastasia's Trap",
    theme: "Queen Sac & Rook Mate",
    rating: 1420,
    fen: "6rk/4N1p1/8/7Q/8/4R3/5PPP/6K1 w - - 0 1",
    solutionUci: ["h5h7", "h8h7", "e3h3"],
    hint: "Sacrifice the queen on h7 — the knight on e7 already seals g8 and g6!",
  },
  {
    id: "pz_discovered_q",
    title: "Masked Battery",
    theme: "Discovered Check",
    rating: 1180,
    fen: "4k3/4q3/8/8/4B3/8/4R3/4K3 w - - 0 1",
    solutionUci: ["e4c6", "e8d8", "e2e7"],
    hint: "Move the bishop with check while uncovering your rook on the Black queen.",
  },
  {
    id: "pz_damiano",
    title: "Damiano's Storm",
    theme: "Forced Mate in 2",
    rating: 1520,
    fen: "4n1k1/6p1/5PP1/7Q/8/8/8/6K1 w - - 0 1",
    solutionUci: ["h5h7", "g8f8", "h7h8"],
    hint: "Your f6 and g6 pawns trap the king's flight squares — strike on h7 and finish on h8.",
  },
  {
    id: "pz_swallowtail",
    title: "Swallow's Tail",
    theme: "Queen & Rook Mate",
    rating: 1460,
    fen: "3r1r2/4k3/8/8/8/4Q3/4R3/6K1 w - - 0 1",
    solutionUci: ["e3e6"],
    hint: "Place your queen right on e6 supported by your rook — Black's own rooks trap their king.",
  },
  {
    id: "pz_greco_mate",
    title: "Greco's Battery",
    theme: "Bishop & Queen Mate",
    rating: 1380,
    fen: "7k/6p1/8/8/2B5/8/6Q1/6K1 w - - 0 1",
    solutionUci: ["g2h3"],
    hint: "Your bishop already cuts off g8; swing the queen onto the open h-file.",
  },
  {
    id: "pz_rook_corner",
    title: "Corridor Clearance",
    theme: "Queen Sacrifice Back-Rank",
    rating: 1700,
    fen: "2r3k1/5ppp/8/8/8/8/4QPPP/4R1K1 w - - 0 1",
    solutionUci: ["e2e8", "c8e8", "e1e8"],
    hint: "Sacrifice your queen on e8 to deflect Black's defender off the back rank.",
  },
];

export const ENDGAME_DRILLS: EndgameDrill[] = [
  {
    id: "eg_ladder",
    title: "Two-Rook Box Mate",
    difficulty: "Beginner",
    goal: "Checkmate the lone King cleanly without stalemate.",
    fen: "4k3/8/8/8/8/8/R6R/4K3 w - - 0 1",
    targetOutcome: "win",
  },
  {
    id: "eg_king_queen",
    title: "King & Queen vs King",
    difficulty: "Essential",
    goal: "Cut off the opponent King using Knight-move spacing and deliver mate.",
    fen: "4k3/8/8/8/8/8/8/3QK3 w - - 0 1",
    targetOutcome: "win",
  },
  {
    id: "eg_opposition",
    title: "King + Pawn Opposition",
    difficulty: "Intermediate",
    goal: "Sieze opposition ahead of your e-pawn to promote and win.",
    fen: "4k3/8/8/4K3/4P3/8/8/8 w - - 0 1",
    targetOutcome: "win",
  },
  {
    id: "eg_lucena",
    title: "The Lucena Bridge",
    difficulty: "Master",
    goal: "Promote your 7th-rank pawn by building a Rook shield on the 4th rank.",
    fen: "1K1k4/1P6/8/8/8/8/r7/4R3 w - - 0 1",
    targetOutcome: "win",
  },
  {
    id: "eg_philidor",
    title: "Philidor 3rd-Rank Hold",
    difficulty: "Advanced",
    goal: "Hold a clean draw defending King + Rook against Rook + Pawn.",
    fen: "4k3/8/8/4PK2/8/8/4R3/3r4 b - - 0 1",
    targetOutcome: "draw",
  },
];

export function getDailyPuzzle(utcDate = new Date().toISOString().slice(0, 10)): ChessPuzzle {
  let hash = 0;
  for (let i = 0; i < utcDate.length; i += 1) {
    hash = (hash * 31 + utcDate.charCodeAt(i)) | 0;
  }
  return CHESS_PUZZLES[Math.abs(hash) % CHESS_PUZZLES.length];
}
