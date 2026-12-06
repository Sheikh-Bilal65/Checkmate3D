import { db } from 'sdk';
import { and, eq, ne, sql } from 'sdk/db';
import { orders, players } from '../schema.js';
import { findCatalogItem } from './catalog.js';
import { getOrCreatePlayer, grantRankUnlocksIfEligible, normalizeUnlocked } from './profile.js';

export async function fulfillStarOrder({ orderId, userId, sku, chargeId, starsAmount }) {
  const item = findCatalogItem(sku);
  if (!item) {
    return { ok: false, reason: 'UNKNOWN_SKU' };
  }

  // Strict idempotency: check if chargeId was already processed
  const existingByCharge = await db.select().from(orders).where(eq(orders.chargeId, chargeId)).get();
  if (existingByCharge) {
    return { ok: true, alreadyFulfilled: true, item };
  }

  const now = Math.floor(Date.now() / 1000);

  // Try updating an existing pending order atomically
  const updatedOrder = await db.update(orders)
    .set({
      status: 'paid',
      chargeId,
      paidAt: now,
    })
    .where(and(eq(orders.orderId, orderId), ne(orders.status, 'paid')))
    .returning()
    .run();

  if (!updatedOrder.rows?.length) {
    const existingOrder = await db.select().from(orders).where(eq(orders.orderId, orderId)).get();
    if (existingOrder?.status === 'paid') {
      return { ok: true, alreadyFulfilled: true, item };
    }
    await db.insert(orders)
      .values({
        orderId: orderId || `direct_${chargeId}`,
        userId,
        sku,
        starsAmount,
        status: 'paid',
        chargeId,
        createdAt: now,
        paidAt: now,
      })
      .onConflictDoNothing()
      .run();
  }

  const player = await getOrCreatePlayer(userId);
  if (!player) return { ok: false, reason: 'PLAYER_ERROR' };

  if (item.category === 'consumable') {
    const field = item.grantField;
    const amount = item.grantAmount || 1;
    if (field === 'streakShields') {
      await db.update(players)
        .set({
          streakShields: sql`${players.streakShields} + ${amount}`,
          starsSpent: sql`${players.starsSpent} + ${starsAmount}`,
        })
        .where(eq(players.userId, userId))
        .run();
    } else if (field === 'hintsBalance') {
      await db.update(players)
        .set({
          hintsBalance: sql`${players.hintsBalance} + ${amount}`,
          starsSpent: sql`${players.starsSpent} + ${starsAmount}`,
        })
        .where(eq(players.userId, userId))
        .run();
    } else if (field === 'xpSurge') {
      const updated = await db.update(players)
        .set({
          totalXp: sql`${players.totalXp} + ${amount}`,
          coins: sql`${players.coins} + 250`,
          starsSpent: sql`${players.starsSpent} + ${starsAmount}`,
        })
        .where(eq(players.userId, userId))
        .returning()
        .run();
      if (updated.rows?.[0]) {
        await grantRankUnlocksIfEligible(updated.rows[0]);
      }
    }
  } else if (item.itemId) {
    const unlocked = normalizeUnlocked(player.unlockedItems);
    if (!unlocked.includes(item.itemId)) unlocked.push(item.itemId);
    const patch = {
      unlockedItems: unlocked,
      starsSpent: sql`${players.starsSpent} + ${starsAmount}`,
    };
    if (item.equipSlot) patch[item.equipSlot] = item.itemId;
    if (item.itemId === 'coach_pro') {
      patch.coachUnlocked = true;
      patch.hintsBalance = sql`${players.hintsBalance} + 10`;
    }
    await db.update(players)
      .set(patch)
      .where(eq(players.userId, userId))
      .run();
  }

  return { ok: true, alreadyFulfilled: false, item };
}
