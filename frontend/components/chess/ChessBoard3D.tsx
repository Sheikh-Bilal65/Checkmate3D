"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import * as THREE from "three";
import type { Color, PieceSymbol, Square } from "chess.js";
import type { ChessSkinId, ChessVariant } from "@/lib/telegram";
import { parseBoardFromFen } from "@/lib/chess/variants";

export type ChessThemeId = ChessSkinId;
export type CameraPreset = "3d" | "top" | "cinematic";

// Render quality: High (full DPR/shadows), Balanced (capped DPR, 512px
// shadows), Low (DPR 1, no antialias, basic shadows, low-power GPU).
// Persisted by the caller in localStorage under
// "checkmate3d_board_quality"; the default is Balanced on mobile /
// Telegram WebView and Low on low-end devices.
export type BoardQuality = "high" | "balanced" | "low";

export function detectDefaultBoardQuality(): BoardQuality {
  if (typeof window === "undefined") return "balanced";
  const ua = navigator.userAgent || "";
  const isTelegram =
    Boolean((window as unknown as { Telegram?: { WebApp?: unknown } }).Telegram?.WebApp) || /Telegram/i.test(ua);
  const smallScreen = Math.min(window.innerWidth, window.innerHeight) < 480;
  const lowEnd =
    (navigator.hardwareConcurrency ?? 8) <= 4 ||
    ((navigator as unknown as { deviceMemory?: number }).deviceMemory ?? 8) <= 4;
  if (lowEnd) return "low";
  if (isTelegram || smallScreen) return "balanced";
  return "high";
}

const QUALITY_SETTINGS: Record<
  BoardQuality,
  { dprCap: number; antialias: boolean; shadowSize: number; shadowType: THREE.ShadowMapType; powerPreference: "high-performance" | "low-power" }
> = {
  high: { dprCap: 2, antialias: true, shadowSize: 1024, shadowType: THREE.PCFSoftShadowMap, powerPreference: "high-performance" },
  balanced: { dprCap: 1.5, antialias: true, shadowSize: 512, shadowType: THREE.PCFSoftShadowMap, powerPreference: "high-performance" },
  low: { dprCap: 1, antialias: false, shadowSize: 512, shadowType: THREE.BasicShadowMap, powerPreference: "low-power" },
};

interface ChessBoard3DProps {
  fen: string;
  flipped: boolean;
  theme: ChessThemeId;
  variant?: ChessVariant;
  cameraPreset: CameraPreset;
  selectedSquare: Square | null;
  legalTargets: Square[];
  lastMove: { from: Square; to: Square } | null;
  checkedSquare: Square | null;
  hintMove: { from: Square; to: Square } | null;
  capturedPieces?: { white: PieceSymbol[]; black: PieceSymbol[] };
  disabled?: boolean;
  isActive?: boolean;
  quality?: BoardQuality;
  onSquareClick: (sq: Square) => void;
}

interface ThemeSpec {
  bg: number;
  frameColor: number;
  rimColor: number;
  lightHex: string;
  darkHex: string;
  grainHex: string;
  coordHex: string;
  feltHex: number;
  whitePiece: number;
  blackPiece: number;
  whiteRoughness: number;
  blackRoughness: number;
  whiteMetal: number;
  blackMetal: number;
  whiteEmissive?: number;
  blackEmissive?: number;
  accentColor: number;
  lastMoveColor: number;
  collarHex: number;
  textureKind: "grain" | "marble" | "cyber" | "fabric";
}

const THEMES: Record<ChessThemeId, ThemeSpec> = {
  obsidian_volt: {
    bg: 0x090b0d,
    frameColor: 0x111519,
    rimColor: 0xa4eb67,
    lightHex: "#55606a",
    darkHex: "#191f25",
    grainHex: "#313a42",
    coordHex: "#c4d0cc",
    feltHex: 0x263f18,
    whitePiece: 0xf4f3ed,
    blackPiece: 0x2a313a,
    whiteRoughness: 0.28,
    blackRoughness: 0.22,
    whiteMetal: 0.1,
    blackMetal: 0.36,
    blackEmissive: 0x090d12,
    accentColor: 0xa4eb67,
    lastMoveColor: 0x7bc943,
    collarHex: 0x6f7a85,
    textureKind: "grain",
  },
  crimson_velvet: {
    bg: 0x0e080a,
    frameColor: 0x261015,
    rimColor: 0xe36274,
    lightHex: "#eddcc8",
    darkHex: "#69222d",
    grainHex: "#44131b",
    coordHex: "#e6b8bf",
    feltHex: 0x5c111e,
    whitePiece: 0xf8ece0,
    blackPiece: 0x302026,
    whiteRoughness: 0.28,
    blackRoughness: 0.22,
    whiteMetal: 0.08,
    blackMetal: 0.28,
    blackEmissive: 0x12070a,
    accentColor: 0xe36274,
    lastMoveColor: 0xc2495c,
    collarHex: 0xb88958,
    textureKind: "fabric",
  },
  royal_rosewood: {
    bg: 0x0c0907,
    frameColor: 0x2e1a11,
    rimColor: 0xc89554,
    lightHex: "#ead3ad",
    darkHex: "#6a3a26",
    grainHex: "#472315",
    coordHex: "#dfc49a",
    feltHex: 0x1e4d2b,
    whitePiece: 0xf6e5c8,
    blackPiece: 0x361f16,
    whiteRoughness: 0.3,
    blackRoughness: 0.24,
    whiteMetal: 0.06,
    blackMetal: 0.14,
    blackEmissive: 0x100704,
    accentColor: 0xe5b769,
    lastMoveColor: 0xc49547,
    collarHex: 0x9b7240,
    textureKind: "grain",
  },
  arctic_sapphire: {
    bg: 0x060b12,
    frameColor: 0x101c2a,
    rimColor: 0x5cd3ff,
    lightHex: "#d7e6f5",
    darkHex: "#214263",
    grainHex: "#152b42",
    coordHex: "#9fd6f7",
    feltHex: 0x0f2f4d,
    whitePiece: 0xf1f7ff,
    blackPiece: 0x213a54,
    whiteRoughness: 0.22,
    blackRoughness: 0.18,
    whiteMetal: 0.22,
    blackMetal: 0.48,
    blackEmissive: 0x071422,
    accentColor: 0x38bdf8,
    lastMoveColor: 0x2597d0,
    collarHex: 0x6ea6c9,
    textureKind: "marble",
  },
  imperial_marble: {
    bg: 0x0c0b09,
    frameColor: 0x1f1a14,
    rimColor: 0xf0c44d,
    lightHex: "#f3eee4",
    darkHex: "#201e1c",
    grainHex: "#7c7264",
    coordHex: "#edd27a",
    feltHex: 0x453512,
    whitePiece: 0xf9f5e8,
    blackPiece: 0x282522,
    whiteRoughness: 0.2,
    blackRoughness: 0.17,
    whiteMetal: 0.2,
    blackMetal: 0.36,
    blackEmissive: 0x0a0907,
    accentColor: 0xf0c44d,
    lastMoveColor: 0xd4a437,
    collarHex: 0xcba13e,
    textureKind: "marble",
  },
  cyber_emerald: {
    bg: 0x040b09,
    frameColor: 0x091915,
    rimColor: 0x2ee58d,
    lightHex: "#214237",
    darkHex: "#0b1a15",
    grainHex: "#2ee58d",
    coordHex: "#70f5b5",
    feltHex: 0x0a3826,
    whitePiece: 0xdfffee,
    blackPiece: 0x104232,
    whiteRoughness: 0.16,
    blackRoughness: 0.15,
    whiteMetal: 0.34,
    blackMetal: 0.56,
    whiteEmissive: 0x123c29,
    blackEmissive: 0x09422e,
    accentColor: 0x2ee58d,
    lastMoveColor: 0x1ec877,
    collarHex: 0x2ee58d,
    textureKind: "cyber",
  },
};

function squareToWorld(square: Square): { x: number; z: number } {
  const file = square.charCodeAt(0) - 97;
  const rank = 8 - Number(square[1]);
  return { x: file - 3.5, z: rank - 3.5 };
}

