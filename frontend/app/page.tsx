"use client";

import React, { useState } from "react";
import { Navbar } from "@/components/Navbar";
import { LiveFeed } from "@/components/LiveFeed";
import { ConversionModal } from "@/components/ConversionModal";
import { HowItWorksModal } from "@/components/HowItWorksModal";
import { ProvablyFairModal } from "@/components/ProvablyFairModal";
import { CoinFlipArena } from "@/components/games/CoinFlipArena";
import { TargetCrashArena } from "@/components/games/TargetCrashArena";
import { CricketPool } from "@/components/games/CricketPool";
import { ScaleDuelArena } from "@/components/games/ScaleDuelArena";
import { DebugConsole } from "@/components/DebugConsole";
import { useClashStore } from "@/lib/store";
import {
  Coins,
  Rocket,
  Trophy,
  ShieldCheck,
  Zap,
  Lock,
  Crosshair,
  Scale,
  HelpCircle,
  TrendingUp,
  Percent,
  CheckCircle2,
  Sparkles,
} from "lucide-react";

export default function Home() {
  const {
    mode,
    setGameMode,
    demoBalance,
    refillDemo,
    refundDemo,
    winStreak,
    showConversionModal,
    setShowConversionModal,
    lastWonDemoAmount,
    recordDemoWin,
    recordDemoLoss,
  } = useClashStore();

  const [activeTab, setActiveTab] = useState<"scale" | "coinflip" | "crash" | "cricket">("scale");
  const [isHowItWorksOpen, setIsHowItWorksOpen] = useState<boolean>(false);
  const [isFairnessOpen, setIsFairnessOpen] = useState<boolean>(false);

  return (
    <div className="flex min-h-screen flex-col bg-clash-dark text-white selection:bg-clash-green selection:text-black">
      {/* Top Navigation */}
      <Navbar
        mode={mode}
        setGameMode={setGameMode}
        demoBalance={demoBalance}
        refillDemo={refillDemo}
        winStreak={winStreak}
        onOpenHowItWorks={() => setIsHowItWorksOpen(true)}
      />

      {/* Real-time Payout Ticker */}
      <LiveFeed />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {/* Industry-Standard Hero Banner */}
        <div className="mb-8 rounded-3xl border border-clash-border/80 bg-gradient-to-r from-clash-card via-clash-subtle to-clash-card p-6 sm:p-8 relative overflow-hidden shadow-2xl">
          <div className="absolute right-0 top-0 -mt-12 -mr-12 h-72 w-72 rounded-full bg-clash-green/15 blur-3xl pointer-events-none" />
          <div className="absolute bottom-0 left-1/3 -mb-16 h-60 w-60 rounded-full bg-clash-gold/10 blur-3xl pointer-events-none" />

          <div className="relative z-10 max-w-3xl">
            {/* Top pill */}
            <div className="inline-flex items-center gap-2 rounded-full bg-clash-green/10 border border-clash-green/30 px-3.5 py-1 text-xs font-black text-clash-green mb-3">
              <Zap className="h-3.5 w-3.5" />
              <span>100% PEER-TO-PEER ESCROW • ZERO HOUSE COUNTERPARTY</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-black tracking-tight text-white leading-tight">
              The House Never Plays. <br />
              <span className="text-transparent bg-clip-text bg-gradient-to-r from-clash-green via-teal-300 to-clash-gold">
                You Duel Real Players.
              </span>
            </h1>

            <p className="mt-3 text-xs sm:text-sm text-clash-muted max-w-2xl leading-relaxed">
              Every payout on Clash99 is funded 100% by the opposing peer pool. When one side is heavily backed, the opposite side unlocks <strong>massive return multipliers</strong> (up to 4.5x+) via Parimutuel AMM math. The platform takes a flat 5% rake and holds <strong>$0.00 risk</strong>.
            </p>

            {/* Quick Action Badges */}
            <div className="mt-5 flex flex-wrap items-center gap-3">
              <button
                onClick={() => setIsHowItWorksOpen(true)}
                className="flex items-center gap-1.5 rounded-xl bg-clash-green px-4 py-2 text-xs font-black text-black shadow-lg shadow-clash-green/20 hover:brightness-110 active:scale-95 transition-all"
              >
                <HelpCircle className="h-4 w-4" />
                <span>How It Works (30s Guide)</span>
              </button>

              <button
                onClick={() => setIsFairnessOpen(true)}
                className="flex items-center gap-1.5 rounded-xl bg-clash-dark/80 hover:bg-clash-card border border-clash-border px-4 py-2 text-xs font-bold text-white transition-all hover:border-clash-gold/50"
              >
                <ShieldCheck className="h-4 w-4 text-clash-gold" />
                <span>Provably Fair Verifier</span>
              </button>

              {mode === "demo" ? (
                <div className="flex items-center gap-1.5 text-xs text-clash-gold font-mono bg-clash-gold/10 border border-clash-gold/30 px-3 py-1.5 rounded-xl">
                  <Sparkles className="h-3.5 w-3.5 animate-bounce" />
                  <span>Free Demo Mode Active ({demoBalance.toLocaleString()} Coins)</span>
                </div>
              ) : (
                <div className="flex items-center gap-1.5 text-xs text-clash-green font-mono bg-clash-green/10 border border-clash-green/30 px-3 py-1.5 rounded-xl">
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  <span>Real USDT Mode Active (Arbitrum/Base)</span>
                </div>
              )}
            </div>
          </div>

          {/* Key Metrics Grid */}
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-6 border-t border-clash-border/50 text-xs">
            <div className="p-3 rounded-2xl bg-clash-dark/50 border border-clash-border/40">
              <div className="text-clash-muted text-[11px]">Counterparty Model</div>
              <div className="font-black text-clash-green text-sm sm:text-base mt-0.5">100% P2P Pool</div>
              <span className="text-[10px] text-clash-muted">No casino bankroll</span>
            </div>
            <div className="p-3 rounded-2xl bg-clash-dark/50 border border-clash-border/40">
              <div className="text-clash-muted text-[11px]">Platform Liability</div>
              <div className="font-black text-clash-gold text-sm sm:text-base mt-0.5">$0.00 Risk</div>
              <span className="text-[10px] text-clash-muted">Zero house insolvency</span>
            </div>
            <div className="p-3 rounded-2xl bg-clash-dark/50 border border-clash-border/40">
              <div className="text-clash-muted text-[11px]">Winner Distribution</div>
              <div className="font-black text-white text-sm sm:text-base mt-0.5">95% Net Pot</div>
              <span className="text-[10px] text-clash-muted">Funded 100% by losers</span>
            </div>
            <div className="p-3 rounded-2xl bg-clash-dark/50 border border-clash-border/40">
              <div className="text-clash-muted text-[11px]">Platform Rake</div>
              <div className="font-black text-clash-green text-sm sm:text-base mt-0.5">5.0% Flat</div>
              <span className="text-[10px] text-clash-muted">Guaranteed platform fee</span>
            </div>
          </div>
        </div>

        {/* Visual Game Cards Selector */}
        <div className="mb-6">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-xs uppercase tracking-wider font-extrabold text-clash-muted">
              Select Game Arena:
            </h2>
            <span className="text-[11px] text-clash-green font-mono font-bold flex items-center gap-1">
              <span className="h-1.5 w-1.5 rounded-full bg-clash-green animate-pulse" />
              Live Dynamic AMM Active
            </span>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {/* Scale Duel Tab */}
            <button
              onClick={() => setActiveTab("scale")}
              className={`p-4 rounded-2xl text-left border transition-all relative overflow-hidden flex flex-col justify-between ${
                activeTab === "scale"
                  ? "bg-clash-gold/15 border-clash-gold text-white shadow-[0_0_20px_rgba(245,158,11,0.25)] ring-1 ring-clash-gold"
                  : "bg-clash-card border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className={`p-2 rounded-xl border ${activeTab === "scale" ? "bg-clash-gold/20 border-clash-gold text-clash-gold" : "bg-clash-dark border-clash-border"}`}>
                  <Scale className="h-5 w-5" />
                </div>
                <span className="text-[10px] font-mono font-bold text-clash-gold bg-clash-gold/10 px-2 py-0.5 rounded-md border border-clash-gold/20">
                  Dynamic 3D
                </span>
              </div>
              <div>
                <div className="font-extrabold text-sm sm:text-base text-white">Scale Duel</div>
                <p className="text-[11px] text-clash-muted mt-0.5">Bull vs Bear 1:1 equilibrium scale with tilt physics</p>
              </div>
            </button>

            {/* CoinFlip Tab */}
            <button
              onClick={() => setActiveTab("coinflip")}
              className={`p-4 rounded-2xl text-left border transition-all relative overflow-hidden flex flex-col justify-between ${
                activeTab === "coinflip"
                  ? "bg-clash-green/15 border-clash-green text-white shadow-[0_0_20px_rgba(0,231,1,0.25)] ring-1 ring-clash-green"
                  : "bg-clash-card border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className={`p-2 rounded-xl border ${activeTab === "coinflip" ? "bg-clash-green/20 border-clash-green text-clash-green" : "bg-clash-dark border-clash-border"}`}>
                  <Coins className="h-5 w-5" />
                </div>
                <span className="text-[10px] font-mono font-bold text-clash-green bg-clash-green/10 px-2 py-0.5 rounded-md border border-clash-green/20">
                  50/50 Provably Fair
                </span>
              </div>
              <div>
                <div className="font-extrabold text-sm sm:text-base text-white">CoinFlip Arena</div>
                <p className="text-[11px] text-clash-muted mt-0.5">3D Heads vs Tails with live parimutuel multipliers</p>
              </div>
            </button>

            {/* Target Crash Tab */}
            <button
              onClick={() => setActiveTab("crash")}
              className={`p-4 rounded-2xl text-left border transition-all relative overflow-hidden flex flex-col justify-between ${
                activeTab === "crash"
                  ? "bg-clash-saffron/15 border-clash-saffron text-white shadow-[0_0_20px_rgba(255,87,34,0.25)] ring-1 ring-clash-saffron"
                  : "bg-clash-card border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className={`p-2 rounded-xl border ${activeTab === "crash" ? "bg-clash-saffron/20 border-clash-saffron text-clash-saffron" : "bg-clash-dark border-clash-border"}`}>
                  <Rocket className="h-5 w-5" />
                </div>
                <span className="text-[10px] font-mono font-bold text-clash-saffron bg-clash-saffron/10 px-2 py-0.5 rounded-md border border-clash-saffron/20">
                  60FPS Rocket
                </span>
              </div>
              <div>
                <div className="font-extrabold text-sm sm:text-base text-white">Target Crash</div>
                <p className="text-[11px] text-clash-muted mt-0.5">Over vs Under targets with zero house bankruptcy risk</p>
              </div>
            </button>

            {/* Cricket Pool Tab */}
            <button
              onClick={() => setActiveTab("cricket")}
              className={`p-4 rounded-2xl text-left border transition-all relative overflow-hidden flex flex-col justify-between ${
                activeTab === "cricket"
                  ? "bg-blue-500/15 border-blue-500 text-white shadow-[0_0_20px_rgba(59,130,246,0.25)] ring-1 ring-blue-500"
                  : "bg-clash-card border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <div className={`p-2 rounded-xl border ${activeTab === "cricket" ? "bg-blue-500/20 border-blue-500 text-blue-400" : "bg-clash-dark border-clash-border"}`}>
                  <Trophy className="h-5 w-5" />
                </div>
                <span className="text-[10px] font-mono font-bold text-blue-400 bg-blue-500/10 px-2 py-0.5 rounded-md border border-blue-500/20">
                  Sports AMM
                </span>
              </div>
              <div>
                <div className="font-extrabold text-sm sm:text-base text-white">Cricket Pools</div>
                <p className="text-[11px] text-clash-muted mt-0.5">ICC, IPL, and Micro-over peer prediction markets</p>
              </div>
            </button>
          </div>
        </div>

        {/* Active Game Arena */}
        <div className="min-h-[480px]">
          {activeTab === "scale" && (
            <ScaleDuelArena
              mode={mode}
              demoBalance={demoBalance}
              onDemoWin={recordDemoWin}
              onDemoLoss={recordDemoLoss}
              onDemoRefund={refundDemo}
            />
          )}

          {activeTab === "coinflip" && (
            <CoinFlipArena
              mode={mode}
              demoBalance={demoBalance}
              onDemoWin={recordDemoWin}
              onDemoLoss={recordDemoLoss}
              onDemoRefund={refundDemo}
            />
          )}

          {activeTab === "crash" && (
            <TargetCrashArena
              mode={mode}
              demoBalance={demoBalance}
              onDemoWin={recordDemoWin}
              onDemoLoss={recordDemoLoss}
              onDemoRefund={refundDemo}
            />
          )}

          {activeTab === "cricket" && (
            <CricketPool
              mode={mode}
              demoBalance={demoBalance}
              onDemoWin={recordDemoWin}
              onDemoLoss={recordDemoLoss}
              onDemoRefund={refundDemo}
            />
          )}
        </div>

        {/* Educational Trust Section: Why Clash99 vs Traditional Casinos */}
        <div className="mt-12 rounded-3xl border border-clash-border/70 bg-gradient-to-b from-clash-card/80 to-clash-dark/90 p-6 sm:p-8">
          <div className="text-center max-w-xl mx-auto mb-8">
            <span className="text-clash-green font-mono text-xs font-bold uppercase tracking-wider">
              Transparent Blockchain Architecture
            </span>
            <h3 className="text-xl sm:text-2xl font-black text-white mt-1">
              Why P2P Parimutuel Beats Every Casino
            </h3>
            <p className="text-xs text-clash-muted mt-2">
              Built from first principles to remove the bookmaker bankroll entirely.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
            <div className="p-5 rounded-2xl bg-clash-dark/70 border border-clash-border/70 space-y-2">
              <div className="h-9 w-9 rounded-xl bg-clash-green/10 border border-clash-green/30 flex items-center justify-center text-clash-green">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <h4 className="font-extrabold text-white text-sm">1. Zero House Insolvency</h4>
              <p className="text-clash-muted leading-relaxed">
                Traditional casinos go bankrupt if too many players win. Clash99 never holds counterparty risk. Payouts are 100% funded by the losing side, with a guaranteed 5% platform fee.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-clash-dark/70 border border-clash-border/70 space-y-2">
              <div className="h-9 w-9 rounded-xl bg-clash-gold/10 border border-clash-gold/30 flex items-center justify-center text-clash-gold">
                <TrendingUp className="h-5 w-5" />
              </div>
              <h4 className="font-extrabold text-white text-sm">2. Market Imbalance Arbitrage</h4>
              <p className="text-clash-muted leading-relaxed">
                If 80% of players crowd onto one side, the other side offers massive 4x–5x return multipliers funded directly by the heavy side. Sharp players capture high yields by balancing the pool.
              </p>
            </div>

            <div className="p-5 rounded-2xl bg-clash-dark/70 border border-clash-border/70 space-y-2">
              <div className="h-9 w-9 rounded-xl bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <Lock className="h-5 w-5" />
              </div>
              <h4 className="font-extrabold text-white text-sm">3. Provably Fair & Non-Custodial</h4>
              <p className="text-clash-muted leading-relaxed">
                Outcomes are cryptographically proven using SHA-256 Commit-Reveal schemes. You can switch choices or cancel your bet for a 100% refund anytime before the round starts.
              </p>
            </div>
          </div>
        </div>
      </main>

      {/* Footer */}
      <footer className="border-t border-clash-border bg-clash-dark py-8 text-xs text-clash-muted">
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-clash-green" />
            <span>Clash99 Decentralized Protocol • 100% Peer-to-Peer Escrow • $0.00 House Risk</span>
          </div>
          <div className="flex items-center gap-4 text-[11px]">
            <button onClick={() => setIsHowItWorksOpen(true)} className="hover:text-white transition-colors">
              How It Works
            </button>
            <span>•</span>
            <button onClick={() => setIsFairnessOpen(true)} className="hover:text-white transition-colors">
              Provably Fair
            </button>
            <span>•</span>
            <span>Arbitrum / Base L2</span>
            <span>•</span>
            <span className="text-clash-green font-bold">18+ Play Responsibly</span>
          </div>
        </div>
      </footer>

      {/* Modals */}
      <HowItWorksModal
        isOpen={isHowItWorksOpen}
        onClose={() => setIsHowItWorksOpen(false)}
      />
      <ProvablyFairModal
        isOpen={isFairnessOpen}
        onClose={() => setIsFairnessOpen(false)}
      />
      <ConversionModal
        isOpen={showConversionModal}
        onClose={() => setShowConversionModal(false)}
        onSwitchToReal={() => setGameMode("real")}
        winStreak={winStreak}
        lastWonAmount={lastWonDemoAmount}
      />

      {/* Real-time Security Invariant & Debug Console */}
      <DebugConsole />
    </div>
  );
}
