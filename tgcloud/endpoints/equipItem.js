import { db, EndpointError } from 'sdk';
import { eq } from 'sdk/db';
import { players } from '../schema.js';
import { SLOT_VALID_ITEMS } from '../lib/catalog.js';
import {
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  normalizeUnlocked,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const slot = typeof input?.slot === 'string' ? input.slot : '';
  const itemId = typeof input?.itemId === 'string' ? input.itemId : '';

  const validForSlot = SLOT_VALID_ITEMS[slot];
  if (!validForSlot || !validForSlot.includes(itemId)) {
    throw new EndpointError('Invalid equipment selection.', { code: 'INVALID_ITEM' });
  }

  let player = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  player = await grantRankUnlocksIfEligible(player);
  const unlocked = normalizeUnlocked(player.unlockedItems);

  if (!unlocked.includes(itemId)) {
    throw new EndpointError('Unlock this item first before equipping.', { code: 'LOCKED' });
  }

  const updated = await db.update(players)
    .set({ [slot]: itemId })
    .where(eq(players.userId, userId))
    .returning()
    .run();

  return {
    profile: publicProfile(updated.rows?.[0] || player),
  };
}
