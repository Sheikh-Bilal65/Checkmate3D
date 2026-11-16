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
  Zap,
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { useCreateDuelContract, useJoinDuelContract, generateCommitment } from "@/lib/contracts/hooks";
import { auditLogger } from "@/lib/logger";

interface CoinFlipProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (payout: number, profit?: number) => void;
  onDemoLoss: (wager: number) => void;
  onDemoRefund?: (amount: number) => void;
}

type RoundStatus = "COUNTDOWN" | "OVERTIME" | "FLIPPING" | "SETTLED";

interface ActiveUserBet {
  choice: "Heads" | "Tails";
  amount: number;      // Credited stake in pool
  paidCost: number;    // Actual coins paid after rebalance discounts
  odds: number;        // Dynamic payout multiplier locked in
}

export function CoinFlipArena({ mode, demoBalance, onDemoWin, onDemoLoss, onDemoRefund }: CoinFlipProps) {
  const { isConnected } = useAccount();

  // Round Lifecycle
  const [roundNumber, setRoundNumber] = useState<number>(204);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(15);
  const [overtimeLeft, setOvertimeLeft] = useState<number>(5);

  // Wager & Options
  const [selectedWager, setSelectedWager] = useState<number>(25);
  const [userBet, setUserBet] = useState<ActiveUserBet | null>(null);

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

  // Calculate dynamic odds & rebalancing discount
  const totalWeight = weightHeads + weightTails;
  const headsDominance = totalWeight > 0 ? (weightHeads - weightTails) / totalWeight : 0;

  // Lighter side gets up to 15% discount on entry price & up to 2.25x boosted return!
  const tailsDiscountPct = headsDominance > 0.05 ? Math.min(15, Math.round(headsDominance * 40)) : 0;
  const headsDiscountPct = headsDominance < -0.05 ? Math.min(15, Math.round(Math.abs(headsDominance) * 40)) : 0;

  const headsOdds = +(Math.max(1.72, 1.96 - headsDominance * 0.8)).toFixed(2);
  const tailsOdds = +(Math.min(2.28, 1.96 + headsDominance * 0.8)).toFixed(2);

  const costHeads = Math.round(selectedWager * (1 - headsDiscountPct / 100));
  const costTails = Math.round(selectedWager * (1 - tailsDiscountPct / 100));

  // Auto-Lock if ratio exceeds 58% and difference > 120 coins
  const isHeadsLocked = totalWeight > 0 && weightHeads / totalWeight >= 0.58 && weightHeads - weightTails >= 120;
  const isTailsLocked = totalWeight > 0 && weightTails / totalWeight >= 0.58 && weightTails - weightHeads >= 120;

  // Countdown timer loop with dynamic peer order flow
  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (status === "COUNTDOWN") {
      timer = setInterval(() => {
        // Dynamic peer order flow: every 2 seconds, network peers enter bets
        setTimeLeft((prev) => {
          if (prev > 2 && prev % 2 === 0) {
            // Peers are incentivized to bet on the lighter discounted side (75% probability)
            const isHeadsHeavier = weightHeads > weightTails;
            const peerChoice = Math.random() < 0.75 
              ? (isHeadsHeavier ? "Tails" : "Heads") 
              : (isHeadsHeavier ? "Heads" : "Tails");
            const peerStake = [25, 50, 75][Math.floor(Math.random() * 3)];

            if (peerChoice === "Heads" && !isHeadsLocked) {
              setWeightHeads((w) => w + peerStake);
            } else if (peerChoice === "Tails" && !isTailsLocked) {
              setWeightTails((w) => w + peerStake);
            }
          }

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
  }, [status, weightHeads, weightTails, roundNumber, isHeadsLocked, isTailsLocked]);

  // Trim excess weight, refund trimmed portion immediately, & grant VIP Pass
  const handleScaleBalancingAndFlip = () => {
    const balancedWeight = Math.min(weightHeads, weightTails);
    const excess = Math.abs(weightHeads - weightTails);

    if (userBet) {
      const heavySide = weightHeads > weightTails ? "Heads" : "Tails";
      if (userBet.choice === heavySide) {
        // If user has VIP Priority Pass, they are 100% PROTECTED from trimming!
        if (hasVIPPriority) {
          setVipNotification(
            `🛡️ VIP Priority Protection: Your ${userBet.amount} coins on ${heavySide.toUpperCase()} were 100% shielded from trimming! Other peers were rebalanced.`
          );
          auditLogger.addLog(
            "VIP_PROTECTION",
            `User held VIP Priority Pass: Shielded from trimming on ${heavySide}. 0 coins trimmed.`,
            { roundNumber, userStake: userBet.amount },
            "success"
          );
          setHasVIPPriority(false); // Consumed for this round
        } else {
          // Fair proportional trimming across the heavy side
          const totalHeavy = heavySide === "Heads" ? weightHeads : weightTails;
          const userProportion = totalHeavy > 0 ? userBet.amount / totalHeavy : 0.5;
          const userTrimmed = Math.min(userBet.amount, Math.max(1, Math.round(excess * userProportion)));
          const refundAmount = Math.round(userBet.paidCost * (userTrimmed / userBet.amount));

          if (userTrimmed > 0) {
            if (mode === "demo" && onDemoRefund) {
              onDemoRefund(refundAmount);
            }
            const remainingStake = userBet.amount - userTrimmed;
            const remainingPaid = userBet.paidCost - refundAmount;

            if (remainingStake <= 0) {
              setUserBet(null);
            } else {
              setUserBet((prev) => (prev ? { ...prev, amount: remainingStake, paidCost: remainingPaid } : null));
            }

            // Award VIP Priority Pass for the next round
            setHasVIPPriority(true);
            sounds.playVIP();
            setVipNotification(
              `👑 CoinFlip Rebalance: ${userTrimmed} coins were trimmed to maintain 1:1 scale and refunded to your balance! Awarded VIP Priority Pass for Round #${roundNumber + 1}!`
            );
            auditLogger.addLog(
              "VIP_QUEUE",
              `User trimmed ${userTrimmed} coins (${refundAmount} refunded). Remaining active stake: ${remainingStake}. Awarded VIP Pass.`,
              { roundNumber, userTrimmed, refundAmount, remainingStake },
              "success"
            );
          }
        }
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

      // User wins if their choice matches and they have active stake in the duel (IMMUNE to VIP flag!)
      const isWin = Boolean(userBet && userBet.choice === outcome && userBet.amount > 0);
      
      // Strict 1:1 peer payout math: matched pot minus 5% platform rake
      // Gross return on winning share is 1.90x. With entry discount, ROI is up to 2.24x!
      const userOdds = userBet?.odds || 1.90;
      const payout = userBet ? +(userBet.amount * userOdds).toFixed(2) : 0;
      const profit = userBet ? +(payout - userBet.paidCost).toFixed(2) : 0;

      setLastWon(isWin);
      setLastPayout(payout);

      if (isWin && userBet) {
        sounds.playWin();
        confetti({
          particleCount: 85,
          spread: 75,
          origin: { y: 0.6 },
          colors: ["#00E701", "#FFD700", "#FFFFFF"],
        });
        if (mode === "demo") {
          // Credits gross payout (returning initial stake + profit!)
          onDemoWin(payout, profit);
        }
        auditLogger.addLog(
          "ESCROW",
          `CoinFlip Round #${roundNumber} Winner: ${outcome}. User Won: +${profit} (Gross Return ${payout} on ${userBet.paidCost} stake).`,
          { outcome, payout, profit, stake: userBet.paidCost },
          "success"
        );
      } else if (userBet && userBet.amount > 0) {
        // Stake was already deducted upon betting. No second deduction!
        auditLogger.addLog(
          "ESCROW",
          `CoinFlip Round #${roundNumber} Winner: ${outcome}. User lost: -${userBet.paidCost}. Opposing peer claimed pot.`,
          { outcome, lostAmount: userBet.paidCost },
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

  // User places bet into round pool (accumulates multiple bets on the same side!)
  const handlePlaceBet = (choice: "Heads" | "Tails") => {
    if (status !== "COUNTDOWN" && status !== "OVERTIME") return;

    // Prevent conflicting bet on opposite side within the same round
    if (userBet && userBet.choice !== choice) {
      alert(`⚠️ You have already backed ${userBet.choice.toUpperCase()} with ${userBet.amount} coins this round! You cannot bet against yourself. Add more to ${userBet.choice.toUpperCase()} or wait for Round #${roundNumber + 1}.`);
      return;
    }

    if (choice === "Heads" && isHeadsLocked) {
      alert("🔒 HEADS is capped (too heavy)! Bet on TAILS with boosted return & discount to balance the scale!");
      return;
    }
    if (choice === "Tails" && isTailsLocked) {
      alert("🔒 TAILS is capped (too heavy)! Bet on HEADS with boosted return & discount to balance the scale!");
      return;
    }

    const effectiveCost = choice === "Heads" ? costHeads : costTails;
    const discountPct = choice === "Heads" ? headsDiscountPct : tailsDiscountPct;
    const targetOdds = choice === "Heads" ? headsOdds : tailsOdds;

    if (mode === "demo") {
      if (demoBalance < effectiveCost) {
        alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
        return;
      }
      onDemoLoss(effectiveCost);
    }

    sounds.playFlip();

    // Accumulate stake across multiple clicks with blended odds calculation!
    setUserBet((prev) => {
      if (!prev) {
        return {
          choice,
          amount: selectedWager,
          paidCost: effectiveCost,
          odds: targetOdds,
        };
      }
      const newAmount = prev.amount + selectedWager;
      const newPaid = prev.paidCost + effectiveCost;
      const blendedOdds = +(((prev.amount * prev.odds) + (selectedWager * targetOdds)) / newAmount).toFixed(2);
      return {
        choice,
        amount: newAmount,
        paidCost: newPaid,
        odds: blendedOdds,
      };
    });

    if (choice === "Heads") {
      setWeightHeads((prev) => prev + selectedWager);
    } else {
      setWeightTails((prev) => prev + selectedWager);
    }

    const newTotal = (userBet?.amount || 0) + selectedWager;
    auditLogger.addLog(
      "MATCHING",
      `User bet on ${choice} (+${selectedWager} stake, Paid: ${effectiveCost}, Discount: ${discountPct}%, Odds: ${targetOdds}x). Total user stake on ${choice}: ${newTotal}.`,
      { choice, addedStake: selectedWager, effectiveCost, totalStake: newTotal },
      "info"
    );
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
                <p className="text-xs text-clash-muted">Equal Scale Balance • Rebalance Discounts Active</p>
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
          <div className="mt-4 rounded-2xl bg-clash-dark/70 p-3.5 border border-clash-border/60">
            <div className="flex items-center justify-between text-xs mb-1.5 font-mono">
              <span className="text-amber-400 font-bold flex items-center gap-1">
                👑 HEADS: {weightHeads} {mode === "demo" ? "DEMO" : "$"} ({headsOdds}x)
                {isHeadsLocked && <Lock className="h-3 w-3 text-red-400 inline" />}
              </span>
              <span className="text-clash-muted text-[10px]">1:1 EQUAL SCALE REQUIREMENT</span>
              <span className="text-blue-400 font-bold flex items-center gap-1">
                {isTailsLocked && <Lock className="h-3 w-3 text-red-400 inline" />}
                ⭐ TAILS: {weightTails} {mode === "demo" ? "DEMO" : "$"} ({tailsOdds}x)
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

            {/* Rebalance Bonus Announcement */}
            {(headsDiscountPct > 0 || tailsDiscountPct > 0) && (
              <div className="mt-2.5 flex items-center justify-center gap-1 text-[11px] font-bold text-clash-green bg-clash-green/10 py-1 px-3 rounded-lg border border-clash-green/30 animate-pulse">
                <Zap className="h-3.5 w-3.5" />
                <span>
                  {headsDiscountPct > 0
                    ? `🔥 REBALANCE BONUS: Back HEADS for ${headsDiscountPct}% OFF stake + ${headsOdds}x Boosted Return!`
                    : `🔥 REBALANCE BONUS: Back TAILS for ${tailsDiscountPct}% OFF stake + ${tailsOdds}x Boosted Return!`}
                </span>
              </div>
            )}
          </div>

          {/* User's Current Accumulated Bet Status */}
          {userBet && userBet.amount > 0 && (
            <div className="mt-3 rounded-xl border border-clash-green/40 bg-clash-green/5 p-3 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2">
                <span className="text-lg">{userBet.choice === "Heads" ? "👑" : "⭐"}</span>
                <div>
                  <span className="font-bold text-white">Your Active Bet on {userBet.choice.toUpperCase()}:</span>
                  <span className="block text-[11px] text-clash-muted">
                    Total Stake: <strong className="text-clash-green">{userBet.amount} {mode === "demo" ? "DEMO" : "$"}</strong> (Paid: {userBet.paidCost}) • Locked Odds: <strong>{userBet.odds}x</strong>
                  </span>
                </div>
              </div>
              <div className="text-right font-mono">
                <span className="text-[10px] text-clash-muted block">Potential Return</span>
                <span className="font-extrabold text-clash-green text-sm">
                  +{(userBet.amount * userBet.odds).toFixed(1)} {mode === "demo" ? "DEMO" : "$"}
                </span>
              </div>
            </div>
          )}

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
                className={`mt-5 flex items-center gap-2 text-sm font-extrabold px-5 py-2.5 rounded-2xl border animate-in zoom-in-95 ${
                  lastWon
                    ? "bg-clash-green/15 border-clash-green text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.3)]"
                    : "bg-red-500/15 border-red-500 text-red-400"
                }`}
              >
                {lastWon ? (
                  <>
                    <CheckCircle2 className="h-5 w-5" />
                    <span>
                      YOU WON! Total Payout: +{lastPayout?.toFixed(2)} {mode === "demo" ? "DEMO" : "USDT"} (Stake Returned + Profit credited)
                    </span>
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

          {/* Equal Weight Buttons: Heads vs Tails with Rebalance Incentives */}
          <div className="grid grid-cols-2 gap-4 mb-4">
            <button
              onClick={() => handlePlaceBet("Heads")}
              disabled={isFlipping || isHeadsLocked}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl p-4 font-bold transition-all border relative ${
                isHeadsLocked
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : userBet?.choice === "Heads"
                  ? "bg-amber-500/25 border-amber-400 text-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.3)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              {headsDiscountPct > 0 && (
                <span className="absolute -top-2.5 bg-clash-green text-black font-extrabold text-[10px] px-2 py-0.5 rounded-full shadow-sm animate-bounce">
                  {headsDiscountPct}% DISCOUNT
                </span>
              )}
              <div className="flex items-center gap-2">
                <span className="text-xl">👑</span>
                <span>{isHeadsLocked ? "HEADS LOCKED (CAPPED)" : "Pick Heads"}</span>
              </div>
              <div className="font-mono text-[11px] text-clash-muted flex items-center gap-2">
                <span>Pays {headsOdds}x</span>
                {headsDiscountPct > 0 && (
                  <span className="text-clash-green font-bold">Cost: {costHeads} for {selectedWager}</span>
                )}
              </div>
            </button>

            <button
              onClick={() => handlePlaceBet("Tails")}
              disabled={isFlipping || isTailsLocked}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl p-4 font-bold transition-all border relative ${
                isTailsLocked
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : userBet?.choice === "Tails"
                  ? "bg-blue-500/25 border-blue-400 text-blue-300 shadow-[0_0_20px_rgba(59,130,246,0.3)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              {tailsDiscountPct > 0 && (
                <span className="absolute -top-2.5 bg-clash-green text-black font-extrabold text-[10px] px-2 py-0.5 rounded-full shadow-sm animate-bounce">
                  {tailsDiscountPct}% DISCOUNT
                </span>
              )}
              <div className="flex items-center gap-2">
                <span className="text-xl">⭐</span>
                <span>{isTailsLocked ? "TAILS LOCKED (CAPPED)" : "Pick Tails"}</span>
              </div>
              <div className="font-mono text-[11px] text-clash-muted flex items-center gap-2">
                <span>Pays {tailsOdds}x</span>
                {tailsDiscountPct > 0 && (
                  <span className="text-clash-green font-bold">Cost: {costTails} for {selectedWager}</span>
                )}
              </div>
            </button>
          </div>

          {/* Stake Presets */}
          <div className="flex items-center justify-between gap-3 bg-clash-dark/60 p-3 rounded-2xl border border-clash-border/50">
            <span className="text-xs uppercase font-bold text-clash-muted">Stake Per Click:</span>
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
                <span className="font-bold text-white block">1. Multiple Bets Accumulate Accurately</span>
                <p>
                  You can click multiple times to stack your stake on your chosen side (e.g. 50 coins x 4 = 200 stake). Your full accumulated stake is matched 1:1 and paid out with full profit upon winning!
                </p>
              </div>

              <div className="rounded-2xl border border-clash-border/60 bg-clash-dark/70 p-3.5 space-y-1">
                <span className="font-bold text-white block">2. Dynamic Rebalance Discounts</span>
                <p>
                  When one side is heavier, betting on the lighter side grants you a <strong>cash discount (up to 15% OFF)</strong> plus <strong>boosted returns (up to 2.28x)</strong> to organically balance the scale!
                </p>
              </div>

              <div className="rounded-2xl border border-clash-border/60 bg-clash-dark/70 p-3.5 space-y-1">
                <span className="font-bold text-white block">3. Immediate Refund on Trimming</span>
                <p>
                  If the countdown ends and the scale is uneven after the 5s grace period, any trimmed excess is <strong>immediately refunded to your balance</strong>, plus you receive a <strong>👑 VIP Priority Pass</strong> for Round #{roundNumber + 1}!
                </p>
              </div>
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-clash-green/30 bg-clash-green/5 p-3.5 text-xs text-clash-green flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span className="font-mono text-[11px]">
              Zero-House-Risk Guarantee: Payouts are 100% peer funded by the opposing side.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
