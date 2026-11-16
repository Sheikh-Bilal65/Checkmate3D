"use client";

import { useState, useEffect, useCallback } from "react";

export type GameMode = "real" | "demo";

export interface DemoDuel {
  id: string;
  opponent: string;
  game: "CoinFlip" | "CrashRoyale" | "CricketOver" | "CryptoSprint";
  amount: number;
  choice: string;
}

export function useClashStore() {
  const [mode, setMode] = useState<GameMode>("demo");
  const [demoBalance, setDemoBalance] = useState<number>(1000);
  const [winStreak, setWinStreak] = useState<number>(0);
  const [showConversionModal, setShowConversionModal] = useState<boolean>(false);
  const [lastWonDemoAmount, setLastWonDemoAmount] = useState<number>(0);

  // Load from local storage safely on client mount
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedMode = localStorage.getItem("clash99_mode") as GameMode;
      const savedBal = localStorage.getItem("clash99_demo_bal");
      const savedStreak = localStorage.getItem("clash99_streak");

      if (savedMode) setMode(savedMode);
      if (savedBal) {
        const parsed = parseFloat(savedBal);
        if (!isNaN(parsed)) setDemoBalance(parsed);
      }
      if (savedStreak) {
        const parsedStreak = parseInt(savedStreak, 10);
        if (!isNaN(parsedStreak)) setWinStreak(parsedStreak);
      }
    }
  }, []);

  const setGameMode = useCallback((newMode: GameMode) => {
    setMode(newMode);
    if (typeof window !== "undefined") {
      localStorage.setItem("clash99_mode", newMode);
    }
  }, []);

  const refillDemo = useCallback(() => {
    setDemoBalance(1000);
    if (typeof window !== "undefined") {
      localStorage.setItem("clash99_demo_bal", "1000");
    }
  }, []);

  // Atomic functional refund: immune to stale closure bugs
  const refundDemo = useCallback((amount: number) => {
    if (amount <= 0) return;
    setDemoBalance((prev) => {
      const updated = Math.round((prev + amount) * 100) / 100;
      if (typeof window !== "undefined") {
        localStorage.setItem("clash99_demo_bal", updated.toString());
      }
      return updated;
    });
  }, []);

  // Atomic functional win credit: credits gross payout (principal + profit)
  const recordDemoWin = useCallback((grossPayout: number, profitToShow?: number) => {
    if (grossPayout <= 0) return;
    setWinStreak((prevStreak) => {
      const nextStreak = prevStreak + 1;
      if (typeof window !== "undefined") {
        localStorage.setItem("clash99_streak", nextStreak.toString());
      }
      if (nextStreak >= 3) {
        setShowConversionModal(true);
      }
      return nextStreak;
    });

    const profit = profitToShow !== undefined ? profitToShow : grossPayout;
    setLastWonDemoAmount(profit);

    setDemoBalance((prev) => {
      const updated = Math.round((prev + grossPayout) * 100) / 100;
      if (typeof window !== "undefined") {
        localStorage.setItem("clash99_demo_bal", updated.toString());
      }
      return updated;
    });
  }, []);

  // Atomic functional loss deduction: deductions happen once on bet placement
  const recordDemoLoss = useCallback((wager: number) => {
    if (wager <= 0) return;
    setWinStreak(0);
    if (typeof window !== "undefined") {
      localStorage.setItem("clash99_streak", "0");
    }

    setDemoBalance((prev) => {
      const updated = Math.max(0, Math.round((prev - wager) * 100) / 100);
      if (typeof window !== "undefined") {
        localStorage.setItem("clash99_demo_bal", updated.toString());
      }
      return updated;
    });
  }, []);

  return {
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
  };
}
