"use client";

import { useState, useEffect } from "react";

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

  // Load from local storage
  useEffect(() => {
    if (typeof window !== "undefined") {
      const savedMode = localStorage.getItem("clash99_mode") as GameMode;
      const savedBal = localStorage.getItem("clash99_demo_bal");
      const savedStreak = localStorage.getItem("clash99_streak");

      if (savedMode) setMode(savedMode);
      if (savedBal) setDemoBalance(parseFloat(savedBal));
      if (savedStreak) setWinStreak(parseInt(savedStreak));
    }
  }, []);

  const saveBalance = (newBal: number) => {
    setDemoBalance(newBal);
    if (typeof window !== "undefined") {
      localStorage.setItem("clash99_demo_bal", newBal.toString());
    }
  };

  const setGameMode = (newMode: GameMode) => {
    setMode(newMode);
    if (typeof window !== "undefined") {
      localStorage.setItem("clash99_mode", newMode);
    }
  };

  const refillDemo = () => {
    saveBalance(1000);
  };

  const refundDemo = (amount: number) => {
    saveBalance(demoBalance + amount);
  };

  const recordDemoWin = (grossPayout: number, profitToShow?: number) => {
    const nextStreak = winStreak + 1;
    setWinStreak(nextStreak);
    const profit = profitToShow !== undefined ? profitToShow : grossPayout;
    setLastWonDemoAmount(profit);
    saveBalance(demoBalance + grossPayout);

    if (typeof window !== "undefined") {
      localStorage.setItem("clash99_streak", nextStreak.toString());
    }

    // Trigger psychological conversion modal on 3rd consecutive win
    if (nextStreak >= 3) {
      setShowConversionModal(true);
    }
  };

  const recordDemoLoss = (wager: number) => {
    setWinStreak(0);
    saveBalance(Math.max(0, demoBalance - wager));
    if (typeof window !== "undefined") {
      localStorage.setItem("clash99_streak", "0");
    }
  };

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
