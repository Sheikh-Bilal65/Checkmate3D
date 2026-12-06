// Curated ECO Opening Explorer Detector (pure TypeScript lookup)

export interface OpeningMatch {
  eco: string;
  name: string;
}

const OPENINGS: Array<{ line: string[]; eco: string; name: string }> = [
  { line: ["e4", "c5", "Nf3", "d6", "d4", "cxd4", "Nxd4", "Nf6", "Nc3", "a6"], eco: "B90", name: "Sicilian Defense: Najdorf" },
  { line: ["e4", "c5", "Nf3", "Nc6", "d4", "cxd4", "Nxd4"], eco: "B32", name: "Sicilian Defense: Open" },
  { line: ["e4", "c5", "c3"], eco: "B22", name: "Sicilian Defense: Alapin" },
  { line: ["e4", "c5"], eco: "B20", name: "Sicilian Defense" },
  { line: ["e4", "e5", "Nf3", "Nc6", "Bb5", "a6"], eco: "C70", name: "Ruy Lopez: Morphy Defense" },
  { line: ["e4", "e5", "Nf3", "Nc6", "Bb5"], eco: "C60", name: "Ruy Lopez" },
  { line: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Bc5"], eco: "C50", name: "Italian Game: Giuoco Piano" },
  { line: ["e4", "e5", "Nf3", "Nc6", "Bc4", "Nf6"], eco: "C55", name: "Italian Game: Two Knights" },
  { line: ["e4", "e5", "Nf3", "Nc6", "Bc4"], eco: "C50", name: "Italian Game" },
  { line: ["e4", "e5", "Nf3", "Nc6", "d4"], eco: "C44", name: "Scotch Game" },
  { line: ["e4", "e5", "Nf3", "Nf6"], eco: "C42", name: "Petrov's Defense" },
  { line: ["e4", "e5", "f4"], eco: "C30", name: "King's Gambit" },
  { line: ["e4", "e5", "Nc3"], eco: "C25", name: "Vienna Game" },
  { line: ["e4", "e6", "d4", "d5", "Nc3"], eco: "C11", name: "French Defense: Classical" },
  { line: ["e4", "e6", "d4", "d5", "e5"], eco: "C02", name: "French Defense: Advance" },
  { line: ["e4", "e6"], eco: "C00", name: "French Defense" },
  { line: ["e4", "c6", "d4", "d5"], eco: "B12", name: "Caro-Kann Defense" },
  { line: ["e4", "c6"], eco: "B10", name: "Caro-Kann Defense" },
  { line: ["e4", "d5", "exd5", "Qxd5"], eco: "B01", name: "Scandinavian Defense" },
  { line: ["e4", "d6", "d4", "Nf6", "Nc3"], eco: "B07", name: "Pirc Defense" },
  { line: ["e4", "Nf6"], eco: "B02", name: "Alekhine Defense" },
  { line: ["d4", "d5", "c4", "e6"], eco: "D30", name: "Queen's Gambit Declined" },
  { line: ["d4", "d5", "c4", "c6"], eco: "D10", name: "Slav Defense" },
  { line: ["d4", "d5", "c4", "dxc4"], eco: "D20", name: "Queen's Gambit Accepted" },
  { line: ["d4", "d5", "c4"], eco: "D06", name: "Queen's Gambit" },
  { line: ["d4", "d5", "Bf4"], eco: "D02", name: "London System" },
  { line: ["d4", "Nf6", "c4", "g6", "Nc3", "Bg7"], eco: "E60", name: "King's Indian Defense" },
  { line: ["d4", "Nf6", "c4", "e6", "Nc3", "Bb4"], eco: "E20", name: "Nimzo-Indian Defense" },
  { line: ["d4", "Nf6", "c4", "g6", "Nc3", "d5"], eco: "D80", name: "Grünfeld Defense" },
  { line: ["d4", "Nf6", "Bf4"], eco: "A45", name: "London System" },
  { line: ["c4", "e5"], eco: "A20", name: "English Opening: Reversed Sicilian" },
  { line: ["c4"], eco: "A10", name: "English Opening" },
  { line: ["Nf3", "d5", "c4"], eco: "A09", name: "Réti Opening" },
  { line: ["Nf3"], eco: "A06", name: "Zukertort Opening" },
  { line: ["f4"], eco: "A02", name: "Bird's Opening" },
];

export function detectOpening(sans: string[]): OpeningMatch | null {
  if (!sans.length) return null;
  let best: OpeningMatch | null = null;
  let bestLen = 0;
  for (const op of OPENINGS) {
    if (op.line.length <= sans.length && op.line.length > bestLen) {
      let allMatch = true;
      for (let i = 0; i < op.line.length; i += 1) {
        if (sans[i]?.replace(/[+#]/g, "") !== op.line[i]) {
          allMatch = false;
          break;
        }
      }
      if (allMatch) {
        best = { eco: op.eco, name: op.name };
        bestLen = op.line.length;
      }
    }
  }
  return best;
}
