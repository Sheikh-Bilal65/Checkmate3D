# Checkmate3D — Growth Plan

Status: **not live on Telegram yet.** P0 anti-cheat, P1 seasons/tournaments/
matchmaking, and P1 chess strength/graphics are built on branches
(`fix/p0-anti-cheat-deploy-shop`, `fix/p1-seasons-tournaments-matchmaking`,
`fix/p1-chess-graphics`), not merged to `main`, not deployed. No users,
revenue, or retention data exists yet. Everything below is a plan to
validate, not a claim of results.

## 1. Positioning

**One sentence:** The 3D chess + skill-arcade game you open in Telegram in
two taps and play with a friend — no install, no account, no waiting room.

**For:** Telegram users who play casual chess, friends challenging each
other, and arcade players who want a 5-minute game, not a 60-minute match.
**Not for:** serious classical players who want Stockfish analysis, opening
databases, lessons, and a 2500+ rated pool. Do not chase them first.

| | Checkmate3D | Chess.com / Lichess |
|---|---|---|
| Open | Tap a bot link, in Telegram | Install app / account |
| Look | 3D Staunton board, skins, arcade | 2D-first, classical |
| Social | Duels, rematch, friend challenge, tournaments | Clubs, lessons, huge pool |
| Games | Chess + Orbit, Vault, Pulse in one app | Chess only (mostly) |
| Pay | Stars cosmetics, Season Pass | Subscription / lessons |

Winnable niche: Telegram, instant, social, 3D, short sessions, chess +
arcade together. Head-on classical chess cannot be beaten — do not try.

## 2. Product readiness gate — no growth spend until all are true

- [ ] P0 + both P1 branches reviewed, merged to `main`
- [ ] `npm run telegram:deploy` run (build + `tgcloud push` + `tgcloud migrate`)
- [ ] `MINI_APP_URL` in `tgcloud/lib/config.js`: ____ (real URL from push)
- [ ] BotFather: Main Mini App URL, Menu Button, commands
  `/play /chess /shop /terms /privacy /paysupport` set
- [ ] Bot username: ____ ; `TELEGRAM_BOT_TOKEN` set in tgcloud env: ____
- [ ] Stars test purchase — charge ID: ____ ; fulfilment confirmed
- [ ] Smoke tests in `docs/DEPLOY_CHECKLIST.md` all pass
- [ ] Analytics + error monitoring added (see §6 — none exists yet)
- [ ] Season 1 live: 2026-12-07 → 2027-01-18 UTC, 30 tiers, pass 199 Stars

## 3. Viral / retention loops — what exists, what does not

| Loop | Trigger | Reward | Friction | Status |
|---|---|---|---|---|
| Referral | Share link `?startapp=ref_<id>` | +100 coins / +40 XP both sides, only after friend reaches Lv 2, max 5/day | Friend must install/open + play to Lv 2 | Built |
| Friend challenge | `challenge_<matchId>` link | A live game with a friend | Needs a friend who opens Telegram | Built |
| Rematch | Finished PvP, 60s offer | Immediate second game, colours swapped | 25-coin stake each | Built (P1) |
| Weekly tournament | Mon–Sun UTC, free entry | Win 3 / draw 1 pts; top 10 cosmetic prizes | Must play rated PvP that week | Built (P1) |
| Season S1 | Play anything, earn season XP | 30 tiers, premium track 199 Stars | 6-week window | Built (P1) |
| Daily/weekly missions | New UTC day/week | 20–100 XP, 50–300 coins | Must return daily | Built (P1) |
| Prestige | Lv 10 (5,500 XP) | Badge, reset to Lv 1, keep items/Elo | Long grind | Built (P1) |
| Streaks | Daily claim +120 coins | Streak shields protect a missed day | Must claim daily | Built |
| Shareable game-result card | Win a PvP / tournament | Social proof, brings a friend back | — | **NOT built — build first** |
| FTUE / guided first win | First open | First mission + first skin | — | **NOT built — build first** |
| Clubs / friends list | — | Belonging, regular opponents | — | **NOT built — later** |

## 4. Launch plan in phases

**Phase 0 — Soft launch (Week 1).** 50–100 players only: Bilal's friends
+ one Telegram group he already belongs to. Goal is not users, it is
finding where onboarding breaks. Watch the first 10 opens live, fix the
top 3 friction points, do not invite anyone else until activation works.

**Phase 1 — Telegram-first (Weeks 2–4).** Post the bot in 3–5 Telegram
chess / gaming groups (ask mods first, no spam), list it in the Mini App
directory if eligible, and post one short clip per week: a 3D board
brilliant move, a Pulse sprint, an Orbit cashout. Success = 20+ organic
joins/week from links, not from Bilal posting.

**Phase 2 — Events (Weeks 5–8).** Run the weekly tournament as an event:
announce it Monday, post standings Friday, crown the winner Sunday in
the group. Run one referral contest tied to Season 1 ending
2027-01-18. Success = tournament entries grow week over week without
Bilal re-inviting the same people.

**Phase 3 — Paid / creators (only after Phase 2 retention is proven).**
One small creator / streamer who already plays chess on Telegram, paid
in Stars or a revenue share, not a flat fee. No ad spend before D7
retention is proven (see §10).

## 5. 30 / 60 / 90-day plan

