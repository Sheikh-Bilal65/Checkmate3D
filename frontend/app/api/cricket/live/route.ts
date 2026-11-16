import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export interface CricketPlayerStats {
  name: string;
  runs: number;
  balls: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  isStriker: boolean;
}

export interface CricketBowlerStats {
  name: string;
  overs: string;
  maidens: number;
  runs: number;
  wickets: number;
  economy: number;
}

export interface CricketMatchFeed {
  id: string;
  contractMatchId: number;
  tournament: string;
  format: "T20" | "ODI" | "TEST";
  venue: string;
  status: "LIVE" | "UPCOMING" | "INNINGS_BREAK" | "FINISHED";
  statusText: string;
  teamA: {
    name: string;
    shortName: string;
    flag: string;
    score: string;
    overs: string;
    isBatting: boolean;
  };
  teamB: {
    name: string;
    shortName: string;
    flag: string;
    score: string;
    overs: string;
    isBatting: boolean;
  };
  currentRunRate: number;
  requiredRunRate: number | null;
  targetRuns: number | null;
  partnership: string;
  recentBalls: string[];
  batsmen: [CricketPlayerStats, CricketPlayerStats];
  bowler: CricketBowlerStats;
  lastBallCommentary: string;
  lastEvent?: "FOUR" | "SIX" | "WICKET" | "SINGLE" | "DOT";
  poolA: number;
  poolB: number;
  totalVolume: number;
  peerBettorsCount: number;
  lockTime: string;
  isLive: boolean;
}

