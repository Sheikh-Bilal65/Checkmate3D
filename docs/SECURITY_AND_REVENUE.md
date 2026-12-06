# Security and revenue — Checkmate3D (Telegram Mini App)

## What is server-enforced

- **Identity:** Telegram `initData` is verified server-side with the Bot API
  HMAC scheme (`tgcloud/lib/telegramAuth.js`: secret = HMAC-SHA256
  ("WebAppData", bot token), `auth_date` < 24h). Where tgcloud supplies no
  raw initData string, the code accepts only a platform-marked-verified
  parsed object; otherwise `telegramUserId()` falls back to trusting the
  platform-provided parsed id — that fallback is documented in
  `tgcloud/lib/profile.js` and must be removed once tgcloud exposes raw
  initData. Referrals use ONLY the verified `start_param` (never a
  client-supplied one), and referral rewards pay only after the referred
  player reaches Level 2 (120 XP), capped at 5 paid referrals per day.
- **Chess PvP:** every move is validated server-side against the stored
  FEN (`validateAndApplyMove`); settlement is a single guarded
  status flip (`status='active'` + version) in `applyPvpMatchResult`, so
  a timeout, resignation and game-over move racing each other pay out at
  most once. Entry is 25 Arcade Coins per player; winner +120, loser +15,
  draw +45 (net of stake). quickMatch only joins seats within ±200 Elo.
  At most 3 rewarded games per opponent per UTC day (4th+ pays Elo only).
- **Chess AI / puzzles / rush:** the client engine only proposes moves.
  Every half-move passes through a server session and is validated for
  legality; rewards are computed by replaying the server-stored transcript,
  never from a client-claimed outcome. Puzzle solutions never leave the
  server. Rewards are ledger-gated (one payment per session / per day).
- **Mines / Orbit / Pulse / duels:** seeds and configs are committed
  server-side before play; scores are recorded only from server state, and
  duel settlement is a guarded status flip with stake refunds on expiry.
- **Daily / missions / shop (coins):** daily claims and mission claims are
  guarded by conditional updates and the `rewardLedger` unique
  (userId, rewardKey) row — one payment per key, ever. Coin purchases use a
  guarded deduction (`coins >= price`) plus a ledger row per item, with a
  refund on a lost race.
- **Rate limits:** per-user buckets (`tgcloud/lib/rateLimit.js`),
  fail-open by design — a limiter failure never takes the app down.

## Telegram Stars payments

- Invoices are created server-side from the catalog price
  (`createStarInvoice`); the payload is `{ orderId, sku, userId }`.
- Pre-checkout rejects: wrong currency (must be `XTR`), amount != catalog
  stars, order missing / already paid, order not owned by the payer,
  order sku != payload sku, order older than 1h.
- Fulfilment (`tgcloud/lib/orders.js`) loads the pending order first and
  rejects unless user, sku and amount all match and the order is < 1h old;
  it marks the order paid with one guarded `UPDATE ... WHERE status !=
  'paid' RETURNING` and credits only if that returns 1 row. Charge IDs
  are idempotent via the unique charge index. There is NO direct-insert
  fallback: a payment with no pending order grants nothing.
- `/paysupport` lists recent orders; support resolves failures from the
  Telegram payment charge ID. Test payments in Telegram's test
  environment first.

## What is NOT sold

- **No paid XP.** XP Surge was removed from the catalog; XP is earned
  only by playing. **VIP (Grandmaster Crown) is cosmetic-only:** a
  profile frame and leaderboard flair, no XP bonus, no gameplay advantage.
- **No real-money wagering, no cash prizes.** Arcade Coins and XP have
  zero cash value, cannot be withdrawn, transferred, or exchanged for
  money. PvP / duel stakes are virtual Arcade Coins only.
- **No crypto, no on-chain anything.** There is no wallet,
  no deposit, and no prize payout anywhere in the app.

## Revenue that fits

1. **Telegram Stars cosmetics** (the shipped shop): chess/rocket skins,
   frames, Coach Pass, Streak Shields, Hint Packs. Paying and free players
   have identical timing, XP rates and scores.
2. **Limited cosmetic seasons:** new visual sets on a schedule, previewed
   before purchase — repeat purchases without pay-to-win.
3. **Creator affiliates** (after the store exists): Telegram's Stars
   affiliate program, commission set only after checking margins.
4. **Bot/channel ad revenue share / clearly labeled sponsorships:** verify
   eligibility in Telegram first; keep sponsor content separate from
   scores and disclose it.

## Limits of these checks

No software can be guaranteed unhackable. The sdk has no transactions, so
atomicity rests on conditional updates + the reward ledger (see the
comments in `tgcloud/lib/profile.js` and the endpoints). These checks
reduce specific attack paths; they do not replace production monitoring,
dependency updates, or an independent audit. Before accepting Stars, run
the checklist in `docs/DEPLOY_CHECKLIST.md` end to end.
