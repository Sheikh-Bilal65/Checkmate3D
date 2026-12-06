import { boolean, index, integer, json, real, table, text, uniqueIndex, sql } from 'sdk/db';

export const players = table('players', {
  userId: integer('user_id').primaryKey(),
  username: text('username').notNull().default(''),
  displayName: text('display_name').notNull().default(''),
  bio: text('bio').notNull().default(''),
  totalXp: integer('total_xp').notNull().default(0),
  totalRuns: integer('total_runs').notNull().default(0),
  dailyStreak: integer('daily_streak').notNull().default(0),
  lastDailyDay: text('last_daily_day').notNull().default(''),
  coins: integer('coins').notNull().default(250),
  chessElo: integer('chess_elo').notNull().default(1200),
  chessWins: integer('chess_wins').notNull().default(0),
  chessLosses: integer('chess_losses').notNull().default(0),
  chessDraws: integer('chess_draws').notNull().default(0),
  puzzlesSolved: integer('puzzles_solved').notNull().default(0),
  lastPuzzleDay: text('last_puzzle_day').notNull().default(''),
  streakShields: integer('streak_shields').notNull().default(0),
  hintsBalance: integer('hints_balance').notNull().default(1),
  equippedChessSkin: text('equipped_chess_skin').notNull().default('obsidian_volt'),
  equippedRocketSkin: text('equipped_rocket_skin').notNull().default('solar_carbon'),
  equippedFrame: text('equipped_frame').notNull().default('standard'),
  unlockedItems: json('unlocked_items').default(['obsidian_volt', 'solar_carbon', 'standard']),
  referredBy: integer('referred_by').notNull().default(0),
  referralRewarded: boolean('referral_rewarded').notNull().default(false),
  referralRewardsToday: integer('referral_rewards_today').notNull().default(0),
  referralRewardDay: text('referral_reward_day').notNull().default(''),
  lastRefillDay: text('last_refill_day').notNull().default(''),
  aiRewardsToday: integer('ai_rewards_today').notNull().default(0),
  aiRewardDay: text('ai_reward_day').notNull().default(''),
  bestSequenceScore: integer('best_sequence_score').notNull().default(0),
  bestPulseMs: integer('best_pulse_ms').notNull().default(0),
  bestPuzzleRush: integer('best_puzzle_rush').notNull().default(0),
  chessStage: integer('chess_stage').notNull().default(1),
  orbitStage: integer('orbit_stage').notNull().default(1),
  minesStage: integer('mines_stage').notNull().default(1),
  pulseStage: integer('pulse_stage').notNull().default(1),
  variantsWon: integer('variants_won').notNull().default(0),
  coachUnlocked: boolean('coach_unlocked').notNull().default(false),
  defeatedBots: json('defeated_bots').default([]),
  claimedMissions: json('claimed_missions').default([]),
  questStats: json('quest_stats').default({}),
  starsSpent: integer('stars_spent').notNull().default(0),
  // P1 seasons / prestige / tournaments (added by fix/p1).
  seasonXp: integer('season_xp').notNull().default(0),
  seasonXpSeason: text('season_xp_season').notNull().default(''),
  seasonPassSeason: text('season_pass_season').notNull().default(''),
  prestige: integer('prestige').notNull().default(0),
  tournamentWins: integer('tournament_wins').notNull().default(0),
}, (t) => ({
  eloIdx: index('idx_players_elo').on(t.chessElo),
  xpIdx: index('idx_players_xp').on(t.totalXp),
  coinsIdx: index('idx_players_coins').on(t.coins),
  seqIdx: index('idx_players_seq').on(t.bestSequenceScore),
}));

export const orders = table('orders', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  orderId: text('order_id').notNull().unique(),
  userId: integer('user_id').notNull(),
  sku: text('sku').notNull(),
  starsAmount: integer('stars_amount').notNull(),
  status: text('status').notNull().default('pending'),
  chargeId: text('charge_id'),
  createdAt: integer('created_at').notNull(),
  paidAt: integer('paid_at').notNull().default(0),
}, (t) => ({
  userIdx: index('idx_orders_user').on(t.userId, t.createdAt),
  chargeUidx: uniqueIndex('uidx_orders_charge').on(t.chargeId).where(sql`charge_id IS NOT NULL`),
}));

