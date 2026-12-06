import { db, EndpointError } from 'sdk';
import { and, eq, gte, sql } from 'sdk/db';
import { players } from '../schema.js';
import { findCatalogItem } from '../lib/catalog.js';
import { findMission } from '../lib/progression.js';
import {
  applyVipXpBonus,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  normalizeJsonArray,
  normalizeUnlocked,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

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

    const price = item.coinPrice;
    const unlocked = normalizeUnlocked(player.unlockedItems);
    if (item.category !== 'consumable' && item.itemId && unlocked.includes(item.itemId)) {
      throw new EndpointError('You already own this item.', { code: 'ALREADY_OWNED' });
    }

    const patch = {
      coins: sql`${players.coins} - ${price}`,
    };

    if (item.category === 'consumable') {
      const amount = item.grantAmount || 1;
      if (item.grantField === 'streakShields') {
        patch.streakShields = sql`${players.streakShields} + ${amount}`;
      } else if (item.grantField === 'hintsBalance') {
        patch.hintsBalance = sql`${players.hintsBalance} + ${amount}`;
      } else if (item.grantField === 'xpSurge') {
        const xpGain = applyVipXpBonus(player, amount);
        patch.totalXp = sql`${players.totalXp} + ${xpGain}`;
      }
    } else if (item.itemId) {
      unlocked.push(item.itemId);
      patch.unlockedItems = unlocked;
      if (item.equipSlot) patch[item.equipSlot] = item.itemId;
    }

    const updated = await db.update(players)
      .set(patch)
      .where(and(eq(players.userId, userId), gte(players.coins, price)))
      .returning()
      .run();

    if (!updated.rows?.length) {
      throw new EndpointError(`Need ${price.toLocaleString()} Arcade Coins to unlock ${item.title}.`, { code: 'NO_COINS' });
    }

    const finalPlayer = await grantRankUnlocksIfEligible(updated.rows[0]);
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
    if (!mission.isComplete(player)) {
      throw new EndpointError('Complete the mission objective first.', { code: 'NOT_COMPLETE' });
    }

    const xpGain = applyVipXpBonus(player, mission.rewardXp);
    const nextClaimed = [...claimed, missionId];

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
