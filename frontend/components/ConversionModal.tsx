"use client";

import React from "react";
import { Flame, Sparkles, X, ArrowRight, ShieldCheck } from "lucide-react";
import { GameMode } from "@/lib/store";

interface ConversionModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSwitchToReal: () => void;
  winStreak: number;
  lastWonAmount: number;
}

export function ConversionModal({
  isOpen,
  onClose,
  onSwitchToReal,
  winStreak,
  lastWonAmount,
}: ConversionModalProps) {
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-md overflow-hidden rounded-2xl border border-clash-green/40 bg-clash-card p-6 shadow-[0_0_50px_rgba(0,231,1,0.25)] text-center">
        {/* Close Button */}
        <button
          onClick={onClose}
          className="absolute right-4 top-4 text-clash-muted hover:text-white transition-colors"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Animated Badge */}
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-clash-saffron/20 border border-clash-saffron/40 shadow-[0_0_20px_rgba(255,87,34,0.4)] animate-bounce-short">
          <Flame className="h-9 w-9 text-clash-saffron fill-clash-saffron" />
        </div>

        <h3 className="text-2xl font-extrabold text-white">
          {winStreak}-Game Winning Streak! 🔥
        </h3>

        <p className="mt-2 text-sm text-clash-muted">
          You are on fire in Demo Mode! If this was Real USDT Mode, you would have already taken home:
        </p>

        <div className="my-5 rounded-xl border border-clash-green/30 bg-clash-green/10 py-4">
          <div className="text-xs uppercase tracking-widest font-bold text-clash-green">
            Potential Real Payout
          </div>
          <div className="text-3xl font-extrabold font-mono text-white mt-1">
            +${(lastWonAmount * 0.95).toFixed(2)} USDT
          </div>
          <p className="text-[11px] text-clash-muted mt-1">
            Direct to your decentralized wallet with 0 KYC
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          <button
            onClick={() => {
              onSwitchToReal();
              onClose();
            }}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-clash-green py-3.5 text-sm font-extrabold text-black transition-all hover:bg-clash-greenHover shadow-[0_0_20px_rgba(0,231,1,0.4)]"
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Switch to Real Mode & Play</span>
            <ArrowRight className="h-4 w-4" />
          </button>

          <button
            onClick={onClose}
            className="w-full rounded-xl bg-clash-subtle py-2.5 text-xs font-semibold text-clash-muted hover:text-white transition-colors"
          >
            Keep Playing in Demo Mode
          </button>
        </div>
      </div>
    </div>
  );
}
