"use client";

import React, { useState, useEffect, useRef } from "react";
import { useAccount } from "wagmi";
import {
  Rocket,
  CheckCircle2,
  AlertCircle,
  ShieldCheck,
  Clock,
  Sparkles,
  Zap,
  RefreshCw,
  XCircle,
  HelpCircle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { auditLogger } from "@/lib/logger";

interface TargetCrashProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (payout: number, profit?: number) => void;
  onDemoLoss: (wager: number) => void;
  onDemoRefund?: (amount: number) => void;
}

type RoundStatus = "COUNTDOWN" | "FLYING" | "FINISHED";

interface ActiveUserBet {
  choice: "OVER" | "UNDER";
  target: number;
  amount: number; // Credited stake in pool
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  size: number;
  color: string;
}

export function TargetCrashArena({ mode, demoBalance, onDemoWin, onDemoLoss, onDemoRefund }: TargetCrashProps) {
  const { isConnected } = useAccount();

  // Round Lifecycle
  const [roundNumber, setRoundNumber] = useState<number>(312);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(20);
  const [isHowItWorksOpen, setIsHowItWorksOpen] = useState<boolean>(false);

  // Targets & Choice
  const [selectedTarget, setSelectedTarget] = useState<number>(1.50);
  const [selectedWager, setSelectedWager] = useState<number>(50);
  const [userBet, setUserBet] = useState<ActiveUserBet | null>(null);

  // Dynamic Parimutuel Pool weights (OVER vs UNDER)
  const [weightOver, setWeightOver] = useState<number>(650);
  const [weightUnder, setWeightUnder] = useState<number>(450);

  // Mathematical Parimutuel Calculations (100% Peer-to-Peer, $0.00 House Risk, Zero House Subsidy)
  const totalPool = weightOver + weightUnder;
  const houseFee = +(totalPool * 0.05).toFixed(2); // Guaranteed 5.0% platform rake for the house
  const netPool = +(totalPool * 0.95).toFixed(2);  // 95% net pot distributed strictly to winning side

  // Odds directly reflect pool ratio:
  // If OVER is loaded, OVER multiplier is lower; UNDER multiplier is HUGE!
  const overOdds = weightOver > 0 ? +(netPool / weightOver).toFixed(2) : 1.90;
  const underOdds = weightUnder > 0 ? +(netPool / weightUnder).toFixed(2) : 1.90;

  const heavyOption: "OVER" | "UNDER" = weightOver >= weightUnder ? "OVER" : "UNDER";
  const lighterOption: "OVER" | "UNDER" = weightOver >= weightUnder ? "UNDER" : "OVER";
  const lighterOdds = lighterOption === "OVER" ? overOdds : underOdds;
  const deficit = Math.abs(weightOver - weightUnder);

  // Rocket Canvas State
  const [multiplier, setMultiplier] = useState<number>(1.0);
  const [crashPoint, setCrashPoint] = useState<number | null>(null);
  const [lastWon, setLastWon] = useState<boolean | null>(null);
  const [lastPayout, setLastPayout] = useState<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const particlesRef = useRef<Particle[]>([]);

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

            if (peerChoice === "OVER") {
              setWeightOver((w) => w + peerStake);
            } else {
              setWeightUnder((w) => w + peerStake);
            }
          }

          if (prev <= 1) {
            // As soon as countdown reaches 0, launch rocket immediately! No stalling, no trimming!
            triggerRocketLaunch();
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
  }, [status, weightOver, weightUnder, roundNumber]);

  // Launch rocket for matched pool
  const triggerRocketLaunch = () => {
    setStatus("FLYING");
    setLastWon(null);
    particlesRef.current = [];

    const curTotal = weightOver + weightUnder;
    const curNet = +(curTotal * 0.95).toFixed(2);
    const curHouseFee = +(curTotal * 0.05).toFixed(2);

    // Random crash point
    const r = Math.random();
    const generatedCrash = r < 0.04 ? 1.0 : Math.max(1.1, +(1 / (1 - r * 0.96)).toFixed(2));
    setCrashPoint(generatedCrash);

    auditLogger.addLog(
      "ESCROW",
      `TargetCrash Round #${roundNumber}: Countdown reached 0. Total Pot: ${curTotal} (OVER:${weightOver} | UNDER:${weightUnder}). Guaranteed House Rake: ${curHouseFee}. Net Pool: ${curNet}. Rocket launched!`,
      { roundNumber, totalPool: curTotal, weightOver, weightUnder, netPool: curNet, houseFee: curHouseFee },
      "info"
    );

    runRocketFlight(generatedCrash);
  };

  // 60FPS Canvas Animation with Thruster Particles
  const runRocketFlight = (targetCrash: number) => {
    startTimeRef.current = performance.now();

    const duration = Math.min(6500, Math.max(2200, Math.log(targetCrash) * 2200));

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

    const curTotal = weightOver + weightUnder;
    const curNet = +(curTotal * 0.95).toFixed(2);

    const overWon = finalCrash >= selectedTarget;
    const outcome: "OVER" | "UNDER" = overWon ? "OVER" : "UNDER";
    const isUserWinner = Boolean(userBet && userBet.choice === outcome && userBet.amount > 0);

    const winningPool = outcome === "OVER" ? weightOver : weightUnder;
    const userShare = (isUserWinner && userBet && winningPool > 0) ? userBet.amount / winningPool : 0;
    const payout = isUserWinner ? +(userShare * curNet).toFixed(2) : 0;
    const profit = isUserWinner && userBet ? +(payout - userBet.amount).toFixed(2) : 0;

    setLastWon(isUserWinner);
    setLastPayout(payout);

    if (isUserWinner && userBet) {
      sounds.playWin();
      confetti({ particleCount: 85, spread: 75, origin: { y: 0.6 } });
      if (mode === "demo") {
        onDemoWin(payout, profit);
      }
      auditLogger.addLog(
        "ESCROW",
        `TargetCrash Round #${roundNumber} Settled at ${finalCrash.toFixed(2)}x. Outcome: ${outcome}. User Won: +${profit} (Gross Payout ${payout} on ${userBet.amount} stake). Zero house risk.`,
        { finalCrash, outcome, payout, profit, stake: userBet.amount },
        "success"
      );
    } else if (userBet && userBet.amount > 0) {
      auditLogger.addLog(
        "ESCROW",
        `TargetCrash Round #${roundNumber} Settled at ${finalCrash.toFixed(2)}x. Outcome: ${outcome}. User lost: -${userBet.amount}. Opposing peer claimed pot.`,
        { finalCrash, outcome, lostAmount: userBet.amount },
        "info"
      );
    }

    // Automatically prepare next round after 5 seconds
    setTimeout(() => {
      setRoundNumber((r) => r + 1);
      setStatus("COUNTDOWN");
      setTimeLeft(20);
      setUserBet(null);
      setLastWon(null);
      setMultiplier(1.0);
      setCrashPoint(null);
      particlesRef.current = [];

      // Next round pool
      setWeightOver(Math.floor(Math.random() * 200) + 400);
      setWeightUnder(Math.floor(Math.random() * 200) + 400);
    }, 5000);
  };

  // Canvas drawing routine with starry background and thruster particles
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

    // Subtle dark space background with grid
    ctx.strokeStyle = "rgba(255, 255, 255, 0.04)";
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

    // Target horizon line (Neon Gold)
    const targetY = height - 40 - (selectedTarget / Math.max(selectedTarget * 1.4, finalCrash)) * (height - 90);
    ctx.strokeStyle = "rgba(245, 158, 11, 0.5)";
    ctx.setLineDash([8, 6]);
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, targetY);
    ctx.lineTo(width, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Target label badge
    ctx.fillStyle = "#F59E0B";
    ctx.font = "bold 11px monospace";
    ctx.fillText(`🎯 TARGET HORIZON: ${selectedTarget.toFixed(2)}x`, 16, targetY - 6);

    // Rocket trajectory curve coordinates
    const startX = 40;
    const startY = height - 30;
    const endX = startX + progress * (width - 120);
    const endY = startY - Math.pow(progress, 1.6) * (height - 90);

    // Add engine flame exhaust particles during flight
    if (!isCrashed && progress > 0.05 && progress < 1) {
      for (let i = 0; i < 3; i++) {
        particlesRef.current.push({
          x: endX - 10,
          y: endY + 8,
          vx: -(Math.random() * 3 + 1),
          vy: Math.random() * 2 - 1,
          alpha: 1,
          size: Math.random() * 4 + 2,
          color: Math.random() > 0.5 ? "#FF5722" : "#FFC107",
        });
      }
    }

    // Update & draw flame particles
    for (let i = particlesRef.current.length - 1; i >= 0; i--) {
      const p = particlesRef.current[i];
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= 0.05;
      if (p.alpha <= 0) {
        particlesRef.current.splice(i, 1);
        continue;
      }
      ctx.fillStyle = p.color;
      ctx.globalAlpha = p.alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // Trajectory curve
    const grad = ctx.createLinearGradient(startX, startY, endX, endY);
    grad.addColorStop(0, "rgba(0, 231, 1, 0)");
    grad.addColorStop(1, isCrashed ? "rgba(239, 68, 68, 0.9)" : "rgba(0, 231, 1, 0.9)");

    ctx.strokeStyle = grad;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(startX + (endX - startX) * 0.4, startY, endX, endY);
    ctx.stroke();

    // Rocket or Explosion icon
    if (!isCrashed) {
      ctx.save();
      ctx.translate(endX, endY);
      ctx.rotate(-0.35);
      ctx.font = "26px sans-serif";
      ctx.fillText("🚀", -12, 10);
      ctx.restore();
    } else {
      ctx.font = "34px sans-serif";
      ctx.fillText("💥", endX - 16, endY + 12);
    }
  };

  // Switch active choice between OVER and UNDER before launch
  const handleSwitchChoice = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN") {
      alert("⚠️ Rocket has launched! Cannot switch options during flight.");
      return;
    }

    const targetChoice: "OVER" | "UNDER" = userBet.choice === "OVER" ? "UNDER" : "OVER";

    if (userBet.choice === "OVER") {
      setWeightOver((w) => Math.max(0, w - userBet.amount));
      setWeightUnder((w) => w + userBet.amount);
    } else {
      setWeightUnder((w) => Math.max(0, w - userBet.amount));
      setWeightOver((w) => w + userBet.amount);
    }

    sounds.playFlip();

    setUserBet({
      choice: targetChoice,
      target: selectedTarget,
      amount: userBet.amount,
    });

    auditLogger.addLog(
      "MATCHING",
      `User switched active position from ${userBet.choice} to ${targetChoice} ${selectedTarget}x (${userBet.amount} stake).`,
      { oldChoice: userBet.choice, newChoice: targetChoice, stake: userBet.amount },
      "info"
    );
  };

  // Cancel active bet with 100% full refund before launch
  const handleCancelBet = () => {
    if (!userBet) return;
    if (status !== "COUNTDOWN") {
      alert("⚠️ Rocket has launched! Cannot cancel bets during flight.");
      return;
    }

    if (userBet.choice === "OVER") {
      setWeightOver((w) => Math.max(0, w - userBet.amount));
    } else {
      setWeightUnder((w) => Math.max(0, w - userBet.amount));
    }

    if (mode === "demo" && onDemoRefund) {
      onDemoRefund(userBet.amount);
    }

    sounds.playLock();
    auditLogger.addLog(
      "MATCHING",
      `User cancelled bet on ${userBet.choice} ${userBet.target}x. 100% refund of ${userBet.amount} coins credited.`,
      { choice: userBet.choice, refundedAmount: userBet.amount },
      "info"
    );

    setUserBet(null);
  };

  const handlePlaceBet = (choice: "OVER" | "UNDER") => {
    if (status !== "COUNTDOWN") return;

    // If user clicks opposite option, seamlessly switch!
    if (userBet && userBet.choice !== choice) {
      handleSwitchChoice();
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

    // Accumulate stake across clicks
    setUserBet((prev) => {
      if (!prev) {
        return {
          choice,
          target: selectedTarget,
          amount: selectedWager,
        };
      }
      return {
        choice,
        target: selectedTarget,
        amount: prev.amount + selectedWager,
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
      `User bet on ${choice} ${selectedTarget}x (+${selectedWager} stake). Total user stake on ${choice}: ${newTotal}.`,
      { choice, target: selectedTarget, addedStake: selectedWager, totalStake: newTotal },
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
              <div className="h-10 w-10 rounded-2xl bg-clash-saffron/10 border border-clash-saffron/30 flex items-center justify-center text-clash-saffron shadow-[0_0_15px_rgba(255,87,34,0.2)]">
                <Rocket className="h-5 w-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-black text-white">Target Crash Arena</h2>
                  <span className="font-mono text-xs font-bold text-clash-muted px-2 py-0.5 rounded-md bg-clash-dark border border-clash-border">
                    Round #{roundNumber}
                  </span>
                </div>
                <p className="text-xs text-clash-muted">100% Peer-to-Peer Parimutuel Pool • Zero House Counterparty</p>
              </div>
            </div>

            {/* Countdown / Flying Pill */}
            <div className="flex items-center gap-2">
              {status === "COUNTDOWN" && (
                <div className="flex items-center gap-2 rounded-xl bg-clash-dark px-3 py-1.5 border border-clash-border">
                  <Clock className="h-3.5 w-3.5 text-clash-gold animate-pulse" />
                  <span className={`font-mono text-xs font-black ${timeLeft <= 5 ? "text-red-500 animate-pulse" : "text-white"}`}>
                    00:{timeLeft < 10 ? `0${timeLeft}` : timeLeft}
                  </span>
                </div>
              )}
              {status === "FLYING" && (
                <span className="text-xs font-mono text-clash-green font-bold bg-clash-green/10 px-2.5 py-1 rounded-lg border border-clash-green/30 animate-pulse">
                  🚀 Rocket Flying... Resolving Pot!
                </span>
              )}
              {status === "FINISHED" && (
                <span className="text-xs font-mono text-clash-gold font-bold bg-clash-gold/10 px-2.5 py-1 rounded-lg border border-clash-gold/30">
                  🎯 Crashed at {multiplier.toFixed(2)}x
                </span>
              )}
            </div>
          </div>

          {/* Parimutuel Pool & Odds Distribution Meter */}
          <div className="mt-4 rounded-2xl bg-clash-dark/70 p-3.5 border border-clash-border/60">
            <div className="flex items-center justify-between text-xs mb-1.5 font-mono">
              <span className="text-clash-green font-bold flex items-center gap-1">
                🚀 OVER: {weightOver} {mode === "demo" ? "DEMO" : "$"} ({overOdds}x)
                {weightOver > weightUnder && <span className="text-[10px] text-clash-muted">(Heavy)</span>}
              </span>
              <span className="text-clash-muted text-[10px]">
                POT: {totalPool} • 5% HOUSE RAKE ({houseFee}) • NET: {netPool}
              </span>
              <span className="text-clash-saffron font-bold flex items-center gap-1">
                {weightUnder > weightOver && <span className="text-[10px] text-clash-muted">(Heavy)</span>}
                💥 UNDER: {weightUnder} {mode === "demo" ? "DEMO" : "$"} ({underOdds}x)
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-clash-card overflow-hidden flex">
              <div
                style={{ width: `${(weightOver / Math.max(1, totalPool)) * 100}%` }}
                className="bg-clash-green transition-all duration-300"
              />
              <div
                style={{ width: `${(weightUnder / Math.max(1, totalPool)) * 100}%` }}
                className="bg-clash-saffron transition-all duration-300"
              />
            </div>

            {/* Dynamic Market Opportunity Card (User's Exact Suggestion Architecture) */}
            {deficit > 0 && (
              <div className="mt-3 rounded-2xl border border-clash-gold/40 bg-gradient-to-r from-amber-500/15 via-clash-dark to-amber-500/10 p-3.5 shadow-lg">
                <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
                  <div className="text-left">
                    <div className="flex items-center gap-1.5 text-xs font-black text-clash-gold uppercase tracking-wider">
                      <Sparkles className="h-4 w-4 animate-bounce" />
                      <span>💡 High-Yield Market Opportunity</span>
                    </div>
                    <p className="text-xs sm:text-sm font-extrabold text-white mt-0.5">
                      {heavyOption} is loaded! Back <span className="text-clash-green font-mono">{lighterOption}</span> to win <span className="text-clash-gold font-mono">{lighterOdds}x return</span> funded directly by {heavyOption}!
                    </p>
                    <p className="text-[11px] text-clash-muted">
                      Total Pot: <strong className="text-white font-mono">{totalPool}</strong> • House Profit: <strong className="text-clash-green font-mono">5% ({houseFee})</strong> • Adding <span className="text-clash-gold font-bold font-mono">{deficit} coins</span> on {lighterOption} brings the pool to 1:1 balance.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setSelectedWager(deficit > 0 ? deficit : 25);
                      handlePlaceBet(lighterOption);
                    }}
                    disabled={status === "FLYING" || status === "FINISHED"}
                    className="w-full sm:w-auto shrink-0 flex items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-clash-gold to-yellow-400 px-4 py-2.5 text-xs font-black text-black shadow-lg shadow-clash-gold/25 hover:brightness-110 active:scale-95 transition-all"
                  >
                    <Zap className="h-4 w-4 fill-black" />
                    <span>Back {lighterOption} ({lighterOdds}x)</span>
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
                      Current Odds: {userBet.choice === "OVER" ? overOdds : underOdds}x
                    </span>
                  </div>
                  <span className="block text-[11px] text-clash-muted mt-0.5">
                    Your Stake: <strong className="text-white font-mono">{userBet.amount}</strong> • Est. Return: <strong className="text-clash-green font-mono">+{(userBet.amount * (userBet.choice === "OVER" ? overOdds : underOdds)).toFixed(1)}</strong>
                  </span>
                </div>
              </div>

              {/* Option Switching & Cancellation Controls Before Launch */}
              {status === "COUNTDOWN" && (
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

          {/* Canvas Rocket Arena */}
          <div className="relative w-full h-[320px] my-4 overflow-hidden rounded-2xl bg-clash-dark/95 border border-clash-border/40">
            <canvas ref={canvasRef} width={800} height={320} className="w-full h-full block" />

            {/* Live Multiplier Overlay */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <div className="text-5xl sm:text-6xl font-black font-mono tracking-tight text-white drop-shadow-md">
                {multiplier.toFixed(2)}x
              </div>
              <div className="text-xs uppercase tracking-widest font-bold mt-1 text-clash-gold">
                {status === "FLYING" ? `TARGET: ${selectedTarget.toFixed(2)}x` : status === "FINISHED" ? `CRASHED AT ${multiplier.toFixed(2)}x` : "PARIMUTUEL PEER POOL"}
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
            <div className="flex items-center justify-between mb-2">
              <label className="text-xs font-semibold uppercase tracking-wider text-clash-muted">
                Select Multiplier Horizon:
              </label>
              <span className="text-[11px] text-clash-gold font-mono">
                Win Condition: OVER wins if rocket &ge; {selectedTarget.toFixed(2)}x
              </span>
            </div>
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

          {/* Action Buttons: OVER vs UNDER */}
          <div className="grid grid-cols-2 gap-4 mb-4">
            <button
              onClick={() => handlePlaceBet("OVER")}
              disabled={status !== "COUNTDOWN"}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl p-4 font-bold transition-all border relative ${
                status !== "COUNTDOWN"
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : userBet?.choice === "OVER"
                  ? "bg-clash-green/25 border-clash-green text-clash-green shadow-[0_0_20px_rgba(0,231,1,0.3)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="flex items-center gap-2">
                <span>🚀</span>
                <span>OVER {selectedTarget.toFixed(2)}x (Reaches Target)</span>
              </div>
              <div className="font-mono text-[11px] text-clash-muted flex items-center gap-2">
                <span className="text-clash-green font-bold">Pays {overOdds}x</span>
              </div>
              {userBet?.choice === "OVER" && (
                <span className="absolute top-2 right-2 text-[10px] font-mono font-bold bg-clash-green text-black px-2 py-0.5 rounded-full">
                  Stake: {userBet.amount}
                </span>
              )}
            </button>

            <button
              onClick={() => handlePlaceBet("UNDER")}
              disabled={status !== "COUNTDOWN"}
              className={`flex flex-col items-center justify-center gap-1 rounded-2xl p-4 font-bold transition-all border relative ${
                status !== "COUNTDOWN"
                  ? "bg-clash-dark border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                  : userBet?.choice === "UNDER"
                  ? "bg-clash-saffron/25 border-clash-saffron text-clash-saffron shadow-[0_0_20px_rgba(255,87,34,0.3)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="flex items-center gap-2">
                <span>💥</span>
                <span>UNDER {selectedTarget.toFixed(2)}x (Crashes Early)</span>
              </div>
              <div className="font-mono text-[11px] text-clash-muted flex items-center gap-2">
                <span className="text-clash-saffron font-bold">Pays {underOdds}x</span>
              </div>
              {userBet?.choice === "UNDER" && (
                <span className="absolute top-2 right-2 text-[10px] font-mono font-bold bg-clash-saffron text-white px-2 py-0.5 rounded-full">
                  Stake: {userBet.amount}
                </span>
              )}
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
                  🎯 {deficit} (Balance Odds)
                </button>
              )}
            </div>
          </div>

          {/* Collapsible How Target Crash Works */}
          <div className="mt-4 rounded-2xl border border-clash-border/70 bg-clash-dark/60 overflow-hidden text-xs">
            <button
              onClick={() => setIsHowItWorksOpen((prev) => !prev)}
              className="w-full p-4 flex items-center justify-between text-left hover:bg-clash-dark/80 transition-colors"
            >
              <div className="flex items-center gap-2 font-bold text-white">
                <HelpCircle className="h-4 w-4 text-clash-green" />
                <span>How Target Crash AMM Works (Quick Guide)</span>
              </div>
              {isHowItWorksOpen ? <ChevronUp className="h-4 w-4 text-clash-muted" /> : <ChevronDown className="h-4 w-4 text-clash-muted" />}
            </button>

            {isHowItWorksOpen && (
              <div className="p-4 pt-0 border-t border-clash-border/40 space-y-3 text-clash-muted leading-relaxed">
                <p>
                  In traditional crash, degens bet against the house. If everybody cashes out early at 1.50x, the casino bleeds money.
                  On <strong>Clash99</strong>, Over and Under players duel directly in a <strong>Parimutuel AMM pool</strong>:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="rounded-xl bg-black/40 p-3 border border-clash-green/20">
                    <strong className="text-clash-green block mb-1">🚀 Back OVER</strong>
                    <span>You win if the rocket reaches your chosen target or higher. Paid by the losing Under bets.</span>
                  </div>
                  <div className="rounded-xl bg-black/40 p-3 border border-clash-saffron/20">
                    <strong className="text-clash-saffron block mb-1">💥 Back UNDER</strong>
                    <span>You win if the rocket crashes before reaching your chosen target. Paid by the losing Over bets.</span>
                  </div>
                </div>
                <p className="text-[11px] text-clash-gold">
                  🛡️ <strong>Zero House Risk:</strong> Platform takes a 5% rake and distributes the 95% net pot exclusively to the winning side.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
