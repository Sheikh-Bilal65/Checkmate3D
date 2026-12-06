"use client";

import { useState } from "react";
import { Award, CheckCircle2, Coins, Gift, Lock, Shield, Sparkles } from "lucide-react";
import confetti from "canvas-confetti";
import { progressionActionApi, type ApiSource } from "@/lib/api";
import { LEVEL_ROADMAP, MISSIONS, levelProgress } from "@/lib/progression";
import { sounds } from "@/lib/sound";
import type { PlayerProfile } from "@/lib/telegram";

interface MasteryPanelProps {
  source: ApiSource;
  profile: PlayerProfile;
  onProfileUpdate: (p: PlayerProfile) => void;
  onNotify: (msg: string) => void;
}

export function MasteryPanel({
  source,
  profile,
  onProfileUpdate,
  onNotify,
}: MasteryPanelProps) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const xpProg = levelProgress(profile.totalXp);

  const handleClaim = async (missionId: string) => {
    setBusyId(missionId);
    try {
      const res = await progressionActionApi(source, { action: "claimMission", missionId });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      sounds.playWin();
      void confetti({ particleCount: 70, spread: 70, origin: { y: 0.6 }, colors: ["#a4eb67", "#f0c44d"] });
      onNotify(`Mission Claimed! +${res.xpGain} XP • +${res.coinGain} Coins`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not claim mission.");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section className="arena-panel" aria-label="Quests, Stage Mastery and Level Unlocks">
      <div className="arena-header-row">
        <div>
          <span className="arena-kicker">XP Powers Real Perks &amp; Skins Across Every Game</span>
          <h2>Quests &amp; Mastery Unlocks</h2>
        </div>
        <span className="accuracy-chip">Lv.{profile.level} · {profile.totalXp} XP{profile.prestige > 0 ? ` · Prestige ${profile.prestige}` : ""}{profile.tournamentWins > 0 ? ` · ${profile.tournamentWins} Tourney Win${profile.tournamentWins > 1 ? "s" : ""}` : ""}</span>
      </div>

      {/* Level Progress Strip */}
      <div className="xp-banner-card">
        <div className="xp-banner-head">
          <strong>Level {profile.level} Progress</strong>
          <span>{xpProg.intoLevel} / {xpProg.neededForNext} XP to Lv.{profile.level + 1}</span>
        </div>
        <div className="xp-track" role="progressbar" aria-valuenow={xpProg.pct} aria-valuemin={0} aria-valuemax={100}>
          <div className="xp-fill" style={{ width: `${Math.max(4, xpProg.pct)}%` }} />
        </div>
        <div className="mastery-stage-pills">
          <span className="wallet-chip">Chess Stage {profile.chessStage}/8</span>
          <span className="wallet-chip">Orbit Sector {Math.min(5, profile.orbitStage)}/5</span>
          <span className="wallet-chip">Vault Floor {Math.min(5, profile.minesStage)}/5</span>
          <span className="wallet-chip">Pulse Stage {Math.min(5, profile.pulseStage)}/5</span>
        </div>
      </div>

      {/* Active Cross-Game Missions */}
      <div className="mastery-section">
        <h3 className="mastery-subhead">
          <Gift size={15} className="text-volt" aria-hidden="true" /> Active Arena Quests
        </h3>
        <div className="mission-grid">
          {MISSIONS.map((m) => {
            const prog = m.progress(profile);
            const pct = Math.min(100, Math.round((prog.current / prog.target) * 100));
            const claimed = profile.claimedMissions.includes(m.id);
            const ready = !claimed && prog.current >= prog.target;
            return (
              <article key={m.id} className={`mission-card ${ready ? "is-ready" : ""} ${claimed ? "is-claimed" : ""}`}>
                <div className="mission-info">
                  <div className="mission-title-row">
                    <strong>{m.title}</strong>
                    <span className="mission-progress-label">{prog.current}/{prog.target}</span>
                  </div>
                  <p>{m.description}</p>
                  <div className="xp-track xp-track-sm">
                    <div className="xp-fill" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="mission-rewards">
                    <span>+{m.rewardXp} XP</span>
                    <span><Coins size={11} /> +{m.rewardCoins}</span>
                    {m.rewardHints > 0 && <span><Sparkles size={11} /> +{m.rewardHints} Hints</span>}
                    {m.rewardShields > 0 && <span><Shield size={11} /> +{m.rewardShields} Shield</span>}
                  </div>
                </div>
                <div>
                  {claimed ? (
                    <span className="equipped-pill"><CheckCircle2 size={13} /> Done</span>
                  ) : ready ? (
                    <button
                      type="button"
                      className="btn-volt-sm"
                      disabled={busyId === m.id}
                      onClick={() => void handleClaim(m.id)}
                    >
                      Claim
                    </button>
                  ) : (
                    <span className="shop-badge">Active</span>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      </div>

      {/* Level Unlocks Roadmap */}
      <div className="mastery-section">
        <h3 className="mastery-subhead">
          <Award size={15} className="text-gold" aria-hidden="true" /> Level Unlocks Roadmap
        </h3>
        <div className="roadmap-grid">
          {LEVEL_ROADMAP.map((tier) => {
            const unlocked = profile.level >= tier.level;
            return (
              <div key={tier.level} className={`roadmap-row ${unlocked ? "is-unlocked" : ""}`}>
                <span className="roadmap-lvl" style={{ borderColor: unlocked ? tier.badgeColor : undefined }}>
                  Lv.{tier.level}
                </span>
                <div className="roadmap-copy">
                  <strong>{tier.title}</strong>
                  <span>{tier.perk}</span>
                </div>
                {unlocked ? (
                  <CheckCircle2 size={16} className="text-volt" aria-label="Unlocked" />
                ) : (
                  <Lock size={14} className="text-muted" aria-label="Locked" />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
