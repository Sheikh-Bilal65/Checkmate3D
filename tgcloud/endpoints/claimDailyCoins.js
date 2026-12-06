import { db, EndpointError } from 'sdk';
import { and, eq, lt, ne, sql } from 'sdk/db';
import { players } from '../schema.js';
import {
  extractDisplayName,
  getOrCreatePlayer,
  publicProfile,
  telegramUserId,
  utcDay,
} from '../lib/profile.js';

const DAILY_COIN_GRANT = 120;
const REFILL_THRESHOLD = 150;

export default async function (_input, ctx) {
  const userId = telegramUserId(ctx);
  const existing = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  if (!existing) throw new EndpointError('Could not load your profile.');

  if (existing.coins >= REFILL_THRESHOLD) {
    throw new EndpointError(
      `Free emergency refill is only available when your balance is under ${REFILL_THRESHOLD} Coins.`,
      { code: 'BALANCE_ABOVE_THRESHOLD' }
    );
  }

  const today = utcDay();
  const update = await db.update(players)
    .set({
      coins: sql`${players.coins} + ${DAILY_COIN_GRANT}`,
      lastRefillDay: today,
    })
    .where(and(eq(players.userId, userId), ne(players.lastRefillDay, today), lt(players.coins, REFILL_THRESHOLD)))
    .returning()
    .run();

  const row = update.rows?.[0] ?? await getOrCreatePlayer(userId);
  return {
    profile: publicProfile(row, today),
    granted: update.rowsAffected > 0 ? DAILY_COIN_GRANT : 0,
    alreadyClaimed: update.rowsAffected === 0,
  };
}
