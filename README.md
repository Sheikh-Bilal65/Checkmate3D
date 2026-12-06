# Checkmate3D — 3D Chess & Skill Arcade

Checkmate3D is a Telegram Serverless Mini App featuring a sculpted 3D Staunton Chess Arena and three provably fair / server-verified arcade games, powered by Telegram Stars (`XTR`) cosmetics and progression. All gameplay uses free virtual Arcade Coins and XP with zero cash wagering or real-money payouts.

## Games Included

1. **Checkmate3D Chess** (`frontend/components/games/CrownChessArena.tsx` + `frontend/components/chess/ChessBoard3D.tsx`):
   - Real Three.js WebGL 3D Staunton pieces, pooled move indicators, purple selection square border, camera presets (`3D`, `Low`, `2D`), touch orbit, and 6 unlockable/purchasable board & piece themes.
   - Dedicated Web Worker engine (`frontend/lib/chess/chessEngine.worker.ts`) with iterative deepening alpha-beta, quiescence search, opening book, live evaluation bar, 8 progression bot stages (`S1`–`S8`), variants (Chess960, Three-Check, King of the Hill, Horde, Atomic), Puzzle Rush, Endgames, and time controls (`Untimed`, `1+0`, `3+2`, `10+0`).
   - **1v1 Duels & Quick Match** validated server-side (`tgcloud/lib/chessRules.js` + `tgcloud/endpoints/chessAction.js`) with Elo updates and turn notifications.
   - **Daily Tactical Puzzles** with forced multi-move lines and engine hints.
2. **Orbit Crash 3D** (`frontend/components/games/OrbitCrash3D.tsx`):
   - Three.js 3D spacecraft & parallax warp starfield backed by SHA-256 commit-reveal server endpoints (`tgcloud/endpoints/orbitRound.js`) and an interactive cryptographic verifier modal.
3. **Vault Minefield 3D** (`frontend/components/games/VaultMines3D.tsx`):
   - 5x5 tactical crystal vs. mine grid with server-committed hidden mine positions (`tgcloud/endpoints/minesGame.js`) and post-round SHA-256 verification.
4. **Pulse Arena** (`frontend/components/games/PulseArena3D.tsx`):
   - Server-verified Sequence Echo memory rounds (`tgcloud/endpoints/pulseAction.js`), Trap Matrix decoy reflex wave, and precision `onPointerDown` + `rAF` 5-Pulse Sprint.

## Monetization & Retention

- **Telegram Stars (`XTR`) Shop**: Cosmetic 3D Chess boards (`Imperial Marble & Gold`, `Cyber Emerald Holo`, `Royal Rosewood`), 3D spacecraft skins (`Solar Flare`, `Void Plasma`), `Grandmaster Crown Frame`, `Streak Shield` packs, and `Engine Hint` packs.
- **Server-Side Payment Safety**: `tgcloud/endpoints/createStarInvoice.js`, `tgcloud/handlers/pre_checkout_query.js`, and `tgcloud/lib/orders.js` + `tgcloud/handlers/message.js` verify SKUs/prices server-side and fulfill purchases idempotently by `telegram_payment_charge_id`.
- **Growth & Daily Loops**: Daily Arcade Coin refills, UTC daily mission streaks with automatic Streak Shield protection, referral bonuses (`?startapp=ref_<userId>`), and global Chess ELO / Sequence / XP / Coins leaderboards.

## Local Development

Requirements: Node.js 20.9+ and npm.

```bash
npm install
npm run frontend:dev
```

Open `http://localhost:3000`. Local browser mode uses Web Crypto SHA-256 and `localStorage` so all 3D games and fairness verification work locally.

## Telegram Serverless Deployment

See [Telegram Serverless setup](docs/TELEGRAM_SERVERLESS_SETUP.md) for BotFather setup, login, static+backend deploy (`tgcloud push`), database migration (`tgcloud migrate`), and Stars testing checklist.
