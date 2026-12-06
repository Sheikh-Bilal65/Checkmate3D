// P1 weekly chess tournaments.
//
// - One tournament per UTC week (Mon 00:00 – next Mon 00:00). Free entry,
//   no Stars, no cash prizes — prizes are cosmetic items + coins only.
// - Points come ONLY from server-settled PvP results: recordTournamentResult
//   is called from applyPvpMatchResult in chessAction.js after the guarded
//   settle. Win = 3, draw = 1, loss = 0. No client-supplied score is ever
//   read. A player is auto-entered on their first settled PvP match of the
//   week; `register` is an explicit opt-in that creates the same entry.
// - Prizes are claimed after the week ends, once per tournament, via the
//   rewardLedger (`tourney_<weekId>_prize`) — see tournamentAction.js.
import { db } from 'sdk';
import { and, desc, eq, sql } from 'sdk/db';
import { players, tournamentEntries, tournaments } from '../schema.js';
import { weekIdFor, weekWindowSec } from './seasons.js';

export function currentTournamentWeek(date = new Date()) {
  const weekId = weekIdFor(date);
  const { start, end } = weekWindowSec(date);
  return { weekId, startsAt: start, endsAt: end, tournamentId: `t_${weekId}` };
}

export async function getOrCreateTournament(date = new Date()) {
  const { weekId, startsAt, endsAt, tournamentId } = currentTournamentWeek(date);
  const now = Math.floor(Date.now() / 1000);
  try {
    await db.insert(tournaments)
      .values({ tournamentId, weekId, startsAt, endsAt, status: 'active', createdAt: now })
      .onConflictDoNothing()
      .run();
  } catch {
    // Race / existing row: fall through to the read below.
  }
  const row = await db.select().from(tournaments).where(eq(tournaments.tournamentId, tournamentId)).get();
  return row || { tournamentId, weekId, startsAt, endsAt, status: 'active', createdAt: now };
}

// Rank -> prize. Cosmetic items + coins only; rank 1 also records a
// tournament win (used by the Champion achievement).
export function prizeForRank(rank) {
  if (rank === 1) return { coins: 500, itemIds: ['crown_vip'], title: 'Tournament Champion' };
  if (rank === 2) return { coins: 300, itemIds: ['imperial_marble'], title: 'Runner-Up' };
  if (rank === 3) return { coins: 200, itemIds: ['cyber_emerald'], title: '3rd Place' };
  if (rank >= 4 && rank <= 10) return { coins: 150, itemIds: [], title: `Top 10 (Rank ${rank})` };
  return null;
}

export async function registerEntry(tournamentId, userId) {
  const now = Math.floor(Date.now() / 1000);
  await db.insert(tournamentEntries)
    .values({ tournamentId, userId, points: 0, wins: 0, draws: 0, losses: 0, registeredAt: now })
    .onConflictDoNothing()
    .run();
  return db.select().from(tournamentEntries)
    .where(and(eq(tournamentEntries.tournamentId, tournamentId), eq(tournamentEntries.userId, userId)))
    .get();
}

// Best-effort: tournament points must never break a PvP settle, so callers
// wrap this in try/catch. Points are added with a guarded UPDATE; a missing
// entry is inserted first (auto-entry). A race can under-count by one —
// accepted, standings are a display, and prizes are ledger-guarded.
export async function recordTournamentResult(whiteId, blackId, winner) {
  try {
    const { tournamentId } = currentTournamentWeek();
    await getOrCreateTournament();
    const apply = async (userId, isWinner, isDraw) => {
      const points = isWinner ? 3 : isDraw ? 1 : 0;
      const updated = await db.update(tournamentEntries)
        .set({
          points: sql`${tournamentEntries.points} + ${points}`,
          wins: sql`${tournamentEntries.wins} + ${isWinner ? 1 : 0}`,
          draws: sql`${tournamentEntries.draws} + ${isDraw ? 1 : 0}`,
          losses: sql`${tournamentEntries.losses} + ${!isWinner && !isDraw ? 1 : 0}`,
        })
        .where(and(eq(tournamentEntries.tournamentId, tournamentId), eq(tournamentEntries.userId, userId)))
        .returning()
        .run();
      if (!updated.rows?.length) {
        await registerEntry(tournamentId, userId);
        await db.update(tournamentEntries)
          .set({
            points: sql`${tournamentEntries.points} + ${points}`,
            wins: sql`${tournamentEntries.wins} + ${isWinner ? 1 : 0}`,
            draws: sql`${tournamentEntries.draws} + ${isDraw ? 1 : 0}`,
            losses: sql`${tournamentEntries.losses} + ${!isWinner && !isDraw ? 1 : 0}`,
          })
          .where(and(eq(tournamentEntries.tournamentId, tournamentId), eq(tournamentEntries.userId, userId)))
          .run();
      }
    };
    const isDraw = winner === 'draw';
    await apply(whiteId, winner === 'w', isDraw);
    await apply(blackId, winner === 'b', isDraw);
  } catch {
    // Best-effort only.
  }
}

export async function getStandings(tournamentId, limit = 15) {
  const entries = await db.select()
    .from(tournamentEntries)
    .where(eq(tournamentEntries.tournamentId, tournamentId))
    .orderBy(desc(tournamentEntries.points), desc(tournamentEntries.wins))
    .limit(limit)
    .all();
  const rows = [];
  for (let i = 0; i < entries.length; i += 1) {
    const e = entries[i];
    let name = `Player ${String(e.userId).slice(-4)}`;
    let frame = 'standard';
    try {
      const p = await db.select().from(players).where(eq(players.userId, e.userId)).get();
      if (p) {
        name = p.displayName || name;
        frame = p.equippedFrame || 'standard';
      }
    } catch {
      // Keep the fallback name.
    }
    rows.push({
      rank: i + 1,
      userId: e.userId,
      displayName: name,
      equippedFrame: frame,
      points: e.points,
      wins: e.wins,
      draws: e.draws,
      losses: e.losses,
    });
  }
  return rows;
}

export async function getEntry(tournamentId, userId) {
  return db.select().from(tournamentEntries)
    .where(and(eq(tournamentEntries.tournamentId, tournamentId), eq(tournamentEntries.userId, userId)))
    .get();
}