// In-memory persistent state across API requests for smooth ball-by-ball simulation
let matchState: CricketMatchFeed[] = [
  {
    id: "match-ind-aus",
    contractMatchId: 1,
    tournament: "ICC T20 Championship • Super 8",
    format: "T20",
    venue: "Melbourne Cricket Ground (MCG)",
    status: "LIVE",
    statusText: "India require 22 runs in 14 balls to win",
    teamA: {
      name: "India",
      shortName: "IND",
      flag: "🇮🇳",
      score: "168/4",
      overs: "17.4",
      isBatting: true,
    },
    teamB: {
      name: "Australia",
      shortName: "AUS",
      flag: "🇦🇺",
      score: "189/6",
      overs: "20.0",
      isBatting: false,
    },
    currentRunRate: 9.51,
    requiredRunRate: 9.43,
    targetRuns: 190,
    partnership: "38 (19 balls)",
    recentBalls: ["1", "4", "•", "6", "1", "2"],
    batsmen: [
      {
        name: "Virat Kohli",
        runs: 68,
        balls: 44,
        fours: 6,
        sixes: 2,
        strikeRate: 154.5,
        isStriker: true,
      },
      {
        name: "Hardik Pandya",
        runs: 26,
        balls: 13,
        fours: 2,
        sixes: 2,
        strikeRate: 200.0,
        isStriker: false,
      },
    ],
    bowler: {
      name: "Mitchell Starc",
      overs: "3.4",
      maidens: 0,
      runs: 34,
      wickets: 2,
      economy: 9.27,
    },
    lastBallCommentary: "Starc delivers a searing 146.4 km/h yorker into the pads, Kohli flicks it deftly to deep square leg for a sharp double!",
    lastEvent: "SINGLE",
    poolA: 18450,
    poolB: 14200,
    totalVolume: 32650,
    peerBettorsCount: 428,
    lockTime: "Live in Progress",
    isLive: true,
  },
  {
    id: "match-csk-mi",
    contractMatchId: 2,
    tournament: "IPL Premier League • El Clásico",
    format: "T20",
    venue: "Wankhede Stadium, Mumbai",
    status: "LIVE",
    statusText: "CSK batting in 1st Innings • Solid Foundation",
    teamA: {
      name: "Chennai Super Kings",
      shortName: "CSK",
      flag: "🦁",
      score: "138/2",
      overs: "14.2",
      isBatting: true,
    },
    teamB: {
      name: "Mumbai Indians",
      shortName: "MI",
      flag: "🔵",
      score: "Yet to bat",
      overs: "-",
      isBatting: false,
    },
    currentRunRate: 9.63,
    requiredRunRate: null,
    targetRuns: null,
    partnership: "52 (31 balls)",
    recentBalls: ["1", "•", "4", "1", "1", "•"],
    batsmen: [
      {
        name: "Ruturaj Gaikwad",
        runs: 62,
        balls: 41,
        fours: 7,
        sixes: 1,
        strikeRate: 151.2,
        isStriker: true,
      },
      {
        name: "Shivam Dube",
        runs: 31,
        balls: 18,
        fours: 1,
        sixes: 3,
        strikeRate: 172.2,
        isStriker: false,
      },
    ],
    bowler: {
      name: "Jasprit Bumrah",
      overs: "2.2",
      maidens: 0,
      runs: 16,
      wickets: 1,
      economy: 6.85,
    },
    lastBallCommentary: "Bumrah with an unplayable off-cutter, Gaikwad attempts to drive through cover but is beaten by the seam movement!",
    lastEvent: "DOT",
    poolA: 26400,
    poolB: 23150,
    totalVolume: 49550,
    peerBettorsCount: 682,
    lockTime: "Live in Progress",
    isLive: true,
  },
  {
    id: "match-micro-over",
    contractMatchId: 3,
    tournament: "Live Micro-Predictor • IND vs AUS Over 18",
    format: "T20",
    venue: "Melbourne Cricket Ground",
    status: "LIVE",
    statusText: "Will Over 18 produce 11 or more runs?",
    teamA: {
      name: "Over 10.5 Runs (YES)",
      shortName: "OVER",
      flag: "⚡",
      score: "Current: 7 runs",
      overs: "4 balls done",
      isBatting: true,
    },
    teamB: {
      name: "Under 10.5 Runs (NO)",
      shortName: "UNDER",
      flag: "🛑",
      score: "Target: ≤ 10",
      overs: "2 balls left",
      isBatting: false,
    },
    currentRunRate: 10.5,
    requiredRunRate: null,
    targetRuns: 11,
    partnership: "4 balls remaining",
    recentBalls: ["1", "4", "•", "2"],
    batsmen: [
      {
        name: "V. Kohli",
        runs: 68,
        balls: 44,
        fours: 6,
        sixes: 2,
        strikeRate: 154.5,
        isStriker: true,
      },
      {
        name: "H. Pandya",
        runs: 26,
        balls: 13,
        fours: 2,
        sixes: 2,
        strikeRate: 200.0,
        isStriker: false,
      },
    ],
    bowler: {
      name: "M. Starc",
      overs: "Over 18",
      maidens: 0,
      runs: 7,
      wickets: 0,
      economy: 10.5,
    },
    lastBallCommentary: "2 balls remain in the 18th over! 4 runs needed on the YES pool for parity.",
    lastEvent: "SINGLE",
    poolA: 5200,
    poolB: 4100,
    totalVolume: 9300,
    peerBettorsCount: 144,
    lockTime: "Ends in 45 sec",
    isLive: true,
  },
  {
    id: "match-eng-sa",
    contractMatchId: 4,
    tournament: "Lord's International Series",
    format: "ODI",
    venue: "Lord's Cricket Ground, London",
    status: "UPCOMING",
    statusText: "Toss at 2:00 PM BST • Expected clear skies",
    teamA: {
      name: "England",
      shortName: "ENG",
      flag: "🦁",
      score: "Starts Soon",
      overs: "50 Ov",
      isBatting: false,
    },
    teamB: {
      name: "South Africa",
      shortName: "SA",
      flag: "🇿🇦",
      score: "Starts Soon",
      overs: "50 Ov",
      isBatting: false,
    },
    currentRunRate: 0,
    requiredRunRate: null,
    targetRuns: null,
    partnership: "-",
    recentBalls: [],
    batsmen: [
      {
        name: "Jos Buttler (c)",
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isStriker: true,
      },
      {
        name: "Phil Salt",
        runs: 0,
        balls: 0,
        fours: 0,
        sixes: 0,
        strikeRate: 0,
        isStriker: false,
      },
    ],
    bowler: {
      name: "Kagiso Rabada",
      overs: "0.0",
      maidens: 0,
      runs: 0,
      wickets: 0,
      economy: 0,
    },
    lastBallCommentary: "Pitch report: Firm surface with slight grass covering, ideal for batting with good pace and bounce.",
    poolA: 11200,
    poolB: 9800,
    totalVolume: 21000,
    peerBettorsCount: 310,
    lockTime: "Tomorrow at 2:30 PM",
    isLive: false,
  },
];

let lastTickTime = Date.now();

