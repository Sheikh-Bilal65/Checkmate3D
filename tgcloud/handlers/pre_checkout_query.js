import { api, db } from 'sdk';
import { eq } from 'sdk/db';
import { orders } from '../schema.js';
import { findCatalogItem } from '../lib/catalog.js';

export default async function (preCheckoutQuery) {
  const queryId = preCheckoutQuery?.id;
  if (!queryId) return;

  try {
    const parsed = JSON.parse(preCheckoutQuery.invoice_payload || '{}');
    const orderId = typeof parsed.orderId === 'string' ? parsed.orderId : '';
    const sku = typeof parsed.sku === 'string' ? parsed.sku : '';
    const item = findCatalogItem(sku);

    if (!item || !orderId) {
      await api.answerPreCheckoutQuery({
        pre_checkout_query_id: queryId,
        ok: false,
        error_message: 'Invalid item or expired checkout session.',
      });
      return;
    }

    if (preCheckoutQuery.currency !== 'XTR' || preCheckoutQuery.total_amount !== item.stars) {
      await api.answerPreCheckoutQuery({
        pre_checkout_query_id: queryId,
        ok: false,
        error_message: 'Price mismatch detected. Please reopen the item in the shop.',
      });
      return;
    }

    const order = await db.select().from(orders).where(eq(orders.orderId, orderId)).get();
    if (!order || order.status === 'paid') {
      await api.answerPreCheckoutQuery({
        pre_checkout_query_id: queryId,
        ok: false,
        error_message: 'This order has already been completed or expired.',
      });
      return;
    }

    await api.answerPreCheckoutQuery({
      pre_checkout_query_id: queryId,
      ok: true,
    });
  } catch {
    await api.answerPreCheckoutQuery({
      pre_checkout_query_id: queryId,
      ok: false,
      error_message: 'Checkout validation error. Please try again.',
    });
  }
}
