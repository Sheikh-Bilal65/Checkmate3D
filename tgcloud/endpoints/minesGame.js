import { db, EndpointError } from 'sdk';
import { and, eq, gte, sql } from 'sdk/db';
import { minesGames, players } from '../schema.js';
import { computeMinesMultiplier, deriveMinePositions, randomHex, sha256Hex } from '../lib/fairness.js';
import { VAULT_FLOORS } from '../lib/progression.js';
import { awardSeasonXp } from '../lib/seasons.js';
import {
  computeLevel,
  extractDisplayName,
  getOrCreatePlayer,
  grantRankUnlocksIfEligible,
  publicProfile,
  telegramUserId,
} from '../lib/profile.js';

const GAME_EXPIRY_SEC = 24 * 60 * 60;

// An active board older than 24h expires: wager refunded once, payout 0.
// The status transition (WHERE status='active') picks a single winner, so
// only the caller that flipped the row refunds.
async function expireStaleMinesGame(game) {
  if (!game || game.status !== 'active') return false;
  if (Math.floor(Date.now() / 1000) - Number(game.createdAt || 0) <= GAME_EXPIRY_SEC) return false;
  const expired = await db.update(minesGames)
    .set({ status: 'expired', payout: 0 })
    .where(and(eq(minesGames.gameId, game.gameId), eq(minesGames.status, 'active')))
    .returning()
    .run();
  if (!expired.rows?.length) return true; // closed concurrently; no longer active either way
  await db.update(players)
    .set({ coins: sql`${players.coins} + ${game.wager}` })
    .where(eq(players.userId, game.userId))
    .run();
  return true;
}

function applyMinesStageReward(playerRow, mineCount, safeRevealed, wager) {
  const currentStage = Number(playerRow.minesStage || 1);
  const floor = VAULT_FLOORS.find((f) => f.stage === currentStage);
  // P1: a floor clears by revealing `minSafe` safe gems on a board with AT
  // MOST `maxMines` mines (minMines is kept as 0 for backwards compat).
  // More safe reveals is a decision skill; a high mine count is no longer
  // a lottery gate.
  if (floor && mineCount <= Number(floor.maxMines ?? floor.minMines ?? 99) && safeRevealed >= floor.minSafe && wager >= floor.minWager) {
    return {
      stageCleared: true,
      clearedStageNumber: currentStage,
      nextStage: Math.min(VAULT_FLOORS.length + 1, currentStage + 1),
      bonusCoins: floor.coins,
      bonusXp: floor.xp,
      bonusShields: floor.grantShields || 0,
      bonusHints: floor.grantHints || 0,
    };
  }
  return { stageCleared: false, clearedStageNumber: 0, nextStage: currentStage, bonusCoins: 0, bonusXp: 0, bonusShields: 0, bonusHints: 0 };
}

