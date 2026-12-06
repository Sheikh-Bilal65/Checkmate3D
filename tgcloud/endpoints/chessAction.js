import { api, db, EndpointError } from 'sdk';
import { and, desc, eq, gt, ne, or, sql } from 'sdk/db';
import { chessMatches, players } from '../schema.js';
import {
  CHESS_VARIANTS,
  INITIAL_FEN,
  initialFenForVariant,
  validateAndApplyMove,
} from '../lib/chessRules.js';
import { buildMiniAppDeepLink, getBotUsername } from '../lib/config.js';
import { randomHex } from '../lib/fairness.js';
import {
  applyVipXpBonus,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  normalizeJsonArray,
  publicProfile,
  telegramUserId,
  utcDay,
} from '../lib/profile.js';

const TIME_CONTROLS = {
  untimed: { sec: 0, inc: 0 },
  bullet: { sec: 60, inc: 0 },
  blitz: { sec: 180, inc: 2 },
  rapid: { sec: 600, inc: 0 },
};

function computeEloDelta(ratingA, ratingB, scoreA, k = 32) {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  return Math.round(k * (scoreA - expectedA));
}

async function applyPvpMatchResult(match, winner, endReason) {
  if (!match.whiteId || !match.blackId || match.whiteId === match.blackId) return;
  const [whitePlayer, blackPlayer] = await Promise.all([
    db.select().from(players).where(eq(players.userId, match.whiteId)).get(),
    db.select().from(players).where(eq(players.userId, match.blackId)).get(),
  ]);
  if (!whitePlayer || !blackPlayer) return;

  const whiteScore = winner === 'w' ? 1 : winner === 'b' ? 0 : 0.5;
  const deltaW = computeEloDelta(whitePlayer.chessElo, blackPlayer.chessElo, whiteScore);
  const deltaB = -deltaW;

  const whiteCoins = winner === 'w' ? 120 : winner === 'draw' ? 45 : 15;
  const blackCoins = winner === 'b' ? 120 : winner === 'draw' ? 45 : 15;
  const whiteXp = winner === 'w' ? 45 : 15;
  const blackXp = winner === 'b' ? 45 : 15;

  await Promise.all([
    db.update(players)
      .set({
        chessElo: Math.max(400, whitePlayer.chessElo + deltaW),
        chessWins: sql`${players.chessWins} + ${winner === 'w' ? 1 : 0}`,
        chessLosses: sql`${players.chessLosses} + ${winner === 'b' ? 1 : 0}`,
        chessDraws: sql`${players.chessDraws} + ${winner === 'draw' ? 1 : 0}`,
        coins: sql`${players.coins} + ${whiteCoins}`,
        totalXp: sql`${players.totalXp} + ${whiteXp}`,
      })
      .where(eq(players.userId, match.whiteId))
      .run(),
    db.update(players)
      .set({
        chessElo: Math.max(400, blackPlayer.chessElo + deltaB),
        chessWins: sql`${players.chessWins} + ${winner === 'b' ? 1 : 0}`,
        chessLosses: sql`${players.chessLosses} + ${winner === 'w' ? 1 : 0}`,
        chessDraws: sql`${players.chessDraws} + ${winner === 'draw' ? 1 : 0}`,
        coins: sql`${players.coins} + ${blackCoins}`,
        totalXp: sql`${players.totalXp} + ${blackXp}`,
      })
      .where(eq(players.userId, match.blackId))
      .run(),
  ]);

  // Best-effort game finished notice to both players
  try {
    const label =
      winner === 'draw'
        ? `Draw by ${endReason.replace(/_/g, ' ')}`
        : `${winner === 'w' ? match.whiteName : match.blackName} won by ${endReason.replace(/_/g, ' ')}`;
    await Promise.allSettled([
      api.sendMessage({ chat_id: match.whiteId, text: `Checkmate3D Chess match finished: ${label}.` }),
      api.sendMessage({ chat_id: match.blackId, text: `Checkmate3D Chess match finished: ${label}.` }),
    ]);
  } catch {
    // Non-fatal if bot chat is blocked
  }
}

