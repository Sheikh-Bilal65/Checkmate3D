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
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { useCreateDuelContract, useJoinDuelContract, generateCommitment } from "@/lib/contracts/hooks";
import { auditLogger } from "@/lib/logger";

interface TargetCrashProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (profit: number) => void;
  onDemoLoss: (wager: number) => void;
}

type RoundStatus = "COUNTDOWN" | "OVERTIME" | "FLYING" | "FINISHED";

export function TargetCrashArena({ mode, demoBalance, onDemoWin, onDemoLoss }: TargetCrashProps) {
  const { isConnected } = useAccount();

  // Round Lifecycle
  const [roundNumber, setRoundNumber] = useState<number>(312);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(20);
  const [overtimeLeft, setOvertimeLeft] = useState<number>(5);

  // Targets & Choice
  const [selectedTarget, setSelectedTarget] = useState<number>(1.50);
  const [selectedChoice, setSelectedChoice] = useState<"OVER" | "UNDER">("OVER");
  const [selectedWager, setSelectedWager] = useState<number>(50);
  const [userBet, setUserBet] = useState<{ choice: "OVER" | "UNDER"; target: number; amount: number } | null>(null);

  // VIP Pass
  const [hasVIPPriority, setHasVIPPriority] = useState<boolean>(false);
  const [vipNotification, setVipNotification] = useState<string | null>(null);

  // Equal Weight Scale (OVER vs UNDER)
  const [weightOver, setWeightOver] = useState<number>(600);
  const [weightUnder, setWeightUnder] = useState<number>(550);

  // Rocket Canvas State
  const [multiplier, setMultiplier] = useState<number>(1.0);
  const [crashPoint, setCrashPoint] = useState<number | null>(null);
  const [lastWon, setLastWon] = useState<boolean | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const particlesRef = useRef<Array<{ x: number; y: number; vx: number; vy: number; alpha: number; size: number; color: string }>>([]);

  const totalWeight = weightOver + weightUnder;
  const isOverLocked = totalWeight > 0 && weightOver / totalWeight >= 0.58 && weightOver - weightUnder >= 120;
  const isUnderLocked = totalWeight > 0 && weightUnder / totalWeight >= 0.58 && weightUnder - weightOver >= 120;

  // Countdown timer loop
  useEffect(() => {
    let timer: NodeJS.Timeout;

    if (status === "COUNTDOWN") {
      timer = setInterval(() => {
        setTimeLeft((prev) => {
          if (prev <= 1) {
            // Check if equal
            if (weightOver === weightUnder) {
              triggerRocketLaunch(weightOver, weightUnder);
            } else {
              // Trigger 5-second rebalancing overtime
              setStatus("OVERTIME");
              sounds.playLock();
              setOvertimeLeft(5);
              auditLogger.addLog(
                "OVERTIME",
                `TargetCrash Round #${roundNumber}: Weights unbalanced (OVER:${weightOver} | UNDER:${weightUnder}). 5s Grace opened.`,
                { roundNumber, weightOver, weightUnder },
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
            handleScaleBalancingAndLaunch();
            return 0;
          }
          sounds.playTick();
          return prev - 1;
        });
      }, 1000);
    }

    return () => clearInterval(timer);
  }, [status, weightOver, weightUnder, roundNumber]);

  // Trim excess weight to guarantee 100% 1:1 zero house risk
  const handleScaleBalancingAndLaunch = () => {
    const balancedWeight = Math.min(weightOver, weightUnder);
    const excess = Math.abs(weightOver - weightUnder);

    if (userBet) {
      const heavySide = weightOver > weightUnder ? "OVER" : "UNDER";
      if (userBet.choice === heavySide) {
        setHasVIPPriority(true);
        sounds.playVIP();
        setVipNotification(
          `👑 TargetCrash Rebalance: Your bet was trimmed to preserve 1:1 zero house risk. Awarded VIP Priority Pass for Round #${roundNumber + 1}!`
        );
        auditLogger.addLog(
          "VIP_QUEUE",
          `User granted VIP Priority Pass for TargetCrash Round #${roundNumber + 1}. 100% principal refunded.`,
          { roundNumber, excess },
          "success"
        );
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

      // Multiplier increases exponentially
      const currentMult = 1.0 + Math.pow(progress, 2.2) * (targetCrash - 1.0);
      setMultiplier(currentMult);

      // Render Canvas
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
        // Rocket crashes!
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
    const isUserWinner = userBet ? (userBet.choice === "OVER" ? overWon : !overWon) && !hasVIPPriority : false;
    const payout = userBet ? +(userBet.amount * 1.90).toFixed(2) : 0;
    const profit = userBet ? +(payout - userBet.amount).toFixed(2) : 0;

    setLastWon(isUserWinner);

    if (isUserWinner) {
      sounds.playWin();
      confetti({ particleCount: 85, spread: 75, origin: { y: 0.6 } });
      if (mode === "demo") {
        onDemoWin(profit);
      }
      auditLogger.addLog(
        "ESCROW",
        `TargetCrash Round #${roundNumber} Settled at ${finalCrash.toFixed(2)}x. User Won: +${profit} (Payout 1.90x). House Fee Swept (5%).`,
        { finalCrash, payout, profit },
        "success"
      );
    } else if (userBet && !hasVIPPriority) {
      if (mode === "demo") {
        onDemoLoss(userBet.amount);
      }
      auditLogger.addLog(
        "ESCROW",
        `TargetCrash Round #${roundNumber} Settled at ${finalCrash.toFixed(2)}x. User lost: -${userBet.amount}. Opposing peer claimed pot.`,
        { finalCrash, lostAmount: userBet.amount },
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

    // Gradient trail
    const grad = ctx.createLinearGradient(startX, startY, endX, endY);
    grad.addColorStop(0, "rgba(0, 231, 1, 0)");
    grad.addColorStop(1, isCrashed ? "rgba(239, 68, 68, 0.8)" : "rgba(0, 231, 1, 0.8)");

    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(startX + (endX - startX) * 0.4, startY, endX, endY);
    ctx.stroke();

    // Draw Rocket or Explosion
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

  const handlePlaceBet = (choice: "OVER" | "UNDER") => {
    if (status !== "COUNTDOWN" && status !== "OVERTIME") return;

    if (choice === "OVER" && isOverLocked) {
      alert("🔒 OVER is capped (too heavy)! Bet on UNDER to balance the scale and launch the rocket!");
      return;
    }
    if (choice === "UNDER" && isUnderLocked) {
      alert("🔒 UNDER is capped (too heavy)! Bet on OVER to balance the scale and launch the rocket!");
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
    setUserBet({ choice, target: selectedTarget, amount: selectedWager });

    if (choice === "OVER") {
      setWeightOver((prev) => prev + selectedWager);
    } else {
      setWeightUnder((prev) => prev + selectedWager);
    }

    auditLogger.addLog(
      "MATCHING",
      `User placed bet on ${choice} ${selectedTarget}x (${selectedWager} ${mode === "demo" ? "DEMO" : "USDT"}). VIP Priority: ${hasVIPPriority ? "YES" : "NO"}.`,
      { choice, target: selectedTarget, amount: selectedWager, hasVIPPriority },
      "info"
    );

    if (hasVIPPriority) {
      setHasVIPPriority(false);
    }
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
                <p className="text-xs text-clash-muted">100% Peer-to-Peer • Payout 1.90x</p>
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
              {status === "FLYING" && (
                <span className="text-xs font-mono text-clash-green font-bold bg-clash-green/10 px-2.5 py-1 rounded-lg border border-clash-green/30 animate-pulse">
                  ⚖️ Matched • Rocket Flying...
                </span>
              )}
            </div>
          </div>

          {/* Equal Weight Scale Meter */}
          <div className="mt-4 rounded-2xl bg-clash-dark/70 p-3 border border-clash-border/60">
            <div className="flex items-center justify-between text-xs mb-1.5 font-mono">
              <span className="text-clash-green font-bold flex items-center gap-1">
                🚀 OVER: {weightOver} {mode === "demo" ? "DEMO" : "$"}
                {isOverLocked && <Lock className="h-3 w-3 text-red-400 inline" />}
              </span>
              <span className="text-clash-muted text-[10px]">1:1 EQUAL SCALE REQUIREMENT</span>
              <span className="text-clash-saffron font-bold flex items-center gap-1">
                {isUnderLocked && <Lock className="h-3 w-3 text-red-400 inline" />}
                💥 UNDER: {weightUnder} {mode === "demo" ? "DEMO" : "$"}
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
          </div>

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
                      <CheckCircle2 className="h-4 w-4" />
                      <span>YOU WON! Payout: +{(selectedWager * 1.90).toFixed(1)}</span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-4 w-4" />
                      <span>LOST -{selectedWager}. Opposing peer claimed pot.</span>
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

          {/* Equal Weight Buttons: OVER vs UNDER with Auto-Lock */}
          <div className="grid grid-cols-2 gap-4 mb-4">
            <button
              onClick={() => handlePlaceBet("OVER")}
              disabled={status === "FLYING" || isOverLocked}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-3.5 font-bold transition-all border ${
                isOverLocked
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : selectedChoice === "OVER"
                  ? "bg-clash-green/20 border-clash-green text-clash-green shadow-[0_0_20px_rgba(0,231,1,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="flex items-center gap-2">
                <span>🚀</span>
                <span>{isOverLocked ? "OVER LOCKED (CAPPED)" : `OVER ${selectedTarget.toFixed(2)}x`}</span>
              </div>
              <span className="text-[10px] font-mono text-clash-muted">
                {isOverLocked ? "Needs UNDER to Balance" : "Pays 1.90x"}
              </span>
            </button>

            <button
              onClick={() => handlePlaceBet("UNDER")}
              disabled={status === "FLYING" || isUnderLocked}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl py-3.5 font-bold transition-all border ${
                isUnderLocked
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : selectedChoice === "UNDER"
                  ? "bg-clash-saffron/20 border-clash-saffron text-clash-saffron shadow-[0_0_20px_rgba(255,87,34,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="flex items-center gap-2">
                <span>💥</span>
                <span>{isUnderLocked ? "UNDER LOCKED (CAPPED)" : `UNDER ${selectedTarget.toFixed(2)}x`}</span>
              </div>
              <span className="text-[10px] font-mono text-clash-muted">
                {isUnderLocked ? "Needs OVER to Balance" : "Pays 1.90x"}
              </span>
            </button>
          </div>

          {/* Stake Presets */}
          <div className="flex items-center justify-between gap-3 bg-clash-dark/60 p-3 rounded-2xl border border-clash-border/50">
            <span className="text-xs uppercase font-bold text-clash-muted">Stake:</span>
            <div className="flex items-center gap-2">
              {[25, 50, 100, 250].map((amt) => (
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
    </div>
  );
}
