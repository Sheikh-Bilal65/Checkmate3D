"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import confetti from "canvas-confetti";
import { Brain, ShieldAlert, Star, Target, Zap } from "lucide-react";
import { OnlineDuelPanel } from "@/components/OnlineDuelPanel";
import { arenaDuelApi, claimDailyRunApi, pulseActionApi, type ApiSource } from "@/lib/api";
import { PULSE_STAGES } from "@/lib/progression";
import { sounds } from "@/lib/sound";
import type { ArcadeDuel, PlayerProfile } from "@/lib/telegram";

type PulseMode = "sequence" | "trap" | "sprint";

interface PulseArena3DProps {
  source: ApiSource;
  profile: PlayerProfile;
  botUsername?: string;
  onProfileUpdate: (p: PlayerProfile) => void;
  onNotify: (msg: string) => void;
  // False while another tab is active: the duel lobby poller pauses.
  isActive?: boolean;
}

const PAD_COLORS = [
  { id: 0, label: "Volt", cls: "pad-volt" },
  { id: 1, label: "Gold", cls: "pad-gold" },
  { id: 2, label: "Cyan", cls: "pad-cyan" },
  { id: 3, label: "Coral", cls: "pad-coral" },
];

interface TrapScheduleEntry {
  cell: number;
  isTrap: boolean;
  atMs: number;
}

interface SprintCue {
  atMs: number;
}

