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

    // Cross-check the pending order against the payer and the payload:
    // the order must belong to the user checking out, and its sku must
    // match the invoice payload (a tampered payload is rejected here,
    // before any money moves).
    if (order.userId !== preCheckoutQuery.from?.id) {
      await api.answerPreCheckoutQuery({
        pre_checkout_query_id: queryId,
        ok: false,
        error_message: 'This order does not belong to your account. Please reopen the item in the shop.',
      });
      return;
    }
    if (order.sku !== sku) {
      await api.answerPreCheckoutQuery({
        pre_checkout_query_id: queryId,
        ok: false,
        error_message: 'Order and item do not match. Please reopen the item in the shop.',
      });
      return;
    }

    // Order expiry: pending orders live for 1h from creation.
    const nowSec = Math.floor(Date.now() / 1000);
    if (nowSec - Number(order.createdAt || 0) > 60 * 60) {
      await api.answerPreCheckoutQuery({
        pre_checkout_query_id: queryId,
        ok: false,
        error_message: 'This checkout session expired (orders last 1 hour). Please reopen the item in the shop.',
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