async function notifyOpponentTurn(match, nextPlayerId, moverName, san) {
  if (!nextPlayerId) return;
  try {
    const botUsername = await getBotUsername();
    const deepLink = buildMiniAppDeepLink(botUsername, `chess_${match.matchId}`);
    const opts = deepLink
      ? { reply_markup: { inline_keyboard: [[{ text: 'Open Board & Reply', url: deepLink }]] } }
      : {};
    await api.sendMessage({
      chat_id: nextPlayerId,
      text: `${moverName} played ${san} in Checkmate3D Chess. It is your turn!`,
      ...opts,
    });
  } catch {
    // User may not have started the bot yet
  }
}

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const displayName = extractDisplayName(ctx?.initData?.user);
  const player = await getOrCreatePlayer(userId, displayName);
  const action = typeof input?.action === 'string' ? input.action : '';

  if (action === 'list' || action === 'lobby') {
    const [myMatches, openLobby] = await Promise.all([
      db.select()
        .from(chessMatches)
        .where(or(eq(chessMatches.whiteId, userId), eq(chessMatches.blackId, userId)))
        .orderBy(desc(chessMatches.createdAt))
        .limit(12)
        .all(),
      db.select()
        .from(chessMatches)
        .where(and(eq(chessMatches.status, 'waiting'), ne(chessMatches.whiteId, userId), eq(chessMatches.blackId, 0)))
        .orderBy(desc(chessMatches.createdAt))
        .limit(12)
        .all(),
    ]);
    return { matches: myMatches, lobby: openLobby };
  }

  if (action === 'quickMatch') {
    const tcKey = typeof input?.timeControl === 'string' && TIME_CONTROLS[input.timeControl]
      ? input.timeControl
      : 'blitz';
    const tc = TIME_CONTROLS[tcKey];
    const variant = CHESS_VARIANTS.includes(input?.variant) ? input.variant : 'standard';

    const openSeat = await db.select()
      .from(chessMatches)
      .where(
        and(
          eq(chessMatches.status, 'waiting'),
          eq(chessMatches.blackId, 0),
          ne(chessMatches.whiteId, userId),
          eq(chessMatches.variant, variant),
          eq(chessMatches.timeControlSec, tc.sec)
        )
      )
      .orderBy(desc(chessMatches.createdAt))
      .get();

    if (openSeat) {
      const now = Date.now();
      const joined = await db.update(chessMatches)
        .set({
          blackId: userId,
          blackName: player.displayName || displayName,
          status: 'active',
          lastMoveAt: now,
          version: sql`${chessMatches.version} + 1`,
        })
        .where(and(eq(chessMatches.matchId, openSeat.matchId), eq(chessMatches.blackId, 0)))
        .returning()
        .run();

      if (joined.rows?.length) {
        return { match: joined.rows[0], matched: true };
      }
    }

    const startFen = initialFenForVariant(variant);
    const matchId = `m_${randomHex(5)}`;
    const now = Date.now();
    const initialMs = tc.sec * 1000;
    const inserted = await db.insert(chessMatches)
      .values({
        matchId,
        whiteId: userId,
        blackId: 0,
        whiteName: player.displayName || displayName,
        blackName: 'Searching online…',
        variant,
        initialFen: startFen,
        fen: startFen,
        moves: [],
        turn: 'w',
        whiteChecks: 0,
        blackChecks: 0,
        status: 'waiting',
        winner: '',
        endReason: '',
        timeControlSec: tc.sec,
        incrementSec: tc.inc,
        whiteTimeMs: initialMs,
        blackTimeMs: initialMs,
        lastMoveAt: 0,
        version: 0,
        createdAt: Math.floor(now / 1000),
      })
      .returning()
      .run();

    const botUsername = await getBotUsername();
    return {
      match: inserted.rows?.[0],
      matched: false,
      inviteLink: buildMiniAppDeepLink(botUsername, `chess_${matchId}`),
    };
  }

  if (action === 'create') {
    const tcKey = typeof input?.timeControl === 'string' && TIME_CONTROLS[input.timeControl]
      ? input.timeControl
      : 'blitz';
    const tc = TIME_CONTROLS[tcKey];
    const variant = CHESS_VARIANTS.includes(input?.variant) ? input.variant : 'standard';
    const startFen = initialFenForVariant(variant);
    const matchId = `m_${randomHex(5)}`;
    const now = Date.now();
    const initialMs = tc.sec * 1000;

    const inserted = await db.insert(chessMatches)
      .values({
        matchId,
        whiteId: userId,
        blackId: 0,
        whiteName: displayName,
        blackName: 'Waiting for opponent',
        variant,
        initialFen: startFen,
        fen: startFen,
        moves: [],
        turn: 'w',
        whiteChecks: 0,
        blackChecks: 0,
        status: 'waiting',
        winner: '',
        endReason: '',
        timeControlSec: tc.sec,
        incrementSec: tc.inc,
        whiteTimeMs: initialMs,
        blackTimeMs: initialMs,
        lastMoveAt: 0,
        version: 0,
        createdAt: Math.floor(now / 1000),
      })
      .returning()
      .run();

    const botUsername = await getBotUsername();
    return {
      match: inserted.rows?.[0],
      inviteLink: buildMiniAppDeepLink(botUsername, `chess_${matchId}`),
    };
  }

  if (action === 'get' || action === 'join') {
    const matchId = typeof input?.matchId === 'string' ? input.matchId.trim() : '';
    if (!matchId) throw new EndpointError('Missing match ID.', { code: 'BAD_MATCH_ID' });

    const match = await db.select().from(chessMatches).where(eq(chessMatches.matchId, matchId)).get();
    if (!match) throw new EndpointError('Chess match not found.', { code: 'NOT_FOUND' });

    if (
      action === 'join' &&
      match.status === 'waiting' &&
      match.blackId === 0 &&
      match.whiteId !== userId
    ) {
      const now = Date.now();
      const updated = await db.update(chessMatches)
        .set({
          blackId: userId,
          blackName: displayName,
          status: 'active',
          lastMoveAt: now,
          version: sql`${chessMatches.version} + 1`,
        })
        .where(and(eq(chessMatches.matchId, matchId), eq(chessMatches.blackId, 0)))
        .returning()
        .run();

      const nextMatch = updated.rows?.[0] || match;
      try {
        await api.sendMessage({
          chat_id: match.whiteId,
          text: `${displayName} joined your Checkmate3D Chess duel!`,
        });
      } catch {
        // Ignore chat errors
      }
      return { match: nextMatch };
    }

    return { match };
  }

  if (action === 'move') {
    const matchId = typeof input?.matchId === 'string' ? input.matchId.trim() : '';
    const match = await db.select().from(chessMatches).where(eq(chessMatches.matchId, matchId)).get();
    if (!match) throw new EndpointError('Match not found.', { code: 'NOT_FOUND' });

    const canWhiteOpening = match.status === 'waiting' && match.turn === 'w' && match.moves.length === 0;
    if (match.status !== 'active' && !canWhiteOpening) {
      throw new EndpointError('This match is not active.', { code: 'MATCH_NOT_ACTIVE' });
    }

    const expectedSeatId = match.turn === 'w' ? match.whiteId : match.blackId;
    if (expectedSeatId !== userId) {
      throw new EndpointError('It is not your turn.', { code: 'NOT_YOUR_TURN' });
    }

    const now = Date.now();
    let whiteTimeMs = match.whiteTimeMs;
    let blackTimeMs = match.blackTimeMs;

    if (match.timeControlSec > 0 && match.status === 'active' && match.lastMoveAt > 0) {
      const elapsed = Math.max(0, now - match.lastMoveAt);
      if (match.turn === 'w') {
        whiteTimeMs = Math.max(0, whiteTimeMs - elapsed);
        if (whiteTimeMs === 0) {
          const timeoutRow = await db.update(chessMatches)
            .set({
              status: 'finished',
              winner: 'b',
              endReason: 'timeout',
              whiteTimeMs: 0,
              version: sql`${chessMatches.version} + 1`,
            })
            .where(and(eq(chessMatches.matchId, matchId), eq(chessMatches.version, match.version)))
            .returning()
            .run();
          const finalMatch = timeoutRow.rows?.[0] || match;
          await applyPvpMatchResult(finalMatch, 'b', 'timeout');
          return { match: finalMatch, timedOut: true };
        }
        whiteTimeMs += match.incrementSec * 1000;
      } else {
        blackTimeMs = Math.max(0, blackTimeMs - elapsed);
        if (blackTimeMs === 0) {
          const timeoutRow = await db.update(chessMatches)
            .set({
              status: 'finished',
              winner: 'w',
              endReason: 'timeout',
              blackTimeMs: 0,
              version: sql`${chessMatches.version} + 1`,
            })
            .where(and(eq(chessMatches.matchId, matchId), eq(chessMatches.version, match.version)))
            .returning()
            .run();
          const finalMatch = timeoutRow.rows?.[0] || match;
          await applyPvpMatchResult(finalMatch, 'w', 'timeout');
          return { match: finalMatch, timedOut: true };
        }
        blackTimeMs += match.incrementSec * 1000;
      }
    }

    const moves = Array.isArray(match.moves) ? match.moves : [];
    const baseFen = match.initialFen || INITIAL_FEN;
    const historyFens = [baseFen, ...moves.map((m) => m.fenAfter)];
    const matchVariant = CHESS_VARIANTS.includes(match.variant) ? match.variant : 'standard';
    const applied = validateAndApplyMove(match.fen, input?.move, historyFens, {
      variant: matchVariant,
      whiteChecks: match.whiteChecks || 0,
      blackChecks: match.blackChecks || 0,
    });
    if (!applied.ok) {
      throw new EndpointError(applied.error || 'Illegal move.', { code: 'ILLEGAL_MOVE' });
    }

    const nextMoves = [
      ...moves,
      {
        san: applied.san,
        uci: applied.uci,
        fenAfter: applied.fen,
        by: match.turn,
        at: now,
      },
    ];

    const nextStatus = applied.isGameOver ? 'finished' : match.status;
    const updated = await db.update(chessMatches)
      .set({
        fen: applied.fen,
        moves: nextMoves,
        turn: applied.turn,
        whiteChecks: applied.whiteChecks || 0,
        blackChecks: applied.blackChecks || 0,
        status: nextStatus,
        winner: applied.winner,
        endReason: applied.endReason,
        whiteTimeMs,
        blackTimeMs,
        lastMoveAt: now,
        version: sql`${chessMatches.version} + 1`,
      })
      .where(and(eq(chessMatches.matchId, matchId), eq(chessMatches.version, match.version)))
      .returning()
      .run();

    if (!updated.rows?.length) {
      throw new EndpointError('Match updated concurrently. Refreshing board.', { code: 'CONFLICT' });
    }

    const nextMatch = updated.rows[0];
    if (applied.isGameOver) {
      await applyPvpMatchResult(nextMatch, applied.winner, applied.endReason);
    } else if (nextMatch.status === 'active') {
      const oppId = nextMatch.turn === 'w' ? nextMatch.whiteId : nextMatch.blackId;
      await notifyOpponentTurn(nextMatch, oppId, displayName, applied.san);
    }

    return { match: nextMatch };
  }

  if (action === 'resign') {
    const matchId = typeof input?.matchId === 'string' ? input.matchId.trim() : '';
    const match = await db.select().from(chessMatches).where(eq(chessMatches.matchId, matchId)).get();
    if (!match) throw new EndpointError('Match not found.', { code: 'NOT_FOUND' });
    if (match.status !== 'active' && match.status !== 'waiting') {
      return { match };
    }
    if (match.whiteId !== userId && match.blackId !== userId) {
      throw new EndpointError('You are not a player in this match.', { code: 'FORBIDDEN' });
    }

    if (match.status === 'waiting') {
      const aborted = await db.update(chessMatches)
        .set({ status: 'aborted', endReason: 'aborted', version: sql`${chessMatches.version} + 1` })
        .where(eq(chessMatches.matchId, matchId))
        .returning()
        .run();
      return { match: aborted.rows?.[0] || match };
    }

    const winner = match.whiteId === userId ? 'b' : 'w';
    const finished = await db.update(chessMatches)
      .set({
        status: 'finished',
        winner,
        endReason: 'resignation',
        version: sql`${chessMatches.version} + 1`,
      })
      .where(and(eq(chessMatches.matchId, matchId), eq(chessMatches.version, match.version)))
      .returning()
      .run();

    const finalMatch = finished.rows?.[0] || match;
    await applyPvpMatchResult(finalMatch, winner, 'resignation');
    return { match: finalMatch };
  }

  if (action === 'useHint') {
    const updated = await db.update(players)
      .set({ hintsBalance: sql`${players.hintsBalance} - 1` })
      .where(and(eq(players.userId, userId), gt(players.hintsBalance, 0)))
      .returning()
      .run();

    if (!updated.rows?.length) {
      throw new EndpointError('Out of hints. Get a Hint Pack in the Stars Shop!', { code: 'NO_HINTS' });
    }
    return { profile: publicProfile(updated.rows[0]) };
  }

  if (action === 'solvePuzzle') {
    const today = utcDay();
    const isFirstDaily = player.lastPuzzleDay !== today;
    const xpGain = applyVipXpBonus(player, isFirstDaily ? 35 : 8);
    const coinGain = isFirstDaily ? 60 : 15;

    const updated = await db.update(players)
      .set({
        puzzlesSolved: sql`${players.puzzlesSolved} + 1`,
        lastPuzzleDay: today,
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        coins: sql`${players.coins} + ${coinGain}`,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    const finalRow = await grantRankUnlocksIfEligible(updated.rows?.[0] || player);
    return {
      profile: publicProfile(finalRow, today),
      xpGain,
      coinGain,
      dailyBonus: isFirstDaily,
    };
  }

  if (action === 'recordAiResult') {
    const outcome = input?.outcome;
    if (outcome !== 'win' && outcome !== 'draw' && outcome !== 'loss') {
      throw new EndpointError('Invalid AI outcome.');
    }
    const moveCount = Number.parseInt(String(input?.moveCount ?? 0), 10) || 0;
    const today = utcDay();
    const countToday = player.aiRewardDay === today ? player.aiRewardsToday : 0;
    const underCap = countToday < 8;

    // Require >= 4 half-moves unless endgame/checkmate finish so instant restarts grant nothing
    const botTierMap = {
      bot_rookie: { xp: 10, coins: 25 },
      bot_club: { xp: 18, coins: 45 },
      bot_blitz_viper: { xp: 24, coins: 65 },
      bot_tactician: { xp: 30, coins: 85 },
      bot_warden: { xp: 40, coins: 110 },
      bot_master: { xp: 52, coins: 145 },
      bot_grandmaster: { xp: 65, coins: 185 },
      bot_crown_boss: { xp: 85, coins: 240 },
    };
    const botId = typeof input?.botId === 'string' ? input.botId.slice(0, 32) : '';
    const tierReward = botTierMap[botId] || { xp: 22, coins: 55 };

    let baseXp = 0;
    let coinGain = 0;
    if (moveCount >= 4 && underCap) {
      if (outcome === 'win') {
        baseXp = tierReward.xp;
        coinGain = tierReward.coins;
      } else if (outcome === 'draw') {
        baseXp = Math.max(4, Math.floor(tierReward.xp * 0.4));
        coinGain = Math.max(10, Math.floor(tierReward.coins * 0.35));
      } else {
        baseXp = 2; // Tiny consolation XP for real games played
      }
    }

    const variant = CHESS_VARIANTS.includes(input?.variant) ? input.variant : 'standard';
    const defeatedBots = normalizeJsonArray(player.defeatedBots, []);
    let firstClearBot = false;
    let nextChessStage = Number(player.chessStage || 1);

    if (outcome === 'win' && moveCount >= 4 && botId && !defeatedBots.includes(botId)) {
      defeatedBots.push(botId);
      firstClearBot = true;
      baseXp += 35;
      coinGain += 90;
      nextChessStage = Math.max(nextChessStage, defeatedBots.length + 1);
    }

    const variantWinInc = outcome === 'win' && variant !== 'standard' ? 1 : 0;
    if (variantWinInc > 0) {
      baseXp += 18;
      coinGain += 45;
    }

    const xpGain = applyVipXpBonus(player, baseXp);

    const updated = await db.update(players)
      .set({
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        coins: sql`${players.coins} + ${coinGain}`,
        aiRewardDay: today,
        aiRewardsToday: underCap && moveCount >= 4 ? countToday + 1 : countToday,
        defeatedBots,
        chessStage: nextChessStage,
        variantsWon: sql`${players.variantsWon} + ${variantWinInc}`,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    const finalRow = await grantRankUnlocksIfEligible(updated.rows?.[0] || player);
    return {
      profile: publicProfile(finalRow, today),
      xpGain,
      coinGain,
      firstClearBot,
      capped: !underCap,
    };
  }

  if (action === 'recordPuzzleRush') {
    const score = Math.max(0, Math.min(60, Number.parseInt(String(input?.score ?? 0), 10) || 0));
    const baseXp = score >= 3 ? Math.min(90, score * 6) : score * 2;
    const xpGain = applyVipXpBonus(player, baseXp);
    const coinGain = score >= 3 ? Math.min(220, score * 14) : 0;

    const updated = await db.update(players)
      .set({
        puzzlesSolved: sql`${players.puzzlesSolved} + ${score}`,
        bestPuzzleRush: sql`MAX(${players.bestPuzzleRush}, ${score})`,
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        coins: sql`${players.coins} + ${coinGain}`,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    const finalRow = await grantRankUnlocksIfEligible(updated.rows?.[0] || player);
    return {
      profile: publicProfile(finalRow),
      xpGain,
      coinGain,
      score,
    };
  }

  throw new EndpointError('Unknown chess action.', { code: 'BAD_ACTION' });
}
