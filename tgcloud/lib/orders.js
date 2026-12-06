import { db } from 'sdk';
import { and, eq, ne, sql } from 'sdk/db';
import { orders, players } from '../schema.js';
import { findCatalogItem } from './catalog.js';
import { SEASON_ID } from './config.js';
import { getOrCreatePlayer, grantRankUnlocksIfEligible, normalizeUnlocked } from './profile.js';

// Stars order expiry: a pending order lives for 1h. Older pending orders
// are rejected at pre-checkout and here, and never fulfilled.
export const ORDER_EXPIRY_SEC = 60 * 60;

// Fulfil a Telegram Stars payment. The pending order created by
// createStarInvoice is the source of truth — a payment payload alone can
// never create an order (there is no direct-insert fallback: if no pending
// order exists, this returns NO_PENDING_ORDER and grants nothing).
//
// Cross-checks, in order, before any grant:
//   1. sku exists in the server catalog (an unknown or removed sku
//      -> UNKNOWN_SKU);
//   2. currency is 'XTR' when provided;
//   3. chargeId was not already processed (unique charge index);
//   4. the pending order exists and matches: order.userId === payer,
//      order.sku === payload sku, order.starsAmount === payment total;
//   5. the order is not expired (> 1h old while still pending);
//   6. the order is marked paid in one guarded step
//      (UPDATE ... WHERE status != 'paid' RETURNING) — credit happens only
//      if exactly that update returned 1 row, so a concurrent duplicate
//      fulfilment cannot double-grant.
//
// starsSpent is incremented by the CATALOG stars amount, never by the
// unvalidated payment amount. The sdk has no transactions, so the guarded
// status flip + the charge-idempotency check are the atomicity mechanism.
export async function fulfillStarOrder({ orderId, userId, sku, chargeId, starsAmount, currency }) {
  const item = findCatalogItem(sku);
  if (!item) {
    return { ok: false, reason: 'UNKNOWN_SKU' };
  }

  if (currency !== undefined && currency !== null && currency !== 'XTR') {
    return { ok: false, reason: 'BAD_CURRENCY' };
  }

  // Strict idempotency: check if chargeId was already processed (unique
  // charge index on orders.chargeId). Re-check after the guarded update
  // too — see below.
  if (chargeId) {
    const existingByCharge = await db.select().from(orders).where(eq(orders.chargeId, chargeId)).get();
    if (existingByCharge) {
      return { ok: true, alreadyFulfilled: true, item };
    }
  }

  // Load the pending order FIRST — it must already exist.
  if (!orderId) return { ok: false, reason: 'NO_PENDING_ORDER' };
  const pending = await db.select().from(orders).where(eq(orders.orderId, orderId)).get();
  if (!pending) {
    return { ok: false, reason: 'NO_PENDING_ORDER' };
  }
  if (pending.status === 'paid') {
    return { ok: true, alreadyFulfilled: true, item };
  }
  if (pending.userId !== userId) {
    return { ok: false, reason: 'USER_MISMATCH' };
  }
  if (pending.sku !== sku) {
    return { ok: false, reason: 'SKU_MISMATCH' };
  }
  if (Number(pending.starsAmount) !== Number(starsAmount)) {
    return { ok: false, reason: 'AMOUNT_MISMATCH' };
  }
  const now = Math.floor(Date.now() / 1000);
  if (now - Number(pending.createdAt || 0) > ORDER_EXPIRY_SEC) {
    return { ok: false, reason: 'ORDER_EXPIRED' };
  }

  // Mark paid + grant in one guarded step: only the caller whose UPDATE
  // flips a pending row to 'paid' may credit the player.
  let updatedOrder;
  try {
    updatedOrder = await db.update(orders)
      .set({
        status: 'paid',
        chargeId,
        paidAt: now,
      })
      .where(and(eq(orders.orderId, orderId), ne(orders.status, 'paid')))
      .returning()
      .run();
  } catch {
    // Most likely a unique-charge race: another fulfilment just recorded
    // this chargeId. Re-check idempotency instead of failing the payment.
    if (chargeId) {
      const byCharge = await db.select().from(orders).where(eq(orders.chargeId, chargeId)).get();
      if (byCharge) return { ok: true, alreadyFulfilled: true, item };
    }
    return { ok: false, reason: 'FULFIL_FAILED' };
  }

  if (!updatedOrder.rows?.length) {
    const existingOrder = await db.select().from(orders).where(eq(orders.orderId, orderId)).get();
    if (existingOrder?.status === 'paid') {
      return { ok: true, alreadyFulfilled: true, item };
    }
    return { ok: false, reason: 'NO_PENDING_ORDER' };
  }

  const player = await getOrCreatePlayer(userId);
  if (!player) return { ok: false, reason: 'PLAYER_ERROR' };

  // Catalog stars amount — never the unvalidated payment amount.
  const starsToRecord = item.stars;

  if (item.category === 'consumable') {
    const field = item.grantField;
    const amount = item.grantAmount || 1;
    if (field === 'streakShields') {
      await db.update(players)
        .set({
          streakShields: sql`${players.streakShields} + ${amount}`,
          starsSpent: sql`${players.starsSpent} + ${starsToRecord}`,
        })
        .where(eq(players.userId, userId))
        .run();
    } else if (field === 'hintsBalance') {
      await db.update(players)
        .set({
          hintsBalance: sql`${players.hintsBalance} + ${amount}`,
          starsSpent: sql`${players.starsSpent} + ${starsToRecord}`,
        })
        .where(eq(players.userId, userId))
        .run();
    } else {
      // Unknown consumable grant field (the item is not in the catalog
      // any more): the order is marked paid above, so report the failure
      // loudly instead of silently granting nothing — support can refund
      // via /paysupport.
      return { ok: false, reason: 'UNKNOWN_GRANT' };
    }
  } else if (item.itemId) {
    const unlocked = normalizeUnlocked(player.unlockedItems);
    if (!unlocked.includes(item.itemId)) unlocked.push(item.itemId);
    const patch = {
      unlockedItems: unlocked,
      starsSpent: sql`${players.starsSpent} + ${starsToRecord}`,
    };
    if (item.equipSlot) patch[item.equipSlot] = item.itemId;
    if (item.itemId === 'coach_pro') {
      patch.coachUnlocked = true;
      patch.hintsBalance = sql`${players.hintsBalance} + 10`;
    }
    // Season pass: recorded per-season (seasonPassSeason = current SEASON_ID)
    // so a pass bought for S1 does not unlock a future season's premium
    // track. The pass item itself stays in unlockedItems as a receipt.
    if (item.itemId === 'season_pass_s1') {
      patch.seasonPassSeason = SEASON_ID;
    }
    await db.update(players)
      .set(patch)
      .where(eq(players.userId, userId))
      .run();
  }

  return { ok: true, alreadyFulfilled: false, item };
}
