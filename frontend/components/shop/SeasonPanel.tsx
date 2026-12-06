"use client";

import { useCallback, useEffect, useState } from "react";
import { Award, CheckCircle2, Coins, Crown, Gift, Lock, Sparkles, Trophy } from "lucide-react";
import confetti from "canvas-confetti";
import { seasonActionApi, type ApiSource, type SeasonStatus } from "@/lib/api";
import { sounds } from "@/lib/sound";
import type { PlayerProfile } from "@/lib/telegram";

// Season panel: renders ONLY what the server returns (seasonAction status).
// Tier rewards, mission progress, achievements and prestige are all
// server-derived — the client never computes a reward. Claims go through
// seasonAction and the server pays at most once via the rewardLedger.
interface SeasonPanelProps {
  source: ApiSource;
  profile: PlayerProfile;
  onProfileUpdate: (p: PlayerProfile) => void;
  onNotify: (msg: string) => void;
  onOpenShop: (category?: string) => void;
}

export function SeasonPanel({ source, profile, onProfileUpdate, onNotify, onOpenShop }: SeasonPanelProps) {
  const [data, setData] = useState<SeasonStatus | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    seasonActionApi(source, { action: "status" })
      .then((res) => setData(res as unknown as SeasonStatus))
      .catch((err) => onNotify(err instanceof Error ? err.message : "Could not load the season."))
      .finally(() => setLoading(false));
  }, [source, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const claim = async (key: string, payload: Record<string, unknown>, label: string) => {
    setBusy(key);
    try {
      const res = await seasonActionApi(source, payload);
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      sounds.playWin();
      void confetti({ particleCount: 70, spread: 70, origin: { y: 0.6 }, colors: ["#a4eb67", "#f0c44d"] });
      onNotify(label);
      load();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not claim.");
    } finally {
      setBusy(null);
    }
  };

  const seasonXp = data?.seasonXp ?? profile.seasonXp ?? 0;
  const tier = data?.tier ?? 0;
  const intoTier = seasonXp - tier * 100;
  const season = data?.season;

  return (
    <section className="arena-panel" aria-label="Season, missions and achievements">
      <div className="arena-header-row">
        <div>
          <span className="arena-kicker">6-Week Season · Free + Premium Tracks</span>
          <h2>{season?.name || "Season 1 — Crown Rising"}</h2>
        </div>
        <span className="accuracy-chip">
          Tier {tier}/30 · {seasonXp} Season XP
          {profile.prestige > 0 ? ` · Prestige ${profile.prestige}` : ""}
        </span>
      </div>

      {loading && !data ? (
        <p className="empty-state-note">Loading season…</p>
      ) : (
        <>
          <div className="xp-banner-card">
            <div className="xp-banner-head">
              <strong>Season Tier {tier}</strong>
              <span>{intoTier} / 100 XP to Tier {Math.min(30, tier + 1)}</span>
            </div>
            <div className="xp-track" role="progressbar" aria-valuenow={Math.min(100, intoTier)} aria-valuemin={0} aria-valuemax={100} aria-label="Season tier progress">
              <div className="xp-fill" style={{ width: `${Math.max(4, Math.min(100, intoTier))}%` }} />
            </div>
            <div className="mastery-stage-pills">
              <span className="wallet-chip">{data?.seasonPass ? "Season Pass owned" : "Free track"}</span>
              {season && <span className="wallet-chip">Ends {new Date(season.endsAt * 1000).toLocaleDateString()}</span>}
              {!data?.seasonPass && source === "telegram" && (
                <button type="button" className="btn-volt-sm" onClick={() => onOpenShop("feature")}>
                  <Crown size={13} aria-hidden="true" /> Get Season Pass · 199 Stars
                </button>
              )}
            </div>
          </div>

          {/* Daily + Weekly missions */}
          <div className="mastery-section">
            <h3 className="mastery-subhead"><Gift size={15} className="text-volt" aria-hidden="true" /> Daily Missions — refresh every UTC day</h3>
            <div className="mission-grid">
              {(data?.daily || []).map((m) => (
                <article key={m.id} className={`mission-card ${m.complete && !m.claimed ? "is-ready" : ""} ${m.claimed ? "is-claimed" : ""}`}>
                  <div className="mission-info">
                    <div className="mission-title-row"><strong>{m.title}</strong><span className="mission-progress-label">{m.current}/{m.target}</span></div>
                    <div className="xp-track xp-track-sm"><div className="xp-fill" style={{ width: `${Math.min(100, Math.round((m.current / m.target) * 100))}%` }} /></div>
                    <div className="mission-rewards"><span>+{m.rewardXp} XP</span><span><Coins size={11} /> +{m.rewardCoins}</span></div>
                  </div>
                  <div>
                    {m.claimed ? <span className="equipped-pill"><CheckCircle2 size={13} /> Done</span>
                    : m.complete ? <button type="button" className="btn-volt-sm" disabled={busy === m.id} onClick={() => void claim(m.id, { action: "claimDaily", missionId: m.id }, `Daily mission claimed! +${m.rewardXp} XP • +${m.rewardCoins} Coins`)}>Claim</button>
                    : <span className="shop-badge">Active</span>}
                  </div>
                </article>
              ))}
              {(!data?.daily || data.daily.length === 0) && <p className="empty-state-note">Daily missions need Telegram — open Checkmate3D in Telegram to earn them.</p>}
            </div>
          </div>

          <div className="mastery-section">
            <h3 className="mastery-subhead"><Gift size={15} className="text-volt" aria-hidden="true" /> Weekly Missions</h3>
            <div className="mission-grid">
              {(data?.weekly || []).map((m) => (
                <article key={m.id} className={`mission-card ${m.complete && !m.claimed ? "is-ready" : ""} ${m.claimed ? "is-claimed" : ""}`}>
                  <div className="mission-info">
                    <div className="mission-title-row"><strong>{m.title}</strong><span className="mission-progress-label">{m.current}/{m.target}</span></div>
                    <div className="xp-track xp-track-sm"><div className="xp-fill" style={{ width: `${Math.min(100, Math.round((m.current / m.target) * 100))}%` }} /></div>
                    <div className="mission-rewards"><span>+{m.rewardXp} XP</span><span><Coins size={11} /> +{m.rewardCoins}</span></div>
                  </div>
                  <div>
                    {m.claimed ? <span className="equipped-pill"><CheckCircle2 size={13} /> Done</span>
                    : m.complete ? <button type="button" className="btn-volt-sm" disabled={busy === m.id} onClick={() => void claim(m.id, { action: "claimWeekly", missionId: m.id }, `Weekly mission claimed! +${m.rewardXp} XP • +${m.rewardCoins} Coins`)}>Claim</button>
                    : <span className="shop-badge">Active</span>}
                  </div>
                </article>
              ))}
            </div>
          </div>

          {/* Season tiers */}
          <div className="mastery-section">
            <h3 className="mastery-subhead"><Trophy size={15} className="text-gold" aria-hidden="true" /> Season Tiers — free track, premium with the Season Pass</h3>
            <div className="roadmap-grid">
              {(data?.tiers || []).map((t) => {
                const freeDone = t.free.claimed;
                const freeReady = tier >= t.tier && !freeDone;
                const premDone = t.premium.claimed;
                const premReady = tier >= t.tier && data?.seasonPass && !premDone;
                return (
                  <div key={t.tier} className={`roadmap-row ${tier >= t.tier ? "is-unlocked" : ""}`}>
                    <span className="roadmap-lvl">T{t.tier}</span>
                    <div className="roadmap-copy">
                      <strong>Free: +{t.free.coins} Coins{ t.free.hints ? ` · +${t.free.hints} Hints` : ""}{ t.free.shields ? ` · +${t.free.shields} Shield` : ""}</strong>
                      <span>Premium: +{t.premium.coins} Coins{ t.premium.hints ? ` · +${t.premium.hints} Hints` : ""}{ t.premium.itemIds.length ? ` · ${t.premium.itemIds.join(", ")}` : ""}</span>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexDirection: "column", alignItems: "flex-end" }}>
                      {freeDone ? <span className="equipped-pill"><CheckCircle2 size={13} /> Free done</span>
                      : freeReady ? <button type="button" className="btn-volt-sm" disabled={busy === `free-${t.tier}`} onClick={() => void claim(`free-${t.tier}`, { action: "claimTier", tier: t.tier, track: "free" }, `Tier ${t.tier} free reward claimed!`)}>Claim</button>
                      : <Lock size={14} className="text-muted" aria-label="Locked" />}
                      {premDone ? <span className="equipped-pill"><CheckCircle2 size={13} /> Premium done</span>
                      : premReady ? <button type="button" className="btn-volt-sm" disabled={busy === `prem-${t.tier}`} onClick={() => void claim(`prem-${t.tier}`, { action: "claimTier", tier: t.tier, track: "premium" }, `Tier ${t.tier} premium reward claimed!`)}>Claim</button>
                      : data?.seasonPass ? <span className="shop-badge">Premium locked</span> : <span className="shop-badge">Pass only</span>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Achievements */}
          <div className="mastery-section">
            <h3 className="mastery-subhead"><Award size={15} className="text-gold" aria-hidden="true" /> Achievements</h3>
            <div className="mission-grid">
              {(data?.achievements || []).map((a) => (
                <article key={a.id} className={`mission-card ${a.complete && !a.claimed ? "is-ready" : ""} ${a.claimed ? "is-claimed" : ""}`}>
                  <div className="mission-info">
                    <div className="mission-title-row"><strong>{a.title}</strong><span className="mission-progress-label"><Coins size={11} /> +{a.rewardCoins}</span></div>
                    <p>{a.description}</p>
                  </div>
                  <div>
                    {a.claimed ? <span className="equipped-pill"><CheckCircle2 size={13} /> Done</span>
                    : a.complete ? <button type="button" className="btn-volt-sm" disabled={busy === a.id} onClick={() => void claim(a.id, { action: "claimAchievement", achievementId: a.id }, `Achievement claimed! +${a.rewardCoins} Coins`)}>Claim</button>
                    : <span className="shop-badge">Locked</span>}
                  </div>
                </article>
              ))}
            </div>
          </div>

          {/* Prestige */}
          <div className="mastery-section">
            <h3 className="mastery-subhead"><Sparkles size={15} className="text-volt" aria-hidden="true" /> Prestige — after Level 10</h3>
            <p className="empty-state-note">
              Prestige {profile.prestige > 0 ? profile.prestige : 0} · {data?.prestigeAvailable
                ? "You can prestige now: lifetime XP resets to 0 (Level 1) and you keep coins, Elo, stats, unlocked items and Season XP — plus a permanent prestige badge."
                : `Next prestige at ${data?.prestigeNextXp ?? 5500} lifetime XP.`}
            </p>
            {data?.prestigeAvailable && (
              <button
                type="button"
                className="btn-volt-sm"
                disabled={busy === "prestige"}
                onClick={() => void claim("prestige", { action: "prestige" }, "Prestiged! Welcome back to Level 1, legend.")}
              >
                Prestige Now
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}
