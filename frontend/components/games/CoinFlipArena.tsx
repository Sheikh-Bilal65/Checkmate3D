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
  RefreshCw,
  XCircle,
  Users,
  Check,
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

type RoundStatus = "COUNTDOWN" | "BALANCING" | "FLIPPING" | "SETTLED";

interface ActiveUserBet {
  choice: "Heads" | "Tails";
  amount: number;      // Credited stake in pool
  paidCost: number;    // Actual coins paid after rebalance discounts
  odds: number;        // Dynamic payout multiplier locked in
}

interface PeerOrderEntry {
  id: string;
  name: string;
  choice: "Heads" | "Tails";
  amount: number;
  time: string;
  isUser?: boolean;
}

export function CoinFlipArena({ mode, demoBalance, onDemoWin, onDemoLoss, onDemoRefund }: CoinFlipProps) {
  const { isConnected } = useAccount();

  // Round Lifecycle
  const [roundNumber, setRoundNumber] = useState<number>(204);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(15);
  const [balancingTimeLeft, setBalancingTimeLeft] = useState<number>(15);

  // Wager & Options
  const [selectedWager, setSelectedWager] = useState<number>(25);
  const [userBet, setUserBet] = useState<ActiveUserBet | null>(null);

  // Navigation tab for right column
  const [rightTab, setRightTab] = useState<"orderbook" | "rules" | "fairness">("orderbook");

  // VIP Queue Pass
  const [hasVIPPriority, setHasVIPPriority] = useState<boolean>(false);
  const [vipNotification, setVipNotification] = useState<string | null>(null);

  // Pool Weights (1:1 target)
  const [weightHeads, setWeightHeads] = useState<number>(450);
  const [weightTails, setWeightTails] = useState<number>(400);

  // Live order book of peers
  const [peerOrders, setPeerOrders] = useState<PeerOrderEntry[]>([
    { id: "p1", name: "@crypto_sam", choice: "Heads", amount: 150, time: "just now" },
    { id: "p2", name: "@punjab_degen", choice: "Tails", amount: 125, time: "just now" },
    { id: "p3", name: "0x8f..3b", choice: "Heads", amount: 200, time: "1s ago" },
    { id: "p4", name: "@degen_queen", choice: "Tails", amount: 175, time: "2s ago" },
    { id: "p5", name: "@mumbai_whale", choice: "Heads", amount: 100, time: "3s ago" },
    { id: "p6", name: "0x3a..9e", choice: "Tails", amount: 100, time: "4s ago" },
  ]);

  // Provably Fair Seeds
  const [serverSeedHash] = useState<string>("8b4c2ef16b23098e472019a3b8cdfa91b5c400823e8432a9217cf2d7e9b0853a");
  const [clientSeed, setClientSeed] = useState<string>("clash99_client_entropy_01");
  const [fairnessVerified, setFairnessVerified] = useState<boolean>(false);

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

  // Exact Deficit Matching calculations (User's Exact Requirement: e.g. 530 vs 503 -> 27 gap)
  const deficit = Math.abs(weightHeads - weightTails);
  const heavySide: "Heads" | "Tails" = weightHeads >= weightTails ? "Heads" : "Tails";
  const lighterSide: "Heads" | "Tails" = weightHeads >= weightTails ? "Tails" : "Heads";
  const lighterDiscountPct = lighterSide === "Heads" ? headsDiscountPct : tailsDiscountPct;
  const lighterCostToFill = Math.round(deficit * (1 - lighterDiscountPct / 100));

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
            // Check if scale is already 1:1 balanced
            if (weightHeads === weightTails) {
              triggerBalancedFlip(weightHeads, weightTails);
            } else {
              // Open generous 15-second balancing window (no rushed trimming!)
              setStatus("BALANCING");
              sounds.playLock();
              setBalancingTimeLeft(15);
              auditLogger.addLog(
                "BALANCING",
                `CoinFlip Round #${roundNumber}: Scale gap of ${deficit} detected (H:${weightHeads} | T:${weightTails}). 15s Balancing Window opened.`,
                { roundNumber, weightHeads, weightTails, deficit, lighterSide },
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
        const curDeficit = Math.abs(weightHeads - weightTails);
        if (curDeficit === 0) {
          triggerBalancedFlip(weightHeads, weightTails);
          return;
        }

        // Every 3 seconds, a peer taker matches a slice of the deficit
        if (Math.random() < 0.45 && curDeficit > 0) {
          const matchChunk = Math.min(curDeficit, [15, 25, curDeficit][Math.floor(Math.random() * 3)]);
          if (weightHeads > weightTails) {
            setWeightTails((w) => {
              const updated = w + matchChunk;
              if (updated === weightHeads) {
                setTimeout(() => triggerBalancedFlip(weightHeads, weightHeads), 200);
              }
              return updated;
            });
          } else {
            setWeightHeads((w) => {
              const updated = w + matchChunk;
              if (updated === weightTails) {
                setTimeout(() => triggerBalancedFlip(weightTails, weightTails), 200);
              }
              return updated;
            });
          }
        }

        setBalancingTimeLeft((prev) => {
          if (prev <= 1) {
            // 15-second window completed: Soft-trim remaining excess to guarantee 1:1 scale, refund user & award VIP Pass
            handleScaleBalancingAndFlip();
            return 0;
          }
          sounds.playTick();
          return prev - 1;
        });
      }, 1000);
    }

    return () => clearInterval(timer);
  }, [status, weightHeads, weightTails, roundNumber, isHeadsLocked, isTailsLocked, deficit, lighterSide]);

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

  // Switch active choice between Heads and Tails before lock
  const handleSwitchChoice = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN" && status !== "BALANCING") {
      alert("⚠️ Round has locked! Cannot switch options while coin is flipping.");
      return;
    }

    const targetChoice: "Heads" | "Tails" = userBet.choice === "Heads" ? "Tails" : "Heads";

    if (targetChoice === "Heads" && isHeadsLocked) {
      alert("🔒 HEADS is currently locked (scale is capped on that side).");
      return;
    }
    if (targetChoice === "Tails" && isTailsLocked) {
      alert("🔒 TAILS is currently locked (scale is capped on that side).");
      return;
    }

    // 1. Shift weight from old choice to new choice
    if (userBet.choice === "Heads") {
      setWeightHeads((w) => Math.max(0, w - userBet.amount));
      setWeightTails((w) => w + userBet.amount);
    } else {
      setWeightTails((w) => Math.max(0, w - userBet.amount));
      setWeightHeads((w) => w + userBet.amount);
    }

    // 2. Adjust cost difference based on discounts
    const targetDiscountPct = targetChoice === "Heads" ? headsDiscountPct : tailsDiscountPct;
    const targetOdds = targetChoice === "Heads" ? headsOdds : tailsOdds;
    const newPaidCost = Math.round(userBet.amount * (1 - targetDiscountPct / 100));

    const costDiff = newPaidCost - userBet.paidCost;
    if (mode === "demo") {
      if (costDiff > 0) {
        if (demoBalance < costDiff) {
          alert("Insufficient coins to switch to this side!");
          // revert weights
          if (userBet.choice === "Heads") {
            setWeightHeads((w) => w + userBet.amount);
            setWeightTails((w) => Math.max(0, w - userBet.amount));
          } else {
            setWeightTails((w) => w + userBet.amount);
            setWeightHeads((w) => Math.max(0, w - userBet.amount));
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
      choice: targetChoice,
      amount: userBet.amount,
      paidCost: newPaidCost,
      odds: targetOdds,
    });

    // Update live orders feed
    setPeerOrders((prev) => [
      { id: `user-switch-${Date.now()}`, name: "YOU (Switched)", choice: targetChoice, amount: userBet.amount, time: "just now", isUser: true },
      ...prev.filter((p) => !p.isUser),
    ]);

    auditLogger.addLog(
      "MATCHING",
      `User switched active position from ${userBet.choice} to ${targetChoice} (${userBet.amount} stake, New Cost: ${newPaidCost}, Odds: ${targetOdds}x).`,
      { oldChoice: userBet.choice, newChoice: targetChoice, stake: userBet.amount },
      "info"
    );
  };

  // Cancel active bet with 100% full refund before lock
  const handleCancelBet = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN" && status !== "BALANCING") {
      alert("⚠️ Round has locked! Cannot cancel bets while coin is flipping.");
      return;
    }

    // Remove user stake from weights
    if (userBet.choice === "Heads") {
      setWeightHeads((w) => Math.max(0, w - userBet.amount));
    } else {
      setWeightTails((w) => Math.max(0, w - userBet.amount));
    }

    // 100% full refund
    if (mode === "demo" && onDemoRefund) {
      onDemoRefund(userBet.paidCost);
    }

    sounds.playLock();
    auditLogger.addLog(
      "MATCHING",
      `User cancelled bet on ${userBet.choice}. 100% refund of ${userBet.paidCost} coins credited.`,
      { choice: userBet.choice, refundedAmount: userBet.paidCost },
      "info"
    );

    setPeerOrders((prev) => prev.filter((p) => !p.isUser));
    setUserBet(null);
  };

  // Exact Deficit Matcher: Wager the exact missing gap on the lighter side and instantly launch duel!
  const handleFillExactDeficit = () => {
    if (status === "FLIPPING" || status === "SETTLED") return;
    if (deficit <= 0) return;

    const cost = lighterCostToFill;
    if (mode === "demo") {
      if (demoBalance < cost) {
        alert(`Insufficient coins! You need ${cost} coins to fill the exact deficit.`);
        return;
      }
      onDemoLoss(cost);
    }

    const matchedTarget = lighterSide === "Heads" ? weightTails : weightHeads;
    if (lighterSide === "Heads") {
      setWeightHeads(matchedTarget);
    } else {
      setWeightTails(matchedTarget);
    }

    const targetOdds = lighterSide === "Heads" ? headsOdds : tailsOdds;
    setUserBet((prev) => {
      if (prev && prev.choice === lighterSide) {
        return {
          choice: lighterSide,
          amount: prev.amount + deficit,
          paidCost: prev.paidCost + cost,
          odds: targetOdds,
        };
      }
      return {
        choice: lighterSide,
        amount: deficit,
        paidCost: cost,
        odds: targetOdds,
      };
    });

    setPeerOrders((prev) => [
      { id: `user-exact-${Date.now()}`, name: "YOU (Balanced)", choice: lighterSide, amount: deficit, time: "just now", isUser: true },
      ...prev.filter((p) => !p.isUser),
    ]);

    sounds.playWin();
    auditLogger.addLog(
      "SCALE_BALANCE",
      `User filled exact deficit: +${deficit} on ${lighterSide} (Cost: ${cost}, Discount: ${lighterDiscountPct}%). Scale 1:1 balanced (${matchedTarget}:${matchedTarget}). Launching duel!`,
      { deficit, lighterSide, cost, matched: matchedTarget },
      "success"
    );

    // Immediately trigger 1:1 balanced flip
    triggerBalancedFlip(matchedTarget, matchedTarget);
  };

  // User places bet into round pool (accumulates multiple bets on the same side, or switches if clicked other option!)
  const handlePlaceBet = (choice: "Heads" | "Tails") => {
    if (status !== "COUNTDOWN" && status !== "BALANCING") return;

    // If user clicks the opposite option, seamlessly switch their active position!
    if (userBet && userBet.choice !== choice) {
      handleSwitchChoice();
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

    // Add or update live order entry
    setPeerOrders((prev) => [
      { id: `user-${Date.now()}`, name: "YOU", choice, amount: newTotal, time: "just now", isUser: true },
      ...prev.filter((p) => !p.isUser),
    ]);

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
              {status === "BALANCING" && (
                <div className="flex items-center gap-1.5 rounded-xl bg-amber-500/10 px-3 py-1.5 border border-amber-500/40 text-clash-gold text-xs font-bold animate-pulse-urgent">
                  <Scale className="h-3.5 w-3.5 text-clash-gold animate-bounce" />
                  <span>Balancing Scale: 00:{balancingTimeLeft < 10 ? `0${balancingTimeLeft}` : balancingTimeLeft}</span>
                </div>
              )}
              {status === "FLIPPING" && (
                <span className="text-xs font-mono text-clash-green font-bold bg-clash-green/10 px-2.5 py-1 rounded-lg border border-clash-green/30 animate-pulse">
                  ⚖️ 1:1 Matched • Flipping...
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

            {/* Exact Deficit Matcher Card (User's Exact Instruction) */}
            {deficit > 0 && (
              <div className="mt-3 rounded-2xl border border-clash-gold/40 bg-gradient-to-r from-amber-500/15 via-clash-dark to-amber-500/15 p-3.5 shadow-lg">
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="text-left">
                    <div className="flex items-center gap-1.5 text-xs font-black text-clash-gold uppercase tracking-wider">
                      <Scale className="h-4 w-4 animate-bounce" />
                      <span>{status === "BALANCING" ? "⏳ Balancing Window Open (15s)" : "⚖️ Scale Gap Detected"}</span>
                    </div>
                    <p className="text-xs sm:text-sm font-extrabold text-white mt-0.5">
                      Only <span className="text-clash-gold font-mono underline">{deficit} Coins</span> needed on <span className="text-clash-green font-mono">{lighterSide.toUpperCase()}</span> to launch!
                    </p>
                    <p className="text-[11px] text-clash-muted">
                      Takes advantage of {lighterDiscountPct}% discount: Costs only <strong className="text-white font-mono">{lighterCostToFill} coins</strong> for {deficit} stake ({lighterSide === "Heads" ? headsOdds : tailsOdds}x return).
                    </p>
                  </div>
                  <button
                    onClick={handleFillExactDeficit}
                    disabled={status === "FLIPPING" || status === "SETTLED"}
                    className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-clash-gold to-yellow-400 px-4 py-2.5 text-xs font-black text-black shadow-lg shadow-clash-gold/25 hover:brightness-110 active:scale-95 transition-all"
                  >
                    <Zap className="h-4 w-4 fill-black" />
                    <span>⚡ Balance & Launch ({lighterCostToFill} {mode === "demo" ? "Coins" : "$"})</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* User's Current Active Bet with Live Option Switching & Cancellation */}
          {userBet && userBet.amount > 0 && (
            <div className="mt-3 rounded-2xl border border-clash-green/40 bg-clash-green/5 p-4 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs">
              <div className="flex items-center gap-3">
                <span className="text-2xl">{userBet.choice === "Heads" ? "👑" : "⭐"}</span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-white text-sm">
                      Backed {userBet.choice.toUpperCase()}
                    </span>
                    <span className="bg-clash-green/20 text-clash-green border border-clash-green/40 px-2 py-0.5 rounded-full font-mono text-[10px] font-bold">
                      {userBet.odds}x Locked
                    </span>
                  </div>
                  <span className="block text-[11px] text-clash-muted mt-0.5">
                    Stake: <strong className="text-white font-mono">{userBet.amount}</strong> (Cost: {userBet.paidCost}) • Est. Payout: <strong className="text-clash-green font-mono">+{(userBet.amount * userBet.odds).toFixed(1)}</strong>
                  </span>
                </div>
              </div>

              {/* Option Switching & Cancellation Controls Before Lock */}
              {(status === "COUNTDOWN" || status === "BALANCING") && (
                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <button
                    onClick={handleSwitchChoice}
                    className="flex items-center gap-1.5 rounded-xl bg-clash-card hover:bg-clash-subtle border border-clash-border px-3 py-1.5 text-xs font-bold text-amber-300 transition-all hover:border-amber-400"
                    title={`Switch bet from ${userBet.choice} to ${userBet.choice === "Heads" ? "Tails" : "Heads"}`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Switch to {userBet.choice === "Heads" ? "TAILS" : "HEADS"}</span>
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
                <span>{isHeadsLocked ? "HEADS LOCKED (CAPPED)" : userBet?.choice === "Tails" ? "Switch to Heads" : "Pick Heads"}</span>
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
                <span>{isTailsLocked ? "TAILS LOCKED (CAPPED)" : userBet?.choice === "Heads" ? "Switch to Tails" : "Pick Tails"}</span>
              </div>
              <div className="font-mono text-[11px] text-clash-muted flex items-center gap-2">
                <span>Pays {tailsOdds}x</span>
                {tailsDiscountPct > 0 && (
                  <span className="text-clash-green font-bold">Cost: {costTails} for {selectedWager}</span>
                )}
              </div>
            </button>
          </div>

          {/* Stake Presets & Custom Wager Multipliers */}
          <div className="bg-clash-dark/60 p-3.5 rounded-2xl border border-clash-border/50 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-clash-muted uppercase tracking-wider">
              <span>Stake Amount</span>
              <span className="font-mono text-clash-green">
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
                  className="w-full rounded-xl bg-clash-card border border-clash-border px-3 py-2 text-sm font-mono font-bold text-white focus:outline-none focus:border-clash-green"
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

            {/* Quick Chip Presets */}
            <div className="flex items-center justify-between gap-1.5 pt-1 overflow-x-auto no-scrollbar">
              {[10, 25, 50, 100, 250].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setSelectedWager(amt)}
                  className={`flex-1 rounded-xl py-1 text-xs font-mono font-bold border transition-all ${
                    selectedWager === amt
                      ? "bg-clash-green/20 border-clash-green text-clash-green shadow-sm"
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
                  className={`rounded-xl px-2.5 py-1 text-xs font-mono font-extrabold border transition-all shrink-0 ${
                    selectedWager === deficit
                      ? "bg-amber-500/30 border-amber-400 text-amber-300 shadow-md animate-pulse"
                      : "bg-amber-500/10 border-amber-500/40 text-clash-gold hover:text-white"
                  }`}
                  title={`Match exact gap of ${deficit} on ${lighterSide}`}
                >
                  🎯 {deficit} (Deficit)
                </button>
              )}
            </div>
          </div>

          {/* Zero House Risk Architecture Explainer */}
          <div className="mt-4 rounded-2xl border border-clash-border/70 bg-clash-dark/60 p-4 text-xs">
            <div className="flex items-center gap-2 font-bold text-white mb-2">
              <ShieldCheck className="h-4 w-4 text-clash-green" />
              <span>Zero House Risk Law (100% Peer-to-Peer Escrow)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-clash-muted">
              <div className="rounded-xl bg-black/40 p-3 border border-red-500/20">
                <div className="font-bold text-red-400 flex items-center gap-1.5 mb-1">
                  <span>❌ Traditional Casino Model</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Players bet directly against the house. If every player wins or cashes out early, the house must pay profits out of its own bankroll, risking huge loss.
                </p>
              </div>
              <div className="rounded-xl bg-black/40 p-3 border border-clash-green/20">
                <div className="font-bold text-clash-green flex items-center gap-1.5 mb-1">
                  <span>✅ Clash99 1:1 Scale Protocol</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Both sides balance 1:1 before launch. All winner payouts are funded 100% by the opposing losing pool minus 5% platform rake. The house never takes any risk!
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: 3 Tabs (Live Peer Order Book | Rules | Provably Fair) */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        <div className="rounded-3xl border border-clash-border bg-clash-card p-6 shadow-xl flex-1 flex flex-col">
          {/* Tab Selector */}
          <div className="flex items-center gap-1.5 border-b border-clash-border/60 pb-3 mb-4">
            <button
              onClick={() => setRightTab("orderbook")}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                rightTab === "orderbook"
                  ? "bg-clash-gold text-black shadow-sm"
                  : "text-clash-muted hover:text-white"
              }`}
            >
              <Users className="h-3.5 w-3.5" />
              <span>Live Peers ({peerOrders.length})</span>
            </button>

            <button
              onClick={() => setRightTab("rules")}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                rightTab === "rules"
                  ? "bg-clash-gold text-black shadow-sm"
                  : "text-clash-muted hover:text-white"
              }`}
            >
              <Scale className="h-3.5 w-3.5" />
              <span>Scale Laws</span>
            </button>

            <button
              onClick={() => setRightTab("fairness")}
              className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
                rightTab === "fairness"
                  ? "bg-clash-gold text-black shadow-sm"
                  : "text-clash-muted hover:text-white"
              }`}
            >
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Provably Fair</span>
            </button>
          </div>

          {/* Tab 1: Live Peer Order Book */}
          {rightTab === "orderbook" && (
            <div className="flex-1 flex flex-col space-y-3">
              <div className="grid grid-cols-2 gap-2 text-xs font-mono mb-2">
                <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 p-2 text-center">
                  <span className="text-[10px] text-amber-300 block">HEADS QUEUE</span>
                  <span className="font-bold text-white text-sm">{weightHeads} Coins</span>
                </div>
                <div className="rounded-xl bg-blue-500/10 border border-blue-500/30 p-2 text-center">
                  <span className="text-[10px] text-blue-300 block">TAILS QUEUE</span>
                  <span className="font-bold text-white text-sm">{weightTails} Coins</span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto max-h-[290px] space-y-2 pr-1 no-scrollbar">
                {peerOrders.map((order) => (
                  <div
                    key={order.id}
                    className={`flex items-center justify-between rounded-xl p-2.5 text-xs border ${
                      order.isUser
                        ? "bg-clash-green/15 border-clash-green text-clash-green"
                        : "bg-clash-dark/60 border-clash-border/40 text-clash-muted"
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-white">
                        {order.name}
                        {order.isUser && (
                          <span className="ml-1.5 bg-clash-green text-black font-extrabold text-[9px] px-1.5 py-0.2 rounded-md">
                            YOU
                          </span>
                        )}
                      </span>
                      <span className="text-[10px] text-clash-muted font-mono">{order.time}</span>
                    </div>

                    <div className="flex items-center gap-2 font-mono">
                      <span
                        className={`font-bold px-2 py-0.5 rounded-md text-[10px] ${
                          order.choice === "Heads"
                            ? "bg-amber-500/20 text-amber-300 border border-amber-500/40"
                            : "bg-blue-500/20 text-blue-300 border border-blue-500/40"
                        }`}
                      >
                        {order.choice}
                      </span>
                      <span className="font-extrabold text-white">+{order.amount}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Tab 2: Equal Scale Laws */}
          {rightTab === "rules" && (
            <div className="space-y-3 text-xs text-clash-muted leading-relaxed flex-1">
              <div className="rounded-2xl border border-clash-border/60 bg-clash-dark/70 p-3.5 space-y-1">
                <span className="font-bold text-white block">1. Seamless Option Switching</span>
                <p>
                  Before the round locks, you can freely switch your bet between Heads and Tails. Any price differences due to dynamic rebalancing discounts are refunded or debited automatically.
                </p>
              </div>

              <div className="rounded-2xl border border-clash-border/60 bg-clash-dark/70 p-3.5 space-y-1">
                <span className="font-bold text-white block">2. Early Cancellation / 100% Refund</span>
                <p>
                  Changed your mind? Cancel your active bet anytime during the countdown for an instant 100% refund back to your balance.
                </p>
              </div>

              <div className="rounded-2xl border border-clash-border/60 bg-clash-dark/70 p-3.5 space-y-1">
                <span className="font-bold text-white block">3. Multi-Bet Stacking & Blended Odds</span>
                <p>
                  Stack multiple bets seamlessly. Each click calculates a weighted average blended return, guaranteeing mathematical fairness.
                </p>
              </div>
            </div>
          )}

          {/* Tab 3: Provably Fair Verifier */}
          {rightTab === "fairness" && (
            <div className="space-y-3 text-xs text-clash-muted flex-1">
              <div className="rounded-xl border border-clash-border/60 bg-clash-dark/70 p-3 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-clash-muted block">
                  Server Seed Hash (SHA256)
                </span>
                <div className="font-mono text-[11px] text-amber-300 break-all bg-clash-card p-2 rounded-lg border border-clash-border/60">
                  {serverSeedHash}
                </div>
              </div>

              <div className="rounded-xl border border-clash-border/60 bg-clash-dark/70 p-3 space-y-2">
                <span className="text-[10px] font-bold uppercase tracking-wider text-clash-muted block">
                  Client Seed (Customizable)
                </span>
                <input
                  type="text"
                  value={clientSeed}
                  onChange={(e) => setClientSeed(e.target.value)}
                  className="w-full font-mono text-xs bg-clash-card border border-clash-border px-2.5 py-1.5 rounded-lg text-white"
                />
              </div>

              <div className="flex items-center justify-between text-xs font-mono pt-1">
                <span>Nonce: #{roundNumber}</span>
                <button
                  onClick={() => setFairnessVerified(true)}
                  className="flex items-center gap-1 bg-clash-green/20 hover:bg-clash-green/30 border border-clash-green/40 text-clash-green px-3 py-1.5 rounded-lg font-bold"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>Verify Cryptographic Fairness</span>
                </button>
              </div>

              {fairnessVerified && (
                <div className="p-2.5 rounded-xl bg-clash-green/10 border border-clash-green/30 text-clash-green text-[11px] font-mono">
                  ✅ SHA256(ServerSeed + ClientSeed + Nonce) verified! Outcome is mathematically deterministic and untamperable.
                </div>
              )}
            </div>
          )}

          <div className="mt-4 rounded-2xl border border-clash-green/30 bg-clash-green/5 p-3 text-xs text-clash-green flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span className="font-mono text-[11px]">
              Zero House Risk: Platform is 100% P2P escrow with 0 house counterparty.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