// Advance real-time cricket simulation
function tickCricketSimulation() {
  const now = Date.now();
  // Update state every 2 seconds
  if (now - lastTickTime < 1800) {
    return;
  }
  lastTickTime = now;

  // Simulate India vs Australia match ball advancement
  const indMatch = matchState.find((m) => m.id === "match-ind-aus");
  if (indMatch && indMatch.isLive) {
    const ballPossibilities: Array<"•" | "1" | "2" | "4" | "6" | "W"> = [
      "1", "2", "4", "•", "1", "6", "1", "•", "2"
    ];
    const outcome = ballPossibilities[Math.floor(Math.random() * ballPossibilities.length)];

    // Parse current overs
    const [ovStr, ballStr] = indMatch.teamA.overs.split(".");
    let ov = parseInt(ovStr, 10);
    let ball = parseInt(ballStr, 10) + 1;

    let runsScored = 0;
    let eventType: "FOUR" | "SIX" | "WICKET" | "SINGLE" | "DOT" = "DOT";

    if (outcome === "4") {
      runsScored = 4;
      eventType = "FOUR";
      indMatch.batsmen[0].fours += 1;
      indMatch.lastBallCommentary = "CRACK! Short and wide outside off, carved powerfully through extra cover for a boundary! What a shot!";
    } else if (outcome === "6") {
      runsScored = 6;
      eventType = "SIX";
      indMatch.batsmen[0].sixes += 1;
      indMatch.lastBallCommentary = "DISPATCHED INTO THE STANDS! Maximum! Clean strike over long-on, sending the MCG crowd into delirium!";
    } else if (outcome === "W") {
      runsScored = 0;
      eventType = "WICKET";
      indMatch.bowler.wickets += 1;
      indMatch.lastBallCommentary = "TIMBER! Starc rattles the stumps with a toe-crushing 149 km/h yorker! Huge breakthrough for Australia!";
    } else if (outcome === "1") {
      runsScored = 1;
      eventType = "SINGLE";
      indMatch.lastBallCommentary = "Pushed into the gap at mid-wicket for a sensible single to rotate the strike.";
    } else if (outcome === "2") {
      runsScored = 2;
      eventType = "SINGLE";
      indMatch.lastBallCommentary = "Worked softly into deep backward square, exceptional running between the wickets converts one into two!";
    } else {
      indMatch.lastBallCommentary = "Beaten by the bounce! Good length ball outside off, swinging away past the edge.";
    }

    indMatch.lastEvent = eventType;
    indMatch.batsmen[0].runs += runsScored;
    indMatch.batsmen[0].balls += 1;
    indMatch.batsmen[0].strikeRate = +(
      (indMatch.batsmen[0].runs / indMatch.batsmen[0].balls) *
      100
    ).toFixed(1);

    indMatch.bowler.runs += runsScored;

    // Parse score
    const [scoreRuns, scoreWkts] = indMatch.teamA.score.split("/");
    const newRuns = parseInt(scoreRuns, 10) + runsScored;
    const newWkts = outcome === "W" ? parseInt(scoreWkts, 10) + 1 : parseInt(scoreWkts, 10);
    indMatch.teamA.score = `${newRuns}/${newWkts}`;

    if (ball >= 6) {
      ov += 1;
      ball = 0;
      // Strike rotates on over end
      indMatch.batsmen[0].isStriker = !indMatch.batsmen[0].isStriker;
      indMatch.batsmen[1].isStriker = !indMatch.batsmen[1].isStriker;
      const temp = indMatch.batsmen[0];
      indMatch.batsmen[0] = indMatch.batsmen[1];
      indMatch.batsmen[1] = temp;
    }

    indMatch.teamA.overs = `${ov}.${ball}`;
    indMatch.bowler.overs = `${ov}.${ball}`;
    const totalOvers = ov + ball / 6;
    indMatch.currentRunRate = +(newRuns / Math.max(1, totalOvers)).toFixed(2);

    const needed = (indMatch.targetRuns || 190) - newRuns;
    const ballsRemaining = Math.max(1, 120 - (ov * 6 + ball));
    indMatch.requiredRunRate = +((needed / ballsRemaining) * 6).toFixed(2);
    indMatch.statusText = `India require ${needed} runs in ${ballsRemaining} balls to win`;

    // Push into recent balls (keep last 6)
    indMatch.recentBalls.push(outcome);
    if (indMatch.recentBalls.length > 7) {
      indMatch.recentBalls.shift();
    }

    // Dynamic peer orders: live liquidity reacts to match flow
    const peerBetAmount = [25, 50, 100, 200][Math.floor(Math.random() * 4)];
    if (runsScored >= 4) {
      indMatch.poolA += peerBetAmount * 2;
      indMatch.poolB += peerBetAmount;
    } else if (outcome === "W") {
      indMatch.poolB += peerBetAmount * 3;
    } else {
      indMatch.poolA += peerBetAmount;
      indMatch.poolB += peerBetAmount;
    }
    indMatch.totalVolume = indMatch.poolA + indMatch.poolB;
    indMatch.peerBettorsCount += Math.floor(Math.random() * 2) + 1;
  }
}

export async function GET() {
  tickCricketSimulation();

  return NextResponse.json(
    {
      success: true,
      data: matchState,
      telemetry: {
        networkLatencyMs: Math.floor(Math.random() * 8) + 11, // 11ms - 19ms
        fastFeedStatus: "STREAMING_LIVE",
        nodeLocation: "UltraFast-Edge-Mumbai-MCG",
        activePeersOnline: 3412,
        syncTimestamp: Date.now(),
      },
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Data-Stream": "FAST_EDGE_CRICKET_V2",
      },
    }
  );
}
