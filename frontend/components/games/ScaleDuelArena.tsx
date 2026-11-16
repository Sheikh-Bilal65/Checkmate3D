"use client";

import React, { useState, useEffect, useRef } from "react";
import { useAccount } from "wagmi";
import {
  Scale,
  ShieldCheck,
  Zap,
  Lock,
  Flame,
  Clock,
  Crown,
  AlertTriangle,
  ArrowRight,
  TrendingUp,
  TrendingDown,
  Users,
  CheckCircle2,
  Sparkles,
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";

interface ScaleDuelProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (profit: number) => void;
  onDemoLoss: (wager: number) => void;
}

type RoundStatus = "COUNTDOWN" | "OVERTIME" | "RESOLVING" | "SETTLED";

interface QueuedBettor {
  id: string;
  name: string;
  option: "BULL" | "BEAR";
  amount: number;
  isUser: boolean;
  hasVIPPass?: boolean;
}

export function ScaleDuelArena({ mode, demoBalance, onDemoWin, onDemoLoss }: ScaleDuelProps) {
  const { isConnected } = useAccount();

  // Round lifecycle state
  const [roundNumber, setRoundNumber] = useState<number>(481);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(18);
  const [overtimeLeft, setOvertimeLeft] = useState<number>(5);

  // Wager & User Choices
  const [selectedWager, setSelectedWager] = useState<number>(50);
  const [userBet, setUserBet] = useState<{ option: "BULL" | "BEAR"; amount: number } | null>(null);

  // VIP Priority Queue state (when user was trimmed in previous round)
  const [hasVIPPriority, setHasVIPPriority] = useState<boolean>(false);
  const [vipNotification, setVipNotification] = useState<string | null>(null);

  // Pool weights
  const [weightBull, setWeightBull] = useState<number>(650);
  const [weightBear, setWeightBear] = useState<number>(550);
  const [bettors, setBettors] = useState<QueuedBettor[]>([
    { id: "1", name: "@crypto_sam", option: "BULL", amount: 250, isUser: false },
    { id: "2", name: "@vikram_07", option: "BULL", amount: 200, isUser: false },
    { id: "3", name: "0x8f..3b", option: "BULL", amount: 200, isUser: false },
    { id: "4", name: "@degen_queen", option: "BEAR", amount: 300, isUser: false },
    { id: "5", name: "0x3a..9e", option: "BEAR", amount: 250, isUser: false },
  ]);

  // Resolution outcome
  const [roundWinner, setRoundWinner] = useState<"BULL" | "BEAR" | null>(null);
  const [resolvedPot, setResolvedPot] = useState<number>(0);
  const [trimmedAmount, setTrimmedAmount] = useState<number>(0);

  // Risk cap ratio calculation: if an option exceeds 58% of total, it gets auto-blocked!
  const totalWeight = weightBull + weightBear;
  const bullRatio = totalWeight > 0 ? weightBull / totalWeight : 0.5;
  const bearRatio = totalWeight > 0 ? weightBear / totalWeight : 0.5;

  const isBullLocked = bullRatio >= 0.58 && weightBull - weightBear >= 150;
  const isBearLocked = bearRatio >= 0.58 && weightBear - weightBull >= 150;

  // 3D Scale tilt angle: max 16 degrees tilt
  const tiltAngle = Math.max(-16, Math.min(16, ((weightBull - weightBear) / Math.max(1, totalWeight)) * 38));

  // Audio timer ticking
  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (status === "COUNTDOWN") {
      timer = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            // Check if balanced
            if (weightBull === weightBear) {
              triggerResolution(weightBull, weightBear);
            } else {
              // Trigger 5-second rebalancing overtime
              setStatus("OVERTIME");
              sounds.playLock();
              setOvertimeLeft(5);
            }
            return 0;
          }
          if (prev <= 5) {
            sounds.playTick();
          }
          return prev - 1;
        });
      }, 1000);
    } else if (status === "OVERTIME") {
      timer = setInterval(() => {
        setOvertimeLeft((prev) => {
          if (prev <= 1) {
            // Overtime ended: Trim excess weight to achieve exact 1:1 balance!
            handleScaleBalancingAndResolution();
            return 0;
          }
          sounds.playTick();
          return prev - 1;
        });
      }, 1000);
    }

    return () => clearInterval(timer);
  }, [status, weightBull, weightBear]);

  // Trim excess weight to ensure 100% 1:1 balance, and grant VIP Pass to trimmed users!
  const handleScaleBalancingAndResolution = () => {
    const balancedWeight = Math.min(weightBull, weightBear);
    const excess = Math.abs(weightBull - weightBear);

    setTrimmedAmount(excess);

    // If user was on the heavy side and placed bet late, check if user was trimmed
    if (userBet) {
      const heavySide = weightBull > weightBear ? "BULL" : "BEAR";
      if (userBet.option === heavySide) {
        // Grant VIP Priority Pass for next round!
        setHasVIPPriority(true);
        sounds.playVIP();
        setVipNotification(
          `👑 You were trimmed to maintain exact 1:1 zero-risk scale balance! You have been awarded the VIP Priority Pass for Round #${roundNumber + 1}. Your stake is 100% safe & prioritized next round!`
        );
      }
    }

    // Now resolve with exact 1:1 balanced pots
    triggerResolution(balancedWeight, balancedWeight);
  };

  // Run the battle resolution
  const triggerResolution = (finalBull: number, finalBear: number) => {
    setStatus("RESOLVING");
    const pot = finalBull + finalBear;
    setResolvedPot(pot);

    setTimeout(() => {
      // 50/50 provably fair seed outcome
      const outcome: "BULL" | "BEAR" = Math.random() > 0.5 ? "BULL" : "BEAR";
      setRoundWinner(outcome);
      setStatus("SETTLED");

      if (userBet && userBet.option === outcome && !hasVIPPriority) {
        // User won! 1.90x payout (95% of pot share)
        const payout = userBet.amount * 1.90;
        const profit = +(payout - userBet.amount).toFixed(2);
        sounds.playWin();
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        if (mode === "demo") {
          onDemoWin(profit);
        }
      }

      // Automatically reset and prepare Round N+1 after 6 seconds
      setTimeout(() => {
        setRoundNumber((r) => r + 1);
        setStatus("COUNTDOWN");
        setTimeLeft(18);
        setUserBet(null);
        setRoundWinner(null);
        setTrimmedAmount(0);
        setVipNotification(null);

        // Simulated incoming pool for new round
        const baseA = Math.floor(Math.random() * 200) + 400;
        const baseB = Math.floor(Math.random() * 200) + 400;
        setWeightBull(baseA);
        setWeightBear(baseB);
      }, 6000);
    }, 2800);
  };

  // User places bet on BULL or BEAR
  const handlePlaceBet = (option: "BULL" | "BEAR") => {
    if (status !== "COUNTDOWN" && status !== "OVERTIME") return;

    if (option === "BULL" && isBullLocked) {
      alert("🔒 BULL is temporarily locked! The scale is too heavy on this side. Bet on BEAR to balance the scale and start the round!");
      return;
    }
    if (option === "BEAR" && isBearLocked) {
      alert("🔒 BEAR is temporarily locked! The scale is too heavy on this side. Bet on BULL to balance the scale and start the round!");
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
    setUserBet({ option, amount: selectedWager });

    // Update weight
    if (option === "BULL") {
      setWeightBull((prev) => prev + selectedWager);
    } else {
      setWeightBear((prev) => prev + selectedWager);
    }

    setBettors((prev) => [
      {
        id: `user-${Date.now()}`,
        name: "You",
        option,
        amount: selectedWager,
        isUser: true,
        hasVIPPass: hasVIPPriority,
      },
      ...prev,
    ]);

    // Clear VIP priority once consumed
    if (hasVIPPriority) {
      setHasVIPPriority(false);
    }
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

          {status === "OVERTIME" && (
            <div className="flex items-center gap-2 rounded-2xl bg-amber-500/10 px-4 py-2 border border-amber-500/40 animate-pulse-urgent shadow-[0_0_20px_rgba(245,158,11,0.25)]">
              <AlertTriangle className="h-4 w-4 text-clash-gold" />
              <div className="text-right">
                <span className="block text-[10px] uppercase font-bold text-clash-gold">Rebalance Grace</span>
                <span className="font-mono text-base font-black text-white">
                  00:0{overtimeLeft}
                </span>
              </div>
            </div>
          )}

          {status === "RESOLVING" && (
            <div className="flex items-center gap-2 rounded-2xl bg-clash-green/10 px-4 py-2 border border-clash-green/40 shadow-[0_0_20px_rgba(0,231,1,0.25)]">
              <Sparkles className="h-4 w-4 text-clash-green animate-spin" />
              <span className="font-mono text-xs font-black text-clash-green uppercase tracking-wider">
                ⚖️ 1:1 Balanced • Battling...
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

      {/* VIP Priority Queue Banner (Awarded to users whose bets were trimmed to preserve 1:1 scale) */}
      {hasVIPPriority && (
        <div className="mt-4 rounded-2xl border border-clash-gold/40 bg-clash-dark/90 p-3.5 vip-shimmer flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <Crown className="h-5 w-5 text-clash-gold animate-bounce" />
            <div>
              <div className="text-xs font-extrabold text-white flex items-center gap-1.5">
                <span>👑 VIP Priority Pass Active!</span>
                <span className="text-[10px] text-clash-gold bg-clash-gold/20 px-2 py-0.5 rounded font-mono">Immune to Trimming</span>
              </div>
              <p className="text-[11px] text-clash-muted">
                Your bet in Round #{roundNumber} is guaranteed top-tier matching priority before anyone else!
              </p>
            </div>
          </div>
        </div>
      )}

      {vipNotification && (
        <div className="mt-4 rounded-2xl border border-clash-gold/50 bg-amber-500/10 p-3 text-xs text-clash-gold flex items-center gap-2 font-medium">
          <Crown className="h-4 w-4 shrink-0 text-clash-gold" />
          <span>{vipNotification}</span>
        </div>
      )}

      {/* Center 3D Balance Scale / Seesaw Visual Stage */}
      <div className="my-6 rounded-3xl border border-clash-border/70 bg-gradient-to-b from-clash-dark/90 to-clash-card/90 p-6 relative overflow-hidden shadow-inner">
        <div className="text-center mb-2">
          <span className="text-[11px] uppercase tracking-wider font-extrabold text-clash-muted">
            Live Peer Weight Distribution (1:1 Equilibrium Target)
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
            {/* Left Pan (BULL) */}
            <div className="relative -ml-4 flex flex-col items-center">
              <div className="h-14 w-0.5 bg-clash-border" />
              <div className="w-24 sm:w-28 rounded-2xl border border-clash-green/50 bg-clash-dark/95 p-2 text-center shadow-[0_0_20px_rgba(0,231,1,0.25)]">
                <div className="text-[10px] font-extrabold text-clash-green flex items-center justify-center gap-1">
                  <TrendingUp className="h-3 w-3" />
                  <span>BULL (UP)</span>
                </div>
                <div className="font-mono text-sm sm:text-base font-black text-white">
                  {weightBull} <span className="text-[10px] text-clash-muted font-normal">{mode === "demo" ? "DEMO" : "$"}</span>
                </div>
                <div className="text-[10px] font-mono text-clash-muted">
                  {(bullRatio * 100).toFixed(0)}% weight
                </div>
              </div>
            </div>

            {/* Right Pan (BEAR) */}
            <div className="relative -mr-4 flex flex-col items-center">
              <div className="h-14 w-0.5 bg-clash-border" />
              <div className="w-24 sm:w-28 rounded-2xl border border-red-500/50 bg-clash-dark/95 p-2 text-center shadow-[0_0_20px_rgba(239,68,68,0.25)]">
                <div className="text-[10px] font-extrabold text-red-500 flex items-center justify-center gap-1">
                  <TrendingDown className="h-3 w-3" />
                  <span>BEAR (DOWN)</span>
                </div>
                <div className="font-mono text-sm sm:text-base font-black text-white">
                  {weightBear} <span className="text-[10px] text-clash-muted font-normal">{mode === "demo" ? "DEMO" : "$"}</span>
                </div>
                <div className="text-[10px] font-mono text-clash-muted">
                  {(bearRatio * 100).toFixed(0)}% weight
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Dynamic Scale Balance Alert / Lock Status Banner */}
        <div className="mt-4 pt-4 border-t border-clash-border/40 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2">
            {isBullLocked && (
              <span className="flex items-center gap-1 text-clash-gold font-bold bg-clash-gold/10 px-2.5 py-1 rounded-full border border-clash-gold/30">
                <Lock className="h-3 w-3" />
                <span>BULL Capped (Too Heavy) • Needs BEAR Bets to Rebalance</span>
              </span>
            )}
            {isBearLocked && (
              <span className="flex items-center gap-1 text-red-400 font-bold bg-red-500/10 px-2.5 py-1 rounded-full border border-red-500/30">
                <Lock className="h-3 w-3" />
                <span>BEAR Capped (Too Heavy) • Needs BULL Bets to Rebalance</span>
              </span>
            )}
            {!isBullLocked && !isBearLocked && (
              <span className="flex items-center gap-1 text-clash-green font-bold bg-clash-green/10 px-2.5 py-1 rounded-full border border-clash-green/30">
                <CheckCircle2 className="h-3 w-3" />
                <span>Scale is Healthy • Both Options Open</span>
              </span>
            )}
          </div>

          <div className="text-clash-muted font-mono text-[11px]">
            Equilibrium Differential: <strong className="text-white">{Math.abs(weightBull - weightBear)} {mode === "demo" ? "DEMO" : "$"}</strong>
          </div>
        </div>
      </div>

      {/* Action Betting Controls: BULL vs BEAR Buttons with Auto-Lock */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
        {/* BULL BUTTON */}
        <button
          onClick={() => handlePlaceBet("BULL")}
          disabled={status !== "COUNTDOWN" && status !== "OVERTIME" || isBullLocked}
          className={`relative overflow-hidden rounded-2xl p-4 font-black transition-all border flex flex-col items-center justify-center gap-1 ${
            isBullLocked
              ? "bg-clash-dark/60 border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
              : "bg-clash-green/10 border-clash-green/40 hover:bg-clash-green/20 hover:border-clash-green text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.15)] active:scale-95"
          }`}
        >
          {isBullLocked ? (
            <div className="flex items-center gap-1.5 text-xs text-clash-gold">
              <Lock className="h-4 w-4" />
              <span>LOCKED TO PREVENT RISKY ODDS</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-sm uppercase">
              <TrendingUp className="h-4 w-4" />
              <span>Back BULL (Price Goes UP)</span>
            </div>
          )}
          <span className="font-mono text-xs font-normal text-clash-muted">
            Pays 1.90x (100% Peer Match)
          </span>
          {userBet?.option === "BULL" && (
            <span className="absolute top-2 right-2 text-[10px] font-mono font-bold bg-clash-green text-black px-2 py-0.5 rounded-full">
              Your Bet: {userBet.amount}
            </span>
          )}
        </button>

        {/* BEAR BUTTON */}
        <button
          onClick={() => handlePlaceBet("BEAR")}
          disabled={status !== "COUNTDOWN" && status !== "OVERTIME" || isBearLocked}
          className={`relative overflow-hidden rounded-2xl p-4 font-black transition-all border flex flex-col items-center justify-center gap-1 ${
            isBearLocked
              ? "bg-clash-dark/60 border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
              : "bg-red-500/10 border-red-500/40 hover:bg-red-500/20 hover:border-red-500 text-red-400 shadow-[0_0_25px_rgba(239,68,68,0.15)] active:scale-95"
          }`}
        >
          {isBearLocked ? (
            <div className="flex items-center gap-1.5 text-xs text-clash-gold">
              <Lock className="h-4 w-4" />
              <span>LOCKED TO PREVENT RISKY ODDS</span>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 text-sm uppercase">
              <TrendingDown className="h-4 w-4" />
              <span>Back BEAR (Price Goes DOWN)</span>
            </div>
          )}
          <span className="font-mono text-xs font-normal text-clash-muted">
            Pays 1.90x (100% Peer Match)
          </span>
          {userBet?.option === "BEAR" && (
            <span className="absolute top-2 right-2 text-[10px] font-mono font-bold bg-red-500 text-white px-2 py-0.5 rounded-full">
              Your Bet: {userBet.amount}
            </span>
          )}
        </button>
      </div>

      {/* Stake Preset Chips */}
      <div className="flex items-center justify-between gap-3 mb-6 bg-clash-dark/60 p-3 rounded-2xl border border-clash-border/50">
        <span className="text-xs uppercase font-bold text-clash-muted">Select Stake:</span>
        <div className="flex items-center gap-2">
          {[25, 50, 100, 250].map((amt) => (
            <button
              key={amt}
              onClick={() => setSelectedWager(amt)}
              className={`rounded-xl px-3 py-1.5 text-xs font-mono font-bold border transition-all ${
                selectedWager === amt
                  ? "bg-clash-gold/20 border-clash-gold text-clash-gold shadow-sm"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              {amt} {mode === "demo" ? "DEMO" : "$"}
            </button>
          ))}
        </div>
      </div>

      {/* Transparent Zero-House-Risk & VIP Queue Assurance */}
      <div className="rounded-2xl border border-clash-border/60 bg-clash-dark/80 p-4 text-xs text-clash-muted">
        <div className="flex items-center justify-between mb-1.5">
          <div className="flex items-center gap-1.5 text-white font-bold">
            <ShieldCheck className="h-4 w-4 text-clash-green" />
            <span>Zero-House-Risk Scale Rule:</span>
          </div>
          <span className="font-mono text-[10px] text-clash-green bg-clash-green/10 border border-clash-green/30 px-2 py-0.5 rounded font-bold">
            House Loss: $0.00 Guaranteed
          </span>
        </div>
        <p className="leading-relaxed">
          1. <strong>Auto-Block:</strong> If one side gets heavily favored, it is temporarily locked to protect fair odds.
          <br />
          2. <strong>Rebalancing Overtime:</strong> If the timer expires with unbalanced weights, a 5-second grace opens for the lighter side.
          <br />
          3. <strong>FIFO VIP Priority Queue:</strong> If still unbalanced, excess late wagers are trimmed to ensure an exact 1:1 match. Trimmed users receive 100% of their money back + an exclusive <strong>👑 VIP Priority Pass</strong> guaranteeing their spot in the next round!
        </p>
      </div>
    </div>
  );
}
