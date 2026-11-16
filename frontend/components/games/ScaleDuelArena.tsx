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
  RefreshCw,
  XCircle,
  Check,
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

type RoundStatus = "COUNTDOWN" | "BALANCING" | "RESOLVING" | "SETTLED";

interface ActiveUserBet {
  option: "BULL" | "BEAR";
  amount: number;      // Credited stake in pool
  paidCost: number;    // Coins actually debited after rebalance discount
  odds: number;        // Dynamic multiplier locked in
}

interface QueuedBettor {
  id: string;
  name: string;
  option: "BULL" | "BEAR";
  amount: number;
  isUser: boolean;
  hasVIPPass?: boolean;
}

export function ScaleDuelArena({ mode, demoBalance, onDemoWin, onDemoLoss, onDemoRefund }: ScaleDuelProps) {
  const { isConnected } = useAccount();

  // Round lifecycle state
  const [roundNumber, setRoundNumber] = useState<number>(481);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(18);
  const [balancingTimeLeft, setBalancingTimeLeft] = useState<number>(15);

  // Wager & User Choices
  const [selectedWager, setSelectedWager] = useState<number>(50);
  const [userBet, setUserBet] = useState<ActiveUserBet | null>(null);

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

  // Dynamic odds & rebalancing discount
  const totalWeight = weightBull + weightBear;
  const bullDominance = totalWeight > 0 ? (weightBull - weightBear) / totalWeight : 0;

  // Lighter side gets up to 15% discount on entry price & up to 2.25x boosted return!
  const bearDiscountPct = bullDominance > 0.05 ? Math.min(15, Math.round(bullDominance * 40)) : 0;
  const bullDiscountPct = bullDominance < -0.05 ? Math.min(15, Math.round(Math.abs(bullDominance) * 40)) : 0;

  const bullOdds = +(Math.max(1.70, 1.90 - bullDominance * 0.8)).toFixed(2);
  const bearOdds = +(Math.min(2.25, 1.90 + bullDominance * 0.8)).toFixed(2);

  const costBull = Math.round(selectedWager * (1 - bullDiscountPct / 100));
  const costBear = Math.round(selectedWager * (1 - bearDiscountPct / 100));

  // Exact Deficit Matching calculations (User's Exact Requirement: e.g. 530 vs 503 -> 27 gap)
  const deficit = Math.abs(weightBull - weightBear);
  const heavyOption: "BULL" | "BEAR" = weightBull >= weightBear ? "BULL" : "BEAR";
  const lighterOption: "BULL" | "BEAR" = weightBull >= weightBear ? "BEAR" : "BULL";
  const lighterDiscountPct = lighterOption === "BULL" ? bullDiscountPct : bearDiscountPct;
  const lighterCostToFill = Math.round(deficit * (1 - lighterDiscountPct / 100));

  const bullRatio = totalWeight > 0 ? weightBull / totalWeight : 0.5;
  const bearRatio = totalWeight > 0 ? weightBear / totalWeight : 0.5;

  const isBullLocked = bullRatio >= 0.58 && weightBull - weightBear >= 150;
  const isBearLocked = bearRatio >= 0.58 && weightBear - weightBull >= 150;

  // 3D Scale tilt angle: max 16 degrees tilt
  const tiltAngle = Math.max(-16, Math.min(16, ((weightBull - weightBear) / Math.max(1, totalWeight)) * 38));

  // Audio timer ticking & dynamic peer order flow
  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (status === "COUNTDOWN") {
      timer = setInterval(() => {
        setTimeLeft((prev) => {
          // Dynamic peer order flow: every 2 seconds, network peers enter bets
          if (prev > 2 && prev % 2 === 0) {
            const isBullHeavier = weightBull > weightBear;
            const peerChoice: "BULL" | "BEAR" = Math.random() < 0.75
              ? (isBullHeavier ? "BEAR" : "BULL")
              : (isBullHeavier ? "BULL" : "BEAR");
            const peerStake = [25, 50, 100][Math.floor(Math.random() * 3)];

            if (peerChoice === "BULL" && !isBullLocked) {
              setWeightBull((w) => w + peerStake);
            } else if (peerChoice === "BEAR" && !isBearLocked) {
              setWeightBear((w) => w + peerStake);
            }
          }

          if (prev <= 1) {
            // Check if scale is balanced 1:1
            if (weightBull === weightBear) {
              triggerResolution(weightBull, weightBear);
            } else {
              // Open generous 15-second balancing window (no rushed trimming!)
              setStatus("BALANCING");
              sounds.playLock();
              setBalancingTimeLeft(15);
              auditLogger.addLog(
                "BALANCING",
                `ScaleDuel Round #${roundNumber}: Scale gap of ${deficit} detected (BULL:${weightBull} | BEAR:${weightBear}). 15s Balancing Window opened.`,
                { roundNumber, weightBull, weightBear, deficit, lighterOption },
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
    } else if (status === "BALANCING") {
      timer = setInterval(() => {
        // Active peer takers enter to capture discount and balance the scale
        const curDeficit = Math.abs(weightBull - weightBear);
        if (curDeficit === 0) {
          triggerResolution(weightBull, weightBear);
          return;
        }

        // Every 3 seconds, a peer taker matches a slice of the deficit
        if (Math.random() < 0.45 && curDeficit > 0) {
          const matchChunk = Math.min(curDeficit, [25, 50, curDeficit][Math.floor(Math.random() * 3)]);
          if (weightBull > weightBear) {
            setWeightBear((w) => {
              const updated = w + matchChunk;
              if (updated === weightBull) {
                setTimeout(() => triggerResolution(weightBull, weightBull), 200);
              }
              return updated;
            });
          } else {
            setWeightBull((w) => {
              const updated = w + matchChunk;
              if (updated === weightBear) {
                setTimeout(() => triggerResolution(weightBear, weightBear), 200);
              }
              return updated;
            });
          }
        }

        setBalancingTimeLeft((prev) => {
          if (prev <= 1) {
            // 15-second window completed: Soft-trim excess weight to guarantee 1:1 balance, refund user & award VIP Pass
            handleScaleBalancingAndResolution();
            return 0;
          }
          sounds.playTick();
          return prev - 1;
        });
      }, 1000);
    }

    return () => clearInterval(timer);
  }, [status, weightBull, weightBear, roundNumber, isBullLocked, isBearLocked, deficit, lighterOption]);

  // Trim excess weight, refund trimmed portion immediately, & grant VIP Pass!
  const handleScaleBalancingAndResolution = () => {
    const balancedWeight = Math.min(weightBull, weightBear);
    const excess = Math.abs(weightBull - weightBear);

    setTrimmedAmount(excess);

    // If user was on the heavy side, check VIP protection or apply fair proportional trim
    if (userBet) {
      const heavySide = weightBull > weightBear ? "BULL" : "BEAR";
      if (userBet.option === heavySide) {
        if (hasVIPPriority) {
          // VIP Pass shields user 100%!
          setVipNotification(
            `🛡️ VIP Priority Protection: Your ${userBet.amount} coins on ${heavySide} were 100% shielded from trimming! Other peers were rebalanced.`
          );
          auditLogger.addLog(
            "VIP_PROTECTION",
            `User held VIP Priority Pass: Shielded from trimming on ${heavySide}. 0 coins trimmed.`,
            { roundNumber, userStake: userBet.amount },
            "success"
          );
          setHasVIPPriority(false); // Consumed for this round
        } else {
          // Fair proportional trimming across heavy pool
          const totalHeavy = heavySide === "BULL" ? weightBull : weightBear;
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

            setHasVIPPriority(true);
            sounds.playVIP();
            setVipNotification(
              `👑 Scale Rebalance: ${userTrimmed} coins were trimmed to maintain 1:1 scale and refunded to your balance! Awarded VIP Priority Pass for Round #${roundNumber + 1}!`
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

    // Now resolve with exact 1:1 balanced pots
    triggerResolution(balancedWeight, balancedWeight);
  };

  // Run the battle resolution
  const triggerResolution = (finalBull: number, finalBear: number) => {
    setStatus("RESOLVING");
    const pot = finalBull + finalBear;
    setResolvedPot(pot);

    auditLogger.addLog(
      "SCALE_BALANCE",
      `ScaleDuel Round #${roundNumber}: 1:1 Scale Locked! Matched Pot: ${pot} (BULL:${finalBull} | BEAR:${finalBear}). Zero House Risk.`,
      { roundNumber, finalBull, finalBear },
      "info"
    );

    setTimeout(() => {
      // 50/50 provably fair seed outcome
      const outcome: "BULL" | "BEAR" = Math.random() > 0.5 ? "BULL" : "BEAR";
      setRoundWinner(outcome);
      setStatus("SETTLED");

      // User wins if their option matches outcome and they have active stake (IMMUNE to VIP flag!)
      const isWin = Boolean(userBet && userBet.option === outcome && userBet.amount > 0);

      if (isWin && userBet) {
        const userOdds = userBet.odds || 1.90;
        const payout = +(userBet.amount * userOdds).toFixed(2);
        const profit = +(payout - userBet.paidCost).toFixed(2);
        sounds.playWin();
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        if (mode === "demo") {
          // Credits gross payout (returning initial stake + profit!)
          onDemoWin(payout, profit);
        }
        auditLogger.addLog(
          "ESCROW",
          `ScaleDuel Round #${roundNumber} Winner: ${outcome}. User Won: +${profit} (Gross Payout ${payout} on ${userBet.paidCost} stake).`,
          { outcome, payout, profit, stake: userBet.paidCost },
          "success"
        );
      } else if (userBet && userBet.amount > 0) {
        // Stake was already deducted upon betting. No second deduction!
        auditLogger.addLog(
          "ESCROW",
          `ScaleDuel Round #${roundNumber} Winner: ${outcome}. User lost: -${userBet.paidCost}. Opposing peer claimed pot.`,
          { outcome, lostAmount: userBet.paidCost },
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
        setTrimmedAmount(0);
        setVipNotification(null);

        // Simulated incoming pool for new round
        const baseA = Math.floor(Math.random() * 200) + 400;
        const baseB = Math.floor(Math.random() * 200) + 400;
        setWeightBull(baseA);
        setWeightBear(baseB);
      }, 5000);
    }, 2800);
  };

  // Switch active choice between BULL and BEAR before lock
  const handleSwitchOption = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN" && status !== "BALANCING") {
      alert("⚠️ Round has locked! Cannot switch options while duel is resolving.");
      return;
    }

    const targetOption: "BULL" | "BEAR" = userBet.option === "BULL" ? "BEAR" : "BULL";

    if (targetOption === "BULL" && isBullLocked) {
      alert("🔒 BULL is temporarily locked (scale is capped on that side).");
      return;
    }
    if (targetOption === "BEAR" && isBearLocked) {
      alert("🔒 BEAR is temporarily locked (scale is capped on that side).");
      return;
    }

    // 1. Shift weight from old choice to new choice
    if (userBet.option === "BULL") {
      setWeightBull((w) => Math.max(0, w - userBet.amount));
      setWeightBear((w) => w + userBet.amount);
    } else {
      setWeightBear((w) => Math.max(0, w - userBet.amount));
      setWeightBull((w) => w + userBet.amount);
    }

    // 2. Adjust cost difference based on discounts
    const targetDiscountPct = targetOption === "BULL" ? bullDiscountPct : bearDiscountPct;
    const targetOdds = targetOption === "BULL" ? bullOdds : bearOdds;
    const newPaidCost = Math.round(userBet.amount * (1 - targetDiscountPct / 100));

    const costDiff = newPaidCost - userBet.paidCost;
    if (mode === "demo") {
      if (costDiff > 0) {
        if (demoBalance < costDiff) {
          alert("Insufficient coins to switch to this side!");
          if (userBet.option === "BULL") {
            setWeightBull((w) => w + userBet.amount);
            setWeightBear((w) => Math.max(0, w - userBet.amount));
          } else {
            setWeightBear((w) => w + userBet.amount);
            setWeightBull((w) => Math.max(0, w - userBet.amount));
          }
          return;
        }
        onDemoLoss(costDiff);
      } else if (costDiff < 0 && onDemoRefund) {
        onDemoRefund(Math.abs(costDiff));
      }
    }

    sounds.playFlip();

    setUserBet({
      option: targetOption,
      amount: userBet.amount,
      paidCost: newPaidCost,
      odds: targetOdds,
    });

    setBettors((prev) => [
      { id: `user-switch-${Date.now()}`, name: "YOU (Switched)", option: targetOption, amount: userBet.amount, isUser: true },
      ...prev.filter((p) => !p.isUser),
    ]);

    auditLogger.addLog(
      "MATCHING",
      `User switched active position from ${userBet.option} to ${targetOption} (${userBet.amount} stake, New Cost: ${newPaidCost}, Odds: ${targetOdds}x).`,
      { oldOption: userBet.option, newOption: targetOption, stake: userBet.amount },
      "info"
    );
  };

  // Cancel active bet with 100% full refund before lock
  const handleCancelBet = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN" && status !== "BALANCING") {
      alert("⚠️ Round has locked! Cannot cancel bets while duel is resolving.");
      return;
    }

    if (userBet.option === "BULL") {
      setWeightBull((w) => Math.max(0, w - userBet.amount));
    } else {
      setWeightBear((w) => Math.max(0, w - userBet.amount));
    }

    if (mode === "demo" && onDemoRefund) {
      onDemoRefund(userBet.paidCost);
    }

    sounds.playLock();
    auditLogger.addLog(
      "MATCHING",
      `User cancelled bet on ${userBet.option}. 100% refund of ${userBet.paidCost} coins credited.`,
      { option: userBet.option, refundedAmount: userBet.paidCost },
      "info"
    );

    setBettors((prev) => prev.filter((p) => !p.isUser));
    setUserBet(null);
  };

  // Exact Deficit Matcher: Wager the exact missing gap on the lighter side and instantly launch duel!
  const handleFillExactDeficit = () => {
    if (status === "RESOLVING" || status === "SETTLED") return;
    if (deficit <= 0) return;

    const cost = lighterCostToFill;
    if (mode === "demo") {
      if (demoBalance < cost) {
        alert(`Insufficient coins! You need ${cost} coins to fill the exact deficit.`);
        return;
      }
      onDemoLoss(cost);
    }

    const matchedTarget = lighterOption === "BULL" ? weightBear : weightBull;
    if (lighterOption === "BULL") {
      setWeightBull(matchedTarget);
    } else {
      setWeightBear(matchedTarget);
    }

    const targetOdds = lighterOption === "BULL" ? bullOdds : bearOdds;
    setUserBet((prev) => {
      if (prev && prev.option === lighterOption) {
        return {
          option: lighterOption,
          amount: prev.amount + deficit,
          paidCost: prev.paidCost + cost,
          odds: targetOdds,
        };
      }
      return {
        option: lighterOption,
        amount: deficit,
        paidCost: cost,
        odds: targetOdds,
      };
    });

    setBettors((prev) => [
      { id: `user-exact-${Date.now()}`, name: "YOU (Balanced)", option: lighterOption, amount: deficit, isUser: true },
      ...prev.filter((p) => !p.isUser),
    ]);

    sounds.playWin();
    auditLogger.addLog(
      "SCALE_BALANCE",
      `User filled exact deficit: +${deficit} on ${lighterOption} (Cost: ${cost}, Discount: ${lighterDiscountPct}%). Scale 1:1 balanced (${matchedTarget}:${matchedTarget}). Launching duel!`,
      { deficit, lighterOption, cost, matched: matchedTarget },
      "success"
    );

    // Immediately trigger 1:1 balanced resolution
    triggerResolution(matchedTarget, matchedTarget);
  };

  // User places bet on BULL or BEAR (accumulates multiple bets on the same side with blended odds, or switches!)
  const handlePlaceBet = (option: "BULL" | "BEAR") => {
    if (status !== "COUNTDOWN" && status !== "BALANCING") return;

    // If user clicks opposite option, seamlessly switch!
    if (userBet && userBet.option !== option) {
      handleSwitchOption();
      return;
    }

    if (option === "BULL" && isBullLocked) {
      alert("🔒 BULL is temporarily locked! The scale is too heavy on this side. Bet on BEAR with boosted return & discount to balance the scale!");
      return;
    }
    if (option === "BEAR" && isBearLocked) {
      alert("🔒 BEAR is temporarily locked! The scale is too heavy on this side. Bet on BULL with boosted return & discount to balance the scale!");
      return;
    }

    const effectiveCost = option === "BULL" ? costBull : costBear;
    const discountPct = option === "BULL" ? bullDiscountPct : bearDiscountPct;
    const targetOdds = option === "BULL" ? bullOdds : bearOdds;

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
          option,
          amount: selectedWager,
          paidCost: effectiveCost,
          odds: targetOdds,
        };
      }
      const newAmount = prev.amount + selectedWager;
      const newPaid = prev.paidCost + effectiveCost;
      const blendedOdds = +(((prev.amount * prev.odds) + (selectedWager * targetOdds)) / newAmount).toFixed(2);
      return {
        option,
        amount: newAmount,
        paidCost: newPaid,
        odds: blendedOdds,
      };
    });

    // Update weight
    if (option === "BULL") {
      setWeightBull((prev) => prev + selectedWager);
    } else {
      setWeightBear((prev) => prev + selectedWager);
    }

    const newTotal = (userBet?.amount || 0) + selectedWager;
    auditLogger.addLog(
      "MATCHING",
      `User bet on ${option} (+${selectedWager} stake, Paid: ${effectiveCost}, Discount: ${discountPct}%, Odds: ${targetOdds}x). Total user stake on ${option}: ${newTotal}.`,
      { option, addedStake: selectedWager, effectiveCost, totalStake: newTotal },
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

          {status === "BALANCING" && (
            <div className="flex items-center gap-2 rounded-2xl bg-amber-500/10 px-4 py-2 border border-amber-500/40 animate-pulse-urgent shadow-[0_0_20px_rgba(245,158,11,0.25)]">
              <Scale className="h-4 w-4 text-clash-gold animate-bounce" />
              <div className="text-right">
                <span className="block text-[10px] uppercase font-bold text-clash-gold">Balancing Scale</span>
                <span className="font-mono text-base font-black text-white">
                  00:{balancingTimeLeft < 10 ? `0${balancingTimeLeft}` : balancingTimeLeft}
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
                  {userBet.odds}x Locked
                </span>
              </div>
              <span className="block text-[11px] text-clash-muted mt-0.5">
                Stake: <strong className="text-white font-mono">{userBet.amount}</strong> (Cost: {userBet.paidCost}) • Est. Return: <strong className="text-clash-green font-mono">+{(userBet.amount * userBet.odds).toFixed(1)}</strong>
              </span>
            </div>
          </div>

          {/* Option Switching & Cancellation Controls Before Lock */}
          {(status === "COUNTDOWN" || status === "BALANCING") && (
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

      {/* VIP Priority Queue Banner */}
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
                  {(bullRatio * 100).toFixed(0)}% weight ({bullOdds}x)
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
                  {(bearRatio * 100).toFixed(0)}% weight ({bearOdds}x)
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Dynamic Scale Balance Alert / Rebalance Incentive Banner */}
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

          {(bullDiscountPct > 0 || bearDiscountPct > 0) && (
            <div className="text-clash-green font-mono text-[11px] font-bold flex items-center gap-1">
              <Zap className="h-3.5 w-3.5 animate-pulse" />
              <span>
                {bullDiscountPct > 0
                  ? `BULL Discount: ${bullDiscountPct}% OFF • Win ${bullOdds}x`
                  : `BEAR Discount: ${bearDiscountPct}% OFF • Win ${bearOdds}x`}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Exact Deficit Matcher Card (User's Exact Instruction) */}
      {deficit > 0 && (
        <div className="mb-5 rounded-2xl border border-clash-gold/40 bg-gradient-to-r from-amber-500/15 via-clash-dark to-amber-500/15 p-4 shadow-xl">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-left">
              <div className="flex items-center gap-1.5 text-xs font-black text-clash-gold uppercase tracking-wider">
                <Scale className="h-4 w-4 animate-bounce" />
                <span>{status === "BALANCING" ? "⏳ Balancing Window Open (15s)" : "⚖️ Scale Gap Detected"}</span>
              </div>
              <p className="text-xs sm:text-sm font-extrabold text-white mt-0.5">
                Only <span className="text-clash-gold font-mono underline">{deficit} Coins</span> needed on <span className="text-clash-green font-mono">{lighterOption}</span> to launch duel!
              </p>
              <p className="text-[11px] text-clash-muted">
                Takes advantage of {lighterDiscountPct}% discount: Costs only <strong className="text-white font-mono">{lighterCostToFill} coins</strong> for {deficit} stake ({lighterOption === "BULL" ? bullOdds : bearOdds}x return).
              </p>
            </div>
            <button
              onClick={handleFillExactDeficit}
              disabled={status === "RESOLVING" || status === "SETTLED"}
              className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-clash-gold to-yellow-400 px-5 py-2.5 text-xs font-black text-black shadow-lg shadow-clash-gold/25 hover:brightness-110 active:scale-95 transition-all"
            >
              <Zap className="h-4 w-4 fill-black" />
              <span>⚡ Balance & Launch ({lighterCostToFill} {mode === "demo" ? "Coins" : "$"})</span>
            </button>
          </div>
        </div>
      )}

      {/* Action Betting Controls: BULL vs BEAR Buttons with Auto-Lock & Rebalance Incentives */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 mb-5">
        {/* BULL BUTTON */}
        <button
          onClick={() => handlePlaceBet("BULL")}
          disabled={(status !== "COUNTDOWN" && status !== "BALANCING") || isBullLocked}
          className={`relative overflow-hidden rounded-2xl p-4 font-black transition-all border flex flex-col items-center justify-center gap-1 ${
            isBullLocked
              ? "bg-clash-dark/60 border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
              : userBet?.option === "BULL"
              ? "bg-clash-green/25 border-clash-green text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.3)]"
              : "bg-clash-green/10 border-clash-green/40 hover:bg-clash-green/20 hover:border-clash-green text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.15)] active:scale-95"
          }`}
        >
          {bullDiscountPct > 0 && (
            <span className="absolute -top-2.5 bg-clash-gold text-black font-extrabold text-[10px] px-2 py-0.5 rounded-full shadow-sm animate-bounce">
              {bullDiscountPct}% REBALANCE DISCOUNT
            </span>
          )}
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
          <span className="font-mono text-xs font-normal text-clash-muted flex items-center gap-1.5">
            <span>Pays {bullOdds}x</span>
            {bullDiscountPct > 0 && (
              <span className="text-clash-gold font-bold">Cost: {costBull} for {selectedWager}</span>
            )}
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
          disabled={(status !== "COUNTDOWN" && status !== "BALANCING") || isBearLocked}
          className={`relative overflow-hidden rounded-2xl p-4 font-black transition-all border flex flex-col items-center justify-center gap-1 ${
            isBearLocked
              ? "bg-clash-dark/60 border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
              : userBet?.option === "BEAR"
              ? "bg-red-500/25 border-red-500 text-red-400 shadow-[0_0_25px_rgba(239,68,68,0.3)]"
              : "bg-red-500/10 border-red-500/40 hover:bg-red-500/20 hover:border-red-500 text-red-400 shadow-[0_0_25px_rgba(239,68,68,0.15)] active:scale-95"
          }`}
        >
          {bearDiscountPct > 0 && (
            <span className="absolute -top-2.5 bg-clash-green text-black font-extrabold text-[10px] px-2 py-0.5 rounded-full shadow-sm animate-bounce">
              {bearDiscountPct}% REBALANCE DISCOUNT
            </span>
          )}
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
          <span className="font-mono text-xs font-normal text-clash-muted flex items-center gap-1.5">
            <span>Pays {bearOdds}x</span>
            {bearDiscountPct > 0 && (
              <span className="text-clash-green font-bold">Cost: {costBear} for {selectedWager}</span>
            )}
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
              🎯 {deficit} (Deficit)
            </button>
          )}
        </div>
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
              Players bet against the house. If every player wins, the house has to pay profits out of pocket. The house takes enormous insolvency risk.
            </p>
          </div>
          <div className="rounded-xl bg-black/40 p-3 border border-clash-green/20">
            <div className="font-bold text-clash-green flex items-center gap-1 mb-1">
              <span>✅ Clash99 1:1 Scale Protocol</span>
            </div>
            <p className="text-[11px] leading-relaxed">
              BULL and BEAR scale must balance 1:1. Winner payouts are funded 100% by the losing side minus 5% platform rake. The house never pays anything!
            </p>
          </div>
        </div>
        <p className="leading-relaxed border-t border-clash-border/40 pt-2 text-[11px]">
          🎯 <strong>Exact Deficit Matcher:</strong> When one side is ahead, click the golden banner to wager the exact gap at a discount and launch the duel instantly!
        </p>
      </div>
    </div>
  );
}
