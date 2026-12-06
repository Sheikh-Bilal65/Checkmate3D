"use client";

import { useCallback, useEffect, useState } from "react";
import { RefreshCw, Share2, Swords, Trophy, Users } from "lucide-react";
import { arenaDuelApi, type ApiSource } from "@/lib/api";
import { buildShareLink, getTelegramWebApp, type ArcadeDuel, type PlayerProfile } from "@/lib/telegram";

interface OnlineDuelPanelProps {
  source: ApiSource;
  gameType: "mines" | "orbit" | "pulse";
  profile: PlayerProfile;
  botUsername?: string;
  activePlayScore?: number | null;
  playScoreLabel?: string;
  extraConfig?: Record<string, unknown>;
  onProfileUpdate: (p: PlayerProfile) => void;
  onDuelStarted?: (duel: ArcadeDuel) => void;
  onNotify: (msg: string) => void;
}

const DUEL_STAKES = [50, 100, 250];

export function OnlineDuelPanel({
  source,
  gameType,
  profile,
  botUsername = "",
  activePlayScore = null,
  playScoreLabel = "Score",
  extraConfig,
  onProfileUpdate,
  onDuelStarted,
  onNotify,
}: OnlineDuelPanelProps) {
  const [openDuels, setOpenDuels] = useState<ArcadeDuel[]>([]);
  const [myDuels, setMyDuels] = useState<ArcadeDuel[]>([]);
  const [activeDuel, setActiveDuel] = useState<ArcadeDuel | null>(null);
  const [stake, setStake] = useState(50);
  const [busy, setBusy] = useState(false);

  const loadLobby = useCallback(() => {
    arenaDuelApi(source, { action: "lobby", gameType })
      .then((res) => {
        if (Array.isArray(res.openDuels)) setOpenDuels(res.openDuels as ArcadeDuel[]);
        if (Array.isArray(res.myDuels)) {
          const list = res.myDuels as ArcadeDuel[];
          setMyDuels(list);
          if (activeDuel) {
            const refreshed = list.find((d) => d.duelId === activeDuel.duelId);
            if (refreshed) setActiveDuel(refreshed);
          }
        }
      })
      .catch(() => undefined);
  }, [source, gameType, activeDuel]);

  useEffect(() => {
    loadLobby();
    const timer = window.setInterval(() => {
      if (!document.hidden) loadLobby();
    }, 5000);
    const onMsg = () => loadLobby();
    let ch: BroadcastChannel | null = null;
    try {
      ch = new BroadcastChannel("clash99_online_sync");
      ch.addEventListener("message", onMsg);
    } catch {
      ch = null;
    }
    return () => {
      window.clearInterval(timer);
      if (ch) {
        ch.removeEventListener("message", onMsg);
        ch.close();
      }
    };
  }, [loadLobby]);

  const handleCreate = async () => {
    setBusy(true);
    try {
      const res = await arenaDuelApi(source, { action: "create", gameType, wager: stake, ...(extraConfig ?? {}) });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      const created = res.duel as ArcadeDuel;
      setActiveDuel(created);
      onDuelStarted?.(created);
      loadLobby();
      onNotify(`Online ${gameType.toUpperCase()} Duel created (${stake} Coins)! Play to lock your score.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not create duel.");
    } finally {
      setBusy(false);
    }
  };

  const handleJoin = async (duelId: string) => {
    setBusy(true);
    try {
      const res = await arenaDuelApi(source, { action: "join", gameType, duelId });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      const joined = res.duel as ArcadeDuel;
      setActiveDuel(joined);
      onDuelStarted?.(joined);
      loadLobby();
      onNotify(`Joined ${joined.creatorName}'s ${joined.wager}-Coin Duel! Same seed active.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not join duel.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitMyScore = async () => {
    if (!activeDuel || activePlayScore === null) return;
    setBusy(true);
    try {
      const res = await arenaDuelApi(source, { action: "submit", duelId: activeDuel.duelId, score: activePlayScore });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      const updated = res.duel as ArcadeDuel;
      setActiveDuel(updated);
      loadLobby();
      if (updated.status === "finished") {
        if (updated.winnerId === profile.userId) onNotify(`Duel Victory! Won +${updated.wager * 2} Coins!`);
        else if (updated.winnerId === 0) onNotify("Duel tied! Stakes refunded.");
        else onNotify("Opponent beat your duel score.");
      } else {
        onNotify(`Locked score (${activePlayScore}). Waiting for opponent!`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not submit duel score.");
    } finally {
      setBusy(false);
    }
  };

  const shareDuel = (duel: ArcadeDuel) => {
    const link = buildShareLink(botUsername, `${duel.gameType}_${duel.duelId}`);
    const text = `Join my ${duel.wager}-Coin Online ${gameType.toUpperCase()} Duel on Checkmate3D! Same fair seed:`;
    const tg = getTelegramWebApp();
    if (tg?.openTelegramLink) {
      tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`);
      return;
    }
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(`${text} ${link}`).then(() => onNotify("Online duel invite copied!"));
    }
  };

  const mySubmitted = activeDuel
    ? (activeDuel.creatorId === profile.userId ? activeDuel.creatorScore >= 0 : activeDuel.challengerScore >= 0)
    : false;

  return (
    <div className="duel-panel">
      <div className="duel-panel-head">
        <strong>
          <Swords size={14} className="text-volt" aria-hidden="true" /> Online 1v1 Shared-Seed Duels
        </strong>
        <button type="button" className="btn-ghost-xs" onClick={loadLobby}>
          <RefreshCw size={12} aria-hidden="true" /> Sync Lobby
        </button>
      </div>

      <div className="duel-create-row">
        <div className="chip-row">
          {DUEL_STAKES.map((s) => (
            <button key={s} type="button" className={`chip-btn ${stake === s ? "is-active" : ""}`} onClick={() => setStake(s)}>
              {s}
            </button>
          ))}
        </div>
        <button type="button" className="btn-volt-sm" disabled={busy || profile.coins < stake} onClick={() => void handleCreate()}>
          <Users size={13} aria-hidden="true" /> Host {stake}-Coin Duel
        </button>
      </div>

      {activeDuel && (
        <div className="duel-active-box">
          <div className="duel-active-meta">
            <span>
              <strong>{activeDuel.creatorName}</strong> vs <strong>{activeDuel.challengerName}</strong> · Pot {activeDuel.wager * 2} Coins
            </span>
            <small>
              {activeDuel.creatorScore >= 0 ? `${activeDuel.creatorName}: ${activeDuel.creatorScore}` : `${activeDuel.creatorName}: pending`} ·{" "}
              {activeDuel.challengerScore >= 0 ? `${activeDuel.challengerName}: ${activeDuel.challengerScore}` : `${activeDuel.challengerName}: pending`}
            </small>
          </div>
          <div className="chess-action-pills">
            {activeDuel.status === "waiting" && (
              <button type="button" className="btn-ghost-xs" onClick={() => shareDuel(activeDuel)}>
                <Share2 size={12} /> Share
              </button>
            )}
            {!mySubmitted && activeDuel.status !== "finished" && activePlayScore !== null && (
              <button type="button" className="btn-primary-sm" disabled={busy} onClick={() => void handleSubmitMyScore()}>
                Submit {playScoreLabel}: {activePlayScore}
              </button>
            )}
            {activeDuel.status === "finished" && (
              <span className="accuracy-chip">
                <Trophy size={12} />{" "}
                {activeDuel.winnerId === profile.userId ? "You Won!" : activeDuel.winnerId === 0 ? "Draw" : "Rival Won"}
              </span>
            )}
          </div>
        </div>
      )}

      {openDuels.length > 0 && (
        <div className="duel-list">
          <span className="control-label">Open Online Seats ({openDuels.length})</span>
          {openDuels.slice(0, 4).map((d) => (
            <div key={d.duelId} className="pvp-item">
              <span>{d.creatorName} · {d.wager} Coins</span>
              <button type="button" className="btn-volt-sm" disabled={busy || profile.coins < d.wager} onClick={() => void handleJoin(d.duelId)}>
                Accept {d.wager}
              </button>
            </div>
          ))}
        </div>
      )}

      {myDuels.length > 0 && !activeDuel && (
        <div className="duel-list">
          <span className="control-label">Your Recent Duels</span>
          {myDuels.slice(0, 3).map((d) => (
            <button key={d.duelId} type="button" className="pvp-item" onClick={() => setActiveDuel(d)}>
              <span>{d.creatorName} vs {d.challengerName} ({d.wager * 2} Pot)</span>
              <small>{d.status === "finished" ? (d.winnerId === profile.userId ? "Won" : "Done") : "Open"}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
