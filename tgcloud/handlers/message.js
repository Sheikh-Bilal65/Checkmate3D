import { api, db } from 'sdk';
import { desc, eq } from 'sdk/db';
import { orders } from '../schema.js';
import { buildMiniAppDeepLink, getBotUsername, isMiniAppUrlConfigured, MINI_APP_URL } from '../lib/config.js';
import { fulfillStarOrder } from '../lib/orders.js';

function openButton(label, botUsername, startParam = 'home') {
  if (isMiniAppUrlConfigured()) {
    const target = startParam === 'home' ? MINI_APP_URL : `${MINI_APP_URL}?startapp=${encodeURIComponent(startParam)}`;
    return { text: label, web_app: { url: target } };
  }
  const deepLink = buildMiniAppDeepLink(botUsername, startParam);
  if (deepLink) return { text: label, url: deepLink };
  return null;
}

export default async function (message) {
  const chatId = message?.chat?.id;
  if (!chatId) return;

  // 1. Fulfill Telegram Stars payment updates first (strict idempotency via charge_id).
  // Cross-checks before fulfilment: the payment must be in Stars (XTR)
  // and message.from.id must be present — the payer is the Telegram sender,
  // never a userId taken from the (client-set) invoice payload. The
  // currency is passed through to fulfillStarOrder, which re-checks the
  // pending order (user / sku / amount / 1h expiry) before granting.
  if (message.successful_payment) {
    const payment = message.successful_payment;
    let payload = {};
    try {
      payload = JSON.parse(payment.invoice_payload || '{}');
    } catch {
      payload = {};
    }

    if (payment.currency !== 'XTR') {
      await api.sendMessage({
        chat_id: chatId,
        text: `We received a payment in ${payment.currency || 'an unexpected currency'}, not Telegram Stars (XTR), so it could not unlock anything. Charge ID: ${payment.telegram_payment_charge_id}. Use /paysupport for help.`,
      });
      return;
    }

    const userId = message.from?.id;
    if (!userId) {
      await api.sendMessage({
        chat_id: chatId,
        text: `We received your payment (${payment.total_amount} Stars), charge ID: ${payment.telegram_payment_charge_id}, but could not identify the payer. Use /paysupport with the charge ID.`,
      });
      return;
    }

    const result = await fulfillStarOrder({
      orderId: payload.orderId || '',
      userId,
      sku: payload.sku || '',
      chargeId: payment.telegram_payment_charge_id,
      starsAmount: payment.total_amount,
      currency: payment.currency,
    });

    if (result.ok && !result.alreadyFulfilled) {
      await api.sendMessage({
        chat_id: chatId,
        text: `Payment confirmed (${payment.total_amount} Stars). Unlocked: ${result.item.title}! Open Checkmate3D to use it right away.\nReceipt ID: ${payment.telegram_payment_charge_id}`,
      });
    } else if (result.ok && result.alreadyFulfilled) {
      await api.sendMessage({
        chat_id: chatId,
        text: `Payment confirmed (${payment.total_amount} Stars), but this order was already unlocked — nothing was charged twice.\nReceipt ID: ${payment.telegram_payment_charge_id}`,
      });
    } else {
      // Do NOT claim success: the payment arrived but fulfilment failed
      // (unknown/expired/mismatched order). Support can resolve it from
      // the charge ID; the user is told exactly that.
      await api.sendMessage({
        chat_id: chatId,
        text: `We received your payment (${payment.total_amount} Stars), charge ID: ${payment.telegram_payment_charge_id}, but it could not be matched to an order (${result.reason || 'UNKNOWN'}), so nothing was unlocked yet. Use /paysupport with the charge ID and we will fix it.`,
      });
    }
    return;
  }

  const command = (message.text || '').trim().split(/\s+/, 1)[0].split('@', 1)[0].toLowerCase();
  const botUsername = await getBotUsername();

  if (command === '/start' || command === '/play' || command === '/chess' || command === '/shop') {
    const targetTab = command === '/chess' ? 'chess' : command === '/shop' ? 'shop' : 'home';
    const primaryBtn = openButton(
      command === '/chess' ? 'Play Checkmate3D Chess' : command === '/shop' ? 'Open Stars Shop' : 'Play Checkmate3D',
      botUsername,
      targetTab
    );
    const chessBtn = openButton('3D Chess Arena', botUsername, 'chess');
    const shopBtn = openButton('Stars Shop', botUsername, 'shop');

    const rows = [];
    if (primaryBtn) rows.push([primaryBtn]);
    if (command === '/start' || command === '/play') {
      const subRow = [chessBtn, shopBtn].filter(Boolean);
      if (subRow.length) rows.push(subRow);
    }

    const opts = rows.length ? { reply_markup: { inline_keyboard: rows } } : {};
    await api.sendMessage({
      chat_id: chatId,
      text: rows.length
        ? 'Welcome to Checkmate3D: Play 3D Staunton Chess (8-Stage AI Ladder, Variants, Puzzle Rush & 1v1 PvP), Orbit Crash 3D, Vault Mines 3D, and Pulse Reflex!'
        : 'Checkmate3D is uploaded! Set your Main Mini App URL in @BotFather (from `tgcloud push`), then tap Menu or /play.',
      ...opts,
    });
    return;
  }

  if (command === '/help') {
    await api.sendMessage({
      chat_id: chatId,
      text: 'Commands:\n/play — Launch Checkmate3D\n/chess — Jump straight into 3D Chess Arena\n/shop — Browse Telegram Stars themes & packs\n/terms — Free-play & digital goods terms\n/privacy — Stored user & game data\n/paysupport — Telegram Stars purchase help & receipts',
    });
    return;
  }

  if (command === '/privacy') {
    await api.sendMessage({
      chat_id: chatId,
      text: 'Checkmate3D stores your Telegram numeric user ID, display name, Chess ELO, XP, streak, unlocked items, free Arcade Coins, and Stars purchase charge IDs inside Telegram Serverless. All PvP chess moves and Orbit/Mines randomness are verified server-side.',
    });
    return;
  }

  if (command === '/terms') {
    await api.sendMessage({
      chat_id: chatId,
      text: 'Checkmate3D is a free-to-play 3D chess & arcade Mini App. Arcade Coins and XP are strictly virtual game points with zero cash value and cannot be withdrawn, exchanged for money, or used for real-money wagering — there is no wagering and no cash prizes. XP is earned only by playing; it cannot be bought (there is no paid XP). Optional cosmetic themes, frames and packs sold via Telegram Stars are digital goods governed by Telegram payment rules. VIP (Grandmaster Crown) is cosmetic only: a profile frame and leaderboard flair, with no XP bonus and no gameplay advantage.',
    });
    return;
  }

  if (command === '/paysupport') {
    const userId = message.from?.id;
    let recentText = '';
    if (userId) {
      const recentOrders = await db.select()
        .from(orders)
        .where(eq(orders.userId, userId))
        .orderBy(desc(orders.createdAt))
        .limit(5)
        .all();

      if (recentOrders.length) {
        recentText = '\n\nYour recent orders:\n' + recentOrders
          .map((o) => `• ${o.sku} (${o.starsAmount}★) — ${o.status}${o.chargeId ? ` [${o.chargeId}]` : ''}`)
          .join('\n');
      }
    }

    await api.sendMessage({
      chat_id: chatId,
      text: `Telegram Stars Support:\nPurchases unlock immediately in your Checkmate3D inventory. If an unlock is delayed or you need assistance with a Star transaction, reply here with your Charge ID and order details.${recentText}`,
    });
  }
}
