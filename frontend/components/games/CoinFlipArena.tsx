"use client";

import React, { useState } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Coins, Swords, CheckCircle2, AlertCircle, ArrowUpRight, Loader2, Sparkles, ShieldCheck, History } from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { useCreateDuelContract, useJoinDuelContract, generateCommitment } from "@/lib/contracts/hooks";

interface CoinFlipProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (profit: number) => void;
  onDemoLoss: (wager: number) => void;
}

interface OpenDuel {
  id: string;
  creator: string;
  wager: number;
  choice: "Heads" | "Tails";
}

const INITIAL_DUELS: OpenDuel[] = [
  { id: "duel-101", creator: "0x7f..2a", wager: 10, choice: "Heads" },
  { id: "duel-102", creator: "@rohit_99", wager: 25, choice: "Tails" },
  { id: "duel-103", creator: "0x1c..99", wager: 50, choice: "Heads" },
  { id: "duel-104", creator: "@crypto_king", wager: 100, choice: "Tails" },
];

export function CoinFlipArena({ mode, demoBalance, onDemoWin, onDemoLoss }: CoinFlipProps) {
  const { isConnected } = useAccount();
  const { createDuel, isPending: isCreating, isConfirming: isCreatingConfirming } = useCreateDuelContract();
  const { joinDuel, isPending: isJoining, isConfirming: isJoiningConfirming } = useJoinDuelContract();

  const [selectedWager, setSelectedWager] = useState<number>(25);
  const [selectedChoice, setSelectedChoice] = useState<"Heads" | "Tails">("Heads");
  const [isFlipping, setIsFlipping] = useState<boolean>(false);
  const [flipAnimationClass, setFlipAnimationClass] = useState<string>("");
  const [duelResult, setDuelResult] = useState<"Heads" | "Tails" | null>(null);
  const [lastWon, setLastWon] = useState<boolean | null>(null);
  const [lastPayout, setLastPayout] = useState<number | null>(null);
  const [openDuels, setOpenDuels] = useState<OpenDuel[]>(INITIAL_DUELS);
  const [recentFlips, setRecentFlips] = useState<Array<"H" | "T">>(["H", "T", "H", "H", "T", "T", "H", "T"]);
  const [onChainStatus, setOnChainStatus] = useState<string | null>(null);

  const triggerRealistic3DFlip = (outcome: "Heads" | "Tails", isWin: boolean, payout: number) => {
    setIsFlipping(true);
    setDuelResult(null);
    setLastWon(null);
    setLastPayout(null);
    sounds.playFlip();

    // Trigger high-velocity 3D keyframe animation
    setFlipAnimationClass(outcome === "Heads" ? "animate-coin-heads" : "animate-coin-tails");

    setTimeout(() => {
      setIsFlipping(false);
      setDuelResult(outcome);
      setLastWon(isWin);
      setLastPayout(payout);
      setRecentFlips((prev) => [outcome === "Heads" ? "H" : "T", ...prev.slice(0, 9)]);

      if (isWin) {
        sounds.playWin();
        confetti({
          particleCount: 85,
          spread: 75,
          origin: { y: 0.6 },
          colors: ["#00E701", "#FFD700", "#FFFFFF"],
        });
        if (mode === "demo") {
          onDemoWin(payout);
        }
      } else {
        if (mode === "demo") {
          onDemoLoss(selectedWager);
        }
      }
    }, 2000);
  };

  const handleInstantDuel = async () => {
    // 1. Demo Mode
    if (mode === "demo") {
      if (demoBalance < selectedWager) {
        alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
        return;
      }

      const outcome = Math.random() > 0.5 ? "Heads" : "Tails";
      const isWin = outcome === selectedChoice;
      // Considerate payout: 1.96x (2% considerate platform fee)
      const payout = selectedWager * 1.96;

      triggerRealistic3DFlip(outcome, isWin, payout);
      return;
    }

    // 2. Real Mode (On-chain P2P1v1Escrow)
    if (!isConnected) {
      alert("Please connect your Web3 wallet first to place on-chain bets.");
      return;
    }

    try {
      setOnChainStatus("Generating cryptographic commitment...");
      const { secretSeed, salt, commitmentHash } = generateCommitment();
      const wagerEth = (selectedWager * 0.0005).toFixed(4);

      setOnChainStatus("Requesting wallet signature...");
      const tx = await createDuel(
        wagerEth,
        0, // CoinFlip
        selectedChoice === "Heads" ? 0 : 1,
        commitmentHash
      );

      if (typeof window !== "undefined") {
        localStorage.setItem(`clash99_duel_secret_${tx}`, JSON.stringify({
          secretSeed: secretSeed.toString(),
          salt,
          commitmentHash,
        }));
      }

      setOnChainStatus(`Duel created on-chain! Tx: ${tx.slice(0, 10)}...`);
    } catch (err: any) {
      console.error("On-chain duel error:", err);
      setOnChainStatus(`Error: ${err?.shortMessage || err?.message || "Transaction rejected"}`);
    }
  };

  const handleAcceptDuel = async (duel: OpenDuel) => {
    if (mode === "demo") {
      if (demoBalance < duel.wager) {
        alert("Insufficient Demo Coins to match this duel!");
        return;
      }

      const myChoice = duel.choice === "Heads" ? "Tails" : "Heads";
      const outcome = Math.random() > 0.5 ? "Heads" : "Tails";
      const isWin = outcome === myChoice;
      const payout = duel.wager * 1.96;

      setOpenDuels((prev) => prev.filter((d) => d.id !== duel.id));
      triggerRealistic3DFlip(outcome, isWin, payout);
      return;
    }

    if (!isConnected) {
      alert("Please connect your Web3 wallet to accept on-chain duels.");
      return;
    }

    try {
      const wagerEth = (duel.wager * 0.0005).toFixed(4);
      setOnChainStatus("Joining duel on-chain...");
      await joinDuel(1, wagerEth);
      setOnChainStatus("Joined duel! Outcome will settle upon reveal.");
    } catch (err: any) {
      console.error("Failed to join duel:", err);
      setOnChainStatus(`Error: ${err?.shortMessage || err?.message || "Transaction rejected"}`);
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left Column: 3D Flip Arena */}
      <div className="lg:col-span-7 flex flex-col gap-6">
        <div className="rounded-3xl border border-clash-border bg-clash-card p-6 sm:p-8 shadow-2xl relative overflow-hidden">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-clash-border/60 pb-4">
            <div className="flex items-center gap-2">
              <Coins className="h-6 w-6 text-clash-gold" />
              <div>
                <h2 className="text-xl font-extrabold text-white">1v1 CoinFlip Arena</h2>
                <p className="text-xs text-clash-muted">Salted Commit-Reveal • 1.96x Payout</p>
              </div>
            </div>
            <div className="text-right">
              <span className="rounded-lg bg-clash-green/10 border border-clash-green/30 px-3 py-1 text-xs font-mono font-bold text-clash-green">
                Return: 1.96x
              </span>
            </div>
          </div>

          {/* Recent Flips Ribbon */}
          <div className="mt-4 flex items-center justify-between bg-clash-dark/60 rounded-xl px-3 py-2 border border-clash-border/40 text-xs">
            <span className="text-clash-muted font-bold flex items-center gap-1 text-[11px] uppercase tracking-wider">
              <History className="h-3.5 w-3.5" />
              Recent:
            </span>
            <div className="flex items-center gap-1.5">
              {recentFlips.map((res, i) => (
                <span
                  key={i}
                  className={`h-6 w-6 rounded-full flex items-center justify-center font-bold text-xs font-mono border ${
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

          {/* Real Mode Wallet Gate */}
          {mode === "real" && !isConnected && (
            <div className="my-6 rounded-2xl border border-clash-green/30 bg-clash-green/5 p-6 text-center">
              <ShieldCheck className="mx-auto h-10 w-10 text-clash-green mb-2" />
              <h3 className="text-md font-bold text-white">Connect Wallet to Duel for Real USDT</h3>
              <p className="text-xs text-clash-muted mt-1 mb-4">
                Non-custodial smart contracts. Winning funds are transferred directly to your address.
              </p>
              <div className="flex justify-center">
                <ConnectButton />
              </div>
            </div>
          )}

          {/* Realistic 3D Coin Animation Stage */}
          <div className="my-10 flex flex-col items-center justify-center min-h-[220px]">
            <div className="coin-container flex items-center justify-center">
              <div className={`coin-3d ${flipAnimationClass}`}>
                {/* Front: HEADS (Golden Medallion) */}
                <div className="coin-face coin-front">
                  <div className="coin-edge" />
                  <div className="text-3xl font-extrabold text-amber-950 drop-shadow-[0_1px_1px_rgba(255,255,255,0.6)]">
                    👑
                  </div>
                  <div className="text-xs font-extrabold uppercase tracking-widest text-amber-950 mt-1 font-mono">
                    HEADS
                  </div>
                  <div className="text-[9px] font-bold text-amber-900/70">CLASH99</div>
                </div>

                {/* Back: TAILS (Golden Medallion) */}
                <div className="coin-face coin-back">
                  <div className="coin-edge" />
                  <div className="text-3xl font-extrabold text-amber-950 drop-shadow-[0_1px_1px_rgba(255,255,255,0.6)]">
                    ⭐
                  </div>
                  <div className="text-xs font-extrabold uppercase tracking-widest text-amber-950 mt-1 font-mono">
                    TAILS
                  </div>
                  <div className="text-[9px] font-bold text-amber-900/70">CLASH99</div>
                </div>
              </div>
            </div>

            {/* Win/Loss Status Banner */}
            {lastWon !== null && !isFlipping && (
              <div
                className={`mt-6 flex items-center gap-2 text-sm font-extrabold px-5 py-2.5 rounded-2xl border animate-in zoom-in-95 ${
                  lastWon
                    ? "bg-clash-green/15 border-clash-green text-clash-green shadow-[0_0_25px_rgba(0,231,1,0.3)]"
                    : "bg-red-500/15 border-red-500 text-red-400"
                }`}
              >
                {lastWon ? (
                  <>
                    <CheckCircle2 className="h-5 w-5" />
                    <span>YOU WON! Payout: +{lastPayout?.toFixed(2)} {mode === "demo" ? "DEMO" : "USDT"} (Stake Returned + Profit)</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-5 w-5" />
                    <span>COIN LANDED ON {duelResult}. -{selectedWager} {mode === "demo" ? "DEMO" : "USDT"}</span>
                  </>
                )}
              </div>
            )}

            {/* On-Chain Transaction Progress */}
            {mode === "real" && onChainStatus && (
              <div className="mt-4 text-xs font-mono font-medium text-clash-green bg-clash-card border border-clash-border px-3.5 py-2 rounded-xl flex items-center gap-2">
                {(isCreating || isCreatingConfirming || isJoining || isJoiningConfirming) && (
                  <Loader2 className="h-4 w-4 animate-spin text-clash-green" />
                )}
                <span>{onChainStatus}</span>
              </div>
            )}
          </div>

          {/* Choice Selector */}
          <div className="grid grid-cols-2 gap-4 mb-6">
            <button
              onClick={() => setSelectedChoice("Heads")}
              className={`flex items-center justify-center gap-3 rounded-2xl py-3.5 font-bold transition-all border ${
                selectedChoice === "Heads"
                  ? "bg-amber-500/20 border-amber-400 text-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <span className="text-xl">👑</span>
              <span>Pick Heads</span>
            </button>
            <button
              onClick={() => setSelectedChoice("Tails")}
              className={`flex items-center justify-center gap-3 rounded-2xl py-3.5 font-bold transition-all border ${
                selectedChoice === "Tails"
                  ? "bg-amber-500/20 border-amber-400 text-amber-300 shadow-[0_0_20px_rgba(245,158,11,0.25)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <span className="text-xl">⭐</span>
              <span>Pick Tails</span>
            </button>
          </div>

          {/* Wager Presets */}
          <div className="mb-6">
            <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-clash-muted mb-2">
              <span>Select Stake Amount</span>
              <span className="font-mono text-clash-green">
                Win Payout: ${(selectedWager * 1.96).toFixed(2)} {mode === "demo" ? "DEMO" : "USDT"}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-2">
              {[10, 25, 50, 100].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setSelectedWager(amt)}
                  className={`rounded-xl py-2.5 text-xs font-mono font-bold border transition-all ${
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

          {/* Action Trigger */}
          <button
            onClick={handleInstantDuel}
            disabled={isFlipping || (mode === "real" && !isConnected)}
            className={`flex w-full items-center justify-center gap-2 rounded-2xl py-4 font-extrabold text-black transition-all text-base shadow-xl ${
              isFlipping || (mode === "real" && !isConnected)
                ? "bg-clash-muted cursor-not-allowed opacity-60"
                : "bg-clash-green hover:bg-clash-greenHover shadow-[0_0_30px_rgba(0,231,1,0.4)]"
            }`}
          >
            <Swords className="h-5 w-5" />
            <span>
              {isFlipping
                ? "Coin Flipping in Mid-Air..."
                : mode === "real"
                ? `Create On-Chain Duel (${selectedWager} USDT)`
                : `Flip 1v1 Coin (${selectedWager} DEMO)`}
            </span>
          </button>
        </div>
      </div>

      {/* Right Column: Open Duels Lobby */}
      <div className="lg:col-span-5 flex flex-col gap-4">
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
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-bold text-white">{duel.creator}</span>
                      <span className="text-[10px] rounded-md bg-clash-dark px-2 py-0.5 text-clash-muted border border-clash-border">
                        Chose {duel.choice}
                      </span>
                    </div>
                    <div className="text-xs font-mono font-bold text-clash-green mt-1">
                      Stake: {duel.wager} {mode === "demo" ? "DEMO" : "USDT"} (Win {(duel.wager * 1.96).toFixed(1)})
                    </div>
                  </div>

                  <button
                    onClick={() => handleAcceptDuel(duel)}
                    disabled={isFlipping}
                    className="rounded-xl bg-clash-green/15 border border-clash-green/40 px-3.5 py-2 text-xs font-bold text-clash-green hover:bg-clash-green hover:text-black transition-all flex items-center gap-1 shadow-sm"
                  >
                    <span>Accept</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>

          <div className="mt-6 rounded-2xl border border-clash-border/50 bg-clash-dark/60 p-4 text-xs text-clash-muted">
            🛡️ <span className="font-semibold text-white">Provably Fair Guarantee:</span> Neither player nor the platform can manipulate coin landing. The outcome is generated by combining both players' random cryptographic seeds on-chain.
          </div>
        </div>
      </div>
    </div>
  );
}
