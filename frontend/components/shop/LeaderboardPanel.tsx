"use client";

import { useEffect, useState } from "react";
import { Crown, RefreshCw, Trophy } from "lucide-react";
import { getLeaderboardApi, type ApiSource, type LeaderboardEntry, type LeaderboardResponse, type TournamentStandingEntry } from "@/lib/api";

interface LeaderboardPanelProps {
  source: ApiSource;
  isActive: boolean;
}

type BoardCategory = "chess" | "xp" | "coins" | "sequence" | "weekly-tournament" | "weekly-season";

export function LeaderboardPanel({ source, isActive }: LeaderboardPanelProps) {
  const [cat, setCat] = useState<BoardCategory>("chess");
  const [data, setData] = useState<LeaderboardResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    getLeaderboardApi(source)
      .then((res) => setData(res))
      .catch(() => undefined)
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (isActive) load();
  }, [isActive, source]);

  const isWeekly = cat === "weekly-tournament" || cat === "weekly-season";
  const rows: LeaderboardEntry[] = data && !isWeekly ? data[cat] : [];
  const weeklyTournament: TournamentStandingEntry[] = data?.weekly?.tournament || [];
  const weeklySeason: LeaderboardEntry[] = data?.weekly?.season || [];

  return (
    <section className="arena-panel" aria-label="Global Leaderboards">
      <div className="arena-header-row">
        <div>
          <span className="arena-kicker">Server-Verified Standings</span>
          <h2>Hall of Clash</h2>
        </div>
        <button type="button" className="btn-ghost-sm" onClick={load} disabled={loading}>
          <RefreshCw size={14} className={loading ? "spin" : ""} aria-hidden="true" /> Refresh
        </button>
      </div>

      <div className="submode-bar" role="tablist" aria-label="Leaderboard categories">
        {[
          { id: "chess" as const, label: "Chess ELO" },
          { id: "sequence" as const, label: "Sequence Echo" },
          { id: "xp" as const, label: "Rank XP" },
          { id: "coins" as const, label: "Arcade Coins" },
          { id: "weekly-tournament" as const, label: "Weekly Tourney" },
          { id: "weekly-season" as const, label: "Season XP" },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={cat === t.id}
            className={cat === t.id ? "is-active" : ""}
            onClick={() => setCat(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="leader-table" role="region" aria-label="Leaderboard rankings">
        {cat === "weekly-tournament" ? (
          weeklyTournament.length === 0 ? (
            <p className="empty-state-note">No tournament entries this week — win a rated PvP game to take the lead.</p>
          ) : (
            weeklyTournament.map((s, idx) => {
              const isMe = data?.viewerId === s.userId;
              return (
                <div key={s.userId} className={`leader-row ${isMe ? "is-me" : ""}`}>
                  <span className="leader-rank">{idx === 0 ? <Trophy size={15} className="text-gold" aria-hidden="true" /> : `#${idx + 1}`}</span>
                  <span className="leader-name">{s.displayName}</span>
                  <strong className="leader-score">{s.points} pts · {s.wins}W {s.draws}D</strong>
                </div>
              );
            })
          )
        ) : cat === "weekly-season" ? (
          weeklySeason.length === 0 ? (
            <p className="empty-state-note">No season XP yet this season — play any mode to earn it.</p>
          ) : (
            weeklySeason.map((row, idx) => {
              const isVip = row.equippedFrame === "crown_vip";
              const isMe = data?.viewerId === row.userId;
              return (
                <div key={row.userId} className={`leader-row ${isMe ? "is-me" : ""} ${isVip ? "is-vip" : ""}`}>
                  <span className="leader-rank">{idx === 0 ? <Trophy size={15} className="text-gold" aria-hidden="true" /> : `#${idx + 1}`}</span>
                  <span className="leader-name">{isVip && <Crown size={14} className="text-gold" aria-hidden="true" />}{row.displayName}</span>
                  <strong className="leader-score">{row.seasonXp ?? 0} Season XP</strong>
                </div>
              );
            })
          )
        ) : rows.length === 0 ? (
          <p className="empty-state-note">Play a ranked PvP Chess match, Sequence Echo, or Arcade game to claim #1.</p>
        ) : (
          rows.map((row, idx) => {
            const isVip = row.equippedFrame === "crown_vip";
            const isMe = data?.viewerId === row.userId;
            const metric =
              cat === "chess"
                ? `${row.chessElo} ELO`
                : cat === "sequence"
                  ? `Round ${row.bestSequenceScore}`
                  : cat === "xp"
                    ? `Lv.${row.level} (${row.totalXp} XP)`
                    : `${row.coins.toLocaleString()} Coins`;

            return (
              <div key={row.userId} className={`leader-row ${isMe ? "is-me" : ""} ${isVip ? "is-vip" : ""}`}>
                <span className="leader-rank">
                  {idx === 0 ? <Trophy size={15} className="text-gold" aria-hidden="true" /> : `#${idx + 1}`}
                </span>
                <span className="leader-name">
                  {isVip && <Crown size={14} className="text-gold" aria-hidden="true" />}
                  {row.displayName}
                </span>
                <strong className="leader-score">{metric}</strong>
              </div>
            );
          })
        )}
      </div>
    </section>
  );
}
