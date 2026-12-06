import { db } from 'sdk';
import { desc } from 'sdk/db';
import { players } from '../schema.js';
import { computeLevel, telegramUserId } from '../lib/profile.js';
import { getOrCreateTournament, getStandings } from '../lib/tournaments.js';
import { seasonInfo, topSeasonPlayers } from '../lib/seasons.js';

function sanitizeLeaderRow(row) {
  return {
    userId: row.userId,
    displayName: row.displayName || `Player ${String(row.userId).slice(-4)}`,
    chessElo: row.chessElo,
    chessWins: row.chessWins,
    totalXp: row.totalXp,
    level: computeLevel(row.totalXp),
    prestige: Number(row.prestige || 0),
    seasonXp: Number(row.seasonXp || 0),
    coins: row.coins,
    bestSequenceScore: row.bestSequenceScore,
    equippedFrame: row.equippedFrame,
  };
}

export default async function (_input, ctx) {
  const viewerId = telegramUserId(ctx);

  const [chessTop, xpTop, coinsTop, sequenceTop, seasonTop] = await Promise.all([
    db.select().from(players).orderBy(desc(players.chessElo), desc(players.chessWins)).limit(15).all(),
    db.select().from(players).orderBy(desc(players.totalXp)).limit(15).all(),
    db.select().from(players).orderBy(desc(players.coins)).limit(15).all(),
    db.select().from(players).orderBy(desc(players.bestSequenceScore), desc(players.totalXp)).limit(15).all(),
    topSeasonPlayers(15),
  ]);

  // Weekly boards: the current week's tournament standings (server-computed
  // points from settled PvP results) and the season-XP board. Both are
  // server-derived; the frontend labels them as weekly/season, not all-time.
  let tournamentTop = [];
  try {
    const tournament = await getOrCreateTournament();
    tournamentTop = await getStandings(tournament.tournamentId, 15);
  } catch {
    tournamentTop = [];
  }

  return {
    viewerId,
    chess: chessTop.map(sanitizeLeaderRow),
    xp: xpTop.map(sanitizeLeaderRow),
    coins: coinsTop.map(sanitizeLeaderRow),
    sequence: sequenceTop.map(sanitizeLeaderRow),
    weekly: {
      tournament: tournamentTop,
      season: seasonTop.map(sanitizeLeaderRow),
      weekId: seasonInfo().id,
    },
  };
}
