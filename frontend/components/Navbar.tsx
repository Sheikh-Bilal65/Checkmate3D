"use client";

import React, { useEffect, useState } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import {
  Zap,
  Coins,
  Flame,
  RefreshCw,
  ShieldCheck,
  HelpCircle,
  Volume2,
  VolumeX,
  Scale,
  Activity,
  Cpu,
} from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import { HowItWorksModal } from "./HowItWorksModal";
import { ProvablyFairModal } from "./ProvablyFairModal";
import { LoadStressTester } from "./LoadStressTester";

interface NavbarProps {
  mode: GameMode;
  setGameMode: (m: GameMode) => void;
  demoBalance: number;
  refillDemo: () => void;
  winStreak: number;
  onOpenHowItWorks?: () => void;
}

export function Navbar({
  mode,
  setGameMode,
  demoBalance,
  refillDemo,
  winStreak,
  onOpenHowItWorks,
}: NavbarProps) {
  const [tgUser, setTgUser] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(sounds.isMuted);
  const [isHowItWorksOpen, setIsHowItWorksOpen] = useState<boolean>(false);
  const [isFairnessOpen, setIsFairnessOpen] = useState<boolean>(false);
  const [isStressTesterOpen, setIsStressTesterOpen] = useState<boolean>(false);

  const handleToggleSound = () => {
    const muted = sounds.toggleMute();
    setIsMuted(muted);
  };

  useEffect(() => {
    if (typeof window !== "undefined") {
      const tg = (window as any).Telegram?.WebApp;
      if (tg?.initDataUnsafe?.user) {
        setTgUser(tg.initDataUnsafe.user.username || tg.initDataUnsafe.user.first_name);
      }
    }
  }, []);

  return (
    <>
      <header className="sticky top-0 z-50 w-full border-b border-clash-border bg-clash-dark/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
          {/* Brand */}
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-clash-green/10 border border-clash-green/30 shadow-[0_0_15px_rgba(0,231,1,0.2)]">
              <Zap className="h-6 w-6 text-clash-green" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-black tracking-tight text-xl text-white">
                  CLASH<span className="text-clash-green">99</span>
                </span>
                <span className="rounded-md bg-clash-card px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-clash-green border border-clash-green/30 flex items-center gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-clash-green animate-pulse" />
                  100% P2P
                </span>
              </div>
              <p className="text-[11px] text-clash-muted hidden sm:block">
                Sub-ms NanoEngine • Zero-House-Risk • Parimutuel AMM
              </p>
            </div>
          </div>

          {/* Center: Dual-Mode Switcher & Guides */}
          <div className="hidden md:flex items-center gap-2.5">
            {/* Dual Mode Switcher */}
            <div className="flex items-center gap-1 rounded-2xl bg-clash-card p-1 border border-clash-border shadow-inner">
              <button
                onClick={() => setGameMode("demo")}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition-all ${
                  mode === "demo"
                    ? "bg-clash-gold/20 text-clash-gold border border-clash-gold/40 shadow-sm"
                    : "text-clash-muted hover:text-white"
                }`}
              >
                <Coins className="h-3.5 w-3.5" />
                <span>Demo Mode</span>
              </button>
              <button
                onClick={() => setGameMode("real")}
                className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-extrabold transition-all ${
                  mode === "real"
                    ? "bg-clash-green text-black shadow-[0_0_12px_rgba(0,231,1,0.4)]"
                    : "text-clash-muted hover:text-white"
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                <span>Real USDT</span>
              </button>
            </div>

            {/* Quick Education & Benchmark Buttons */}
            <button
              onClick={() => {
                if (onOpenHowItWorks) onOpenHowItWorks();
                else setIsHowItWorksOpen(true);
              }}
              className="flex items-center gap-1.5 rounded-xl bg-clash-dark/60 hover:bg-clash-card border border-clash-border px-3 py-1.5 text-xs font-bold text-clash-muted hover:text-white transition-all"
            >
              <HelpCircle className="h-3.5 w-3.5 text-clash-green" />
              <span>How It Works</span>
            </button>

            <button
              onClick={() => setIsFairnessOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-clash-dark/60 hover:bg-clash-card border border-clash-border px-3 py-1.5 text-xs font-bold text-clash-muted hover:text-white transition-all"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-clash-gold" />
              <span>Provably Fair</span>
            </button>

            <button
              onClick={() => setIsStressTesterOpen(true)}
              className="flex items-center gap-1.5 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 px-3 py-1.5 text-xs font-bold text-cyan-300 transition-all hover:border-cyan-400"
              title="Test NanoEngine sub-millisecond trigger throughput under heavy server load"
            >
              <Cpu className="h-3.5 w-3.5 text-cyan-400" />
              <span>Load Tester</span>
            </button>
          </div>

          {/* Right: Balances, Streaks & Wallet */}
          <div className="flex items-center gap-2.5">
            {mode === "demo" ? (
              <div className="flex items-center gap-2 rounded-2xl bg-clash-card border border-clash-gold/30 px-3.5 py-1.5 shadow-sm">
                <Coins className="h-4 w-4 text-clash-gold" />
                <div className="text-right">
                  <div className="text-xs font-mono font-black text-clash-gold">
                    {demoBalance.toLocaleString()}{" "}
                    <span className="text-[10px] text-clash-muted font-normal">DEMO</span>
                  </div>
                </div>
                <button
                  onClick={refillDemo}
                  title="Refill 1,000 Demo Coins"
                  className="ml-1 p-1 rounded-lg text-clash-muted hover:text-clash-gold hover:bg-clash-gold/10 transition-colors"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <div className="hidden sm:block">
                <ConnectButton
                  chainStatus="icon"
                  showBalance={{ smallScreen: false, largeScreen: true }}
                />
              </div>
            )}

            {winStreak > 0 && (
              <div className="flex items-center gap-1 rounded-xl bg-clash-saffron/10 border border-clash-saffron/30 px-2.5 py-1 text-xs font-bold text-clash-saffron animate-pulse-fast">
                <Flame className="h-4 w-4 fill-clash-saffron" />
                <span>{winStreak} Streak</span>
              </div>
            )}

            {/* Sound Mute / Unmute Toggle */}
            <button
              onClick={handleToggleSound}
              title={isMuted ? "Unmute Audio FX" : "Mute Audio FX"}
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-clash-card border border-clash-border text-clash-muted hover:text-white hover:border-clash-green/40 transition-all"
            >
              {isMuted ? <VolumeX className="h-4 w-4 text-red-400" /> : <Volume2 className="h-4 w-4 text-clash-green" />}
            </button>

            {tgUser && (
              <div className="hidden lg:flex items-center gap-1.5 rounded-xl bg-blue-500/10 border border-blue-500/30 px-2.5 py-1 text-xs font-medium text-blue-400">
                <span>@{tgUser}</span>
              </div>
            )}

            <div className="sm:hidden">
              <ConnectButton accountStatus="avatar" chainStatus="none" />
            </div>
          </div>
        </div>

        {/* Mobile Subheader Navigation for Dual Mode & Guides */}
        <div className="flex md:hidden items-center justify-between px-4 py-2 border-t border-clash-border/50 bg-clash-dark/90 text-xs">
          <div className="flex items-center gap-1 rounded-xl bg-clash-card p-0.5 border border-clash-border">
            <button
              onClick={() => setGameMode("demo")}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] ${
                mode === "demo" ? "bg-clash-gold/20 text-clash-gold" : "text-clash-muted"
              }`}
            >
              Demo
            </button>
            <button
              onClick={() => setGameMode("real")}
              className={`px-2.5 py-1 rounded-lg font-bold text-[11px] ${
                mode === "real" ? "bg-clash-green text-black" : "text-clash-muted"
              }`}
            >
              Real
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setIsHowItWorksOpen(true)}
              className="text-clash-muted hover:text-white flex items-center gap-1 text-[11px] font-bold"
            >
              <HelpCircle className="h-3 w-3 text-clash-green" />
              <span>Guide</span>
            </button>
            <button
              onClick={() => setIsFairnessOpen(true)}
              className="text-clash-muted hover:text-white flex items-center gap-1 text-[11px] font-bold"
            >
              <ShieldCheck className="h-3 w-3 text-clash-gold" />
              <span>Fair</span>
            </button>
            <button
              onClick={() => setIsStressTesterOpen(true)}
              className="text-cyan-400 hover:text-cyan-300 flex items-center gap-1 text-[11px] font-bold"
            >
              <Cpu className="h-3 w-3 text-cyan-400" />
              <span>Load Test</span>
            </button>
          </div>
        </div>
      </header>

      {/* Modals */}
      <HowItWorksModal
        isOpen={isHowItWorksOpen}
        onClose={() => setIsHowItWorksOpen(false)}
      />
      <ProvablyFairModal
        isOpen={isFairnessOpen}
        onClose={() => setIsFairnessOpen(false)}
      />
      <LoadStressTester
        isOpen={isStressTesterOpen}
        onClose={() => setIsStressTesterOpen(false)}
      />
    </>
  );
}
