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

export interface DeliveryTelemetry {
  deliveryId: string;
  overNumber: number;
  ballNumber: number;
  runs: number;
  isWicket: boolean;
  isBoundary: boolean;
  speedKmh: number;
  pitchLine: "YORKER" | "GOOD_LENGTH" | "SHORT" | "FULL_TOSS";
  shotZone: "COVER" | "MID_WICKET" | "STRAIGHT" | "FINE_LEG" | "POINT";
  currentOverRuns: number;
  eventLabel: "FOUR" | "SIX" | "WICKET" | "SINGLE" | "DOT";
  commentary: string;
  timestamp: number;
}

export interface NextBallPools {
  dotOrWicket: number;
  runs1or2: number;
  boundary: number;
}

export interface CurrentOverMarket {
  overNumber: number;
  targetRuns: number;
  currentRuns: number;
  ballsCompleted: number;
  overPool: number;
  underPool: number;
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
  latestDelivery: DeliveryTelemetry;
  nextBallPools: NextBallPools;
  currentOverMarket: CurrentOverMarket;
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
    latestDelivery: {
      deliveryId: "del-17.4-init",
      overNumber: 18,
      ballNumber: 4,
      runs: 2,
      isWicket: false,
      isBoundary: false,
      speedKmh: 146.4,
      pitchLine: "YORKER",
      shotZone: "MID_WICKET",
      currentOverRuns: 7,
      eventLabel: "SINGLE",
      commentary: "Starc delivers a searing 146.4 km/h yorker into the pads, Kohli flicks it deftly to deep square leg for a sharp double!",
      timestamp: Date.now(),
    },
    nextBallPools: {
      dotOrWicket: 420,
      runs1or2: 480,
      boundary: 350,
    },
    currentOverMarket: {
      overNumber: 18,
      targetRuns: 10.5,
      currentRuns: 7,
      ballsCompleted: 4,
      overPool: 620,
      underPool: 580,
    },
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
    latestDelivery: {
      deliveryId: "del-14.2-init",
      overNumber: 15,
      ballNumber: 2,
      runs: 0,
      isWicket: false,
      isBoundary: false,
      speedKmh: 141.2,
      pitchLine: "GOOD_LENGTH",
      shotZone: "POINT",
      currentOverRuns: 1,
      eventLabel: "DOT",
      commentary: "Bumrah with an unplayable off-cutter, Gaikwad attempts to drive through cover but is beaten by the seam movement!",
      timestamp: Date.now(),
    },
    nextBallPools: {
      dotOrWicket: 510,
      runs1or2: 430,
      boundary: 390,
    },
    currentOverMarket: {
      overNumber: 15,
      targetRuns: 9.5,
      currentRuns: 1,
      ballsCompleted: 2,
      overPool: 490,
      underPool: 530,
    },
    poolA: 26400,
    poolB: 23150,
    totalVolume: 49550,
    peerBettorsCount: 682,
    lockTime: "Live in Progress",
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
    latestDelivery: {
      deliveryId: "del-pre-match",
      overNumber: 1,
      ballNumber: 0,
      runs: 0,
      isWicket: false,
      isBoundary: false,
      speedKmh: 140,
      pitchLine: "GOOD_LENGTH",
      shotZone: "STRAIGHT",
      currentOverRuns: 0,
      eventLabel: "DOT",
      commentary: "Match starting soon at Lord's Ground.",
      timestamp: Date.now(),
    },
    nextBallPools: {
      dotOrWicket: 300,
      runs1or2: 300,
      boundary: 300,
    },
    currentOverMarket: {
      overNumber: 1,
      targetRuns: 8.5,
      currentRuns: 0,
      ballsCompleted: 0,
      overPool: 350,
      underPool: 350,
    },
    poolA: 11200,
    poolB: 9800,
    totalVolume: 21000,
    peerBettorsCount: 310,
    lockTime: "Tomorrow at 2:30 PM",
    isLive: false,
  },
];

let lastTickTime = Date.now();
let deliveryCounter = 100;

