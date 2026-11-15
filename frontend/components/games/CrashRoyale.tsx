"use client";

import React, { useState, useEffect, useRef } from "react";
import { Rocket, Trophy, Users, AlertTriangle, Sparkles, CheckCircle2 } from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";

interface CrashRoyaleProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (profit: number) => void;
  onDemoLoss: (wager: number) => void;
}

interface PlayerState {
  name: string;
  wager: number;
  cashedOutAt: number | null;
  crashed: boolean;
}

export function CrashRoyale({ mode, demoBalance, onDemoWin, onDemoLoss }: CrashRoyaleProps) {
  const [wager, setWager] = useState<number>(10);
  const [multiplier, setMultiplier] = useState<number>(1.0);
  const [gameState, setGameState] = useState<"Waiting" | "Flying" | "Crashed">("Waiting");
  const [userCashedOut, setUserCashedOut] = useState<number | null>(null);
  const [players, setPlayers] = useState<PlayerState[]>([
    { name: "You", wager: 10, cashedOutAt: null, crashed: false },
    { name: "@vikram_07", wager: 10, cashedOutAt: null, crashed: false },
    { name: "0x3a..9e", wager: 10, cashedOutAt: null, crashed: false },
    { name: "@rahul_delhi", wager: 10, cashedOutAt: null, crashed: false },
    { name: "0x8f..3b", wager: 10, cashedOutAt: null, crashed: false },
  ]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const crashPointRef = useRef<number>(2.5);

  const startRound = () => {
    if (mode === "demo" && demoBalance < wager) {
      alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
      return;
    }

    // Determine random crash point
    const r = Math.random();
    // 3% instant crash at 1.0x, otherwise exponential
    const crashAt = r < 0.03 ? 1.0 : Math.max(1.1, +(1 / (1 - r * 0.95)).toFixed(2));
    crashPointRef.current = crashAt;

    setMultiplier(1.0);
    setUserCashedOut(null);
    setGameState("Flying");

    setPlayers([
      { name: "You", wager, cashedOutAt: null, crashed: false },
      { name: "@vikram_07", wager, cashedOutAt: null, crashed: false },
      { name: "0x3a..9e", wager, cashedOutAt: null, crashed: false },
      { name: "@rahul_delhi", wager, cashedOutAt: null, crashed: false },
      { name: "0x8f..3b", wager, cashedOutAt: null, crashed: false },
    ]);

    sounds.playFlip();

    const startTime = Date.now();

    const tick = () => {
      const elapsed = (Date.now() - startTime) / 1000;
      // Exponential growth curve: 1.01 * e^(0.07 * t)
      const currentMult = +(1.0 + Math.pow(elapsed * 0.65, 1.8)).toFixed(2);

      if (currentMult >= crashPointRef.current) {
        setMultiplier(crashPointRef.current);
        setGameState("Crashed");
        sounds.hapticImpact();

        // Check if user won the battle royale (highest cash out before crash)
        setPlayers((prev) => {
          const finalPlayers = prev.map((p) => {
            if (!p.cashedOutAt) {
              return { ...p, crashed: true };
            }
            return p;
          });

          // Determine winner
          const successfulCashouts = finalPlayers.filter((p) => p.cashedOutAt !== null);
          if (successfulCashouts.length > 0) {
            successfulCashouts.sort((a, b) => (b.cashedOutAt || 0) - (a.cashedOutAt || 0));
            const winner = successfulCashouts[0];

            if (winner.name === "You") {
              const pot = wager * 5 * 0.95; // 5 players * wager minus 5% rake
              sounds.playWin();
              confetti({ particleCount: 100, spread: 80, origin: { y: 0.6 } });
              if (mode === "demo") onDemoWin(pot);
            } else {
              if (mode === "demo") onDemoLoss(wager);
            }
          } else {
            if (mode === "demo") onDemoLoss(wager);
          }

          return finalPlayers;
        });
        return;
      }

      setMultiplier(currentMult);

      // Simulate opponents cashing out at random reasonable multipliers
      setPlayers((prev) =>
        prev.map((p) => {
          if (p.name !== "You" && !p.cashedOutAt) {
            const chance = 0.02 * currentMult;
            if (Math.random() < chance && currentMult < crashPointRef.current) {
              return { ...p, cashedOutAt: currentMult };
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
    setUserCashedOut(multiplier);
    sounds.playWin();

    setPlayers((prev) =>
      prev.map((p) => (p.name === "You" ? { ...p, cashedOutAt: multiplier } : p))
    );
  };

  useEffect(() => {
    return () => {
      if (animationFrameRef.current) cancelAnimationFrame(animationFrameRef.current);
    };
  }, []);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Canvas Multiplier Display */}
      <div className="lg:col-span-8 flex flex-col gap-4">
        <div className="rounded-2xl border border-clash-border bg-clash-card p-6 shadow-xl relative overflow-hidden flex flex-col justify-between min-h-[360px]">
          {/* Top Status */}
          <div className="flex items-center justify-between border-b border-clash-border/60 pb-3">
            <div className="flex items-center gap-2">
              <Rocket className="h-5 w-5 text-clash-saffron" />
              <h2 className="text-lg font-extrabold text-white">Crash Royale (PvP Survival)</h2>
            </div>
            <div className="text-xs font-mono font-bold text-clash-green bg-clash-green/10 px-2.5 py-1 rounded-md border border-clash-green/30">
              Total Pot: {wager * 5} {mode === "demo" ? "DEMO" : "USDT"} (Winner takes 95%)
            </div>
          </div>

          {/* Central Multiplier Indicator */}
          <div className="my-auto text-center py-10">
            <div
              className={`text-6xl sm:text-7xl font-mono font-extrabold tracking-tighter select-none transition-colors ${
                gameState === "Crashed"
                  ? "text-red-500 animate-pulse-fast"
                  : gameState === "Flying"
                  ? "text-clash-green drop-shadow-[0_0_35px_rgba(0,231,1,0.5)]"
                  : "text-white"
              }`}
            >
              {multiplier.toFixed(2)}x
            </div>
            <p className="mt-2 text-xs uppercase tracking-widest text-clash-muted font-bold">
              {gameState === "Crashed"
                ? "💥 CRASHED! ROUND FINISHED"
                : gameState === "Flying"
                ? "🚀 ROCKET FLYING • SURVIVE HIGHEST TO TAKE POT"
                : "READY TO LAUNCH"}
            </p>

            {userCashedOut && (
              <div className="mt-3 inline-flex items-center gap-1.5 rounded-xl bg-clash-green/20 border border-clash-green/40 px-3.5 py-1 text-xs font-bold text-clash-green">
                <CheckCircle2 className="h-4 w-4" />
                <span>You Cashed Out at {userCashedOut.toFixed(2)}x! Awaiting Final Standings...</span>
              </div>
            )}
          </div>

          {/* Action Row */}
          <div className="flex flex-col sm:flex-row items-center gap-3 pt-4 border-t border-clash-border/60">
            <div className="flex items-center gap-2 w-full sm:w-auto">
              {[10, 25, 50].map((amt) => (
                <button
                  key={amt}
                  disabled={gameState === "Flying"}
                  onClick={() => setWager(amt)}
                  className={`flex-1 sm:flex-none px-4 py-2 rounded-lg text-xs font-mono font-bold border transition-all ${
                    wager === amt
                      ? "bg-clash-saffron/20 border-clash-saffron text-clash-saffron"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  {amt} {mode === "demo" ? "DEMO" : "$"}
                </button>
              ))}
            </div>

            {gameState === "Flying" ? (
              <button
                onClick={handleCashOut}
                disabled={userCashedOut !== null}
                className={`w-full flex-1 py-3.5 rounded-xl font-extrabold text-black transition-all ${
                  userCashedOut !== null
                    ? "bg-clash-muted opacity-50 cursor-not-allowed"
                    : "bg-clash-green hover:bg-clash-greenHover shadow-[0_0_25px_rgba(0,231,1,0.4)]"
                }`}
              >
                {userCashedOut !== null
                  ? `Cashed Out at ${userCashedOut.toFixed(2)}x`
                  : `CASH OUT NOW (${multiplier.toFixed(2)}x)`}
              </button>
            ) : (
              <button
                onClick={startRound}
                className="w-full flex-1 py-3.5 rounded-xl bg-clash-saffron hover:bg-clash-saffronHover text-white font-extrabold shadow-[0_0_25px_rgba(255,87,34,0.35)] transition-all flex items-center justify-center gap-2"
              >
                <Rocket className="h-4 w-4" />
                <span>Launch Survival Royale ({wager} {mode === "demo" ? "DEMO" : "USDT"})</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Right Column: 5-Player Leaderboard */}
      <div className="lg:col-span-4 flex flex-col gap-4">
        <div className="rounded-2xl border border-clash-border bg-clash-card p-5 shadow-xl flex-1">
          <div className="flex items-center gap-2 border-b border-clash-border/60 pb-3 mb-3">
            <Users className="h-4 w-4 text-clash-muted" />
            <h3 className="text-sm font-bold text-white">Royale Roster (5 Players)</h3>
          </div>

          <div className="flex flex-col gap-2.5">
            {players.map((p, idx) => (
              <div
                key={idx}
                className="flex items-center justify-between rounded-xl bg-clash-subtle border border-clash-border/70 p-3"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-mono font-bold text-clash-muted">#{idx + 1}</span>
                  <span className={`text-xs font-bold ${p.name === "You" ? "text-clash-green" : "text-white"}`}>
                    {p.name}
                  </span>
                </div>

                <div className="text-right">
                  {p.crashed ? (
                    <span className="text-[11px] font-bold text-red-500 uppercase">Crashed</span>
                  ) : p.cashedOutAt ? (
                    <span className="text-xs font-mono font-bold text-clash-green">
                      {p.cashedOutAt.toFixed(2)}x
                    </span>
                  ) : (
                    <span className="text-[11px] text-clash-muted italic">Flying...</span>
                  )}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-clash-border/50 bg-clash-dark/60 p-3 text-[11px] text-clash-muted">
            💡 <span className="font-semibold text-white">Royale Rule:</span> The player who cashes out at the highest multiplier before the rocket crashes takes the entire pot!
          </div>
        </div>
      </div>
    </div>
  );
}