function makeSquareTexture(baseHex: string, grainHex: string, kind: ThemeSpec["textureKind"]): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 256;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 256);

    ctx.strokeStyle = "rgba(0,0,0,0.24)";
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, 250, 250);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.lineWidth = 2;
    ctx.strokeRect(8, 8, 240, 240);

    if (kind === "cyber") {
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = grainHex;
      ctx.lineWidth = 2;
      ctx.strokeRect(14, 14, 228, 228);
      ctx.beginPath();
      ctx.moveTo(0, 128);
      ctx.lineTo(256, 128);
      ctx.moveTo(128, 0);
      ctx.lineTo(128, 256);
      ctx.stroke();
    } else if (kind === "marble") {
      ctx.globalAlpha = 0.22;
      ctx.strokeStyle = grainHex;
      for (let i = 0; i < 8; i += 1) {
        ctx.lineWidth = (i % 3) + 1;
        ctx.beginPath();
        const startY = i * 32;
        ctx.moveTo(0, startY);
        ctx.bezierCurveTo(85, startY + ((i % 2) * 30 - 15), 170, startY - ((i % 2) * 24 - 12), 256, startY + 14);
        ctx.stroke();
      }
    } else if (kind === "fabric") {
      ctx.globalAlpha = 0.14;
      ctx.strokeStyle = grainHex;
      ctx.lineWidth = 1.5;
      for (let i = 0; i < 256; i += 12) {
        ctx.beginPath();
        ctx.moveTo(i, 0);
        ctx.lineTo(i, 256);
        ctx.moveTo(0, i);
        ctx.lineTo(256, i);
        ctx.stroke();
      }
    } else {
      ctx.globalAlpha = 0.15;
      ctx.strokeStyle = grainHex;
      ctx.lineWidth = 1.8;
      for (let i = 0; i < 22; i += 1) {
        const y = i * 12 + (i % 3) * 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(84, y + ((i % 2) * 7 - 3.5), 172, y - ((i % 2) * 7 - 3.5), 256, y);
        ctx.stroke();
      }
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makeCoordTexture(label: string, color: string): THREE.CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (ctx) {
    ctx.clearRect(0, 0, 128, 128);
    ctx.fillStyle = color;
    ctx.font = "700 62px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(label, 64, 68);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// Studio environment, tinted toward the theme accent so a skin change
// re-lights the pieces (the old env is disposed by the caller).
function createStudioEnvironment(renderer: THREE.WebGLRenderer, accentHex?: number): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const envScene = new THREE.Scene();
  envScene.background = new THREE.Color(0x0b0f14);

  const topBox = new THREE.Mesh(new THREE.PlaneGeometry(16, 16), new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
  topBox.position.set(0, 10, 0);
  topBox.rotation.x = Math.PI / 2;
  envScene.add(topBox);

  const warmColor =
    accentHex === undefined
      ? new THREE.Color(0xffe4be)
      : new THREE.Color(0xffe4be).lerp(new THREE.Color(accentHex), 0.45);
  const warmSide = new THREE.Mesh(new THREE.PlaneGeometry(10, 8), new THREE.MeshBasicMaterial({ color: warmColor, side: THREE.DoubleSide }));
  warmSide.position.set(10, 5, 4);
  warmSide.lookAt(0, 0, 0);
  envScene.add(warmSide);

  const coolSide = new THREE.Mesh(new THREE.PlaneGeometry(10, 8), new THREE.MeshBasicMaterial({ color: 0xaad4ff, side: THREE.DoubleSide }));
  coolSide.position.set(-10, 5, -4);
  coolSide.lookAt(0, 0, 0);
  envScene.add(coolSide);

  const rt = pmrem.fromScene(envScene, 0.04);
  pmrem.dispose();
  topBox.geometry.dispose();
  (topBox.material as THREE.Material).dispose();
  warmSide.geometry.dispose();
  (warmSide.material as THREE.Material).dispose();
  coolSide.geometry.dispose();
  (coolSide.material as THREE.Material).dispose();
  return rt.texture;
}

// Double-point crease helper so LatheGeometry keeps razor-sharp architectural edges!
function buildSharpLathe(points: Array<[number, number]>, segments = 36): THREE.LatheGeometry {
  return new THREE.LatheGeometry(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
    segments
  );
}

interface PiecePartSpec {
  geo: THREE.BufferGeometry;
  slot: "body" | "felt" | "collar";
  pos?: [number, number, number];
  rot?: [number, number, number];
}

// Built ONCE per board canvas mount & reused across ALL moves -> ZERO GPU leaks!
function buildSharedPieceGeometryBank(): {
  templates: Record<PieceSymbol, PiecePartSpec[]>;
  dispose: () => void;
} {
  const createdGeos: THREE.BufferGeometry[] = [];
  const track = <T extends THREE.BufferGeometry>(g: T): T => {
    createdGeos.push(g);
    return g;
  };

  // Sharp beveled Lathe bases shared or customized per piece
  const feltDiscSmall = track(new THREE.CylinderGeometry(0.305, 0.305, 0.012, 28));
  const feltDiscMed = track(new THREE.CylinderGeometry(0.34, 0.34, 0.012, 28));
  const feltDiscLarge = track(new THREE.CylinderGeometry(0.37, 0.37, 0.012, 30));

  // Pawn: sharp stepped pedestal + clean undercut waist + distinct flat-top collar + defined orb
  const pawnBody = track(
    buildSharpLathe([
      [0, 0.012], [0.31, 0.012], [0.31, 0.055], [0.275, 0.085], [0.29, 0.125],
      [0.21, 0.165], [0.21, 0.18], [0.16, 0.32], [0.105, 0.51],
      [0.195, 0.535], [0.195, 0.56], [0.11, 0.575], [0, 0.585],
    ])
  );
  const pawnCollar = track(new THREE.TorusGeometry(0.15, 0.014, 10, 28));
  const pawnHead = track(new THREE.SphereGeometry(0.175, 28, 22));
  const pawnPip = track(new THREE.CylinderGeometry(0.03, 0.055, 0.04, 14));

  // Rook: crisp bevel masonry base, concave wall, sharp overhanging gallery lip + 6 tapered crenellations
  const rookBody = track(
    buildSharpLathe([
      [0, 0.012], [0.345, 0.012], [0.345, 0.068], [0.3, 0.105], [0.315, 0.155],
      [0.24, 0.215], [0.24, 0.235], [0.2, 0.44], [0.19, 0.61],
      [0.272, 0.655], [0.272, 0.75], [0.175, 0.75], [0.175, 0.68], [0, 0.68],
    ])
  );
  const rookRing = track(new THREE.TorusGeometry(0.242, 0.014, 10, 30));
  const rookMerlon = track(new THREE.BoxGeometry(0.108, 0.125, 0.088));
  const rookSpecs: PiecePartSpec[] = [
    { geo: feltDiscMed, slot: "felt", pos: [0, 0.006, 0] },
    { geo: rookBody, slot: "body" },
    { geo: rookRing, slot: "collar", pos: [0, 0.655, 0], rot: [Math.PI / 2, 0, 0] },
  ];
  for (let i = 0; i < 6; i += 1) {
    const a = (i * Math.PI * 2) / 6;
    rookSpecs.push({
      geo: rookMerlon,
      slot: "body",
      pos: [Math.cos(a) * 0.218, 0.81, Math.sin(a) * 0.218],
      rot: [0, -a, 0],
    });
  }

  // Knight: crisp turned pedestal + anatomical sculpted chest/neck + swept mane crest + sharp muzzle & ears
  const knightBase = track(
    buildSharpLathe([
      [0, 0.012], [0.345, 0.012], [0.345, 0.068], [0.3, 0.105], [0.315, 0.155],
      [0.245, 0.22], [0.245, 0.245], [0, 0.25],
    ])
  );
  const knightRing = track(new THREE.TorusGeometry(0.242, 0.014, 10, 28));

  const horseProfile = new THREE.Shape();
  horseProfile.moveTo(-0.18, 0.24);
  horseProfile.lineTo(0.21, 0.24);
  horseProfile.bezierCurveTo(0.24, 0.42, 0.13, 0.56, 0.17, 0.65); // Arched chest
  horseProfile.lineTo(0.29, 0.72); // Throat notch
  horseProfile.lineTo(0.32, 0.78); // Lower jaw tip
  horseProfile.lineTo(0.28, 0.86); // Upper nose bridge
  horseProfile.lineTo(0.08, 0.94); // Forehead brow
  horseProfile.lineTo(0.03, 1.08); // Forelock peak
  horseProfile.lineTo(-0.07, 0.99);
  horseProfile.lineTo(-0.14, 1.07); // Back ear notch
  horseProfile.bezierCurveTo(-0.28, 0.88, -0.29, 0.52, -0.18, 0.24);

  const knightHeadGeo = track(
    new THREE.ExtrudeGeometry(horseProfile, {
      depth: 0.21,
      bevelEnabled: true,
      bevelThickness: 0.045,
      bevelSize: 0.034,
      bevelSegments: 4,
    })
  );
  knightHeadGeo.translate(0, 0, -0.105);

  const maneFin = new THREE.Shape();
  maneFin.moveTo(-0.16, 0.96);
  maneFin.bezierCurveTo(-0.31, 0.78, -0.32, 0.48, -0.21, 0.26);
  maneFin.lineTo(-0.13, 0.26);
  maneFin.bezierCurveTo(-0.21, 0.48, -0.21, 0.74, -0.1, 0.93);
  maneFin.closePath();
  const knightManeGeo = track(
    new THREE.ExtrudeGeometry(maneFin, {
      depth: 0.06,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
    })
  );
  knightManeGeo.translate(0, 0, -0.03);

  const knightEar = track(new THREE.ConeGeometry(0.042, 0.13, 6));
  const knightSpecs: PiecePartSpec[] = [
    { geo: feltDiscMed, slot: "felt", pos: [0, 0.006, 0] },
    { geo: knightBase, slot: "body" },
    { geo: knightRing, slot: "collar", pos: [0, 0.235, 0], rot: [Math.PI / 2, 0, 0] },
    { geo: knightHeadGeo, slot: "body" },
    { geo: knightManeGeo, slot: "collar" },
    { geo: knightEar, slot: "body", pos: [-0.04, 1.06, -0.065], rot: [-0.15, 0, 0.18] },
    { geo: knightEar, slot: "body", pos: [-0.04, 1.06, 0.065], rot: [0.15, 0, 0.18] },
  ];

  // Bishop: tall tapered shaft + sharp overhanging skirt collar + carved pointed mitre + diagonal notch detail + finial
  const bishopBody = track(
    buildSharpLathe([
      [0, 0.012], [0.335, 0.012], [0.335, 0.068], [0.29, 0.105], [0.305, 0.155],
      [0.215, 0.21], [0.215, 0.228], [0.15, 0.46], [0.115, 0.635],
      [0.22, 0.665], [0.22, 0.695], [0.125, 0.72],
      [0.18, 0.855], [0.135, 0.99], [0.055, 1.075], [0, 1.095],
    ])
  );
  const bishopRing = track(new THREE.TorusGeometry(0.188, 0.014, 10, 28));
  const bishopCleftBand = track(new THREE.TorusGeometry(0.145, 0.011, 8, 24));
  const bishopFinial = track(new THREE.SphereGeometry(0.065, 16, 14));

  // Queen: stately column + sharp double girdle + flared 8-point spiked crown + dome orb
  const queenBody = track(
    buildSharpLathe([
      [0, 0.012], [0.365, 0.012], [0.365, 0.078], [0.315, 0.12], [0.335, 0.175],
      [0.235, 0.235], [0.235, 0.255], [0.155, 0.56], [0.132, 0.825],
      [0.255, 0.865], [0.255, 0.9], [0.162, 0.93],
      [0.272, 1.09], [0.215, 1.155], [0, 1.155],
    ])
  );
  const queenRing = track(new THREE.TorusGeometry(0.225, 0.014, 10, 30));
  const queenSpire = track(new THREE.ConeGeometry(0.038, 0.115, 8));
  const queenPearl = track(new THREE.SphereGeometry(0.036, 12, 10));
  const queenDome = track(new THREE.SphereGeometry(0.092, 18, 14));
  const queenTip = track(new THREE.SphereGeometry(0.038, 12, 10));
  const queenSpecs: PiecePartSpec[] = [
    { geo: feltDiscLarge, slot: "felt", pos: [0, 0.006, 0] },
    { geo: queenBody, slot: "body" },
    { geo: queenRing, slot: "collar", pos: [0, 0.88, 0], rot: [Math.PI / 2, 0, 0] },
    { geo: queenDome, slot: "body", pos: [0, 1.22, 0] },
    { geo: queenTip, slot: "collar", pos: [0, 1.325, 0] },
  ];
  for (let i = 0; i < 8; i += 1) {
    const a = (i * Math.PI * 2) / 8;
    const rx = Math.cos(a) * 0.225;
    const rz = Math.sin(a) * 0.225;
    queenSpecs.push({ geo: queenSpire, slot: "body", pos: [rx, 1.185, rz], rot: [0, -a, -0.15] });
    queenSpecs.push({ geo: queenPearl, slot: "collar", pos: [Math.cos(a) * 0.235, 1.245, Math.sin(a) * 0.235] });
  }

  // King: widest weighted plinth + bold tall royal column + crisp collar + royal bowl + sharp 3D Maltese Cross
  const kingBody = track(
    buildSharpLathe([
      [0, 0.012], [0.375, 0.012], [0.375, 0.082], [0.325, 0.125], [0.345, 0.185],
      [0.245, 0.245], [0.245, 0.265], [0.165, 0.59], [0.14, 0.89],
      [0.275, 0.935], [0.275, 0.975], [0.18, 1.01],
      [0.265, 1.185], [0.22, 1.21], [0, 1.215],
    ])
  );
  const kingRing = track(new THREE.TorusGeometry(0.24, 0.015, 10, 32));
  const kingCrossVert = track(new THREE.BoxGeometry(0.064, 0.255, 0.064));
  const kingCrossHoriz = track(new THREE.BoxGeometry(0.195, 0.064, 0.064));
  const kingGem = track(new THREE.OctahedronGeometry(0.04, 0));

  const templates: Record<PieceSymbol, PiecePartSpec[]> = {
    p: [
      { geo: feltDiscSmall, slot: "felt", pos: [0, 0.006, 0] },
      { geo: pawnBody, slot: "body" },
      { geo: pawnCollar, slot: "collar", pos: [0, 0.545, 0], rot: [Math.PI / 2, 0, 0] },
      { geo: pawnHead, slot: "body", pos: [0, 0.725, 0] },
      { geo: pawnPip, slot: "body", pos: [0, 0.895, 0] },
    ],
    r: rookSpecs,
    n: knightSpecs,
    b: [
      { geo: feltDiscMed, slot: "felt", pos: [0, 0.006, 0] },
      { geo: bishopBody, slot: "body" },
      { geo: bishopRing, slot: "collar", pos: [0, 0.68, 0], rot: [Math.PI / 2, 0, 0] },
      { geo: bishopCleftBand, slot: "collar", pos: [0, 0.905, 0], rot: [0.68, 0.3, 0] },
      { geo: bishopFinial, slot: "body", pos: [0, 1.135, 0] },
    ],
    q: queenSpecs,
    k: [
      { geo: feltDiscLarge, slot: "felt", pos: [0, 0.006, 0] },
      { geo: kingBody, slot: "body" },
      { geo: kingRing, slot: "collar", pos: [0, 0.955, 0], rot: [Math.PI / 2, 0, 0] },
      { geo: kingCrossVert, slot: "body", pos: [0, 1.32, 0] },
      { geo: kingCrossHoriz, slot: "body", pos: [0, 1.35, 0] },
      { geo: kingGem, slot: "collar", pos: [0, 1.35, 0] },
    ],
  };

  return {
    templates,
    dispose: () => {
      createdGeos.forEach((g) => g.dispose());
    },
  };
}

function instantiatePieceFromBank(
  type: PieceSymbol,
  color: Color,
  templates: Record<PieceSymbol, PiecePartSpec[]>,
  bodyMat: THREE.MeshStandardMaterial,
  feltMat: THREE.MeshStandardMaterial,
  collarMat: THREE.MeshStandardMaterial
): THREE.Group {
  const group = new THREE.Group();
  const specs = templates[type];
  for (const part of specs) {
    const mat = part.slot === "felt" ? feltMat : part.slot === "collar" ? collarMat : bodyMat;
    const mesh = new THREE.Mesh(part.geo, mat);
    if (part.pos) mesh.position.set(part.pos[0], part.pos[1], part.pos[2]);
    if (part.rot) mesh.rotation.set(part.rot[0], part.rot[1], part.rot[2]);
    mesh.castShadow = part.slot !== "felt";
    mesh.receiveShadow = true;
    group.add(mesh);
  }
  if (type === "n") {
    group.rotation.y = color === "w" ? Math.PI / 2 : -Math.PI / 2;
  }
  return group;
}

export function ChessBoard3D({
  fen,
  flipped,
  theme,
  variant = "standard",
  cameraPreset,
  selectedSquare,
  legalTargets,
  lastMove,
  checkedSquare,
  hintMove,
  capturedPieces,
  disabled = false,
  isActive = true,
  quality = "balanced",
  onSquareClick,
}: ChessBoard3DProps) {
  // WebGL failure / context-loss UI state. webglError renders the 2D
  // fallback below; contextLost shows a "tap to reload board" overlay.
  const [webglError, setWebglError] = useState<string | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const [webglRetry, setWebglRetry] = useState(0);
  // Keyboard navigation focus square (arrow keys + Enter, see onKeyDown).
  const [focusSquare, setFocusSquare] = useState<Square | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onSquareClickRef = useRef(onSquareClick);
  const disabledRef = useRef(disabled);
  onSquareClickRef.current = onSquareClick;
  disabledRef.current = disabled;

  const sceneRefs = useRef<{
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    renderer: THREE.WebGLRenderer;
    envTex: THREE.Texture;
    boardGroup: THREE.Group;
    pieceLayer: THREE.Group;
    capturedLayer: THREE.Group;
    markerLayer: THREE.Group;
    kothLayer: THREE.Group;
    particleLayer: THREE.Group;
    selBorderGroup: THREE.Group;
    squareMeshes: Map<Square, THREE.Mesh>;
    squareMaterials: Map<Square, { base: THREE.MeshStandardMaterial; isLight: boolean }>;
    pieceMeshes: Map<Square, THREE.Group>;
    geomBank: ReturnType<typeof buildSharedPieceGeometryBank>;
    dotPool: THREE.Mesh[];
    ringPool: THREE.Mesh[];
    sparkGeo: THREE.OctahedronGeometry;
    sparkMat: THREE.MeshBasicMaterial;
    activeAnim: {
      group: THREE.Group;
      from: { x: number; z: number };
      to: { x: number; z: number };
      start: number;
      duration: number;
      isKnight: boolean;
    } | null;
    particles: Array<{ mesh: THREE.Mesh; vx: number; vy: number; vz: number; life: number }>;
    orbit: {
      yaw: number;
      targetYaw: number;
      pitch: number;
      targetPitch: number;
      dist: number;
      targetDist: number;
    };
    themeSpec: ThemeSpec;
    rimLight: THREE.PointLight;
    coordMats: THREE.MeshBasicMaterial[];
    coordLabels: string[];
    dotMat: THREE.MeshBasicMaterial;
    ringMat: THREE.MeshBasicMaterial;
    selBorderMat: THREE.MeshBasicMaterial;
    focusBorderGroup: THREE.Group;
    lightTex: THREE.CanvasTexture;
    darkTex: THREE.CanvasTexture;
    prevBoard: ReturnType<typeof parseBoardFromFen>["board"] | null;
    prevCapturedSig: string;
    lightMat: THREE.MeshStandardMaterial;
    darkMat: THREE.MeshStandardMaterial;
    whitePieceMat: THREE.MeshStandardMaterial;
    blackPieceMat: THREE.MeshStandardMaterial;
    feltMat: THREE.MeshStandardMaterial;
    collarMat: THREE.MeshStandardMaterial;
    frameMat: THREE.MeshStandardMaterial;
    rimMat: THREE.MeshStandardMaterial;
    prevRenderSig: string;
    texturesToDispose: THREE.Texture[];
    pausedByVisibility: boolean;
    isActive: boolean;
    variant: ChessVariant;
    needsRender: boolean;
    needsShadowUpdate: boolean;
    scheduleFrame: () => void;
  } | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const spec = THEMES[theme] || THEMES.obsidian_volt;
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(spec.bg);

    const width = Math.max(300, container.clientWidth);
    const height = Math.max(300, container.clientHeight);
    const camera = new THREE.PerspectiveCamera(38, width / height, 0.1, 60);

    // WebGL failure: if the renderer cannot be created (blocked WebGL,
    // no GPU, headless env), show the 2D fallback instead of crashing.
    const qSettings = QUALITY_SETTINGS[quality] ?? QUALITY_SETTINGS.balanced;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: qSettings.antialias, powerPreference: qSettings.powerPreference });
      if (!renderer.getContext()) throw new Error("WebGL context is unavailable");
    } catch (err) {
      setWebglError(err instanceof Error ? err.message : "WebGL is unavailable on this device");
      return undefined;
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qSettings.dprCap));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false; // Update shadow map strictly when board/pieces change!
    renderer.shadowMap.type = qSettings.shadowType;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.domElement.style.display = "block";
    renderer.domElement.style.width = "100%";
    renderer.domElement.style.height = "100%";
    renderer.domElement.style.touchAction = "none";
    container.appendChild(renderer.domElement);

    const envTex = createStudioEnvironment(renderer, spec.accentColor);
    scene.environment = envTex;
    scene.environmentIntensity = 0.78;

    const ambient = new THREE.HemisphereLight(0xf6f8ff, 0x1b2026, 0.72);
    scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff5e4, 1.9);
    keyLight.position.set(5.5, 11.5, 6.5);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(qSettings.shadowSize, qSettings.shadowSize);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 28;
    keyLight.shadow.camera.left = -6;
    keyLight.shadow.camera.right = 6;
    keyLight.shadow.camera.top = 6;
    keyLight.shadow.camera.bottom = -6;
    keyLight.shadow.bias = -0.0004;
    scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xb8dcff, 0.86);
    fillLight.position.set(-7, 6.5, -5);
    scene.add(fillLight);

    const rimLight = new THREE.PointLight(spec.rimColor, 0.75, 18);
    rimLight.position.set(0, 4.8, -5.8);
    scene.add(rimLight);

    const boardGroup = new THREE.Group();
    scene.add(boardGroup);

    const frameMat = new THREE.MeshStandardMaterial({ color: spec.frameColor, roughness: 0.42, metalness: 0.25 });
    const rimMat = new THREE.MeshStandardMaterial({
      color: spec.rimColor,
      roughness: 0.22,
      metalness: 0.78,
      emissive: spec.rimColor,
      emissiveIntensity: 0.12,
    });
    const mortarMat = new THREE.MeshStandardMaterial({ color: 0x090b0d, roughness: 0.85 });

    const basePlinthGeo = new THREE.BoxGeometry(10.0, 0.36, 9.25);
    const mortarBedGeo = new THREE.BoxGeometry(8.08, 0.08, 8.08);
    const accentTrimGeo = new THREE.BoxGeometry(8.26, 0.085, 8.26);

    const basePlinth = new THREE.Mesh(basePlinthGeo, frameMat);
    basePlinth.position.y = -0.23;
    basePlinth.receiveShadow = true;
    boardGroup.add(basePlinth);

    const mortarBed = new THREE.Mesh(mortarBedGeo, mortarMat);
    mortarBed.position.y = -0.052;
    boardGroup.add(mortarBed);

    const accentTrim = new THREE.Mesh(accentTrimGeo, rimMat);
    accentTrim.position.y = -0.056;
    boardGroup.add(accentTrim);

    const texturesToDispose: THREE.Texture[] = [];
    const lightTex = makeSquareTexture(spec.lightHex, spec.grainHex, spec.textureKind);
    const darkTex = makeSquareTexture(spec.darkHex, spec.grainHex, spec.textureKind);
    texturesToDispose.push(lightTex, darkTex);

    const lightMat = new THREE.MeshStandardMaterial({ map: lightTex, roughness: 0.36, metalness: 0.08 });
    const darkMat = new THREE.MeshStandardMaterial({ map: darkTex, roughness: 0.34, metalness: 0.12 });

    const whitePieceMat = new THREE.MeshStandardMaterial({
      color: spec.whitePiece,
      roughness: spec.whiteRoughness,
      metalness: spec.whiteMetal,
      emissive: spec.whiteEmissive ?? 0x000000,
      emissiveIntensity: spec.whiteEmissive ? 0.25 : 0,
    });
    const blackPieceMat = new THREE.MeshStandardMaterial({
      color: spec.blackPiece,
      roughness: spec.blackRoughness,
      metalness: spec.blackMetal,
      emissive: spec.blackEmissive ?? 0x000000,
      emissiveIntensity: spec.blackEmissive ? 0.35 : 0,
    });
    const feltMat = new THREE.MeshStandardMaterial({ color: spec.feltHex, roughness: 0.92, metalness: 0.0 });
    const collarMat = new THREE.MeshStandardMaterial({ color: spec.collarHex, roughness: 0.28, metalness: 0.55 });

    const squareMeshes = new Map<Square, THREE.Mesh>();
    const squareMaterials = new Map<Square, { base: THREE.MeshStandardMaterial; isLight: boolean }>();
    const squareGeo = new THREE.BoxGeometry(0.975, 0.12, 0.975);

    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const file = String.fromCharCode(97 + c);
        const rank = String(8 - r);
        const sq = `${file}${rank}` as Square;
        const isLight = (r + c) % 2 === 0;
        const mat = (isLight ? lightMat : darkMat).clone();
        const mesh = new THREE.Mesh(squareGeo, mat);
        mesh.position.set(c - 3.5, -0.06, r - 3.5);
        mesh.receiveShadow = true;
        mesh.userData.square = sq;
        boardGroup.add(mesh);
        squareMeshes.set(sq, mesh);
        squareMaterials.set(sq, { base: mat, isLight });
      }
    }

    const coordPlane = new THREE.PlaneGeometry(0.32, 0.32);
    const coordMats: THREE.MeshBasicMaterial[] = [];
    for (let i = 0; i < 8; i += 1) {
      const fTex = makeCoordTexture(String.fromCharCode(65 + i), spec.coordHex);
      const rTex = makeCoordTexture(String(8 - i), spec.coordHex);
      texturesToDispose.push(fTex, rTex);
      const fMat = new THREE.MeshBasicMaterial({ map: fTex, transparent: true, opacity: 0.88 });
      const rMat = new THREE.MeshBasicMaterial({ map: rTex, transparent: true, opacity: 0.88 });
      coordMats.push(fMat, rMat);
      const fMesh = new THREE.Mesh(coordPlane, fMat);
      fMesh.rotation.x = -Math.PI / 2;
      fMesh.position.set(i - 3.5, -0.048, 4.32);
      boardGroup.add(fMesh);

      const rMesh = new THREE.Mesh(coordPlane, rMat);
      rMesh.rotation.x = -Math.PI / 2;
      rMesh.position.set(-4.32, -0.048, i - 3.5);
      boardGroup.add(rMesh);
    }

    const pieceLayer = new THREE.Group();
    const capturedLayer = new THREE.Group();
    const markerLayer = new THREE.Group();
    const kothLayer = new THREE.Group();
    const particleLayer = new THREE.Group();

    // Thin selection border in the theme accent colour (was hardcoded
    // purple 0xa855f7; now follows the paid skin — see theme effect).
    const selBorderGroup = new THREE.Group();
    const selBorderMat = new THREE.MeshBasicMaterial({ color: spec.accentColor });
    const barHGeo = new THREE.BoxGeometry(0.95, 0.012, 0.042);
    const barVGeo = new THREE.BoxGeometry(0.042, 0.012, 0.95);
    const topBar = new THREE.Mesh(barHGeo, selBorderMat);
    topBar.position.set(0, 0.008, -0.454);
    const botBar = new THREE.Mesh(barHGeo, selBorderMat);
    botBar.position.set(0, 0.008, 0.454);
    const leftBar = new THREE.Mesh(barVGeo, selBorderMat);
    leftBar.position.set(-0.454, 0.008, 0);
    const rightBar = new THREE.Mesh(barVGeo, selBorderMat);
    rightBar.position.set(0.454, 0.008, 0);
    selBorderGroup.add(topBar, botBar, leftBar, rightBar);
    selBorderGroup.visible = false;

    // Keyboard focus ring: a second, slightly larger border in the theme
    // accent, shown only while navigating with arrow keys.
    const focusBorderMat = new THREE.MeshBasicMaterial({ color: spec.accentColor, transparent: true, opacity: 0.9 });
    const focusBorderGroup = new THREE.Group();
    const focusBarHGeo = new THREE.BoxGeometry(1.0, 0.014, 0.05);
    const focusBarVGeo = new THREE.BoxGeometry(0.05, 0.014, 1.0);
    const fTop = new THREE.Mesh(focusBarHGeo, focusBorderMat);
    fTop.position.set(0, 0.01, -0.48);
    const fBot = new THREE.Mesh(focusBarHGeo, focusBorderMat);
    fBot.position.set(0, 0.01, 0.48);
    const fLeft = new THREE.Mesh(focusBarVGeo, focusBorderMat);
    fLeft.position.set(-0.48, 0.01, 0);
    const fRight = new THREE.Mesh(focusBarVGeo, focusBorderMat);
    fRight.position.set(0.48, 0.01, 0);
    focusBorderGroup.add(fTop, fBot, fLeft, fRight);
    focusBorderGroup.visible = false;

    // Pooled legal move dot / capture ring meshes (32 each — zero per-click GPU allocs!)
    const dotGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.024, 20);
    const ringGeo = new THREE.RingGeometry(0.32, 0.42, 26);
    const dotMat = new THREE.MeshBasicMaterial({ color: spec.accentColor, transparent: true, opacity: 0.85 });
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xf45d55, side: THREE.DoubleSide, transparent: true, opacity: 0.9 });
    const dotPool: THREE.Mesh[] = [];
    const ringPool: THREE.Mesh[] = [];
    for (let i = 0; i < 32; i += 1) {
      const dm = new THREE.Mesh(dotGeo, dotMat);
      dm.visible = false;
      markerLayer.add(dm);
      dotPool.push(dm);

      const rm = new THREE.Mesh(ringGeo, ringMat);
      rm.rotation.x = -Math.PI / 2;
      rm.visible = false;
      markerLayer.add(rm);
      ringPool.push(rm);
    }

    const sparkGeo = new THREE.OctahedronGeometry(0.06, 0);
    const sparkMat = new THREE.MeshBasicMaterial({ color: spec.accentColor });

    boardGroup.add(pieceLayer, capturedLayer, markerLayer, kothLayer, particleLayer, selBorderGroup, focusBorderGroup);

    const geomBank = buildSharedPieceGeometryBank();

    const initialYaw = flipped ? Math.PI : 0;
    const initialPitch = cameraPreset === "top" ? 1.52 : cameraPreset === "cinematic" ? 0.54 : 0.84;
    const initialDist = cameraPreset === "top" ? 12.8 : 12.2;

    let rafId = 0;
    let rafRunning = false;

    const scheduleFrame = () => {
      const ctx = sceneRefs.current;
      if (!ctx) return;
      ctx.needsRender = true;
      if (!rafRunning && ctx.isActive && !ctx.pausedByVisibility) {
        rafRunning = true;
        rafId = window.requestAnimationFrame(renderLoop);
      }
    };

    const renderLoop = (now: number) => {
      rafRunning = false;
      const ctx = sceneRefs.current;
      if (!ctx || ctx.pausedByVisibility || !ctx.isActive) return;

      const o = ctx.orbit;
      const aspect = ctx.camera.aspect || 1;
      const portraitFactor = aspect < 1.05 ? 1.12 / Math.max(0.64, aspect) : 1;
      const effDist = o.dist * portraitFactor;

      const orbitMoving =
        Math.abs(o.targetYaw - o.yaw) > 0.0008 ||
        Math.abs(o.targetPitch - o.pitch) > 0.0008 ||
        Math.abs(o.targetDist - o.dist) > 0.002;

      if (orbitMoving) {
        o.yaw += (o.targetYaw - o.yaw) * 0.16;
        o.pitch += (o.targetPitch - o.pitch) * 0.16;
        o.dist += (o.targetDist - o.dist) * 0.16;
      } else {
        o.yaw = o.targetYaw;
        o.pitch = o.targetPitch;
        o.dist = o.targetDist;
      }

      const horiz = Math.cos(o.pitch) * effDist;
      const camY = Math.sin(o.pitch) * effDist;
      ctx.camera.position.set(Math.sin(o.yaw) * horiz, camY, Math.cos(o.yaw) * horiz);
      ctx.camera.lookAt(0, 0.16, 0);

      let animActive = false;
      if (ctx.activeAnim) {
        animActive = true;
        const t = Math.min(1, (now - ctx.activeAnim.start) / ctx.activeAnim.duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const x = ctx.activeAnim.from.x + (ctx.activeAnim.to.x - ctx.activeAnim.from.x) * eased;
        const z = ctx.activeAnim.from.z + (ctx.activeAnim.to.z - ctx.activeAnim.from.z) * eased;
        const lift = ctx.activeAnim.isKnight ? Math.sin(t * Math.PI) * 0.28 : 0;
        ctx.activeAnim.group.position.set(x, lift, z);
        ctx.needsShadowUpdate = true;
        if (t >= 1) {
          ctx.activeAnim.group.position.set(ctx.activeAnim.to.x, 0, ctx.activeAnim.to.z);
          ctx.activeAnim = null;
        }
      }

      for (let i = ctx.particles.length - 1; i >= 0; i -= 1) {
        animActive = true;
        const p = ctx.particles[i];
        p.mesh.position.x += p.vx;
        p.mesh.position.y += p.vy;
        p.mesh.position.z += p.vz;
        p.vy -= 0.004;
        p.life -= 0.032;
        p.mesh.scale.setScalar(Math.max(0.01, p.life));
        if (p.life <= 0) {
          ctx.particleLayer.remove(p.mesh);
          ctx.particles.splice(i, 1);
        }
      }

      if (ctx.needsShadowUpdate) {
        ctx.renderer.shadowMap.needsUpdate = true;
        ctx.needsShadowUpdate = false;
      }

      ctx.renderer.render(ctx.scene, ctx.camera);
      ctx.needsRender = false;

      if (orbitMoving || animActive) {
        rafRunning = true;
        rafId = window.requestAnimationFrame(renderLoop);
      }
    };

    sceneRefs.current = {
      scene,
      camera,
      renderer,
      envTex,
      boardGroup,
      pieceLayer,
      capturedLayer,
      markerLayer,
      kothLayer,
      particleLayer,
      selBorderGroup,
      squareMeshes,
      squareMaterials,
      pieceMeshes: new Map(),
      geomBank,
      dotPool,
      ringPool,
      sparkGeo,
      sparkMat,
      activeAnim: null,
      particles: [],
      orbit: {
        yaw: initialYaw,
        targetYaw: initialYaw,
        pitch: initialPitch,
        targetPitch: initialPitch,
        dist: initialDist,
        targetDist: initialDist,
      },
      themeSpec: spec,
      rimLight,
      coordMats,
      coordLabels: ["A", "8", "B", "7", "C", "6", "D", "5", "E", "4", "F", "3", "G", "2", "H", "1"],
      dotMat,
      ringMat,
      selBorderMat,
      focusBorderGroup,
      lightTex,
      darkTex,
      prevBoard: null,
      prevCapturedSig: "",
      lightMat,
      darkMat,
      whitePieceMat,
      blackPieceMat,
      feltMat,
      collarMat,
      frameMat,
      rimMat,
      prevRenderSig: "",
      texturesToDispose,
      pausedByVisibility: document.hidden,
      isActive,
      variant,
      needsRender: true,
      needsShadowUpdate: true,
      scheduleFrame,
    };

    const raycaster = new THREE.Raycaster();
    const pointerDown = { x: 0, y: 0, dragging: false, moved: false };

    const onPointerDown = (e: PointerEvent) => {
      pointerDown.x = e.clientX;
      pointerDown.y = e.clientY;
      pointerDown.dragging = true;
      pointerDown.moved = false;
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!pointerDown.dragging || !sceneRefs.current) return;
      const dx = e.clientX - pointerDown.x;
      const dy = e.clientY - pointerDown.y;
      if (Math.hypot(dx, dy) > 7) pointerDown.moved = true;
      if (pointerDown.moved) {
        const orb = sceneRefs.current.orbit;
        orb.targetYaw -= dx * 0.007;
        orb.targetPitch = Math.max(0.42, Math.min(1.53, orb.targetPitch + dy * 0.006));
        pointerDown.x = e.clientX;
        pointerDown.y = e.clientY;
        sceneRefs.current.scheduleFrame();
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      const wasTap = pointerDown.dragging && !pointerDown.moved;
      pointerDown.dragging = false;
      if (!wasTap || disabledRef.current || !sceneRefs.current) return;

      const rect = renderer.domElement.getBoundingClientRect();
      const ndc = new THREE.Vector2(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(ndc, sceneRefs.current.camera);
      const targets: THREE.Object3D[] = [
        ...Array.from(sceneRefs.current.squareMeshes.values()),
        ...Array.from(sceneRefs.current.pieceMeshes.values()),
      ];
      const hits = raycaster.intersectObjects(targets, true);
      for (const hit of hits) {
        let obj: THREE.Object3D | null = hit.object;
        while (obj) {
          if (obj.userData?.square) {
            onSquareClickRef.current(obj.userData.square as Square);
            return;
          }
          obj = obj.parent;
        }
      }
    };

    renderer.domElement.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("pointermove", onPointerMove);
    window.addEventListener("pointerup", onPointerUp);

    const resizeObserver = new ResizeObserver(() => {
      if (!container || !sceneRefs.current) return;
      const w = Math.max(240, container.clientWidth);
      const h = Math.max(240, container.clientHeight);
      sceneRefs.current.camera.aspect = w / h;
      sceneRefs.current.camera.updateProjectionMatrix();
      // Re-read devicePixelRatio on every resize (zoom / display change /
      // moving the window between screens) — setSize alone never did.
      sceneRefs.current.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, qSettings.dprCap));
      sceneRefs.current.renderer.setSize(w, h);
      sceneRefs.current.scheduleFrame();
    });
    resizeObserver.observe(container);

    const onVisibilityChange = () => {
      if (!sceneRefs.current) return;
      sceneRefs.current.pausedByVisibility = document.hidden;
      if (!document.hidden && sceneRefs.current.isActive) sceneRefs.current.scheduleFrame();
    };
    const onContentVisibility = (e: Event) => {
      const ev = e as Event & { skipped?: boolean };
      if (!sceneRefs.current) return;
      sceneRefs.current.pausedByVisibility = Boolean(ev.skipped) || document.hidden;
      if (!ev.skipped && sceneRefs.current.isActive) sceneRefs.current.scheduleFrame();
    };
    // Context loss: the canvas goes blank. Show the "tap to reload"
    // overlay (rendered by the component) until the context is restored.
    const onContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onContextRestored = () => {
      setContextLost(false);
      if (!sceneRefs.current) return;
      sceneRefs.current.needsShadowUpdate = true;
      sceneRefs.current.scheduleFrame();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    container.addEventListener("contentvisibilityautostatechange", onContentVisibility);
    renderer.domElement.addEventListener("webglcontextlost", onContextLost);
    renderer.domElement.addEventListener("webglcontextrestored", onContextRestored);

    scheduleFrame();

    return () => {
      window.cancelAnimationFrame(rafId);
      resizeObserver.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      container.removeEventListener("contentvisibilityautostatechange", onContentVisibility);
      renderer.domElement.removeEventListener("webglcontextlost", onContextLost);
      renderer.domElement.removeEventListener("webglcontextrestored", onContextRestored);
      renderer.domElement.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerup", onPointerUp);

      geomBank.dispose();
      basePlinthGeo.dispose();
      mortarBedGeo.dispose();
      accentTrimGeo.dispose();
      squareGeo.dispose();
      coordPlane.dispose();
      barHGeo.dispose();
      barVGeo.dispose();
      dotGeo.dispose();
      ringGeo.dispose();
      sparkGeo.dispose();
      focusBarHGeo.dispose();
      focusBarVGeo.dispose();

      frameMat.dispose();
      rimMat.dispose();
      mortarMat.dispose();
      lightMat.dispose();
      darkMat.dispose();
      whitePieceMat.dispose();
      blackPieceMat.dispose();
      feltMat.dispose();
      collarMat.dispose();
      selBorderMat.dispose();
      dotMat.dispose();
      ringMat.dispose();
      sparkMat.dispose();
      coordMats.forEach((m) => m.dispose());
      focusBorderMat.dispose();
      squareMaterials.forEach(({ base }) => base.dispose());
      texturesToDispose.forEach((t) => t.dispose());
      envTex.dispose();
      renderer.dispose();
      // Release the GL context for real — dispose() alone can leave the
      // context (and its GPU memory) alive in some browsers.
      renderer.forceContextLoss();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      sceneRefs.current = null;
    };
  }, [quality, webglRetry]);

  useEffect(() => {
    const ctx = sceneRefs.current;
    if (!ctx) return;
    ctx.isActive = isActive;
    if (isActive && !ctx.pausedByVisibility) ctx.scheduleFrame();
  }, [isActive]);

  useEffect(() => {
    const ctx = sceneRefs.current;
    if (!ctx) return;
    ctx.variant = variant;
    while (ctx.kothLayer.children.length > 0) {
      const ch = ctx.kothLayer.children[0] as THREE.Mesh;
      ctx.kothLayer.remove(ch);
      ch.geometry.dispose();
      (ch.material as THREE.Material).dispose();
    }
    if (variant === "king_of_the_hill") {
      const ringGeo = new THREE.RingGeometry(0.35, 0.42, 4);
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xf0c44d, side: THREE.DoubleSide, transparent: true, opacity: 0.78 });
      for (const sq of ["d4", "e4", "d5", "e5"] as Square[]) {
        const pos = squareToWorld(sq);
        const m = new THREE.Mesh(ringGeo, ringMat);
        m.rotation.set(-Math.PI / 2, 0, Math.PI / 4);
        m.position.set(pos.x, 0.012, pos.z);
        ctx.kothLayer.add(m);
      }
    }
    ctx.scheduleFrame();
  }, [variant]);

  useEffect(() => {
    const ctx = sceneRefs.current;
    if (!ctx) return;
    ctx.orbit.targetYaw = flipped ? Math.PI : 0;
    ctx.orbit.targetPitch = cameraPreset === "top" ? 1.52 : cameraPreset === "cinematic" ? 0.54 : 0.84;
    ctx.orbit.targetDist = cameraPreset === "top" ? 12.8 : cameraPreset === "cinematic" ? 11.4 : 12.2;
    ctx.scheduleFrame();
  }, [flipped, cameraPreset]);

  // Theme change: a paid skin must fully apply. The old square maps are
  // disposed before reassigning (they used to accumulate in
  // texturesToDispose forever), and the rim light, environment, coordinate
  // labels, move dots, sparks and selection border all follow the theme.
  // Keyboard focus ring: show the focus border on the focused square.
  useEffect(() => {
    const ctx = sceneRefs.current;
    if (!ctx) return;
    if (focusSquare) {
      const pos = squareToWorld(focusSquare);
      ctx.focusBorderGroup.position.set(pos.x, 0, pos.z);
      ctx.focusBorderGroup.visible = true;
    } else {
      ctx.focusBorderGroup.visible = false;
    }
    ctx.scheduleFrame();
  }, [focusSquare]);

  useEffect(() => {
    const ctx = sceneRefs.current;
    if (!ctx) return;
    const spec = THEMES[theme] || THEMES.obsidian_volt;
    if (ctx.themeSpec === spec) return; // already applied at creation
    ctx.themeSpec = spec;
    ctx.scene.background = new THREE.Color(spec.bg);
    ctx.frameMat.color.setHex(spec.frameColor);
    ctx.rimMat.color.setHex(spec.rimColor);
    ctx.rimMat.emissive.setHex(spec.rimColor);
    ctx.rimLight.color.setHex(spec.rimColor);
    ctx.feltMat.color.setHex(spec.feltHex);
    ctx.collarMat.color.setHex(spec.collarHex);

    // Square maps: one shared map per colour; dispose the old ones first
    // and drop them from texturesToDispose instead of accumulating.
    const oldLightTex = ctx.lightTex;
    const oldDarkTex = ctx.darkTex;
    const lightTex = makeSquareTexture(spec.lightHex, spec.grainHex, spec.textureKind);
    const darkTex = makeSquareTexture(spec.darkHex, spec.grainHex, spec.textureKind);
    ctx.lightTex = lightTex;
    ctx.darkTex = darkTex;
    ctx.texturesToDispose = ctx.texturesToDispose.filter((tex) => tex !== oldLightTex && tex !== oldDarkTex);
    ctx.texturesToDispose.push(lightTex, darkTex);
    ctx.lightMat.map = lightTex;
    ctx.lightMat.needsUpdate = true;
    ctx.darkMat.map = darkTex;
    ctx.darkMat.needsUpdate = true;

    ctx.squareMaterials.forEach(({ base, isLight }) => {
      base.map = isLight ? lightTex : darkTex;
      base.needsUpdate = true;
    });
    oldLightTex.dispose();
    oldDarkTex.dispose();

    // Environment: rebuild tinted to the new accent, dispose the old one.
    const oldEnv = ctx.envTex;
    const nextEnv = createStudioEnvironment(ctx.renderer, spec.accentColor);
    ctx.scene.environment = nextEnv;
    ctx.envTex = nextEnv;
    oldEnv.dispose();

    // Coordinate labels: dispose the old textures, mint new ones.
    ctx.coordMats.forEach((mat, i) => {
      const oldMap = mat.map;
      const nextMap = makeCoordTexture(ctx.coordLabels[i] ?? "", spec.coordHex);
      ctx.texturesToDispose = ctx.texturesToDispose.filter((tex) => tex !== oldMap);
      ctx.texturesToDispose.push(nextMap);
      mat.map = nextMap;
      mat.needsUpdate = true;
      oldMap?.dispose();
    });

    // Markers / sparks / selection border follow the theme accent.
    ctx.dotMat.color.setHex(spec.accentColor);
    ctx.sparkMat.color.setHex(spec.accentColor);
    ctx.selBorderMat.color.setHex(spec.accentColor);

    ctx.whitePieceMat.color.setHex(spec.whitePiece);
    ctx.whitePieceMat.roughness = spec.whiteRoughness;
    ctx.whitePieceMat.metalness = spec.whiteMetal;
    ctx.whitePieceMat.emissive.setHex(spec.whiteEmissive ?? 0x000000);
    ctx.whitePieceMat.emissiveIntensity = spec.whiteEmissive ? 0.25 : 0;

    ctx.blackPieceMat.color.setHex(spec.blackPiece);
    ctx.blackPieceMat.roughness = spec.blackRoughness;
    ctx.blackPieceMat.metalness = spec.blackMetal;
    ctx.blackPieceMat.emissive.setHex(spec.blackEmissive ?? 0x000000);
    ctx.blackPieceMat.emissiveIntensity = spec.blackEmissive ? 0.35 : 0;

    ctx.scheduleFrame();
  }, [theme]);

  // Rebuild pieces ONLY when board position (FEN) or captured string changes — reuse shared geometries!
  const capturedSig = capturedPieces ? `${capturedPieces.white.join("")}|${capturedPieces.black.join("")}` : "";
  useEffect(() => {
    const ctx = sceneRefs.current;
    if (!ctx) return;

    const renderSig = `${fen}::${capturedSig}`;
    if (ctx.prevRenderSig === renderSig) return;
    const hadPrevious = ctx.prevRenderSig !== "";
    const fenOnlyChanged = ctx.prevRenderSig.split("::")[0] !== fen;
    ctx.prevRenderSig = renderSig;

    const parsed = parseBoardFromFen(fen);
    const board = parsed.board;

    let spawnBurstAt: { x: number; z: number; color: number; atomicBlast: boolean } | null = null;
    if (fenOnlyChanged && hadPrevious && lastMove) {
      const oldGroupAtTarget = ctx.pieceMeshes.get(lastMove.to);
      if (oldGroupAtTarget || (ctx.variant === "atomic" && !board[8 - Number(lastMove.to[1])]?.[lastMove.to.charCodeAt(0) - 97])) {
        const isAtomicBlast = ctx.variant === "atomic" && Boolean(oldGroupAtTarget);
        spawnBurstAt = {
          ...squareToWorld(lastMove.to),
          color: isAtomicBlast ? 0xff7847 : ctx.themeSpec.accentColor,
          atomicBlast: isAtomicBlast,
        };
      }
    }

    // FEN diff: reuse the existing piece groups and only move/remove/add
    // the squares that changed — the old code rebuilt the whole ~150-200
    // mesh set on every move. The mover's group is repositioned (with the
    // slide animation); captures, en passant and promotions fall through
    // to remove+add. Castling's rook is remove+add (no slide).
    const prevBoard = ctx.prevBoard;
    const moverFrom = fenOnlyChanged && hadPrevious && lastMove ? lastMove.from : null;
    const moverTo = fenOnlyChanged && hadPrevious && lastMove ? lastMove.to : null;
    const sqAt = (r: number, c: number) => `${String.fromCharCode(97 + c)}${8 - r}` as Square;
    const prevAt = (sq: Square) => {
      const f = sq.charCodeAt(0) - 97;
      const r = 8 - Number(sq[1]);
      return prevBoard?.[r]?.[f] ?? null;
    };

    // 1) Remove groups on squares that are now empty or hold a different
    //    piece (captured pieces included), except the mover's source.
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const sq = sqAt(r, c);
        const prev = prevBoard?.[r]?.[c] ?? null;
        const next = board[r][c];
        const same = prev && next && prev.type === next.type && prev.color === next.color;
        if (same) continue;
        if (moverFrom && sq === moverFrom) continue;
        const group = ctx.pieceMeshes.get(sq);
        if (!group) continue;
        ctx.pieceLayer.remove(group);
        ctx.pieceMeshes.delete(sq);
      }
    }

    // 2) Move the mover's group to its destination (animated), or remove
    //    it when the piece changed type (promotion) so step 3 can add the
    //    new piece.
    ctx.activeAnim = null;
    if (moverFrom && moverTo) {
      const moverGroup = ctx.pieceMeshes.get(moverFrom);
      const prevFrom = prevAt(moverFrom);
      const nextTo = board[8 - Number(moverTo[1])]?.[moverTo.charCodeAt(0) - 97] ?? null;
      if (moverGroup && prevFrom && nextTo && prevFrom.type === nextTo.type && prevFrom.color === nextTo.color) {
        const fromPos = squareToWorld(moverFrom);
        const toPos = squareToWorld(moverTo);
        ctx.pieceMeshes.delete(moverFrom);
        moverGroup.userData.square = moverTo;
        moverGroup.position.set(fromPos.x, 0, fromPos.z);
        ctx.pieceMeshes.set(moverTo, moverGroup);
        ctx.activeAnim = {
          group: moverGroup,
          from: fromPos,
          to: toPos,
          start: performance.now(),
          duration: 165,
          isKnight: nextTo.type === "n",
        };
      } else if (moverGroup) {
        ctx.pieceLayer.remove(moverGroup);
        ctx.pieceMeshes.delete(moverFrom);
      }
    }

    // 3) Add groups only for squares that still need one.
    for (let r = 0; r < 8; r += 1) {
      for (let c = 0; c < 8; c += 1) {
        const piece = board[r][c];
        if (!piece) continue;
        const sq = sqAt(r, c);
        if (ctx.pieceMeshes.has(sq)) continue;
        const mat = piece.color === "w" ? ctx.whitePieceMat : ctx.blackPieceMat;
        const meshGroup = instantiatePieceFromBank(
          piece.type,
          piece.color,
          ctx.geomBank.templates,
          mat,
          ctx.feltMat,
          ctx.collarMat
        );
        const pos = squareToWorld(sq);
        meshGroup.userData.square = sq;
        meshGroup.position.set(pos.x, 0, pos.z);
        ctx.pieceLayer.add(meshGroup);
        ctx.pieceMeshes.set(sq, meshGroup);
      }
    }
    ctx.prevBoard = board.map((row) => row.map((cell) => (cell ? { ...cell } : null)));

    // Captured tray: rebuild only when the captured signature changed, not
    // on every move.
    if (ctx.prevCapturedSig !== capturedSig) {
      ctx.prevCapturedSig = capturedSig;
      while (ctx.capturedLayer.children.length > 0) {
        ctx.capturedLayer.remove(ctx.capturedLayer.children[0]);
      }
    }
    if (capturedPieces && ctx.prevCapturedSig === capturedSig && ctx.capturedLayer.children.length === 0) {
      capturedPieces.white.slice(0, 12).forEach((t, i) => {
        const col = i < 8 ? -4.58 : -4.84;
        const rowZ = -3.4 + (i % 8) * 0.92;
        const capMesh = instantiatePieceFromBank(t, "w", ctx.geomBank.templates, ctx.whitePieceMat, ctx.feltMat, ctx.collarMat);
        capMesh.scale.setScalar(0.54);
        capMesh.position.set(col, -0.05, rowZ);
        ctx.capturedLayer.add(capMesh);
      });
      capturedPieces.black.slice(0, 12).forEach((t, i) => {
        const col = i < 8 ? 4.58 : 4.84;
        const rowZ = 3.4 - (i % 8) * 0.92;
        const capMesh = instantiatePieceFromBank(t, "b", ctx.geomBank.templates, ctx.blackPieceMat, ctx.feltMat, ctx.collarMat);
        capMesh.scale.setScalar(0.54);
        capMesh.position.set(col, -0.05, rowZ);
        ctx.capturedLayer.add(capMesh);
      });
    }

    if (spawnBurstAt) {
      const count = spawnBurstAt.atomicBlast ? 26 : 12;
      ctx.sparkMat.color.setHex(spawnBurstAt.color);
      for (let i = 0; i < count; i += 1) {
        const m = new THREE.Mesh(ctx.sparkGeo, ctx.sparkMat);
        m.position.set(spawnBurstAt.x, 0.35, spawnBurstAt.z);
        const angle = (i * Math.PI * 2) / count + Math.random() * 0.25;
        const spd = (spawnBurstAt.atomicBlast ? 0.065 : 0.038) + Math.random() * 0.05;
        ctx.particleLayer.add(m);
        ctx.particles.push({
          mesh: m,
          vx: Math.cos(angle) * spd,
          vy: 0.045 + Math.random() * 0.06,
          vz: Math.sin(angle) * spd,
          life: 1,
        });
      }
    }

    ctx.needsShadowUpdate = true;
    ctx.scheduleFrame();
  }, [fen, lastMove, capturedSig, capturedPieces]);

  // Sync square highlights, thin purple selection border, legal move markers (ZERO piece lifting!)
  useEffect(() => {
    const ctx = sceneRefs.current;
    if (!ctx) return;

    const parsed = parseBoardFromFen(fen);

    if (selectedSquare) {
      const pos = squareToWorld(selectedSquare);
      ctx.selBorderGroup.position.set(pos.x, 0, pos.z);
      ctx.selBorderGroup.visible = true;
    } else {
      ctx.selBorderGroup.visible = false;
    }

    ctx.squareMaterials.forEach(({ base }, sq) => {
      if (checkedSquare === sq) {
        base.emissive.setHex(0xd93832);
        base.emissiveIntensity = 0.56;
      } else if (hintMove && (hintMove.from === sq || hintMove.to === sq)) {
        base.emissive.setHex(0x38bdf8);
        base.emissiveIntensity = 0.45;
      } else if (lastMove && (lastMove.from === sq || lastMove.to === sq)) {
        base.emissive.setHex(ctx.themeSpec.lastMoveColor);
        base.emissiveIntensity = 0.22;
      } else {
        base.emissive.setHex(0x000000);
        base.emissiveIntensity = 0;
      }
    });

    for (let i = 0; i < 32; i += 1) {
      ctx.dotPool[i].visible = false;
      ctx.ringPool[i].visible = false;
    }

    let dotIdx = 0;
    let ringIdx = 0;
    for (const targetSq of legalTargets) {
      const pos = squareToWorld(targetSq);
      const fIdx = targetSq.charCodeAt(0) - 97;
      const rIdx = 8 - Number(targetSq[1]);
      const occupied = Boolean(parsed.board[rIdx]?.[fIdx]);
      if (occupied && ringIdx < 32) {
        const ring = ctx.ringPool[ringIdx++];
        ring.position.set(pos.x, 0.025, pos.z);
        ring.userData.square = targetSq;
        ring.visible = true;
      } else if (!occupied && dotIdx < 32) {
        const dot = ctx.dotPool[dotIdx++];
        dot.position.set(pos.x, 0.022, pos.z);
        dot.userData.square = targetSq;
        dot.visible = true;
      }
    }

    ctx.scheduleFrame();
  }, [fen, selectedSquare, legalTargets, lastMove, checkedSquare, hintMove]);

  // Keyboard mode: arrow keys move the focus square (screen-relative,
  // so the directions flip with the board), Enter/Space plays it. The
  // focus ring is the second border in the scene; the live region below
  // announces the position to screen readers.
  const handleKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const turn = parseBoardFromFen(fen).turn;
    const start: Square = focusSquare ?? (turn === "w" ? "e2" : "e7");
    let file = start.charCodeAt(0) - 97;
    let rank = Number(start[1]);
    if (e.key === "ArrowUp") rank += flipped ? -1 : 1;
    else if (e.key === "ArrowDown") rank += flipped ? 1 : -1;
    else if (e.key === "ArrowLeft") file += flipped ? 1 : -1;
    else if (e.key === "ArrowRight") file += flipped ? -1 : 1;
    else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      if (focusSquare) onSquareClick(focusSquare);
      return;
    } else {
      return;
    }
    e.preventDefault();
    file = Math.max(0, Math.min(7, file));
    rank = Math.max(1, Math.min(8, rank));
    setFocusSquare(`${String.fromCharCode(97 + file)}${rank}` as Square);
  };

  const parsedSummary = parseBoardFromFen(fen);
  const ariaSummary = `${parsedSummary.turn === "w" ? "White" : "Black"} to move. ${
    lastMove ? `Last move ${lastMove.from} to ${lastMove.to}.` : "No moves yet."
  }${selectedSquare ? ` Selected ${selectedSquare}.` : ""}`;

  // WebGL failure fallback: a playable 2D board (same squares, same
  // onSquareClick) plus a Retry button that re-creates the renderer.
  if (webglError) {
    const board = parsedSummary.board;
    const glyphs: Record<string, string> = {
      wp: "♙", wn: "♘", wb: "♗", wr: "♖", wq: "♕", wk: "♔",
      bp: "♟", bn: "♞", bb: "♝", br: "♜", bq: "♛", bk: "♚",
    };
    return (
      <div className="chess-3d-viewport chess-2d-fallback" role="region" aria-label="2D chessboard fallback">
        <div className="fallback-board" role="grid" aria-label="Chessboard">
          {board.map((row, r) =>
            row.map((cell, c) => {
              const sq = `${String.fromCharCode(97 + c)}${8 - r}` as Square;
              const isLight = (r + c) % 2 === 0;
              return (
                <button
                  key={sq}
                  type="button"
                  role="gridcell"
                  aria-label={`${sq}${cell ? `, ${cell.color === "w" ? "white" : "black"} ${cell.type}` : ", empty"}`}
                  className={`fallback-square ${isLight ? "is-light" : "is-dark"}${selectedSquare === sq ? " is-selected" : ""}`}
                  onClick={() => onSquareClick(sq)}
                >
                  {cell ? glyphs[`${cell.color}${cell.type}`] ?? "" : ""}
                </button>
              );
            })
          )}
        </div>
        <p className="fallback-note">3D board unavailable ({webglError}). You can still play on the 2D board.</p>
        <button
          type="button"
          className="btn-primary-sm"
          onClick={() => {
            setWebglError(null);
            setWebglRetry((n) => n + 1);
          }}
        >
          Retry 3D Board
        </button>
        <div className="sr-only" aria-live="polite">{ariaSummary}</div>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="chess-3d-viewport"
      role="region"
      tabIndex={0}
      onKeyDown={handleKeyDown}
      aria-label="Interactive 3D Chessboard. Tap squares to move, drag to orbit camera, or use arrow keys and Enter to play from the keyboard."
    >
      {contextLost && (
        <div className="webgl-lost-overlay" role="alert">
          <span>3D context lost — tap to reload board</span>
          <button
            type="button"
            className="btn-primary-sm"
            onClick={() => {
              setContextLost(false);
              setWebglRetry((n) => n + 1);
            }}
          >
            Reload Board
          </button>
        </div>
      )}
      <div className="sr-only" aria-live="polite">{ariaSummary}</div>
    </div>
  );
}
