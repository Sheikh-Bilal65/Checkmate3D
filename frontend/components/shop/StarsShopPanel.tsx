"use client";

import { useState } from "react";
import { Check, Coins, Crown, Gift, Shield, Sparkles, Star } from "lucide-react";
import {
  DAILY_REFILL_COINS,
  claimDailyCoinsApi,
  createStarInvoiceApi,
  equipItemApi,
  progressionActionApi,
  type ApiSource,
} from "@/lib/api";
import { sounds } from "@/lib/sound";
import { getTelegramWebApp, type CatalogItem, type ChessSkinId, type PlayerProfile } from "@/lib/telegram";

interface StarsShopPanelProps {
  source: ApiSource;
  profile: PlayerProfile;
  catalog: CatalogItem[];
  highlightCategory?: string;
  onProfileUpdate: (p: PlayerProfile) => void;
  onRefreshProfile: () => Promise<void>;
  onShareReferral: () => void;
  onNotify: (msg: string) => void;
  // Preview a chess skin on the real 3D board before buying (switches to
  // the Chess tab with the skin applied temporarily — nothing is equipped).
  onPreviewSkin?: (skin: ChessSkinId) => void;
}

export function StarsShopPanel({
  source,
  profile,
  catalog,
  highlightCategory,
  onProfileUpdate,
  onRefreshProfile,
  onShareReferral,
  onNotify,
  onPreviewSkin,
}: StarsShopPanelProps) {
  const [busySku, setBusySku] = useState<string | null>(null);
  const [filterCat, setFilterCat] = useState<string>(highlightCategory || "all");

  const filtered =
    filterCat === "all"
      ? catalog
      : filterCat === "vip"
        ? catalog.filter((i) => i.category === "frame" || i.category === "feature")
        : catalog.filter((i) => i.category === filterCat);
  // XP Surge was removed from the catalog server-side; never render it even
  // if a stale server catalog still lists it.
  const visibleCatalog = filtered.filter((i) => i.sku !== "pack_xp_surge");

  // VIP is cosmetic-only: never render a bonus-XP claim for the Crown VIP
  // frame, even if a stale server catalog description still promises one.
  const displayDescription = (item: CatalogItem) =>
    item.sku === "frame_crown_vip"
      ? "Championship gold profile border and leaderboard crown flair. Cosmetic only — no XP bonus."
      : item.description;

  const isOwned = (item: CatalogItem) =>
    item.category !== "consumable" && item.itemId
      ? profile.unlockedItems.includes(item.itemId) || (item.itemId === "coach_pro" && profile.coachUnlocked)
      : false;

  const isEquipped = (item: CatalogItem) => {
    if (!item.equipSlot || !item.itemId) return false;
    return profile[item.equipSlot] === item.itemId;
  };

  const handleEquip = async (slot: string, itemId: string) => {
    setBusySku(itemId);
    try {
      const res = await equipItemApi(source, slot, itemId);
      onProfileUpdate(res.profile);
      sounds.playChessMove();
      onNotify("Equipped!");
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not equip item.");
    } finally {
      setBusySku(null);
    }
  };

  const handleBuyWithCoins = async (item: CatalogItem) => {
    if (!item.coinPrice) return;
    setBusySku(`coin_${item.sku}`);
    try {
      const res = await progressionActionApi(source, { action: "buyWithCoins", sku: item.sku });
      if (res.profile) onProfileUpdate(res.profile as PlayerProfile);
      sounds.playStarPurchase();
      onNotify(`Unlocked ${item.title} with Arcade Coins!`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not unlock item.");
    } finally {
      setBusySku(null);
    }
  };

  const handleBuyWithStars = async (item: CatalogItem) => {
    if (source !== "telegram") {
      onNotify("Launch inside Telegram to complete real Telegram Stars (XTR) checkout.");
      return;
    }
    const tg = getTelegramWebApp();
    if (!tg?.openInvoice) {
      onNotify("Telegram payment UI is unavailable in this client version.");
      return;
    }

    setBusySku(item.sku);
    try {
      const invoice = await createStarInvoiceApi(source, item.sku);
      tg.openInvoice(invoice.invoiceLink, (status) => {
        setBusySku(null);
        if (status === "paid") {
          sounds.playStarPurchase();
          onNotify(`Unlocked ${item.title}! Syncing inventory…`);
          void onRefreshProfile();
          window.setTimeout(() => void onRefreshProfile(), 1400);
        } else if (status === "cancelled") {
          onNotify("Purchase cancelled.");
        } else if (status === "failed") {
          onNotify("Stars payment failed. Check /paysupport if charged.");
        }
      });
    } catch (err) {
      setBusySku(null);
      onNotify(err instanceof Error ? err.message : "Could not open Stars invoice.");
    }
  };

  const handleClaimRefill = async () => {
    try {
      const res = await claimDailyCoinsApi(source);
      onProfileUpdate(res.profile);
      if (res.alreadyClaimed) {
        onNotify(`Daily +${DAILY_REFILL_COINS} Coin refill already claimed today. Play Chess, Quests, or invite a friend!`);
      } else {
        sounds.playWin();
        onNotify(`+${res.granted} Free Arcade Coins added!`);
      }
    } catch (err) {
      onNotify(err instanceof Error ? err.message : "Could not claim refill.");
    }
  };

  return (
    <section className="arena-panel" aria-label="Telegram Stars Shop and Coin Armory">
      <div className="arena-header-row">
        <div>
          <span className="arena-kicker">Earn With Arcade Coins or Unlock Instant With Telegram Stars</span>
          <h2>Armory &amp; Stars Store</h2>
        </div>
        <div className="shop-wallet-pills">
          <span className="wallet-chip"><Shield size={13} aria-hidden="true" /> {profile.streakShields} Shields</span>
          <span className="wallet-chip"><Sparkles size={13} aria-hidden="true" /> {profile.hintsBalance} Hints</span>
        </div>
      </div>

      {/* Free Growth & Retention Strip */}
      <div className="free-boost-grid">
        <div className="boost-card">
          <div>
            <strong><Coins size={15} aria-hidden="true" /> Daily Free Coins</strong>
            <p>{profile.dailyRefillClaimed ? "Claimed today — resets 00:00 UTC." : `Claim +${DAILY_REFILL_COINS} free Arcade Coins every day.`}</p>
          </div>
          <button type="button" className="btn-primary-sm" disabled={profile.dailyRefillClaimed} onClick={handleClaimRefill}>
            {profile.dailyRefillClaimed ? "Claimed" : `+${DAILY_REFILL_COINS} Coins`}
          </button>
        </div>
        <div className="boost-card">
          <div>
            <strong><Gift size={15} aria-hidden="true" /> Invite &amp; Earn</strong>
            <p>Both you &amp; your friend get +100 Coins +40 XP once your friend reaches Level 2.</p>
          </div>
          <button type="button" className="btn-volt-sm" onClick={onShareReferral}>
            Invite Friend
          </button>
        </div>
      </div>

      {/* Category Filter */}
      <div className="chip-row shop-filter-row" role="group" aria-label="Filter shop items">
        {[
          { id: "all", label: "All Items" },
          { id: "chess_skin", label: "3D Chess Boards" },
          { id: "rocket_skin", label: "3D Ships" },
          { id: "vip", label: "Coach & VIP" },
          { id: "consumable", label: "Boost Packs" },
        ].map((c) => (
          <button
            key={c.id}
            type="button"
            className={`chip-btn ${filterCat === c.id ? "is-active" : ""}`}
            onClick={() => setFilterCat(c.id)}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Catalog Grid */}
      <div className="shop-grid">
        {(filterCat === "all" || filterCat === "chess_skin") && (
          <article className="shop-card">
            <div className="shop-card-top">
              <span className="shop-swatch" style={{ background: "#a4eb67" }} />
              <span className="shop-badge">Starter Free</span>
            </div>
            <h3>Obsidian &amp; Volt 3D</h3>
            <p>Matte carbon squares with tournament volt-lime trim and satin Staunton pieces.</p>
            <div className="shop-card-foot">
              {onPreviewSkin && (
                <button type="button" className="btn-ghost-sm" onClick={() => onPreviewSkin("obsidian_volt")}>
                  Preview
                </button>
              )}
              {profile.equippedChessSkin === "obsidian_volt" ? (
                <span className="equipped-pill"><Check size={13} /> Equipped</span>
              ) : (
                <button type="button" className="btn-ghost-sm" onClick={() => void handleEquip("equippedChessSkin", "obsidian_volt")}>
                  Equip
                </button>
              )}
            </div>
          </article>
        )}

        {(filterCat === "all" || filterCat === "rocket_skin") && (
          <article className="shop-card">
            <div className="shop-card-top">
              <span className="shop-swatch" style={{ background: "#e5e7eb" }} />
              <span className="shop-badge">Starter Free</span>
            </div>
            <h3>Solar Carbon Mk.I</h3>
            <p>Standard orbital interceptor with titanium delta fins and volt plasma thrusters.</p>
            <div className="shop-card-foot">
              {profile.equippedRocketSkin === "solar_carbon" ? (
                <span className="equipped-pill"><Check size={13} /> Equipped</span>
              ) : (
                <button type="button" className="btn-ghost-sm" onClick={() => void handleEquip("equippedRocketSkin", "solar_carbon")}>
                  Equip
                </button>
              )}
            </div>
          </article>
        )}

        {visibleCatalog.map((item) => {
          const owned = isOwned(item);
          const equipped = isEquipped(item);
          return (
            <article key={item.sku} className={`shop-card ${equipped || (item.category === "feature" && owned) ? "is-equipped" : ""}`}>
              <div className="shop-card-top">
                <span className="shop-swatch" style={{ background: item.previewAccent }} />
                {item.freeAtLevel ? (
                  <span className="shop-badge">Free @ Lv.{item.freeAtLevel}</span>
                ) : item.freeAtStage ? (
                  <span className="shop-badge">Free @ {item.freeAtStage}</span>
                ) : item.category === "frame" || item.category === "feature" ? (
                  <span className="shop-badge is-gold"><Crown size={11} /> Premium</span>
                ) : null}
              </div>
              <h3>{item.title}</h3>
              <p>{displayDescription(item)}</p>
              <div className="shop-card-foot">
                {item.category === "chess_skin" && item.itemId && onPreviewSkin && (
                  <button
                    type="button"
                    className="btn-ghost-sm"
                    onClick={() => onPreviewSkin(item.itemId as ChessSkinId)}
                  >
                    Preview
                  </button>
                )}
                {equipped ? (
                  <span className="equipped-pill"><Check size={13} /> Equipped</span>
                ) : item.category === "feature" && owned ? (
                  <span className="equipped-pill"><Check size={13} /> Active Feature</span>
                ) : owned && item.equipSlot && item.itemId ? (
                  <button
                    type="button"
                    className="btn-primary-sm"
                    disabled={busySku === item.itemId}
                    onClick={() => void handleEquip(item.equipSlot!, item.itemId!)}
                  >
                    Equip
                  </button>
                ) : (
                  <div className="shop-buy-stack">
                    {item.coinPrice && (
                      <button
                        type="button"
                        className="btn-primary-sm"
                        disabled={busySku === `coin_${item.sku}` || profile.coins < item.coinPrice}
                        onClick={() => void handleBuyWithCoins(item)}
                      >
                        <Coins size={13} aria-hidden="true" />
                        {busySku === `coin_${item.sku}` ? "Buying…" : `${item.coinPrice.toLocaleString()} Coins`}
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-stars"
                      disabled={busySku === item.sku}
                      onClick={() => void handleBuyWithStars(item)}
                    >
                      <Star size={14} fill="currentColor" aria-hidden="true" />
                      {busySku === item.sku ? "Opening…" : `${item.stars} Stars`}
                    </button>
                  </div>
                )}
              </div>
            </article>
          );
        })}
      </div>

      <p className="shop-disclaimer">
        Cosmetics, features, and packs can be earned via XP Levels, Sector Clears, or Arcade Coins, or unlocked instantly with Telegram Stars (XTR).
      </p>
    </section>
  );
}
