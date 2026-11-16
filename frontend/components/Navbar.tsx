"use client";

import React, { useEffect, useState } from "react";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Zap, Coins, Flame, RefreshCw, ShieldCheck, Wallet, Volume2, VolumeX } from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";

interface NavbarProps {
  mode: GameMode;
  setGameMode: (m: GameMode) => void;
  demoBalance: number;
  refillDemo: () => void;
  winStreak: number;
}

export function Navbar({
  mode,
  setGameMode,
  demoBalance,
  refillDemo,
  winStreak,
}: NavbarProps) {
  const [tgUser, setTgUser] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState<boolean>(sounds.isMuted);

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
    <header className="sticky top-0 z-50 w-full border-b border-clash-border bg-clash-dark/95 backdrop-blur-md">
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6">
        {/* Brand */}
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-clash-green/10 border border-clash-green/30 shadow-[0_0_15px_rgba(0,231,1,0.2)]">
            <Zap className="h-6 w-6 text-clash-green" />
          </div>
          <div>
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold tracking-tight text-xl text-white">
                CLASH<span className="text-clash-green">99</span>
              </span>
              <span className="rounded bg-clash-card px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-clash-muted border border-clash-border">
                P2P Arena
              </span>
            </div>
            <p className="text-[11px] text-clash-muted hidden sm:block">
              Zero-Bankroll • Provably Fair • Unbannable
            </p>
          </div>
        </div>

        {/* Center: Dual-Mode Switcher */}
        <div className="flex items-center gap-2 rounded-xl bg-clash-card p-1 border border-clash-border shadow-inner">
          <button
            onClick={() => setGameMode("demo")}
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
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
            className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition-all ${
              mode === "real"
                ? "bg-clash-green text-black shadow-[0_0_12px_rgba(0,231,1,0.4)]"
                : "text-clash-muted hover:text-white"
            }`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            <span>Real USDT</span>
          </button>
        </div>

        {/* Right: Balances & Wallet */}
        <div className="flex items-center gap-3">
          {mode === "demo" ? (
            <div className="flex items-center gap-2 rounded-xl bg-clash-card border border-clash-gold/30 px-3 py-1.5">
              <Coins className="h-4 w-4 text-clash-gold" />
              <div className="text-right">
                <div className="text-xs font-mono font-bold text-clash-gold">
                  {demoBalance.toLocaleString()} <span className="text-[10px] text-clash-muted">DEMO</span>
                </div>
              </div>
              <button
                onClick={refillDemo}
                title="Refill 1,000 Demo Coins"
                className="ml-1 text-clash-muted hover:text-clash-gold transition-colors"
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
            <div className="hidden md:flex items-center gap-1.5 rounded-xl bg-blue-500/10 border border-blue-500/30 px-2.5 py-1 text-xs font-medium text-blue-400">
              <span>@{tgUser}</span>
            </div>
          )}

          <div className="sm:hidden">
            <ConnectButton accountStatus="avatar" chainStatus="none" />
          </div>
        </div>
      </div>
    </header>
  );
}