export const chessMatches = table('chess_matches', {
  matchId: text('match_id').primaryKey(),
  whiteId: integer('white_id').notNull(),
  blackId: integer('black_id').notNull().default(0),
  whiteName: text('white_name').notNull().default('White'),
  blackName: text('black_name').notNull().default('Open Seat'),
  variant: text('variant').notNull().default('standard'),
  initialFen: text('initial_fen').notNull().default(''),
  fen: text('fen').notNull(),
  moves: json('moves').notNull(),
  turn: text('turn').notNull().default('w'),
  whiteChecks: integer('white_checks').notNull().default(0),
  blackChecks: integer('black_checks').notNull().default(0),
  status: text('status').notNull().default('waiting'),
  winner: text('winner').notNull().default(''),
  endReason: text('end_reason').notNull().default(''),
  // P1 rematch: offer state lives on the finished match. rematchOfferBy is
  // the userId that offered, rematchOfferAt is ms epoch; an offer is valid
  // for 60s. rematchOf links a match created by accepting a rematch.
  rematchOfferBy: integer('rematch_offer_by').notNull().default(0),
  rematchOfferAt: integer('rematch_offer_at').notNull().default(0),
  rematchOf: text('rematch_of').notNull().default(''),
  timeControlSec: integer('time_control_sec').notNull().default(300),
  incrementSec: integer('increment_sec').notNull().default(2),
  whiteTimeMs: integer('white_time_ms').notNull().default(300000),
  blackTimeMs: integer('black_time_ms').notNull().default(300000),
  lastMoveAt: integer('last_move_at').notNull().default(0),
  version: integer('version').notNull().default(0),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  whiteIdx: index('idx_matches_white').on(t.whiteId, t.status),
  blackIdx: index('idx_matches_black').on(t.blackId, t.status),
}));

export const orbitRounds = table('orbit_rounds', {
  roundId: text('round_id').primaryKey(),
  userId: integer('user_id').notNull(),
  wager: integer('wager').notNull(),
  serverSeed: text('server_seed').notNull(),
  serverSeedHash: text('server_seed_hash').notNull(),
  clientSeed: text('client_seed').notNull(),
  nonce: integer('nonce').notNull(),
  crashMultiplier: real('crash_multiplier').notNull(),
  cashedOutMultiplier: real('cashed_out_multiplier').notNull().default(0),
  payout: integer('payout').notNull().default(0),
  status: text('status').notNull().default('committed'),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userCreatedIdx: index('idx_orbit_user').on(t.userId, t.createdAt),
}));

export const minesGames = table('mines_games', {
  gameId: text('game_id').primaryKey(),
  userId: integer('user_id').notNull(),
  wager: integer('wager').notNull(),
  mineCount: integer('mine_count').notNull(),
  minePositions: json('mine_positions').notNull(),
  revealedTiles: json('revealed_tiles').notNull(),
  serverSeed: text('server_seed').notNull(),
  serverSeedHash: text('server_seed_hash').notNull(),
  clientSeed: text('client_seed').notNull(),
  status: text('status').notNull().default('active'),
  payout: integer('payout').notNull().default(0),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userActiveIdx: index('idx_mines_user').on(t.userId, t.status),
}));

export const sequenceRuns = table('sequence_runs', {
  runId: text('run_id').primaryKey(),
  userId: integer('user_id').notNull(),
  seed: text('seed').notNull(),
  sequence: json('sequence').notNull(),
  status: text('status').notNull().default('active'),
  score: integer('score').notNull().default(0),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userIdx: index('idx_seq_user').on(t.userId, t.createdAt),
}));

export const arcadeDuels = table('arcade_duels', {
  duelId: text('duel_id').primaryKey(),
  gameType: text('game_type').notNull(), // 'mines' | 'orbit' | 'pulse'
  seed: text('seed').notNull(),
  serverSeedHash: text('server_seed_hash').notNull(),
  configJson: json('config_json').notNull(),
  creatorId: integer('creator_id').notNull(),
  creatorName: text('creator_name').notNull(),
  challengerId: integer('challenger_id').notNull().default(0),
  challengerName: text('challenger_name').notNull().default('Open Seat'),
  wager: integer('wager').notNull().default(50),
  creatorScore: real('creator_score').notNull().default(-1),
  challengerScore: real('challenger_score').notNull().default(-1),
  winnerId: integer('winner_id').notNull().default(0),
  status: text('status').notNull().default('waiting'), // 'waiting' | 'active' | 'finished'
  version: integer('version').notNull().default(0),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  statusIdx: index('idx_duels_status').on(t.gameType, t.status),
  creatorIdx: index('idx_duels_creator').on(t.creatorId, t.createdAt),
}));

