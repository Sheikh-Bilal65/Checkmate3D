"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  Bomb,
  Coins,
  Crown,
  Flame,
  Medal,
  Rocket,
  ShieldCheck,
  Sparkles,
  Star,
  Target,
  Trophy,
  User,
  Volume2,
  VolumeX,
  Zap,
} from "lucide-react";
import { TabErrorBoundary } from "@/components/TabErrorBoundary";
import { CrownChessArena } from "@/components/games/CrownChessArena";
import { OrbitCrash3D, type OrbitProof } from "@/components/games/OrbitCrash3D";
import { PulseArena3D } from "@/components/games/PulseArena3D";
import { VaultMines3D } from "@/components/games/VaultMines3D";
import { FairnessDialog } from "@/components/shop/FairnessDialog";
import { AccountModal } from "@/components/shop/AccountModal";
import { LeaderboardPanel } from "@/components/shop/LeaderboardPanel";
import { MasteryPanel } from "@/components/shop/MasteryPanel";
import { SeasonPanel } from "@/components/shop/SeasonPanel";
import { TournamentPanel } from "@/components/shop/TournamentPanel";
import { StarsShopPanel } from "@/components/shop/StarsShopPanel";
import { getInitialSession, type ApiSource } from "@/lib/api";
import { MISSIONS } from "@/lib/progression";
import { sounds } from "@/lib/sound";
import { buildShareLink, getStartParam, getTelegramWebApp, hideBackButton, setupBackButton, type CatalogItem, type ChessSkinId, type PlayerProfile } from "@/lib/telegram";

type PrimaryTab = "chess" | "orbit" | "mines" | "pulse" | "quests" | "season" | "tourney" | "ranks" | "shop";

