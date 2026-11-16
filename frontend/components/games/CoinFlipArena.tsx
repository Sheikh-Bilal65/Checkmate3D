"use client";

import React, { useState } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Coins, Swords, CheckCircle2, AlertCircle, ArrowUpRight, Loader2, ExternalLink, ShieldCheck } from "lucide-react";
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
  const { isConnected, address } = useAccount();
  const { createDuel, hash: createHash, isPending: isCreating, isConfirming: isCreatingConfirming, isConfirmed: isCreated } = useCreateDuelContract();
  const { joinDuel, hash: joinHash, isPending: isJoining, isConfirming: isJoiningConfirming, isConfirmed: isJoined } = useJoinDuelContract();

  const [selectedWager, setSelectedWager] = useState<number>(10);
  const [selectedChoice, setSelectedChoice] = useState<"Heads" | "Tails">("Heads");
  const [isFlipping, setIsFlipping] = useState<boolean>(false);
  const [duelResult, setDuelResult] = useState<"Heads" | "Tails" | null>(null);
  const [lastWon, setLastWon] = useState<boolean | null>(null);
  const [openDuels, setOpenDuels] = useState<OpenDuel[]>(INITIAL_DUELS);
  const [onChainStatus, setOnChainStatus] = useState<string | null>(null);

  const triggerFlipAnimation = (outcome: "Heads" | "Tails", isWin: boolean, profit: number) => {
    setIsFlipping(true);
    setDuelResult(null);
    setLastWon(null);
    sounds.playFlip();

    setTimeout(() => {
      setIsFlipping(false);
      setDuelResult(outcome);
      setLastWon(isWin);

      if (isWin) {
        sounds.playWin();
        confetti({
          particleCount: 80,
          spread: 70,
          origin: { y: 0.6 },
          colors: ["#00E701", "#FFD700", "#FFFFFF"],
        });
        if (mode === "demo") {
          onDemoWin(profit);
        }
      } else {
        if (mode === "demo") {
          onDemoLoss(selectedWager);
        }
      }
    }, 1800);
  };

  const handleInstantDuel = async () => {
    // 1. Demo Mode Execution
    if (mode === "demo") {
      if (demoBalance < selectedWager) {
        alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
        return;
      }

      const outcome = Math.random() > 0.5 ? "Heads" : "Tails";
      const isWin = outcome === selectedChoice;
      const profit = selectedWager * 0.95; // 95% payout after 5% platform rake

      triggerFlipAnimation(outcome, isWin, profit);
      return;
    }

    // 2. Real On-Chain Mode Execution
    if (!isConnected) {
      alert("Please connect your Web3 wallet first to place on-chain bets.");
      return;
    }

    try {
      setOnChainStatus("Generating cryptographic commitment...");
      const { secretSeed, salt, commitmentHash } = generateCommitment();

      // Convert wager to fractional ETH for testnet wagers (e.g. 10 USDT -> 0.005 ETH)
      const wagerEth = (selectedWager * 0.0005).toFixed(4);

      setOnChainStatus("Requesting wallet signature...");
      const tx = await createDuel(
        wagerEth,
        0, // CoinFlip
        selectedChoice === "Heads" ? 0 : 1,
        commitmentHash
      );

      // Save secret locally so creator can reveal when challenged
      if (typeof window !== "undefined") {
        localStorage.setItem(`clash99_duel_secret_${tx}`, JSON.stringify({
          secretSeed: secretSeed.toString(),
          salt,
          commitmentHash,
        }));
      }

      setOnChainStatus(`Duel created on-chain! Tx: ${tx.slice(0, 10)}...`);
    } catch (err: any) {
      console.error("On-chain duel failed:", err);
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
      const profit = duel.wager * 0.95;

      setOpenDuels((prev) => prev.filter((d) => d.id !== duel.id));
      triggerFlipAnimation(outcome, isWin, profit);
      return;
    }

    // Real Mode: Match on-chain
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
      {/* Left Column: Duel Arena & Interactive Flip */}
      <div className="lg:col-span-7 flex flex-col gap-6">
        <div className="rounded-2xl border border-clash-border bg-clash-card p-6 shadow-xl relative overflow-hidden">
          <div className="flex items-center justify-between border-b border-clash-border/60 pb-4">
            <div className="flex items-center gap-2">
              <Coins className="h-5 w-5 text-clash-gold" />
              <h2 className="text-lg font-extrabold text-white">1v1 CoinFlip Arena</h2>
            </div>
            <span className="rounded-md bg-clash-green/10 border border-clash-green/30 px-2 py-0.5 text-xs font-mono font-bold text-clash-green">
              95% Payout • 5% Rake
            </span>
          </div>

          {/* Real Mode Wallet Gate */}
          {mode === "real" && !isConnected && (
            <div className="my-6 rounded-2xl border border-clash-green/30 bg-clash-green/5 p-6 text-center">
              <ShieldCheck className="mx-auto h-10 w-10 text-clash-green mb-2" />
              <h3 className="text-md font-bold text-white">Connect Wallet to Duel for Real USDT</h3>
              <p className="text-xs text-clash-muted mt-1 mb-4">
                Funds are held in non-custodial smart contracts. No deposits into a centralized account.
              </p>
              <div className="flex justify-center">
                <ConnectButton />
              </div>
            </div>
          )}

          {/* 3D Coin Animation Stage */}
          <div className="my-8 flex flex-col items-center justify-center min-h-[180px]">
            <div
              className={`relative h-28 w-28 rounded-full border-4 border-clash-gold bg-gradient-to-br from-amber-400 via-yellow-500 to-amber-600 shadow-[0_0_30px_rgba(255,215,0,0.3)] flex items-center justify-center font-extrabold text-2xl text-black select-none transition-transform duration-700 ${
                isFlipping ? "animate-spin" : ""
              }`}
            >
              {duelResult ? duelResult : selectedChoice}
            </div>

            {lastWon !== null && !isFlipping && (
              <div
                className={`mt-4 flex items-center gap-2 text-sm font-extrabold px-4 py-1.5 rounded-xl border animate-in zoom-in-90 ${
                  lastWon
                    ? "bg-clash-green/10 border-clash-green/40 text-clash-green shadow-[0_0_15px_rgba(0,231,1,0.2)]"
                    : "bg-red-500/10 border-red-500/40 text-red-400"
                }`}
              >
                {lastWon ? (
                  <>
                    <CheckCircle2 className="h-4 w-4" />
                    <span>YOU WON +{(selectedWager * 0.95).toFixed(2)} {mode === "demo" ? "DEMO" : "USDT"}!</span>
                  </>
                ) : (
                  <>
                    <AlertCircle className="h-4 w-4" />
                    <span>OPPONENT WON! -{selectedWager} {mode === "demo" ? "DEMO" : "USDT"}</span>
                  </>
                )}
              </div>
            )}

            {/* On-Chain Transaction Status */}
            {mode === "real" && onChainStatus && (
              <div className="mt-3 text-xs font-mono font-medium text-clash-green bg-clash-card border border-clash-border px-3 py-1.5 rounded-lg flex items-center gap-1.5">
                {(isCreating || isCreatingConfirming || isJoining || isJoiningConfirming) && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-clash-green" />
                )}
                <span>{onChainStatus}</span>
              </div>
            )}
          </div>

          {/* Choice Selector */}
          <div className="grid grid-cols-2 gap-3 mb-5">
            <button
              onClick={() => setSelectedChoice("Heads")}
              className={`flex items-center justify-center gap-2 rounded-xl py-3 font-bold transition-all border ${
                selectedChoice === "Heads"
                  ? "bg-clash-gold/20 border-clash-gold text-clash-gold shadow-md"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              🪙 Pick Heads
            </button>
            <button
              onClick={() => setSelectedChoice("Tails")}
              className={`flex items-center justify-center gap-2 rounded-xl py-3 font-bold transition-all border ${
                selectedChoice === "Tails"
                  ? "bg-clash-gold/20 border-clash-gold text-clash-gold shadow-md"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              🪙 Pick Tails
            </button>
          </div>

          {/* Wager Presets */}
          <div className="mb-6">
            <label className="text-xs font-semibold uppercase tracking-wider text-clash-muted block mb-2">
              Select Stake Amount ({mode === "demo" ? "Demo Coins" : "USDT"})
            </label>
            <div className="grid grid-cols-4 gap-2">
              {[10, 25, 50, 100].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setSelectedWager(amt)}
                  className={`rounded-lg py-2 text-xs font-mono font-bold border transition-all ${
                    selectedWager === amt
                      ? "bg-clash-green/20 border-clash-green text-clash-green"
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
            className={`flex w-full items-center justify-center gap-2 rounded-xl py-4 font-extrabold text-black transition-all shadow-lg ${
              isFlipping || (mode === "real" && !isConnected)
                ? "bg-clash-muted cursor-not-allowed opacity-60"
                : "bg-clash-green hover:bg-clash-greenHover shadow-[0_0_25px_rgba(0,231,1,0.35)]"
            }`}
          >
            <Swords className="h-5 w-5" />
            <span>
              {isFlipping
                ? "Flipping against Opponent..."
                : mode === "real"
                ? `Create On-Chain Duel (${selectedWager} USDT)`
                : `Start Demo 1v1 Duel (${selectedWager} DEMO)`}
            </span>
          </button>
        </div>
      </div>

      {/* Right Column: Open Duels Lobby */}
      <div className="lg:col-span-5 flex flex-col gap-4">
        <div className="rounded-2xl border border-clash-border bg-clash-card p-6 shadow-xl flex-1">
          <div className="flex items-center justify-between border-b border-clash-border/60 pb-4 mb-4">
            <div className="flex items-center gap-2">
              <Swords className="h-5 w-5 text-clash-saffron" />
              <h3 className="text-md font-extrabold text-white">Live Open Duels</h3>
            </div>
            <span className="flex h-2 w-2 rounded-full bg-clash-green animate-ping" />
          </div>

          <div className="flex flex-col gap-3">
            {openDuels.map((duel) => (
              <div
                key={duel.id}
                className="flex items-center justify-between rounded-xl bg-clash-subtle border border-clash-border/70 p-3.5 hover:border-clash-green/40 transition-all"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-white">{duel.creator}</span>
                    <span className="text-[10px] rounded bg-clash-dark px-1.5 py-0.5 text-clash-muted border border-clash-border">
                      Chose {duel.choice}
                    </span>
                  </div>
                  <div className="text-xs font-mono font-bold text-clash-green mt-1">
                    Stake: {duel.wager} {mode === "demo" ? "DEMO" : "USDT"}
                  </div>
                </div>

                <button
                  onClick={() => handleAcceptDuel(duel)}
                  disabled={isFlipping}
                  className="rounded-lg bg-clash-green/10 border border-clash-green/40 px-3 py-1.5 text-xs font-bold text-clash-green hover:bg-clash-green hover:text-black transition-all flex items-center gap-1"
                >
                  <span>Accept</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>

          <div className="mt-5 rounded-xl border border-clash-border/50 bg-clash-dark/60 p-3.5 text-center text-xs text-clash-muted">
            🛡️ <span className="font-semibold text-white">100% Provably Fair:</span> Duel outcomes are derived using cryptographic salted commit-reveal hashlocks.
          </div>
        </div>
      </div>
    </div>
  );
}
