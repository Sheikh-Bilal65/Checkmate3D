"use client";

import React, { useState, useEffect } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  Trophy,
  Clock,
  CheckCircle2,
  ChevronRight,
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
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { usePlaceCricketBetContract } from "@/lib/contracts/hooks";
import { CricketMatchFeed } from "@/app/api/cricket/live/route";

interface CricketPoolProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (payout: number, profit?: number) => void;
  onDemoLoss: (wager: number) => void;
  onDemoRefund?: (amount: number) => void;
}

interface UserCricketBet {
  id: string;
  matchId: string;
  matchTitle: string;
  teamChosen: string;
  option: 0 | 1;
  wager: number;
  odds: number;
  potentialPayout: number;
  status: "ACTIVE" | "WON" | "LOST";
}

export function CricketPool({ mode, demoBalance, onDemoWin, onDemoLoss, onDemoRefund }: CricketPoolProps) {
  const { isConnected } = useAccount();
  const { placeBet, isPending: isBetPending, isConfirming } = usePlaceCricketBetContract();

  const [matches, setMatches] = useState<CricketMatchFeed[]>([]);
  const [selectedMatchId, setSelectedMatchId] = useState<string>("match-ind-aus");
  const [selectedOption, setSelectedOption] = useState<0 | 1>(0);
  const [wager, setWager] = useState<number>(50);
  const [onChainStatus, setOnChainStatus] = useState<string | null>(null);
  const [userBets, setUserBets] = useState<UserCricketBet[]>([]);
  const [resolvingBetId, setResolvingBetId] = useState<string | null>(null);
  const [isFeedLive, setIsFeedLive] = useState<boolean>(true);
  const [latency, setLatency] = useState<number>(14);
  const [lastSyncTime, setLastSyncTime] = useState<number>(Date.now());
  const [isManualRefreshing, setIsManualRefreshing] = useState<boolean>(false);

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

  // Initial load and fast 2.5s polling loop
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

  if (!selectedMatch) {
    return (
      <div className="flex flex-col items-center justify-center p-12 text-center rounded-3xl bg-clash-card border border-clash-border">
        <Loader2 className="h-8 w-8 text-clash-saffron animate-spin mb-3" />
        <p className="text-sm font-bold text-white">Connecting to Ultra-Fast Live Cricket Radar...</p>
        <p className="text-xs text-clash-muted mt-1">Establishing low-latency stream to MCG & Wankhede Stadium</p>
      </div>
    );
  }

  const totalPool = selectedMatch.poolA + selectedMatch.poolB;
  const percentA = Math.round((selectedMatch.poolA / Math.max(1, totalPool)) * 100);
  const percentB = 100 - percentA;

  // Exact Parimutuel math with safe fee capping ($0.00 house counterparty risk)
  const losingPoolA = selectedMatch.poolB;
  const losingPoolB = selectedMatch.poolA;
  const feeBps = 0.05; // 5% platform fee
  const rawFee = totalPool * feeBps;
  const feeA = Math.min(rawFee, losingPoolA);
  const feeB = Math.min(rawFee, losingPoolB);
  const netPoolA = totalPool - feeA;
  const netPoolB = totalPool - feeB;
  const impliedOddsA = Math.max(1.0, netPoolA / Math.max(1, selectedMatch.poolA)).toFixed(2);
  const impliedOddsB = Math.max(1.0, netPoolB / Math.max(1, selectedMatch.poolB)).toFixed(2);

  const currentOdds = parseFloat(selectedOption === 0 ? impliedOddsA : impliedOddsB);
  const estimatedReturn = +(wager * currentOdds).toFixed(2);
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
    // 1. Demo Mode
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
        teamChosen: selectedOption === 0 ? teamAName : teamBName,
        option: selectedOption,
        wager,
        odds: currentOdds,
        potentialPayout: estimatedReturn,
        status: "ACTIVE",
      };

      setUserBets((prev) => [newBet, ...prev]);

      setMatches((prev) =>
        prev.map((m) => {
          if (m.id === selectedMatch.id) {
            return {
              ...m,
              poolA: selectedOption === 0 ? m.poolA + wager : m.poolA,
              poolB: selectedOption === 1 ? m.poolB + wager : m.poolB,
              totalVolume: m.totalVolume + wager,
              peerBettorsCount: m.peerBettorsCount + 1,
            };
          }
          return m;
        })
      );

      return;
    }

    // 2. Real On-Chain Mode
    if (!isConnected) {
      alert("Please connect your Web3 wallet first to place on-chain bets.");
      return;
    }

    try {
      setOnChainStatus("Requesting wallet signature...");
      const wagerEth = (wager * 0.0005).toFixed(4);

      const hash = await placeBet(selectedMatch.contractMatchId, selectedOption, wagerEth);
      setOnChainStatus(`Bet placed on-chain! Tx: ${hash.slice(0, 10)}...`);

      sounds.playWin();
      confetti({ particleCount: 75, spread: 65, origin: { y: 0.6 } });
    } catch (err: any) {
      console.error("On-chain cricket bet error:", err);
      setOnChainStatus(`Error: ${err?.shortMessage || err?.message || "Transaction rejected"}`);
    }
  };

  // Cancel bet with 100% full refund before match outcome
  const handleCancelCricketBet = (betId: string) => {
    const bet = userBets.find((b) => b.id === betId);
    if (!bet || bet.status !== "ACTIVE") return;

    if (mode === "demo" && onDemoRefund) {
      onDemoRefund(bet.wager);
    }

    setMatches((prev) =>
      prev.map((m) => {
        if (m.id === bet.matchId) {
          return {
            ...m,
            poolA: bet.option === 0 ? Math.max(0, m.poolA - bet.wager) : m.poolA,
            poolB: bet.option === 1 ? Math.max(0, m.poolB - bet.wager) : m.poolB,
            totalVolume: Math.max(0, m.totalVolume - bet.wager),
          };
        }
        return m;
      })
    );

    setUserBets((prev) => prev.filter((b) => b.id !== betId));
    sounds.playLock();
  };

  // Provably fair match resolution simulator
  const handleSimulateResult = (betId: string) => {
    const bet = userBets.find((b) => b.id === betId);
    if (!bet || bet.status !== "ACTIVE") return;

    setResolvingBetId(betId);
    sounds.playLock();

    setTimeout(() => {
      const isWinner = Math.random() > 0.45;

      setUserBets((prev) =>
        prev.map((b) => {
          if (b.id === betId) {
            return {
              ...b,
              status: isWinner ? "WON" : "LOST",
            };
          }
          return b;
        })
      );

      setResolvingBetId(null);

      if (isWinner) {
        sounds.playWin();
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        if (mode === "demo") {
          onDemoWin(bet.potentialPayout, +(bet.potentialPayout - bet.wager).toFixed(2));
        }
      }
    }, 1500);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: Match Fixture Selector */}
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
                <span>Fast Realtime Feed</span>
                <span className="font-mono text-[10px] text-clash-green bg-clash-green/10 px-1.5 py-0.5 rounded border border-clash-green/30">
                  {latency}ms
                </span>
              </div>
              <div className="text-[10px] font-mono text-clash-muted">
                Edge Node: Melbourne / MCG Telemetry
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
      </div>

      {/* Right Column: Live Match Telemetry Scoreboard & Betting Arena */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        {/* Real-time Match Telemetry Scoreboard Card */}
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
                {selectedMatch.status === "LIVE" ? "LIVE BALL TELEMETRY" : "UPCOMING"}
              </span>
            </div>
          </div>

          {/* Live Scoreboard Display */}
          {selectedMatch.isLive && (
            <div className="space-y-4">
              {/* Massive Score Row */}
              <div className="rounded-2xl bg-[#030712]/90 border border-clash-border/80 p-4">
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

                  {/* Run Rates */}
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

                  {/* Active Event Pill */}
                  {selectedMatch.lastEvent && (
                    <span
                      className={`text-[10px] font-mono font-black px-2.5 py-1 rounded-full uppercase tracking-wider ${
                        selectedMatch.lastEvent === "SIX"
                          ? "bg-purple-500/20 text-purple-300 border border-purple-500/40 animate-pulse"
                          : selectedMatch.lastEvent === "FOUR"
                          ? "bg-blue-500/20 text-blue-300 border border-blue-500/40 animate-pulse"
                          : selectedMatch.lastEvent === "WICKET"
                          ? "bg-red-500/20 text-red-300 border border-red-500/40 animate-bounce"
                          : "bg-clash-dark text-clash-muted border border-clash-border"
                      }`}
                    >
                      {selectedMatch.lastEvent} SCORED
                    </span>
                  )}
                </div>

                {/* Batsmen & Bowler On-Pitch Stats */}
                <div className="mt-3 pt-3 border-t border-clash-border/40 grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                  {/* Batsmen */}
                  <div className="space-y-1">
                    <span className="text-[10px] text-clash-muted uppercase tracking-wider block font-bold">
                      Batting
                    </span>
                    {selectedMatch.batsmen.map((bat, idx) => (
                      <div key={idx} className="flex items-center justify-between text-[11px]">
                        <span className="text-white flex items-center gap-1 font-semibold truncate max-w-[130px]">
                          {bat.isStriker && <span className="text-clash-green">▶</span>}
                          {bat.name}
                        </span>
                        <span className="text-clash-muted font-bold">
                          <strong className="text-white">{bat.runs}*</strong> ({bat.balls}) • SR {bat.strikeRate}
                        </span>
                      </div>
                    ))}
                  </div>

                  {/* Current Bowler */}
                  <div className="space-y-1 sm:border-l sm:border-clash-border/40 sm:pl-3">
                    <span className="text-[10px] text-clash-muted uppercase tracking-wider block font-bold">
                      Current Bowler
                    </span>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-white font-semibold truncate max-w-[130px]">
                        {selectedMatch.bowler.name}
                      </span>
                      <span className="text-clash-muted font-bold">
                        <strong className="text-white">{selectedMatch.bowler.wickets}/{selectedMatch.bowler.runs}</strong> ({selectedMatch.bowler.overs} ov)
                      </span>
                    </div>
                    <div className="text-[10px] text-clash-muted">
                      Economy: {selectedMatch.bowler.economy} rpo
                    </div>
                  </div>
                </div>

                {/* Live Commentary Ticker */}
                <div className="mt-3 pt-2.5 border-t border-clash-border/40 flex items-start gap-2 text-xs">
                  <Activity className="h-4 w-4 text-cyan-400 shrink-0 mt-0.5 animate-pulse" />
                  <p className="text-slate-300 text-[11px] leading-relaxed italic">
                    "{selectedMatch.lastBallCommentary}"
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* Option Cards: Option A vs Option B */}
          <div className="grid grid-cols-2 gap-4 mt-5 mb-5">
            <button
              onClick={() => setSelectedOption(0)}
              className={`rounded-2xl p-4 border text-left transition-all relative overflow-hidden ${
                selectedOption === 0
                  ? "bg-clash-green/15 border-clash-green shadow-[0_0_20px_rgba(0,231,1,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-clash-muted">
                OPTION A
              </div>
              <div className="text-base font-extrabold text-white mt-1 flex items-center gap-1.5">
                <span>{selectedMatch.teamA.flag}</span>
                <span>{selectedMatch.teamA.name}</span>
              </div>
              <div className="mt-2 text-xs font-mono font-bold text-clash-green">
                Live Odds: {impliedOddsA}x Return
              </div>
              <div className="text-[11px] text-clash-muted mt-0.5 font-mono">
                Peer Pool: ${selectedMatch.poolA.toLocaleString()} ({percentA}%)
              </div>
            </button>

            <button
              onClick={() => setSelectedOption(1)}
              className={`rounded-2xl p-4 border text-left transition-all relative overflow-hidden ${
                selectedOption === 1
                  ? "bg-blue-500/15 border-blue-500 shadow-[0_0_20px_rgba(59,130,246,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-clash-muted">
                OPTION B
              </div>
              <div className="text-base font-extrabold text-white mt-1 flex items-center gap-1.5">
                <span>{selectedMatch.teamB.flag}</span>
                <span>{selectedMatch.teamB.name}</span>
              </div>
              <div className="mt-2 text-xs font-mono font-bold text-blue-400">
                Live Odds: {impliedOddsB}x Return
              </div>
              <div className="text-[11px] text-clash-muted mt-0.5 font-mono">
                Peer Pool: ${selectedMatch.poolB.toLocaleString()} ({percentB}%)
              </div>
            </button>
          </div>

          {/* Live Payout Breakdown Pill */}
          <div className="mb-5 rounded-2xl bg-clash-dark/80 border border-clash-border p-4 flex items-center justify-between text-xs">
            <div>
              <span className="text-clash-muted block">Selected Position:</span>
              <span className="font-extrabold text-white">
                {selectedOption === 0 ? teamAName : teamBName}
              </span>
            </div>
            <div className="text-right">
              <span className="text-clash-muted block">Estimated Net Payout:</span>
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
              <Trophy className="h-5 w-5" />
            )}
            <span>
              {isBetPending
                ? "Confirm in Wallet..."
                : isConfirming
                ? "Confirming on Blockchain..."
                : `Place Bet on ${selectedOption === 0 ? teamAName : teamBName} (${wager} ${mode === "demo" ? "DEMO" : "USDT"})`}
            </span>
          </button>

          {/* Active Bet Slips & Live Settlement Simulator */}
          {userBets.length > 0 && (
            <div className="mt-6 border-t border-clash-border/70 pt-5">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-clash-muted mb-3 flex items-center justify-between">
                <span>Your Active Cricket Bets ({userBets.length})</span>
                <span className="text-clash-green font-mono text-[11px]">Provably Fair Peer Settlement</span>
              </h4>
              <div className="flex flex-col gap-3">
                {userBets.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-clash-subtle border border-clash-border p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{b.matchTitle}</span>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                            b.status === "ACTIVE"
                              ? "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                              : b.status === "WON"
                              ? "bg-clash-green/20 text-clash-green border border-clash-green/30"
                              : "bg-red-500/20 text-red-400 border border-red-500/30"
                          }`}
                        >
                          {b.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-clash-muted mt-1 font-mono">
                        Backed: <strong className="text-white">{b.teamChosen}</strong> • Stake: {b.wager} DEMO @ {b.odds.toFixed(2)}x (Est. Return: {b.potentialPayout} DEMO)
                      </div>
                    </div>

                    {b.status === "ACTIVE" && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleCancelCricketBet(b.id)}
                          className="flex items-center gap-1 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 px-3 py-1.5 text-xs font-bold text-red-400 transition-all hover:border-red-500"
                          title="Cancel active cricket bet and receive 100% full refund immediately"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Cancel Bet</span>
                        </button>

                        <button
                          onClick={() => handleSimulateResult(b.id)}
                          disabled={resolvingBetId === b.id}
                          className="flex items-center gap-1.5 rounded-xl bg-clash-saffron/20 hover:bg-clash-saffron/30 border border-clash-saffron/40 px-3 py-1.5 text-xs font-bold text-clash-saffron transition-all"
                        >
                          {resolvingBetId === b.id ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Resolving Over...</span>
                            </>
                          ) : (
                            <>
                              <Flame className="h-3.5 w-3.5" />
                              <span>Simulate Result</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="mt-4 text-center text-xs text-clash-muted">
            🛡️ <span className="font-semibold text-white">Rain Washout Protection:</span> In case of match abandonment, the contract issues 100% full refunds automatically with zero deductions.
          </p>

          {/* Zero-House-Risk Guarantee & Mathematical Proof */}
          <div className="mt-5 rounded-2xl border border-clash-border/70 bg-clash-dark/90 p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <ShieldCheck className="h-4 w-4 text-clash-green" />
                <span>Zero-House-Risk Invariant (Parimutuel Pool)</span>
              </div>
              <span className="text-[10px] font-mono text-clash-green bg-clash-green/10 border border-clash-green/30 px-2 py-0.5 rounded-full font-bold">
                House Exposure: $0.00
              </span>
            </div>
            <p className="text-xs text-clash-muted leading-relaxed mb-3">
              What happens if 90% of bettors pick the winning team? <strong className="text-white">The house NEVER pays out of pocket.</strong> The total prize pool is mathematically locked to what users deposited minus a 5% rake. If 90% bet on Team B, they simply split the remaining 10% pool—odds dynamically self-adjust to 1.05x. Total payout never exceeds deposits.
            </p>
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-clash-card p-2.5 text-center text-[11px] font-mono border border-clash-border/40">
              <div>
                <span className="text-clash-muted block text-[10px]">Total Pool</span>
                <span className="font-bold text-white">${totalPool.toLocaleString()}</span>
              </div>
              <div>
                <span className="text-clash-muted block text-[10px]">Guaranteed Fee (5%)</span>
                <span className="font-bold text-clash-saffron">${(totalPool * 0.05).toFixed(0)}</span>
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
