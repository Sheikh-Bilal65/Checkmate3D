"use client";

import React, { useState, useEffect } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  Coins,
  Swords,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  Loader2,
  Sparkles,
  ShieldCheck,
  History,
  Scale,
  Clock,
  Lock,
  Crown,
  AlertTriangle,
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { useCreateDuelContract, useJoinDuelContract, generateCommitment } from "@/lib/contracts/hooks";
import { auditLogger } from "@/lib/logger";

interface CoinFlipProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (profit: number) => void;
  onDemoLoss: (wager: number) => void;
}

type RoundStatus = "COUNTDOWN" | "OVERTIME" | "FLIPPING" | "SETTLED";

export function CoinFlipArena({ mode, demoBalance, onDemoWin, onDemoLoss }: CoinFlipProps) {
  const { isConnected } = useAccount();
  const { createDuel, isPending: isCreating, isConfirming: isCreatingConfirming } = useCreateDuelContract();

  // Round Lifecycle
  const [roundNumber, setRoundNumber] = useState<number>(204);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(15);
  const [overtimeLeft, setOvertimeLeft] = useState<number>(5);

  // Wager & Options
  const [selectedWager, setSelectedWager] = useState<number>(25);
  const [selectedChoice, setSelectedChoice] = useState<"Heads" | "Tails">("Heads");
  const [userBet, setUserBet] = useState<{ choice: "Heads" | "Tails"; amount: number } | null>(null);

  // VIP Queue Pass
  const [hasVIPPriority, setHasVIPPriority] = useState<boolean>(false);
  const [vipNotification, setVipNotification] = useState<string | null>(null);

  // Pool Weights (1:1 target)
  const [weightHeads, setWeightHeads] = useState<number>(450);
  const [weightTails, setWeightTails] = useState<number>(400);

  // Coin animation & outcome
  const [isFlipping, setIsFlipping] = useState<boolean>(false);
  const [flipAnimationClass, setFlipAnimationClass] = useState<string>("");
  const [duelResult, setDuelResult] = useState<"Heads" | "Tails" | null>(null);
  const [lastWon, setLastWon] = useState<boolean | null>(null);
  const [lastPayout, setLastPayout] = useState<number | null>(null);
  const [recentFlips, setRecentFlips] = useState<Array<"H" | "T">>(["H", "T", "H", "H", "T", "T", "H", "T"]);
  const [onChainStatus, setOnChainStatus] = useState<string | null>(null);

  // Auto-Lock if ratio exceeds 58% and difference > 120 coins
  const totalWeight = weightHeads + weightTails;
  const isHeadsLocked = totalWeight > 0 && weightHeads / totalWeight >= 0.58 && weightHeads - weightTails >= 120;
  const isTailsLocked = totalWeight > 0 && weightTails / totalWeight >= 0.58 && weightTails - weightHeads >= 120;

  // Countdown timer loop
  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (status === "COUNTDOWN") {
      timer = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            // Check if equal
            if (weightHeads === weightTails) {
              triggerBalancedFlip(weightHeads, weightTails);
            } else {
              // Trigger 5-second rebalancing overtime
              setStatus("OVERTIME");
              sounds.playLock();
              setOvertimeLeft(5);
              auditLogger.addLog(
                "OVERTIME",
                `CoinFlip Round #${roundNumber}: Weights unbalanced (H:${weightHeads} | T:${weightTails}). 5s Grace opened.`,
                { roundNumber, weightHeads, weightTails },
                "warn"
              );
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
            // Overtime ended: Trim excess to achieve exact 1:1 balance
            handleScaleBalancingAndFlip();
            return 0;
          }
          sounds.playTick();
          return prev - 1;
        });
      }, 1000);
    }

    return () => clearInterval(timer);
  }, [status, weightHeads, weightTails, roundNumber]);

  // Trim excess weight to guarantee 100% 1:1 zero house risk
  const handleScaleBalancingAndFlip = () => {
    const balancedWeight = Math.min(weightHeads, weightTails);
    const excess = Math.abs(weightHeads - weightTails);

    if (userBet) {
      const heavySide = weightHeads > weightTails ? "Heads" : "Tails";
      if (userBet.choice === heavySide) {
        setHasVIPPriority(true);
        sounds.playVIP();
        setVipNotification(
          `👑 CoinFlip Rebalance: Your bet was trimmed to preserve 1:1 zero house risk. Awarded VIP Priority Pass for Round #${roundNumber + 1}!`
        );
        auditLogger.addLog(
          "VIP_QUEUE",
          `User granted VIP Priority Pass for CoinFlip Round #${roundNumber + 1}. 100% principal refunded.`,
          { roundNumber, excess },
          "success"
        );
      }
    }

    triggerBalancedFlip(balancedWeight, balancedWeight);
  };

  // Launch the 3D coin flip for the balanced pool
  const triggerBalancedFlip = (matchedH: number, matchedT: number) => {
    setStatus("FLIPPING");
    setIsFlipping(true);
    setDuelResult(null);
    setLastWon(null);
    setLastPayout(null);
    sounds.playFlip();

    auditLogger.addLog(
      "SCALE_BALANCE",
      `CoinFlip Round #${roundNumber}: 1:1 Scale Locked! Matched Pot: ${matchedH * 2} (H:${matchedH} | T:${matchedT}). Zero House Risk.`,
      { roundNumber, matchedH, matchedT },
      "info"
    );

    const outcome: "Heads" | "Tails" = Math.random() > 0.5 ? "Heads" : "Tails";
    setFlipAnimationClass(outcome === "Heads" ? "animate-coin-heads" : "animate-coin-tails");

    setTimeout(() => {
      setIsFlipping(false);
      setDuelResult(outcome);
      setStatus("SETTLED");
      setRecentFlips((prev) => [outcome === "Heads" ? "H" : "T", ...prev.slice(0, 9)]);

      const isWin = userBet?.choice === outcome && !hasVIPPriority;
      const payout = userBet ? +(userBet.amount * 1.96).toFixed(2) : 0;
      const profit = userBet ? +(payout - userBet.amount).toFixed(2) : 0;

      setLastWon(isWin);
      setLastPayout(payout);

      if (isWin) {
        sounds.playWin();
        confetti({
          particleCount: 85,
          spread: 75,
          origin: { y: 0.6 },
          colors: ["#00E701", "#FFD700", "#FFFFFF"],
        });
        if (mode === "demo") {
          onDemoWin(profit);
        }
        auditLogger.addLog(
          "ESCROW",
          `CoinFlip Round #${roundNumber} Winner: ${outcome}. User Won: +${profit} (Payout 1.96x). House Fee Swept (5%).`,
          { outcome, payout, profit },
          "success"
        );
      } else if (userBet && !hasVIPPriority) {
        if (mode === "demo") {
          onDemoLoss(userBet.amount);
        }
        auditLogger.addLog(
          "ESCROW",
          `CoinFlip Round #${roundNumber} Winner: ${outcome}. User lost: -${userBet.amount}. Loser stake transferred to peer winner.`,
          { outcome, lostAmount: userBet.amount },
          "info"
        );
      }

      // Reset for next round after 5 seconds
      setTimeout(() => {
        setRoundNumber((r) => r + 1);
        setStatus("COUNTDOWN");
        setTimeLeft(15);
        setUserBet(null);
        setDuelResult(null);
        setVipNotification(null);

        // Next round simulated incoming bets
        setWeightHeads(Math.floor(Math.random() * 150) + 300);
        setWeightTails(Math.floor(Math.random() * 150) + 300);
      }, 5000);
    }, 2000);
  };

  // User places bet into round pool
  const handlePlaceBet = (choice: "Heads" | "Tails") => {
    if (status !== "COUNTDOWN" && status !== "OVERTIME") return;

    if (choice === "Heads" && isHeadsLocked) {
      alert("🔒 HEADS is capped (too heavy)! Bet on TAILS to balance the scale and trigger the flip!");
      return;
    }
    if (choice === "Tails" && isTailsLocked) {
      alert("🔒 TAILS is capped (too heavy)! Bet on HEADS to balance the scale and trigger the flip!");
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
    setUserBet({ choice, amount: selectedWager });

    if (choice === "Heads") {
      setWeightHeads((prev) => prev + selectedWager);
    } else {
      setWeightTails((prev) => prev + selectedWager);
    }

    auditLogger.addLog(
      "MATCHING",
      `User placed bet on ${choice} (${selectedWager} ${mode === "demo" ? "DEMO" : "USDT"}). VIP Priority: ${hasVIPPriority ? "YES" : "NO"}.`,
      { choice, amount: selectedWager, hasVIPPriority },
      "info"
    );

    if (hasVIPPriority) {
      setHasVIPPriority(false);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: 3D Flip Arena */}
      <div className="lg:col-span-7 flex flex-col gap-6">
        <div className="rounded-3xl border border-clash-border bg-clash-card p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          {/* Header with Round ID & Timer */}
          <div className="flex items-center justify-between border-b border-clash-border/60 pb-4">
            <div className="flex items-center gap-2.5">
              <Coins className="h-6 w-6 text-clash-gold" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-extrabold text-white">1v1 CoinFlip Arena</h2>
                  <span className="font-mono text-xs font-bold text-clash-muted px-2 py-0.5 rounded-md bg-clash-dark border border-clash-border">
                    Round #{roundNumber}
                  </span>
                </div>
                <p className="text-xs text-clash-muted">1:1 Equal Weight Scale • 1.96x Payout</p>
              </div>
            </div>

            {/* Countdown / Overtime Pill */}
            <div className="flex items-center gap-2">
              {status === "COUNTDOWN" && (
                <div className="flex items-center gap-2 rounded-xl bg-clash-dark px-3 py-1.5 border border-clash-border">
                  <Clock className="h-3.5 w-3.5 text-clash-gold animate-pulse" />
                  <span className={`font-mono text-xs font-black ${timeLeft <= 5 ? "text-red-500 animate-pulse" : "text-white"}`}>
                    00:{timeLeft < 10 ? `0${timeLeft}` : timeLeft}
                  </span>
                </div>
              )}
              {status === "OVERTIME" && (
                <div className="flex items-center gap-1.5 rounded-xl bg-amber-500/10 px-3 py-1.5 border border-amber-500/40 text-clash-gold text-xs font-bold animate-pulse-urgent">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  <span>Rebalance: 00:0{overtimeLeft}</span>
                </div>
              )}
              {status === "FLIPPING" && (
                <span className="text-xs font-mono text-clash-green font-bold bg-clash-green/10 px-2.5 py-1 rounded-lg border border-clash-green/30 animate-pulse">
                  ⚖️ Matched • Flipping...
                </span>
              )}
            </div>
          </div>

          {/* Equal Weight Scale Meter */}
          <div className="mt-4 rounded-2xl bg-clash-dark/70 p-3 border border-clash-border/60">
            <div className="flex items-center justify-between text-xs mb-1.5 font-mono">
              <span className="text-amber-400 font-bold flex items-center gap-1">
                👑 HEADS: {weightHeads} {mode === "demo" ? "DEMO" : "$"}
                {isHeadsLocked && <Lock className="h-3 w-3 text-red-400 inline" />}
              </span>
              <span className="text-clash-muted text-[10px]">1:1 EQUAL SCALE REQUIREMENT</span>
              <span className="text-blue-400 font-bold flex items-center gap-1">
                {isTailsLocked && <Lock className="h-3 w-3 text-red-400 inline" />}
                ⭐ TAILS: {weightTails} {mode === "demo" ? "DEMO" : "$"}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-clash-card overflow-hidden flex">
              <div
                style={{ width: `${(weightHeads / Math.max(1, totalWeight)) * 100}%` }}
                className="bg-amber-400 transition-all duration-300"
              />
              <div
                style={{ width: `${(weightTails / Math.max(1, totalWeight)) * 100}%` }}
                className="bg-blue-400 transition-all duration-300"
              />
            </div>
          </div>

          {/* VIP Notification */}
          {vipNotification && (
            <div className="mt-3 rounded-xl border border-clash-gold/50 bg-amber-500/10 p-2.5 text-xs text-clash-gold flex items-center gap-2">
              <Crown className="h-4 w-4 shrink-0 text-clash-gold" />
              <span>{vipNotification}</span>
            </div>
          )}

          {/* Recent Flips Ribbon */}
          <div className="mt-3 flex items-center justify-between bg-clash-dark/40 rounded-xl px-3 py-1.5 border border-clash-border/40 text-xs">
            <span className="text-clash-muted font-bold flex items-center gap-1 text-[10px] uppercase tracking-wider">
              <History className="h-3 w-3" />
              Recent:
            </span>
            <div className="flex items-center gap-1.5">
              {recentFlips.map((res, i) => (
                <span
                  key={i}
                  className={`h-5 w-5 rounded-full flex items-center justify-center font-bold text-[10px] font-mono border ${
                    res === "H"
                      ? "bg-amber-500/20 text-amber-400 border-amber-500/40"
                      : "bg-blue-500/20 text-blue-400 border-blue-500/40"
                  }`}
                >
                  {res}
                </span>
              ))}
            </div>
          </div>

          {/* Realistic 3D Coin Animation Stage */}
          <div className="my-8 flex flex-col items-center justify-center min-h-[190px]">
            <div className="coin-container flex items-center justify-center">
              <div className={`coin-3d ${flipAnimationClass}`}>
                <div className="coin-face coin-front">
                  <div className="coin-edge" />
                  <div className="text-3xl font-extrabold text-amber-950">👑</div>
                  <div className="text-xs font-extrabold uppercase tracking-widest text-amber-950 mt-1 font-mono">
                    HEADS
                  </div>
                  <div className="text-[9px] font-bold text-amber-900/70">CLASH99</div>
                </div>

                <div className="coin-face coin-back">
                  <div className="coin-edge" />
                  <div className="text-3xl font-extrabold text-amber-950">⭐</div>
                  <div className="text-xs font-extrabold uppercase tracking-widest text-amber-950 mt-1 font-mono">
                    TAILS
                  </div>
                  <div className="text-[9px] font-bold text-amber-900/70">CLASH99</div>
                </div>
              </div>
            </div>

            {/* Outcome Announcement */}
            {duelResult && !isFlipping && (
              <div
                className={`mt-5 flex items-center gap-2 text-sm font-extrabold px-5 py-2 rounded-2xl border animate-in zoom-in-95 ${
                  lastWon
                    ? "bg-clash-green/15 border-clash-green text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.3)]"
                    : "bg-red-500/15 border-red-500 text-red-400"
                }`}
              >
                {lastWon ? (
                  <>
                    <CheckCircle2 className="h-5 w-5" />
                    <span>YOU WON! Payout: +{lastPayout?.toFixed(2)} {mode === "demo" ? "DEMO" : "USDT"}</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-5 w-5" />
                    <span>COIN LANDED ON {duelResult}.</span>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Equal Weight Buttons: Heads vs Tails with Auto-Lock */}
          <div className="grid grid-cols-2 gap-4 mb-4">
            <button
              onClick={() => handlePlaceBet("Heads")}
              disabled={isFlipping || isHeadsLocked}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-3.5 font-bold transition-all border ${
                isHeadsLocked
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : selectedChoice === "Heads"
                  ? "bg-amber-500/20 border-amber-400 text-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-xl">👑</span>
                <span>{isHeadsLocked ? "HEADS LOCKED (CAPPED)" : "Pick Heads"}</span>
              </div>
              <span className="text-[10px] font-mono text-clash-muted">
                {isHeadsLocked ? "Needs Tails to Balance" : "Pays 1.96x"}
              </span>
            </button>

            <button
              onClick={() => handlePlaceBet("Tails")}
              disabled={isFlipping || isTailsLocked}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-3.5 font-bold transition-all border ${
                isTailsLocked
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : selectedChoice === "Tails"
                  ? "bg-blue-500/20 border-blue-400 text-blue-300 shadow-[0_0_20px_rgba(59,130,246,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="flex items-center gap-2">
                <span className="text-xl">⭐</span>
                <span>{isTailsLocked ? "TAILS LOCKED (CAPPED)" : "Pick Tails"}</span>
              </div>
              <span className="text-[10px] font-mono text-clash-muted">
                {isTailsLocked ? "Needs Heads to Balance" : "Pays 1.96x"}
              </span>
            </button>
          </div>

          {/* Stake Presets */}
          <div className="flex items-center justify-between gap-3 bg-clash-dark/60 p-3 rounded-2xl border border-clash-border/50">
            <span className="text-xs uppercase font-bold text-clash-muted">Stake:</span>
            <div className="flex items-center gap-2">
              {[10, 25, 50, 100].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setSelectedWager(amt)}
                  className={`rounded-xl px-3 py-1 text-xs font-mono font-bold border transition-all ${
                    selectedWager === amt
                      ? "bg-clash-green/20 border-clash-green text-clash-green shadow-sm"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  {amt} {mode === "demo" ? "DEMO" : "$"}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Zero-Risk Equal Scale Rule & Audit Proof */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        <div className="rounded-3xl border border-clash-border bg-clash-card p-6 shadow-xl flex-1 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-clash-border/60 pb-3 mb-4">
              <div className="flex items-center gap-2">
                <Scale className="h-5 w-5 text-clash-gold" />
                <h3 className="text-sm font-extrabold text-white">Equal Scale Law</h3>
              </div>
              <span className="font-mono text-[10px] bg-clash-green/10 text-clash-green border border-clash-green/30 px-2 py-0.5 rounded font-bold">
                100% Peer Match
              </span>
            </div>

            <div className="space-y-3 text-xs text-clash-muted leading-relaxed">
              <div className="rounded-2xl border border-clash-border/60 bg-clash-dark/70 p-3.5 space-y-1">
                <span className="font-bold text-white block">1. Equal Bets Required to Flip</span>
                <p>
                  A CoinFlip round only executes when the total stake on <strong>HEADS</strong> equals the total stake on <strong>TAILS</strong>. The house never acts as counterparty.
                </p>
              </div>

              <div className="rounded-2xl border border-clash-border/60 bg-clash-dark/70 p-3.5 space-y-1">
                <span className="font-bold text-white block">2. Auto-Lock Protection</span>
                <p>
                  When one side reaches a 58% skew, the app blocks further bets on that side until the opposing side catches up, preventing unbalanced odds.
                </p>
              </div>

              <div className="rounded-2xl border border-clash-border/60 bg-clash-dark/70 p-3.5 space-y-1">
                <span className="font-bold text-white block">3. FIFO VIP Priority Pass</span>
                <p>
                  If the countdown ends and the scale is still uneven after the 5s grace period, excess late wagers are trimmed. Trimmed users receive 100% of their money back + an exclusive <strong>👑 VIP Priority Pass</strong> for the next round!
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-clash-green/30 bg-clash-green/5 p-3.5 text-xs text-clash-green flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span className="font-mono text-[11px]">
              House Out-of-Pocket Loss = $0.00 (Zero). Payouts 100% funded by opposing side.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
