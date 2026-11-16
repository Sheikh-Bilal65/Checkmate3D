"use client";

import React, { useState, useEffect, useRef } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Rocket, Swords, CheckCircle2, AlertCircle, ArrowUpRight, ShieldCheck, Flame, Loader2, Target, Crosshair, Users, Info } from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { useCreateDuelContract, useJoinDuelContract, generateCommitment } from "@/lib/contracts/hooks";

interface TargetCrashProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (profit: number) => void;
  onDemoLoss: (wager: number) => void;
}

interface OpenCrashDuel {
  id: string;
  creator: string;
  wager: number;
  target: number;
  choice: "OVER" | "UNDER";
  timestamp: string;
}

const INITIAL_CRASH_DUELS: OpenCrashDuel[] = [
  { id: "cduel-1", creator: "@vikram_07", wager: 25, target: 1.50, choice: "OVER", timestamp: "Just now" },
  { id: "cduel-2", creator: "0x8f..3b", wager: 50, target: 2.00, choice: "UNDER", timestamp: "1m ago" },
  { id: "cduel-3", creator: "@crypto_sam", wager: 100, target: 2.00, choice: "OVER", timestamp: "2m ago" },
  { id: "cduel-4", creator: "0x3a..9e", wager: 50, target: 3.00, choice: "OVER", timestamp: "3m ago" },
];

