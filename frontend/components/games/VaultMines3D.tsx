"use client";

import { useEffect, useState } from "react";
import confetti from "canvas-confetti";
import { Bomb, Gem, Lock, ShieldCheck, Target } from "lucide-react";
import { OnlineDuelPanel } from "@/components/OnlineDuelPanel";
import type { OrbitProof } from "@/components/games/OrbitCrash3D";
import { arenaDuelApi, minesActionApi, type ApiSource } from "@/lib/api";
import { computeMinesMultiplier } from "@/lib/localFairness";
import { VAULT_FLOORS } from "@/lib/progression";
import { sounds } from "@/lib/sound";
import type { ArcadeDuel, PlayerProfile } from "@/lib/telegram";

interface VaultMines3DProps {
  source: ApiSource;
  profile: PlayerProfile;
  botUsername?: string;
  onProfileUpdate: (p: PlayerProfile) => void;
  onInspectFairness: (proof: OrbitProof) => void;
  onNotify: (msg: string) => void;
  // False while another tab is active: the duel lobby poller pauses.
  isActive?: boolean;
}

const WAGER_OPTIONS = [25, 50, 100, 250];
const MINE_COUNTS = [3, 5, 7, 9, 11];

export function VaultMines3D({
  source,
  profile,
  botUsername = "",
  onProfileUpdate,
  onInspectFairness,
  onNotify,
  isActive = true,
}: VaultMines3DProps) {
  const [wager, setWager] = useState(50);
  const [mineCount, setMineCount] = useState(5);
  const [gameId, setGameId] = useState<string | null>(null);
  const [status, setStatus] = useState<"idle" | "active" | "cashed" | "busted">("idle");
  const [revealedTiles, setRevealedTiles] = useState<number[]>([]);
  const [minePositions, setMinePositions] = useState<number[]>([]);
  const [bustedTile, setBustedTile] = useState<number | null>(null);
  const [proof, setProof] = useState<OrbitProof | null>(null);
  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState("");

  // Mines duel: the board is played through the server-recorded duel
  // actions (duelMinesReveal / duelMinesCashout). The server never sends
  // mine positions to the client, so a duel board shows only your own
  // revealed tiles. Solo mode below is unchanged.
  const [activeDuel, setActiveDuel] = useState<ArcadeDuel | null>(null);
  const [duelBoard, setDuelBoard] = useState(false);

  const armDuelBoard = (duel: ArcadeDuel | null) => {
    setActiveDuel(duel);
    if (duel && duel.status === "active") {
      // Don't hijack a solo board that is already in play.
      if (status === "active" && gameId) return;
      setDuelBoard(true);
      setGameId(null);
      setRevealedTiles([]);
      setMinePositions([]);
      setBustedTile(null);
      setStatus("active");
      setBanner(`1v1 Duel board live (${duel.mineCount ?? 5} Mines)! Reveal gems — cash out before you hit a mine.`);
    } else {
      setDuelBoard(false);
    }
  };

  // Resume active Mines board if user closed/reopened Mini App
  useEffect(() => {
    minesActionApi(source, { action: "active" })
      .then((res) => {
        const g = res.game as {
          gameId: string;
          wager: number;
          mineCount: number;
          revealedTiles: number[];
          serverSeedHash: string;
          clientSeed: string;
        } | null;
        if (g) {
          setGameId(g.gameId);
          setWager(g.wager);
          setMineCount(g.mineCount);
          setRevealedTiles(g.revealedTiles);
          setMinePositions([]);
          setStatus("active");
          setProof({
            roundId: g.gameId,
            serverSeedHash: g.serverSeedHash,
            clientSeed: g.clientSeed,
            nonce: g.mineCount,
          });
        }
      })
      .catch(() => undefined);
  }, [source]);

  const currentMult = revealedTiles.length > 0 ? computeMinesMultiplier(revealedTiles.length, mineCount) : 1.0;
  const potentialPayout = Math.round(wager * currentMult);

  const handleStart = async () => {
    if (busy || status === "active") return;
    if (wager > profile.coins) {
      onNotify("Not enough Arcade Coins. Claim your daily refill!");
      return;
    }
    setBusy(true);
    setBanner("");
    setBustedTile(null);
    setMinePositions([]);
    setDuelBoard(false);
    try {
      const res = await minesActionApi(source, { action: "start", wager, mineCount });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      setGameId(String(res.gameId));
      setRevealedTiles([]);
      setStatus("active");
      setProof({
        roundId: String(res.gameId),
        serverSeedHash: String(res.serverSeedHash || ""),
        clientSeed: String(res.clientSeed || ""),
        nonce: mineCount,
      });
      sounds.playChessMove();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not start Minefield.");
    } finally {
      setBusy(false);
    }
  };

  const handleTileClick = async (tileIdx: number) => {
    if (busy || status !== "active" || revealedTiles.includes(tileIdx)) return;
    // Duel board: every reveal is validated server-side; the client never
    // sees the mine positions.
    if (duelBoard && activeDuel) {
      setBusy(true);
      try {
        const res = await arenaDuelApi(source, { action: "duelMinesReveal", duelId: activeDuel.duelId, tile: tileIdx });
        if (res.duel) setActiveDuel(res.duel as ArcadeDuel);
        const nextRev = Array.isArray(res.revealedTiles) ? (res.revealedTiles as number[]) : [...revealedTiles, tileIdx];
        setRevealedTiles(nextRev);
        if (res.hitMine) {
          sounds.playMineBlast();
          setStatus("busted");
          setBustedTile(tileIdx);
          setMinePositions([tileIdx]);
          setBanner(`Mine detonated! Duel score: ${res.score} safe reveals.`);
          setDuelBoard(false);
        } else {
          sounds.playGemReveal(nextRev.length);
          if (res.done) {
            setStatus("cashed");
            setBanner(`Board cleared! Duel score: ${res.score} safe reveals.`);
            sounds.playWin();
            void confetti({ particleCount: 80, spread: 75, origin: { y: 0.6 }, colors: ["#a4eb67", "#f0c44d"] });
            setDuelBoard(false);
          }
        }
      } catch (err) {
        onNotify(err instanceof Error ? err.message : "Tile reveal failed.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!gameId) return;
    setBusy(true);
    try {
      const res = await minesActionApi(source, { action: "reveal", gameId, tile: tileIdx });
      if (res.hitMine) {
        sounds.playMineBlast();
        setStatus("busted");
        setBustedTile(tileIdx);
        setMinePositions(Array.isArray(res.minePositions) ? (res.minePositions as number[]) : []);
        setBanner("Mine detonated! Try again or verify board seed.");
        setProof((prev) => ({
          roundId: gameId,
          serverSeedHash: String(res.serverSeedHash || prev?.serverSeedHash || ""),
          serverSeed: String(res.serverSeed || ""),
          clientSeed: String(res.clientSeed || prev?.clientSeed || ""),
          nonce: mineCount,
          won: false,
          payout: 0,
        }));
      } else {
        const nextRev = Array.isArray(res.revealedTiles) ? (res.revealedTiles as number[]) : [...revealedTiles, tileIdx];
        setRevealedTiles(nextRev);
        sounds.playGemReveal(nextRev.length);
        if (res.clearedBoard) {
          if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
          setStatus("cashed");
          setMinePositions(Array.isArray(res.minePositions) ? (res.minePositions as number[]) : []);
          const pay = Number(res.payout || 0);
          const stageTag = res.stageCleared ? ` • FLOOR ${res.clearedStageNumber} CLEARED!` : "";
          setBanner(`Board Cleared! +${pay} Coins (+${res.xpGain ?? 25} XP)${stageTag}`);
          sounds.playWin();
          void confetti({ particleCount: 80, spread: 75, origin: { y: 0.6 }, colors: ["#a4eb67", "#f0c44d"] });
          setProof((prev) => ({
            roundId: gameId,
            serverSeedHash: String(res.serverSeedHash || prev?.serverSeedHash || ""),
            serverSeed: String(res.serverSeed || ""),
            clientSeed: String(res.clientSeed || prev?.clientSeed || ""),
            nonce: mineCount,
            won: true,
            payout: pay,
          }));
        }
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Tile reveal failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleCashout = async () => {
    if (busy || status !== "active" || revealedTiles.length === 0) return;
    // Duel board: cash out through the server-recorded duel action.
    if (duelBoard && activeDuel) {
      setBusy(true);
      try {
        const res = await arenaDuelApi(source, { action: "duelMinesCashout", duelId: activeDuel.duelId });
        if (res.duel) setActiveDuel(res.duel as ArcadeDuel);
        setStatus("cashed");
        setBanner(`Vault Secured! Duel score: ${res.score} safe reveals.`);
        sounds.playWin();
        void confetti({ particleCount: 60, spread: 65, origin: { y: 0.6 }, colors: ["#a4eb67", "#f0c44d"] });
        setDuelBoard(false);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : "Cashout failed.");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (!gameId) return;
    setBusy(true);
    try {
      const res = await minesActionApi(source, { action: "cashout", gameId });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      const pay = Number(res.payout || 0);
      setStatus("cashed");
      setMinePositions(Array.isArray(res.minePositions) ? (res.minePositions as number[]) : []);
      const xpNote = Number(res.xpGain ?? 0) > 0 ? `+${res.xpGain} XP` : "Find 2+ Gems for XP";
      const stageTag = res.stageCleared ? ` • FLOOR ${res.clearedStageNumber} CLEARED!` : "";
      setBanner(`Vault Secured! +${pay} Coins (${xpNote})${stageTag}`);
      sounds.playWin();
      void confetti({ particleCount: 60, spread: 65, origin: { y: 0.6 }, colors: ["#a4eb67", "#f0c44d"] });
      setProof((prev) => ({
        roundId: gameId,
        serverSeedHash: String(res.serverSeedHash || prev?.serverSeedHash || ""),
        serverSeed: String(res.serverSeed || ""),
        clientSeed: String(res.clientSeed || prev?.clientSeed || ""),
        nonce: mineCount,
        won: true,
        payout: pay,
      }));
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Cashout failed.");
    } finally {
      setBusy(false);
    }
  };

  const curFloor = VAULT_FLOORS.find((f) => f.stage === (profile.minesStage || 1)) || null;
  const unlockedNineMines = profile.level >= 4 || profile.coachUnlocked;

  return (
    <section className="arena-panel" aria-label="Vault Mines 3D">
      <div className="arena-header-row">
        <div>
          <span className="arena-kicker">Server-Authoritative Grid • SHA-256 Committed</span>
          <h2>Vault Minefield 3D</h2>
        </div>
        <div className="arena-header-actions">
          <span className="accuracy-chip">Floor {Math.min(5, profile.minesStage || 1)}/5</span>
          <span className="mult-pill">{currentMult.toFixed(2)}x</span>
          {proof && (
            <button type="button" className="btn-ghost-sm" onClick={() => onInspectFairness(proof)}>
              <ShieldCheck size={14} aria-hidden="true" /> Fairness
            </button>
          )}
        </div>
      </div>

      {/* Vault Floor Mission Progress Strip */}
      <div className="stage-mission-bar">
        {curFloor ? (
          <>
            <span>
              <Target size={14} className="text-volt" aria-hidden="true" />
              <strong>Floor {curFloor.stage}: {curFloor.name}</strong> — Stake &ge; <strong>{curFloor.minWager ?? 25}</strong>, reveal <strong>{curFloor.minSafe}+ Gems</strong> on a board with &le; <strong>{curFloor.maxMines} Mines</strong> for <strong>+{curFloor.coins} Coins &amp; +{curFloor.xp} XP</strong>
              {curFloor.extraNote ? ` (${curFloor.extraNote})` : ""}
            </span>
            <button
              type="button"
              className="btn-ghost-xs"
              disabled={status === "active"}
              onClick={() => {
                if (curFloor.maxMines >= 9 && !unlockedNineMines) {
                  onNotify("Reach Level 4 or unlock Grandmaster Pass for 9-11 Mines.");
                  return;
                }
                setMineCount(curFloor.maxMines);
                if (curFloor.minWager && wager < curFloor.minWager) setWager(curFloor.minWager);
              }}
            >
              Use {curFloor.maxMines} Mines
            </button>
          </>
        ) : (
          <span>
            <Target size={14} className="text-gold" aria-hidden="true" />
            <strong>All 5 Vault Floors Cracked!</strong> Earning XP &amp; Coin yields on every extraction.
          </span>
        )}
      </div>

      {/* 5x5 Tactile 3D Flip Grid */}
      <div className="mines-grid" role="group" aria-label="5 by 5 crystal minefield grid">
        {Array.from({ length: 25 }, (_, idx) => {
          const isSafe = revealedTiles.includes(idx);
          const isMine = minePositions.includes(idx);
          const isFlipped = isSafe || isMine;
          const isTrigger = bustedTile === idx;
          return (
            <button
              key={idx}
              type="button"
              disabled={status !== "active" || isSafe || busy}
              onClick={() => void handleTileClick(idx)}
              aria-label={isSafe ? `Tile ${idx + 1}: Emerald Gem` : isMine ? `Tile ${idx + 1}: Mine` : `Tile ${idx + 1}: Hidden vault`}
              className={`mine-tile ${isFlipped ? "is-flipped" : ""} ${isSafe ? "is-gem" : ""} ${isMine ? "is-mine" : ""} ${isTrigger ? "is-trigger" : ""}`}
            >
              <span className="mine-tile-inner">
                <span className="mine-face mine-front">
                  <span className="mine-dot" />
                </span>
                <span className="mine-face mine-back">
                  {isMine ? <Bomb size={20} aria-hidden="true" /> : <Gem size={20} aria-hidden="true" />}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {banner && <p className="mines-banner" role="status">{banner}</p>}

      <div className="arcade-controls-grid">
        <div className="control-block">
          <span className="control-label">Stake</span>
          <div className="chip-row">
            {WAGER_OPTIONS.map((w) => (
              <button
                key={w}
                type="button"
                className={`chip-btn ${wager === w ? "is-active" : ""}`}
                disabled={status === "active"}
                onClick={() => setWager(w)}
              >
                {w}
              </button>
            ))}
          </div>
        </div>

        <div className="control-block">
          <span className="control-label">Hidden Mines</span>
          <div className="chip-row">
            {MINE_COUNTS.map((mc) => {
              const locked = mc >= 9 && !unlockedNineMines;
              return (
                <button
                  key={mc}
                  type="button"
                  className={`chip-btn ${mineCount === mc ? "is-active" : ""}`}
                  disabled={status === "active"}
                  onClick={() => {
                    if (locked) {
                      onNotify("9-11 Mine Quantum Safe unlocks at Level 4 or Grandmaster Coach Pass.");
                      return;
                    }
                    setMineCount(mc);
                  }}
                >
                  {locked && <Lock size={11} aria-hidden="true" />} {mc} Mines
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mines-action-bar">
        {status === "active" ? (
          <button
            type="button"
            className="btn-cashout-lg"
            disabled={busy || revealedTiles.length === 0}
            onClick={handleCashout}
          >
            {duelBoard ? `Cash Out Duel (${revealedTiles.length} Gems)` : `Cash Out ${potentialPayout} Coins (${revealedTiles.length} Gems)`}
          </button>
        ) : (
          <button
            type="button"
            className="btn-launch-lg"
            disabled={busy || wager > profile.coins}
            onClick={handleStart}
          >
            Unlock Vault ({wager} Coins)
          </button>
        )}
      </div>

      <OnlineDuelPanel
        isActive={isActive}
        source={source}
        gameType="mines"
        profile={profile}
        botUsername={botUsername}
        extraConfig={{ mineCount }}
        onProfileUpdate={onProfileUpdate}
        onActiveDuelChange={(duel) => armDuelBoard(duel)}
        onDuelStarted={(duel) => {
          const mc = Number(duel.mineCount ?? 5);
          if (!unlockedNineMines && mc >= 9) setMineCount(7);
          else setMineCount(mc);
          if (duel.status === "active") {
            armDuelBoard(duel);
          } else {
            setActiveDuel(duel);
            setStatus("idle");
            setBanner(`1v1 Duel Ready (${mc} Mines)! Waiting for your rival to join — then reveal gems on the duel board.`);
          }
        }}
        onNotify={onNotify}
      />
    </section>
  );
}