// Advance real-time cricket simulation
function tickCricketSimulation() {
  const now = Date.now();
  // Update state every 2.4 seconds
  if (now - lastTickTime < 2400) {
    return;
  }
  lastTickTime = now;
  deliveryCounter += 1;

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
    let speedKmh = +(138 + Math.random() * 14).toFixed(1);
    let pitchLine: "YORKER" | "GOOD_LENGTH" | "SHORT" | "FULL_TOSS" = "GOOD_LENGTH";
    let shotZone: "COVER" | "MID_WICKET" | "STRAIGHT" | "FINE_LEG" | "POINT" = "COVER";

    if (outcome === "4") {
      runsScored = 4;
      eventType = "FOUR";
      pitchLine = "FULL_TOSS";
      shotZone = "COVER";
      indMatch.batsmen[0].fours += 1;
      indMatch.lastBallCommentary = "CRACK! Slices through cover for a boundary! What a shot!";
    } else if (outcome === "6") {
      runsScored = 6;
      eventType = "SIX";
      pitchLine = "SHORT";
      shotZone = "MID_WICKET";
      indMatch.batsmen[0].sixes += 1;
      indMatch.lastBallCommentary = "DISPATCHED INTO THE STANDS! Maximum over mid-wicket into the MCG crowd!";
    } else if (outcome === "W") {
      runsScored = 0;
      eventType = "WICKET";
      pitchLine = "YORKER";
      shotZone = "STRAIGHT";
      indMatch.bowler.wickets += 1;
      indMatch.lastBallCommentary = "TIMBER! Starc rattles the stumps with a toe-crushing yorker! Huge wicket!";
    } else if (outcome === "1") {
      runsScored = 1;
      eventType = "SINGLE";
      pitchLine = "GOOD_LENGTH";
      shotZone = "MID_WICKET";
      indMatch.lastBallCommentary = "Pushed softly into the gap at mid-wicket for a sharp single.";
    } else if (outcome === "2") {
      runsScored = 2;
      eventType = "SINGLE";
      pitchLine = "GOOD_LENGTH";
      shotZone = "FINE_LEG";
      indMatch.lastBallCommentary = "Worked into deep backward square, brilliant running converts one into two!";
    } else {
      runsScored = 0;
      eventType = "DOT";
      pitchLine = "GOOD_LENGTH";
      shotZone = "POINT";
      indMatch.lastBallCommentary = "Beaten by the bounce! Good length ball outside off, swung past the edge.";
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

    // Update Over Market runs
    indMatch.currentOverMarket.currentRuns += runsScored;
    indMatch.currentOverMarket.ballsCompleted = ball;

    // Delivery telemetry object for instant autonomous bet settlement
    const currentDelivery: DeliveryTelemetry = {
      deliveryId: `del-${ov}.${ball}-${deliveryCounter}`,
      overNumber: ov + 1,
      ballNumber: ball,
      runs: runsScored,
      isWicket: outcome === "W",
      isBoundary: runsScored === 4 || runsScored === 6,
      speedKmh,
      pitchLine,
      shotZone,
      currentOverRuns: indMatch.currentOverMarket.currentRuns,
      eventLabel: eventType,
      commentary: indMatch.lastBallCommentary,
      timestamp: Date.now(),
    };
    indMatch.latestDelivery = currentDelivery;

    // Strike rotation & over completion
    if (ball >= 6) {
      ov += 1;
      ball = 0;
      // Strike rotates on over end
      indMatch.batsmen[0].isStriker = !indMatch.batsmen[0].isStriker;
      indMatch.batsmen[1].isStriker = !indMatch.batsmen[1].isStriker;
      const temp = indMatch.batsmen[0];
      indMatch.batsmen[0] = indMatch.batsmen[1];
      indMatch.batsmen[1] = temp;

      // Reset over market for the new over!
      indMatch.currentOverMarket = {
        overNumber: ov + 1,
        targetRuns: 10.5,
        currentRuns: 0,
        ballsCompleted: 0,
        overPool: Math.floor(Math.random() * 200) + 500,
        underPool: Math.floor(Math.random() * 200) + 500,
      };
    }

    indMatch.teamA.overs = `${ov}.${ball}`;
    indMatch.bowler.overs = `${ov}.${ball}`;
    const totalOvers = ov + ball / 6;
    indMatch.currentRunRate = +(newRuns / Math.max(1, totalOvers)).toFixed(2);

    const needed = (indMatch.targetRuns || 190) - newRuns;
    const ballsRemaining = Math.max(1, 120 - (ov * 6 + ball));
    indMatch.requiredRunRate = +((needed / ballsRemaining) * 6).toFixed(2);
    indMatch.statusText = `India require ${needed} runs in ${ballsRemaining} balls to win`;

    // Push into recent balls (keep last 7)
    indMatch.recentBalls.push(outcome);
    if (indMatch.recentBalls.length > 7) {
      indMatch.recentBalls.shift();
    }

    // Dynamic peer orders for Next Ball Pools
    indMatch.nextBallPools = {
      dotOrWicket: Math.floor(Math.random() * 150) + 380,
      runs1or2: Math.floor(Math.random() * 150) + 420,
      boundary: Math.floor(Math.random() * 150) + 300,
    };

    // Dynamic peer orders for Match Pool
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
        networkLatencyMs: Math.floor(Math.random() * 6) + 11, // 11ms - 17ms
        fastFeedStatus: "STREAMING_LIVE",
        nodeLocation: "UltraFast-Edge-Melbourne-MCG",
        activePeersOnline: 3412,
        syncTimestamp: Date.now(),
      },
    },
    {
      headers: {
        "Cache-Control": "no-store, max-age=0",
        "X-Data-Stream": "FAST_EDGE_CRICKET_V3",
      },
    }
  );
}
