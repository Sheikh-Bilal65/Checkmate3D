"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Crown, Medal, Trophy } from "lucide-react";
import confetti from "canvas-confetti";
import { tournamentActionApi, type ApiSource, type TournamentStatus } from "@/lib/api";
import { sounds } from "@/lib/sound";
import type { PlayerProfile } from "@/lib/telegram";

// Weekly tournament panel: standings and prizes are server-computed from
// settled PvP results. Registration and prize claims go through
// tournamentAction; prizes pay at most once via the rewardLedger.
interface TournamentPanelProps {
  source: ApiSource;
  profile: PlayerProfile;
  onProfileUpdate: (p: PlayerProfile) => void;
  onNotify: (msg: string) => void;
}

function formatRemaining(seconds: number) {
  if (!seconds || seconds <= 0) return "ended";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  if (d > 0) return `${d}d ${h}h left`;
  if (h > 0) return `${h}h ${m}m left`;
  return `${m}m left`;
}

export function TournamentPanel({ source, profile, onProfileUpdate, onNotify }: TournamentPanelProps) {
  const [data, setData] = useState<TournamentStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    tournamentActionApi(source, { action: "status" })
      .then((res) => setData(res as unknown as TournamentStatus))
      .catch((err) => onNotify(err instanceof Error ? err.message : "Could not load the tournament."))
      .finally(() => setLoading(false));
  }, [source, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const register = async () => {
    setBusy(true);
    try {
      const res = await tournamentActionApi(source, { action: "register" });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      onNotify("Registered for this week's tournament! Win rated PvP games to climb.");
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not register.");
    } finally {
      setBusy(false);
    }
  };

  const claimPrize = async () => {
    setBusy(true);
    try {
      const res = await tournamentActionApi(source, { action: "claimPrize" });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      sounds.playWin();
      void confetti({ particleCount: 90, spread: 80, origin: { y: 0.6 }, colors: ["#f0c44d", "#a4eb67", "#c9a9ff"] });
      onNotify(`Tournament prize claimed! Rank ${res.rank} — +${res.coins} Coins${res.itemId ? ` · ${res.itemId}` : ""}.`);
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not claim the prize.");
    } finally {
      setBusy(false);
    }
  };

  const t = data?.tournament;
  const myEntry = data?.myEntry;

  return (
    <section className="arena-panel" aria-label="Weekly tournament">
      <div className="arena-header-row">
        <div>
          <span className="arena-kicker">Weekly Tournament · Free Entry · Win 3 · Draw 1</span>
          <h2>Crown Cup — Week {t?.weekId || "…"}</h2>
        </div>
        <span className="accuracy-chip">{t ? formatRemaining(t.secondsRemaining) : "Loading…"}</span>
      </div>

      {loading && !data ? (
        <p className="empty-state-note">Loading tournament…</p>
      ) : (
        <>
          <p className="empty-state-note">
            Points come only from rated PvP results during the week — wins 3, draws 1. Free entry, no Stars.
            Top 10 earn Coins and the top 3 earn exclusive cosmetic skins.
            {profile.tournamentWins > 0 ? ` You have ${profile.tournamentWins} tournament win${profile.tournamentWins > 1 ? "s" : ""}.` : ""}
          </p>

          <div className="mastery-stage-pills" style={{ marginBottom: 12 }}>
            {myEntry ? (
              <span className="wallet-chip">Registered · {myEntry.points} pts · Rank {data?.myRank ?? "—"}</span>
            ) : (
              <button type="button" className="btn-volt-sm" disabled={busy || source !== "telegram"} onClick={() => void register()}>
                <Trophy size={13} aria-hidden="true" /> Register — Free
              </button>
            )}
            {t?.ended && myEntry && (
              <button type="button" className="btn-volt-sm" disabled={busy} onClick={() => void claimPrize()}>
                <Medal size={13} aria-hidden="true" /> Claim Prize
              </button>
            )}
            {source !== "telegram" && <span className="wallet-chip">Tournaments need Telegram</span>}
          </div>

          <div className="mastery-section">
            <h3 className="mastery-subhead"><Crown size={15} className="text-gold" aria-hidden="true" /> Standings</h3>
            {(data?.standings || []).length === 0 ? (
              <p className="empty-state-note">No entries yet this week — register and win a rated PvP game to take the lead.</p>
            ) : (
              <div className="leaderboard-table-wrap">
                <table className="leaderboard-table">
                  <thead>
                    <tr><th>#</th><th>Player</th><th>Pts</th><th>W</th><th>D</th><th>L</th></tr>
                  </thead>
                  <tbody>
                    {(data?.standings || []).map((s) => {
                      const isMe = profile.userId === s.userId;
                      const rowClass = isMe ? "leaderboard-row-me" : "";
                      return (
                        <tr key={s.userId} className={rowClass}>
                          <td>{s.rank}</td>
                          <td>{s.displayName}{isMe ? " (You)" : ""}</td>
                          <td>{s.points}</td>
                          <td>{s.wins}</td>
                          <td>{s.draws}</td>
                          <td>{s.losses}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="mastery-section">
            <h3 className="mastery-subhead"><CheckCircle2 size={15} className="text-volt" aria-hidden="true" /> Prize Preview</h3>
            <ul className="leaderboard-meta" style={{ lineHeight: 1.9 }}>
              <li><strong>Rank 1:</strong> crown_vip frame · +500 Coins · +1 Tournament Win</li>
              <li><strong>Rank 2:</strong> imperial_marble skin · +300 Coins</li>
              <li><strong>Rank 3:</strong> cyber_emerald skin · +200 Coins</li>
              <li><strong>Ranks 4–10:</strong> +150 Coins</li>
            </ul>
          </div>
        </>
      )}
    </section>
  );
}
