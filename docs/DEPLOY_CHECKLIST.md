# Deploy checklist — Checkmate3D Telegram Mini App

Fill in every blank from real values. Never invent a URL, username, token
or charge ID — leave a blank empty until it is real.

## Bot & app identity

- Bot username: ____
- Bot token set in tgcloud env (`TELEGRAM_BOT_TOKEN`): ____ (yes/no — never paste the token here)
- `MINI_APP_URL` in `tgcloud/lib/config.js`: ____
- tgcloud push output URL: ____

## BotFather setup

- Main Mini App URL set (must match `MINI_APP_URL` above): ____
- Menu Button set (opens the Mini App): ____
- Commands set — `/play /chess /shop /terms /privacy /paysupport`: ____
- Short description set: ____

## Deploy

- `npm run telegram:deploy` run (build + `tgcloud push` + `tgcloud migrate`): ____
- `tgcloud migrate` run (schema applied): ____
- Fail-loud MINI_APP_URL check: `assertMiniAppUrlConfigured()` in
  `tgcloud/lib/config.js` passes (throws while the value is still the
  `https://app<your-app-id>.tgcloud.ai/` placeholder — replace it with the
  URL printed by `tgcloud push` first, then re-run): ____
  - Or run the reminder script: `npm run telegram:verify`

## Payments (Stars test)

- Stars test purchase — charge ID: ____
- Stars test purchase — SKU: ____
- Fulfilment confirmed (item in inventory, order `paid`): ____
- Pre-checkout rejection tested (wrong amount / expired order): ____
- `/paysupport` shows the test order: ____

## Post-deploy smoke (do all of these in the live Mini App)

- [ ] Open the Mini App from the bot (`/play`) — loads
- [ ] Play a bot game (AI ladder) — moves validate, result pays once
- [ ] Play a PvP quickMatch — 25-coin stake deducted, Elo-banded join (band widens +100 per 30s waited, caps ±600)
- [ ] Season tab — Season 1 (2026-12-14 → 2027-01-25 UTC) loads, tier progress matches server season XP, daily missions show server progress
- [ ] Season pass — Stars purchase of `pass_season_s1` (199 Stars) grants the premium track; premium tier claims pay cosmetic items/coins only, never XP
- [ ] Tournament tab — register free, win a rated PvP game, standings show points (win 3 / draw 1); prize claim is only after the week ends
- [ ] Rematch — after a finished PvP game, offer + accept within 60s creates a new match with colours swapped and a fresh 25-coin stake each
- [ ] Bot while waiting — Quick Match waiting → "Play Bot While You Wait"; when a human match is found the bot game is abandoned with no bot reward
- [ ] PvP clocks — timed PvP shows the server clock for both sides; Claim Timeout settles only when the server says the opponent is out of time
- [ ] Prestige — after Level 10 (5500 lifetime XP) the prestige button appears; prestiging resets level to 1 and keeps coins/Elo/items
- [ ] Claim daily (+120 coins) — pays once per UTC day
- [ ] Open the shop — catalog loads, XP Surge absent, VIP shows cosmetic-only
- [ ] BackButton tested on Android: ____
- [ ] `/terms` states: no paid XP, no real-money wagering, Coins/XP have zero cash value, VIP cosmetic-only: ____

## Notes

- `MINI_APP_URL` must be replaced by hand after `tgcloud push` prints the
  real URL; the deploy script cannot guess it. Until then the bot falls
  back to `t.me/<bot>?startapp=...` deep links where available.
- If a smoke step fails, do not work around it in the client — fix the
  server endpoint and re-run `npm run telegram:deploy`.
