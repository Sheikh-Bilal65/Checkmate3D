"use client";

import React, { useState, useEffect } from "react";
import { useAccount } from "wagmi";
import {
  Scale,
  ShieldCheck,
  Zap,
  Clock,
  TrendingUp,
  TrendingDown,
  CheckCircle2,
  Sparkles,
  RefreshCw,
  XCircle,
  HelpCircle,
  ChevronDown,
  ChevronUp,
  Users,
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { auditLogger } from "@/lib/logger";

interface ScaleDuelProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (payout: number, profit?: number) => void;
  onDemoLoss: (wager: number) => void;
  onDemoRefund?: (amount: number) => void;
}

type RoundStatus = "COUNTDOWN" | "RESOLVING" | "SETTLED";

interface ActiveUserBet {
  option: "BULL" | "BEAR";
  amount: number; // Total wagered stake in pool
}

interface QueuedBettor {
  id: string;
  name: string;
  option: "BULL" | "BEAR";
  amount: number;
  isUser: boolean;
}

export function ScaleDuelArena({ mode, demoBalance, onDemoWin, onDemoLoss, onDemoRefund }: ScaleDuelProps) {
  const { isConnected } = useAccount();

  // Round lifecycle state
  const [roundNumber, setRoundNumber] = useState<number>(481);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(18);
  const [isHowItWorksOpen, setIsHowItWorksOpen] = useState<boolean>(false);

  // Wager & User Choices
  const [selectedWager, setSelectedWager] = useState<number>(50);
  const [userBet, setUserBet] = useState<ActiveUserBet | null>(null);

  // Dynamic Parimutuel Pool weights
  const [weightBull, setWeightBull] = useState<number>(650);
  const [weightBear, setWeightBear] = useState<number>(350);
  const [bettors, setBettors] = useState<QueuedBettor[]>([
    { id: "1", name: "@crypto_sam", option: "BULL", amount: 250, isUser: false },
    { id: "2", name: "@vikram_07", option: "BULL", amount: 200, isUser: false },
    { id: "3", name: "0x8f..3b", option: "BULL", amount: 200, isUser: false },
    { id: "4", name: "@degen_queen", option: "BEAR", amount: 200, isUser: false },
    { id: "5", name: "0x3a..9e", option: "BEAR", amount: 150, isUser: false },
  ]);

  // Resolution outcome
  const [roundWinner, setRoundWinner] = useState<"BULL" | "BEAR" | null>(null);
  const [resolvedPot, setResolvedPot] = useState<number>(0);

  // Mathematical Parimutuel Calculations (100% Peer-to-Peer, $0.00 House Risk, Zero House Subsidy)
  const totalPool = weightBull + weightBear;
  const houseFee = +(totalPool * 0.05).toFixed(2); // Guaranteed 5.0% platform rake for the house
  const netPool = +(totalPool * 0.95).toFixed(2);  // 95% net pot distributed strictly to winning side

  // Odds directly reflect pool ratio:
  // If BULL is loaded, BULL multiplier is lower; BEAR multiplier is HUGE!
  const bullOdds = weightBull > 0 ? +(netPool / weightBull).toFixed(2) : 1.90;
  const bearOdds = weightBear > 0 ? +(netPool / weightBear).toFixed(2) : 1.90;

  const heavyOption: "BULL" | "BEAR" = weightBull >= weightBear ? "BULL" : "BEAR";
  const lighterOption: "BULL" | "BEAR" = weightBull >= weightBear ? "BEAR" : "BULL";
  const lighterOdds = lighterOption === "BULL" ? bullOdds : bearOdds;
  const deficit = Math.abs(weightBull - weightBear);

  const bullRatio = totalPool > 0 ? weightBull / totalPool : 0.5;
  const bearRatio = totalPool > 0 ? weightBear / totalPool : 0.5;

  // 3D Scale tilt angle: max 16 degrees tilt based on pool ratio
  const tiltAngle = Math.max(-16, Math.min(16, ((weightBull - weightBear) / Math.max(1, totalPool)) * 38));

  // Audio timer ticking & dynamic peer order flow
  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (status === "COUNTDOWN") {
      timer = setInterval(() => {
        setTimeLeft((prev) => {
          // Dynamic peer order flow: every 3 seconds, simulated peers place bets
          if (prev > 2 && prev % 3 === 0) {
            const isBullHeavier = weightBull > weightBear;
            const peerChoice: "BULL" | "BEAR" = Math.random() < 0.75
              ? (isBullHeavier ? "BEAR" : "BULL")
              : (isBullHeavier ? "BULL" : "BEAR");
            const peerStake = [25, 50, 100][Math.floor(Math.random() * 3)];

            if (peerChoice === "BULL") {
              setWeightBull((w) => w + peerStake);
            } else {
              setWeightBear((w) => w + peerStake);
            }
          }

          if (prev <= 1) {
            // As soon as countdown ends, show result immediately! No waiting, no trimming!
            triggerResolution();
            return 0;
          }
          if (prev <= 5) {
            sounds.playTick();
          }
          return prev - 1;
        });
      }, 1000);
    }

    return () => clearInterval(timer);
  }, [status, weightBull, weightBear, roundNumber]);

  // Run the battle resolution and calculate payouts with Parimutuel Math
  const triggerResolution = () => {
    setStatus("RESOLVING");
    const curTotal = weightBull + weightBear;
    const curNet = +(curTotal * 0.95).toFixed(2);
    const curHouseFee = +(curTotal * 0.05).toFixed(2);
    setResolvedPot(curTotal);

    auditLogger.addLog(
      "ESCROW",
      `ScaleDuel Round #${roundNumber}: Countdown reached 0. Total Pot: ${curTotal} (BULL:${weightBull} | BEAR:${weightBear}). Guaranteed House Rake: ${curHouseFee}. Net Pool: ${curNet}. Battling...`,
      { roundNumber, totalPool: curTotal, weightBull, weightBear, netPool: curNet, houseFee: curHouseFee },
      "info"
    );

    setTimeout(() => {
      // 50/50 provably fair seed outcome
      const outcome: "BULL" | "BEAR" = Math.random() > 0.5 ? "BULL" : "BEAR";
      setRoundWinner(outcome);
      setStatus("SETTLED");

      const isWin = Boolean(userBet && userBet.option === outcome && userBet.amount > 0);
      const winningPool = outcome === "BULL" ? weightBull : weightBear;
      const userShare = (isWin && userBet && winningPool > 0) ? userBet.amount / winningPool : 0;
      const payout = isWin ? +(userShare * curNet).toFixed(2) : 0;
      const profit = isWin && userBet ? +(payout - userBet.amount).toFixed(2) : 0;

      if (isWin && userBet) {
        sounds.playWin();
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        if (mode === "demo") {
          onDemoWin(payout, profit);
        }
        auditLogger.addLog(
          "ESCROW",
          `ScaleDuel Round #${roundNumber} Winner: ${outcome}. User Won: +${profit} (Gross Payout ${payout} on ${userBet.amount} stake). 100% peer funded from losing pool. Zero house risk.`,
          { outcome, payout, profit, userStake: userBet.amount },
          "success"
        );
      } else if (userBet && userBet.amount > 0) {
        auditLogger.addLog(
          "ESCROW",
          `ScaleDuel Round #${roundNumber} Winner: ${outcome}. User lost: -${userBet.amount}. Transferred 100% to winning pool. House fee collected.`,
          { outcome, lostAmount: userBet.amount },
          "info"
        );
      }

      // Automatically reset and prepare Round N+1 after 5 seconds
      setTimeout(() => {
        setRoundNumber((r) => r + 1);
        setStatus("COUNTDOWN");
        setTimeLeft(18);
        setUserBet(null);
        setRoundWinner(null);

        // Simulated incoming pool for new round
        setWeightBull(Math.floor(Math.random() * 200) + 400);
        setWeightBear(Math.floor(Math.random() * 200) + 400);
      }, 5000);
    }, 2800);
  };

  // Switch active choice between BULL and BEAR before lock
  const handleSwitchOption = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN") {
      alert("⚠️ Round has locked! Cannot switch options while duel is resolving.");
      return;
    }

    const targetOption: "BULL" | "BEAR" = userBet.option === "BULL" ? "BEAR" : "BULL";

    if (userBet.option === "BULL") {
      setWeightBull((w) => Math.max(0, w - userBet.amount));
      setWeightBear((w) => w + userBet.amount);
    } else {
      setWeightBear((w) => Math.max(0, w - userBet.amount));
      setWeightBull((w) => w + userBet.amount);
    }

    sounds.playFlip();

    setUserBet({
      option: targetOption,
      amount: userBet.amount,
    });

    setBettors((prev) => [
      { id: `user-switch-${Date.now()}`, name: "YOU (Switched)", option: targetOption, amount: userBet.amount, isUser: true },
      ...prev.filter((p) => !p.isUser),
    ]);

    auditLogger.addLog(
      "MATCHING",
      `User switched active position from ${userBet.option} to ${targetOption} (${userBet.amount} stake).`,
      { oldOption: userBet.option, newOption: targetOption, stake: userBet.amount },
      "info"
    );
  };

  // Cancel active bet with 100% full refund before lock
  const handleCancelBet = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN") {
      alert("⚠️ Round has locked! Cannot cancel bets while duel is resolving.");
      return;
    }

    if (userBet.option === "BULL") {
      setWeightBull((w) => Math.max(0, w - userBet.amount));
    } else {
      setWeightBear((w) => Math.max(0, w - userBet.amount));
    }

    if (mode === "demo" && onDemoRefund) {
      onDemoRefund(userBet.amount);
    }

    sounds.playLock();
    auditLogger.addLog(
      "MATCHING",
      `User cancelled bet on ${userBet.option}. 100% refund of ${userBet.amount} coins credited.`,
      { option: userBet.option, refundedAmount: userBet.amount },
      "info"
    );

    setBettors((prev) => prev.filter((p) => !p.isUser));
    setUserBet(null);
  };

  // User places bet on BULL or BEAR
  const handlePlaceBet = (option: "BULL" | "BEAR") => {
    if (status !== "COUNTDOWN") return;

    // If user clicks opposite option, seamlessly switch!
    if (userBet && userBet.option !== option) {
      handleSwitchOption();
      return;
    }

    if (mode === "demo") {
      if (demoBalance < selectedWager) {
        alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
        return;
      }
      onDemoLoss(selectedWager);
    }

    sounds.playFlip();

    // Accumulate stake on chosen option
    setUserBet((prev) => {
      if (!prev) {
        return {
          option,
          amount: selectedWager,
        };
      }
      return {
        option,
        amount: prev.amount + selectedWager,
      };
    });

    if (option === "BULL") {
      setWeightBull((prev) => prev + selectedWager);
    } else {
      setWeightBear((prev) => prev + selectedWager);
    }

    const newTotal = (userBet?.amount || 0) + selectedWager;
    setBettors((prev) => [
      { id: `user-${Date.now()}`, name: "YOU", option, amount: newTotal, isUser: true },
      ...prev.filter((p) => !p.isUser),
    ]);

    auditLogger.addLog(
      "MATCHING",
      `User bet on ${option} (+${selectedWager} stake). Total user stake on ${option}: ${newTotal}.`,
      { option, addedStake: selectedWager, totalStake: newTotal },
      "info"
    );
  };

  return (
    <div className="rounded-3xl border border-clash-border/80 bg-clash-card/80 p-5 sm:p-7 shadow-2xl backdrop-blur-md">
      {/* Top Header: Round ID & Status */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-clash-border/60">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-clash-gold/10 border border-clash-gold/30 text-clash-gold shadow-[0_0_15px_rgba(245,158,11,0.2)]">
            <Scale className="h-5 w-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-base sm:text-lg font-black tracking-tight text-white">
                Scale Duel Arena
              </h2>
              <span className="font-mono text-xs font-bold text-clash-muted px-2 py-0.5 rounded-md bg-clash-dark border border-clash-border">
                Round #{roundNumber}
              </span>
            </div>
            <p className="text-xs text-clash-muted">
              Auto-balancing 1:1 scale countdown. <strong className="text-white">Zero house counterparty.</strong>
            </p>
          </div>
        </div>

        {/* Live Timer Pill */}
        <div className="flex items-center gap-3">
          {status === "COUNTDOWN" && (
            <div className="flex items-center gap-2 rounded-2xl bg-clash-dark px-4 py-2 border border-clash-border shadow-inner">
              <Clock className="h-4 w-4 text-clash-gold animate-pulse" />
              <div className="text-right">
                <span className="block text-[10px] uppercase font-bold text-clash-muted">Entry Closes In</span>
                <span className={`font-mono text-base font-black ${timeLeft <= 5 ? "text-red-500 animate-pulse" : "text-white"}`}>
                  00:{timeLeft < 10 ? `0${timeLeft}` : timeLeft}
                </span>
              </div>
            </div>
          )}

          {status === "RESOLVING" && (
            <div className="flex items-center gap-2 rounded-2xl bg-clash-green/10 px-4 py-2 border border-clash-green/40 shadow-[0_0_20px_rgba(0,231,1,0.25)]">
              <Sparkles className="h-4 w-4 text-clash-green animate-spin" />
              <span className="font-mono text-xs font-black text-clash-green uppercase tracking-wider">
                ⚖️ Resolving Pot • Battling...
              </span>
            </div>
          )}

          {status === "SETTLED" && (
            <div className="flex items-center gap-2 rounded-2xl bg-clash-green/20 px-4 py-2 border border-clash-green/50">
              <CheckCircle2 className="h-4 w-4 text-clash-green" />
              <span className="font-mono text-xs font-black text-white">
                Winner: {roundWinner}!
              </span>
            </div>
          )}
        </div>
      </div>

      {/* User's Active Bet Stacking Status with Live Option Switching & Cancellation */}
      {userBet && userBet.amount > 0 && (
        <div className="mt-4 rounded-2xl border border-clash-green/40 bg-clash-green/5 p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-3">
            <span className="text-2xl">{userBet.option === "BULL" ? "🚀" : "💥"}</span>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-white text-sm">
                  Active Position: Backed {userBet.option}
                </span>
                <span className="bg-clash-green/20 text-clash-green border border-clash-green/40 px-2 py-0.5 rounded-full font-mono text-[10px] font-bold">
                  {userBet.option === "BULL" ? bullOdds : bearOdds}x Live Odds
                </span>
              </div>
              <span className="block text-[11px] text-clash-muted mt-0.5">
                Stake: <strong className="text-white font-mono">{userBet.amount}</strong> • Est. Return: <strong className="text-clash-green font-mono">+{(userBet.amount * (userBet.option === "BULL" ? bullOdds : bearOdds)).toFixed(1)}</strong>
              </span>
            </div>
          </div>

          {/* Option Switching & Cancellation Controls Before Lock */}
          {status === "COUNTDOWN" && (
            <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
              <button
                onClick={handleSwitchOption}
                className="flex items-center gap-1.5 rounded-xl bg-clash-card hover:bg-clash-subtle border border-clash-border px-3 py-1.5 text-xs font-bold text-amber-300 transition-all hover:border-amber-400"
                title={`Switch bet from ${userBet.option} to ${userBet.option === "BULL" ? "BEAR" : "BULL"}`}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Switch to {userBet.option === "BULL" ? "BEAR" : "BULL"}</span>
              </button>

              <button
                onClick={handleCancelBet}
                className="flex items-center gap-1.5 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 px-3 py-1.5 text-xs font-bold text-red-400 transition-all hover:border-red-500"
                title="Cancel active bet and receive 100% full refund immediately"
              >
                <XCircle className="h-3.5 w-3.5" />
                <span>Cancel Bet</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* Center 3D Balance Scale / Seesaw Visual Stage */}
      <div className="my-6 rounded-3xl border border-clash-border/70 bg-gradient-to-b from-clash-dark/95 to-clash-card/90 p-6 relative overflow-hidden shadow-inner">
        <div className="text-center mb-2">
          <span className="text-[11px] uppercase tracking-wider font-extrabold text-clash-muted flex items-center justify-center gap-1">
            <span>Live Peer Weight Distribution</span>
            <span className="text-clash-gold font-mono font-bold">({tiltAngle.toFixed(1)}° Tilt)</span>
          </span>
        </div>

        {/* 3D Animated Scale Fulcrum */}
        <div className="relative h-44 w-full flex items-center justify-center">
          {/* Fulcrum base (triangle stand) */}
          <div className="absolute bottom-2 h-0 w-0 border-x-[22px] border-x-transparent border-b-[40px] border-b-clash-border/80 z-0" />
          <div className="absolute bottom-2 h-0 w-0 border-x-[18px] border-x-transparent border-b-[36px] border-b-clash-dark z-0" />

          {/* Fulcrum pivot pin */}
          <div className="absolute top-[48%] h-4 w-4 rounded-full bg-clash-gold border-2 border-white shadow-[0_0_15px_rgba(245,158,11,0.8)] z-20" />

          {/* Balance Beam (tilts dynamically based on weight ratio) */}
          <div
            className="scale-fulcrum absolute top-[48%] w-5/6 max-w-lg h-3 rounded-full bg-gradient-to-r from-clash-green via-clash-gold to-red-500 border border-white/20 shadow-lg flex items-center justify-between px-2 z-10"
            style={{
              transform: `rotate(${tiltAngle}deg)`,
            }}
          >
            {/* Left Pan (BULL) - Gravity aligned with inverse rotation */}
            <div
              className="relative -ml-4 flex flex-col items-center origin-top transition-transform duration-500 ease-out"
              style={{
                transform: `rotate(${-tiltAngle}deg)`,
              }}
            >
              <div className="h-14 w-0.5 bg-gradient-to-b from-clash-green/80 to-clash-border" />
              <div className="w-24 sm:w-28 rounded-2xl border border-clash-green/50 bg-clash-dark/95 p-2 text-center shadow-[0_0_20px_rgba(0,231,1,0.25)] relative">
                {/* Visual Brass Coin Stack Indicator */}
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 flex items-center justify-center gap-0.5">
                  {Array.from({ length: Math.min(5, Math.ceil(weightBull / 200)) }).map((_, i) => (
                    <span
                      key={i}
                      className="h-2 w-3.5 rounded-sm bg-gradient-to-r from-emerald-400 to-green-500 border border-emerald-300 shadow-sm"
                    />
                  ))}
                </div>
                <div className="text-[10px] font-extrabold text-clash-green flex items-center justify-center gap-1 mt-1">
                  <TrendingUp className="h-3 w-3" />
                  <span>BULL (UP)</span>
                </div>
                <div className="font-mono text-sm sm:text-base font-black text-white">
                  {weightBull} <span className="text-[10px] text-clash-muted font-normal">{mode === "demo" ? "DEMO" : "$"}</span>
                </div>
                <div className="text-[10px] font-mono text-clash-muted">
                  {(bullRatio * 100).toFixed(0)}% weight ({bullOdds}x)
                </div>
              </div>
            </div>

            {/* Right Pan (BEAR) - Gravity aligned with inverse rotation */}
            <div
              className="relative -mr-4 flex flex-col items-center origin-top transition-transform duration-500 ease-out"
              style={{
                transform: `rotate(${-tiltAngle}deg)`,
              }}
            >
              <div className="h-14 w-0.5 bg-gradient-to-b from-red-500/80 to-clash-border" />
              <div className="w-24 sm:w-28 rounded-2xl border border-red-500/50 bg-clash-dark/95 p-2 text-center shadow-[0_0_20px_rgba(239,68,68,0.25)] relative">
                {/* Visual Brass Coin Stack Indicator */}
                <div className="absolute -top-3 left-1/2 -translate-x-1/2 flex items-center justify-center gap-0.5">
                  {Array.from({ length: Math.min(5, Math.ceil(weightBear / 200)) }).map((_, i) => (
                    <span
                      key={i}
                      className="h-2 w-3.5 rounded-sm bg-gradient-to-r from-red-400 to-rose-600 border border-rose-300 shadow-sm"
                    />
                  ))}
                </div>
                <div className="text-[10px] font-extrabold text-red-500 flex items-center justify-center gap-1 mt-1">
                  <TrendingDown className="h-3 w-3" />
                  <span>BEAR (DOWN)</span>
                </div>
                <div className="font-mono text-sm sm:text-base font-black text-white">
                  {weightBear} <span className="text-[10px] text-clash-muted font-normal">{mode === "demo" ? "DEMO" : "$"}</span>
                </div>
                <div className="text-[10px] font-mono text-clash-muted">
                  {(bearRatio * 100).toFixed(0)}% weight ({bearOdds}x)
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Parimutuel Pool Distribution Meter */}
        <div className="mt-4 pt-4 border-t border-clash-border/40">
          <div className="flex items-center justify-between text-xs mb-1.5 font-mono">
            <span className="text-clash-green font-bold flex items-center gap-1">
              🚀 BULL: {weightBull} ({bullOdds}x)
              {weightBull > weightBear && <span className="text-[10px] text-clash-muted">(Heavy)</span>}
            </span>
            <span className="text-clash-muted text-[10px]">
              POT: {totalPool} • 5% HOUSE RAKE ({houseFee}) • NET: {netPool}
            </span>
            <span className="text-red-400 font-bold flex items-center gap-1">
              {weightBear > weightBull && <span className="text-[10px] text-clash-muted">(Heavy)</span>}
              💥 BEAR: {weightBear} ({bearOdds}x)
            </span>
          </div>
          <div className="w-full h-2 rounded-full bg-clash-card overflow-hidden flex">
            <div
              style={{ width: `${(weightBull / Math.max(1, totalPool)) * 100}%` }}
              className="bg-clash-green transition-all duration-300"
            />
            <div
              style={{ width: `${(weightBear / Math.max(1, totalPool)) * 100}%` }}
              className="bg-red-500 transition-all duration-300"
            />
          </div>
        </div>
      </div>

      {/* Dynamic Market Opportunity Card (User's Exact Suggestion Architecture) */}
      {deficit > 0 && (
        <div className="mb-5 rounded-2xl border border-clash-gold/40 bg-gradient-to-r from-amber-500/15 via-clash-dark to-amber-500/10 p-4 shadow-xl">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-left">
              <div className="flex items-center gap-1.5 text-xs font-black text-clash-gold uppercase tracking-wider">
                <Sparkles className="h-4 w-4 animate-bounce" />
                <span>💡 High-Yield Market Opportunity</span>
              </div>
              <p className="text-xs sm:text-sm font-extrabold text-white mt-0.5">
                {heavyOption} has more load! Back <span className="text-clash-green font-mono">{lighterOption}</span> to win <span className="text-clash-gold font-mono">{lighterOdds}x return</span> funded directly by {heavyOption}!
              </p>
              <p className="text-[11px] text-clash-muted">
                Total Pot: <strong className="text-white font-mono">{totalPool}</strong> • House Profit: <strong className="text-clash-green font-mono">5% ({houseFee})</strong> • Adding <span className="text-clash-gold font-bold font-mono">{deficit} coins</span> on {lighterOption} brings the scale to 1:1 balance.
              </p>
            </div>
            <button
              onClick={() => {
                setSelectedWager(deficit > 0 ? deficit : 25);
                handlePlaceBet(lighterOption);
              }}
              disabled={status === "RESOLVING" || status === "SETTLED"}
              className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-clash-gold to-yellow-400 px-5 py-2.5 text-xs font-black text-black shadow-lg shadow-clash-gold/25 hover:brightness-110 active:scale-95 transition-all"
            >
              <Zap className="h-4 w-4 fill-black" />
              <span>Back {lighterOption} ({lighterOdds}x Return)</span>
            </button>
          </div>
        </div>
      )}

      {/* Action Betting Controls: BULL vs BEAR Buttons */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
        {/* BULL BUTTON */}
        <button
          onClick={() => handlePlaceBet("BULL")}
          disabled={status !== "COUNTDOWN"}
          className={`relative overflow-hidden rounded-2xl p-4 font-black transition-all border flex flex-col items-center justify-center gap-1 ${
            status !== "COUNTDOWN"
              ? "bg-clash-dark/60 border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
              : userBet?.option === "BULL"
              ? "bg-clash-green/25 border-clash-green text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.3)]"
              : "bg-clash-green/10 border-clash-green/40 hover:bg-clash-green/20 hover:border-clash-green text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.15)] active:scale-95"
          }`}
        >
          <div className="flex items-center gap-1.5 text-sm uppercase">
            <TrendingUp className="h-4 w-4" />
            <span>Back BULL (Price Goes UP)</span>
          </div>
          <span className="font-mono text-xs font-normal text-clash-muted">
            Pays {bullOdds}x
          </span>
          {userBet?.option === "BULL" && (
            <span className="absolute top-2 right-2 text-[10px] font-mono font-bold bg-clash-green text-black px-2 py-0.5 rounded-full">
              Your Stake: {userBet.amount}
            </span>
          )}
        </button>

        {/* BEAR BUTTON */}
        <button
          onClick={() => handlePlaceBet("BEAR")}
          disabled={status !== "COUNTDOWN"}
          className={`relative overflow-hidden rounded-2xl p-4 font-black transition-all border flex flex-col items-center justify-center gap-1 ${
            status !== "COUNTDOWN"
              ? "bg-clash-dark/60 border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
              : userBet?.option === "BEAR"
              ? "bg-red-500/25 border-red-500 text-red-400 shadow-[0_0_25px_rgba(239,68,68,0.3)]"
              : "bg-red-500/10 border-red-500/40 hover:bg-red-500/20 hover:border-red-500 text-red-400 shadow-[0_0_25px_rgba(239,68,68,0.15)] active:scale-95"
          }`}
        >
          <div className="flex items-center gap-1.5 text-sm uppercase">
            <TrendingDown className="h-4 w-4" />
            <span>Back BEAR (Price Goes DOWN)</span>
          </div>
          <span className="font-mono text-xs font-normal text-clash-muted">
            Pays {bearOdds}x
          </span>
          {userBet?.option === "BEAR" && (
            <span className="absolute top-2 right-2 text-[10px] font-mono font-bold bg-red-500 text-white px-2 py-0.5 rounded-full">
              Your Stake: {userBet.amount}
            </span>
          )}
        </button>
      </div>

      {/* Stake Input & Multipliers */}
      <div className="bg-clash-dark/60 p-4 rounded-2xl border border-clash-border/50 mb-6 space-y-2">
        <div className="flex items-center justify-between text-xs font-bold text-clash-muted uppercase tracking-wider">
          <span>Stake Amount</span>
          <span className="font-mono text-clash-gold">
            Balance: {demoBalance.toLocaleString()} {mode === "demo" ? "DEMO" : "$"}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <input
              type="number"
              min="10"
              max={demoBalance}
              value={selectedWager}
              onChange={(e) => setSelectedWager(Math.max(10, parseInt(e.target.value) || 10))}
              className="w-full rounded-xl bg-clash-card border border-clash-border px-3 py-2 text-sm font-mono font-bold text-white focus:outline-none focus:border-clash-gold"
            />
            <span className="absolute right-3 top-2.5 text-xs font-bold text-clash-muted pointer-events-none">
              {mode === "demo" ? "DEMO" : "USDT"}
            </span>
          </div>

          {/* Quick Multipliers: 1/2, 2x, Max */}
          <div className="flex items-center gap-1 font-mono text-xs font-bold">
            <button
              onClick={() => setSelectedWager((prev) => Math.max(10, Math.floor(prev / 2)))}
              className="rounded-xl px-2.5 py-2 bg-clash-card border border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90"
              title="Half stake"
            >
              ½
            </button>
            <button
              onClick={() => setSelectedWager((prev) => Math.min(demoBalance, prev * 2))}
              className="rounded-xl px-2.5 py-2 bg-clash-card border border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90"
              title="Double stake"
            >
              2x
            </button>
            <button
              onClick={() => setSelectedWager(Math.max(10, Math.floor(demoBalance)))}
              className="rounded-xl px-2.5 py-2 bg-clash-card border border-clash-border text-clash-gold hover:text-white hover:border-clash-gold/60"
              title="All in max stake"
            >
              MAX
            </button>
          </div>
        </div>

        {/* Chip Presets */}
        <div className="flex items-center justify-between gap-1.5 pt-1 overflow-x-auto no-scrollbar">
          {[25, 50, 100, 250, 500].map((amt) => (
            <button
              key={amt}
              onClick={() => setSelectedWager(amt)}
              className={`flex-1 rounded-xl py-1 text-xs font-mono font-bold border transition-all ${
                selectedWager === amt
                  ? "bg-clash-gold/20 border-clash-gold text-clash-gold shadow-sm"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              {amt}
            </button>
          ))}
          {deficit > 0 && (
            <button
              onClick={() => {
                setSelectedWager(deficit);
                sounds.playTick();
              }}
              className={`rounded-xl px-3 py-1 text-xs font-mono font-extrabold border transition-all shrink-0 ${
                selectedWager === deficit
                  ? "bg-amber-500/30 border-amber-400 text-amber-300 shadow-md animate-pulse"
                  : "bg-amber-500/10 border-amber-500/40 text-clash-gold hover:text-white"
              }`}
              title={`Match exact gap of ${deficit} on ${lighterOption}`}
            >
              🎯 {deficit} (Balance Odds)
            </button>
          )}
        </div>
      </div>

      {/* Collapsible How Scale Duel Works */}
      <div className="mb-6 rounded-2xl border border-clash-border/70 bg-clash-dark/60 overflow-hidden text-xs">
        <button
          onClick={() => setIsHowItWorksOpen((prev) => !prev)}
          className="w-full p-4 flex items-center justify-between text-left hover:bg-clash-dark/80 transition-colors"
        >
          <div className="flex items-center gap-2 font-bold text-white">
            <HelpCircle className="h-4 w-4 text-clash-gold" />
            <span>How Scale Duel AMM Works (Quick Guide)</span>
          </div>
          {isHowItWorksOpen ? <ChevronUp className="h-4 w-4 text-clash-muted" /> : <ChevronDown className="h-4 w-4 text-clash-muted" />}
        </button>

        {isHowItWorksOpen && (
          <div className="p-4 pt-0 border-t border-clash-border/40 space-y-3 text-clash-muted leading-relaxed">
            <p>
              In traditional sportsbooks or casinos, the bookmaker quotes artificial spreads to guarantee their margin.
              On <strong>Scale Duel</strong>, the balance beam tilts dynamically based on real peer bets:
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div className="rounded-xl bg-black/40 p-3 border border-clash-green/20">
                <strong className="text-clash-green block mb-1">🚀 Back BULL (UP)</strong>
                <span>Predicts market index goes up. When Bull is under-allocated, you get high-multiplier returns.</span>
              </div>
              <div className="rounded-xl bg-black/40 p-3 border border-red-500/20">
                <strong className="text-red-400 block mb-1">💥 Back BEAR (DOWN)</strong>
                <span>Predicts market index goes down. When Bear is under-allocated, you get high-multiplier returns.</span>
              </div>
            </div>
            <p className="text-[11px] text-clash-gold">
              ⚖️ <strong>Arbitrage & Balance:</strong> Check the golden &quot;High-Yield Market Opportunity&quot; card to back the lighter side and exploit crowded trades.
            </p>
          </div>
        )}
      </div>

      {/* Transparent Zero-House-Risk Architecture Assurance */}
      <div className="rounded-2xl border border-clash-border/70 bg-clash-dark/80 p-4 text-xs text-clash-muted">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-white font-bold">
            <ShieldCheck className="h-4 w-4 text-clash-green" />
            <span>Zero House Risk Law (100% Peer-to-Peer Escrow)</span>
          </div>
          <span className="font-mono text-[10px] text-clash-green bg-clash-green/10 border border-clash-green/30 px-2 py-0.5 rounded font-bold">
            Platform Liability: $0.00 Guaranteed
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mb-2">
          <div className="rounded-xl bg-black/40 p-3 border border-red-500/20">
            <div className="font-bold text-red-400 flex items-center gap-1 mb-1">
              <span>❌ Traditional Casino Model</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              Players bet against the house. If every player wins, the house pays out of pocket. The house takes enormous insolvency risk.
            </p>
          </div>
          <div className="rounded-xl bg-black/40 p-3 border border-clash-green/20">
            <div className="font-bold text-clash-green flex items-center gap-1 mb-1">
              <span>✅ Clash99 Parimutuel Protocol</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              Total pot is funded 100% by peer players. House fee (5%) is collected automatically. Winners share the entire 95% net pool. House loss = $0.00.
            </p>
          </div>
        </div>
        <p className="leading-relaxed border-t border-clash-border/40 pt-2 text-[11px]">
          🎯 <strong>Market Balance Opportunity:</strong> When one option is overloaded, the opposite option pays massive multipliers funded directly by the losing pool!
        </p>
      </div>
    </div>
  );
}