export function PulseArena3D({
  source,
  profile,
  botUsername = "",
  onProfileUpdate,
  onNotify,
  isActive = true,
}: PulseArena3DProps) {
  const [mode, setMode] = useState<PulseMode>("sequence");
  // Click guard: pads fire on pointerdown for latency (and for the sprint
  // reaction timer), but keyboard/assistive activation only produces a
  // click. A click within 500ms of a pointerdown is the same press — ignore
  // it so one tap never registers twice.
  const lastPointerDownRef = useRef(0);
  const markPointerDown = () => {
    lastPointerDownRef.current = Date.now();
  };
  const isClickOnly = () => Date.now() - lastPointerDownRef.current > 500;

  // Mode 1: Sequence Echo (Server-Verified Pattern Memory)
  const [seqRunId, setSeqRunId] = useState<string | null>(null);
  const [seqPattern, setSeqPattern] = useState<number[]>([]);
  const [seqPhase, setSeqPhase] = useState<"idle" | "showing" | "input" | "lost">("idle");
  const [litPad, setLitPad] = useState<number | null>(null);
  const [userTaps, setUserTaps] = useState<number[]>([]);
  const [seqScore, setSeqScore] = useState(0);
  const bestSeqTapsRef = useRef<number[]>([]);

  // Mode 2: Trap Matrix (server-issued schedule: 20 cells over 25s)
  const [trapActive, setTrapActive] = useState(false);
  const [trapTimeLeft, setTrapTimeLeft] = useState(25);
  const [trapScore, setTrapScore] = useState(0);
  const [trapElapsed, setTrapElapsed] = useState(0);
  const [trapSchedule, setTrapSchedule] = useState<TrapScheduleEntry[]>([]);
  const trapChallengeIdRef = useRef<string | null>(null);
  const trapStartRef = useRef(0);
  const trapTapsRef = useRef<Array<{ cell: number; atMs: number }>>([]);
  const trapScoredRef = useRef<Set<number>>(new Set());
  const trapSubmittedRef = useRef(false);

  // Mode 3: Precision 5-Pulse Sprint (server-issued cue schedule)
  const [sprintPhase, setSprintPhase] = useState<"ready" | "waiting" | "signal" | "between" | "done">("ready");
  const [sprintTimes, setSprintTimes] = useState<Array<number | null>>([]);
  const [sprintMsg, setSprintMsg] = useState("Tap to start your 5-signal daily reflex run.");
  const [sprintSchedule, setSprintSchedule] = useState<SprintCue[]>([]);
  const [sprintCueIdx, setSprintCueIdx] = useState(0);
  const sprintChallengeIdRef = useRef<string | null>(null);
  const sprintStartRef = useRef(0);
  const sprintTapsRef = useRef<Array<{ atMs: number }>>([]);
  const sprintResultsRef = useRef<Array<number | null>>([]);
  const sprintSubmittedRef = useRef(false);

  // Pulse duel: scores are recorded via duelPulseTaps, never submitted.
  const [activePulseDuel, setActivePulseDuel] = useState<ArcadeDuel | null>(null);

  const submitPulseDuelTaps = useCallback(
    async (taps: unknown, challengeId?: string, schedule?: SprintCue[]) => {
      const duel = activePulseDuel;
      if (!duel || duel.status === "finished") return;
      try {
        const res = await arenaDuelApi(source, {
          action: "duelPulseTaps",
          duelId: duel.duelId,
          taps,
          ...(challengeId ? { challengeId } : {}),
          // Local demo only: the server re-derives the schedule from its
          // stored challenge and ignores this field.
          ...(source === "local" && schedule ? { schedule } : {}),
        });
        if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
        if (res.duel) setActivePulseDuel(res.duel as ArcadeDuel);
        onNotify(
          duel.subMode === "sprint"
            ? `Duel sprint recorded: ${Number(res.avgMs || 0) > 0 ? `${res.avgMs} ms avg` : "missed"}.`
            : `Duel sequence recorded: score ${res.score}.`
        );
      } catch (err) {
        onNotify(err instanceof Error ? err.message : "Could not record duel taps.");
      }
    },
    [activePulseDuel, source, onProfileUpdate, onNotify]
  );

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
      bestSeqTapsRef.current = [];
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
          // Duel: record the best completed round's taps (server scores
          // leading matches; the failed round's taps count the same way).
          if (activePulseDuel?.subMode !== "sprint") {
            void submitPulseDuelTaps(bestSeqTapsRef.current.length ? bestSeqTapsRef.current : nextTaps);
          }
          return;
        }
        const nextScore = Number(res.score || seqScore + 1);
        setSeqScore(nextScore);
        bestSeqTapsRef.current = nextTaps;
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
          if (activePulseDuel?.subMode !== "sprint") {
            void submitPulseDuelTaps(nextTaps);
          }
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

  // --- Trap Matrix: server-issued schedule, client taps, server scoring ---
  const startTrap = async () => {
    try {
      const res = await pulseActionApi(source, { action: "startPulseChallenge", kind: "trap" });
      const schedule = (Array.isArray(res.schedule) ? res.schedule : []) as TrapScheduleEntry[];
      trapChallengeIdRef.current = String(res.challengeId || "");
      trapTapsRef.current = [];
      trapScoredRef.current = new Set();
      trapSubmittedRef.current = false;
      setTrapSchedule(schedule);
      setTrapScore(0);
      setTrapElapsed(0);
      setTrapTimeLeft(25);
      trapStartRef.current = performance.now();
      setTrapActive(true);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not start Trap Matrix.");
    }
  };

  // Trap clock: targets light up from the schedule; the round ends at 25s.
  useEffect(() => {
    if (!trapActive) return;
    const ticker = window.setInterval(() => {
      const elapsed = performance.now() - trapStartRef.current;
      setTrapElapsed(elapsed);
      setTrapTimeLeft(Math.max(0, 25 - Math.floor(elapsed / 1000)));
      if (elapsed >= 25_000) {
        setTrapActive(false);
      }
    }, 100);
    return () => window.clearInterval(ticker);
  }, [trapActive]);

  const trapTarget = (() => {
    const entry = trapSchedule.find((e) => trapElapsed >= e.atMs && trapElapsed < e.atMs + 1200);
    if (!entry) return null;
    return { idx: entry.cell, kind: entry.isTrap ? ("volt" as const) : ("red" as const), entryIdx: trapSchedule.indexOf(entry) };
  })();

  useEffect(() => {
    if (trapActive || trapTimeLeft !== 0 || trapSubmittedRef.current) return;
    const challengeId = trapChallengeIdRef.current;
    if (!challengeId) return;
    trapSubmittedRef.current = true;
    pulseActionApi(source, { action: "submitPulse", challengeId, taps: trapTapsRef.current })
      .then((res) => {
        if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
        const serverScore = Number(res.trapScore ?? trapScore);
        setTrapScore(serverScore);
        const stMsg = res.stageCleared ? ` · Stage ${res.clearedStageNumber} Cleared!` : "";
        onNotify(`Trap Matrix complete: ${serverScore} pts! +${res.coinGain ?? 0} Coins • +${res.xpGain ?? 0} XP${stMsg}`);
      })
      .catch((err) => onNotify(err instanceof Error ? err.message : "Trap result could not be recorded."));
  }, [trapActive, trapTimeLeft, trapScore, source, onProfileUpdate, onNotify]);

  const handleTrapTileDown = (idx: number) => {
    if (!trapActive) return;
    const atMs = Math.round(performance.now() - trapStartRef.current);
    trapTapsRef.current.push({ cell: idx, atMs });
    // Live display estimate only (server computes the real score): +5 per
    // trap cell tapped in its window, -3 per decoy, once per entry.
    if (trapTarget && trapTarget.idx === idx && !trapScoredRef.current.has(trapTarget.entryIdx)) {
      trapScoredRef.current.add(trapTarget.entryIdx);
      if (trapTarget.kind === "red") {
        sounds.playPulseTrap();
        setTrapScore((s) => Math.max(0, s - 3));
      } else {
        sounds.playPulseHit();
        setTrapScore((s) => Math.min(100, s + 5));
      }
    }
  };

  // --- Sprint: cues come from the server schedule (5 cues) ---
  const startSprint = async () => {
    try {
      const res = await pulseActionApi(source, { action: "startPulseChallenge", kind: "sprint" });
      const schedule = (Array.isArray(res.schedule) ? res.schedule : []) as SprintCue[];
      sprintChallengeIdRef.current = String(res.challengeId || "");
      sprintTapsRef.current = [];
      sprintResultsRef.current = [];
      sprintSubmittedRef.current = false;
      setSprintSchedule(schedule.length ? schedule : Array.from({ length: 5 }, (_, i) => ({ atMs: 800 + i * 1500 })));
      setSprintTimes([]);
      setSprintCueIdx(0);
      sprintStartRef.current = performance.now();
      setSprintMsg("Hold steady…");
      setSprintPhase("waiting");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not start sprint.");
    }
  };

  // Schedule-driven cue machine: waiting -> signal at the cue's atMs ->
  // (tap | 2000ms timeout) -> between -> next cue -> done after 5 cues.
  useEffect(() => {
    if (mode !== "sprint" || sprintSchedule.length === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;

    if (sprintPhase === "waiting") {
      const cueAt = sprintSchedule[sprintCueIdx]?.atMs ?? 0;
      const waitMs = Math.max(0, cueAt - (performance.now() - sprintStartRef.current));
      timer = setTimeout(() => {
        setSprintPhase("signal");
        setSprintMsg("TAP NOW!");
        sounds.playPulseCue();
      }, waitMs);
    } else if (sprintPhase === "signal") {
      timer = setTimeout(() => {
        const next = [...sprintResultsRef.current, null];
        sprintResultsRef.current = next;
        setSprintTimes(next);
        sounds.playPulseTrap();
        setSprintMsg("Missed! Resetting…");
        setSprintPhase(next.length >= 5 ? "done" : "between");
      }, 2000);
    } else if (sprintPhase === "between") {
      timer = setTimeout(() => {
        setSprintMsg("Hold steady…");
        setSprintCueIdx((i) => i + 1);
        setSprintPhase("waiting");
      }, 650);
    }

    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [mode, sprintPhase, sprintSchedule, sprintCueIdx]);

  const advanceSprintCue = (result: number | null) => {
    const next = [...sprintResultsRef.current, result];
    sprintResultsRef.current = next;
    setSprintTimes(next);
    setSprintPhase(next.length >= 5 ? "done" : "between");
  };

  useEffect(() => {
    if (sprintPhase !== "done" || sprintSubmittedRef.current) return;
    sprintSubmittedRef.current = true;
    const taps = sprintTapsRef.current;

    if (!profile.dailyClaimed) {
      claimDailyRunApi(source)
        .then((res) => {
          onProfileUpdate(res);
          if (res.awarded) onNotify(`Daily Circuit Complete! +${res.xpAwarded} XP • +${res.coinsAwarded} Coins`);
        })
        .catch(() => undefined);
    }

    // Duel sprint: taps go to duelPulseTaps with the challenge (the server
    // validates them against its stored challenge); solo sprint goes to
    // submitPulse. Never both — duelPulseTaps closes the challenge.
    if (activePulseDuel && activePulseDuel.subMode === "sprint") {
      void submitPulseDuelTaps(taps, sprintChallengeIdRef.current || undefined, sprintSchedule);
      return;
    }

    const challengeId = sprintChallengeIdRef.current;
    if (!challengeId) return;
    pulseActionApi(source, { action: "submitPulse", challengeId, taps })
      .then((res) => {
        if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
        if (res.stageCleared) {
          onNotify(`Pulse Stage ${res.clearedStageNumber} Cleared! +${res.coinGain} Coins • +${res.xpGain} XP`);
        } else if (Number(res.avgMs || 0) > 0) {
          onNotify(`Sprint complete: ${res.avgMs} ms avg • +${res.coinGain} Coins • +${res.xpGain} XP`);
        } else {
          onNotify("Sprint complete — no clean run recorded (missed or false start).");
        }
      })
      .catch((err) => onNotify(err instanceof Error ? err.message : "Sprint result could not be recorded."));
  }, [sprintPhase, profile.dailyClaimed, source, onProfileUpdate, onNotify, activePulseDuel, sprintSchedule, submitPulseDuelTaps]);

  const handleSprintPointerDown = () => {
    if (sprintPhase === "ready" || sprintPhase === "done") {
      void startSprint();
      return;
    }
    const elapsed = Math.round(performance.now() - sprintStartRef.current);
    if (sprintPhase === "waiting") {
      // False start: the tap is recorded (the server fails the sprint for
      // any tap before the first cue) and this cue counts as missed.
      sprintTapsRef.current.push({ atMs: elapsed });
      sounds.playPulseTrap();
      setSprintMsg("Too early! False start.");
      advanceSprintCue(null);
      return;
    }
    if (sprintPhase === "signal") {
      const cueAt = sprintSchedule[sprintCueIdx]?.atMs ?? 0;
      const ms = Math.max(0, elapsed - cueAt);
      sprintTapsRef.current.push({ atMs: elapsed });
      sounds.playPulseHit();
      setSprintMsg(`${ms} ms!`);
      advanceSprintCue(ms);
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

      {activePulseDuel && activePulseDuel.status !== "finished" && (
        <div className="stage-mission-bar" role="status">
          <span>
            <Target size={14} className="text-volt" aria-hidden="true" />
            <strong>Pulse Duel active ({activePulseDuel.subMode === "sprint" ? "Sprint" : "Sequence"}):</strong>{" "}
            complete your run — taps are recorded automatically, no submit needed.
          </span>
        </div>
      )}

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
                onPointerDown={() => { markPointerDown(); void handlePadPress(p.id); }}
                onClick={() => { if (isClickOnly()) void handlePadPress(p.id); }}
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
            <span>Tap Volt (+5) • Avoid Red (-3) — server-scored</span>
            <strong>{trapTimeLeft}s • {trapScore} pts</strong>
          </div>
          <div className="trap-grid">
            {Array.from({ length: 9 }, (_, idx) => {
              const active = trapTarget?.idx === idx ? trapTarget.kind : null;
              return (
                <button
                  key={idx}
                  type="button"
                  onPointerDown={() => { markPointerDown(); handleTrapTileDown(idx); }}
                  onClick={() => { if (isClickOnly()) handleTrapTileDown(idx); }}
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
            onClick={() => void startTrap()}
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
            onPointerDown={() => { markPointerDown(); handleSprintPointerDown(); }}
            onClick={() => { if (isClickOnly()) handleSprintPointerDown(); }}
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
        isActive={isActive}
        source={source}
        gameType="pulse"
        profile={profile}
        botUsername={botUsername}
        onProfileUpdate={onProfileUpdate}
        onActiveDuelChange={(duel) => setActivePulseDuel(duel)}
        onDuelStarted={(duel) => {
          setActivePulseDuel(duel);
          // Jump to the duel's sub-mode so the run counts for the duel.
          setMode(duel.subMode === "sprint" ? "sprint" : "sequence");
          onNotify(`Pulse 1v1 Duel (${duel.wager} Coin stake) active! Complete your ${duel.subMode === "sprint" ? "sprint" : "sequence"} run — taps are recorded automatically.`);
        }}
        onNotify={onNotify}
      />
    </section>
  );
}