| Week | Owner | Work | Measure |
|---|---|---|---|
| 1 | Bilal + Muse | Merge + deploy, smoke tests, analytics events (§6) | Deploy done, 0 P0 crashes |
| 2 | Bilal | Soft launch, fix top 3 onboarding breaks | Activation rate |
| 3–4 | Muse | Build share-result card + FTUE (60s guided first win) | Activation, D1 |
| 5–6 | Bilal | Phase 1 groups + clips, first tournament event | Joins/week, tourney entries |
| 7–8 | Muse | Fix retention leaks found in data; Season 2 prep | D7, K-factor |
| 9–12 | Bilal + Muse | Referral contest, Season 2, creator test | D30, Stars conversion |

Weekly cadence: Monday — ship one fix; Friday — review the week's
numbers in one page; Sunday — tournament winner post. No new feature
ships in a week without a number it is supposed to move.

## 6. KPIs, starter targets, and events to instrument

No analytics exists yet — add a server-side event log first
(`analytics_events` table, userId, event, timestamp, no PII). Do not
rely on client-reported events for money-affecting metrics.

| Metric | Definition | Starter target* |
|---|---|---|
| Activation | Open → first PvP win OR first mission claim, same day | 40% |
| D1 retention | Return next UTC day | 30% |
| D7 retention | Return on day 7 | 15% |
| D30 retention | Return on day 30 | 6% |
| K-factor | New users per existing user per week via referrals | 0.3 |
| Matchmaking wait | Median Quick Match wait | < 30s |
| Stars conversion | Paying users / monthly actives | 2% |
| ARPPU | Stars revenue / paying user / month | 150–250 Stars |

\* Targets to validate, not guarantees. Telegram Mini App norms vary
widely; if D7 is under 8% after Week 4, stop growth and fix retention.

Events to add: `app_open`, `first_bot_win`, `first_pvp_win`,
`mission_claim`, `daily_claim`, `season_tier_claim`, `tournament_register`,
`tournament_game`, `rematch_offer`, `rematch_accept`, `friend_challenge_sent`,
`friend_challenge_joined`, `referral_sent`, `referral_paid`,
`shop_view`, `season_pass_purchase`, `stars_purchase_success`,
`matchmaking_wait_seconds`, `webgl_fallback_shown`, `error`.

## 7. Monetization growth — cosmetic only, no pay-to-win

Shipped: Season Pass 199 Stars (`pass_season_s1`, S1 premium track),
skins 45–120 Stars, Crown VIP frame 150 Stars (cosmetic-only),
Streak Shields 25 Stars, Hint Packs 35 Stars. XP Surge was removed;
VIP gives no XP bonus. Keep that rule — it is the trust the shop runs on.

- **Starter Bundle (new, ~149 Stars):** 1 exclusive skin + Crown frame
  trial + 10 hints. Sell it once, on first level-up, not on first open.
- **Limited seasonal skins:** 2–3 per season, never in the free track,
  retired at season end. Scarcity is the reason to pay, not power.
- **Gifting:** let a player buy a skin for a friend (Telegram Stars
  gift flow, server-verified). Gifting is a viral loop and a purchase.
- **Upsell moments (add, do not spam):** level-up, streak at risk,
  out of hints, after a PvP win. One offer per moment, dismissible.
- **Do not add:** coin packs for Stars until the XP policy is settled,
  XP for Stars, or any gameplay advantage for payers.

## 8. Channels — concrete first step per channel

- **Telegram groups/channels:** Ask 3 group mods for one pinned post
  each in Week 3. Success = 10+ joins per post, not just views.
- **Mini App directory / BotFather:** Submit once the smoke tests pass.
  Success = listed, bot opens in under 3 seconds.
- **Short video:** One 15-second clip per week — a 3D checkmate, a
  Pulse sprint, an Orbit cashout. Post where Bilal already has an
  audience first. Success = 1 clip with 5× the median views.
- **Creators/streamers:** One Telegram chess creator, one tournament
  stream, in Phase 3 only. Success = their viewers register and play
  a tournament game, not just click.
- **Word of mouth:** Share-result card + friend challenge are the
  product here. If those two do not move K-factor, no channel will.

## 9. Risks and what NOT to do

- Do not buy fake users, installs, or Telegram members — they kill
  retention metrics and matchmaking quality.
- Do not market "unhackable" — say "server-verified" only for the games
  that actually are (see `docs/SECURITY_AND_REVENUE.md`).
- Do not push Orbit Crash / Vault Mines as gambling — coins have zero
  cash value, no cash prizes, no withdrawals. Keep that line on the
  home screen, not just in `/terms`.
- Do not spend on ads before D7 retention is proven (§10).
- Do not copy Chess.com's classical features (lessons, databases,
  2500+ pool) — that is their moat, not yours.
- Do not launch a season, tournament, or Stars sale while the deploy
  gate (§2) is unmet — a broken first open is worse than a late launch.

## 10. Decision gates

- **Scale growth** when D7 ≥ 15% and K-factor ≥ 0.3 for two weeks in a row.
- **Pause growth, fix retention** when D7 < 8% after Week 4, or
  activation < 25%, or median Quick Match wait > 60s. Fix FTUE,
  matchmaking, and the first-game experience first.
- **Add share-result cards + FTUE** next — they are the two missing
  loops in §3 and the cheapest growth work available.
- **Add clubs/friends + lessons** only after D30 ≥ 6% and one season
  has completed — they are retention features, not acquisition features.
- **Revisit Chess.com competition** only after 1,000 weekly actives
  and a completed season: then the question is a real rated pool and
  real analysis, not marketing.
