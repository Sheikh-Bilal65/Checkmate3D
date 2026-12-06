"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Share2, Swords, Trophy, Users } from "lucide-react";
import { arenaDuelApi, type ApiSource } from "@/lib/api";
import { buildShareLink, getTelegramWebApp, type ArcadeDuel, type PlayerProfile } from "@/lib/telegram";

interface OnlineDuelPanelProps {
  source: ApiSource;
  gameType: "mines" | "orbit" | "pulse";
  profile: PlayerProfile;
  botUsername?: string;
  extraConfig?: Record<string, unknown>;
  onProfileUpdate: (p: PlayerProfile) => void;
  onDuelStarted?: (duel: ArcadeDuel) => void;
  // Fired whenever the panel's active duel changes (create/join/select, or
  // a lobby refresh that updates its status/scores), so the hosting game
  // component can route play through the server-recorded duel actions.
  onActiveDuelChange?: (duel: ArcadeDuel | null) => void;
  onNotify: (msg: string) => void;
  // When false the lobby poller and BroadcastChannel are torn down, so a
  // hidden tab does not poll. With lazy-mounted tabs only one panel is
  // mounted at a time anyway; this is the belt to those braces.
  isActive?: boolean;
}

const DUEL_STAKES = [50, 100, 250];

export function OnlineDuelPanel({
  source,
  gameType,
  profile,
  botUsername = "",
  extraConfig,
  onProfileUpdate,
  onDuelStarted,
  onActiveDuelChange,
  onNotify,
  isActive = true,
}: OnlineDuelPanelProps) {
  const [openDuels, setOpenDuels] = useState<ArcadeDuel[]>([]);
  const [myDuels, setMyDuels] = useState<ArcadeDuel[]>([]);
  const [activeDuel, setActiveDuel] = useState<ArcadeDuel | null>(null);
  const [stake, setStake] = useState(50);
  const [busy, setBusy] = useState(false);
  const lastSentDuelRef = useRef("");

  const updateActiveDuel = useCallback(
    (duel: ArcadeDuel | null) => {
      setActiveDuel(duel);
      const key = duel ? JSON.stringify([duel.duelId, duel.status, duel.creatorScore, duel.challengerScore, duel.winnerId]) : "";
      if (key !== lastSentDuelRef.current) {
        lastSentDuelRef.current = key;
        onActiveDuelChange?.(duel);
      }
    },
    [onActiveDuelChange]
  );

  const loadLobby = useCallback(() => {
    arenaDuelApi(source, { action: "lobby", gameType })
      .then((res) => {
        if (Array.isArray(res.openDuels)) setOpenDuels(res.openDuels as ArcadeDuel[]);
        if (Array.isArray(res.myDuels)) {
          const list = res.myDuels as ArcadeDuel[];
          setMyDuels(list);
          if (activeDuel) {
            const refreshed = list.find((d) => d.duelId === activeDuel.duelId);
            if (refreshed) updateActiveDuel(refreshed);
          }
        }
      })
      .catch(() => undefined);
  }, [source, gameType, activeDuel, updateActiveDuel]);

  // One shared lobby poller per mounted panel: paused (timer + channel
  // torn down) while the tab is hidden, so three mounted panels never poll
  // at once. Lazy mounting in ClashGameRoom means at most one panel is
  // mounted at a time; this also covers tabs kept mounted after a visit.
  useEffect(() => {
    if (!isActive) return;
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
  }, [loadLobby, isActive]);

  const handleCreate = async () => {
    setBusy(true);
    try {
      const res = await arenaDuelApi(source, { action: "create", gameType, wager: stake, ...(extraConfig ?? {}) });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      const created = res.duel as ArcadeDuel;
      updateActiveDuel(created);
      onDuelStarted?.(created);
      loadLobby();
      onNotify(`Online ${gameType.toUpperCase()} Duel created (${stake} Coins)! Play the duel game — your score is recorded automatically.`);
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
      updateActiveDuel(joined);
      onDuelStarted?.(joined);
      loadLobby();
      onNotify(`Joined ${joined.creatorName}'s ${joined.wager}-Coin Duel! Play the duel game — your score is recorded automatically.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not join duel.");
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

      <p className="duel-auto-note">
        Scores are recorded automatically as you play the duel game (mines reveals, orbit cashout, pulse taps) — there is nothing to submit.
      </p>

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
            <button key={d.duelId} type="button" className="pvp-item" onClick={() => updateActiveDuel(d)}>
              <span>{d.creatorName} vs {d.challengerName} ({d.wager * 2} Pot)</span>
              <small>{d.status === "finished" ? (d.winnerId === profile.userId ? "Won" : "Done") : "Open"}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
