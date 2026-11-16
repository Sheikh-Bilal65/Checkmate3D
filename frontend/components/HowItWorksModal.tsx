"use client";

import React, { useState } from "react";
import {
  X,
  HelpCircle,
  Scale,
  Coins,
  Rocket,
  ShieldCheck,
  Zap,
  TrendingUp,
  TrendingDown,
  ArrowRight,
  CheckCircle2,
  Lock,
  Percent,
} from "lucide-react";

interface HowItWorksModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function HowItWorksModal({ isOpen, onClose }: HowItWorksModalProps) {
  const [activeTab, setActiveTab] = useState<"basics" | "amm" | "games" | "security">("basics");

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-fade-in">
      <div className="relative w-full max-w-3xl rounded-3xl border border-clash-border bg-clash-card p-6 sm:p-8 shadow-2xl overflow-hidden max-h-[90vh] flex flex-col">
        {/* Glow backdrop */}
        <div className="absolute top-0 right-0 -mt-16 -mr-16 h-64 w-64 rounded-full bg-clash-green/10 blur-3xl pointer-events-none" />
        <div className="absolute bottom-0 left-0 -mb-16 -ml-16 h-64 w-64 rounded-full bg-clash-gold/10 blur-3xl pointer-events-none" />

        {/* Modal Header */}
        <div className="flex items-center justify-between pb-4 border-b border-clash-border/60 shrink-0">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-clash-green/10 border border-clash-green/30 text-clash-green shadow-[0_0_15px_rgba(0,231,1,0.2)]">
              <HelpCircle className="h-6 w-6" />
            </div>
            <div>
              <h2 className="text-xl sm:text-2xl font-black text-white tracking-tight">
                How Clash99 Works
              </h2>
              <p className="text-xs text-clash-muted">
                The Complete Guide to 100% Peer-to-Peer Betting with $0.00 House Risk
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="flex h-9 w-9 items-center justify-center rounded-xl bg-clash-dark border border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90 transition-all"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 pt-4 pb-2 border-b border-clash-border/40 overflow-x-auto no-scrollbar shrink-0">
          {[
            { id: "basics", label: "1. The P2P Model", icon: ShieldCheck },
            { id: "amm", label: "2. Parimutuel Odds (AMM)", icon: Percent },
            { id: "games", label: "3. The 3 Game Arenas", icon: Zap },
            { id: "security", label: "4. Provably Fair & Safe", icon: Lock },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id as any)}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap transition-all ${
                  isActive
                    ? "bg-clash-green text-black shadow-md shadow-clash-green/20"
                    : "bg-clash-dark/60 text-clash-muted hover:text-white border border-clash-border/60"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Tab Content (Scrollable) */}
        <div className="flex-1 overflow-y-auto py-4 space-y-4 pr-1 text-sm text-clash-muted leading-relaxed">
          {activeTab === "basics" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-clash-green/30 bg-clash-green/5 p-4">
                <h3 className="font-extrabold text-white text-base flex items-center gap-2 mb-1">
                  <ShieldCheck className="h-5 w-5 text-clash-green" />
                  <span>The Fundamental Law: The House Never Takes Risk</span>
                </h3>
                <p className="text-xs text-clash-muted leading-relaxed">
                  In traditional casinos or betting apps, you play against the house bankroll. If all users win, the casino bleeds money and can limit withdrawals or go insolvent. On <strong className="text-white">Clash99</strong>, the house holds <strong>$0.00 counterparty liability</strong>.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                <div className="rounded-2xl bg-red-500/10 border border-red-500/30 p-4">
                  <span className="font-extrabold text-red-400 block mb-1 text-sm">❌ Traditional Casino Model</span>
                  <ul className="space-y-1.5 list-disc list-inside text-clash-muted">
                    <li>Player bets against the house bankroll</li>
                    <li>House rigs odds to extract maximum edge</li>
                    <li>If degens win big, casino risks insolvency</li>
                    <li>Withdrawals can be delayed or blocked</li>
                  </ul>
                </div>

                <div className="rounded-2xl bg-clash-green/10 border border-clash-green/30 p-4">
                  <span className="font-extrabold text-clash-green block mb-1 text-sm">✅ Clash99 P2P Protocol</span>
                  <ul className="space-y-1.5 list-disc list-inside text-clash-muted">
                    <li>100% Peer-to-Peer smart contract escrow</li>
                    <li>Winners are paid 100% by the losing opposing pool</li>
                    <li>Guaranteed 5% platform fee taken off total pot</li>
                    <li>House risk is permanently <strong>$0.00</strong></li>
                  </ul>
                </div>
              </div>

              <div className="rounded-2xl bg-clash-dark/70 border border-clash-border p-4 text-xs space-y-2">
                <h4 className="font-bold text-white uppercase tracking-wider text-[11px]">How a Round Works in 4 Steps:</h4>
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2 text-center pt-2">
                  <div className="p-2.5 rounded-xl bg-clash-card border border-clash-border">
                    <span className="text-clash-green font-mono font-bold block mb-1">01. Pick Game</span>
                    <span>Choose CoinFlip, Scale Duel, Target Crash, or Cricket.</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-clash-card border border-clash-border">
                    <span className="text-clash-gold font-mono font-bold block mb-1">02. Back Option</span>
                    <span>Place your stake. Switch or cancel bet anytime before round starts!</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-clash-card border border-clash-border">
                    <span className="text-clash-green font-mono font-bold block mb-1">03. Parimutuel AMM</span>
                    <span>Lighter option gets huge multiplier return funded by the heavy pool.</span>
                  </div>
                  <div className="p-2.5 rounded-xl bg-clash-card border border-clash-border">
                    <span className="text-clash-gold font-mono font-bold block mb-1">04. Instant Payout</span>
                    <span>At timer 0, game executes and winners receive net pool instantly.</span>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === "amm" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-clash-gold/30 bg-amber-500/5 p-4">
                <h3 className="font-extrabold text-white text-base flex items-center gap-2 mb-1">
                  <Percent className="h-5 w-5 text-clash-gold" />
                  <span>Dynamic Parimutuel Multipliers (AMM Math)</span>
                </h3>
                <p className="text-xs text-clash-muted leading-relaxed">
                  The odds on Clash99 are not set by a bookmaker. They are calculated dynamically by the exact ratio of peer stakes in the pool:
                </p>
              </div>

              {/* Mathematical formula breakdown */}
              <div className="rounded-2xl bg-clash-dark/90 border border-clash-border p-4 font-mono text-xs space-y-3">
                <div className="text-clash-gold font-bold">1. Total Pool = Weight(A) + Weight(B)</div>
                <div className="text-clash-green font-bold">2. House Fee (5%) = Total Pool × 0.05 (Platform Rake)</div>
                <div className="text-white font-bold">3. Net Winner Pool = Total Pool × 0.95 (Distributed 100% to winners)</div>
                <div className="text-amber-300 font-bold">4. Multiplier(A) = Net Pool ÷ Weight(A)</div>
                <div className="text-amber-300 font-bold">5. Multiplier(B) = Net Pool ÷ Weight(B)</div>
              </div>

              {/* Real World Concrete Example */}
              <div className="rounded-2xl bg-clash-dark/60 border border-clash-border p-4 text-xs space-y-2">
                <h4 className="font-bold text-white text-sm">💡 Real Example: How Arbitrage & High Returns Work</h4>
                <p className="text-clash-muted">
                  Suppose <strong className="text-white">800 coins</strong> are placed on <strong>Heads</strong> and only <strong className="text-white">200 coins</strong> on <strong>Tails</strong>:
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  <div className="rounded-xl bg-black/40 p-3 border border-amber-500/20">
                    <span className="font-extrabold text-amber-400 block mb-1">Heads (Loaded / Heavy Side)</span>
                    <p className="text-[11px] leading-relaxed">
                      Stake: 800 coins (80% of pool)<br />
                      Multiplier: <strong>1.19x</strong><br />
                      High crowd crowding reduces individual profit.
                    </p>
                  </div>
                  <div className="rounded-xl bg-black/40 p-3 border border-clash-green/30">
                    <span className="font-extrabold text-clash-green block mb-1">Tails (Under-represented / Opportunity)</span>
                    <p className="text-[11px] leading-relaxed">
                      Stake: 200 coins (20% of pool)<br />
                      Multiplier: <strong>4.75x Return!</strong><br />
                      Funded 100% by the losing 800 coins on Heads!
                    </p>
                  </div>
                </div>
                <p className="text-[11px] text-clash-gold pt-1">
                  ⚡ <strong>The High Return is funded entirely by the losing players, NOT the platform owner!</strong>
                </p>
              </div>
            </div>
          )}

          {activeTab === "games" && (
            <div className="space-y-4">
              {/* CoinFlip */}
              <div className="rounded-2xl bg-clash-dark/70 border border-clash-border p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <div className="h-7 w-7 rounded-lg bg-amber-500/10 border border-amber-500/30 flex items-center justify-center text-amber-400">
                    <Coins className="h-4 w-4" />
                  </div>
                  <span className="font-extrabold text-white text-sm">1. 1v1 CoinFlip Arena</span>
                </div>
                <p className="text-clash-muted leading-relaxed">
                  Classic 50/50 provably fair coin flip. Back <strong className="text-amber-400">Heads (👑)</strong> or <strong className="text-blue-400">Tails (⭐)</strong>. Real-time peer order flow constantly shifts the multiplier odds. When timer hits 0, the 3D coin spins and winners collect the 95% net pot.
                </p>
              </div>

              {/* Scale Duel */}
              <div className="rounded-2xl bg-clash-dark/70 border border-clash-border p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <div className="h-7 w-7 rounded-lg bg-clash-gold/10 border border-clash-gold/30 flex items-center justify-center text-clash-gold">
                    <Scale className="h-4 w-4" />
                  </div>
                  <span className="font-extrabold text-white text-sm">2. Scale Duel (Bull vs Bear)</span>
                </div>
                <p className="text-clash-muted leading-relaxed">
                  A dynamic 3D balancing scale. Back <strong className="text-clash-green">BULL (Price UP)</strong> or <strong className="text-red-400">BEAR (Price DOWN)</strong>. The mechanical beam tilts based on the weight of incoming bets. Spot the lighter side to capture high-yield returns and bring the scale toward 1:1 equilibrium.
                </p>
              </div>

              {/* Target Crash */}
              <div className="rounded-2xl bg-clash-dark/70 border border-clash-border p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <div className="h-7 w-7 rounded-lg bg-clash-green/10 border border-clash-green/30 flex items-center justify-center text-clash-green">
                    <Rocket className="h-4 w-4" />
                  </div>
                  <span className="font-extrabold text-white text-sm">3. Target Crash (Over vs Under)</span>
                </div>
                <p className="text-clash-muted leading-relaxed">
                  Select a multiplier horizon (e.g. 1.50x, 2.00x, 3.00x). Predict whether the supersonic rocket flies <strong className="text-clash-green">OVER</strong> the target altitude or crashes <strong className="text-clash-saffron">UNDER</strong> it. Features 60FPS procedural vector aerospace physics, Mach shock diamonds, and zero house bankruptcy risk.
                </p>
              </div>

              {/* Cricket Pools */}
              <div className="rounded-2xl bg-clash-dark/70 border border-clash-border p-4 space-y-2 text-xs">
                <div className="flex items-center gap-2">
                  <div className="h-7 w-7 rounded-lg bg-blue-500/10 border border-blue-500/30 flex items-center justify-center text-blue-400">
                    <Zap className="h-4 w-4" />
                  </div>
                  <span className="font-extrabold text-white text-sm">4. Cricket Pools & Micro-Over Predictors</span>
                </div>
                <p className="text-clash-muted leading-relaxed">
                  Real-time live cricket sports markets (ICC World Cup, IPL, Lord's, and MCG). Connects to our ultra-fast low-latency telemetry feed (14ms) displaying live ball-by-ball scoreboards, run rates, on-pitch batsmen stats, and dynamic peer parimutuel liquidity.
                </p>
              </div>
            </div>
          )}

          {activeTab === "security" && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-clash-green/30 bg-clash-green/5 p-4">
                <h3 className="font-extrabold text-white text-base flex items-center gap-2 mb-1">
                  <Lock className="h-5 w-5 text-clash-green" />
                  <span>Provably Fair Cryptographic Security</span>
                </h3>
                <p className="text-xs text-clash-muted leading-relaxed">
                  Every outcome on Clash99 is generated using a verifiable <strong>Commit-Reveal Scheme</strong> using SHA-256 hashes:
                </p>
              </div>

              <div className="space-y-2 text-xs">
                <div className="p-3 rounded-xl bg-clash-dark border border-clash-border">
                  <strong className="text-white block mb-0.5">1. Pre-committed Server Seed Hash</strong>
                  <span className="text-clash-muted">Before any bets are accepted, the server publishes a SHA-256 hash of the secret seed. The outcome cannot be changed after you bet.</span>
                </div>

                <div className="p-3 rounded-xl bg-clash-dark border border-clash-border">
                  <strong className="text-white block mb-0.5">2. Client Seed Entropy</strong>
                  <span className="text-clash-muted">The client contributes random browser entropy that combines with the server seed.</span>
                </div>

                <div className="p-3 rounded-xl bg-clash-dark border border-clash-border">
                  <strong className="text-white block mb-0.5">3. Mathematical Verification</strong>
                  <span className="text-clash-muted">Anyone can take the revealed server seed + client seed and compute the exact SHA-256 hash to prove the game was 100% fair.</span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="pt-4 border-t border-clash-border/60 flex items-center justify-between shrink-0">
          <span className="text-xs text-clash-muted font-mono">
            Clash99 v1.0 • 100% Peer-to-Peer Protocol
          </span>
          <button
            onClick={onClose}
            className="flex items-center gap-2 rounded-xl bg-clash-green px-5 py-2.5 text-xs font-black text-black shadow-lg shadow-clash-green/25 hover:brightness-110 active:scale-95 transition-all"
          >
            <span>Got it, Let's Play!</span>
            <ArrowRight className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );
}