export function ClashGameRoom() {
  const [source, setSource] = useState<ApiSource>("local");
  const [profile, setProfile] = useState<PlayerProfile | null>(null);
  const [catalog, setCatalog] = useState<CatalogItem[]>([]);
  const [botUsername, setBotUsername] = useState("");
  const [activeTab, setActiveTab] = useState<PrimaryTab>("chess");
  const [sessionError, setSessionError] = useState<string | null>(null);
  const tabHistoryRef = useRef<PrimaryTab[]>([]);
  const [shopCategory, setShopCategory] = useState<string>("all");
  const [initialMatchId, setInitialMatchId] = useState<string | undefined>(undefined);
  const [fairnessProof, setFairnessProof] = useState<OrbitProof | null>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [toast, setToast] = useState("");
  // Lazy mount: a tab's game mounts on its first visit and stays mounted
  // afterwards (state preserved), so the app never mounts all 9 tabs —
  // and their pollers, loops and BroadcastChannels — up front.
  const [visitedTabs, setVisitedTabs] = useState<PrimaryTab[]>(["chess"]);
  // Orbit flight in progress (from OrbitCrash3D's onFlightChange): shown
  // as a persistent badge on the Orbit tab while the player is elsewhere.
  const [orbitFlight, setOrbitFlight] = useState(false);
  // Shop skin preview: the skin shown temporarily on the real 3D board.
  const [previewSkin, setPreviewSkin] = useState<ChessSkinId | null>(null);
  // Shell loading timeout: the old screen sat on "Loading Checkmate3D
  // Arena…" forever when the session request hung.
  const [loadingTimedOut, setLoadingTimedOut] = useState(false);

  const notify = useCallback((msg: string) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(""), 3800);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (profile) return;
    const t = window.setTimeout(() => setLoadingTimedOut(true), 12000);
    return () => window.clearTimeout(t);
  }, [profile]);

  const refreshProfile = useCallback(async () => {
    try {
      const startParam = getStartParam();
      const session = await getInitialSession(startParam);
      // A Telegram failure no longer silently loads a local profile:
      // getInitialSession returns an error and no profile, and we show an
      // explicit error screen with Retry instead.
      if (session.error || !session.profile) {
        setSessionError(session.error || "Could not load your Telegram profile.");
        setProfile(null);
        return;
      }
      setSessionError(null);
      setSource(session.source);
      setProfile(session.profile);
      setCatalog(session.catalog);
      setBotUsername(session.botUsername);
    } catch (err) {
      setSessionError(err instanceof Error ? err.message : "Could not load your profile.");
      setProfile(null);
    }
  }, []);

  // Tab navigation with history for the Telegram BackButton: going back
  // returns to the previous tab, and the button hides at the root tab.
  const goToTab = useCallback((tab: PrimaryTab) => {
    if (tab === activeTab) return;
    tabHistoryRef.current.push(activeTab);
    setVisitedTabs((prev) => (prev.includes(tab) ? prev : [...prev, tab]));
    setActiveTab(tab);
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === "chess" && tabHistoryRef.current.length === 0) {
      hideBackButton();
      return;
    }
    return setupBackButton(() => {
      const prev = tabHistoryRef.current.pop();
      if (prev) {
        setActiveTab(prev);
        return true;
      }
      return false;
    });
  }, [activeTab]);

  useEffect(() => {
    const tg = getTelegramWebApp();
    tg?.ready?.();
    tg?.expand?.();
    tg?.setHeaderColor?.("#070809");
    tg?.setBackgroundColor?.("#070809");

    const startParam = getStartParam();
    // Friend challenge links use challenge_<matchId>; chess_<matchId> is
    // the original invite format. Both open the match in the Chess tab.
    if (startParam.startsWith("chess_") || startParam.startsWith("challenge_")) {
      setInitialMatchId(startParam.replace(/^(chess|challenge)_/, ""));
      setActiveTab("chess");
    } else if (startParam === "orbit" || startParam === "crash" || startParam.startsWith("orbit_")) {
      setActiveTab("orbit");
    } else if (startParam === "mines" || startParam.startsWith("mines_")) {
      setActiveTab("mines");
    } else if (startParam === "pulse" || startParam.startsWith("pulse_")) {
      setActiveTab("pulse");
    } else if (startParam === "quests") {
      setActiveTab("quests");
    } else if (startParam === "shop") {
      setActiveTab("shop");
    }

    setMuted(sounds.isMuted);
    void refreshProfile();

    let bc: BroadcastChannel | null = null;
    if (typeof BroadcastChannel !== "undefined") {
      try {
        bc = new BroadcastChannel("clash99_online_sync");
        bc.onmessage = (ev) => {
          if (ev?.data?.type === "account_changed") {
            void refreshProfile();
          }
        };
      } catch {
        bc = null;
      }
    }
    return () => bc?.close();
  }, [refreshProfile]);

  const handleOpenShop = useCallback((cat = "all") => {
    setShopCategory(cat === "feature" ? "vip" : cat);
    goToTab("shop");
  }, [goToTab]);

  const handleShareReferral = () => {
    if (!profile) return;
    const link = buildShareLink(botUsername, `ref_${profile.userId}`);
    const text = "Join me on Checkmate3D — play 3D Chess Variants, Orbit 3D & Vault Mines for XP & Stars skins!";
    const tg = getTelegramWebApp();
    if (tg?.openTelegramLink) {
      tg.openTelegramLink(`https://t.me/share/url?url=${encodeURIComponent(link)}&text=${encodeURIComponent(text)}`);
      return;
    }
    if (navigator.clipboard) {
      void navigator.clipboard.writeText(`${text} ${link}`).then(() => notify("Referral invite link copied!"));
    }
  };

  if (sessionError) {
    return (
      <div className="clash-loading-shell">
        <div className="clash-loading-card" role="alert">
          <p>Couldn&apos;t load your Telegram profile.</p>
          <p className="text-muted">{sessionError}</p>
          <button type="button" className="btn-primary-sm" onClick={() => void refreshProfile()}>
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="clash-loading-shell">
        {loadingTimedOut ? (
          <div className="clash-loading-card" role="alert">
            <p>Checkmate3D is taking too long to load.</p>
            <p className="text-muted">The session request did not finish in 12 seconds. Check your connection and try again.</p>
            <button
              type="button"
              className="btn-primary-sm"
              onClick={() => {
                setLoadingTimedOut(false);
                void refreshProfile();
              }}
            >
              Retry
            </button>
          </div>
        ) : (
          <div className="clash-loading-card">Loading Checkmate3D Arena…</div>
        )}
      </div>
    );
  }

  const isVip = profile.equippedFrame === "crown_vip";
  const claimableMissionsCount = MISSIONS.filter(
    (m) => !profile.claimedMissions.includes(m.id) && m.progress(profile).current >= m.progress(profile).target
  ).length;

  return (
    <div className="clash-shell">
      {/* Compact Sticky Top HUD */}
      <header className="clash-hud">
        <div className="hud-brand">
          <button
            type="button"
            className={`hud-avatar ${isVip ? "is-vip" : ""}`}
            onClick={() => setAccountOpen(true)}
            title="Checkmate3D Account & Sign In"
            aria-label="Open player account and sign in"
          >
            <img src="/checkmate3d-emblem.jpg" width={38} height={38} alt="" className="hud-emblem-img" />
            {isVip && (
              <span className="hud-vip-pip" aria-hidden="true">
                <Crown size={9} />
              </span>
            )}
          </button>
          <div className="hud-identity">
            <h1 className="hud-title">
              Checkmate<span className="hud-title-badge">3D</span>
            </h1>
            <button
              type="button"
              className="hud-acct-link"
              onClick={() => setAccountOpen(true)}
              title={`${profile.displayName} · Lv.${profile.level} · ${profile.chessElo} ELO`}
            >
              <User size={11} aria-hidden="true" />
              <span>{profile.username ? `@${profile.username}` : "Sign In"} · Lv.{profile.level}</span>
              <span className="hide-xs">· {profile.chessElo}</span>
            </button>
          </div>
        </div>

        <div className="hud-metrics">
          <button type="button" className="hud-pill" onClick={() => handleOpenShop("all")} title="Arcade Coins & Armory">
            <Coins size={14} className="text-gold" aria-hidden="true" />
            <span>{profile.coins.toLocaleString()}</span>
          </button>
          <button
            type="button"
            className={`hud-pill ${claimableMissionsCount > 0 ? "hud-quest-ready" : ""}`}
            onClick={() => goToTab("quests")}
            title="Quests & Streak"
          >
            <Flame size={14} className="text-volt" aria-hidden="true" />
            <span>{profile.dailyStreak}d</span>
            {claimableMissionsCount > 0 && <span className="quest-dot" aria-label={`${claimableMissionsCount} claimable quests`}>{claimableMissionsCount}</span>}
          </button>
          <button type="button" className="hud-pill hud-stars-cta hide-xs" onClick={() => handleOpenShop("all")}>
            <Star size={13} fill="currentColor" aria-hidden="true" /> Shop
          </button>
          <button
            type="button"
            className="btn-icon-sm"
            aria-label={muted ? "Unmute sound effects" : "Mute sound effects"}
            onClick={() => setMuted(sounds.toggleMute())}
          >
            {muted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
        </div>
      </header>

      {/* Primary Game Switcher (Single-Row Scrollable Tablist) */}
      <nav className="game-tabs no-scrollbar" role="tablist" aria-label="Choose a game or section">
        {[
          { id: "chess" as const, label: "Chess 3D", icon: Crown },
          { id: "orbit" as const, label: "Orbit 3D", icon: Rocket },
          { id: "mines" as const, label: "Mines 3D", icon: Bomb },
          { id: "pulse" as const, label: "Pulse", icon: Zap },
          { id: "quests" as const, label: claimableMissionsCount > 0 ? `Quests (${claimableMissionsCount})` : "Quests", icon: Target },
          { id: "season" as const, label: "Season", icon: Sparkles },
          { id: "tourney" as const, label: "Tourney", icon: Medal },
          { id: "ranks" as const, label: "Ranks", icon: Trophy },
          { id: "shop" as const, label: "Shop", icon: Star },
        ].map((tab) => {
          const Icon = tab.icon;
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              className={`game-tab ${selected ? "is-active" : ""}`}
              onClick={() => goToTab(tab.id)}
            >
              <Icon size={15} aria-hidden="true" />
              <span>{tab.label}</span>
              {tab.id === "orbit" && orbitFlight && (
                <span className="flight-dot" aria-label="Flight in progress" title="Flight in progress" />
              )}
            </button>
          );
        })}
      </nav>

      {/* Live Toast Feedback */}
      {toast && (
        <div className="clash-toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}

      {/* Main Content */}
      <main className="clash-stage">
        {(visitedTabs.includes("chess") || activeTab === "chess") && (
        <div hidden={activeTab !== "chess"}>
          <TabErrorBoundary tabName="Chess" key={`chess-${activeTab === "chess"}`}>
          <CrownChessArena
            source={source}
            profile={profile}
            botUsername={botUsername}
            initialMatchId={initialMatchId}
            isActive={activeTab === "chess"}
            previewTheme={previewSkin}
            onClearPreview={() => setPreviewSkin(null)}
            onProfileUpdate={setProfile}
            onOpenShop={handleOpenShop}
            onNotify={notify}
          />
          </TabErrorBoundary>
        </div>
        )}
        {(visitedTabs.includes("orbit") || activeTab === "orbit") && (
        <div hidden={activeTab !== "orbit"}>
          <TabErrorBoundary tabName="Orbit" key={`orbit-${activeTab === "orbit"}`}>
          <OrbitCrash3D
            source={source}
            profile={profile}
            botUsername={botUsername}
            isActive={activeTab === "orbit"}
            onProfileUpdate={setProfile}
            onInspectFairness={setFairnessProof}
            onOpenShop={handleOpenShop}
            onNotify={notify}
            onFlightChange={setOrbitFlight}
          />
          </TabErrorBoundary>
        </div>
        )}
        {(visitedTabs.includes("mines") || activeTab === "mines") && (
        <div hidden={activeTab !== "mines"}>
          <TabErrorBoundary tabName="Mines" key={`mines-${activeTab === "mines"}`}>
          <VaultMines3D
            source={source}
            profile={profile}
            botUsername={botUsername}
            onProfileUpdate={setProfile}
            onInspectFairness={setFairnessProof}
            onNotify={notify}
            isActive={activeTab === "mines"}
          />
          </TabErrorBoundary>
        </div>
        )}
        {(visitedTabs.includes("pulse") || activeTab === "pulse") && (
        <div hidden={activeTab !== "pulse"}>
          <TabErrorBoundary tabName="Pulse" key={`pulse-${activeTab === "pulse"}`}>
          <PulseArena3D
            source={source}
            profile={profile}
            botUsername={botUsername}
            onProfileUpdate={setProfile}
            onNotify={notify}
            isActive={activeTab === "pulse"}
          />
          </TabErrorBoundary>
        </div>
        )}
        {(visitedTabs.includes("quests") || activeTab === "quests") && (
        <div hidden={activeTab !== "quests"}>
          <TabErrorBoundary tabName="Quests" key={`quests-${activeTab === "quests"}`}>
          <MasteryPanel
            source={source}
            profile={profile}
            onProfileUpdate={setProfile}
            onNotify={notify}
          />
          </TabErrorBoundary>
        </div>
        )}
        {(visitedTabs.includes("season") || activeTab === "season") && (
        <div hidden={activeTab !== "season"}>
          <TabErrorBoundary tabName="Season" key={`season-${activeTab === "season"}`}>
          <SeasonPanel
            source={source}
            profile={profile}
            onProfileUpdate={setProfile}
            onNotify={notify}
            onOpenShop={handleOpenShop}
          />
          </TabErrorBoundary>
        </div>
        )}
        {(visitedTabs.includes("tourney") || activeTab === "tourney") && (
        <div hidden={activeTab !== "tourney"}>
          <TabErrorBoundary tabName="Tourney" key={`tourney-${activeTab === "tourney"}`}>
          <TournamentPanel
            source={source}
            profile={profile}
            onProfileUpdate={setProfile}
            onNotify={notify}
          />
          </TabErrorBoundary>
        </div>
        )}
        {(visitedTabs.includes("ranks") || activeTab === "ranks") && (
        <div hidden={activeTab !== "ranks"}>
          <TabErrorBoundary tabName="Ranks" key={`ranks-${activeTab === "ranks"}`}>
          <LeaderboardPanel source={source} isActive={activeTab === "ranks"} />
          </TabErrorBoundary>
        </div>
        )}
        {(visitedTabs.includes("shop") || activeTab === "shop") && (
        <div hidden={activeTab !== "shop"}>
          <TabErrorBoundary tabName="Shop" key={`shop-${activeTab === "shop"}`}>
          <StarsShopPanel
            source={source}
            profile={profile}
            catalog={catalog}
            highlightCategory={shopCategory}
            onProfileUpdate={setProfile}
            onRefreshProfile={refreshProfile}
            onShareReferral={handleShareReferral}
            onNotify={notify}
            onPreviewSkin={(skin) => {
              setPreviewSkin(skin);
              goToTab("chess");
            }}
          />
          </TabErrorBoundary>
        </div>
        )}
      </main>

      <footer className="clash-footer">
        <span>
          <ShieldCheck size={14} aria-hidden="true" />{" "}
          {source === "local"
            ? "Local demo — does not sync. Outcomes are generated on this device."
            : "Free-play Arcade Coins • Provably Fair SHA-256 • Server-Validated Chess"}
        </span>
        <span>{source === "telegram" ? "Synced via Telegram Serverless" : "Local Multi-Tab Web Account Mode"}</span>
      </footer>

      <FairnessDialog proof={fairnessProof} onClose={() => setFairnessProof(null)} />
      <AccountModal
        open={accountOpen}
        source={source}
        profile={profile}
        onClose={() => setAccountOpen(false)}
        onSessionRefresh={refreshProfile}
        onProfileUpdate={setProfile}
        onNotify={notify}
      />
    </div>
  );
}
