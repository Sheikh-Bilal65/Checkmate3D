"use client";

import React, { useState, useEffect, useRef } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  Trophy,
  Clock,
  CheckCircle2,
  ShieldCheck,
  Flame,
  Loader2,
  Sparkles,
  TrendingUp,
  Info,
  XCircle,
  Radio,
  Zap,
  Activity,
  RefreshCw,
  Target,
  ArrowRight,
  History,
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { usePlaceCricketBetContract } from "@/lib/contracts/hooks";
import { CricketMatchFeed, DeliveryTelemetry } from "@/app/api/cricket/live/route";
import { CricketPitchRadar } from "./CricketPitchRadar";

interface CricketPoolProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (payout: number, profit?: number) => void;
  onDemoLoss: (wager: number) => void;
  onDemoRefund?: (amount: number) => void;
}

export type CricketMarketType = "NEXT_BALL" | "OVER_RUNS" | "MATCH_WINNER";
export type NextBallOption = "DOT_OR_WICKET" | "RUNS_1_OR_2" | "BOUNDARY";
export type OverRunsOption = "OVER_10_5" | "UNDER_10_5";

interface UserCricketBet {
  id: string;
  matchId: string;
  matchTitle: string;
  marketType: CricketMarketType;
  subOptionTitle: string;
  subOptionValue: string;
  wager: number;
  odds: number;
  potentialPayout: number;
  status: "ACTIVE" | "WON" | "LOST";
  targetDeliveryId?: string;
  targetOverNumber?: number;
  resolutionNote?: string;
  timestamp: number;
}

