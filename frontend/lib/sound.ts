"use client";

const MUTE_KEY = "clash99_muted_v1";

class SoundManager {
  private ctx: AudioContext | null = null;
  public isMuted = false;

  constructor() {
    if (typeof window !== "undefined") {
      try {
        this.isMuted = window.localStorage.getItem(MUTE_KEY) === "1";
      } catch {
        this.isMuted = false;
      }
    }
  }

  public toggleMute(): boolean {
    this.isMuted = !this.isMuted;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(MUTE_KEY, this.isMuted ? "1" : "0");
      } catch {
        // Ignore storage errors
      }
    }
    return this.isMuted;
  }

  private getCtx(): AudioContext | null {
    if (this.isMuted || typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === "suspended") {
      void this.ctx.resume().catch(() => undefined);
    }
    return this.ctx;
  }

  public haptic(kind: "light" | "medium" | "heavy" | "success" | "error" | "warning" = "light") {
    if (typeof window === "undefined") return;
    const tg = (window as unknown as { Telegram?: { WebApp?: { HapticFeedback?: { impactOccurred?: (s: string) => void; notificationOccurred?: (s: string) => void } } } }).Telegram?.WebApp;
    const hf = tg?.HapticFeedback;
    if (hf) {
      if (kind === "success" || kind === "error" || kind === "warning") {
        hf.notificationOccurred?.(kind);
      } else {
        hf.impactOccurred?.(kind);
      }
      return;
    }
    if (navigator.vibrate) {
      navigator.vibrate(kind === "error" ? [35, 35, 45] : kind === "success" ? [25, 40, 60] : 18);
    }
  }

  private tone(freq: number, endFreq: number, duration: number, type: OscillatorType, volume: number, delay = 0) {
    try {
      const ctx = this.getCtx();
      if (!ctx) return;
      const now = ctx.currentTime + delay;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq !== freq) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      }
      gain.gain.setValueAtTime(volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    } catch {
      // Audio autoplay safeguard
    }
  }

  public playChessMove() {
    this.haptic("light");
    this.tone(290, 120, 0.06, "triangle", 0.14);
    this.tone(620, 260, 0.035, "sine", 0.07);
  }

  public playChessCapture() {
    this.haptic("medium");
    this.tone(420, 90, 0.1, "sawtooth", 0.12);
    this.tone(180, 65, 0.12, "triangle", 0.18);
  }

  public playChessCastle() {
    this.haptic("medium");
    this.tone(280, 130, 0.055, "triangle", 0.13, 0);
    this.tone(330, 150, 0.055, "triangle", 0.14, 0.09);
  }

  public playChessCheck() {
    this.haptic("warning");
    this.tone(740, 988, 0.16, "sine", 0.15);
    this.tone(554, 740, 0.18, "triangle", 0.08, 0.04);
  }

  public playChessPromote() {
    this.haptic("success");
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      this.tone(f, f * 1.01, 0.18, "sine", 0.12, idx * 0.055);
    });
  }

  public playWin() {
    this.haptic("success");
    [523.25, 659.25, 783.99, 1046.5].forEach((f, idx) => {
      this.tone(f, f, 0.22, "triangle", 0.14, idx * 0.07);
    });
  }

  public playLoss() {
    this.haptic("error");
    this.tone(260, 130, 0.26, "sawtooth", 0.11);
    this.tone(180, 85, 0.3, "sine", 0.13, 0.1);
  }

  public playPulseCue() {
    this.haptic("light");
    this.tone(880, 1046.5, 0.08, "sine", 0.12);
  }

  public playPulseHit() {
    this.haptic("success");
    this.tone(659.25, 987.77, 0.11, "triangle", 0.14);
  }

  public playPulseTrap() {
    this.haptic("error");
    this.tone(190, 95, 0.2, "sawtooth", 0.15);
  }

  public playPulseTone(padIndex: number) {
    this.haptic("light");
    const notes = [523.25, 659.25, 783.99, 987.77];
    const f = notes[padIndex % notes.length];
    this.tone(f, f, 0.16, "sine", 0.16);
  }

  public playGemReveal(streak: number) {
    this.haptic("light");
    const base = 480 * Math.pow(1.075, Math.min(streak, 18));
    this.tone(base, base * 1.25, 0.13, "sine", 0.14);
    this.tone(base * 1.5, base * 1.5, 0.1, "triangle", 0.06, 0.04);
  }

  public playMineBlast() {
    this.haptic("heavy");
    this.tone(160, 32, 0.42, "sawtooth", 0.22);
    this.tone(95, 28, 0.48, "sine", 0.2, 0.03);
  }

  public playRocketLaunch() {
    this.haptic("medium");
    this.tone(90, 340, 0.55, "sawtooth", 0.11);
  }

  public playStarPurchase() {
    this.haptic("success");
    [587.33, 739.99, 880, 1174.66].forEach((f, idx) => {
      this.tone(f, f * 1.02, 0.22, "sine", 0.14, idx * 0.065);
    });
  }
}

export const sounds = new SoundManager();
