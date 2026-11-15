"use client";

import React, { useState } from "react";
import { Trophy, Clock, CheckCircle2, ChevronRight, ShieldCheck, Flame } from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";

interface CricketPoolProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (profit: number) => void;
  onDemoLoss: (wager: number) => void;
}

interface MatchPool {
  id: string;
  tournament: string;
  teamA: string;
  teamB: string;
  poolA: number;
  poolB: number;
  lockTime: string;
  isLive: boolean;
}

const INITIAL_MATCHES: MatchPool[] = [
  {
    id: "match-1",
    tournament: "ICC T20 Championship",
    teamA: "India 🇮🇳",
    teamB: "Australia 🇦🇺",
    poolA: 8400,
    poolB: 4200,
    lockTime: "Today at 7:30 PM",
    isLive: true,
  },
  {
    id: "match-2",
    tournament: "IPL Premier League",
    teamA: "Chennai Super Kings 🦁",
    teamB: "Mumbai Indians 🔵",
    poolA: 12500,
    poolB: 11000,
    lockTime: "Tomorrow at 7:30 PM",
    isLive: false,
  },
  {
    id: "match-3",
    tournament: "Over 16 Micro-Predictor",
    teamA: "Over 9.5 Runs (YES)",
    teamB: "Under 9.5 Runs (NO)",
    poolA: 1850,
    poolB: 1400,
    lockTime: "Ends in 4 mins",
    isLive: true,
  },
];

