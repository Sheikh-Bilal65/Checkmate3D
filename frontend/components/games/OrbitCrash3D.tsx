"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import * as THREE from "three";
import confetti from "canvas-confetti";
import { Flame, Rocket, ShieldCheck, Sparkles, Target } from "lucide-react";
import { OnlineDuelPanel } from "@/components/OnlineDuelPanel";
import { arenaDuelApi, orbitActionApi, type ApiSource } from "@/lib/api";
import { ORBIT_SECTORS } from "@/lib/progression";
import { sounds } from "@/lib/sound";
import type { ArcadeDuel, PlayerProfile } from "@/lib/telegram";

export interface OrbitProof {
  roundId: string;
  serverSeedHash: string;
  serverSeed?: string;
  clientSeed: string;
  nonce: number;
  crashMultiplier?: number;
  won?: boolean;
  payout?: number;
}

interface OrbitCrash3DProps {
  source: ApiSource;
  profile: PlayerProfile;
  botUsername?: string;
  isActive: boolean;
  onProfileUpdate: (p: PlayerProfile) => void;
  onInspectFairness: (proof: OrbitProof) => void;
  onOpenShop: (tab?: string) => void;
  onNotify: (msg: string) => void;
  // Called when a flight starts/ends so the tab bar can show a persistent
  // "Flight in progress" indicator while the player is on another tab.
  onFlightChange?: (inFlight: boolean) => void;
}

const WAGER_PRESETS = [25, 50, 100, 250];
const AUTO_CASHOUT_PRESETS = [0, 1.5, 2.0, 3.0, 5.0];

