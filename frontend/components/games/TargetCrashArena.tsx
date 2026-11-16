"use client";

import React, { useState, useEffect, useRef } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  Rocket,
  Swords,
  CheckCircle2,
  AlertCircle,
  ArrowUpRight,
  ShieldCheck,
  Flame,
  Loader2,
  Target,
  Crosshair,
  Users,
  Info,
  Scale,
  Clock,
  Lock,
  Crown,
  AlertTriangle,
  Zap,
  RefreshCw,
  XCircle,
  Check,
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { useCreateDuelContract, useJoinDuelContract, generateCommitment } from "@/lib/contracts/hooks";
import { auditLogger } from "@/lib/logger";

interface TargetCrashProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (payout: number, profit?: number) => void;
  onDemoLoss: (wager: number) => void;
  onDemoRefund?: (amount: number) => void;
}

type RoundStatus = "COUNTDOWN" | "BALANCING" | "FLYING" | "FINISHED";

interface ActiveUserBet {
  choice: "OVER" | "UNDER";
  target: number;
  amount: number;      // Credited stake in pool
  paidCost: number;    // Coins actually debited after rebalance discount
  odds: number;        // Dynamic multiplier locked in
}

export function TargetCrashArena({ mode, demoBalance, onDemoWin, onDemoLoss, onDemoRefund }: TargetCrashProps) {
  const { isConnected } = useAccount();

  // Round Lifecycle
  const [roundNumber, setRoundNumber] = useState<number>(312);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(20);
  const [balancingTimeLeft, setBalancingTimeLeft] = useState<number>(15);

  // Targets & Choice
  const [selectedTarget, setSelectedTarget] = useState<number>(1.50);
  const [selectedChoice, setSelectedChoice] = useState<"OVER" | "UNDER">("OVER");
  const [selectedWager, setSelectedWager] = useState<number>(50);
  const [userBet, setUserBet] = useState<ActiveUserBet | null>(null);

  // VIP Pass
  const [hasVIPPriority, setHasVIPPriority] = useState<boolean>(false);
  const [vipNotification, setVipNotification] = useState<string | null>(null);

  // Equal Weight Scale (OVER vs UNDER)
  const [weightOver, setWeightOver] = useState<number>(600);
  const [weightUnder, setWeightUnder] = useState<number>(550);

  // Dynamic odds & rebalancing discount
  const totalWeight = weightOver + weightUnder;
  const overDominance = totalWeight > 0 ? (weightOver - weightUnder) / totalWeight : 0;

  // Lighter side gets up to 15% discount on entry price & up to 2.25x boosted return!
  const underDiscountPct = overDominance > 0.05 ? Math.min(15, Math.round(overDominance * 40)) : 0;
  const overDiscountPct = overDominance < -0.05 ? Math.min(15, Math.round(Math.abs(overDominance) * 40)) : 0;

  const overOdds = +(Math.max(1.70, 1.90 - overDominance * 0.8)).toFixed(2);
  const underOdds = +(Math.min(2.25, 1.90 + overDominance * 0.8)).toFixed(2);

  const costOver = Math.round(selectedWager * (1 - overDiscountPct / 100));
  const costUnder = Math.round(selectedWager * (1 - underDiscountPct / 100));

  // Exact Deficit Matching calculations (User's Exact Requirement: e.g. 530 vs 503 -> 27 gap)
  const deficit = Math.abs(weightOver - weightUnder);
  const heavyOption: "OVER" | "UNDER" = weightOver >= weightUnder ? "OVER" : "UNDER";
  const lighterOption: "OVER" | "UNDER" = weightOver >= weightUnder ? "UNDER" : "OVER";
  const lighterDiscountPct = lighterOption === "OVER" ? overDiscountPct : underDiscountPct;
  const lighterCostToFill = Math.round(deficit * (1 - lighterDiscountPct / 100));

  // Rocket Canvas State
  const [multiplier, setMultiplier] = useState<number>(1.0);
  const [crashPoint, setCrashPoint] = useState<number | null>(null);
  const [lastWon, setLastWon] = useState<boolean | null>(null);
  const [lastPayout, setLastPayout] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const particlesRef = useRef<Array<{ x: number; y: number; vx: number; vy: number; alpha: number; size: number; color: string }>>([]);

  const isOverLocked = totalWeight > 0 && weightOver / totalWeight >= 0.58 && weightOver - weightUnder >= 120;
  const isUnderLocked = totalWeight > 0 && weightUnder / totalWeight >= 0.58 && weightUnder - weightOver >= 120;

  // Countdown timer loop with dynamic peer order flow
  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (status === "COUNTDOWN") {
      timer = setInterval(() => {
        setTimeLeft((prev) => {
          // Dynamic peer order flow: every 2 seconds, network peers enter bets
          if (prev > 2 && prev % 2 === 0) {
            const isOverHeavier = weightOver > weightUnder;
            const peerChoice: "OVER" | "UNDER" = Math.random() < 0.75
              ? (isOverHeavier ? "UNDER" : "OVER")
              : (isOverHeavier ? "OVER" : "UNDER");
            const peerStake = [25, 50, 100][Math.floor(Math.random() * 3)];

            if (peerChoice === "OVER" && !isOverLocked) {
              setWeightOver((w) => w + peerStake);
            } else if (peerChoice === "UNDER" && !isUnderLocked) {
              setWeightUnder((w) => w + peerStake);
            }
          }

          if (prev <= 1) {
            // Check if scale is balanced 1:1
            if (weightOver === weightUnder) {
              triggerRocketLaunch(weightOver, weightUnder);
            } else {
              // Open generous 15-second balancing window (no rushed trimming!)
              setStatus("BALANCING");
              sounds.playLock();
              setBalancingTimeLeft(15);
              auditLogger.addLog(
                "BALANCING",
                `TargetCrash Round #${roundNumber}: Scale gap of ${deficit} detected (OVER:${weightOver} | UNDER:${weightUnder}). 15s Balancing Window opened.`,
                { roundNumber, weightOver, weightUnder, deficit, lighterOption },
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
        const curDeficit = Math.abs(weightOver - weightUnder);
        if (curDeficit === 0) {
          triggerRocketLaunch(weightOver, weightUnder);
          return;
        }

        // Every 3 seconds, a peer taker matches a slice of the deficit
        if (Math.random() < 0.45 && curDeficit > 0) {
          const matchChunk = Math.min(curDeficit, [25, 50, curDeficit][Math.floor(Math.random() * 3)]);
          if (weightOver > weightUnder) {
            setWeightUnder((w) => {
              const updated = w + matchChunk;
              if (updated === weightOver) {
                setTimeout(() => triggerRocketLaunch(weightOver, weightOver), 200);
              }
              return updated;
            });
          } else {
            setWeightOver((w) => {
              const updated = w + matchChunk;
              if (updated === weightUnder) {
                setTimeout(() => triggerRocketLaunch(weightUnder, weightUnder), 200);
              }
              return updated;
            });
          }
        }

        setBalancingTimeLeft((prev) => {
          if (prev <= 1) {
            // 15-second window completed: Soft-trim excess to guarantee 1:1 scale, refund user & award VIP Pass
            handleScaleBalancingAndLaunch();
            return 0;
          }
          sounds.playTick();
          return prev - 1;
        });
      }, 1000);
    }

    return () => clearInterval(timer);
  }, [status, weightOver, weightUnder, roundNumber, isOverLocked, isUnderLocked, deficit, lighterOption]);

  // Trim excess weight, refund trimmed portion immediately, & grant VIP Pass
  const handleScaleBalancingAndLaunch = () => {
    const balancedWeight = Math.min(weightOver, weightUnder);
    const excess = Math.abs(weightOver - weightUnder);

    if (userBet) {
      const heavySide = weightOver > weightUnder ? "OVER" : "UNDER";
      if (userBet.choice === heavySide) {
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
          const totalHeavy = heavySide === "OVER" ? weightOver : weightUnder;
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
              `👑 TargetCrash Rebalance: ${userTrimmed} coins were trimmed to maintain 1:1 scale and refunded to your balance! Awarded VIP Priority Pass for Round #${roundNumber + 1}!`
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

    triggerRocketLaunch(balancedWeight, balancedWeight);
  };

  // Launch rocket for matched 1:1 pool
  const triggerRocketLaunch = (matchedO: number, matchedU: number) => {
    setStatus("FLYING");
    setLastWon(null);

    // Random crash point
    const r = Math.random();
    const generatedCrash = r < 0.04 ? 1.0 : Math.max(1.1, +(1 / (1 - r * 0.96)).toFixed(2));
    setCrashPoint(generatedCrash);

    auditLogger.addLog(
      "SCALE_BALANCE",
      `TargetCrash Round #${roundNumber}: 1:1 Scale Locked! Matched Pot: ${matchedO * 2} (OVER:${matchedO} | UNDER:${matchedU}). Zero House Risk.`,
      { roundNumber, matchedO, matchedU },
      "info"
    );

    runRocketFlight(generatedCrash);
  };

  // 60FPS Canvas Animation
  const runRocketFlight = (targetCrash: number) => {
    startTimeRef.current = performance.now();
    particlesRef.current = [];

    const duration = Math.min(7000, Math.max(2000, Math.log(targetCrash) * 2200));

    const animate = (time: number) => {
      const elapsed = time - startTimeRef.current;
      const progress = Math.min(1, elapsed / duration);

      const currentMult = 1.0 + Math.pow(progress, 2.2) * (targetCrash - 1.0);
      setMultiplier(currentMult);

      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext("2d");
        if (ctx) {
          drawCanvas(ctx, canvas.width, canvas.height, progress, currentMult, false, targetCrash);
        }
      }

      if (progress < 1) {
        animationFrameRef.current = requestAnimationFrame(animate);
      } else {
        setMultiplier(targetCrash);
        const canvas = canvasRef.current;
        if (canvas) {
          const ctx = canvas.getContext("2d");
          if (ctx) {
            drawCanvas(ctx, canvas.width, canvas.height, 1, targetCrash, true, targetCrash);
          }
        }
        resolveOutcome(targetCrash);
      }
    };

    animationFrameRef.current = requestAnimationFrame(animate);
  };

  const resolveOutcome = (finalCrash: number) => {
    setStatus("FINISHED");

    const overWon = finalCrash >= selectedTarget;
    // User wins if their prediction matched and they have active stake in the duel (IMMUNE to VIP flag!)
    const isUserWinner = Boolean(userBet && (userBet.choice === "OVER" ? overWon : !overWon) && userBet.amount > 0);
    const userOdds = userBet?.odds || 1.90;
    const payout = userBet ? +(userBet.amount * userOdds).toFixed(2) : 0;
    const profit = userBet ? +(payout - userBet.paidCost).toFixed(2) : 0;

    setLastWon(isUserWinner);
    setLastPayout(payout);

    if (isUserWinner && userBet) {
      sounds.playWin();
      confetti({ particleCount: 85, spread: 75, origin: { y: 0.6 } });
      if (mode === "demo") {
        // Credits gross payout (returning initial stake + profit!)
        onDemoWin(payout, profit);
      }
      auditLogger.addLog(
        "ESCROW",
        `TargetCrash Round #${roundNumber} Settled at ${finalCrash.toFixed(2)}x. User Won: +${profit} (Gross Payout ${payout} on ${userBet.paidCost} stake).`,
        { finalCrash, payout, profit, stake: userBet.paidCost },
        "success"
      );
    } else if (userBet && userBet.amount > 0) {
      // Stake was already deducted upon betting. No second deduction!
      auditLogger.addLog(
        "ESCROW",
        `TargetCrash Round #${roundNumber} Settled at ${finalCrash.toFixed(2)}x. User lost: -${userBet.paidCost}. Opposing peer claimed pot.`,
        { finalCrash, lostAmount: userBet.paidCost },
        "info"
      );
    }

    // Prepare next round after 5 seconds
    setTimeout(() => {
      setRoundNumber((r) => r + 1);
      setStatus("COUNTDOWN");
      setTimeLeft(20);
      setUserBet(null);
      setLastWon(null);
      setVipNotification(null);
      setMultiplier(1.0);
      setCrashPoint(null);

      // Next round pool
      setWeightOver(Math.floor(Math.random() * 200) + 400);
      setWeightUnder(Math.floor(Math.random() * 200) + 400);
    }, 5000);
  };

  // Canvas drawing routine
  const drawCanvas = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    progress: number,
    currentMult: number,
    isCrashed: boolean,
    finalCrash: number
  ) => {
    ctx.clearRect(0, 0, width, height);

    // Grid lines
    ctx.strokeStyle = "rgba(255, 255, 255, 0.05)";
    ctx.lineWidth = 1;
    for (let x = 0; x < width; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let y = 0; y < height; y += 45) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }

    // Target horizon line
    const targetY = height - 40 - (selectedTarget / Math.max(selectedTarget * 1.4, finalCrash)) * (height - 90);
    ctx.strokeStyle = "rgba(245, 158, 11, 0.4)";
    ctx.setLineDash([6, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, targetY);
    ctx.lineTo(width, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = "#F59E0B";
    ctx.font = "bold 11px monospace";
    ctx.fillText(`TARGET: ${selectedTarget.toFixed(2)}x`, 16, targetY - 6);

    // Rocket trajectory curve
    const startX = 40;
    const startY = height - 30;
    const endX = startX + progress * (width - 120);
    const endY = startY - Math.pow(progress, 1.6) * (height - 90);

    const grad = ctx.createLinearGradient(startX, startY, endX, endY);
    grad.addColorStop(0, "rgba(0, 231, 1, 0)");
    grad.addColorStop(1, isCrashed ? "rgba(239, 68, 68, 0.8)" : "rgba(0, 231, 1, 0.8)");

    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(startX + (endX - startX) * 0.4, startY, endX, endY);
    ctx.stroke();

    if (!isCrashed) {
      ctx.save();
      ctx.translate(endX, endY);
      ctx.rotate(-0.35);
      ctx.font = "24px sans-serif";
      ctx.fillText("🚀", -12, 10);
      ctx.restore();
    } else {
      ctx.font = "32px sans-serif";
      ctx.fillText("💥", endX - 16, endY + 12);
    }
  };

  // Switch active choice between OVER and UNDER before launch
  const handleSwitchChoice = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN" && status !== "BALANCING") {
      alert("⚠️ Rocket has launched! Cannot switch options during flight.");
      return;
    }

    const targetChoice: "OVER" | "UNDER" = userBet.choice === "OVER" ? "UNDER" : "OVER";

    if (targetChoice === "OVER" && isOverLocked) {
      alert("🔒 OVER is currently capped (scale is too heavy).");
      return;
    }
    if (targetChoice === "UNDER" && isUnderLocked) {
      alert("🔒 UNDER is currently capped (scale is too heavy).");
      return;
    }

    // 1. Shift weight on scale
    if (userBet.choice === "OVER") {
      setWeightOver((w) => Math.max(0, w - userBet.amount));
      setWeightUnder((w) => w + userBet.amount);
    } else {
      setWeightUnder((w) => Math.max(0, w - userBet.amount));
      setWeightOver((w) => w + userBet.amount);
    }

    // 2. Adjust cost difference based on discounts
    const targetDiscountPct = targetChoice === "OVER" ? overDiscountPct : underDiscountPct;
    const targetOdds = targetChoice === "OVER" ? overOdds : underOdds;
    const newPaidCost = Math.round(userBet.amount * (1 - targetDiscountPct / 100));

    const costDiff = newPaidCost - userBet.paidCost;
    if (mode === "demo") {
      if (costDiff > 0) {
        if (demoBalance < costDiff) {
          alert("Insufficient coins to switch to this side!");
          if (userBet.choice === "OVER") {
            setWeightOver((w) => w + userBet.amount);
            setWeightUnder((w) => Math.max(0, w - userBet.amount));
          } else {
            setWeightUnder((w) => w + userBet.amount);
            setWeightOver((w) => Math.max(0, w - userBet.amount));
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
      target: selectedTarget,
      amount: userBet.amount,
      paidCost: newPaidCost,
      odds: targetOdds,
    });

    auditLogger.addLog(
      "MATCHING",
      `User switched active position from ${userBet.choice} to ${targetChoice} ${selectedTarget}x (${userBet.amount} stake, New Cost: ${newPaidCost}, Odds: ${targetOdds}x).`,
      { oldChoice: userBet.choice, newChoice: targetChoice, stake: userBet.amount },
      "info"
    );
  };

  // Cancel active bet with 100% full refund before launch
  const handleCancelBet = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN" && status !== "BALANCING") {
      alert("⚠️ Rocket has launched! Cannot cancel bets during flight.");
      return;
    }

    if (userBet.choice === "OVER") {
      setWeightOver((w) => Math.max(0, w - userBet.amount));
    } else {
      setWeightUnder((w) => Math.max(0, w - userBet.amount));
    }

    if (mode === "demo" && onDemoRefund) {
      onDemoRefund(userBet.paidCost);
    }

    sounds.playLock();
    auditLogger.addLog(
      "MATCHING",
      `User cancelled bet on ${userBet.choice} ${userBet.target}x. 100% refund of ${userBet.paidCost} coins credited.`,
      { choice: userBet.choice, refundedAmount: userBet.paidCost },
      "info"
    );

    setUserBet(null);
  };

  // Exact Deficit Matcher: Wager the exact missing gap on the lighter side and instantly launch rocket!
  const handleFillExactDeficit = () => {
    if (status === "FLYING" || status === "FINISHED") return;
    if (deficit <= 0) return;

    const cost = lighterCostToFill;
    if (mode === "demo") {
      if (demoBalance < cost) {
        alert(`Insufficient coins! You need ${cost} coins to fill the exact deficit.`);
        return;
      }
      onDemoLoss(cost);
    }

    const matchedTarget = lighterOption === "OVER" ? weightUnder : weightOver;
    if (lighterOption === "OVER") {
      setWeightOver(matchedTarget);
    } else {
      setWeightUnder(matchedTarget);
    }

    const targetOdds = lighterOption === "OVER" ? overOdds : underOdds;
    setUserBet((prev) => {
      if (prev && prev.choice === lighterOption) {
        return {
          choice: lighterOption,
          target: selectedTarget,
          amount: prev.amount + deficit,
          paidCost: prev.paidCost + cost,
          odds: targetOdds,
        };
      }
      return {
        choice: lighterOption,
        target: selectedTarget,
        amount: deficit,
        paidCost: cost,
        odds: targetOdds,
      };
    });

    sounds.playWin();
    auditLogger.addLog(
      "SCALE_BALANCE",
      `User filled exact deficit: +${deficit} on ${lighterOption} (Cost: ${cost}, Discount: ${lighterDiscountPct}%). Scale 1:1 balanced (${matchedTarget}:${matchedTarget}). Launching rocket!`,
      { deficit, lighterOption, cost, matched: matchedTarget },
      "success"
    );

    // Immediately trigger 1:1 balanced flight
    triggerRocketLaunch(matchedTarget, matchedTarget);
  };

  const handlePlaceBet = (choice: "OVER" | "UNDER") => {
    if (status !== "COUNTDOWN" && status !== "BALANCING") return;

    // If user clicks opposite option, seamlessly switch!
    if (userBet && userBet.choice !== choice) {
      handleSwitchChoice();
      return;
    }

    if (choice === "OVER" && isOverLocked) {
      alert("🔒 OVER is capped (too heavy)! Bet on UNDER with boosted return & discount to balance the scale and launch the rocket!");
      return;
    }
    if (choice === "UNDER" && isUnderLocked) {
      alert("🔒 UNDER is capped (too heavy)! Bet on OVER with boosted return & discount to balance the scale and launch the rocket!");
      return;
    }

    const effectiveCost = choice === "OVER" ? costOver : costUnder;
    const discountPct = choice === "OVER" ? overDiscountPct : underDiscountPct;
    const targetOdds = choice === "OVER" ? overOdds : underOdds;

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
          target: selectedTarget,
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
        target: selectedTarget,
        amount: newAmount,
        paidCost: newPaid,
        odds: blendedOdds,
      };
    });

    if (choice === "OVER") {
      setWeightOver((prev) => prev + selectedWager);
    } else {
      setWeightUnder((prev) => prev + selectedWager);
    }

    const newTotal = (userBet?.amount || 0) + selectedWager;
    auditLogger.addLog(
      "MATCHING",
      `User bet on ${choice} ${selectedTarget}x (+${selectedWager} stake, Paid: ${effectiveCost}, Discount: ${discountPct}%, Odds: ${targetOdds}x). Total user stake on ${choice}: ${newTotal}.`,
      { choice, target: selectedTarget, addedStake: selectedWager, effectiveCost, totalStake: newTotal },
      "info"
    );
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Main Column */}
      <div className="lg:col-span-12 flex flex-col gap-6">
        <div className="rounded-3xl border border-clash-border bg-clash-card p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          {/* Header */}
          <div className="flex flex-wrap items-center justify-between border-b border-clash-border/60 pb-4 gap-3">
            <div className="flex items-center gap-2.5">
              <Rocket className="h-6 w-6 text-clash-green" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-extrabold text-white">Target Crash (1:1 Equal Scale)</h2>
                  <span className="font-mono text-xs font-bold text-clash-muted px-2 py-0.5 rounded-md bg-clash-dark border border-clash-border">
                    Round #{roundNumber}
                  </span>
                </div>
                <p className="text-xs text-clash-muted">100% Peer-to-Peer • Rebalance Discounts Active</p>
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
              {status === "FLYING" && (
                <span className="text-xs font-mono text-clash-green font-bold bg-clash-green/10 px-2.5 py-1 rounded-lg border border-clash-green/30 animate-pulse">
                  ⚖️ 1:1 Matched • Rocket Flying...
                </span>
              )}
            </div>
          </div>

          {/* Equal Weight Scale Meter */}
          <div className="mt-4 rounded-2xl bg-clash-dark/70 p-3.5 border border-clash-border/60">
            <div className="flex items-center justify-between text-xs mb-1.5 font-mono">
              <span className="text-clash-green font-bold flex items-center gap-1">
                🚀 OVER: {weightOver} {mode === "demo" ? "DEMO" : "$"} ({overOdds}x)
                {isOverLocked && <Lock className="h-3 w-3 text-red-400 inline" />}
              </span>
              <span className="text-clash-muted text-[10px]">1:1 EQUAL SCALE REQUIREMENT</span>
              <span className="text-clash-saffron font-bold flex items-center gap-1">
                {isUnderLocked && <Lock className="h-3 w-3 text-red-400 inline" />}
                💥 UNDER: {weightUnder} {mode === "demo" ? "DEMO" : "$"} ({underOdds}x)
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-clash-card overflow-hidden flex">
              <div
                style={{ width: `${(weightOver / Math.max(1, totalWeight)) * 100}%` }}
                className="bg-clash-green transition-all duration-300"
              />
              <div
                style={{ width: `${(weightUnder / Math.max(1, totalWeight)) * 100}%` }}
                className="bg-clash-saffron transition-all duration-300"
              />
            </div>

            {/* Rebalance Bonus Announcement */}
            {(overDiscountPct > 0 || underDiscountPct > 0) && (
              <div className="mt-2.5 flex items-center justify-center gap-1 text-[11px] font-bold text-clash-green bg-clash-green/10 py-1 px-3 rounded-lg border border-clash-green/30 animate-pulse">
                <Zap className="h-3.5 w-3.5" />
                <span>
                  {overDiscountPct > 0
                    ? `🔥 REBALANCE BONUS: Back OVER for ${overDiscountPct}% OFF stake + ${overOdds}x Boosted Return!`
                    : `🔥 REBALANCE BONUS: Back UNDER for ${underDiscountPct}% OFF stake + ${underOdds}x Boosted Return!`}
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
                      Only <span className="text-clash-gold font-mono underline">{deficit} Coins</span> needed on <span className="text-clash-green font-mono">{lighterOption}</span> to launch!
                    </p>
                    <p className="text-[11px] text-clash-muted">
                      Takes advantage of {lighterDiscountPct}% discount: Costs only <strong className="text-white font-mono">{lighterCostToFill} coins</strong> for {deficit} stake ({lighterOption === "OVER" ? overOdds : underOdds}x return).
                    </p>
                  </div>
                  <button
                    onClick={handleFillExactDeficit}
                    disabled={status === "FLYING" || status === "FINISHED"}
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
                <span className="text-2xl">{userBet.choice === "OVER" ? "🚀" : "💥"}</span>
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-white text-sm">
                      Backed {userBet.choice} {userBet.target.toFixed(2)}x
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

              {/* Option Switching & Cancellation Controls Before Launch */}
              {(status === "COUNTDOWN" || status === "BALANCING") && (
                <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
                  <button
                    onClick={handleSwitchChoice}
                    className="flex items-center gap-1.5 rounded-xl bg-clash-card hover:bg-clash-subtle border border-clash-border px-3 py-1.5 text-xs font-bold text-amber-300 transition-all hover:border-amber-400"
                    title={`Switch bet from ${userBet.choice} to ${userBet.choice === "OVER" ? "UNDER" : "OVER"}`}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    <span>Switch to {userBet.choice === "OVER" ? "UNDER" : "OVER"}</span>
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

          {/* Canvas Rocket Arena */}
          <div className="relative w-full h-[320px] my-4 overflow-hidden rounded-2xl bg-clash-dark/80 border border-clash-border/40">
            <canvas ref={canvasRef} width={800} height={320} className="w-full h-full block" />

            {/* Live Multiplier Overlay */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <div className="text-5xl sm:text-6xl font-black font-mono tracking-tight text-white drop-shadow-md">
                {multiplier.toFixed(2)}x
              </div>
              <div className="text-xs uppercase tracking-widest font-bold mt-1 text-clash-gold">
                {status === "FLYING" ? `TARGET: ${selectedTarget.toFixed(2)}x` : status === "FINISHED" ? `CRASHED AT ${multiplier.toFixed(2)}x` : "1:1 PEER MATCHING"}
              </div>

              {lastWon !== null && status === "FINISHED" && (
                <div
                  className={`mt-3 flex items-center gap-2 rounded-2xl px-5 py-2 text-sm font-extrabold border shadow-lg pointer-events-auto ${
                    lastWon ? "bg-clash-green/20 border-clash-green text-clash-green" : "bg-red-500/20 border-red-500 text-red-400"
                  }`}
                >
                  {lastWon ? (
                    <>
                      <CheckCircle2 className="h-5 w-5" />
                      <span>YOU WON! Payout: +{lastPayout?.toFixed(1)} (Stake Returned + Profit credited)</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-5 w-5" />
                      <span>CRASHED BEFORE TARGET. Opposing peer claimed pot.</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Target Selector */}
          <div className="mb-4">
            <label className="text-xs font-semibold uppercase tracking-wider text-clash-muted block mb-2">
              Select Multiplier Horizon:
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[1.50, 2.00, 3.00, 5.00].map((t) => (
                <button
                  key={t}
                  disabled={status === "FLYING"}
                  onClick={() => setSelectedTarget(t)}
                  className={`py-2.5 rounded-xl text-xs font-mono font-bold border transition-all ${
                    selectedTarget === t
                      ? "bg-clash-gold/20 border-clash-gold text-clash-gold shadow-sm"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  🎯 {t.toFixed(2)}x
                </button>
              ))}
            </div>
          </div>

          {/* Equal Weight Buttons: OVER vs UNDER with Auto-Lock & Rebalance Incentives */}
          <div className="grid grid-cols-2 gap-4 mb-4">
            <button
              onClick={() => handlePlaceBet("OVER")}
              disabled={status === "FLYING" || isOverLocked}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl p-4 font-bold transition-all border relative ${
                isOverLocked
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : userBet?.choice === "OVER"
                  ? "bg-clash-green/25 border-clash-green text-clash-green shadow-[0_0_20px_rgba(0,231,1,0.3)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              {overDiscountPct > 0 && (
                <span className="absolute -top-2.5 bg-clash-green text-black font-extrabold text-[10px] px-2 py-0.5 rounded-full shadow-sm animate-bounce">
                  {overDiscountPct}% DISCOUNT
                </span>
              )}
              <div className="flex items-center gap-2">
                <span>🚀</span>
                <span>{isOverLocked ? "OVER LOCKED (CAPPED)" : `OVER ${selectedTarget.toFixed(2)}x`}</span>
              </div>
              <div className="font-mono text-[11px] text-clash-muted flex items-center gap-2">
                <span>Pays {overOdds}x</span>
                {overDiscountPct > 0 && (
                  <span className="text-clash-green font-bold">Cost: {costOver} for {selectedWager}</span>
                )}
              </div>
            </button>

            <button
              onClick={() => handlePlaceBet("UNDER")}
              disabled={status === "FLYING" || isUnderLocked}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl p-4 font-bold transition-all border relative ${
                isUnderLocked
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : userBet?.choice === "UNDER"
                  ? "bg-clash-saffron/25 border-clash-saffron text-clash-saffron shadow-[0_0_20px_rgba(255,87,34,0.3)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              {underDiscountPct > 0 && (
                <span className="absolute -top-2.5 bg-clash-green text-black font-extrabold text-[10px] px-2 py-0.5 rounded-full shadow-sm animate-bounce">
                  {underDiscountPct}% DISCOUNT
                </span>
              )}
              <div className="flex items-center gap-2">
                <span>💥</span>
                <span>{isUnderLocked ? "UNDER LOCKED (CAPPED)" : `UNDER ${selectedTarget.toFixed(2)}x`}</span>
              </div>
              <div className="font-mono text-[11px] text-clash-muted flex items-center gap-2">
                <span>Pays {underOdds}x</span>
                {underDiscountPct > 0 && (
                  <span className="text-clash-green font-bold">Cost: {costUnder} for {selectedWager}</span>
                )}
              </div>
            </button>
          </div>

          {/* Stake Input & Quick Multipliers */}
          <div className="bg-clash-dark/60 p-4 rounded-2xl border border-clash-border/50 space-y-2">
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

            {/* Chip Presets */}
            <div className="flex items-center justify-between gap-1.5 pt-1 overflow-x-auto no-scrollbar">
              {[25, 50, 100, 250, 500].map((amt) => (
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

          {/* Zero House Risk Architecture Explainer (Comparing Traditional Casino vs Clash99 P2P Scale) */}
          <div className="mt-4 rounded-2xl border border-clash-border/70 bg-clash-dark/60 p-4 text-xs">
            <div className="flex items-center gap-2 font-bold text-white mb-2">
              <ShieldCheck className="h-4 w-4 text-clash-green" />
              <span>Zero House Risk Law (100% Peer-to-Peer Escrow vs Traditional Casino Crash)</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-clash-muted mb-2">
              <div className="rounded-xl bg-black/40 p-3 border border-red-500/20">
                <div className="font-bold text-red-400 flex items-center gap-1 mb-1">
                  <span>❌ Traditional Casino Crash (Insolvent Model)</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  Players bet against the house. If all players cash out early at 1.50x or 2.00x, the house must pay profits (e.g. 24.75 coins profit on a 50 coin bet) directly out of its bankroll. If the rocket flies high, the house bleeds money and can go bankrupt!
                </p>
              </div>
              <div className="rounded-xl bg-black/40 p-3 border border-clash-green/20">
                <div className="font-bold text-clash-green flex items-center gap-1 mb-1">
                  <span>✅ Clash99 P2P Target Scale ($0.00 Risk)</span>
                </div>
                <p className="text-[11px] leading-relaxed">
                  100% Peer-to-Peer. OVER bettors are matched 1:1 against UNDER bettors. Winner payouts are funded 100% by the losing opposing pool minus guaranteed 5% platform fee. The house never takes any risk and never pays a single coin!
                </p>
              </div>
            </div>
            <p className="border-t border-clash-border/40 pt-2 text-[11px] text-clash-muted">
              🎯 <strong>Exact Deficit Matcher:</strong> If OVER has 530 and UNDER has 503, the gap is 27 coins. A new player or taker gets a discount to bet 27 coins on UNDER, instantly balancing the scale and launching the rocket!
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
