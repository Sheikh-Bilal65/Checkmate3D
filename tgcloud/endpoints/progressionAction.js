import { db, EndpointError } from 'sdk';
import { and, eq, gte, sql } from 'sdk/db';
import { players } from '../schema.js';
import { findCatalogItem } from '../lib/catalog.js';
import { findMission } from '../lib/progression.js';
import { awardSeasonXp } from '../lib/seasons.js';
import {
  claimRewardLedger,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  normalizeJsonArray,
  normalizeUnlocked,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

// Atomicity note (the sdk has no transactions): correctness here rests on
// guarded conditional UPDATEs (WHERE coins >= price / WHERE claimed state)
// plus the rewardLedger's unique (userId, rewardKey) row as the
// pay-at-most-once guard. There is no multi-statement transaction, so each
// flow below is ordered so a failure leaves no poisoned state: a failed
// coin deduction never creates a ledger row, and a lost ledger race is
// undone with a coin refund (see buyWithCoins).

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const player = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  const action = typeof input?.action === 'string' ? input.action : '';

  if (action === 'buyWithCoins') {
    const sku = typeof input?.sku === 'string' ? input.sku.trim() : '';
    const item = findCatalogItem(sku);
    if (!item || !item.coinPrice) {
      throw new EndpointError('This item can only be unlocked with Telegram Stars or Rank progress.', { code: 'NO_COIN_PRICE' });
    }
    // Removed items are absent from the catalog, so findCatalogItem
    // above already rejects them; no paid-XP grant can reach this point.
    const price = item.coinPrice;
    const isConsumable = item.category === 'consumable';
    const unlocked = normalizeUnlocked(player.unlockedItems);
    if (!isConsumable && item.itemId && unlocked.includes(item.itemId)) {
      throw new EndpointError('You already own this item.', { code: 'ALREADY_OWNED' });
    }

    // Step 1 — guarded coin deduction. If this affects 0 rows the player
    // cannot afford the item and NO ledger row is created, so a failed
    // purchase can never block a later legitimate purchase.
    // (The sdk has no SQL condition for "unlockedItems JSON does not
    // contain itemId", so ownership atomicity is enforced in steps 2–3
    // below instead of inside this UPDATE.)
    const patch = { coins: sql`${players.coins} - ${price}` };
    if (isConsumable) {
      const amount = item.grantAmount || 1;
      if (item.grantField === 'streakShields') {
        patch.streakShields = sql`${players.streakShields} + ${amount}`;
      } else if (item.grantField === 'hintsBalance') {
        patch.hintsBalance = sql`${players.hintsBalance} + ${amount}`;
      } else {
        throw new EndpointError('This consumable is no longer sold.', { code: 'UNKNOWN_SKU' });
      }
    }

    const deducted = await db.update(players)
      .set(patch)
      .where(and(eq(players.userId, userId), gte(players.coins, price)))
      .returning()
      .run();

    if (!deducted.rows?.length) {
      throw new EndpointError(`Need ${price.toLocaleString()} Arcade Coins to unlock ${item.title}.`, { code: 'NO_COINS' });
    }

    if (isConsumable) {
      const finalPlayer = await grantRankUnlocksIfEligible(deducted.rows[0]);
      return { ok: true, item, profile: publicProfile(finalPlayer) };
    }

    // Step 2 — atomic already-owned guard. The ledger insert
    // ('buy_<itemId>') succeeds for exactly one caller; a concurrent
    // duplicate purchase loses here and is refunded in full below.
    const claimedLedger = await claimRewardLedger(userId, `buy_${item.itemId}`);
    if (!claimedLedger) {
      await db.update(players)
        .set({ coins: sql`${players.coins} + ${price}` })
        .where(eq(players.userId, userId))
        .run();
      throw new EndpointError('You already own this item.', { code: 'ALREADY_OWNED' });
    }

    // Step 3 — re-read after deduction: if the item was granted by another
    // path (rank unlock, Stars purchase) between our pre-check and now,
    // refund instead of charging for something already owned.
    const fresh = await db.select().from(players).where(eq(players.userId, userId)).get();
    const freshUnlocked = normalizeUnlocked(fresh?.unlockedItems);
    if (freshUnlocked.includes(item.itemId)) {
      await db.update(players)
        .set({ coins: sql`${players.coins} + ${price}` })
        .where(eq(players.userId, userId))
        .run();
      throw new EndpointError('You already own this item.', { code: 'ALREADY_OWNED' });
    }

    // Step 4 — grant (merge with the fresh row so a concurrent unlock of
    // a different item is not clobbered).
    const merged = [...new Set([...freshUnlocked, item.itemId])];
    const grantPatch = { unlockedItems: merged };
    if (item.equipSlot) grantPatch[item.equipSlot] = item.itemId;
    const granted = await db.update(players)
      .set(grantPatch)
      .where(eq(players.userId, userId))
      .returning()
      .run();

    const finalPlayer = await grantRankUnlocksIfEligible(granted.rows?.[0] || fresh);
    return {
      ok: true,
      item,
      profile: publicProfile(finalPlayer),
    };
  }

  if (action === 'claimMission') {
    const missionId = typeof input?.missionId === 'string' ? input.missionId.trim() : '';
    const mission = findMission(missionId);
    if (!mission) throw new EndpointError('Mission not found.', { code: 'NOT_FOUND' });

    const claimed = normalizeJsonArray(player.claimedMissions, []);
    if (claimed.includes(missionId)) {
      throw new EndpointError('Mission reward already claimed.', { code: 'ALREADY_CLAIMED' });
    }
    // isComplete is checked BEFORE the ledger insert: an incomplete
    // mission must not consume its one-shot ledger row, or the player
    // could never claim it after completing it.
    if (!mission.isComplete(player)) {
      throw new EndpointError('Complete the mission objective first.', { code: 'NOT_COMPLETE' });
    }

    // Atomic claim: only the first caller creates 'mission_<id>'. The
    // small window between the isComplete check above and this insert is
    // documented — the ledger row is the primary guard, and the grant
    // below re-reads the row so a somehow-already-claimed mission is
    // never paid twice.
    if (!(await claimRewardLedger(userId, `mission_${missionId}`))) {
      throw new EndpointError('Mission reward already claimed.', { code: 'ALREADY_CLAIMED' });
    }

    const fresh = await db.select().from(players).where(eq(players.userId, userId)).get();
    const freshClaimed = normalizeJsonArray(fresh?.claimedMissions, []);
    if (freshClaimed.includes(missionId)) {
      // Best-effort re-read guard: another path already recorded this
      // mission — do not pay again (the ledger row above is the primary
      // guard; this covers a grant recorded outside this flow).
      throw new EndpointError('Mission reward already claimed.', { code: 'ALREADY_CLAIMED' });
    }

    // XP is the base reward — no VIP multiplier (VIP is cosmetic-only).
    const xpGain = mission.rewardXp;
    const nextClaimed = [...freshClaimed, missionId];

    const updated = await db.update(players)
      .set({
        claimedMissions: nextClaimed,
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        coins: sql`${players.coins} + ${mission.rewardCoins}`,
        hintsBalance: sql`${players.hintsBalance} + ${mission.rewardHints || 0}`,
        streakShields: sql`${players.streakShields} + ${mission.rewardShields || 0}`,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    const finalPlayer = await grantRankUnlocksIfEligible(updated.rows?.[0] || player);
    await awardSeasonXp(userId, xpGain);
    return {
      ok: true,
      missionId,
      xpGain,
      coinGain: mission.rewardCoins,
      profile: publicProfile(finalPlayer),
    };
  }

  throw new EndpointError('Unknown progression action.', { code: 'BAD_ACTION' });
}
