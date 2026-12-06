# Security and revenue plan

## Current game and its limits

The public home page has free reflex practice and local chess. It does not expose wallets, deposits, wagers, prize payouts, or purchases. Telegram Serverless endpoints use the platform-provided Telegram user identity and do not accept a user ID or reaction-time score from the browser. The database stores the numeric user ID and cosmetic progression only. Chess moves and results stay in the browser and do not affect XP. Public share links drop Telegram launch data and other session parameters.

The daily XP endpoint can be called directly by that player once per UTC day; it does not prove that five signals were completed. That is acceptable only because XP has no cash value, cannot be transferred, and is not used for rankings or prizes. Device-local best times can also be edited. Do not attach money, prizes, or public leaderboards to these values.

No software can be guaranteed unhackable. These checks reduce specific attack paths; they do not replace production monitoring, dependency updates, or an independent audit.

## Dependency audit

As checked on 2026-12-04, `npm audit --workspace=frontend` reports zero known advisories. The unused RainbowKit, Wagmi, Viem, and React Query packages were removed from the frontend, their old UI files were excluded from its TypeScript build, and the static exporter was upgraded to Next.js 16 / React 19. The emitted app is a static export with no wallet connector code.

`npm audit --workspace=contracts` still reports 49 advisories in the Hardhat development toolchain (18 low, 12 moderate, 14 high, and 5 critical). Those packages are not deployed with the Telegram static app, but they remain a risk to the development machine and contract work. The Solidity contracts are not safe for real-money deployment until this toolchain is upgraded and the contracts receive an independent audit.

## Contract prototype review

The Solidity contracts and earlier betting UI are not used by Signal Sprint, and deployment addresses currently point to a local Hardhat chain. The deployment script now refuses chain IDs outside the local/testnet allowlist and requires a separate treasury wallet.

This review fixed several concrete issues in the prototypes:

- A parimutuel market cannot be resolved before its betting deadline.
- Markets and duels keep the fee rate shown when they were created, even if the owner later changes the default fee.
- ERC-20 deposits are credited only when the contract actually receives the requested amount. Fee-on-transfer tokens are rejected.
- Only explicitly authorized game contracts can deposit/report treasury fees; fee sweeps and native receives have reentrancy protection.
- Manual treasury sweeps remain owner-only.

Important remaining risks:

- The pool owner still chooses the sports result and can cancel a market. Owner-key compromise or dishonest resolution can cost bettors money. There is no independent oracle or dispute process.
- The treasury owner can redirect future fees by changing the destination wallet. Use a well-secured multisig for any test deployment; do not use a personal hot wallet.
- The duel contract's commit/reveal scheme is not an audited random-number service, and its game-type labels do not implement separate dice, price-feed, or crash mechanics. It must not be called a secure or production-ready wagering system.
- Rebase tokens, malicious tokens, chain outages, key loss, and unknown compiler/runtime issues are outside these code checks.
- No independent smart-contract audit has been performed. Do not deploy these prototypes with real funds.

## Revenue options that fit this game

1. **Telegram Stars cosmetics.** Sell optional signal themes, profile frames, and seasonal visual packs. Keep timing, XP rate, and scores identical for paying and free players. Telegram requires Stars (`XTR`) for digital goods sold inside Telegram. Do not sell XP, wagers, or prize entries.
2. **Limited cosmetic seasons.** Release new visual sets on a predictable schedule and let players preview them before purchase. This gives repeat purchase opportunities without making the game pay-to-win.
3. **Creator affiliates after a store exists.** Telegram lets a Mini App owner open a Stars affiliate program. Creators can earn a share of referred purchases, so treat this as a user-acquisition expense and set the commission only after checking margins.
4. **Telegram bot/channel ad revenue share.** Telegram's published program says eligible bot and channel owners can receive 50% of revenue from ads displayed there. It is not guaranteed in-game ad income; verify eligibility and placement in Telegram before forecasting revenue.
5. **Clearly labeled sponsorships.** A brand can sponsor a cosmetic season or daily theme. Keep sponsor content separate from scores, disclose the sponsor, and do not imply that a sponsor affects outcomes.

The current app has none of these paid features enabled. Before accepting Stars, implement server-created invoices, a purchase ledger keyed by Telegram's payment charge ID, idempotent fulfillment, refunds, `/paysupport`, clear `/terms`, and a real support contact. Test payments in Telegram's test environment first. Telegram makes the seller responsible for payment support and disputes.

Telegram's public Serverless page describes hosting and its built-in database but does not publish a free usage quota or price. Check the current BotFather terms and usage limits before relying on zero hosting cost.
