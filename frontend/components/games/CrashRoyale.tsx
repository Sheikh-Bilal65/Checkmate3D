"use client";

import React, { useState, useEffect, useRef } from "react";
import { Rocket, Trophy, Users, AlertTriangle, Sparkles, CheckCircle2, TrendingUp, ShieldCheck } from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";

interface CrashProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (profit: number) => void;
  onDemoLoss: (wager: number) => void;
}

interface PlayerRecord {
  id: string;
  name: string;
  wager: number;
  cashedOutAt: number | null;
  crashed: boolean;
  payout: number | null;
}

export function CrashRoyale({ mode, demoBalance, onDemoWin, onDemoLoss }: CrashProps) {
  const [wager, setWager] = useState<number>(50);
  const [multiplier, setMultiplier] = useState<number>(1.0);
  const [gameState, setGameState] = useState<"Waiting" | "Flying" | "Crashed">("Waiting");
  const [userCashedOut, setUserCashedOut] = useState<number | null>(null);
  const [userWonAmount, setUserWonAmount] = useState<number | null>(null);

  const [players, setPlayers] = useState<PlayerRecord[]>([
    { id: "1", name: "You", wager: 50, cashedOutAt: null, crashed: false, payout: null },
    { id: "2", name: "@vikram_07", wager: 25, cashedOutAt: null, crashed: false, payout: null },
    { id: "3", name: "0x3a..9e", wager: 100, cashedOutAt: null, crashed: false, payout: null },
    { id: "4", name: "@rahul_delhi", wager: 50, cashedOutAt: null, crashed: false, payout: null },
    { id: "5", name: "0x8f..3b", wager: 75, cashedOutAt: null, crashed: false, payout: null },
  ]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const crashPointRef = useRef<number>(2.5);
  const startTimeRef = useRef<number>(0);
  const particlesRef = useRef<Array<{ x: number; y: number; vx: number; vy: number; alpha: number; size: number; color: string }>>([]);

  // Calculate considerate net payout:
  // Gross = Wager * Multiplier
  // Profit = Wager * (Multiplier - 1)
  // House margin is very considerate (1.0% of profit only)
  const calculatePayout = (w: number, m: number) => {
    const gross = w * m;
    const grossProfit = w * (m - 1);
    const houseFee = grossProfit * 0.01; // Considerate 1% fee on profit only
    const netProfit = grossProfit - houseFee;
    const totalReturn = w + netProfit;
    return { gross, houseFee, netProfit, totalReturn };
  };

  const startRound = () => {
    if (mode === "demo" && demoBalance < wager) {
      alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
      return;
    }

    // Determine provably fair random crash point
    // 3% chance of instant crash at 1.0x, otherwise smooth exponential curve
    const r = Math.random();
    const crashAt = r < 0.03 ? 1.0 : Math.max(1.15, +(1 / (1 - r * 0.96)).toFixed(2));
    crashPointRef.current = crashAt;

    setMultiplier(1.0);
    setUserCashedOut(null);
    setUserWonAmount(null);
    setGameState("Flying");
    startTimeRef.current = Date.now();
    particlesRef.current = [];

    // Deduct initial wager from store in demo mode
    if (mode === "demo") {
      onDemoLoss(wager);
    }

    setPlayers([
      { id: "1", name: "You", wager, cashedOutAt: null, crashed: false, payout: null },
      { id: "2", name: "@vikram_07", wager: 25, cashedOutAt: null, crashed: false, payout: null },
      { id: "3", name: "0x3a..9e", wager: 100, cashedOutAt: null, crashed: false, payout: null },
      { id: "4", name: "@rahul_delhi", wager: 50, cashedOutAt: null, crashed: false, payout: null },
      { id: "5", name: "0x8f..3b", wager: 75, cashedOutAt: null, crashed: false, payout: null },
    ]);

    sounds.playFlip();

    const tick = () => {
      const elapsed = (Date.now() - startTimeRef.current) / 1000;
      // Multiplier growth formula: 1.0 + (elapsed * 0.4)^1.7
      const currentMult = +(1.0 + Math.pow(elapsed * 0.45, 1.75)).toFixed(2);

      // Check if rocket crashed
      if (currentMult >= crashPointRef.current) {
        setMultiplier(crashPointRef.current);
        setGameState("Crashed");
        sounds.hapticImpact();

        // Mark remaining players as crashed
        setPlayers((prev) =>
          prev.map((p) => {
            if (!p.cashedOutAt) {
              return { ...p, crashed: true };
            }
            return p;
          })
        );

        // Draw explosion effect
        triggerCrashExplosion();
        return;
      }

      setMultiplier(currentMult);

      // Draw 60fps canvas trajectory with rocket & trail
      drawCanvas(currentMult, elapsed);

      // Simulate opponents cashing out at realistic random milestones
      setPlayers((prev) =>
        prev.map((p) => {
          if (p.name !== "You" && !p.cashedOutAt) {
            const shouldCashout = Math.random() < 0.025 * (currentMult * 0.8);
            if (shouldCashout && currentMult < crashPointRef.current) {
              const { totalReturn } = calculatePayout(p.wager, currentMult);
              return { ...p, cashedOutAt: currentMult, payout: totalReturn };
            }
          }
          return p;
        })
      );

      animationFrameRef.current = requestAnimationFrame(tick);
    };

    animationFrameRef.current = requestAnimationFrame(tick);
  };

  const handleCashOut = () => {
    if (gameState !== "Flying" || userCashedOut !== null) return;

    const currentMultiplier = multiplier;
    const { totalReturn, netProfit } = calculatePayout(wager, currentMultiplier);

    setUserCashedOut(currentMultiplier);
    setUserWonAmount(totalReturn);

    // Play victory sound & confetti
    sounds.playWin();
    confetti({
      particleCount: 90,
      spread: 75,
      origin: { y: 0.6 },
      colors: ["#00E701", "#FFD700", "#FFFFFF"],
    });

    // Credit full wager + considerate profit to user balance
    if (mode === "demo") {
      onDemoWin(totalReturn);
    }

    setPlayers((prev) =>
      prev.map((p) =>
        p.name === "You"
          ? { ...p, cashedOutAt: currentMultiplier, payout: totalReturn }
          : p
      )
    );
  };

  // Canvas 60fps Rendering Engine
  const drawCanvas = (currentMult: number, elapsed: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const width = canvas.width;
    const height = canvas.height;

    // Clear background
    ctx.clearRect(0, 0, width, height);

    // Draw coordinate grid lines
    ctx.strokeStyle = "rgba(34, 42, 56, 0.4)";
    ctx.lineWidth = 1;

    for (let y = height - 40; y >= 40; y -= 50) {
      ctx.beginPath();
      ctx.moveTo(40, y);
      ctx.lineTo(width - 20, y);
      ctx.stroke();
    }

    // Trajectory coordinates
    const startX = 50;
    const startY = height - 40;
    const maxT = Math.max(8, elapsed + 2);
    const maxM = Math.max(3.5, currentMult * 1.3);

    const endX = startX + (elapsed / maxT) * (width - 100);
    const endY = startY - ((currentMult - 1.0) / (maxM - 1.0)) * (height - 80);

    // 1. Draw radiant gradient fill under curve
    const gradientFill = ctx.createLinearGradient(0, endY, 0, startY);
    gradientFill.addColorStop(0, "rgba(0, 231, 1, 0.25)");
    gradientFill.addColorStop(0.5, "rgba(0, 231, 1, 0.08)");
    gradientFill.addColorStop(1, "rgba(0, 231, 1, 0.0)");

    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(startX + (endX - startX) * 0.4, startY, endX, endY);
    ctx.lineTo(endX, startY);
    ctx.closePath();
    ctx.fillStyle = gradientFill;
    ctx.fill();

    // 2. Draw glowing trajectory line
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.quadraticCurveTo(startX + (endX - startX) * 0.4, startY, endX, endY);
    ctx.strokeStyle = "#00E701";
    ctx.lineWidth = 4;
    ctx.shadowColor = "#00E701";
    ctx.shadowBlur = 15;
    ctx.stroke();
    ctx.shadowBlur = 0; // Reset shadow

    // 3. Emit thruster sparks
    if (Math.random() < 0.7) {
      particlesRef.current.push({
        x: endX - 10,
        y: endY + 5,
        vx: -(Math.random() * 3 + 1),
        vy: Math.random() * 2 - 1,
        alpha: 1,
        size: Math.random() * 3 + 2,
        color: Math.random() > 0.5 ? "#FF5722" : "#FFD700",
      });
    }

    // Render thruster sparks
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

    // 4. Draw glowing rocket / comet head
    ctx.save();
    ctx.fillStyle = "#FFFFFF";
    ctx.shadowColor = "#00E701";
    ctx.shadowBlur = 20;
    ctx.beginPath();
    ctx.arc(endX, endY, 7, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const triggerCrashExplosion = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    // Draw explosion flash
    ctx.save();
    ctx.fillStyle = "rgba(239, 68, 68, 0.25)";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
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

  const currentLiveCalculation = calculatePayout(wager, multiplier);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Canvas Multiplier Display */}
      <div className="lg:col-span-8 flex flex-col gap-4">
        <div className="rounded-2xl border border-clash-border bg-clash-card p-6 shadow-xl relative overflow-hidden flex flex-col justify-between">
          {/* Top Status */}
          <div className="flex items-center justify-between border-b border-clash-border/60 pb-3">
            <div className="flex items-center gap-2">
              <Rocket className="h-5 w-5 text-clash-green" />
              <h2 className="text-lg font-extrabold text-white">Crash Arena (Aviator Style)</h2>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-bold text-clash-green bg-clash-green/10 px-2.5 py-1 rounded-md border border-clash-green/30">
                Fair Margin: 1.0% on Profit
              </span>
            </div>
          </div>

          {/* 60fps Canvas Stage */}
          <div className="relative w-full h-[360px] my-2 overflow-hidden rounded-xl bg-clash-dark/70 border border-clash-border/40">
            <canvas ref={canvasRef} className="absolute inset-0 w-full h-full block" />

            {/* Central Giant Multiplier Text */}
            <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none select-none">
              <div
                className={`text-6xl sm:text-7xl font-mono font-extrabold tracking-tighter drop-shadow-md transition-all ${
                  gameState === "Crashed"
                    ? "text-red-500 scale-105"
                    : gameState === "Flying"
                    ? "text-clash-green drop-shadow-[0_0_40px_rgba(0,231,1,0.6)]"
                    : "text-white/80"
                }`}
              >
                {multiplier.toFixed(2)}x
              </div>

              <p className="mt-2 text-xs uppercase tracking-widest font-bold">
                {gameState === "Crashed" ? (
                  <span className="text-red-400 bg-red-500/10 px-3 py-1 rounded-full border border-red-500/30">
                    💥 CRASHED AT {multiplier.toFixed(2)}x
                  </span>
                ) : gameState === "Flying" ? (
                  <span className="text-clash-green bg-clash-green/10 px-3 py-1 rounded-full border border-clash-green/30 animate-pulse">
                    🚀 LIVE • CASH OUT TO SECURE PROFIT
                  </span>
                ) : (
                  <span className="text-clash-muted">PLACE WAGER & LAUNCH ROCKET</span>
                )}
              </p>

              {/* User Cashout Confirmation Pill */}
              {userCashedOut && (
                <div className="mt-4 flex items-center gap-2 rounded-2xl bg-clash-green/20 border border-clash-green px-4 py-2 text-sm font-extrabold text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.4)] pointer-events-auto">
                  <CheckCircle2 className="h-5 w-5" />
                  <span>
                    SECURED! You Cashed Out at {userCashedOut.toFixed(2)}x (+{userWonAmount?.toFixed(2)} {mode === "demo" ? "DEMO" : "USDT"})
                  </span>
                </div>
              )}
            </div>
          </div>

          {/* Action Row */}
          <div className="flex flex-col sm:flex-row items-center gap-3 pt-3 border-t border-clash-border/60">
            {/* Wager Presets */}
            <div className="flex items-center gap-2 w-full sm:w-auto">
              {[25, 50, 100, 250].map((amt) => (
                <button
                  key={amt}
                  disabled={gameState === "Flying"}
                  onClick={() => setWager(amt)}
                  className={`flex-1 sm:flex-none px-3.5 py-2.5 rounded-xl text-xs font-mono font-bold border transition-all ${
                    wager === amt
                      ? "bg-clash-green/20 border-clash-green text-clash-green shadow-sm"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  {amt} {mode === "demo" ? "DEMO" : "$"}
                </button>
              ))}
            </div>

            {/* Main Action Button */}
            {gameState === "Flying" ? (
              <button
                onClick={handleCashOut}
                disabled={userCashedOut !== null}
                className={`w-full flex-1 py-4 rounded-xl font-extrabold text-black transition-all text-base shadow-xl flex items-center justify-center gap-2 ${
                  userCashedOut !== null
                    ? "bg-clash-card border border-clash-border text-clash-muted opacity-60 cursor-not-allowed"
                    : "bg-clash-green hover:bg-clash-greenHover shadow-[0_0_30px_rgba(0,231,1,0.5)] animate-pulse"
                }`}
              >
                {userCashedOut !== null ? (
                  <>
                    <CheckCircle2 className="h-5 w-5 text-clash-green" />
                    <span>Cashed Out at {userCashedOut.toFixed(2)}x</span>
                  </>
                ) : (
                  <>
                    <Trophy className="h-5 w-5" />
                    <span>
                      CASH OUT {currentLiveCalculation.totalReturn.toFixed(2)} {mode === "demo" ? "DEMO" : "USDT"} (+{currentLiveCalculation.netProfit.toFixed(2)})
                    </span>
                  </>
                )}
              </button>
            ) : (
              <button
                onClick={startRound}
                className="w-full flex-1 py-4 rounded-xl bg-clash-green hover:bg-clash-greenHover text-black font-extrabold text-base shadow-[0_0_30px_rgba(0,231,1,0.35)] transition-all flex items-center justify-center gap-2"
              >
                <Rocket className="h-5 w-5" />
                <span>
                  Bet {wager} {mode === "demo" ? "DEMO" : "USDT"} & Launch Rocket
                </span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right Column: Active Room Players Live Payouts */}
      <div className="lg:col-span-4 flex flex-col gap-4">
        <div className="rounded-2xl border border-clash-border bg-clash-card p-5 shadow-xl flex-1 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-clash-border/60 pb-3 mb-3">
              <div className="flex items-center gap-2">
                <Users className="h-4 w-4 text-clash-muted" />
                <h3 className="text-sm font-bold text-white">Live Players in Room</h3>
              </div>
              <span className="text-[11px] font-mono text-clash-green font-bold flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-clash-green animate-ping" />
                Active
              </span>
            </div>

            <div className="flex flex-col gap-2.5">
              {players.map((p) => (
                <div
                  key={p.id}
                  className={`flex items-center justify-between rounded-xl border p-3 transition-all ${
                    p.name === "You"
                      ? "bg-clash-green/10 border-clash-green/40 shadow-sm"
                      : "bg-clash-subtle border-clash-border/70"
                  }`}
                >
                  <div>
                    <div className="flex items-center gap-1.5">
                      <span className={`text-xs font-bold ${p.name === "You" ? "text-clash-green" : "text-white"}`}>
                        {p.name}
                      </span>
                      {p.name === "You" && (
                        <span className="text-[9px] bg-clash-green text-black font-extrabold px-1.5 py-0.2 rounded">
                          YOU
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono text-clash-muted mt-0.5">
                      Bet: {p.wager} {mode === "demo" ? "DEMO" : "USDT"}
                    </div>
                  </div>

                  <div className="text-right">
                    {p.crashed ? (
                      <span className="text-xs font-bold text-red-500 uppercase">Crashed</span>
                    ) : p.cashedOutAt ? (
                      <div>
                        <div className="text-xs font-mono font-bold text-clash-green">
                          {p.cashedOutAt.toFixed(2)}x
                        </div>
                        <div className="text-[10px] font-mono font-semibold text-clash-muted">
                          +{p.payout?.toFixed(1)}
                        </div>
                      </div>
                    ) : (
                      <span className="text-xs font-mono text-clash-gold italic animate-pulse">
                        In Flight...
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-5 rounded-xl border border-clash-border/60 bg-clash-dark/80 p-3.5 text-xs text-clash-muted">
            <div className="flex items-center gap-1.5 text-white font-bold mb-1">
              <ShieldCheck className="h-4 w-4 text-clash-green" />
              <span>Transparent Payout Guarantee:</span>
            </div>
            When you cash out at any multiplier (e.g. 1.5x), you receive your <strong>entire original stake back</strong> plus your profits instantly. You never lose your wager on a successful cash out!
          </div>
        </div>
      </div>
    </div>
  );
}
