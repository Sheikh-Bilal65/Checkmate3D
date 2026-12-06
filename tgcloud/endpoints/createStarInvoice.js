import { api, db, EndpointError } from 'sdk';
import { orders } from '../schema.js';
import { findCatalogItem } from '../lib/catalog.js';
import { randomHex } from '../lib/fairness.js';
import { extractDisplayName, getOrCreatePlayer, normalizeUnlocked, telegramUserId } from '../lib/profile.js';

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const sku = typeof input?.sku === 'string' ? input.sku.trim() : '';
  const item = findCatalogItem(sku);
  if (!item) {
    throw new EndpointError('That shop item does not exist.', { code: 'UNKNOWN_SKU' });
  }

  const player = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  if (!player) throw new EndpointError('Could not load player account.');

  if (item.category !== 'consumable' && item.itemId) {
    const unlocked = normalizeUnlocked(player.unlockedItems);
    if (unlocked.includes(item.itemId)) {
      throw new EndpointError('You already own this item.', { code: 'ALREADY_OWNED' });
    }
  }

  const orderId = `ord_${Date.now()}_${randomHex(6)}`;
  const now = Math.floor(Date.now() / 1000);

  await db.insert(orders)
    .values({
      orderId,
      userId,
      sku: item.sku,
      starsAmount: item.stars,
      status: 'pending',
      createdAt: now,
    })
    .run();

  const payload = JSON.stringify({ orderId, sku: item.sku, userId });

  const invoiceLink = await api.createInvoiceLink({
    title: item.title,
    description: item.description,
    payload,
    provider_token: '',
    currency: 'XTR',
    prices: [{ label: item.title, amount: item.stars }],
  });

  return {
    invoiceLink,
    orderId,
    sku: item.sku,
    stars: item.stars,
  };
}
