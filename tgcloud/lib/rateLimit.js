import { db, EndpointError } from 'sdk';
import { and, eq, sql } from 'sdk/db';
import { rateLimits } from '../schema.js';

// Per-user token bucket backed by the rate_limits table (key PK, count,
// windowStart). One row per (user, endpoint, window).
//
// Concurrency: the increment is a conditional UPDATE (key + windowStart);
// a 0-row update falls back to an INSERT ... onConflictDoNothing, then one
// retry. Two racing first-requests in a window can both insert-or-retry, so
// the count may be off by one under a race — acceptable for a limiter.
//
// Best-effort by design: ANY database error lets the request through
// (returns normally) so a rate-limit bug or outage can never take the app
// down. Rate limiting is abuse friction, not a correctness gate — the
// correctness gates (ledger claims, conditional updates) live elsewhere.
export async function checkRateLimit(userId, endpoint, { limit = 30, windowSec = 60 } = {}) {
  const key = `${Number(userId) || 0}:${String(endpoint || 'default')}`;
  const nowSec = Math.floor(Date.now() / 1000);
  const windowStart = Math.floor(nowSec / windowSec) * windowSec;
  try {
    const bumped = await db.update(rateLimits)
      .set({ count: sql`${rateLimits.count} + 1` })
      .where(and(eq(rateLimits.key, key), eq(rateLimits.windowStart, windowStart)))
      .returning()
      .run();
    if (bumped.rows?.length) {
      if (Number(bumped.rows[0].count) > limit) {
        throw new EndpointError('Too many requests. Slow down and try again shortly.', { code: 'RATE_LIMITED' });
      }
      return;
    }

    const inserted = await db.insert(rateLimits)
      .values({ key, count: 1, windowStart })
      .onConflictDoNothing()
      .run();
    if (inserted.rowsAffected > 0) return;

    // Lost an insert race (or the row exists in another window): retry once.
    const retried = await db.update(rateLimits)
      .set({ count: sql`${rateLimits.count} + 1` })
      .where(and(eq(rateLimits.key, key), eq(rateLimits.windowStart, windowStart)))
      .returning()
      .run();
    if (retried.rows?.length && Number(retried.rows[0].count) > limit) {
      throw new EndpointError('Too many requests. Slow down and try again shortly.', { code: 'RATE_LIMITED' });
    }
  } catch (err) {
    if (err instanceof EndpointError && err.code === 'RATE_LIMITED') throw err;
    // Best-effort: DB failure must not block the request.
    return;
  }
}

// Game-start spam guard: at most 5 new game/challenge sessions per minute.
export async function checkGameStartLimit(userId) {
  return checkRateLimit(userId, 'gameStart', { limit: 5, windowSec: 60 });
}
