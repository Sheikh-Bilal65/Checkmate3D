"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { Brain, ShieldAlert, Star, Target, Zap } from "lucide-react";
import { OnlineDuelPanel } from "@/components/OnlineDuelPanel";
import { claimDailyRunApi, pulseActionApi, type ApiSource } from "@/lib/api";
import { PULSE_STAGES } from "@/lib/progression";
import { sounds } from "@/lib/sound";
import type { PlayerProfile } from "@/lib/telegram";

type PulseMode = "sequence" | "trap" | "sprint";

interface PulseArena3DProps {
  source: ApiSource;
  profile: PlayerProfile;
  botUsername?: string;
  onProfileUpdate: (p: PlayerProfile) => void;
  onNotify: (msg: string) => void;
}

const PAD_COLORS = [
  { id: 0, label: "Volt", cls: "pad-volt" },
  { id: 1, label: "Gold", cls: "pad-gold" },
  { id: 2, label: "Cyan", cls: "pad-cyan" },
  { id: 3, label: "Coral", cls: "pad-coral" },
];

export function PulseArena3D({
  source,
  profile,
  botUsername = "",
  onProfileUpdate,
  onNotify,
}: PulseArena3DProps) {
  const [mode, setMode] = useState<PulseMode>("sequence");

  // Mode 1: Sequence Echo (Server-Verified Pattern Memory)
  const [seqRunId, setSeqRunId] = useState<string | null>(null);
  const [seqPattern, setSeqPattern] = useState<number[]>([]);
  const [seqPhase, setSeqPhase] = useState<"idle" | "showing" | "input" | "lost">("idle");
  const [litPad, setLitPad] = useState<number | null>(null);
  const [userTaps, setUserTaps] = useState<number[]>([]);
  const [seqScore, setSeqScore] = useState(0);

  // Mode 2: Trap Matrix (25-sec speed + decoy discipline)
  const [trapActive, setTrapActive] = useState(false);
  const [trapTimeLeft, setTrapTimeLeft] = useState(25);
  const [trapScore, setTrapScore] = useState(0);
  const [trapTarget, setTrapTarget] = useState<{ idx: number; kind: "volt" | "red" | "gold" } | null>(null);

  // Mode 3: Precision 5-Pulse Sprint (rAF + onPointerDown!)
  const [sprintPhase, setSprintPhase] = useState<"ready" | "waiting" | "signal" | "between" | "done">("ready");
  const [sprintTimes, setSprintTimes] = useState<Array<number | null>>([]);
  const [sprintMsg, setSprintMsg] = useState("Tap to start your 5-signal daily reflex run.");
  const cueTimeRef = useRef(0);
  const sprintResultsRef = useRef<Array<number | null>>([]);

  // Play Sequence Pattern (accelerates cleanly as sequence grows)
  const playPattern = useCallback((pattern: number[]) => {
    setSeqPhase("showing");
    setUserTaps([]);
    const stepMs = Math.max(220, 390 - pattern.length * 16);
    const litMs = Math.max(150, 260 - pattern.length * 8);
    pattern.forEach((pad, idx) => {
      window.setTimeout(() => {
        setLitPad(pad);
        sounds.playPulseTone(pad);
        window.setTimeout(() => {
          setLitPad((cur) => (cur === pad ? null : cur));
          if (idx === pattern.length - 1) {
            setSeqPhase("input");
          }
        }, litMs);
      }, idx * stepMs + 160);
    });
  }, []);

  const startSequence = async () => {
    try {
      const res = await pulseActionApi(source, { action: "startSequence" });
      setSeqRunId(String(res.runId));
      setSeqScore(0);
      const pattern = (res.pattern as number[]) || [0, 1, 2];
      setSeqPattern(pattern);
      playPattern(pattern);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not start sequence.");
    }
  };

  const handlePadPress = async (padId: number) => {
    if (seqPhase !== "input" || !seqRunId) return;
    sounds.playPulseTone(padId);
    setLitPad(padId);
    window.setTimeout(() => setLitPad((cur) => (cur === padId ? null : cur)), 160);

    const nextTaps = [...userTaps, padId];
    setUserTaps(nextTaps);

    if (nextTaps.length === seqPattern.length) {
      setSeqPhase("showing");
      try {
        const res = await pulseActionApi(source, { action: "submitSequence", runId: seqRunId, taps: nextTaps });
        if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
        if (!res.ok) {
          sounds.playPulseTrap();
          setSeqPhase("lost");
          onNotify(`Pattern broken at round ${seqScore + 1}! Final score: ${seqScore}`);
          return;
        }
        const nextScore = Number(res.score || seqScore + 1);
        setSeqScore(nextScore);
        if (res.stageCleared) {
          sounds.playWin();
          void confetti({ particleCount: 70, spread: 70, origin: { y: 0.6 } });
          onNotify(`Pulse Stage ${res.clearedStageNumber} Cleared! +${res.coinReward} Coins • +${res.xpReward} XP`);
        }
        if (res.gameOver) {
          sounds.playWin();
          void confetti({ particleCount: 70, spread: 70, origin: { y: 0.65 } });
          setSeqPhase("idle");
          onNotify(`Cleared all rounds! +${res.coinReward} Coins`);
        } else {
          const nextPattern = (res.nextPattern as number[]) || [];
          setSeqPattern(nextPattern);
          window.setTimeout(() => playPattern(nextPattern), 450);
        }
      } catch (err) {
        setSeqPhase("lost");
        onNotify(err instanceof Error ? err.message : "Sequence error.");
      }
    }
  };

  // Trap Matrix Loop
  useEffect(() => {
    if (!trapActive) return;
    const spawn = () => {
      const idx = Math.floor(Math.random() * 9);
      const r = Math.random();
      const kind = r < 0.16 ? "gold" : r < 0.44 ? "red" : "volt";
      setTrapTarget({ idx, kind });
    };
    spawn();

    const spawner = window.setInterval(spawn, 560);
    const countdown = window.setInterval(() => {
      setTrapTimeLeft((prev) => {
        if (prev <= 1) {
          setTrapActive(false);
          setTrapTarget(null);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(spawner);
      window.clearInterval(countdown);
    };
  }, [trapActive]);

  useEffect(() => {
    if (trapActive || trapTimeLeft !== 0 || trapScore <= 0) return;
    pulseActionApi(source, { action: "recordPulse", trapScore })
      .then((res) => {
        if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
        const stMsg = res.stageCleared ? ` · Stage ${res.clearedStageNumber} Cleared!` : "";
        onNotify(`Trap Matrix complete: ${trapScore} pts! +${res.coinGain ?? 10} Coins • +${res.xpGain ?? 5} XP${stMsg}`);
      })
      .catch(() => undefined);
  }, [trapActive, trapTimeLeft, trapScore, source, onProfileUpdate, onNotify]);

  const handleTrapTileDown = (idx: number) => {
    if (!trapActive || !trapTarget || trapTarget.idx !== idx) return;
    if (trapTarget.kind === "red") {
      sounds.playPulseTrap();
      setTrapScore((s) => Math.max(0, s - 25));
    } else if (trapTarget.kind === "gold") {
      sounds.playWin();
      setTrapScore((s) => s + 25);
    } else {
      sounds.playPulseHit();
      setTrapScore((s) => s + 10);
    }
    setTrapTarget(null);
  };

  // Sprint 5-Signal Precision Loop (onPointerDown + rAF!)
  useEffect(() => {
    if (mode !== "sprint") return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let raf = 0;

    if (sprintPhase === "waiting") {
      const delay = 850 + Math.random() * 1750;
      timer = setTimeout(() => {
        setSprintPhase("signal");
        setSprintMsg("TAP NOW!");
        sounds.playPulseCue();
        raf = window.requestAnimationFrame(() => {
          cueTimeRef.current = performance.now();
        });
      }, delay);
    } else if (sprintPhase === "signal") {
      timer = setTimeout(() => {
        const next = [...sprintResultsRef.current, null];
        sprintResultsRef.current = next;
        setSprintTimes(next);
        sounds.playPulseTrap();
        setSprintMsg("Missed! Resetting…");
        setSprintPhase(next.length >= 5 ? "done" : "between");
      }, 1700);
    } else if (sprintPhase === "between") {
      timer = setTimeout(() => {
        setSprintMsg("Hold steady…");
        setSprintPhase("waiting");
      }, 650);
    }

    return () => {
      if (timer) clearTimeout(timer);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [mode, sprintPhase]);

  useEffect(() => {
    if (sprintPhase !== "done") return;
    const valid = sprintTimes.filter((v): v is number => v !== null);
    const avg = valid.length ? Math.round(valid.reduce((a, b) => a + b, 0) / valid.length) : 0;

    if (!profile.dailyClaimed) {
      claimDailyRunApi(source)
        .then((res) => {
          onProfileUpdate(res);
          if (res.awarded) onNotify(`Daily Circuit Complete! +${res.xpAwarded} XP • +${res.coinsAwarded} Coins`);
        })
        .catch(() => undefined);
    }
    if (avg > 0) {
      pulseActionApi(source, { action: "recordPulse", avgMs: avg, cleanSprint: valid.length === 5 })
        .then((res) => {
          if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
          if (res.stageCleared) {
            onNotify(`Pulse Stage ${res.clearedStageNumber} Cleared! +${res.coinGain} Coins • +${res.xpGain} XP`);
          }
        })
        .catch(() => undefined);
    }
  }, [sprintPhase, sprintTimes, profile.dailyClaimed, source, onProfileUpdate, onNotify]);

  const handleSprintPointerDown = () => {
    if (sprintPhase === "ready" || sprintPhase === "done") {
      sprintResultsRef.current = [];
      setSprintTimes([]);
      setSprintMsg("Hold steady…");
      setSprintPhase("waiting");
      return;
    }
    if (sprintPhase === "waiting") {
      const next = [...sprintResultsRef.current, null];
      sprintResultsRef.current = next;
      setSprintTimes(next);
      sounds.playPulseTrap();
      setSprintMsg("Too early! False start.");
      setSprintPhase(next.length >= 5 ? "done" : "between");
      return;
    }
    if (sprintPhase === "signal") {
      const ms = Math.max(85, Math.round(performance.now() - cueTimeRef.current));
      const next = [...sprintResultsRef.current, ms];
      sprintResultsRef.current = next;
      setSprintTimes(next);
      sounds.playPulseHit();
      setSprintMsg(`${ms} ms!`);
      setSprintPhase(next.length >= 5 ? "done" : "between");
    }
  };

  const validHits = sprintTimes.filter((t): t is number => t !== null);
  const sprintAvg = validHits.length ? Math.round(validHits.reduce((a, b) => a + b, 0) / validHits.length) : null;

  const curPulseStage = PULSE_STAGES.find((s) => s.stage === (profile.pulseStage || 1)) || null;

  return (
    <section className="arena-panel" aria-label="Pulse Reflex and Memory Arena">
      <div className="stage-mission-bar">
        {curPulseStage ? (
          <span>
            <Target size={14} className="text-volt" aria-hidden="true" />
            <strong>Pulse Stage {curPulseStage.stage}/5 ({curPulseStage.title}):</strong> {curPulseStage.rule} &rarr; <strong>+{curPulseStage.coins} Coins &amp; +{curPulseStage.xp} XP</strong>
          </span>
        ) : (
          <span>
            <Target size={14} className="text-gold" aria-hidden="true" />
            <strong>All 5 Neural Stages Mastered!</strong> Earning XP &amp; Coin payouts every run.
          </span>
        )}
      </div>

      <div className="submode-bar" role="tablist" aria-label="Pulse modes">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "sequence"}
          className={mode === "sequence" ? "is-active" : ""}
          onClick={() => setMode("sequence")}
        >
          <Brain size={15} aria-hidden="true" /> Sequence Echo
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "trap"}
          className={mode === "trap" ? "is-active" : ""}
          onClick={() => setMode("trap")}
        >
          <ShieldAlert size={15} aria-hidden="true" /> Trap Matrix
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "sprint"}
          className={mode === "sprint" ? "is-active" : ""}
          onClick={() => setMode("sprint")}
        >
          <Zap size={15} aria-hidden="true" /> 5-Pulse Sprint
        </button>
      </div>

      {mode === "sequence" && (
        <div className="pulse-card">
          <div className="pulse-meta-row">
            <span>Server-Verified Memory • +25 Coins/Round</span>
            <strong>Score: {seqScore} (Best: {profile.bestSequenceScore})</strong>
          </div>
          <div className="sequence-grid">
            {PAD_COLORS.map((p) => (
              <button
                key={p.id}
                type="button"
                onPointerDown={() => void handlePadPress(p.id)}
                disabled={seqPhase !== "input"}
                className={`seq-pad ${p.cls} ${litPad === p.id ? "is-lit" : ""}`}
              >
                <span>{p.label}</span>
              </button>
            ))}
          </div>
          <button type="button" className="btn-launch-lg" onClick={startSequence} disabled={seqPhase === "showing" || seqPhase === "input"}>
            {seqPhase === "showing" ? "Watch Sequence…" : seqPhase === "input" ? `Repeat ${userTaps.length}/${seqPattern.length}` : seqPhase === "lost" ? "Play Again" : "Start Sequence Echo"}
          </button>
        </div>
      )}

      {mode === "trap" && (
        <div className="pulse-card">
          <div className="pulse-meta-row">
            <span>Tap Volt (+10) &amp; Gold (+25) • Avoid Red (-25)</span>
            <strong>{trapTimeLeft}s • {trapScore} pts</strong>
          </div>
          <div className="trap-grid">
            {Array.from({ length: 9 }, (_, idx) => {
              const active = trapTarget?.idx === idx ? trapTarget.kind : null;
              return (
                <button
                  key={idx}
                  type="button"
                  onPointerDown={() => handleTrapTileDown(idx)}
                  className={`trap-cell ${active ? `is-${active}` : ""}`}
                >
                  {active === "volt" ? "TAP" : active === "red" ? "STOP" : active === "gold" ? <Star size={18} fill="currentColor" aria-hidden="true" /> : ""}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            className="btn-launch-lg"
            disabled={trapActive}
            onClick={() => {
              setTrapScore(0);
              setTrapTimeLeft(25);
              setTrapActive(true);
            }}
          >
            {trapActive ? "Wave Active…" : "Start 25s Trap Matrix"}
          </button>
        </div>
      )}

      {mode === "sprint" && (
        <div className="pulse-card">
          <div className="pulse-meta-row">
            <span>rAF + PointerDown Precision</span>
            <strong>Best: {profile.bestPulseMs > 0 ? `${profile.bestPulseMs} ms` : "—"}</strong>
          </div>
          <button
            type="button"
            onPointerDown={handleSprintPointerDown}
            disabled={sprintPhase === "between"}
            className={`sprint-pad phase-${sprintPhase === "signal" ? "signal" : sprintPhase === "done" ? "complete" : "ready"}`}
          >
            <span className="sprint-pad-word">
              {sprintPhase === "ready" ? "Ready" : sprintPhase === "waiting" ? "Hold" : sprintPhase === "signal" ? "TAP NOW" : sprintPhase === "between" ? "Reset" : `${sprintAvg ?? "—"} ms`}
            </span>
            <span className="sprint-pad-hint">{sprintMsg}</span>
          </button>
          <div className="sprint-trial-rail">
            {Array.from({ length: 5 }, (_, idx) => {
              const val = sprintTimes[idx];
              return (
                <span key={idx} className={`sprint-trial-slot ${val === undefined ? "" : val === null ? "is-missed" : "is-hit"}`}>
                  {val === undefined ? `0${idx + 1}` : val === null ? "Miss" : `${val}ms`}
                </span>
              );
            })}
          </div>
        </div>
      )}

      <OnlineDuelPanel
        source={source}
        gameType="pulse"
        profile={profile}
        botUsername={botUsername}
        activePlayScore={
          mode === "sequence" && seqScore > 0
            ? seqScore
            : mode === "trap" && !trapActive && trapScore > 0
              ? trapScore
              : sprintAvg && sprintPhase === "done"
                ? Math.max(1, 1000 - sprintAvg)
                : null
        }
        playScoreLabel={mode === "sequence" ? "Rounds" : mode === "trap" ? "Trap Pts" : "Speed Score"}
        onProfileUpdate={onProfileUpdate}
        onDuelStarted={(duel) => {
          onNotify(`Pulse 1v1 Duel (${duel.wager} Coin stake) active! Complete your run & submit score.`);
        }}
        onNotify={onNotify}
      />
    </section>
  );
}
