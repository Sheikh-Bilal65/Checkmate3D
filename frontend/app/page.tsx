"use client";

import React, { useState } from "react";
import { Navbar } from "@/components/Navbar";
import { LiveFeed } from "@/components/LiveFeed";
import { ConversionModal } from "@/components/ConversionModal";
import { CoinFlipArena } from "@/components/games/CoinFlipArena";
import { TargetCrashArena } from "@/components/games/TargetCrashArena";
import { CricketPool } from "@/components/games/CricketPool";
import { ScaleDuelArena } from "@/components/games/ScaleDuelArena";
import { DebugConsole } from "@/components/DebugConsole";
import { useClashStore } from "@/lib/store";
import { Coins, Rocket, Trophy, Swords, Shield, Zap, Lock, Crosshair, Scale } from "lucide-react";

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

  return (
    <div className="flex min-h-screen flex-col bg-clash-dark text-white">
      {/* Top Navigation */}
      <Navbar
        mode={mode}
        setGameMode={setGameMode}
        demoBalance={demoBalance}
        refillDemo={refillDemo}
        winStreak={winStreak}
      />

      {/* Real-time Payout Ticker */}
      <LiveFeed />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 sm:px-6">
        {/* Header Hero Banner */}
        <div className="mb-8 rounded-3xl border border-clash-border bg-gradient-to-r from-clash-card via-clash-subtle to-clash-card p-6 sm:p-8 relative overflow-hidden shadow-2xl">
          <div className="absolute right-0 top-0 -mt-10 -mr-10 h-64 w-64 rounded-full bg-clash-green/10 blur-3xl pointer-events-none" />
          <div className="relative z-10 max-w-2xl">
            <div className="inline-flex items-center gap-1.5 rounded-full bg-clash-green/10 border border-clash-green/30 px-3 py-1 text-xs font-extrabold text-clash-green mb-3">
              <Zap className="h-3.5 w-3.5" />
              <span>100% PEER-TO-PEER • ZERO HOUSE MONEY RISK</span>
            </div>
            <h1 className="text-2xl sm:text-4xl font-extrabold tracking-tight text-white">
              No house counterparty. <br />
              <span className="text-clash-green">Duel real players</span> on the blockchain.
            </h1>
            <p className="mt-2 text-xs sm:text-sm text-clash-muted max-w-lg">
              {mode === "demo" ? (
                <span>
                  🎮 You are currently in <strong className="text-clash-gold">Demo Mode</strong>. You have{" "}
                  <strong className="text-white font-mono">{demoBalance.toLocaleString()} Free Demo Coins</strong> to test games risk-free.
                </span>
              ) : (
                <span>
                  💎 You are in <strong className="text-clash-green">Real USDT Mode</strong>. All payouts are funded 100% by the opposing player. Zero platform counterparty risk.
                </span>
              )}
            </p>
          </div>

          {/* Quick Metrics */}
          <div className="mt-6 grid grid-cols-2 sm:grid-cols-4 gap-3 pt-6 border-t border-clash-border/50 text-xs">
            <div>
              <div className="text-clash-muted">House Model</div>
              <div className="font-extrabold text-clash-green mt-0.5">100% P2P Escrow</div>
            </div>
            <div>
              <div className="text-clash-muted">House Risk</div>
              <div className="font-extrabold text-clash-gold mt-0.5">$0.00 (Zero Risk)</div>
            </div>
            <div>
              <div className="text-clash-muted">Winner Payout</div>
              <div className="font-extrabold text-white mt-0.5">100% Funded by Loser</div>
            </div>
            <div>
              <div className="text-clash-muted">Platform Fee</div>
              <div className="font-extrabold text-clash-green mt-0.5">5.0% Guaranteed Rake</div>
            </div>
          </div>
        </div>

        {/* Game Navigation Tabs */}
        <div className="flex items-center gap-2 mb-6 border-b border-clash-border pb-3 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setActiveTab("scale")}
            className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-extrabold transition-all shrink-0 ${
              activeTab === "scale"
                ? "bg-clash-gold text-black shadow-[0_0_20px_rgba(245,158,11,0.4)]"
                : "bg-clash-card border border-clash-border text-clash-muted hover:text-white"
            }`}
          >
            <Scale className="h-4 w-4" />
            <span>Scale Duel (Balanced 1:1)</span>
          </button>

          <button
            onClick={() => setActiveTab("coinflip")}
            className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-extrabold transition-all shrink-0 ${
              activeTab === "coinflip"
                ? "bg-clash-green text-black shadow-[0_0_20px_rgba(0,231,1,0.35)]"
                : "bg-clash-card border border-clash-border text-clash-muted hover:text-white"
            }`}
          >
            <Coins className="h-4 w-4" />
            <span>1v1 CoinFlip Arena</span>
          </button>

          <button
            onClick={() => setActiveTab("crash")}
            className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-extrabold transition-all shrink-0 ${
              activeTab === "crash"
                ? "bg-clash-saffron text-white shadow-[0_0_20px_rgba(255,87,34,0.35)]"
                : "bg-clash-card border border-clash-border text-clash-muted hover:text-white"
            }`}
          >
            <Crosshair className="h-4 w-4" />
            <span>P2P Target Crash (Over/Under)</span>
          </button>

          <button
            onClick={() => setActiveTab("cricket")}
            className={`flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs sm:text-sm font-extrabold transition-all shrink-0 ${
              activeTab === "cricket"
                ? "bg-blue-500 text-white shadow-[0_0_20px_rgba(59,130,246,0.35)]"
                : "bg-clash-card border border-clash-border text-clash-muted hover:text-white"
            }`}
          >
            <Trophy className="h-4 w-4" />
            <span>Cricket & Sports Pools</span>
          </button>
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
      </main>

      {/* Footer */}
      <footer className="border-t border-clash-border bg-clash-dark py-8 text-xs text-clash-muted">
        <div className="mx-auto flex max-w-7xl flex-col sm:flex-row items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-clash-green" />
            <span>Clash99 Decentralized Protocol • 100% Peer-to-Peer Escrow • Zero House Risk</span>
          </div>
          <div className="flex items-center gap-4 text-[11px]">
            <span>Arbitrum One / Base L2</span>
            <span>•</span>
            <span>IPFS & Telegram Mini App Ready</span>
            <span>•</span>
            <span className="text-clash-green font-bold">18+ Play Responsibly</span>
          </div>
        </div>
      </footer>

      {/* Conversion Upsell Modal */}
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