export function TargetCrashArena({ mode, demoBalance, onDemoWin, onDemoLoss }: TargetCrashProps) {
  const { isConnected } = useAccount();
  const { createDuel, isPending: isCreating, isConfirming: isCreatingConfirming } = useCreateDuelContract();
  const { joinDuel, isPending: isJoining, isConfirming: isJoiningConfirming } = useJoinDuelContract();

  const [selectedTarget, setSelectedTarget] = useState<number>(1.50);
  const [selectedChoice, setSelectedChoice] = useState<"OVER" | "UNDER">("OVER");
  const [selectedWager, setSelectedWager] = useState<number>(50);

  const [gameState, setGameState] = useState<"Waiting" | "Flying" | "Finished">("Waiting");
  const [multiplier, setMultiplier] = useState<number>(1.0);
  const [crashPoint, setCrashPoint] = useState<number | null>(null);
  const [lastWon, setLastWon] = useState<boolean | null>(null);
  const [openDuels, setOpenDuels] = useState<OpenCrashDuel[]>(INITIAL_CRASH_DUELS);
  const [activeChallenger, setActiveChallenger] = useState<string | null>(null);
  const [onChainStatus, setOnChainStatus] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const startTimeRef = useRef<number>(0);
  const particlesRef = useRef<Array<{ x: number; y: number; vx: number; vy: number; alpha: number; size: number; color: string }>>([]);

  // Payout calculation: 100% P2P. Total pot = 2 * wager.
  // 5% platform fee deducted; Winner gets 95% = 1.90x total return.
  const winPayout = +(selectedWager * 1.90).toFixed(2);
  const netProfit = +(winPayout - selectedWager).toFixed(2);

  // 1. Post Challenge to Lobby (Creates open challenge, waiting for an opponent)
  const handlePostChallenge = () => {
    if (mode === "demo" && demoBalance < selectedWager) {
      alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
      return;
    }

    const newChallenge: OpenCrashDuel = {
      id: `cduel-${Date.now()}`,
      creator: mode === "demo" ? "You" : "0xYou",
      wager: selectedWager,
      target: selectedTarget,
      choice: selectedChoice,
      timestamp: "Just now",
    };

    setOpenDuels((prev) => [newChallenge, ...prev]);
    alert(`✅ Challenge posted to the Lobby! It is waiting for an opponent who takes ${selectedChoice === "OVER" ? "UNDER" : "OVER"} ${selectedTarget}x. (The house never risks capital).`);
  };

  // 2. Instant Match: Pairs with an opponent taking the opposite side
  const handleLaunchInstantMatch = async () => {
    // 1. Demo Mode
    if (mode === "demo") {
      if (demoBalance < selectedWager) {
        alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
        return;
      }

      onDemoLoss(selectedWager);

      // Opponent is matched on the OPPOSITE side
      const opponentName = selectedChoice === "OVER" ? "@bear_trader (chose UNDER)" : "@bull_degen (chose OVER)";
      setActiveChallenger(opponentName);

      // Generate random crash point
      const r = Math.random();
      const generatedCrash = r < 0.04 ? 1.0 : Math.max(1.1, +(1 / (1 - r * 0.96)).toFixed(2));

      runRocketFlight(generatedCrash);
      return;
    }

    // 2. Real Mode (On-chain)
    if (!isConnected) {
      alert("Please connect your Web3 wallet first to create on-chain duels.");
      return;
    }

    try {
      setOnChainStatus("Generating commitment...");
      const { secretSeed, salt, commitmentHash } = generateCommitment();
      const wagerEth = (selectedWager * 0.0005).toFixed(4);

      setOnChainStatus("Requesting wallet signature...");
      const tx = await createDuel(
        wagerEth,
        3, // TargetCrash
        selectedChoice === "OVER" ? 0 : 1,
        commitmentHash
      );

      setOnChainStatus(`Duel created on-chain! Tx: ${tx.slice(0, 10)}... Awaiting challenger.`);
    } catch (err: any) {
      console.error("On-chain duel error:", err);
      setOnChainStatus(`Error: ${err?.shortMessage || err?.message || "Transaction rejected"}`);
    }
  };

  const handleAcceptDuel = (duel: OpenCrashDuel) => {
    if (mode === "demo") {
      if (demoBalance < duel.wager) {
        alert("Insufficient Demo Coins to match this duel!");
        return;
      }

      onDemoLoss(duel.wager);
      setSelectedWager(duel.wager);
      setSelectedTarget(duel.target);

      // Challenger takes opposing side
      const opposingChoice = duel.choice === "OVER" ? "UNDER" : "OVER";
      setSelectedChoice(opposingChoice);
      setActiveChallenger(`${duel.creator} (chose ${duel.choice})`);

      setOpenDuels((prev) => prev.filter((d) => d.id !== duel.id));

      const r = Math.random();
      const generatedCrash = r < 0.04 ? 1.0 : Math.max(1.1, +(1 / (1 - r * 0.96)).toFixed(2));

      runRocketFlight(generatedCrash, opposingChoice, duel.target, duel.wager);
      return;
    }

    if (!isConnected) {
      alert("Please connect your Web3 wallet to accept on-chain duels.");
      return;
    }
  };

  const runRocketFlight = (
    finalCrash: number,
    choice: "OVER" | "UNDER" = selectedChoice,
    target: number = selectedTarget,
    currentWager: number = selectedWager
  ) => {
    setGameState("Flying");
    setMultiplier(1.0);
    setCrashPoint(finalCrash);
    setLastWon(null);
    startTimeRef.current = Date.now();
    particlesRef.current = [];

    sounds.playFlip();

    const tick = () => {
      const elapsed = (Date.now() - startTimeRef.current) / 1000;
      const currentMult = +(1.0 + Math.pow(elapsed * 0.5, 1.8)).toFixed(2);

      if (currentMult >= finalCrash) {
        setMultiplier(finalCrash);
        setGameState("Finished");
        sounds.hapticImpact();

        // Determine P2P Winner:
        // OVER wins if rocket survived to or beyond target
        // UNDER wins if rocket crashed before target
        const didCrossTarget = finalCrash >= target;
        const isWin = (choice === "OVER" && didCrossTarget) || (choice === "UNDER" && !didCrossTarget);

        setLastWon(isWin);

        if (isWin) {
          const payout = +(currentWager * 1.90).toFixed(2);
          sounds.playWin();
          confetti({
            particleCount: 90,
            spread: 75,
            origin: { y: 0.6 },
            colors: ["#00E701", "#FFD700", "#FFFFFF"],
          });
          if (mode === "demo") {
            onDemoWin(payout);
          }
        }

        drawCanvas(finalCrash, elapsed, target, true);
        return;
      }

      setMultiplier(currentMult);
      drawCanvas(currentMult, elapsed, target, false);

      animationFrameRef.current = requestAnimationFrame(tick);
    };

    animationFrameRef.current = requestAnimationFrame(tick);
  };

  // 60fps Canvas Drawing with Target Horizon
  const drawCanvas = (currentMult: number, elapsed: number, target: number, isCrashed: boolean) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    ctx.clearRect(0, 0, width, height);

    const startX = 50;
    const startY = height - 40;
    const maxT = Math.max(7, elapsed + 2);
    const maxM = Math.max(target * 1.5, currentMult * 1.25);

    // Target Line Y-coordinate
    const targetY = startY - ((target - 1.0) / (maxM - 1.0)) * (height - 80);

    // 1. Draw Target Line
    ctx.save();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = currentMult >= target ? "rgba(0, 231, 1, 0.8)" : "rgba(255, 215, 0, 0.6)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(startX, targetY);
    ctx.lineTo(width - 20, targetY);
    ctx.stroke();

    // Target Label
    ctx.fillStyle = currentMult >= target ? "#00E701" : "#FFD700";
    ctx.font = "bold 11px JetBrains Mono, monospace";
    ctx.fillText(`TARGET: ${target.toFixed(2)}x`, width - 110, targetY - 6);
    ctx.restore();

    // 2. Trajectory Coordinates
    const endX = startX + (elapsed / maxT) * (width - 100);
    const endY = startY - ((currentMult - 1.0) / (maxM - 1.0)) * (height - 80);

    // Fill under curve
    const gradientFill = ctx.createLinearGradient(0, endY, 0, startY);
    gradientFill.addColorStop(0, currentMult >= target ? "rgba(0, 231, 1, 0.25)" : "rgba(255, 87, 34, 0.2)");
    gradientFill.addColorStop(1, "rgba(0, 0, 0, 0)");

    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(startX + (endX - startX) * 0.4, startY, endX, endY);
    ctx.lineTo(endX, startY);
    ctx.closePath();
    ctx.fillStyle = gradientFill;
    ctx.fill();

    // Stroke Trajectory Line
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(startX + (endX - startX) * 0.4, startY, endX, endY);
    ctx.strokeStyle = isCrashed ? "#EF4444" : currentMult >= target ? "#00E701" : "#FF5722";
    ctx.lineWidth = 4;
    ctx.shadowColor = ctx.strokeStyle;
    ctx.shadowBlur = 15;
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Thruster Sparks
    if (!isCrashed && Math.random() < 0.7) {
      particlesRef.current.push({
        x: endX - 8,
        y: endY + 4,
        vx: -(Math.random() * 3 + 1),
        vy: Math.random() * 2 - 1,
        alpha: 1,
        size: Math.random() * 3 + 2,
        color: Math.random() > 0.5 ? "#FF5722" : "#FFD700",
      });
    }

    for (let i = particlesRef.current.length - 1; i >= 0; i--) {
      const p = particlesRef.current[i];
      p.x += p.vx;
      p.y += p.vy;
      p.alpha -= 0.04;

      if (p.alpha <= 0) {
        particlesRef.current.splice(i, 1);
        continue;
      }

      ctx.save();
      ctx.globalAlpha = p.alpha;
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // Glowing Rocket Head
    ctx.save();
    ctx.fillStyle = "#FFFFFF";
    ctx.shadowColor = isCrashed ? "#EF4444" : "#00E701";
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.arc(endX, endY, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas) {
      canvas.width = canvas.parentElement?.clientWidth || 700;
      canvas.height = 360;
    }

    return () => {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, []);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: Target Crash Arena */}
      <div className="lg:col-span-8 flex flex-col gap-4">
        <div className="rounded-3xl border border-clash-border bg-clash-card p-6 sm:p-8 shadow-2xl relative overflow-hidden flex flex-col justify-between">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-clash-border/60 pb-3">
            <div className="flex items-center gap-2">
              <Crosshair className="h-6 w-6 text-clash-saffron" />
              <div>
                <h2 className="text-xl font-extrabold text-white">P2P Target Crash (Over vs Under)</h2>
                <p className="text-xs text-clash-muted">100% Peer-to-Peer • Strict Order Matching • $0 House Risk</p>
              </div>
            </div>
            <span className="rounded-lg bg-clash-green/10 border border-clash-green/30 px-3 py-1 text-xs font-mono font-bold text-clash-green">
              Winner Takes 1.90x
            </span>
          </div>

          {/* Active Opponent Matching Status */}
          {activeChallenger && gameState === "Flying" && (
            <div className="mt-3 flex items-center justify-between bg-clash-subtle border border-clash-border/80 px-4 py-2 rounded-xl text-xs">
              <span className="text-clash-muted">You: <strong className="text-clash-green">{selectedChoice} {selectedTarget}x</strong></span>
              <span className="text-clash-saffron font-bold animate-pulse">⚔️ MATCHED AGAINST</span>
              <span className="text-white font-mono font-bold">{activeChallenger}</span>
            </div>
          )}

          {/* Canvas Stage */}
          <div className="relative w-full h-[360px] my-3 overflow-hidden rounded-2xl bg-clash-dark/80 border border-clash-border/40">
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />

            {/* Central Live Multiplier */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none">
              <div
                className={`text-6xl sm:text-7xl font-mono font-extrabold tracking-tighter drop-shadow-md transition-all ${
                  gameState === "Finished"
                    ? crashPoint && crashPoint >= selectedTarget
                      ? "text-clash-green scale-105"
                      : "text-red-500 scale-105"
                    : gameState === "Flying"
                    ? multiplier >= selectedTarget
                      ? "text-clash-green drop-shadow-[0_0_40px_rgba(0,231,1,0.6)]"
                      : "text-clash-saffron drop-shadow-[0_0_35px_rgba(255,87,34,0.5)]"
                    : "text-white/80"
                }`}
              >
                {multiplier.toFixed(2)}x
              </div>

              <div className="mt-2 text-xs uppercase tracking-widest font-bold">
                {gameState === "Finished" ? (
                  <span
                    className={`px-3.5 py-1 rounded-full border ${
                      crashPoint && crashPoint >= selectedTarget
                        ? "text-clash-green bg-clash-green/10 border-clash-green/30"
                        : "text-red-400 bg-red-500/10 border-red-500/30"
                    }`}
                  >
                    CRASHED AT {multiplier.toFixed(2)}x • {crashPoint && crashPoint >= selectedTarget ? "OVER WON" : "UNDER WON"}
                  </span>
                ) : gameState === "Flying" ? (
                  <span className="text-clash-gold bg-clash-gold/10 px-3 py-1 rounded-full border border-clash-gold/30 animate-pulse">
                    🚀 APPROACHING TARGET {selectedTarget.toFixed(2)}x...
                  </span>
                ) : (
                  <span className="text-clash-muted">PICK TARGET & OVER/UNDER TO DUEL</span>
                )}
              </div>

              {/* Status Outcome Banner */}
              {lastWon !== null && gameState === "Finished" && (
                <div
                  className={`mt-4 flex items-center gap-2 rounded-2xl px-5 py-2.5 text-sm font-extrabold border shadow-lg pointer-events-auto animate-in zoom-in-95 ${
                    lastWon
                      ? "bg-clash-green/20 border-clash-green text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.3)]"
                      : "bg-red-500/20 border-red-500 text-red-400"
                  }`}
                >
                  {lastWon ? (
                    <>
                      <CheckCircle2 className="h-5 w-5" />
                      <span>
                        YOU WON! Payout: +{winPayout} {mode === "demo" ? "DEMO" : "USDT"} (+{netProfit} profit funded by opponent)
                      </span>
                    </>
                  ) : (
                    <>
                      <AlertCircle className="h-5 w-5" />
                      <span>OPPONENT WON! -{selectedWager} {mode === "demo" ? "DEMO" : "USDT"}</span>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Target Selector Buttons */}
          <div className="mb-4">
            <label className="text-xs font-semibold uppercase tracking-wider text-clash-muted block mb-2">
              1. Choose Multiplier Target
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[1.50, 2.00, 3.00, 5.00].map((t) => (
                <button
                  key={t}
                  disabled={gameState === "Flying"}
                  onClick={() => setSelectedTarget(t)}
                  className={`py-3 rounded-2xl text-xs font-mono font-bold border transition-all ${
                    selectedTarget === t
                      ? "bg-clash-gold/20 border-clash-gold text-clash-gold shadow-md"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  🎯 {t.toFixed(2)}x
                </button>
              ))}
            </div>
          </div>

          {/* Over vs Under Selector */}
          <div className="grid grid-cols-2 gap-3 mb-4">
            <button
              disabled={gameState === "Flying"}
              onClick={() => setSelectedChoice("OVER")}
              className={`flex items-center justify-center gap-2 rounded-2xl py-3.5 font-bold transition-all border ${
                selectedChoice === "OVER"
                  ? "bg-clash-green/20 border-clash-green text-clash-green shadow-[0_0_20px_rgba(0,231,1,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              🚀 OVER {selectedTarget.toFixed(2)}x (Survives)
            </button>
            <button
              disabled={gameState === "Flying"}
              onClick={() => setSelectedChoice("UNDER")}
              className={`flex items-center justify-center gap-2 rounded-2xl py-3.5 font-bold transition-all border ${
                selectedChoice === "UNDER"
                  ? "bg-clash-saffron/20 border-clash-saffron text-clash-saffron shadow-[0_0_20px_rgba(255,87,34,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              💥 UNDER {selectedTarget.toFixed(2)}x (Crashes Early)
            </button>
          </div>

          {/* Wager & Launch */}
          <div className="flex flex-col sm:flex-row items-center gap-3 pt-3 border-t border-clash-border/60">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              {[25, 50, 100, 250].map((amt) => (
                <button
                  key={amt}
                  disabled={gameState === "Flying"}
                  onClick={() => setSelectedWager(amt)}
                  className={`flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl text-xs font-mono font-bold border transition-all ${
                    selectedWager === amt
                      ? "bg-clash-green/20 border-clash-green text-clash-green shadow-sm"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  {amt} {mode === "demo" ? "DEMO" : "$"}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 w-full sm:flex-1">
              <button
                onClick={handleLaunchInstantMatch}
                disabled={gameState === "Flying" || (mode === "real" && !isConnected)}
                className={`flex-1 py-4 rounded-2xl font-extrabold text-black transition-all text-sm shadow-xl flex items-center justify-center gap-1.5 ${
                  gameState === "Flying" || (mode === "real" && !isConnected)
                    ? "bg-clash-muted cursor-not-allowed opacity-60"
                    : "bg-clash-green hover:bg-clash-greenHover shadow-[0_0_30px_rgba(0,231,1,0.4)]"
                }`}
              >
                <Swords className="h-4 w-4" />
                <span>Instant Match ({selectedWager} {mode === "demo" ? "DEMO" : "$"})</span>
              </button>

              <button
                onClick={handlePostChallenge}
                disabled={gameState === "Flying"}
                title="Post to open lobby and wait for another player"
                className="px-4 py-4 rounded-2xl border border-clash-border bg-clash-subtle text-clash-muted hover:text-white hover:border-clash-green/40 transition-all text-xs font-bold shrink-0"
              >
                Post Challenge
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Right Column: Open Target Challenges */}
      <div className="lg:col-span-4 flex flex-col gap-4">
        <div className="rounded-3xl border border-clash-border bg-clash-card p-6 shadow-xl flex-1 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-clash-border/60 pb-4 mb-4">
              <div className="flex items-center gap-2">
                <Swords className="h-5 w-5 text-clash-saffron" />
                <h3 className="text-md font-extrabold text-white">Live Open Duels</h3>
              </div>
              <span className="flex h-2.5 w-2.5 rounded-full bg-clash-green animate-ping" />
            </div>

            <div className="flex flex-col gap-3">
              {openDuels.map((duel) => (
                <div
                  key={duel.id}
                  className="flex items-center justify-between rounded-2xl bg-clash-subtle border border-clash-border/70 p-3.5 hover:border-clash-green/40 transition-all"
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className="font-mono text-xs font-bold text-white">{duel.creator}</span>
                      <span className="text-[10px] rounded-md bg-clash-dark px-2 py-0.5 text-clash-gold border border-clash-border">
                        {duel.choice} {duel.target.toFixed(2)}x
                      </span>
                    </div>
                    <div className="text-xs font-mono font-bold text-clash-green mt-1">
                      Stake: {duel.wager} {mode === "demo" ? "DEMO" : "USDT"} (Win {(duel.wager * 1.90).toFixed(1)})
                    </div>
                  </div>

                  <button
                    onClick={() => handleAcceptDuel(duel)}
                    disabled={gameState === "Flying"}
                    className="rounded-xl bg-clash-green/15 border border-clash-green/40 px-3.5 py-2 text-xs font-bold text-clash-green hover:bg-clash-green hover:text-black transition-all flex items-center gap-1 shadow-sm"
                  >
                    <span>Match</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-clash-border/60 bg-clash-dark/80 p-4 text-xs text-clash-muted">
            <div className="flex items-center gap-1.5 text-white font-bold mb-1">
              <ShieldCheck className="h-4 w-4 text-clash-green" />
              <span>Zero-House-Risk Invariant:</span>
            </div>
            If 100 people choose <strong>OVER</strong> and nobody chooses <strong>UNDER</strong>, the house <strong>never takes the loss</strong>. Those bets wait in the lobby as open challenges. Games only execute when opposing players match. House loss = <strong>$0.00</strong>.
          </div>
        </div>
      </div>
    </div>
  );
}