export function CricketPool({ mode, demoBalance, onDemoWin, onDemoLoss }: CricketPoolProps) {
  const [matches, setMatches] = useState<MatchPool[]>(INITIAL_MATCHES);
  const [selectedMatch, setSelectedMatch] = useState<MatchPool>(INITIAL_MATCHES[0]);
  const [selectedOption, setSelectedOption] = useState<0 | 1>(0);
  const [wager, setWager] = useState<number>(25);
  const [betPlaced, setBetPlaced] = useState<boolean>(false);

  const totalPool = selectedMatch.poolA + selectedMatch.poolB;
  const impliedOddsA = (totalPool / Math.max(1, selectedMatch.poolA)).toFixed(2);
  const impliedOddsB = (totalPool / Math.max(1, selectedMatch.poolB)).toFixed(2);

  const handlePlaceBet = () => {
    if (mode === "demo" && demoBalance < wager) {
      alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
      return;
    }

    setBetPlaced(true);
    sounds.playFlip();

    // In demo mode, update the pool visually
    setMatches((prev) =>
      prev.map((m) => {
        if (m.id === selectedMatch.id) {
          return {
            ...m,
            poolA: selectedOption === 0 ? m.poolA + wager : m.poolA,
            poolB: selectedOption === 1 ? m.poolB + wager : m.poolB,
          };
        }
        return m;
      })
    );

    setTimeout(() => {
      setBetPlaced(false);
      sounds.playWin();
      confetti({ particleCount: 70, spread: 60, origin: { y: 0.6 } });
      alert(`✅ Bet of ${wager} ${mode === "demo" ? "DEMO" : "USDT"} successfully placed on ${selectedOption === 0 ? selectedMatch.teamA : selectedMatch.teamB}!`);
    }, 1200);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Match selector */}
      <div className="lg:col-span-5 flex flex-col gap-3">
        <h3 className="text-sm font-extrabold uppercase tracking-wider text-clash-muted mb-1">
          Select Live Cricket Pool
        </h3>
        {matches.map((m) => (
          <div
            key={m.id}
            onClick={() => setSelectedMatch(m)}
            className={`cursor-pointer rounded-2xl border p-4 transition-all ${
              selectedMatch.id === m.id
                ? "bg-clash-card border-clash-saffron shadow-[0_0_20px_rgba(255,87,34,0.15)]"
                : "bg-clash-card/60 border-clash-border hover:border-clash-border/80"
            }`}
          >
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-semibold text-clash-muted">{m.tournament}</span>
              {m.isLive && (
                <span className="flex items-center gap-1 font-bold text-clash-saffron uppercase text-[10px]">
                  <span className="h-1.5 w-1.5 rounded-full bg-clash-saffron animate-ping" />
                  Live Pool
                </span>
              )}
            </div>

            <div className="flex items-center justify-between font-extrabold text-sm text-white">
              <span>{m.teamA}</span>
              <span className="text-xs font-mono text-clash-muted">VS</span>
              <span>{m.teamB}</span>
            </div>

            <div className="mt-3 flex items-center justify-between text-xs pt-2 border-t border-clash-border/40">
              <span className="font-mono text-clash-green font-bold">
                Pot: ${(m.poolA + m.poolB).toLocaleString()} {mode === "demo" ? "DEMO" : "USDT"}
              </span>
              <span className="text-clash-muted flex items-center gap-1 text-[11px]">
                <Clock className="h-3 w-3" />
                {m.lockTime}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Right: Betting Box */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        <div className="rounded-2xl border border-clash-border bg-clash-card p-6 shadow-xl">
          <div className="flex items-center justify-between border-b border-clash-border/60 pb-3 mb-5">
            <div>
              <span className="text-xs uppercase tracking-wider text-clash-saffron font-bold">
                {selectedMatch.tournament}
              </span>
              <h2 className="text-xl font-extrabold text-white mt-0.5">
                {selectedMatch.teamA} vs {selectedMatch.teamB}
              </h2>
            </div>
            <span className="rounded-md bg-clash-card px-2.5 py-1 text-xs font-mono font-bold text-clash-muted border border-clash-border">
              Pari-mutuel Escrow
            </span>
          </div>

          {/* Option Selector */}
          <div className="grid grid-cols-2 gap-4 mb-6">
            <button
              onClick={() => setSelectedOption(0)}
              className={`rounded-2xl p-4 border text-left transition-all ${
                selectedOption === 0
                  ? "bg-clash-saffron/15 border-clash-saffron shadow-md"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="text-xs font-semibold text-clash-muted">OPTION A</div>
              <div className="text-md font-extrabold text-white mt-1">{selectedMatch.teamA}</div>
              <div className="mt-2 text-xs font-mono font-bold text-clash-green">
                Est. Payout: {impliedOddsA}x
              </div>
              <div className="text-[11px] text-clash-muted mt-0.5">
                Pool: ${selectedMatch.poolA.toLocaleString()}
              </div>
            </button>

            <button
              onClick={() => setSelectedOption(1)}
              className={`rounded-2xl p-4 border text-left transition-all ${
                selectedOption === 1
                  ? "bg-clash-saffron/15 border-clash-saffron shadow-md"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="text-xs font-semibold text-clash-muted">OPTION B</div>
              <div className="text-md font-extrabold text-white mt-1">{selectedMatch.teamB}</div>
              <div className="mt-2 text-xs font-mono font-bold text-clash-green">
                Est. Payout: {impliedOddsB}x
              </div>
              <div className="text-[11px] text-clash-muted mt-0.5">
                Pool: ${selectedMatch.poolB.toLocaleString()}
              </div>
            </button>
          </div>

          {/* Wager Selection */}
          <div className="mb-6">
            <label className="text-xs font-semibold uppercase tracking-wider text-clash-muted block mb-2">
              Select Bet Amount ({mode === "demo" ? "Demo Coins" : "USDT"})
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[25, 50, 100, 250].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setWager(amt)}
                  className={`rounded-lg py-2 text-xs font-mono font-bold border transition-all ${
                    wager === amt
                      ? "bg-clash-green/20 border-clash-green text-clash-green"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  {amt} {mode === "demo" ? "DEMO" : "$"}
                </button>
              ))}
            </div>
          </div>

          {/* Place Bet Action */}
          <button
            onClick={handlePlaceBet}
            disabled={betPlaced}
            className={`flex w-full items-center justify-center gap-2 rounded-xl py-4 font-extrabold transition-all shadow-lg ${
              betPlaced
                ? "bg-clash-muted cursor-not-allowed opacity-60 text-black"
                : "bg-clash-saffron hover:bg-clash-saffronHover text-white shadow-[0_0_25px_rgba(255,87,34,0.35)]"
            }`}
          >
            <Trophy className="h-5 w-5" />
            <span>
              {betPlaced
                ? "Submitting Bet to Smart Contract..."
                : `Place Bet on ${selectedOption === 0 ? selectedMatch.teamA : selectedMatch.teamB} (${wager} ${mode === "demo" ? "DEMO" : "USDT"})`}
            </span>
          </button>

          <p className="mt-4 text-center text-xs text-clash-muted">
            🛡️ <span className="font-semibold text-white">Rain Washout Protection:</span> In case of match abandonment, the contract issues 100% full refunds automatically.
          </p>
        </div>
      </div>
    </div>
  );
}
