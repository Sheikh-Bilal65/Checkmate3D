# Telegram Serverless Deployment Guide

This repository is ready for Telegram's hosted Mini App and Serverless runtime (`@tgcloud/cli` is installed in root `devDependencies`, the static Next.js build outputs to `frontend/out`, and `tgcloud/` defines the SQLite schema, endpoints, and handlers).

## 1. Enable Serverless in `@BotFather`

1. Open `@BotFather`, select your bot, and enable **Serverless**.
2. Copy the **CLI Access** token from the bot's Serverless settings (this is separate from the Bot API token).
3. Authenticate from the project root:

   ```bash
   npm run telegram:login
   ```

   Credentials are stored locally in the gitignored `.tgcloud/` folder.

## 2. Build & Push Everything

```bash
npm run telegram:deploy
```

This runs `npm run frontend:build` (static Next.js export into `frontend/out`) and `tgcloud push` (uploads `frontend/out` + all modules in `tgcloud/`). Note the hosted URL printed at the end (`https://app<app_id>.tgcloud.ai/`).

## 3. Apply Database Schema Migration

Review `tgcloud/schema.js`, then apply migrations to your bot's Serverless SQLite database:

```bash
npm run telegram:migrate
```

This creates/updates `players`, `orders`, `chess_matches`, `orbit_rounds`, `mines_games`, `sequence_runs`, and `bot_meta`.

## 4. Configure BotFather & Share Links

1. In `@BotFather`, set your bot's **Main Mini App** URL (and optional Menu Button URL) to the `https://app<app_id>.tgcloud.ai/` URL printed in Step 2.
2. Optionally set `MINI_APP_URL` inside `tgcloud/lib/config.js` to that exact URL and run `npx tgcloud push` once more so `/play`, `/chess`, and `/shop` open inline `web_app` buttons directly (even before that, `/start` automatically falls back to `https://t.me/<bot_username>?startapp=...` deep links via `api.getMe()`).

## 5. Verify Telegram Stars (`XTR`) Before Advertising

Before promoting paid Stars items:
- Test a purchase end-to-end inside Telegram and confirm `handlers/pre_checkout_query.js` approves within 10 seconds and `handlers/message.js` logs `successful_payment` idempotently.
- Run `/paysupport`, `/terms`, and `/privacy` in bot chat to verify your support responses and order lookup work.
- Check current Serverless usage quotas and pricing in `@BotFather` before expecting high-volume free hosting.