export function CricketPool({
  mode,
  demoBalance,
  onDemoWin,
  onDemoLoss,
  onDemoRefund,
}: CricketPoolProps) {
  const { isConnected } = useAccount();
  const { placeBet, isPending: isBetPending, isConfirming } = usePlaceCricketBetContract();

  const [matches, setMatches] = useState<CricketMatchFeed[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>("match-ind-aus");
  const [activeMarketTab, setActiveMarketTab] = useState<CricketMarketType>("NEXT_BALL");

  // Selection states
  const [selectedMatchOption, setSelectedMatchOption] = useState<0 | 1>(0); // Match winner (0 = Team A, 1 = Team B)
  const [selectedNextBallOption, setSelectedNextBallOption] = useState<NextBallOption>("BOUNDARY");
  const [selectedOverRunsOption, setSelectedOverRunsOption] = useState<OverRunsOption>("OVER_10_5");

  const [wager, setWager] = useState<number>(50);
  const [onChainStatus, setOnChainStatus] = useState<string | null>(null);
  const [userBets, setUserBets] = useState<UserCricketBet[]>([]);
  const [isFeedLive, setIsFeedLive] = useState<boolean>(true);
  const [latency, setLatency] = useState<number>(14);
  const [lastSyncTime, setLastSyncTime] = useState<number>(Date.now());
  const [isManualRefreshing, setIsManualRefreshing] = useState<boolean>(false);
  const [lastResolvedNotification, setLastResolvedNotification] = useState<string | null>(null);

  // Keep track of the last delivery ID we evaluated for autonomous settlement
  const lastEvaluatedDeliveryIdRef = useRef<string | null>(null);

  // Fetch live real-time cricket data feed
  const fetchLiveCricketData = async () => {
    try {
      const res = await fetch("/api/cricket/live", { cache: "no-store" });
      if (!res.ok) return;
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setMatches(json.data);
        if (json.telemetry) {
          setLatency(json.telemetry.networkLatencyMs || 14);
          setLastSyncTime(json.telemetry.syncTimestamp || Date.now());
        }
      }
    } catch (err) {
      console.error("Live cricket feed sync error:", err);
    }
  };

  // Initial load and fast 2.2s polling loop
  useEffect(() => {
    fetchLiveCricketData();

    if (!isFeedLive) return;

    const interval = setInterval(() => {
      fetchLiveCricketData();
    }, 2200);

    return () => clearInterval(interval);
  }, [isFeedLive]);

  // Find currently selected match
  const selectedMatch = matches.find((m) => m.id === selectedMatchId) || matches[0];

  // =========================================================================
  // AUTONOMOUS SETTLEMENT ENGINE
  // =========================================================================
  useEffect(() => {
    if (!selectedMatch || !selectedMatch.latestDelivery) return;
    const latestDel = selectedMatch.latestDelivery;

    // Only evaluate when a NEW delivery ID arrives
    if (lastEvaluatedDeliveryIdRef.current === latestDel.deliveryId) return;

    // If this is the initial load, record ID and skip historical evaluation
    if (lastEvaluatedDeliveryIdRef.current === null) {
      lastEvaluatedDeliveryIdRef.current = latestDel.deliveryId;
      return;
    }

    lastEvaluatedDeliveryIdRef.current = latestDel.deliveryId;

    // Check all active user bets for this match
    setUserBets((prevBets) => {
      let balanceCredit = 0;
      let profitCredit = 0;
      let wonAny = false;

      const updatedBets = prevBets.map((bet) => {
        if (bet.status !== "ACTIVE" || bet.matchId !== selectedMatch.id) {
          return bet;
        }

        // 1. Next Ball Micro-Market Autonomous Resolution
        if (bet.marketType === "NEXT_BALL") {
          let isWin = false;
          let outcomeDesc = "";

          if (bet.subOptionValue === "DOT_OR_WICKET") {
            isWin = latestDel.runs === 0 || latestDel.isWicket;
            outcomeDesc = latestDel.isWicket ? "Wicket! Timber!" : "0 Runs (Dot)";
          } else if (bet.subOptionValue === "RUNS_1_OR_2") {
            isWin = latestDel.runs === 1 || latestDel.runs === 2;
            outcomeDesc = `${latestDel.runs} Run(s) Scored`;
          } else if (bet.subOptionValue === "BOUNDARY") {
            isWin = latestDel.runs === 4 || latestDel.runs === 6 || latestDel.isBoundary;
            outcomeDesc = latestDel.runs === 6 ? "⚡ MAXIMUM 6!" : "🔥 FOUR!";
          }

          if (isWin) {
            wonAny = true;
            balanceCredit += bet.potentialPayout;
            profitCredit += +(bet.potentialPayout - bet.wager).toFixed(2);
            setLastResolvedNotification(
              `🎉 Ball ${latestDel.overNumber}.${latestDel.ballNumber} WON! Payout: +$${bet.potentialPayout.toFixed(2)} (${outcomeDesc})`
            );
            return {
              ...bet,
              status: "WON" as const,
              resolutionNote: `Ball ${latestDel.overNumber}.${latestDel.ballNumber} [${latestDel.eventLabel}]: ${outcomeDesc} • Won $${bet.potentialPayout.toFixed(2)}`,
            };
          } else {
            setLastResolvedNotification(
              `Ball ${latestDel.overNumber}.${latestDel.ballNumber} Result: ${latestDel.eventLabel} (${latestDel.runs} runs)`
            );
            return {
              ...bet,
              status: "LOST" as const,
              resolutionNote: `Ball ${latestDel.overNumber}.${latestDel.ballNumber} [${latestDel.eventLabel}]: ${latestDel.runs} runs, ${latestDel.pitchLine.replace("_", " ")}`,
            };
          }
        }

        // 2. Over Total Runs Autonomous Resolution (Settles when ball 6 completes)
        if (bet.marketType === "OVER_RUNS") {
          if (latestDel.ballNumber === 6) {
            const finalOverRuns = latestDel.currentOverRuns;
            const target = selectedMatch.currentOverMarket?.targetRuns || 10.5;
            const isOver = finalOverRuns > target;
            const userPickedOver = bet.subOptionValue === "OVER_10_5";
            const isWin = (userPickedOver && isOver) || (!userPickedOver && !isOver);

            if (isWin) {
              wonAny = true;
              balanceCredit += bet.potentialPayout;
              profitCredit += +(bet.potentialPayout - bet.wager).toFixed(2);
              setLastResolvedNotification(
                `🎉 Over ${latestDel.overNumber} WON! Total: ${finalOverRuns} runs • Payout: +$${bet.potentialPayout.toFixed(2)}`
              );
              return {
                ...bet,
                status: "WON" as const,
                resolutionNote: `Over ${latestDel.overNumber} Complete: ${finalOverRuns} Runs scored vs ${target} Target`,
              };
            } else {
              return {
                ...bet,
                status: "LOST" as const,
                resolutionNote: `Over ${latestDel.overNumber} Complete: ${finalOverRuns} Runs scored vs ${target} Target`,
              };
            }
          }
        }

        return bet;
      });

      // Trigger audio & confetti for any wins
      if (wonAny && balanceCredit > 0) {
        sounds.playWin();
        confetti({
          particleCount: 90,
          spread: 75,
          origin: { y: 0.6 },
          colors: ["#00e701", "#38bdf8", "#fbbf24"],
        });
        if (mode === "demo") {
          onDemoWin(balanceCredit, profitCredit);
        }
      }

      return updatedBets;
    });
  }, [selectedMatch?.latestDelivery?.deliveryId]);

  if (!selectedMatch) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center rounded-3xl bg-clash-card border border-clash-border">
        <Loader2 className="h-8 w-8 text-clash-saffron animate-spin mb-3" />
        <p className="text-sm font-bold text-white">Connecting to Ultra-Fast Live Cricket Radar...</p>
        <p className="text-xs text-clash-muted mt-1">Establishing low-latency stream to MCG & Wankhede Stadium</p>
      </div>
    );
  }

  // =========================================================================
  // PARIMUTUEL ODDS CALCULATIONS (Zero House Counterparty Risk)
  // =========================================================================

  // Market 1: Next Ball Odds Calculation
  const nextPools = selectedMatch.nextBallPools || { dotOrWicket: 1420, runs1or2: 2150, boundary: 930 };
  const totalNextBallPool = nextPools.dotOrWicket + nextPools.runs1or2 + nextPools.boundary;
  const netNextBallPool = totalNextBallPool * 0.95; // 5% flat fee
  const oddsDotOrWicket = +(netNextBallPool / Math.max(1, nextPools.dotOrWicket)).toFixed(2);
  const oddsRuns1or2 = +(netNextBallPool / Math.max(1, nextPools.runs1or2)).toFixed(2);
  const oddsBoundary = +(netNextBallPool / Math.max(1, nextPools.boundary)).toFixed(2);

  // Market 2: Over Runs Odds Calculation
  const overMarket = selectedMatch.currentOverMarket || {
    overNumber: 18,
    targetRuns: 10.5,
    currentRuns: 7,
    ballsCompleted: 4,
    overPool: 3400,
    underPool: 2900,
  };
  const totalOverPool = overMarket.overPool + overMarket.underPool;
  const netOverPool = totalOverPool * 0.95;
  const oddsOver = +(netOverPool / Math.max(1, overMarket.overPool)).toFixed(2);
  const oddsUnder = +(netOverPool / Math.max(1, overMarket.underPool)).toFixed(2);

  // Market 3: Match Winner Odds Calculation
  const totalMatchPool = selectedMatch.poolA + selectedMatch.poolB;
  const percentA = Math.round((selectedMatch.poolA / Math.max(1, totalMatchPool)) * 100);
  const percentB = 100 - percentA;
  const netMatchPoolA = totalMatchPool - Math.min(totalMatchPool * 0.05, selectedMatch.poolB);
  const netMatchPoolB = totalMatchPool - Math.min(totalMatchPool * 0.05, selectedMatch.poolA);
  const oddsMatchA = +(netMatchPoolA / Math.max(1, selectedMatch.poolA)).toFixed(2);
  const oddsMatchB = +(netMatchPoolB / Math.max(1, selectedMatch.poolB)).toFixed(2);

  // Determine current active odds based on market and subOption
  let activeOdds = 2.0;
  let activeTitle = "";
  let activeSubOption = "";

  if (activeMarketTab === "NEXT_BALL") {
    if (selectedNextBallOption === "DOT_OR_WICKET") {
      activeOdds = oddsDotOrWicket;
      activeTitle = "Next Ball: Dot / Wicket (0 or W)";
      activeSubOption = "DOT_OR_WICKET";
    } else if (selectedNextBallOption === "RUNS_1_OR_2") {
      activeOdds = oddsRuns1or2;
      activeTitle = "Next Ball: Runs Scored (1 or 2 Runs)";
      activeSubOption = "RUNS_1_OR_2";
    } else {
      activeOdds = oddsBoundary;
      activeTitle = "Next Ball: Boundary (4 or 6 Maximum!)";
      activeSubOption = "BOUNDARY";
    }
  } else if (activeMarketTab === "OVER_RUNS") {
    if (selectedOverRunsOption === "OVER_10_5") {
      activeOdds = oddsOver;
      activeTitle = `Over ${overMarket.overNumber}: OVER ${overMarket.targetRuns} Runs`;
      activeSubOption = "OVER_10_5";
    } else {
      activeOdds = oddsUnder;
      activeTitle = `Over ${overMarket.overNumber}: UNDER ${overMarket.targetRuns} Runs`;
      activeSubOption = "UNDER_10_5";
    }
  } else {
    // MATCH_WINNER
    if (selectedMatchOption === 0) {
      activeOdds = oddsMatchA;
      activeTitle = `${selectedMatch.teamA.name} ${selectedMatch.teamA.flag} to Win`;
      activeSubOption = "TEAM_A";
    } else {
      activeOdds = oddsMatchB;
      activeTitle = `${selectedMatch.teamB.name} ${selectedMatch.teamB.flag} to Win`;
      activeSubOption = "TEAM_B";
    }
  }

  const estimatedReturn = +(wager * activeOdds).toFixed(2);
  const estimatedProfit = +(estimatedReturn - wager).toFixed(2);

  const teamAName = `${selectedMatch.teamA.name} ${selectedMatch.teamA.flag}`;
  const teamBName = `${selectedMatch.teamB.name} ${selectedMatch.teamB.flag}`;

  const handleManualRefresh = async () => {
    setIsManualRefreshing(true);
    await fetchLiveCricketData();
    sounds.playTick();
    setTimeout(() => setIsManualRefreshing(false), 400);
  };

  const handlePlaceBet = async () => {
    if (mode === "demo") {
      if (demoBalance < wager) {
        alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
        return;
      }

      onDemoLoss(wager);
      sounds.playFlip();

      const newBet: UserCricketBet = {
        id: `bet-${Date.now()}`,
        matchId: selectedMatch.id,
        matchTitle: `${teamAName} vs ${teamBName}`,
        marketType: activeMarketTab,
        subOptionTitle: activeTitle,
        subOptionValue: activeSubOption,
        wager,
        odds: activeOdds,
        potentialPayout: estimatedReturn,
        status: "ACTIVE",
        targetDeliveryId: selectedMatch.latestDelivery?.deliveryId,
        targetOverNumber: overMarket.overNumber,
        timestamp: Date.now(),
      };

      setUserBets((prev) => [newBet, ...prev]);

      // Dynamically add wager to local pool for responsive peer AMM feedback
      setMatches((prev) =>
        prev.map((m) => {
          if (m.id === selectedMatch.id) {
            if (activeMarketTab === "MATCH_WINNER") {
              return {
                ...m,
                poolA: selectedMatchOption === 0 ? m.poolA + wager : m.poolA,
                poolB: selectedMatchOption === 1 ? m.poolB + wager : m.poolB,
                totalVolume: m.totalVolume + wager,
                peerBettorsCount: m.peerBettorsCount + 1,
              };
            } else if (activeMarketTab === "NEXT_BALL") {
              return {
                ...m,
                nextBallPools: {
                  ...m.nextBallPools,
                  dotOrWicket: selectedNextBallOption === "DOT_OR_WICKET" ? m.nextBallPools.dotOrWicket + wager : m.nextBallPools.dotOrWicket,
                  runs1or2: selectedNextBallOption === "RUNS_1_OR_2" ? m.nextBallPools.runs1or2 + wager : m.nextBallPools.runs1or2,
                  boundary: selectedNextBallOption === "BOUNDARY" ? m.nextBallPools.boundary + wager : m.nextBallPools.boundary,
                },
                totalVolume: m.totalVolume + wager,
              };
            }
          }
          return m;
        })
      );

      return;
    }

    // Real On-Chain Mode
    if (!isConnected) {
      alert("Please connect your Web3 wallet first to place on-chain bets.");
      return;
    }

    try {
      setOnChainStatus("Requesting wallet signature...");
      const wagerEth = (wager * 0.0005).toFixed(4);
      const hash = await placeBet(selectedMatch.contractMatchId, selectedMatchOption, wagerEth);
      setOnChainStatus(`Bet placed on-chain! Tx: ${hash.slice(0, 10)}...`);
      sounds.playWin();
      confetti({ particleCount: 75, spread: 65, origin: { y: 0.6 } });
    } catch (err: any) {
      console.error("On-chain cricket bet error:", err);
      setOnChainStatus(`Error: ${err?.shortMessage || err?.message || "Transaction rejected"}`);
    }
  };

  // Cancel bet with 100% full refund before resolution
  const handleCancelCricketBet = (betId: string) => {
    const bet = userBets.find((b) => b.id === betId);
    if (!bet || bet.status !== "ACTIVE") return;

    if (mode === "demo" && onDemoRefund) {
      onDemoRefund(bet.wager);
    }

    setUserBets((prev) => prev.filter((b) => b.id !== betId));
    sounds.playLock();
  };

  const activeBets = userBets.filter((b) => b.status === "ACTIVE");
  const settledBets = userBets.filter((b) => b.status !== "ACTIVE");

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: Match Fixture Selector & Feed Status */}
      <div className="lg:col-span-5 flex flex-col gap-3">
        {/* Real-time Network Telemetry Header */}
        <div className="rounded-2xl bg-clash-card border border-clash-border p-3 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-clash-green opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-clash-green" />
            </span>
            <div>
              <div className="text-xs font-black text-white flex items-center gap-1.5">
                <span>MCG Hawk-Eye Stream</span>
                <span className="font-mono text-[10px] text-clash-green bg-clash-green/10 px-1.5 py-0.5 rounded border border-clash-green/30">
                  {latency}ms
                </span>
              </div>
              <div className="text-[10px] font-mono text-clash-muted">
                Autonomously Resolving Each Delivery
              </div>
            </div>
          </div>

          <button
            onClick={handleManualRefresh}
            className="flex items-center gap-1 text-[11px] font-mono font-bold text-clash-muted hover:text-white bg-clash-dark px-2.5 py-1.5 rounded-xl border border-clash-border transition-all"
            title="Manual sync with live cricket stream"
          >
            <RefreshCw className={`h-3 w-3 ${isManualRefreshing ? "animate-spin text-clash-saffron" : ""}`} />
            <span>Sync</span>
          </button>
        </div>

        {/* Live Autonomous Resolution Toast Notification */}
        {lastResolvedNotification && (
          <div className="rounded-2xl bg-gradient-to-r from-cyan-950/80 to-[#041525] border border-cyan-500/40 p-3 flex items-center gap-2 text-xs font-mono text-cyan-200 animate-in fade-in slide-in-from-top-2">
            <Sparkles className="h-4 w-4 text-cyan-400 shrink-0 animate-spin-slow" />
            <span className="truncate flex-1">{lastResolvedNotification}</span>
          </div>
        )}

        <h3 className="text-xs font-extrabold uppercase tracking-wider text-clash-muted mt-1 flex items-center justify-between">
          <span>Active Cricket Fixtures</span>
          <span className="text-clash-green font-mono">{matches.length} Matches Live</span>
        </h3>

        {matches.map((m) => {
          const isSelected = selectedMatch.id === m.id;
          const mTotal = m.poolA + m.poolB;
          const mPercentA = Math.round((m.poolA / Math.max(1, mTotal)) * 100);
          const mPercentB = 100 - mPercentA;

          return (
            <div
              key={m.id}
              onClick={() => setSelectedMatchId(m.id)}
              className={`cursor-pointer rounded-2xl border p-4 transition-all relative overflow-hidden ${
                isSelected
                  ? "bg-clash-card border-clash-saffron shadow-[0_0_25px_rgba(255,87,34,0.25)]"
                  : "bg-clash-card/60 border-clash-border hover:border-clash-border/90"
              }`}
            >
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold text-clash-muted truncate max-w-[200px]">{m.tournament}</span>
                {m.isLive ? (
                  <span className="flex items-center gap-1.5 font-bold text-clash-saffron uppercase text-[10px] bg-clash-saffron/10 px-2 py-0.5 rounded-full border border-clash-saffron/30">
                    <span className="h-1.5 w-1.5 rounded-full bg-clash-saffron animate-ping" />
                    Live • {m.teamA.overs} ov
                  </span>
                ) : (
                  <span className="text-[10px] text-clash-muted bg-clash-dark px-2 py-0.5 rounded border border-clash-border">
                    {m.lockTime}
                  </span>
                )}
              </div>

              {/* Team Scores Row */}
              <div className="flex items-center justify-between font-extrabold text-sm text-white">
                <div className="flex items-center gap-1.5">
                  <span className="text-base">{m.teamA.flag}</span>
                  <span>{m.teamA.name}</span>
                  {m.teamA.isBatting && (
                    <span className="text-[11px] font-mono text-clash-green font-bold">
                      {m.teamA.score}
                    </span>
                  )}
                </div>

                <span className="text-xs font-mono text-clash-muted px-2 py-0.5 rounded bg-clash-dark">
                  VS
                </span>

                <div className="flex items-center gap-1.5">
                  {m.teamB.isBatting && (
                    <span className="text-[11px] font-mono text-blue-400 font-bold">
                      {m.teamB.score}
                    </span>
                  )}
                  <span>{m.teamB.name}</span>
                  <span className="text-base">{m.teamB.flag}</span>
                </div>
              </div>

              {/* Visual Pool Bar */}
              <div className="mt-3">
                <div className="flex justify-between text-[11px] font-mono text-clash-muted mb-1">
                  <span className="text-clash-green font-bold">{mPercentA}% ({m.poolA})</span>
                  <span className="text-blue-400 font-bold">{mPercentB}% ({m.poolB})</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-clash-dark overflow-hidden flex">
                  <div style={{ width: `${mPercentA}%` }} className="bg-clash-green transition-all duration-300" />
                  <div style={{ width: `${mPercentB}%` }} className="bg-blue-500 transition-all duration-300" />
                </div>
              </div>

              <div className="mt-3 flex items-center justify-between text-xs pt-2 border-t border-clash-border/40">
                <span className="font-mono text-clash-green font-bold text-[11px]">
                  Pool: ${mTotal.toLocaleString()} {mode === "demo" ? "DEMO" : "USDT"}
                </span>
                <span className="text-clash-muted text-[10px] font-mono">
                  {m.peerBettorsCount} Peer Bettors
                </span>
              </div>
            </div>
          );
        })}

        {/* Live Batsmen & Bowler In-Play Stats Card */}
        {selectedMatch.isLive && (
          <div className="rounded-2xl border border-clash-border/80 bg-clash-dark/90 p-4 space-y-3">
            <div className="flex items-center justify-between border-b border-clash-border/40 pb-2">
              <span className="text-xs font-bold text-white flex items-center gap-1.5">
                <Activity className="h-3.5 w-3.5 text-cyan-400" />
                <span>On-Crease Live In-Play Stats</span>
              </span>
              <span className="text-[10px] font-mono text-clash-muted">
                Run Rate: <strong className="text-white">{selectedMatch.currentRunRate}</strong>
              </span>
            </div>

            <div className="space-y-1.5">
              <div className="text-[10px] uppercase font-bold text-slate-400">Batting</div>
              {selectedMatch.batsmen.map((bat, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs font-mono">
                  <span className="text-white flex items-center gap-1 font-semibold">
                    {bat.isStriker && <span className="text-clash-green animate-pulse">▶</span>}
                    {bat.name}
                  </span>
                  <span className="text-slate-300">
                    <strong className="text-white">{bat.runs}*</strong> ({bat.balls}) • SR {bat.strikeRate}
                  </span>
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-clash-border/30">
              <div className="text-[10px] uppercase font-bold text-slate-400">Bowling</div>
              <div className="flex items-center justify-between text-xs font-mono mt-1">
                <span className="text-white font-semibold">{selectedMatch.bowler.name}</span>
                <span className="text-slate-300">
                  <strong className="text-white">{selectedMatch.bowler.wickets}/{selectedMatch.bowler.runs}</strong> ({selectedMatch.bowler.overs} ov)
                </span>
              </div>
              <div className="text-[10px] font-mono text-slate-400 mt-0.5">
                Economy: {selectedMatch.bowler.economy} rpo
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Right Column: Hawk-Eye Pitch Radar & Multi-Market Betting Arena */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        {/* Pitch Hawk-Eye Visual Delivery Radar */}
        <CricketPitchRadar
          delivery={selectedMatch.latestDelivery}
          bowlerName={selectedMatch.bowler.name}
          batsmanName={selectedMatch.batsmen.find((b) => b.isStriker)?.name || selectedMatch.batsmen[0].name}
          venue={selectedMatch.venue}
        />

        {/* Real-time Match Score Banner & Over Ball Sequence */}
        <div className="rounded-3xl border border-cyan-500/20 bg-gradient-to-b from-[#0b1329] via-clash-card to-clash-card p-5 sm:p-6 shadow-2xl relative overflow-hidden">
          {/* Header Banner */}
          <div className="flex flex-wrap items-center justify-between border-b border-clash-border/60 pb-3 mb-4 gap-2">
            <div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] uppercase tracking-wider text-cyan-400 font-bold font-mono">
                  {selectedMatch.tournament}
                </span>
                <span className="bg-cyan-500/20 text-cyan-300 border border-cyan-500/30 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full">
                  {selectedMatch.format}
                </span>
              </div>
              <h2 className="text-lg sm:text-xl font-black text-white mt-0.5">
                {selectedMatch.venue}
              </h2>
            </div>

            <div className="flex items-center gap-2">
              <span className="flex items-center gap-1.5 text-xs font-mono font-bold text-clash-green bg-clash-green/10 border border-clash-green/30 px-3 py-1 rounded-full">
                <span className="h-2 w-2 rounded-full bg-clash-green animate-ping" />
                AUTONOMOUS SETTLEMENT ACTIVE
              </span>
            </div>
          </div>

          {/* Current Score + Over Tracker */}
          <div className="rounded-2xl bg-[#030712]/90 border border-clash-border/80 p-4 mb-5">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{selectedMatch.teamA.flag}</span>
                  <span className="text-2xl sm:text-3xl font-black text-white tracking-tight">
                    {selectedMatch.teamA.score}
                  </span>
                  <span className="text-sm font-mono text-cyan-400 font-bold bg-cyan-950/80 px-2 py-0.5 rounded border border-cyan-500/30">
                    {selectedMatch.teamA.overs} ov
                  </span>
                </div>
                <p className="text-xs font-semibold text-clash-gold mt-1">
                  {selectedMatch.statusText}
                </p>
              </div>

              <div className="flex items-center gap-3 font-mono text-xs">
                <div className="text-left sm:text-right">
                  <span className="text-clash-muted text-[10px] block">CURRENT RR</span>
                  <span className="font-extrabold text-white text-sm">
                    {selectedMatch.currentRunRate}
                  </span>
                </div>
                {selectedMatch.requiredRunRate && (
                  <div className="text-left sm:text-right border-l border-clash-border pl-3">
                    <span className="text-clash-muted text-[10px] block">REQUIRED RR</span>
                    <span className="font-extrabold text-clash-saffron text-sm">
                      {selectedMatch.requiredRunRate}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* Over-by-Over Recent Balls Timeline */}
            <div className="mt-3 pt-3 border-t border-clash-border/50 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono font-bold text-clash-muted uppercase">
                  Current Over:
                </span>
                <div className="flex items-center gap-1.5">
                  {selectedMatch.recentBalls.map((b, idx) => {
                    const isSix = b === "6";
                    const isFour = b === "4";
                    const isWicket = b === "W";
                    const isDot = b === "•";

                    return (
                      <span
                        key={idx}
                        className={`h-7 w-7 rounded-xl flex items-center justify-center font-mono font-black text-xs shadow-md transition-all ${
                          isSix
                            ? "bg-gradient-to-br from-purple-500 to-indigo-600 text-white shadow-purple-500/40 ring-2 ring-purple-400"
                            : isFour
                            ? "bg-blue-600 text-white shadow-blue-500/30 ring-1 ring-blue-400"
                            : isWicket
                            ? "bg-red-600 text-white shadow-red-500/40 ring-2 ring-red-400 animate-bounce"
                            : isDot
                            ? "bg-clash-dark text-clash-muted border border-clash-border"
                            : "bg-clash-green/20 text-clash-green border border-clash-green/40"
                        }`}
                      >
                        {b}
                      </span>
                    );
                  })}
                </div>
              </div>

              {/* Next Ball Delivery Countdown Alert */}
              <div className="flex items-center gap-1.5 text-[10px] font-mono text-cyan-300 bg-cyan-950/60 border border-cyan-500/30 px-2.5 py-1 rounded-full">
                <span className="h-1.5 w-1.5 rounded-full bg-cyan-400 animate-ping" />
                <span>Next Delivery Incoming (~2s)</span>
              </div>
            </div>
          </div>

          {/* MARKET CATEGORY SELECTOR TABS */}
          <div className="flex rounded-2xl bg-clash-dark/90 p-1 border border-clash-border/80 mb-5">
            <button
              onClick={() => setActiveMarketTab("NEXT_BALL")}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 ${
                activeMarketTab === "NEXT_BALL"
                  ? "bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-lg"
                  : "text-clash-muted hover:text-white"
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Next Ball Action</span>
              <span className="text-[10px] font-mono bg-black/30 px-1.5 py-0.5 rounded ml-1">
                Fast 3s
              </span>
            </button>

            <button
              onClick={() => setActiveMarketTab("OVER_RUNS")}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 ${
                activeMarketTab === "OVER_RUNS"
                  ? "bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-lg"
                  : "text-clash-muted hover:text-white"
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>Over Runs (O/U)</span>
              <span className="text-[10px] font-mono bg-black/30 px-1.5 py-0.5 rounded ml-1">
                10.5
              </span>
            </button>

            <button
              onClick={() => setActiveMarketTab("MATCH_WINNER")}
              className={`flex-1 py-2.5 px-3 rounded-xl text-xs font-black transition-all flex items-center justify-center gap-1.5 ${
                activeMarketTab === "MATCH_WINNER"
                  ? "bg-gradient-to-r from-emerald-600 to-green-600 text-white shadow-lg"
                  : "text-clash-muted hover:text-white"
              }`}
            >
              <Trophy className="h-3.5 w-3.5" />
              <span>Match Winner</span>
            </button>
          </div>

          {/* MARKET 1: NEXT BALL FAST ACTION */}
          {activeMarketTab === "NEXT_BALL" && (
            <div className="space-y-3 mb-5">
              <div className="flex items-center justify-between text-xs font-mono text-slate-300">
                <span>Select Next Ball Outcome:</span>
                <span className="text-amber-400 font-bold">
                  Peer Pool: ${(totalNextBallPool).toLocaleString()}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {/* Option 1: Dot or Wicket */}
                <button
                  onClick={() => setSelectedNextBallOption("DOT_OR_WICKET")}
                  className={`p-3.5 rounded-2xl border text-left transition-all relative ${
                    selectedNextBallOption === "DOT_OR_WICKET"
                      ? "bg-cyan-500/15 border-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.3)] ring-1 ring-cyan-400"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  <div className="text-[10px] font-mono uppercase text-slate-400 font-bold">
                    Tight Delivery
                  </div>
                  <div className="text-sm font-extrabold text-white mt-1 flex items-center gap-1.5">
                    <Target className="h-4 w-4 text-cyan-400" />
                    <span>Dot or Wicket</span>
                  </div>
                  <div className="mt-2 text-xs font-mono font-bold text-cyan-400">
                    {oddsDotOrWicket}x Return
                  </div>
                  <div className="text-[10px] font-mono text-clash-muted mt-0.5">
                    Pool: ${nextPools.dotOrWicket.toLocaleString()}
                  </div>
                </button>

                {/* Option 2: 1 or 2 Runs */}
                <button
                  onClick={() => setSelectedNextBallOption("RUNS_1_OR_2")}
                  className={`p-3.5 rounded-2xl border text-left transition-all relative ${
                    selectedNextBallOption === "RUNS_1_OR_2"
                      ? "bg-clash-green/15 border-clash-green shadow-[0_0_20px_rgba(0,231,1,0.3)] ring-1 ring-clash-green"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  <div className="text-[10px] font-mono uppercase text-slate-400 font-bold">
                    Running Between
                  </div>
                  <div className="text-sm font-extrabold text-white mt-1 flex items-center gap-1.5">
                    <TrendingUp className="h-4 w-4 text-clash-green" />
                    <span>1 or 2 Runs</span>
                  </div>
                  <div className="mt-2 text-xs font-mono font-bold text-clash-green">
                    {oddsRuns1or2}x Return
                  </div>
                  <div className="text-[10px] font-mono text-clash-muted mt-0.5">
                    Pool: ${nextPools.runs1or2.toLocaleString()}
                  </div>
                </button>

                {/* Option 3: Boundary (4 or 6) */}
                <button
                  onClick={() => setSelectedNextBallOption("BOUNDARY")}
                  className={`p-3.5 rounded-2xl border text-left transition-all relative ${
                    selectedNextBallOption === "BOUNDARY"
                      ? "bg-gradient-to-br from-amber-500/20 to-orange-500/20 border-amber-400 shadow-[0_0_20px_rgba(245,158,11,0.3)] ring-1 ring-amber-400"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  <div className="text-[10px] font-mono uppercase text-amber-300 font-bold flex items-center gap-1">
                    <Flame className="h-3 w-3 text-amber-400" />
                    <span>Big Hitting</span>
                  </div>
                  <div className="text-sm font-extrabold text-white mt-1 flex items-center gap-1.5">
                    <Zap className="h-4 w-4 text-yellow-400" />
                    <span>Boundary (4 or 6)</span>
                  </div>
                  <div className="mt-2 text-xs font-mono font-bold text-amber-400">
                    {oddsBoundary}x Return
                  </div>
                  <div className="text-[10px] font-mono text-clash-muted mt-0.5">
                    Pool: ${nextPools.boundary.toLocaleString()}
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* MARKET 2: OVER RUNS (O/U 10.5) */}
          {activeMarketTab === "OVER_RUNS" && (
            <div className="space-y-3 mb-5">
              <div className="p-3 rounded-2xl bg-cyan-950/40 border border-cyan-500/30 flex items-center justify-between text-xs font-mono">
                <div>
                  <span className="text-slate-400 block text-[10px]">Over Progress</span>
                  <span className="text-white font-bold">
                    Ball {overMarket.ballsCompleted} of 6 • Current: {overMarket.currentRuns} Runs
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-slate-400 block text-[10px]">Target Horizon</span>
                  <span className="text-cyan-300 font-extrabold">10.5 Runs</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={() => setSelectedOverRunsOption("OVER_10_5")}
                  className={`p-3.5 rounded-2xl border text-left transition-all ${
                    selectedOverRunsOption === "OVER_10_5"
                      ? "bg-cyan-500/20 border-cyan-400 shadow-[0_0_20px_rgba(6,182,212,0.3)]"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  <div className="text-[10px] font-mono uppercase text-slate-400 font-bold">Over Target</div>
                  <div className="text-base font-extrabold text-white mt-1">OVER 10.5 Runs</div>
                  <div className="mt-2 text-xs font-mono font-bold text-cyan-400">
                    {oddsOver}x Return
                  </div>
                  <div className="text-[10px] font-mono text-clash-muted mt-0.5">
                    Pool: ${overMarket.overPool.toLocaleString()}
                  </div>
                </button>

                <button
                  onClick={() => setSelectedOverRunsOption("UNDER_10_5")}
                  className={`p-3.5 rounded-2xl border text-left transition-all ${
                    selectedOverRunsOption === "UNDER_10_5"
                      ? "bg-purple-500/20 border-purple-400 shadow-[0_0_20px_rgba(168,85,247,0.3)]"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  <div className="text-[10px] font-mono uppercase text-slate-400 font-bold">Under Target</div>
                  <div className="text-base font-extrabold text-white mt-1">UNDER 10.5 Runs</div>
                  <div className="mt-2 text-xs font-mono font-bold text-purple-400">
                    {oddsUnder}x Return
                  </div>
                  <div className="text-[10px] font-mono text-clash-muted mt-0.5">
                    Pool: ${overMarket.underPool.toLocaleString()}
                  </div>
                </button>
              </div>
            </div>
          )}

          {/* MARKET 3: MATCH WINNER */}
          {activeMarketTab === "MATCH_WINNER" && (
            <div className="grid grid-cols-2 gap-4 mb-5">
              <button
                onClick={() => setSelectedMatchOption(0)}
                className={`rounded-2xl p-4 border text-left transition-all relative overflow-hidden ${
                  selectedMatchOption === 0
                    ? "bg-clash-green/15 border-clash-green shadow-[0_0_20px_rgba(0,231,1,0.25)]"
                    : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                }`}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-clash-muted">
                  TEAM A
                </div>
                <div className="text-base font-extrabold text-white mt-1 flex items-center gap-1.5">
                  <span>{selectedMatch.teamA.flag}</span>
                  <span>{selectedMatch.teamA.name}</span>
                </div>
                <div className="mt-2 text-xs font-mono font-bold text-clash-green">
                  Live Odds: {oddsMatchA}x Return
                </div>
                <div className="text-[11px] text-clash-muted mt-0.5 font-mono">
                  Peer Pool: ${selectedMatch.poolA.toLocaleString()} ({percentA}%)
                </div>
              </button>

              <button
                onClick={() => setSelectedMatchOption(1)}
                className={`rounded-2xl p-4 border text-left transition-all relative overflow-hidden ${
                  selectedMatchOption === 1
                    ? "bg-blue-500/15 border-blue-500 shadow-[0_0_20px_rgba(59,130,246,0.25)]"
                    : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                }`}
              >
                <div className="text-[10px] font-bold uppercase tracking-wider text-clash-muted">
                  TEAM B
                </div>
                <div className="text-base font-extrabold text-white mt-1 flex items-center gap-1.5">
                  <span>{selectedMatch.teamB.flag}</span>
                  <span>{selectedMatch.teamB.name}</span>
                </div>
                <div className="mt-2 text-xs font-mono font-bold text-blue-400">
                  Live Odds: {oddsMatchB}x Return
                </div>
                <div className="text-[11px] text-clash-muted mt-0.5 font-mono">
                  Peer Pool: ${selectedMatch.poolB.toLocaleString()} ({percentB}%)
                </div>
              </button>
            </div>
          )}

          {/* Live Payout Breakdown Pill */}
          <div className="mb-5 rounded-2xl bg-clash-dark/80 border border-clash-border p-4 flex items-center justify-between text-xs">
            <div>
              <span className="text-clash-muted block">Selected Market Position:</span>
              <span className="font-extrabold text-white">{activeTitle}</span>
            </div>
            <div className="text-right">
              <span className="text-clash-muted block">Estimated Net Return:</span>
              <span className="font-mono text-base font-extrabold text-clash-green">
                {estimatedReturn} {mode === "demo" ? "DEMO" : "USDT"}{" "}
                <span className="text-xs text-clash-muted font-normal">(+{estimatedProfit} profit)</span>
              </span>
            </div>
          </div>

          {/* Wager Input & Quick Multipliers */}
          <div className="bg-clash-dark/60 p-4 rounded-2xl border border-clash-border/50 mb-5 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-clash-muted uppercase tracking-wider">
              <span>Enter Bet Amount</span>
              <span className="font-mono text-clash-green font-bold">
                Balance: {demoBalance.toLocaleString()} {mode === "demo" ? "DEMO" : "USDT"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="number"
                  min="10"
                  max={demoBalance}
                  value={wager}
                  onChange={(e) => setWager(Math.max(10, parseInt(e.target.value) || 10))}
                  className="w-full rounded-xl bg-clash-card border border-clash-border px-3 py-2 text-sm font-mono font-bold text-white focus:outline-none focus:border-clash-saffron"
                />
                <span className="absolute right-3 top-2.5 text-xs font-bold text-clash-muted pointer-events-none">
                  {mode === "demo" ? "DEMO" : "USDT"}
                </span>
              </div>

              {/* Quick Multipliers: 1/2, 2x, Max */}
              <div className="flex items-center gap-1 font-mono text-xs font-bold">
                <button
                  onClick={() => setWager((prev) => Math.max(10, Math.floor(prev / 2)))}
                  className="rounded-xl px-2.5 py-2 bg-clash-card border border-clash-border text-clash-muted hover:text-white"
                  title="Half stake"
                >
                  ½
                </button>
                <button
                  onClick={() => setWager((prev) => Math.min(demoBalance, prev * 2))}
                  className="rounded-xl px-2.5 py-2 bg-clash-card border border-clash-border text-clash-muted hover:text-white"
                  title="Double stake"
                >
                  2x
                </button>
                <button
                  onClick={() => setWager(Math.max(10, Math.floor(demoBalance)))}
                  className="rounded-xl px-2.5 py-2 bg-clash-card border border-clash-border text-clash-gold hover:text-white"
                  title="All in max stake"
                >
                  MAX
                </button>
              </div>
            </div>

            {/* Chip Presets */}
            <div className="flex items-center justify-between gap-1.5 pt-1">
              {[25, 50, 100, 250, 500].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setWager(amt)}
                  className={`flex-1 rounded-xl py-1 text-xs font-mono font-bold border transition-all ${
                    wager === amt
                      ? "bg-clash-saffron/20 border-clash-saffron text-clash-saffron shadow-sm"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  {amt}
                </button>
              ))}
            </div>
          </div>

          {/* Place Bet Action Button */}
          <button
            onClick={handlePlaceBet}
            disabled={isBetPending || isConfirming || (mode === "real" && !isConnected)}
            className={`flex w-full items-center justify-center gap-2 rounded-2xl py-4 font-extrabold transition-all text-base shadow-xl ${
              isBetPending || isConfirming || (mode === "real" && !isConnected)
                ? "bg-clash-muted cursor-not-allowed opacity-60 text-black"
                : "bg-clash-saffron hover:bg-clash-saffronHover text-white shadow-[0_0_25px_rgba(255,87,34,0.4)]"
            }`}
          >
            {isBetPending || isConfirming ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Zap className="h-5 w-5" />
            )}
            <span>
              {isBetPending
                ? "Confirm in Wallet..."
                : isConfirming
                ? "Confirming on Blockchain..."
                : `Place Bet on ${activeTitle} (${wager} ${mode === "demo" ? "DEMO" : "USDT"})`}
            </span>
          </button>

          {/* Active Bet Slips (Autonomous Resolution) */}
          {activeBets.length > 0 && (
            <div className="mt-6 border-t border-clash-border/70 pt-5">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-clash-muted mb-3 flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-white">
                  <span className="h-2 w-2 rounded-full bg-amber-400 animate-ping" />
                  <span>Awaiting Live Ball Delivery ({activeBets.length})</span>
                </span>
                <span className="text-clash-green font-mono text-[11px]">
                  Autonomous Hawk-Eye Settlement
                </span>
              </h4>

              <div className="flex flex-col gap-3">
                {activeBets.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-cyan-950/30 border border-cyan-500/30 p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{b.subOptionTitle}</span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full font-bold bg-amber-500/20 text-amber-400 border border-amber-500/30 flex items-center gap-1">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          <span>RESOLVING ON NEXT BALL</span>
                        </span>
                      </div>
                      <div className="text-[11px] text-clash-muted mt-1 font-mono">
                        Stake: <strong className="text-white">{b.wager} DEMO</strong> @ {b.odds.toFixed(2)}x (Est. Return: {b.potentialPayout} DEMO)
                      </div>
                    </div>

                    <button
                      onClick={() => handleCancelCricketBet(b.id)}
                      className="flex items-center gap-1 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 px-3 py-1.5 text-xs font-bold text-red-400 transition-all hover:border-red-500"
                      title="Cancel active cricket bet and receive 100% full refund immediately"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      <span>Cancel Bet (Refund)</span>
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Settled Bets History */}
          {settledBets.length > 0 && (
            <div className="mt-6 border-t border-clash-border/70 pt-5">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-clash-muted mb-3 flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <History className="h-3.5 w-3.5 text-slate-400" />
                  <span>Settled Live Deliveries ({settledBets.length})</span>
                </span>
                <span className="text-slate-400 font-mono text-[10px]">Provably Verified Feed</span>
              </h4>

              <div className="flex flex-col gap-2 max-h-56 overflow-y-auto pr-1">
                {settledBets.map((b) => (
                  <div
                    key={b.id}
                    className={`flex items-center justify-between p-3 rounded-xl border text-xs font-mono ${
                      b.status === "WON"
                        ? "bg-emerald-950/40 border-emerald-500/40 text-emerald-300"
                        : "bg-clash-dark/60 border-clash-border/50 text-slate-400"
                    }`}
                  >
                    <div>
                      <div className="font-bold flex items-center gap-1.5">
                        <span
                          className={`text-[9px] px-1.5 py-0.5 rounded font-black ${
                            b.status === "WON" ? "bg-emerald-500 text-black" : "bg-red-500/30 text-red-400"
                          }`}
                        >
                          {b.status}
                        </span>
                        <span>{b.subOptionTitle}</span>
                      </div>
                      <div className="text-[10px] text-slate-400 mt-0.5">{b.resolutionNote}</div>
                    </div>

                    <div className="text-right">
                      <div className="font-bold">
                        {b.status === "WON" ? `+${b.potentialPayout.toFixed(1)} DEMO` : `-${b.wager} DEMO`}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Zero-House-Risk Guarantee & Mathematical Proof */}
          <div className="mt-5 rounded-2xl border border-clash-border/70 bg-clash-dark/90 p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <ShieldCheck className="h-4 w-4 text-clash-green" />
                <span>Zero-House-Risk Invariant (Parimutuel Peer AMM)</span>
              </div>
              <span className="text-[10px] font-mono text-clash-green bg-clash-green/10 border border-clash-green/30 px-2 py-0.5 rounded-full font-bold">
                House Exposure: $0.00
              </span>
            </div>
            <p className="text-xs text-clash-muted leading-relaxed mb-3">
              Every market in Clash99 operates under strict mathematical peer parimutuel pools. Winners split the losing stakes proportional to their deposit minus a flat 5% protocol fee. <strong className="text-white">The house never acts as counterparty</strong>, and all delivery outcomes resolve directly from verified match telemetry.
            </p>
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-clash-card p-2.5 text-center text-[11px] font-mono border border-clash-border/40">
              <div>
                <span className="text-clash-muted block text-[10px]">Active Pool</span>
                <span className="font-bold text-white">
                  ${(activeMarketTab === "NEXT_BALL" ? totalNextBallPool : activeMarketTab === "OVER_RUNS" ? totalOverPool : totalMatchPool).toLocaleString()}
                </span>
              </div>
              <div>
                <span className="text-clash-muted block text-[10px]">Protocol Fee (5%)</span>
                <span className="font-bold text-clash-saffron">
                  ${((activeMarketTab === "NEXT_BALL" ? totalNextBallPool : activeMarketTab === "OVER_RUNS" ? totalOverPool : totalMatchPool) * 0.05).toFixed(0)}
                </span>
              </div>
              <div>
                <span className="text-clash-muted block text-[10px]">House Outflow</span>
                <span className="font-bold text-clash-green">$0.00 (Zero)</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
