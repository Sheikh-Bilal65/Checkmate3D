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

interface Star {
  x: number;
  y: number;
  size: number;
  alpha: number;
  twinkleSpeed: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  size: number;
  color: string;
  decay: number;
  isSmoke?: boolean;
}

interface ShrapnelPiece {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  vAngle: number;
  size: number;
  color: string;
  alpha: number;
}

// Calibrates baseline peer pool liquidity to match the mathematical probability of the selected target
function getInitialPoolForTarget(target: number): { over: number; under: number } {
  // Baseline probability P(reach target T) = 1 / T
  // At 2.00x: ~50% / ~50% (fair parity duel)
  // At 3.00x: ~33% / ~67%
  // At 5.00x: ~20% / ~80%
  // At 10.00x: ~10% / ~90%
  const probOver = Math.max(0.08, Math.min(0.52, 1 / target));
  const totalBase = 1000;
  const baseOver = Math.round(totalBase * probOver);
  const baseUnder = totalBase - baseOver;
  const jitter = Math.floor(Math.random() * 40) - 20;
  return {
    over: Math.max(75, baseOver + jitter),
    under: Math.max(125, baseUnder - jitter),
  };
}

export function TargetCrashArena({ mode, demoBalance, onDemoWin, onDemoLoss, onDemoRefund }: TargetCrashProps) {
  const { isConnected } = useAccount();

  // Round Lifecycle
  const [roundNumber, setRoundNumber] = useState<number>(312);
  const [status, setStatus] = useState<RoundStatus>("COUNTDOWN");
  const [timeLeft, setTimeLeft] = useState<number>(20);
  const [isHowItWorksOpen, setIsHowItWorksOpen] = useState<boolean>(false);

  // Targets & Choice (Default to 2.00x True 50/50 Parity; minimum horizon is 2.00x to prevent "too easy" farming)
  const [selectedTarget, setSelectedTarget] = useState<number>(2.00);
  const [selectedWager, setSelectedWager] = useState<number>(50);
  const [userBet, setUserBet] = useState<ActiveUserBet | null>(null);

  // Dynamic Parimutuel Pool weights (OVER vs UNDER) - calibrated to 2.00x 50/50 duel
  const [weightOver, setWeightOver] = useState<number>(510);
  const [weightUnder, setWeightUnder] = useState<number>(490);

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
  const starsRef = useRef<Star[]>([]);
  const shrapnelRef = useRef<ShrapnelPiece[]>([]);
  const shockwaveRef = useRef<number>(0);
  const screenShakeRef = useRef<number>(0);

  // Initialize procedural deep-space starfield
  useEffect(() => {
    const stars: Star[] = [];
    for (let i = 0; i < 85; i++) {
      stars.push({
        x: Math.random(),
        y: Math.random(),
        size: Math.random() * 1.8 + 0.6,
        alpha: Math.random() * 0.7 + 0.3,
        twinkleSpeed: Math.random() * 0.003 + 0.001,
      });
    }
    starsRef.current = stars;
  }, []);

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

    sounds.playRocketLaunch();
    runRocketFlight(generatedCrash);
  };

  // 60FPS Canvas Animation with Realistic Aerospace Craft, Mach Diamonds & Explosion Physics
  const runRocketFlight = (targetCrash: number) => {
    startTimeRef.current = performance.now();
    shrapnelRef.current = [];
    shockwaveRef.current = 0;
    screenShakeRef.current = 0;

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
          drawCanvas(ctx, canvas.width, canvas.height, progress, currentMult, false, targetCrash, time);
        }
      }

      if (progress < 1) {
        animationFrameRef.current = requestAnimationFrame(animate);
      } else {
        setMultiplier(targetCrash);
        handleCrashImpact(targetCrash, time);
      }
    };

    animationFrameRef.current = requestAnimationFrame(animate);
  };

  // Realistic Crash Sequence: camera trauma shake, shrapnel dispersion, fireball shockwave
  const handleCrashImpact = (finalCrash: number, impactTime: number) => {
    sounds.playExplosion();
    screenShakeRef.current = 14;
    shockwaveRef.current = 2;

    const canvas = canvasRef.current;
    const width = canvas?.width || 900;
    const height = canvas?.height || 360;
    const startX = 40;
    const startY = height - 40;
    const endX = startX + 1 * (width - 140);
    const endY = startY - Math.pow(1, 1.6) * (height - 100);

    // Spawn 28 high-velocity metallic shrapnel debris
    const shrapnel: ShrapnelPiece[] = [];
    for (let i = 0; i < 28; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 8 + 3;
      shrapnel.push({
        x: endX,
        y: endY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 1.5,
        angle: Math.random() * Math.PI * 2,
        vAngle: (Math.random() - 0.5) * 0.45,
        size: Math.random() * 5 + 3,
        color: ["#F8FAFC", "#94A3B8", "#F97316", "#EF4444", "#334155", "#FDE047"][Math.floor(Math.random() * 6)],
        alpha: 1,
      });
    }
    shrapnelRef.current = shrapnel;

    // Spawn 45 intense blast embers & smoke
    for (let i = 0; i < 45; i++) {
      const angle = Math.random() * Math.PI * 2;
      const speed = Math.random() * 6 + 1.5;
      particlesRef.current.push({
        x: endX,
        y: endY,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        alpha: 1,
        size: Math.random() * 6 + 3,
        color: Math.random() > 0.4 ? "#F97316" : Math.random() > 0.5 ? "#FDE047" : "#EF4444",
        decay: Math.random() * 0.025 + 0.015,
        isSmoke: Math.random() > 0.6,
      });
    }

    // Keep post-crash explosion animation rendering smoothly for 800ms
    const postCrashStart = performance.now();
    const animateExplosion = (postTime: number) => {
      const elapsedPost = postTime - postCrashStart;
      const ctx = canvas?.getContext("2d");
      if (ctx && canvas) {
        drawCanvas(ctx, canvas.width, canvas.height, 1, finalCrash, true, finalCrash, postTime);
      }
      if (elapsedPost < 900) {
        animationFrameRef.current = requestAnimationFrame(animateExplosion);
      } else {
        resolveOutcome(finalCrash);
      }
    };

    animationFrameRef.current = requestAnimationFrame(animateExplosion);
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
      shrapnelRef.current = [];
      shockwaveRef.current = 0;
      screenShakeRef.current = 0;

      // Next round pool calibrated to selected target horizon (≥ 2.00x)
      const nextPool = getInitialPoolForTarget(selectedTarget);
      setWeightOver(nextPool.over);
      setWeightUnder(nextPool.under);
    }, 5000);
  };

  // High-End Aerospace Canvas Drawing Engine
  const drawCanvas = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    progress: number,
    currentMult: number,
    isCrashed: boolean,
    finalCrash: number,
    time: number
  ) => {
    ctx.clearRect(0, 0, width, height);

    ctx.save();

    // Camera Screen Shake Trauma Decay
    if (screenShakeRef.current > 0) {
      const shakeMag = screenShakeRef.current;
      const sX = (Math.random() - 0.5) * shakeMag;
      const sY = (Math.random() - 0.5) * shakeMag;
      ctx.translate(sX, sY);
      screenShakeRef.current = Math.max(0, screenShakeRef.current - 0.55);
    }

    // 1. Deep Space Cosmic Background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, height);
    bgGrad.addColorStop(0, "#02040a");
    bgGrad.addColorStop(0.5, "#060b19");
    bgGrad.addColorStop(1, "#0a1128");
    ctx.fillStyle = bgGrad;
    ctx.fillRect(-20, -20, width + 40, height + 40);

    // Subtle cosmic nebula glow
    const nebulaGrad = ctx.createRadialGradient(width * 0.7, height * 0.3, 10, width * 0.7, height * 0.3, 260);
    nebulaGrad.addColorStop(0, "rgba(59, 130, 246, 0.08)");
    nebulaGrad.addColorStop(0.5, "rgba(147, 51, 234, 0.04)");
    nebulaGrad.addColorStop(1, "rgba(0, 0, 0, 0)");
    ctx.fillStyle = nebulaGrad;
    ctx.fillRect(0, 0, width, height);

    // 2. Procedural Twinkling Starfield
    if (starsRef.current.length > 0) {
      for (const star of starsRef.current) {
        const starX = star.x * width;
        const starY = star.y * height;
        const twinkle = star.alpha + Math.sin(time * star.twinkleSpeed) * 0.25;
        ctx.fillStyle = `rgba(255, 255, 255, ${Math.max(0.1, Math.min(1, twinkle))})`;
        ctx.beginPath();
        ctx.arc(starX, starY, star.size, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 3. Technical Aerospace Altitude & Telemetry Grid
    ctx.strokeStyle = "rgba(56, 189, 248, 0.05)";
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

    // Altitude Grid Markers
    ctx.fillStyle = "rgba(148, 163, 184, 0.35)";
    ctx.font = "bold 9px monospace";
    ctx.fillText("APOGEE: 42,000M", width - 110, 24);
    ctx.fillText("STRATOSPHERE: 20,000M", width - 130, height * 0.45);
    ctx.fillText("PAD ELEVATION: 0M", 16, height - 12);

    // 4. Holographic Target Horizon Line (Neon Amber Laser)
    const targetY = height - 40 - (selectedTarget / Math.max(selectedTarget * 1.4, finalCrash)) * (height - 100);
    
    // Outer Laser Glow
    ctx.strokeStyle = "rgba(245, 158, 11, 0.3)";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, targetY);
    ctx.lineTo(width, targetY);
    ctx.stroke();

    // Sharp Core Laser
    ctx.strokeStyle = "rgba(251, 191, 36, 0.85)";
    ctx.setLineDash([10, 6]);
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, targetY);
    ctx.lineTo(width, targetY);
    ctx.stroke();
    ctx.setLineDash([]);

    // Target Horizon Badge
    ctx.fillStyle = "rgba(245, 158, 11, 0.15)";
    ctx.fillRect(16, targetY - 18, 190, 16);
    ctx.strokeStyle = "rgba(245, 158, 11, 0.5)";
    ctx.lineWidth = 1;
    ctx.strokeRect(16, targetY - 18, 190, 16);
    ctx.fillStyle = "#FBBF24";
    ctx.font = "bold 10px monospace";
    ctx.fillText(`🎯 TARGET LOCK: ${selectedTarget.toFixed(2)}x [HORIZON]`, 22, targetY - 6);

    // 5. Flight Trajectory Curve & Tangent Heading
    const startX = 40;
    const startY = height - 40;
    const endX = startX + progress * (width - 140);
    const endY = startY - Math.pow(progress, 1.6) * (height - 100);

    // Control point for quadratic curve
    const cpX = startX + (endX - startX) * 0.35;
    const cpY = startY;

    // Instantaneous tangent angle: derivative of quadratic bezier at t = 1
    const dx = 2 * (1 - 1) * (cpX - startX) + 2 * 1 * (endX - cpX);
    const dy = 2 * (1 - 1) * (cpY - startY) + 2 * 1 * (endY - cpY);
    const flightAngle = Math.atan2(dy, dx);

    // Trajectory Curve Glow
    const trajGrad = ctx.createLinearGradient(startX, startY, endX, endY);
    trajGrad.addColorStop(0, "rgba(56, 189, 248, 0)");
    trajGrad.addColorStop(0.3, "rgba(56, 189, 248, 0.4)");
    trajGrad.addColorStop(1, isCrashed ? "rgba(239, 68, 68, 0.95)" : "rgba(0, 231, 1, 0.95)");

    // Outer trajectory glow
    ctx.strokeStyle = isCrashed ? "rgba(239, 68, 68, 0.25)" : "rgba(0, 231, 1, 0.25)";
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(cpX, cpY, endX, endY);
    ctx.stroke();

    // Crisp inner core line
    ctx.strokeStyle = trajGrad;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(cpX, cpY, endX, endY);
    ctx.stroke();

    // 6. Engine Exhaust Smoke & Plasma Sparks System
    if (!isCrashed && progress > 0.04 && progress < 1) {
      // Thrust particles shooting backwards along reverse tangent
      const exhaustAngle = flightAngle + Math.PI;
      for (let i = 0; i < 4; i++) {
        const spread = (Math.random() - 0.5) * 0.45;
        const pSpeed = Math.random() * 5 + 3;
        particlesRef.current.push({
          x: endX - Math.cos(flightAngle) * 16,
          y: endY - Math.sin(flightAngle) * 16,
          vx: Math.cos(exhaustAngle + spread) * pSpeed,
          vy: Math.sin(exhaustAngle + spread) * pSpeed,
          alpha: 1,
          size: Math.random() * 4 + 2,
          color: Math.random() > 0.4 ? "#FDE047" : Math.random() > 0.5 ? "#F97316" : "#38BDF8",
          decay: Math.random() * 0.04 + 0.02,
          isSmoke: Math.random() > 0.7,
        });
      }
    }

    // Update & Render Particles
    for (let i = particlesRef.current.length - 1; i >= 0; i--) {
      const p = particlesRef.current[i];
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= p.decay;
      if (p.isSmoke) {
        p.size += 0.25;
      }
      if (p.alpha <= 0) {
        particlesRef.current.splice(i, 1);
        continue;
      }
      ctx.fillStyle = p.isSmoke ? `rgba(148, 163, 184, ${p.alpha * 0.4})` : p.color;
      ctx.globalAlpha = p.alpha;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    // 7. Render Hyper-Realistic Aerospace Rocket OR Explosion Dynamics
    if (!isCrashed) {
      drawHyperRealisticAerospaceRocket(ctx, endX, endY, flightAngle, progress, time);
    } else {
      drawCrashExplosionSequence(ctx, endX, endY, shockwaveRef, shrapnelRef.current);
    }

    // 8. Canvas Corner Telemetry Overlay
    ctx.fillStyle = "rgba(56, 189, 248, 0.8)";
    ctx.font = "bold 9px monospace";
    ctx.fillText(`STATUS: ${status === "FLYING" ? "SUPERSONIC ASCENT" : status === "FINISHED" ? "TERMINAL CRASH" : "PAD COUNTDOWN"}`, 16, 20);
    ctx.fillText(`MACH: ${(progress * 9.4 + 1.2).toFixed(1)} • G-FORCE: +${(progress * 4.2 + 1.1).toFixed(1)}G`, 16, 32);

    ctx.restore();
  };

  // Procedural Aerospace Craft with Mach Disks & Delta Wings
  const drawHyperRealisticAerospaceRocket = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    angle: number,
    speedProgress: number,
    time: number
  ) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);

    // High-speed aerodynamic turbulence vibration
    const jitter = Math.sin(time * 0.05) * (speedProgress * 0.6);
    ctx.translate(0, jitter);

    // A. Supersonic Shock Diamonds (Mach Disks) & Afterburner Plume
    const flameLength = 34 + speedProgress * 42;
    const flameWidth = 11 + speedProgress * 6;

    // Outer turbulent flame plume (orange-red-yellow gradient)
    const flameGrad = ctx.createLinearGradient(-16, 0, -16 - flameLength, 0);
    flameGrad.addColorStop(0, "rgba(255, 255, 255, 0.95)");
    flameGrad.addColorStop(0.15, "rgba(56, 189, 248, 0.9)");
    flameGrad.addColorStop(0.4, "rgba(249, 115, 22, 0.85)");
    flameGrad.addColorStop(0.75, "rgba(220, 38, 38, 0.6)");
    flameGrad.addColorStop(1, "rgba(220, 38, 38, 0)");

    ctx.fillStyle = flameGrad;
    ctx.beginPath();
    ctx.moveTo(-15, -flameWidth * 0.5);
    ctx.quadraticCurveTo(-15 - flameLength * 0.6, -flameWidth * 0.7, -15 - flameLength, 0);
    ctx.quadraticCurveTo(-15 - flameLength * 0.6, flameWidth * 0.7, -15, flameWidth * 0.5);
    ctx.closePath();
    ctx.fill();

    // Core Plasma Jet (intense electric white-cyan beam)
    const coreGrad = ctx.createLinearGradient(-16, 0, -16 - flameLength * 0.65, 0);
    coreGrad.addColorStop(0, "#FFFFFF");
    coreGrad.addColorStop(0.3, "rgba(56, 189, 248, 0.95)");
    coreGrad.addColorStop(1, "rgba(56, 189, 248, 0)");
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.moveTo(-16, -flameWidth * 0.28);
    ctx.lineTo(-16 - flameLength * 0.65, 0);
    ctx.lineTo(-16, flameWidth * 0.28);
    ctx.closePath();
    ctx.fill();

    // Mach Shock Diamonds (pulsing supersonic expansion rings)
    for (let i = 0; i < 4; i++) {
      const dX = -20 - i * (flameLength * 0.22);
      const dSize = Math.max(1.5, 4.5 - i * 0.8);
      ctx.fillStyle = i === 0 ? "rgba(255, 255, 255, 0.95)" : "rgba(56, 189, 248, 0.85)";
      ctx.beginPath();
      ctx.moveTo(dX, 0);
      ctx.lineTo(dX - dSize, -dSize * 0.7);
      ctx.lineTo(dX - dSize * 2, 0);
      ctx.lineTo(dX - dSize, dSize * 0.7);
      ctx.closePath();
      ctx.fill();
    }

    // B. Engine Bell Nozzle (heat-treated alloy)
    ctx.fillStyle = "#334155";
    ctx.beginPath();
    ctx.moveTo(-11, -5);
    ctx.lineTo(-16, -7);
    ctx.lineTo(-16, 7);
    ctx.lineTo(-11, 5);
    ctx.closePath();
    ctx.fill();

    // Glowing orange nozzle lip
    ctx.strokeStyle = "#F97316";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-16, -7);
    ctx.lineTo(-16, 7);
    ctx.stroke();

    // C. Swept Delta Wings (Titanium & Carbon Fiber)
    const wingGrad = ctx.createLinearGradient(-10, 0, -5, 18);
    wingGrad.addColorStop(0, "#475569");
    wingGrad.addColorStop(0.5, "#334155");
    wingGrad.addColorStop(1, "#1E293B");

    ctx.fillStyle = wingGrad;
    // Port Wing
    ctx.beginPath();
    ctx.moveTo(-2, 5);
    ctx.lineTo(-14, 18);
    ctx.lineTo(-8, 18);
    ctx.lineTo(6, 6);
    ctx.closePath();
    ctx.fill();

    // Starboard Wing
    ctx.beginPath();
    ctx.moveTo(-2, -5);
    ctx.lineTo(-14, -18);
    ctx.lineTo(-8, -18);
    ctx.lineTo(6, -6);
    ctx.closePath();
    ctx.fill();

    // Wing Leading Edge Highlights
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(6, 6);
    ctx.lineTo(-14, 18);
    ctx.moveTo(6, -6);
    ctx.lineTo(-14, -18);
    ctx.stroke();

    // Wingtip Navigation Strobe LEDs
    const strobePhase = Math.sin(time * 0.015) > 0;
    // Port Strobe (Red)
    ctx.fillStyle = strobePhase ? "#EF4444" : "#7F1D1D";
    ctx.beginPath();
    ctx.arc(-13, 18, 2, 0, Math.PI * 2);
    ctx.fill();

    // Starboard Strobe (Green)
    ctx.fillStyle = strobePhase ? "#22C55E" : "#14532D";
    ctx.beginPath();
    ctx.arc(-13, -18, 2, 0, Math.PI * 2);
    ctx.fill();

    // D. Main Fuselage Body (Tapered Aerospace Cylinder)
    const bodyGrad = ctx.createLinearGradient(0, -7, 0, 7);
    bodyGrad.addColorStop(0, "#F8FAFC"); // Top highlight
    bodyGrad.addColorStop(0.35, "#CBD5E1");
    bodyGrad.addColorStop(0.7, "#64748B");
    bodyGrad.addColorStop(1, "#1E293B"); // Shadow underside

    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.moveTo(-13, -6);
    ctx.lineTo(8, -6);
    // Aerodynamic Parabolic Nosecone
    ctx.bezierCurveTo(18, -5, 26, -1, 30, 0);
    ctx.bezierCurveTo(26, 1, 18, 5, 8, 6);
    ctx.lineTo(-13, 6);
    ctx.closePath();
    ctx.fill();

    // Seam lines & rivets
    ctx.strokeStyle = "rgba(15, 23, 42, 0.4)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    ctx.moveTo(-5, -6);
    ctx.lineTo(-5, 6);
    ctx.moveTo(3, -6);
    ctx.lineTo(3, 6);
    ctx.stroke();

    // Ceramic Thermal Nosecap
    ctx.fillStyle = "#0F172A";
    ctx.beginPath();
    ctx.moveTo(22, -3);
    ctx.bezierCurveTo(25, -2, 28, -0.5, 30, 0);
    ctx.bezierCurveTo(28, 0.5, 25, 2, 22, 3);
    ctx.closePath();
    ctx.fill();

    // E. Avionics Cockpit Canopy (Tinted Electric Azure Glass)
    const canopyGrad = ctx.createLinearGradient(7, -3, 17, 3);
    canopyGrad.addColorStop(0, "#38BDF8");
    canopyGrad.addColorStop(0.5, "#0284C7");
    canopyGrad.addColorStop(1, "#0369A1");

    ctx.fillStyle = canopyGrad;
    ctx.beginPath();
    ctx.moveTo(6, -3);
    ctx.lineTo(16, -1.5);
    ctx.quadraticCurveTo(18, 0, 16, 1.5);
    ctx.lineTo(6, 3);
    ctx.closePath();
    ctx.fill();

    // Specular canopy reflection glint
    ctx.strokeStyle = "rgba(255, 255, 255, 0.9)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(7, -2);
    ctx.lineTo(15, -1);
    ctx.stroke();

    ctx.restore();
  };

  // Explosive Crash Shockwave & Shrapnel Sequence
  const drawCrashExplosionSequence = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    shockwaveRef: React.MutableRefObject<number>,
    shrapnel: ShrapnelPiece[]
  ) => {
    shockwaveRef.current += 3.5;
    const radius = shockwaveRef.current;

    // Expanding shockwave wavefront rings
    if (radius < 110) {
      ctx.strokeStyle = `rgba(239, 68, 68, ${Math.max(0, 1 - radius / 110)})`;
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 255, 255, ${Math.max(0, 0.8 - radius / 80)})`;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(x, y, radius * 0.7, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Core Nuclear Fireball
    const fireGrad = ctx.createRadialGradient(x, y, 2, x, y, 38);
    fireGrad.addColorStop(0, "#FFFFFF");
    fireGrad.addColorStop(0.2, "#FDE047");
    fireGrad.addColorStop(0.55, "#F97316");
    fireGrad.addColorStop(0.85, "#EF4444");
    fireGrad.addColorStop(1, "rgba(15, 23, 42, 0)");

    ctx.fillStyle = fireGrad;
    ctx.beginPath();
    ctx.arc(x, y, 40, 0, Math.PI * 2);
    ctx.fill();

    // Metallic Wreckage Shrapnel
    for (const s of shrapnel) {
      s.x += s.vx;
      s.y += s.vy;
      s.vy += 0.15; // Gravity
      s.angle += s.vAngle;
      s.alpha = Math.max(0, s.alpha - 0.02);

      ctx.save();
      ctx.translate(s.x, s.y);
      ctx.rotate(s.angle);
      ctx.fillStyle = s.color;
      ctx.globalAlpha = s.alpha;
      ctx.fillRect(-s.size / 2, -s.size / 4, s.size, s.size / 2);
      ctx.restore();
    }
  };

  // Switch or set target multiplier horizon (Minimum 2.00x enforced to eliminate "too easy" farming)
  const handleSelectTarget = (target: number) => {
    if (status === "FLYING") return;
    const clamped = Math.max(2.0, +(Math.round(target * 100) / 100).toFixed(2));
    setSelectedTarget(clamped);
    sounds.playTick();

    // Dynamically recalibrate simulated peer pool to match this horizon if user has not placed a bet yet
    if (!userBet) {
      const p = getInitialPoolForTarget(clamped);
      setWeightOver(p.over);
      setWeightUnder(p.under);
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
          <div className="relative w-full h-[360px] my-4 overflow-hidden rounded-3xl bg-[#02040a] border border-cyan-500/20 shadow-[0_0_35px_rgba(0,0,0,0.85)]">
            <canvas ref={canvasRef} width={900} height={360} className="w-full h-full block" />

            {/* Live Multiplier Overlay */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
              <div
                className={`text-6xl sm:text-7xl font-black font-mono tracking-tight transition-all duration-150 ${
                  status === "FINISHED"
                    ? "text-red-500 drop-shadow-[0_0_35px_rgba(239,68,68,0.9)]"
                    : multiplier >= 3.0
                    ? "text-amber-400 drop-shadow-[0_0_30px_rgba(251,191,36,0.8)]"
                    : multiplier >= selectedTarget
                    ? "text-clash-green drop-shadow-[0_0_25px_rgba(0,231,1,0.7)]"
                    : "text-cyan-400 drop-shadow-[0_0_20px_rgba(56,189,248,0.6)]"
                }`}
              >
                {multiplier.toFixed(2)}x
              </div>
              
              <div className="text-xs uppercase tracking-widest font-mono font-bold mt-1 text-clash-gold flex items-center gap-1.5">
                {status === "FLYING" ? (
                  <span className="flex items-center gap-1.5 text-cyan-400 font-mono bg-cyan-950/60 px-3 py-1 rounded-full border border-cyan-500/40 shadow-[0_0_15px_rgba(56,189,248,0.3)]">
                    <span className="h-2 w-2 rounded-full bg-cyan-400 animate-ping" />
                    TARGET HORIZON: {selectedTarget.toFixed(2)}x
                  </span>
                ) : status === "FINISHED" ? (
                  <span className="text-red-400 font-mono bg-red-950/60 px-3 py-1 rounded-full border border-red-500/40">
                    CRASHED AT {multiplier.toFixed(2)}x
                  </span>
                ) : (
                  <span className="text-clash-gold font-mono bg-clash-dark/80 px-3 py-1 rounded-full border border-clash-border">
                    100% PARIMUTUEL ESCROW • READY
                  </span>
                )}
              </div>

              {lastWon !== null && status === "FINISHED" && (
                <div
                  className={`mt-4 flex items-center gap-2 rounded-2xl px-6 py-2.5 text-sm font-extrabold border shadow-2xl pointer-events-auto backdrop-blur-md ${
                    lastWon ? "bg-clash-green/20 border-clash-green text-clash-green shadow-[0_0_30px_rgba(0,231,1,0.3)]" : "bg-red-500/20 border-red-500 text-red-400 shadow-[0_0_30px_rgba(239,68,68,0.3)]"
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

          {/* Target Multiplier Horizon Selector (Minimum 2.00x - Eliminates "Too Easy" Low Horizons) */}
          <div className="mb-4">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-2">
                <label className="text-xs font-black uppercase tracking-wider text-clash-muted">
                  Select Multiplier Horizon:
                </label>
                <span className="text-[10px] font-mono font-bold text-emerald-400 bg-emerald-950/60 border border-emerald-500/40 px-2 py-0.5 rounded-full flex items-center gap-1">
                  <ShieldCheck className="h-3 w-3 text-emerald-400" />
                  <span>Min 2.00x (Fair 50/50 Parity)</span>
                </span>
              </div>
              <span className="text-[11px] text-clash-gold font-mono">
                Win Condition: OVER wins if rocket &ge; {selectedTarget.toFixed(2)}x
              </span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {[
                { t: 2.00, label: "50/50 Classic Duel", badge: "Double-Up" },
                { t: 3.00, label: "Triple Apogee", badge: "3x Return" },
                { t: 5.00, label: "Stratosphere", badge: "5x High-Yield" },
                { t: 10.00, label: "Moonshot Orbit", badge: "10x Longshot" },
              ].map(({ t, label, badge }) => (
                <button
                  key={t}
                  disabled={status === "FLYING"}
                  onClick={() => handleSelectTarget(t)}
                  className={`py-3 px-3 rounded-2xl text-xs font-mono font-black border transition-all flex flex-col items-center justify-center gap-1 ${
                    selectedTarget === t
                      ? "bg-clash-gold/25 border-clash-gold text-clash-gold shadow-[0_0_20px_rgba(245,158,11,0.3)] ring-1 ring-clash-gold"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90"
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-sm sm:text-base font-extrabold text-white">
                    <span>🎯</span>
                    <span>{t.toFixed(2)}x</span>
                  </div>
                  <div className="flex items-center gap-1 text-[10px] font-sans font-bold">
                    <span className="text-clash-muted">{label}</span>
                    <span className="text-clash-gold font-mono bg-clash-dark px-1.5 py-0.5 rounded border border-clash-border/60">
                      {badge}
                    </span>
                  </div>
                </button>
              ))}
            </div>

            {/* Custom Multiplier Horizon Input */}
            <div className="mt-2.5 flex items-center justify-between rounded-xl bg-clash-dark/60 border border-clash-border/60 px-3.5 py-2 text-xs">
              <span className="text-clash-muted text-[11px] font-semibold">
                Or Set Custom Horizon (&ge; 2.00x):
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  min="2.00"
                  max="100.00"
                  step="0.50"
                  value={selectedTarget}
                  disabled={status === "FLYING"}
                  onChange={(e) => {
                    const val = parseFloat(e.target.value);
                    if (!isNaN(val)) {
                      handleSelectTarget(val);
                    }
                  }}
                  className="w-20 rounded-lg bg-clash-card border border-clash-border px-2 py-1 text-xs font-mono font-bold text-clash-gold text-center focus:outline-none focus:border-clash-gold"
                />
                <span className="font-mono text-xs font-bold text-clash-muted">x</span>
              </div>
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
