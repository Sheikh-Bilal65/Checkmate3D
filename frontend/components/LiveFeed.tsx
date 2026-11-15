"use client";

import React, { useEffect, useState } from "react";
import { TrendingUp, Award, Trophy } from "lucide-react";

interface WinEvent {
  id: string;
  user: string;
  game: string;
  amount: string;
  isReal: boolean;
  timeAgo: string;
}

const INITIAL_EVENTS: WinEvent[] = [
  { id: "1", user: "0x8f..3b", game: "Crash Royale", amount: "$95.00", isReal: true, timeAgo: "4s ago" },
  { id: "2", user: "@rahul_07", game: "CoinFlip Duel", amount: "50 DEMO", isReal: false, timeAgo: "12s ago" },
  { id: "3", user: "0x3a..9e", game: "IND vs AUS Pool", amount: "$240.00", isReal: true, timeAgo: "28s ago" },
  { id: "4", user: "@degen_sam", game: "30s Crypto Sprint", amount: "100 DEMO", isReal: false, timeAgo: "45s ago" },
  { id: "5", user: "0x1c..77", game: "Crash Royale", amount: "$47.50", isReal: true, timeAgo: "1m ago" },
];

export function LiveFeed() {
  const [events, setEvents] = useState<WinEvent[]>(INITIAL_EVENTS);

  // Periodically cycle in new live win events
  useEffect(() => {
    const interval = setInterval(() => {
      const mockUsers = ["0x4b..12", "@vikram_k", "0x91..fe", "@crypto_dev", "0x7a..aa", "@sunny_99"];
      const mockGames = ["CoinFlip Duel", "Crash Royale", "IND vs AUS Pool", "30s Crypto Sprint"];
      const isReal = Math.random() > 0.4;
      const amount = isReal
        ? `$${(Math.floor(Math.random() * 80) + 15).toFixed(2)}`
        : `${Math.floor(Math.random() * 200) + 50} DEMO`;

      const newEvent: WinEvent = {
        id: Date.now().toString(),
        user: mockUsers[Math.floor(Math.random() * mockUsers.length)],
        game: mockGames[Math.floor(Math.random() * mockGames.length)],
        amount,
        isReal,
        timeAgo: "just now",
      };

      setEvents((prev) => [newEvent, ...prev.slice(0, 5)]);
    }, 6000);

    return () => clearInterval(interval);
  }, []);

  return (
    <div className="w-full border-b border-clash-border bg-clash-card/60 py-2 overflow-hidden">
      <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 text-xs">
        <div className="flex items-center gap-1 font-bold text-clash-green uppercase tracking-wider shrink-0">
          <span className="flex h-2 w-2 rounded-full bg-clash-green animate-ping" />
          <span>Live Payouts</span>
        </div>

        <div className="flex items-center gap-6 overflow-x-auto no-scrollbar scroll-smooth">
          {events.map((e) => (
            <div
              key={e.id}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg bg-clash-subtle/80 px-2.5 py-1 border border-clash-border/50"
            >
              <span className="font-mono text-clash-muted text-[11px]">{e.user}</span>
              <span className="text-clash-muted">•</span>
              <span className="text-white font-medium">{e.game}</span>
              <span className="text-clash-muted">•</span>
              <span
                className={`font-bold font-mono ${
                  e.isReal ? "text-clash-green" : "text-clash-gold"
                }`}
              >
                +{e.amount}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
