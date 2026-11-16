"use client";

import React, { useEffect, useState, useRef } from "react";
import { DeliveryTelemetry } from "@/app/api/cricket/live/route";
import { Activity, Gauge, Target, Compass, Zap, Flame, ShieldAlert } from "lucide-react";
import { sounds } from "@/lib/sound";

interface CricketPitchRadarProps {
  delivery: DeliveryTelemetry | null;
  bowlerName: string;
  batsmanName: string;
  venue: string;
}

export function CricketPitchRadar({
  delivery,
  bowlerName,
  batsmanName,
  venue,
}: CricketPitchRadarProps) {
  const [animPhase, setAnimPhase] = useState<"IDLE" | "BOWLING" | "BOUNCE" | "HIT" | "RESULT">("IDLE");
  const [ballPos, setBallPos] = useState<{ x: number; y: number }>({ x: 50, y: 15 });
  const [showRipple, setShowRipple] = useState(false);
  const prevDeliveryIdRef = useRef<string | null>(null);

  // Calculate coordinates based on pitch line and shot zone
  const getPitchCoords = (line: DeliveryTelemetry["pitchLine"]) => {
    switch (line) {
      case "YORKER":
        return { x: 50, y: 78 };
      case "GOOD_LENGTH":
        return { x: 49, y: 55 };
      case "SHORT":
        return { x: 52, y: 38 };
      case "FULL_TOSS":
        return { x: 50, y: 82 };
      default:
        return { x: 50, y: 60 };
    }
  };

  const getShotTarget = (zone: DeliveryTelemetry["shotZone"]) => {
    switch (zone) {
      case "COVER":
        return { x: 18, y: 70, label: "Deep Extra Cover" };
      case "MID_WICKET":
        return { x: 82, y: 65, label: "Mid-Wicket Boundary" };
      case "STRAIGHT":
        return { x: 50, y: 96, label: "Long-On / Long-Off" };
      case "POINT":
        return { x: 14, y: 85, label: "Deep Point" };
      case "FINE_LEG":
        return { x: 86, y: 92, label: "Fine Leg" };
      default:
        return { x: 50, y: 82, label: "Infield" };
    }
  };

  useEffect(() => {
    if (!delivery) return;
    if (delivery.deliveryId === prevDeliveryIdRef.current) return;
    prevDeliveryIdRef.current = delivery.deliveryId;

    // Trigger delivery sequence
    const bounceTarget = getPitchCoords(delivery.pitchLine);
    const shotTarget = getShotTarget(delivery.shotZone);

    // 1. Bowler release
    setAnimPhase("BOWLING");
    setBallPos({ x: 50, y: 14 });
    setShowRipple(false);

    // 2. Ball travels to bounce mark (300ms)
    const t1 = setTimeout(() => {
      setBallPos(bounceTarget);
      setAnimPhase("BOUNCE");
      setShowRipple(true);
    }, 280);

    // 3. Ball reaches batsman & impact (600ms)
    const t2 = setTimeout(() => {
      setBallPos({ x: 50, y: 82 });
      setAnimPhase("HIT");
      setShowRipple(false);

      if (delivery.isWicket) {
        sounds.playWicket();
      } else {
        sounds.playCricketShot(delivery.isBoundary);
      }
    }, 580);

    // 4. Shot path / Wicket result display (850ms)
    const t3 = setTimeout(() => {
      if (delivery.isWicket) {
        setBallPos({ x: 50, y: 85 }); // Stumps rattled
      } else {
        setBallPos({ x: shotTarget.x, y: shotTarget.y });
      }
      setAnimPhase("RESULT");
    }, 850);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
  }, [delivery?.deliveryId]);

  const bouncePoint = delivery ? getPitchCoords(delivery.pitchLine) : { x: 50, y: 55 };
  const shotEnd = delivery ? getShotTarget(delivery.shotZone) : { x: 50, y: 82, label: "Pitch" };

  return (
    <div className="relative w-full rounded-3xl overflow-hidden border border-cyan-500/30 bg-gradient-to-b from-[#06121f] via-[#091a2f] to-[#040914] shadow-2xl p-4 sm:p-5 select-none">
      {/* Background Stadium Floodlight Ambient Glows */}
      <div className="absolute -top-10 left-1/4 w-48 h-48 bg-cyan-500/15 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -top-10 right-1/4 w-48 h-48 bg-emerald-500/15 rounded-full blur-3xl pointer-events-none" />

      {/* Top HUD: Speed Radar & Telemetry Badges */}
      <div className="relative z-10 flex flex-wrap items-center justify-between gap-2 border-b border-cyan-500/20 pb-3 mb-3">
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-cyan-950/80 border border-cyan-500/40 text-cyan-300 font-mono text-xs font-black shadow-[0_0_15px_rgba(6,182,212,0.25)]">
            <Gauge className="h-3.5 w-3.5 text-cyan-400 animate-spin-slow" />
            <span>RADAR: {delivery ? `${delivery.speedKmh.toFixed(1)} km/h` : "145.2 km/h"}</span>
          </div>

          <div className="px-2.5 py-1 rounded-xl bg-emerald-950/80 border border-emerald-500/40 text-emerald-300 font-mono text-xs font-bold">
            <span className="text-[10px] text-emerald-400/80 block sm:inline mr-1">LENGTH:</span>
            <span>{delivery?.pitchLine.replace("_", " ") || "GOOD LENGTH"}</span>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs text-slate-300 flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-clash-green animate-ping" />
            <strong className="text-white">MCG 3D Hawk-Eye</strong>
          </span>
          <span className="text-[10px] font-mono text-cyan-400 bg-cyan-500/10 border border-cyan-500/30 px-2 py-0.5 rounded">
            Ball {delivery ? `${delivery.overNumber}.${delivery.ballNumber}` : "17.4"}
          </span>
        </div>
      </div>

      {/* 22-Yard Cricket Turf Pitch Visualization (Isometric / Bird's Eye Perspective) */}
      <div className="relative w-full h-[280px] sm:h-[320px] rounded-2xl overflow-hidden bg-[#0a2318] border border-emerald-600/30 shadow-inner flex items-center justify-center">
        {/* Outfield Grass Stripes */}
        <div
          className="absolute inset-0 opacity-25"
          style={{
            backgroundImage:
              "repeating-linear-gradient(0deg, #0e3b26, #0e3b26 24px, #0b2f1e 24px, #0b2f1e 48px)",
          }}
        />

        {/* 22-Yard Pitch Strip */}
        <div className="relative w-[130px] sm:w-[155px] h-[92%] rounded-lg bg-gradient-to-b from-[#bfa27a] via-[#ceb28a] to-[#ab906a] border-x-2 border-dashed border-[#8d7554] shadow-2xl flex flex-col justify-between py-2">
          {/* Pitch Length Grid Guidelines (Hawk-Eye Style) */}
          <div className="absolute inset-x-0 top-[28%] border-t border-cyan-900/40 flex justify-between px-1 text-[8px] font-mono text-[#5c4a32] select-none">
            <span>SHORT (8m)</span>
          </div>
          <div className="absolute inset-x-0 top-[48%] border-t border-cyan-900/40 flex justify-between px-1 text-[8px] font-mono text-[#5c4a32] select-none">
            <span>GOOD (6m)</span>
          </div>
          <div className="absolute inset-x-0 top-[70%] border-t border-cyan-900/40 flex justify-between px-1 text-[8px] font-mono text-[#5c4a32] select-none">
            <span>FULL (4m)</span>
          </div>
          <div className="absolute inset-x-0 top-[84%] border-t border-cyan-900/40 flex justify-between px-1 text-[8px] font-mono text-[#5c4a32] select-none">
            <span>YORKER (1m)</span>
          </div>

          {/* Bowler End (Top) */}
          <div className="flex flex-col items-center">
            {/* Bowling Crease */}
            <div className="w-full h-1 bg-white shadow-sm" />
            {/* Bowler Stumps */}
            <div className="flex gap-1.5 mt-0.5">
              <div className="w-1.5 h-3 bg-amber-200 rounded-t shadow" />
              <div className="w-1.5 h-3 bg-amber-200 rounded-t shadow" />
              <div className="w-1.5 h-3 bg-amber-200 rounded-t shadow" />
            </div>
            <span className="text-[9px] font-mono font-bold text-emerald-950 mt-1 uppercase tracking-tight bg-white/70 px-1 rounded">
              {bowlerName.split(" ")[0]}
            </span>
          </div>

          {/* Batsman End / Striker Crease (Bottom) */}
          <div className="flex flex-col items-center">
            <span className="text-[9px] font-mono font-bold text-emerald-950 mb-1 uppercase tracking-tight bg-white/70 px-1 rounded">
              {batsmanName.split(" ")[0]}*
            </span>
            {/* Striker Stumps */}
            <div className={`flex gap-1.5 mb-0.5 ${delivery?.isWicket && animPhase === "RESULT" ? "translate-x-2 rotate-12 transition-transform duration-300" : ""}`}>
              <div className={`w-1.5 h-3.5 bg-amber-300 rounded-t shadow ${delivery?.isWicket && animPhase === "RESULT" ? "bg-red-400" : ""}`} />
              <div className={`w-1.5 h-3.5 bg-amber-300 rounded-t shadow ${delivery?.isWicket && animPhase === "RESULT" ? "-translate-y-2 rotate-45" : ""}`} />
              <div className={`w-1.5 h-3.5 bg-amber-300 rounded-t shadow ${delivery?.isWicket && animPhase === "RESULT" ? "bg-red-400" : ""}`} />
            </div>
            {/* Popping Crease */}
            <div className="w-full h-1 bg-white shadow-sm" />
          </div>
        </div>

        {/* Dynamic Delivery SVG Overlay: Flight Path & Shot Vector */}
        <svg className="absolute inset-0 w-full h-full pointer-events-none">
          <defs>
            <linearGradient id="deliveryGrad" x1="0%" y1="0%" x2="0%" y2="100%">
              <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.8" />
              <stop offset="50%" stopColor="#ef4444" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#06b6d4" stopOpacity="1" />
            </linearGradient>
            <linearGradient id="shotGrad" x1="50%" y1="82%" x2={`${shotEnd.x}%`} y2={`${shotEnd.y}%`}>
              <stop offset="0%" stopColor="#00e701" stopOpacity="0.9" />
              <stop offset="100%" stopColor="#38bdf8" stopOpacity="0.4" />
            </linearGradient>
          </defs>

          {/* Trajectory from Bowler to Pitch Bounce */}
          {delivery && (
            <line
              x1="50%"
              y1="14%"
              x2={`${bouncePoint.x}%`}
              y2={`${bouncePoint.y}%`}
              stroke="url(#deliveryGrad)"
              strokeWidth="2.5"
              strokeDasharray="4 2"
              className="animate-pulse"
            />
          )}

          {/* Trajectory from Bounce to Striker Crease */}
          {delivery && (
            <line
              x1={`${bouncePoint.x}%`}
              y1={`${bouncePoint.y}%`}
              x2="50%"
              y2="82%"
              stroke="#06b6d4"
              strokeWidth="3"
            />
          )}

          {/* Shot Vector Trajectory to Boundary / Outfield */}
          {delivery && !delivery.isWicket && (animPhase === "HIT" || animPhase === "RESULT") && (
            <line
              x1="50%"
              y1="82%"
              x2={`${shotEnd.x}%`}
              y2={`${shotEnd.y}%`}
              stroke="url(#shotGrad)"
              strokeWidth={delivery.isBoundary ? "4" : "2.5"}
              strokeLinecap="round"
            />
          )}
        </svg>

        {/* Expanding Pitch Bounce Mark Ripple */}
        {showRipple && (
          <div
            className="absolute h-8 w-8 rounded-full border-2 border-red-500 bg-red-500/30 -translate-x-1/2 -translate-y-1/2 animate-ping"
            style={{ left: `${bouncePoint.x}%`, top: `${bouncePoint.y}%` }}
          />
        )}

        {/* Animated Leather Cricket Ball */}
        <div
          className="absolute z-20 transition-all duration-300 ease-out"
          style={{
            left: `${ballPos.x}%`,
            top: `${ballPos.y}%`,
            transform: "translate(-50%, -50%)",
          }}
        >
          <div className="relative">
            {/* Red Cricket Ball with Seam */}
            <div
              className={`rounded-full shadow-lg border border-red-950 flex items-center justify-center ${
                delivery?.isBoundary
                  ? "h-5 w-5 bg-gradient-to-tr from-red-700 via-red-500 to-amber-400 shadow-[0_0_12px_rgba(239,68,68,0.9)]"
                  : "h-4 w-4 bg-gradient-to-tr from-red-800 via-red-600 to-red-400"
              }`}
            >
              {/* White Stitched Seam */}
              <div className="w-[1px] h-full bg-white/70 rotate-45" />
            </div>

            {/* Ball Motion Glow Trail */}
            {delivery?.isBoundary && (
              <span className="absolute -inset-1 rounded-full bg-amber-400/40 blur-xs animate-pulse" />
            )}
          </div>
        </div>

        {/* Broadcast Live Event Banner Overlay */}
        <div className="absolute inset-x-4 bottom-3 z-30 flex items-center justify-center">
          {delivery ? (
            <div
              className={`px-4 py-2 rounded-2xl backdrop-blur-md shadow-2xl border flex items-center gap-2.5 transition-all duration-300 animate-in fade-in zoom-in-95 ${
                delivery.eventLabel === "SIX"
                  ? "bg-purple-950/90 border-purple-500/80 text-purple-200 shadow-purple-500/50"
                  : delivery.eventLabel === "FOUR"
                  ? "bg-blue-950/90 border-blue-500/80 text-blue-200 shadow-blue-500/50"
                  : delivery.eventLabel === "WICKET"
                  ? "bg-red-950/95 border-red-500 text-red-200 shadow-red-500/60"
                  : delivery.eventLabel === "DOT"
                  ? "bg-slate-900/90 border-slate-700 text-slate-300"
                  : "bg-emerald-950/90 border-emerald-500/80 text-emerald-200"
              }`}
            >
              {delivery.eventLabel === "SIX" && (
                <Zap className="h-5 w-5 text-yellow-300 fill-yellow-300 animate-bounce" />
              )}
              {delivery.eventLabel === "FOUR" && (
                <Flame className="h-5 w-5 text-blue-400 fill-blue-400 animate-pulse" />
              )}
              {delivery.eventLabel === "WICKET" && (
                <ShieldAlert className="h-5 w-5 text-red-400 fill-red-400 animate-bounce" />
              )}
              {delivery.eventLabel === "DOT" && (
                <Target className="h-4 w-4 text-slate-400" />
              )}

              <div className="text-center">
                <div className="text-xs sm:text-sm font-black tracking-wider uppercase flex items-center gap-1.5">
                  <span>
                    {delivery.eventLabel === "SIX"
                      ? "⚡ MAXIMUM! 96m SIX"
                      : delivery.eventLabel === "FOUR"
                      ? "🔥 CRACKING FOUR!"
                      : delivery.eventLabel === "WICKET"
                      ? "💥 WICKET! TIMBER!"
                      : delivery.eventLabel === "DOT"
                      ? "• DOT BALL (0 RUNS)"
                      : `🏃 ${delivery.runs} RUN (STRIKE ROTATED)`}
                  </span>
                </div>
                <div className="text-[10px] font-mono text-slate-300 truncate max-w-[280px]">
                  {delivery.commentary}
                </div>
              </div>
            </div>
          ) : (
            <div className="px-3 py-1.5 rounded-xl bg-black/60 border border-white/10 text-[11px] font-mono text-slate-300">
              Awaiting Bowler Delivery Stride...
            </div>
          )}
        </div>
      </div>

      {/* Field Radar Legend & Live Telemetry Metrics */}
      <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[10px] sm:text-[11px] font-mono">
        <div className="p-2 rounded-xl bg-[#091522] border border-cyan-900/40">
          <span className="text-slate-400 block text-[9px] uppercase font-bold">Pitch Length</span>
          <span className="text-cyan-300 font-extrabold">
            {delivery?.pitchLine.replace("_", " ") || "GOOD LENGTH"}
          </span>
        </div>
        <div className="p-2 rounded-xl bg-[#091522] border border-cyan-900/40">
          <span className="text-slate-400 block text-[9px] uppercase font-bold">Release Speed</span>
          <span className="text-amber-300 font-extrabold">
            {delivery ? `${delivery.speedKmh.toFixed(1)} km/h` : "145.2 km/h"}
          </span>
        </div>
        <div className="p-2 rounded-xl bg-[#091522] border border-cyan-900/40">
          <span className="text-slate-400 block text-[9px] uppercase font-bold">Shot Vector</span>
          <span className="text-emerald-300 font-extrabold truncate block">
            {shotEnd.label}
          </span>
        </div>
      </div>
    </div>
  );
}