export function OrbitCrash3D({
  source,
  profile,
  botUsername = "",
  isActive,
  onProfileUpdate,
  onInspectFairness,
  onOpenShop,
  onNotify,
  onFlightChange,
}: OrbitCrash3DProps) {
  const [wager, setWager] = useState(50);
  const [autoCashout, setAutoCashout] = useState(2.0);
  const [clientSeed, setClientSeed] = useState("checkmate3d_cosmos");
  const [phase, setPhase] = useState<"idle" | "flying" | "cashed" | "crashed">("idle");
  const [multiplier, setMultiplier] = useState(1.0);
  const [recentCrashPoints, setRecentCrashPoints] = useState<number[]>([]);
  const [currentProof, setCurrentProof] = useState<OrbitProof | null>(null);
  const [resultBanner, setResultBanner] = useState("");
  const [busy, setBusy] = useState(false);
  // WebGL failure: show the fallback panel instead of a blank canvas.
  const [webglError, setWebglError] = useState<string | null>(null);
  const [webglRetry, setWebglRetry] = useState(0);
  const [orbitContextLost, setOrbitContextLost] = useState(false);

  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const flightStartRef = useRef(0);
  const activeRoundRef = useRef<string | null>(null);
  const phaseRef = useRef(phase);
  const multRef = useRef(1.0);
  const settlingRef = useRef(false);
  const autoCashoutRef = useRef(autoCashout);
  const isActiveRef = useRef(isActive);
  const skinRef = useRef(profile.equippedRocketSkin);
  // Skin colours are applied only when the equipped skin actually changes
  // (was re-set on every frame). Hidden-flight clock freeze bookkeeping.
  const appliedSkinRef = useRef<string | null>(null);
  const hiddenAtRef = useRef(0);
  // Kick function for the render loop, set by the Three.js effect so
  // visibility/isActive changes can restart it after it stopped.
  const orbitKickRef = useRef<() => void>(() => {});

  // Orbit duel: the flight is recorded via duelOrbitProbe (crash check)
  // and duelOrbitCashout. The crash point lives server-side only — the
  // client never reads it. Solo mode below is unchanged.
  const [activeDuel, setActiveDuel] = useState<ArcadeDuel | null>(null);
  const [duelFlight, setDuelFlight] = useState(false);
  const activeDuelRef = useRef<ArcadeDuel | null>(null);
  const duelFlightRef = useRef(false);
  activeDuelRef.current = activeDuel;
  duelFlightRef.current = duelFlight;

  phaseRef.current = phase;
  autoCashoutRef.current = autoCashout;
  isActiveRef.current = isActive;
  skinRef.current = profile.equippedRocketSkin;

  const threeStateRef = useRef<{
    rocket: THREE.Group;
    hullMat: THREE.MeshStandardMaterial;
    trimMat: THREE.MeshStandardMaterial;
    flameMat: THREE.MeshBasicMaterial;
    flameMesh: THREE.Mesh;
    shockwave: THREE.Mesh;
    shockMat: THREE.MeshBasicMaterial;
    stars: THREE.Points;
    camera: THREE.PerspectiveCamera;
    explodeProgress: number;
  } | null>(null);

  // Load recent settled crash multipliers
  useEffect(() => {
    orbitActionApi(source, { action: "history" })
      .then((res) => {
        if (Array.isArray(res.history)) {
          const pts = (res.history as Array<{ crashMultiplier?: number }>)
            .map((r) => Number(r.crashMultiplier || 0))
            .filter((n) => n >= 1);
          setRecentCrashPoints(pts.slice(0, 8));
        }
      })
      .catch(() => undefined);
  }, [source]);

  // Tell the shell when a flight is in progress (tab-bar indicator).
  useEffect(() => {
    onFlightChange?.(phase === "flying");
  }, [phase, onFlightChange]);

  // Hidden mid-flight: freeze the flight clock while the tab is hidden
  // (probing pauses with rAF anyway) and resume on return, so a player
  // who backgrounds the app neither gains nor loses flight time.
  useEffect(() => {
    if (phase !== "flying") return;
    const onVis = () => {
      if (document.hidden) {
        hiddenAtRef.current = performance.now();
      } else if (hiddenAtRef.current > 0) {
        flightStartRef.current += performance.now() - hiddenAtRef.current;
        hiddenAtRef.current = 0;
        onNotify("Flight paused while the tab was hidden — the flight clock was frozen, probing resumes.");
      }
    };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [phase, onNotify]);

  // Setup Three.js 3D Spacecraft & Warp Starfield
  useEffect(() => {
    const container = canvasWrapRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x06080b);
    scene.fog = new THREE.FogExp2(0x06080b, 0.045);

    // Size from the container via ResizeObserver (which fires on observe
    // and corrects this); the old 280x220 guess stuck when the tab mounted
    // while hidden and the container measured 0.
    const w = Math.max(1, container.clientWidth || 320);
    const h = Math.max(1, container.clientHeight || 240);
    const camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 100);
    camera.position.set(2.4, 1.3, 4.9);
    camera.lookAt(0, 0.3, 0);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
      if (!renderer.getContext()) throw new Error("WebGL context is unavailable");
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : "WebGL is unavailable on this device");
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(w, h);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    container.appendChild(renderer.domElement);

    scene.add(new THREE.HemisphereLight(0xdbeafe, 0x09090b, 0.9));
    const sun = new THREE.DirectionalLight(0xffffff, 2.0);
    sun.position.set(4, 6, 5);
    scene.add(sun);

    const engineGlow = new THREE.PointLight(0xa4eb67, 2.2, 8);
    engineGlow.position.set(0, -1.3, 0);
    scene.add(engineGlow);

    // Build Procedural 3D Aerospace Spacecraft
    const rocket = new THREE.Group();
    const hullMat = new THREE.MeshStandardMaterial({ color: 0xe5e7eb, roughness: 0.25, metalness: 0.72 });
    const trimMat = new THREE.MeshStandardMaterial({ color: 0xa4eb67, roughness: 0.2, metalness: 0.65, emissive: 0x2a4514, emissiveIntensity: 0.3 });
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x16191e, roughness: 0.4, metalness: 0.8 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.42, 1.75, 24), hullMat);
    rocket.add(body);

    const nose = new THREE.Mesh(new THREE.ConeGeometry(0.32, 0.75, 24), trimMat);
    nose.position.y = 1.25;
    rocket.add(nose);

    const viewportMat = new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0284c7, emissiveIntensity: 0.6, roughness: 0.1 });
    const viewport = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 16), viewportMat);
    viewport.position.set(0, 0.48, 0.28);
    rocket.add(viewport);

    // 4 Swept Delta Fins
    const finGeo = new THREE.BoxGeometry(0.06, 0.62, 0.48);
    for (let i = 0; i < 4; i += 1) {
      const a = (i * Math.PI) / 2;
      const fin = new THREE.Mesh(finGeo, trimMat);
      fin.position.set(Math.cos(a) * 0.44, -0.58, Math.sin(a) * 0.44);
      fin.rotation.y = -a + Math.PI / 2;
      rocket.add(fin);
    }

    const nozzle = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.34, 0.28, 20), darkMat);
    nozzle.position.y = -0.96;
    rocket.add(nozzle);

    const flameMat = new THREE.MeshBasicMaterial({ color: 0xa4eb67, transparent: true, opacity: 0.9 });
    const flameMesh = new THREE.Mesh(new THREE.ConeGeometry(0.28, 1.3, 18), flameMat);
    flameMesh.rotation.x = Math.PI;
    flameMesh.position.y = -1.65;
    rocket.add(flameMesh);

    rocket.rotation.z = -0.26;
    rocket.rotation.x = 0.12;
    scene.add(rocket);

    // Shockwave explosion ring
    const shockMat = new THREE.MeshBasicMaterial({ color: 0xef5f57, transparent: true, opacity: 0, side: THREE.DoubleSide });
    const shockwave = new THREE.Mesh(new THREE.RingGeometry(0.2, 0.65, 32), shockMat);
    shockwave.rotation.x = -Math.PI / 2;
    scene.add(shockwave);

    // Starfield Warp Particles
    const starCount = 240;
    const starPositions = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i += 1) {
      starPositions[i * 3] = (Math.random() - 0.5) * 26;
      starPositions[i * 3 + 1] = (Math.random() - 0.5) * 22;
      starPositions[i * 3 + 2] = (Math.random() - 0.5) * 22 - 4;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const starMat = new THREE.PointsMaterial({ color: 0xd1d5db, size: 0.1, transparent: true, opacity: 0.8 });
    const stars = new THREE.Points(starGeo, starMat);
    scene.add(stars);

    threeStateRef.current = {
      rocket,
      hullMat,
      trimMat,
      flameMat,
      flameMesh,
      shockwave,
      shockMat,
      stars,
      camera,
      explodeProgress: 0,
    };

    const resizeObserver = new ResizeObserver(() => {
      const nw = container.clientWidth;
      const nh = container.clientHeight;
      if (nw <= 0 || nh <= 0) return;
      camera.aspect = nw / nh;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(nw, nh);
    });
    resizeObserver.observe(container);

    // Render loop: runs ONLY while the tab is active and visible. When
    // hidden/inactive it stops scheduling (no 60fps idle spin) and is
    // restarted by orbitKickRef when the tab becomes visible/active again.
    let rafId = 0;
    let rafRunning = false;
    const loop = (t: number) => {
      rafRunning = false;
      const state = threeStateRef.current;
      if (!state || !isActiveRef.current || document.hidden) return;

      const keepGoing = () => {
        if (!rafRunning && isActiveRef.current && !document.hidden) {
          rafRunning = true;
          rafId = window.requestAnimationFrame(loop);
        }
      };

      // Skin colours: apply only when the equipped skin changed.
      const curSkin = skinRef.current;
      if (appliedSkinRef.current !== curSkin) {
        appliedSkinRef.current = curSkin;
      if (curSkin === "aurora_ion") {
        state.hullMat.color.setHex(0x132a23);
        state.trimMat.color.setHex(0x34d399);
        state.flameMat.color.setHex(0x34d399);
        engineGlow.color.setHex(0x34d399);
      } else if (curSkin === "solar_flare") {
        state.hullMat.color.setHex(0xf59e0b);
        state.trimMat.color.setHex(0xfef08a);
        state.flameMat.color.setHex(0xf97316);
        engineGlow.color.setHex(0xf97316);
      } else if (curSkin === "void_plasma") {
        state.hullMat.color.setHex(0x181c24);
        state.trimMat.color.setHex(0x38bdf8);
        state.flameMat.color.setHex(0x22d3ee);
        engineGlow.color.setHex(0x38bdf8);
      } else {
        state.hullMat.color.setHex(0xe5e7eb);
        state.trimMat.color.setHex(0xa4eb67);
        state.flameMat.color.setHex(0xa4eb67);
        engineGlow.color.setHex(0xa4eb67);
      }
      }

      // Star warp: only while flying. Idle stars stay static (no per-frame
      // buffer churn while the rocket just bobs).
      const speedFactor = phaseRef.current === "flying" ? 0.08 + Math.min(0.38, (multRef.current - 1) * 0.06) : 0;
      if (speedFactor > 0) {
      const posArr = starGeo.attributes.position.array as Float32Array;
      for (let i = 0; i < starCount; i += 1) {
        posArr[i * 3 + 1] -= speedFactor;
        posArr[i * 3] -= speedFactor * 0.25;
        if (posArr[i * 3 + 1] < -11) {
          posArr[i * 3 + 1] = 11;
          posArr[i * 3] = (Math.random() - 0.5) * 26;
        }
      }
      starGeo.attributes.position.needsUpdate = true;
      }

      if (phaseRef.current === "flying") {
        state.rocket.visible = true;
        const shake = Math.min(0.06, (multRef.current - 1) * 0.008);
        state.rocket.position.set(
          Math.sin(t * 0.025) * shake,
          Math.sin(t * 0.005) * 0.14 + (Math.random() - 0.5) * shake,
          0
        );
        state.rocket.rotation.y += 0.008;
        const flicker = 0.85 + Math.random() * 0.45 + Math.min(0.9, (multRef.current - 1) * 0.12);
        state.flameMesh.scale.set(1, flicker, 1);
        state.shockMat.opacity = 0;
        state.explodeProgress = 0;
      } else if (phaseRef.current === "crashed") {
        state.rocket.visible = false;
        state.explodeProgress = Math.min(1, state.explodeProgress + 0.045);
        state.shockwave.scale.setScalar(1 + state.explodeProgress * 7.5);
        state.shockMat.opacity = Math.max(0, 1 - state.explodeProgress);
      } else {
        state.rocket.visible = true;
        state.rocket.position.set(0, Math.sin(t * 0.0025) * 0.12, 0);
        state.rocket.rotation.y = Math.sin(t * 0.001) * 0.3;
        state.flameMesh.scale.set(0.65, 0.45, 0.65);
        state.shockMat.opacity = 0;
      }

      renderer.render(scene, camera);
      keepGoing();
    };

    const kickLoop = () => {
      if (!rafRunning && isActiveRef.current && !document.hidden) {
        rafRunning = true;
        rafId = window.requestAnimationFrame(loop);
      }
    };
    orbitKickRef.current = kickLoop;
    const onVisKick = () => {
      if (!document.hidden) kickLoop();
    };
    document.addEventListener("visibilitychange", onVisKick);
    const onCtxLost = (e: Event) => {
      e.preventDefault();
      setOrbitContextLost(true);
    };
    const onCtxRestored = () => {
      setOrbitContextLost(false);
      kickLoop();
    };
    renderer.domElement.addEventListener("webglcontextlost", onCtxLost);
    renderer.domElement.addEventListener("webglcontextrestored", onCtxRestored);
    kickLoop();

    return () => {
      window.cancelAnimationFrame(rafId);
      rafRunning = false;
      document.removeEventListener("visibilitychange", onVisKick);
      renderer.domElement.removeEventListener("webglcontextlost", onCtxLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onCtxRestored);
      resizeObserver.disconnect();
      body.geometry.dispose();
      nose.geometry.dispose();
      viewport.geometry.dispose();
      viewportMat.dispose();
      finGeo.dispose();
      nozzle.geometry.dispose();
      flameMesh.geometry.dispose();
      shockwave.geometry.dispose();
      hullMat.dispose();
      trimMat.dispose();
      darkMat.dispose();
      flameMat.dispose();
      shockMat.dispose();
      starGeo.dispose();
      starMat.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === container) container.removeChild(renderer.domElement);
      threeStateRef.current = null;
    };
  }, [webglRetry]);

  // Restart the render loop when the tab becomes active again.
  useEffect(() => {
    orbitKickRef.current();
  }, [isActive, phase]);

  const settleCashout = useCallback(async (atMultiplier: number) => {
    const rId = activeRoundRef.current;
    if (settlingRef.current || phaseRef.current !== "flying") return;
    settlingRef.current = true;

    // Duel flight: cash out through the server-recorded duel action. The
    // server compares against its stored crash point; cashing out past it
    // scores 0.
    const duel = duelFlightRef.current ? activeDuelRef.current : null;
    if (duel) {
      try {
        const elapsedSec = Math.max(0, (performance.now() - flightStartRef.current) / 1000);
        const res = await arenaDuelApi(source, { action: "duelOrbitCashout", duelId: duel.duelId, cashoutMultiplier: atMultiplier, elapsedSec });
        if (res.duel) setActiveDuel(res.duel as ArcadeDuel);
        const score = Number(res.score || 0);
        setDuelFlight(false);
        if (res.crashed || score === 0) {
          setPhase("crashed");
          setMultiplier(atMultiplier);
          setResultBanner(`Crashed — cashed out past the crash point, duel score 0`);
          sounds.playMineBlast();
        } else {
          setPhase("cashed");
          setMultiplier(atMultiplier);
          setResultBanner(`Cashed out at ${atMultiplier.toFixed(2)}x • Duel score ${score.toFixed(2)}x`);
          sounds.playWin();
          void confetti({ particleCount: 65, spread: 70, origin: { y: 0.6 }, colors: ["#a4eb67", "#f0c44d"] });
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : "Duel cashout failed.");
      } finally {
        settlingRef.current = false;
      }
      return;
    }

    if (!rId) {
      settlingRef.current = false;
      return;
    }
    // elapsedSec lets the server judge the cashout on flight time, not on
    // the client's displayed number (which a modified client could lie
    // about). The crash point shown on a loss is the server's own value.
    const elapsedSec = Math.max(0, (performance.now() - flightStartRef.current) / 1000);
    try {
      const res = await orbitActionApi(source, {
        action: "settle",
        roundId: rId,
        cashoutMultiplier: atMultiplier,
        elapsedSec,
      });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      const won = Boolean(res.won);
      const payout = Number(res.payout || 0);
      const crashPoint = Number(res.crashMultiplier || atMultiplier);
      setRecentCrashPoints((prev) => [crashPoint, ...prev].slice(0, 8));
      setCurrentProof({
        roundId: rId,
        serverSeedHash: String(res.serverSeedHash || ""),
        serverSeed: String(res.serverSeed || ""),
        clientSeed: String(res.clientSeed || clientSeed),
        nonce: Number(res.nonce || 0),
        crashMultiplier: crashPoint,
        won,
        payout,
      });

      if (won) {
        setPhase("cashed");
        setMultiplier(atMultiplier);
        const xpPart = Number(res.xpGain ?? 0) > 0 ? `+${res.xpGain} XP` : "Cash out ≥1.25x for XP";
        const stageTag = res.stageCleared ? ` • SECTOR ${res.clearedStageNumber} CLEARED!` : "";
        setResultBanner(`Cashed out at ${atMultiplier.toFixed(2)}x • +${payout} Coins (${xpPart})${stageTag}`);
        if (res.bonusUnlockedItem === "aurora_ion") {
          onNotify("Orbit Sector 3 Cleared! Earned Aurora Ion Cruiser 3D Ship FREE!");
        }
        sounds.playWin();
        void confetti({ particleCount: res.stageCleared ? 100 : 65, spread: 70, origin: { y: 0.6 }, colors: ["#a4eb67", "#f0c44d"] });
      } else {
        setPhase("crashed");
        setMultiplier(crashPoint);
        setResultBanner(`Crashed at ${crashPoint.toFixed(2)}x`);
        sounds.playMineBlast();
      }
      activeRoundRef.current = null;
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Settlement error.");
    } finally {
      settlingRef.current = false;
    }
  }, [source, clientSeed, onProfileUpdate, onNotify]);

  // Flight Multiplier Loop + Cheat-Proof Server Crash Probing
  useEffect(() => {
    if (phase !== "flying") return;
    let raf = 0;
    let lastProbeAt = 0;
    let lastUiMultAt = 0;

    const tick = (now: number) => {
      if (phaseRef.current !== "flying") return;
      const elapsedSec = (performance.now() - flightStartRef.current) / 1000;
      const curMult = Number((1 + Math.pow(elapsedSec * 0.42, 1.55)).toFixed(2));
      multRef.current = curMult;
      // Throttle React text re-renders (~15fps) while keeping WebGL & physics 60fps exact
      if (now - lastUiMultAt >= 65) {
        lastUiMultAt = now;
        setMultiplier(curMult);
      }

      // Auto-cashout trigger
      if (autoCashoutRef.current >= 1.1 && curMult >= autoCashoutRef.current && !settlingRef.current) {
        void settleCashout(autoCashoutRef.current);
        return;
      }

      // Probe the server every ~130ms (was 520ms) with the elapsed
      // flight time, so the server judges the crash on elapsed time, not
      // on the client's displayed number. The crash point itself is never
      // disclosed to the client before it happens.
      if (now - lastProbeAt > 130 && !settlingRef.current) {
        lastProbeAt = now;
        const duel = duelFlightRef.current ? activeDuelRef.current : null;
        if (duel) {
          // Duel flight: the server checks the live multiplier against its
          // stored crash point and ends the duel run on a crash.
          arenaDuelApi(source, { action: "duelOrbitProbe", duelId: duel.duelId, currentMultiplier: curMult, elapsedSec })
            .then((res) => {
              if (res.crashed && phaseRef.current === "flying") {
                if (res.duel) setActiveDuel(res.duel as ArcadeDuel);
                setDuelFlight(false);
                setPhase("crashed");
                setMultiplier(curMult);
                setResultBanner(`Crashed at ${curMult.toFixed(2)}x — duel score 0`);
                sounds.playMineBlast();
              }
            })
            .catch(() => undefined);
        } else if (activeRoundRef.current) {
          const rId = activeRoundRef.current;
          orbitActionApi(source, { action: "probe", roundId: rId, currentMultiplier: curMult, elapsedSec })
            .then((res) => {
              if (res.crashed && activeRoundRef.current === rId && phaseRef.current === "flying") {
                activeRoundRef.current = null;
                const crashPoint = Number(res.crashMultiplier || curMult);
                if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
                setRecentCrashPoints((prev) => [crashPoint, ...prev].slice(0, 8));
                setCurrentProof({
                  roundId: rId,
                  serverSeedHash: String(res.serverSeedHash || ""),
                  serverSeed: String(res.serverSeed || ""),
                  clientSeed: String(res.clientSeed || clientSeed),
                  nonce: Number(res.nonce || 0),
                  crashMultiplier: crashPoint,
                  won: false,
                  payout: 0,
                });
                setPhase("crashed");
                setMultiplier(crashPoint);
                setResultBanner(`Crashed at ${crashPoint.toFixed(2)}x`);
                sounds.playMineBlast();
              }
            })
            .catch(() => undefined);
        }
      }

      raf = window.requestAnimationFrame(tick);
    };

    raf = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(raf);
  }, [phase, source, clientSeed, onProfileUpdate, settleCashout]);

  const handleLaunch = async () => {
    if (busy || phase === "flying") return;
    // Duel flight: no solo commit — the duel wager was already staked at
    // create/join, and the crash point lives server-side.
    if (activeDuel && activeDuel.status === "active") {
      setDuelFlight(true);
      settlingRef.current = false;
      multRef.current = 1.0;
      setMultiplier(1.0);
      setResultBanner("");
      flightStartRef.current = performance.now();
      sounds.playRocketLaunch();
      setPhase("flying");
      return;
    }
    if (wager < 10 || wager > profile.coins) {
      onNotify("Not enough Arcade Coins for that wager.");
      return;
    }
    setBusy(true);
    setResultBanner("");
    try {
      const res = await orbitActionApi(source, { action: "commit", wager, clientSeed });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      const rId = String(res.roundId || "");
      activeRoundRef.current = rId;
      settlingRef.current = false;
      multRef.current = 1.0;
      setMultiplier(1.0);
      setCurrentProof({
        roundId: rId,
        serverSeedHash: String(res.serverSeedHash || ""),
        clientSeed: String(res.clientSeed || clientSeed),
        nonce: Number(res.nonce || 0),
      });
      flightStartRef.current = performance.now();
      sounds.playRocketLaunch();
      setPhase("flying");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not launch rocket.");
    } finally {
      setBusy(false);
    }
  };

  const curSector = ORBIT_SECTORS.find((s) => s.stage === (profile.orbitStage || 1)) || null;

  return (
    <section className="arena-panel" aria-label="Orbit Crash 3D">
      <div className="arena-header-row">
        <div>
          <span className="arena-kicker">Server Commit-Reveal • Free Arcade Coins</span>
          <h2>Orbit Crash 3D</h2>
        </div>
        <div className="arena-header-actions">
          <span className="accuracy-chip">Sector {Math.min(5, profile.orbitStage || 1)}/5</span>
          {currentProof && (
            <button type="button" className="btn-ghost-sm" onClick={() => onInspectFairness(currentProof)}>
              <ShieldCheck size={14} aria-hidden="true" /> Fairness
            </button>
          )}
          <button type="button" className="btn-star-link" onClick={() => onOpenShop("rocket_skin")}>
            <Sparkles size={13} aria-hidden="true" /> Ship Skins
          </button>
        </div>
      </div>

      {/* Mission Stage Progress Strip */}
      <div className="stage-mission-bar">
        {curSector ? (
          <>
            <span>
              <Target size={14} className="text-volt" aria-hidden="true" />
              <strong>Sector {curSector.stage}: {curSector.name}</strong> — Stake &ge; <strong>{curSector.minWager ?? 25}</strong> &amp; cash out &ge; <strong>{curSector.clearAt.toFixed(2)}x</strong>{curSector.clearsNeeded > 1 ? ` × ${curSector.clearsNeeded} times` : ""} for <strong>+{curSector.coins} Coins &amp; +{curSector.xp} XP</strong>
              {curSector.unlockItem === "aurora_ion" ? " + Free Aurora Ship!" : ""}
            </span>
            <button
              type="button"
              className="btn-ghost-xs"
              disabled={phase === "flying"}
              onClick={() => {
                setAutoCashout(curSector.clearAt);
                if (curSector.minWager && wager < curSector.minWager) setWager(curSector.minWager);
              }}
            >
              Set {curSector.clearAt.toFixed(2)}x
            </button>
          </>
        ) : (
          <span>
            <Target size={14} className="text-gold" aria-hidden="true" />
            <strong>All 5 Orbit Sectors Cleared!</strong> Earning bonus XP &amp; Arcade Coins every flight.
          </span>
        )}
      </div>

      {recentCrashPoints.length > 0 && (
        <div className="history-chip-rail no-scrollbar" aria-label="Recent crash multipliers">
          {recentCrashPoints.map((pt, idx) => (
            <span key={idx} className={`crash-chip ${pt >= 2 ? "is-high" : "is-low"}`}>
              {pt.toFixed(2)}x
            </span>
          ))}
        </div>
      )}

      {/* 3D Rocket Canvas Stage */}
      <div className="orbit-stage">
        {webglError ? (
          <div className="orbit-3d-fallback" role="alert">
            <p>3D rocket unavailable ({webglError}). Flights still work — the multiplier and cash-out run on the server.</p>
            <button
              type="button"
              className="btn-primary-sm"
              onClick={() => {
                setWebglError(null);
                setWebglRetry((n) => n + 1);
              }}
            >
              Retry 3D Rocket
            </button>
          </div>
        ) : (
          <div ref={canvasWrapRef} className="orbit-3d-canvas" />
        )}
        {orbitContextLost && !webglError && (
          <div className="orbit-context-lost" role="alert">
            3D context lost — the flight continues on the server; tap Retry 3D Rocket to restore the view.
          </div>
        )}
        <div className={`orbit-hud-overlay phase-${phase}`}>
          <span className="orbit-hud-label">
            {phase === "flying" ? "ALTITUDE MULTIPLIER" : phase === "crashed" ? "HULL BREACH" : phase === "cashed" ? "ORBIT SECURED" : "READY FOR IGNITION"}
          </span>
          <strong className="orbit-hud-mult">{multiplier.toFixed(2)}x</strong>
          {resultBanner && <span className="orbit-hud-sub">{resultBanner}</span>}
        </div>
      </div>

      {/* Controls */}
      <div className="arcade-controls-grid">
        <div className="control-block">
          <span className="control-label">Stake (Arcade Coins)</span>
          <div className="chip-row">
            {WAGER_PRESETS.map((amt) => (
              <button
                key={amt}
                type="button"
                className={`chip-btn ${wager === amt ? "is-active" : ""}`}
                disabled={phase === "flying"}
                onClick={() => setWager(amt)}
              >
                {amt}
              </button>
            ))}
          </div>
        </div>

        <div className="control-block">
          <span className="control-label">Auto-Cashout</span>
          <div className="chip-row">
            {AUTO_CASHOUT_PRESETS.map((m) => (
              <button
                key={m}
                type="button"
                className={`chip-btn ${autoCashout === m ? "is-active" : ""}`}
                disabled={phase === "flying"}
                onClick={() => setAutoCashout(m)}
              >
                {m === 0 ? "Manual" : `${m}x`}
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="arcade-seed-row">
        <label>
          <span>Client Seed</span>
          <input
            type="text"
            value={clientSeed}
            maxLength={32}
            disabled={phase === "flying"}
            onChange={(e) => setClientSeed(e.target.value)}
          />
        </label>
        {phase === "flying" ? (
          <button
            type="button"
            className="btn-cashout-lg"
            onClick={() => void settleCashout(multRef.current)}
          >
            <Flame size={18} aria-hidden="true" /> {duelFlight ? `Cash Out Duel (${multiplier.toFixed(2)}x)` : `Cash Out (${Math.round(wager * multiplier)} Coins)`}
          </button>
        ) : (
          <button
            type="button"
            className="btn-launch-lg"
            disabled={busy || (!(activeDuel && activeDuel.status === "active") && wager > profile.coins)}
            onClick={handleLaunch}
          >
            <Rocket size={18} aria-hidden="true" /> {busy ? "Committing…" : activeDuel && activeDuel.status === "active" ? "Launch Duel Flight" : `Launch Ship (${wager} Coins)`}
          </button>
        )}
      </div>

      <OnlineDuelPanel
        isActive={isActive}
        source={source}
        gameType="orbit"
        profile={profile}
        botUsername={botUsername}
        onProfileUpdate={onProfileUpdate}
        onActiveDuelChange={(duel) => setActiveDuel(duel)}
        onDuelStarted={(duel) => {
          setActiveDuel(duel);
          setPhase("idle");
          onNotify(
            duel.status === "active"
              ? `Orbit 1v1 Duel Ready (${duel.wager} Coin stake)! Launch & cash out — your multiplier is recorded automatically.`
              : `Orbit 1v1 Duel created (${duel.wager} Coin stake)! Waiting for your rival to join.`
          );
        }}
        onNotify={onNotify}
      />
    </section>
  );
}