export default async function (input, ctx) {
  const userId = telegramUserId(ctx);
  const player = await getOrCreatePlayer(userId, extractDisplayName(ctx?.initData?.user));
  const action = typeof input?.action === 'string' ? input.action : '';

  if (action === 'active') {
    const active = await db.select()
      .from(minesGames)
      .where(and(eq(minesGames.userId, userId), eq(minesGames.status, 'active')))
      .get();

    if (!active) return { game: null };
    if (await expireStaleMinesGame(active)) return { game: null, expired: true };
    const revealed = Array.isArray(active.revealedTiles) ? active.revealedTiles : [];
    const mult = computeMinesMultiplier(revealed.length, active.mineCount);
    return {
      game: {
        gameId: active.gameId,
        wager: active.wager,
        mineCount: active.mineCount,
        revealedTiles: revealed,
        serverSeedHash: active.serverSeedHash,
        clientSeed: active.clientSeed,
        multiplier: mult,
        potentialPayout: Math.round(active.wager * mult),
      },
    };
  }

  if (action === 'start') {
    const existingActive = await db.select()
      .from(minesGames)
      .where(and(eq(minesGames.userId, userId), eq(minesGames.status, 'active')))
      .get();
    if (existingActive) {
      throw new EndpointError('Finish or cash out your current Minefield board first.', { code: 'GAME_ACTIVE' });
    }

    const wager = Number.parseInt(String(input?.wager ?? 0), 10);
    if (!Number.isSafeInteger(wager) || wager < 25 || wager > 25000) {
      throw new EndpointError('Wager must be between 25 and 25,000 Coins.', { code: 'INVALID_WAGER' });
    }

    const mineCount = Number.parseInt(String(input?.mineCount ?? 5), 10);
    if (![3, 5, 7, 9, 11].includes(mineCount)) {
      throw new EndpointError('Mine count must be 3, 5, 7, 9, or 11.', { code: 'INVALID_MINES' });
    }
    const level = computeLevel(player.totalXp);
    if (mineCount >= 9 && level < 4 && !player.coachUnlocked) {
      throw new EndpointError('9+ Mine Quantum Vaults unlock at Level 4 or Grandmaster Pass.', { code: 'LEVEL_LOCKED' });
    }

    const clientSeedRaw = typeof input?.clientSeed === 'string' ? input.clientSeed.trim() : '';
    const clientSeed = (clientSeedRaw || `mines_${randomHex(4)}`).slice(0, 48);

    const deducted = await db.update(players)
      .set({ coins: sql`${players.coins} - ${wager}` })
      .where(and(eq(players.userId, userId), gte(players.coins, wager)))
      .returning()
      .run();

    if (!deducted.rows?.length) {
      throw new EndpointError('Insufficient Arcade Coins.', { code: 'NO_COINS' });
    }

    const gameId = `min_${Date.now()}_${randomHex(5)}`;
    const serverSeed = randomHex(32);
    const serverSeedHash = await sha256Hex(serverSeed);
    const minePositions = await deriveMinePositions(serverSeed, clientSeed, mineCount);

    await db.insert(minesGames)
      .values({
        gameId,
        userId,
        wager,
        mineCount,
        minePositions,
        revealedTiles: [],
        serverSeed,
        serverSeedHash,
        clientSeed,
        status: 'active',
        payout: 0,
        createdAt: Math.floor(Date.now() / 1000),
      })
      .run();

    return {
      gameId,
      wager,
      mineCount,
      serverSeedHash,
      clientSeed,
      revealedTiles: [],
      profile: publicProfile(deducted.rows[0]),
    };
  }

  if (action === 'reveal') {
    const gameId = typeof input?.gameId === 'string' ? input.gameId.trim() : '';
    const tile = Number.parseInt(String(input?.tile ?? -1), 10);
    if (!Number.isInteger(tile) || tile < 0 || tile >= 25) {
      throw new EndpointError('Invalid tile index.');
    }

    const game = await db.select()
      .from(minesGames)
      .where(and(eq(minesGames.gameId, gameId), eq(minesGames.userId, userId)))
      .get();

    if (!game || game.status !== 'active') {
      throw new EndpointError('No active Minefield game found.', { code: 'NOT_ACTIVE' });
    }
    if (await expireStaleMinesGame(game)) {
      throw new EndpointError('Minefield game expired after 24h. Wager refunded.', { code: 'GAME_EXPIRED' });
    }

    const mines = Array.isArray(game.minePositions) ? game.minePositions : [];
    const revealed = Array.isArray(game.revealedTiles) ? game.revealedTiles : [];
    if (revealed.includes(tile)) throw new EndpointError('Tile already revealed.');

    if (mines.includes(tile)) {
      const busted = await db.update(minesGames)
        .set({ status: 'busted', payout: 0 })
        .where(and(eq(minesGames.gameId, gameId), eq(minesGames.status, 'active')))
        .returning()
        .run();
      if (!busted.rows?.length) throw new EndpointError('Game already closed.', { code: 'CONFLICT' });

      return {
        hitMine: true,
        tile,
        revealedTiles: revealed,
        minePositions: mines,
        serverSeed: game.serverSeed,
        serverSeedHash: game.serverSeedHash,
        clientSeed: game.clientSeed,
        payout: 0,
        xpGain: 0,
        profile: publicProfile(player),
      };
    }

    const nextRevealed = [...revealed, tile];
    const mult = computeMinesMultiplier(nextRevealed.length, game.mineCount);
    const potentialPayout = Math.round(game.wager * mult);
    const allSafeCleared = nextRevealed.length >= 25 - game.mineCount;

    if (allSafeCleared) {
      const stageReward = applyMinesStageReward(player, game.mineCount, nextRevealed.length, game.wager);
      const totalPayout = potentialPayout + stageReward.bonusCoins;
      const xpGain = 30 + stageReward.bonusXp;

      const cleared = await db.update(minesGames)
        .set({ revealedTiles: nextRevealed, status: 'cashed_out', payout: totalPayout })
        .where(and(eq(minesGames.gameId, gameId), eq(minesGames.status, 'active')))
        .returning()
        .run();
      if (!cleared.rows?.length) throw new EndpointError('Game already closed.', { code: 'CONFLICT' });

      const updatedPlayer = await db.update(players)
        .set({
          coins: sql`${players.coins} + ${totalPayout}`,
          totalXp: sql`${players.totalXp} + ${xpGain}`,
          minesStage: stageReward.nextStage,
          streakShields: sql`${players.streakShields} + ${stageReward.bonusShields}`,
          hintsBalance: sql`${players.hintsBalance} + ${stageReward.bonusHints}`,
        })
        .where(eq(players.userId, userId))
        .returning()
        .run();

      await awardSeasonXp(userId, xpGain);
      const finalPlayer = await grantRankUnlocksIfEligible(updatedPlayer.rows?.[0] || player);
      return {
        hitMine: false,
        clearedBoard: true,
        tile,
        revealedTiles: nextRevealed,
        multiplier: mult,
        payout: totalPayout,
        xpGain,
        stageCleared: stageReward.stageCleared,
        clearedStageNumber: stageReward.clearedStageNumber,
        minePositions: mines,
        serverSeed: game.serverSeed,
        serverSeedHash: game.serverSeedHash,
        clientSeed: game.clientSeed,
        profile: publicProfile(finalPlayer),
      };
    }

    const saved = await db.update(minesGames)
      .set({ revealedTiles: nextRevealed })
      .where(and(eq(minesGames.gameId, gameId), eq(minesGames.status, 'active')))
      .returning()
      .run();
    if (!saved.rows?.length) throw new EndpointError('Game already closed.', { code: 'CONFLICT' });

    return {
      hitMine: false,
      clearedBoard: false,
      tile,
      revealedTiles: nextRevealed,
      multiplier: mult,
      potentialPayout,
    };
  }

  if (action === 'cashout') {
    const gameId = typeof input?.gameId === 'string' ? input.gameId.trim() : '';
    const game = await db.select()
      .from(minesGames)
      .where(and(eq(minesGames.gameId, gameId), eq(minesGames.userId, userId)))
      .get();

    if (!game || game.status !== 'active') {
      throw new EndpointError('No active Minefield game to cash out.', { code: 'NOT_ACTIVE' });
    }
    if (await expireStaleMinesGame(game)) {
      throw new EndpointError('Minefield game expired after 24h. Wager refunded.', { code: 'GAME_EXPIRED' });
    }

    const revealed = Array.isArray(game.revealedTiles) ? game.revealedTiles : [];
    if (revealed.length === 0) {
      throw new EndpointError('Reveal at least 1 safe crystal before cashing out.', { code: 'NEED_ONE_TILE' });
    }

    const mult = computeMinesMultiplier(revealed.length, game.mineCount);
    const stageReward = applyMinesStageReward(player, game.mineCount, revealed.length, game.wager);
    const payout = Math.round(game.wager * mult) + stageReward.bonusCoins;
    // Prevent 1-click XP farming: require at least 2 revealed safe gems
    const baseXp = (revealed.length >= 2 ? Math.min(20, revealed.length * 3) : 0) + stageReward.bonusXp;
    const xpGain = baseXp;

    const cashed = await db.update(minesGames)
      .set({ status: 'cashed_out', payout })
      .where(and(eq(minesGames.gameId, gameId), eq(minesGames.status, 'active')))
      .returning()
      .run();

    if (!cashed.rows?.length) throw new EndpointError('Game already closed.');

    const updatedPlayer = await db.update(players)
      .set({
        coins: sql`${players.coins} + ${payout}`,
        totalXp: sql`${players.totalXp} + ${xpGain}`,
        minesStage: stageReward.nextStage,
        streakShields: sql`${players.streakShields} + ${stageReward.bonusShields}`,
        hintsBalance: sql`${players.hintsBalance} + ${stageReward.bonusHints}`,
      })
      .where(eq(players.userId, userId))
      .returning()
      .run();

    await awardSeasonXp(userId, xpGain);
    const finalPlayer = await grantRankUnlocksIfEligible(updatedPlayer.rows?.[0] || player);
    return {
      cashedOut: true,
      payout,
      xpGain,
      multiplier: mult,
      stageCleared: stageReward.stageCleared,
      clearedStageNumber: stageReward.clearedStageNumber,
      minePositions: game.minePositions,
      serverSeed: game.serverSeed,
      serverSeedHash: game.serverSeedHash,
      clientSeed: game.clientSeed,
      profile: publicProfile(finalPlayer),
    };
  }

  throw new EndpointError('Unknown Minefield action.', { code: 'BAD_ACTION' });
}