export const botMeta = table('bot_meta', {
  key: text('key').primaryKey(),
  value: text('value').notNull().default(''),
});

// Idempotency / anti-double-claim ledger. One row per (user, rewardKey);
// inserts use onConflictDoNothing and the affected-row count decides payment.
export const rewardLedger = table('reward_ledger', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull(),
  rewardKey: text('reward_key').notNull(),
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userKeyUidx: uniqueIndex('uidx_reward_ledger_user_key').on(t.userId, t.rewardKey),
}));

export const aiGames = table('ai_games', {
  sessionId: text('session_id').primaryKey(),
  userId: integer('user_id').notNull(),
  botId: text('bot_id').notNull(),
  variant: text('variant').notNull().default('standard'),
  startFen: text('start_fen').notNull(),
  fen: text('fen').notNull(),
  moves: json('moves').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'finished'
  outcome: text('outcome').notNull().default(''), // '' | 'win' | 'loss' | 'draw' (human perspective)
  createdAt: integer('created_at').notNull(),
  rewarded: boolean('rewarded').notNull().default(false),
}, (t) => ({
  userIdx: index('idx_ai_games_user').on(t.userId, t.createdAt),
}));

export const puzzleSessions = table('puzzle_sessions', {
  sessionId: text('session_id').primaryKey(),
  userId: integer('user_id').notNull(),
  puzzleId: text('puzzle_id').notNull(),
  fen: text('fen').notNull(),
  solutionUci: json('solution_uci').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'completed'
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userIdx: index('idx_puzzle_sessions_user').on(t.userId, t.createdAt),
}));

export const rushSessions = table('rush_sessions', {
  sessionId: text('session_id').primaryKey(),
  userId: integer('user_id').notNull(),
  puzzleIds: json('puzzle_ids').notNull(),
  index: integer('index').notNull().default(0),
  score: integer('score').notNull().default(0),
  status: text('status').notNull().default('active'), // 'active' | 'completed'
  createdAt: integer('created_at').notNull(),
  day: text('day').notNull().default(''),
}, (t) => ({
  userIdx: index('idx_rush_sessions_user').on(t.userId, t.createdAt),
}));

export const pulseChallenges = table('pulse_challenges', {
  challengeId: text('challenge_id').primaryKey(),
  userId: integer('user_id').notNull(),
  kind: text('kind').notNull(), // 'trap' | 'sprint'
  schedule: json('schedule').notNull(),
  issuedAt: integer('issued_at').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'completed'
  createdAt: integer('created_at').notNull(),
}, (t) => ({
  userIdx: index('idx_pulse_challenges_user').on(t.userId, t.createdAt),
}));

export const rateLimits = table('rate_limits', {
  key: text('key').primaryKey(),
  count: integer('count').notNull().default(0),
  windowStart: integer('window_start').notNull().default(0),
});

// P1 weekly tournaments: one row per UTC week (Mon 00:00 – next Mon 00:00).
export const tournaments = table('tournaments', {
  tournamentId: text('tournament_id').primaryKey(),
  weekId: text('week_id').notNull().unique(),
  startsAt: integer('starts_at').notNull(),
  endsAt: integer('ends_at').notNull(),
  status: text('status').notNull().default('active'), // 'active' | 'ended'
  createdAt: integer('created_at').notNull(),
});

// One entry per (tournament, player). Points are updated ONLY from
// server-settled PvP results (see lib/tournaments.js recordTournamentResult)
// — never from a client-supplied score.
export const tournamentEntries = table('tournament_entries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tournamentId: text('tournament_id').notNull(),
  userId: integer('user_id').notNull(),
  points: integer('points').notNull().default(0),
  wins: integer('wins').notNull().default(0),
  draws: integer('draws').notNull().default(0),
  losses: integer('losses').notNull().default(0),
  registeredAt: integer('registered_at').notNull(),
}, (t) => ({
  tourneyUserUidx: uniqueIndex('uidx_tourney_entry').on(t.tournamentId, t.userId),
  pointsIdx: index('idx_tourney_points').on(t.tournamentId, t.points),
}));
