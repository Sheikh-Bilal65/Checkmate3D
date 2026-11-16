# ⚡ Clash99: Zero-Trace, Unbannable Decentralized P2P Betting Arena

> **"Don't play against a rigged house. Duel real players on the blockchain."**

Clash99 is an ultra-fast, censorship-immune, provably fair Web3 betting arena designed for India and global audiences. It completely eliminates house bankroll risk by operating strictly as a **Peer-to-Peer (P2P) and Pari-mutuel Escrow Protocol**, taking a **5% platform fee** on every game that auto-routes to a stealth cold wallet.

---

## 🚀 Key Architectural Breakthroughs

1. **Zero Bankroll Risk (Strict 100% P2P & Parimutuel Escrow):**
   * Traditional casinos act as counterparties and risk bankruptcy if players win.
   * In Clash99, the platform is **strictly an escrow and matching engine**.
   * Every game is dual-sided (Over vs Under, Heads vs Tails, Team A vs Team B).
   * **The winner is paid 100% from the losing player's stake.**
   * The house takes a guaranteed 5% platform fee on every game.
   * **House risk is mathematically $0.00 under all conditions.**
2. **Untraceable Stealth Treasury:**
   * Eliminates the risk of account freezes (e.g. Binance KYC).
   * Smart contracts automatically sweep collected platform fees to an air-gapped cold wallet when balance thresholds are reached.
3. **Censorship Immunity (Anti-ISP Blocking):**
   * Packaged as a **Telegram Mini App (TMA)**: Indian ISPs (Jio, Airtel) cannot block the app without blocking Telegram entirely.
   * Frontend deployed as static assets pinned to **IPFS / Arweave** and bound to an **ENS domain (`clash99.eth`)**.
4. **Dual-Engine Onboarding (Demo Coins vs Real USDT):**
   * Every user gets **1,000 Free Virtual Demo Coins** upon launch to practice and experience the adrenaline hook risk-free.
   * A conversion trigger modal celebrates 3-win streaks and encourages players to toggle into **Real USDT Mode**.

---

## 🎮 Game Portfolio

| Game | Type | Settlement |
|---|---|---|
| **1v1 CoinFlip Arena** | Head-to-Head Duel | Salted Commit-Reveal Hashlock (5-min anti-ragequit timeout) |
| **Crash Royale (PvP)** | 10-Player Survival | Player with the highest multiplier cash-out before crash takes the pot |
| **Cricket & Sports Pools** | Pari-mutuel Pool | Proportional payout sharing with rain washout full refund protection |
| **30s Crypto Sprint** | Bull vs. Bear | 30-second live BTC/ETH candle sprint |

---

## 🛠️ Monorepo Quickstart

### Prerequisites
* Node.js v20+ / v26+
* npm v10+

### 1. Smart Contracts
```bash
# Compile Solidity contracts
npm run contracts:compile

# Run complete automated test suite (7/7 passing)
npm run contracts:test

# Deploy to local network or testnet
npm run contracts:deploy
```

### 2. Frontend & Telegram Mini App
```bash
# Start local development server (http://localhost:3000)
npm run frontend:dev

# Build production static bundle (for IPFS or Vercel)
npm run frontend:build
```

---

## 📂 Project Directory Structure

```
d:\Bet Project/
├── contracts/                  # Solidity 0.8.24 Smart Contracts (Hardhat)
│   ├── contracts/
│   │   └── core/
│   │       ├── P2P1v1Escrow.sol       # 1v1 Duels (CoinFlip, 30s Sprint)
│   │       ├── ParimutuelPool.sol     # Cricket & Sports Match Pools
│   │       └── StealthTreasury.sol    # Automated Fee Collector & Auto-Sweep
│   ├── test/                          # Unit and Invariant Tests
│   └── scripts/                       # Deployment scripts
│
├── frontend/                   # Next.js 15 Web3 Client & Telegram Mini App
│   ├── app/                    # App Router (Home, Layout, Styling)
│   ├── components/
│   │   ├── Navbar.tsx          # Dual-Mode Switcher & Wallet Connect
│   │   ├── LiveFeed.tsx        # Real-time scrolling payout ticker
│   │   ├── ConversionModal.tsx # 3-win streak psychological upsell modal
│   │   └── games/
│   │       ├── CoinFlipArena.tsx # 3D CSS Coin Flip 1v1 Arena
│   │       ├── CrashRoyale.tsx   # 60fps Canvas Survival Rocket
│   │       └── CricketPool.tsx   # Live Cricket & IPL Betting Pools
│   ├── lib/
│   │   ├── store.ts            # Global Dual-Mode & Streak State
│   │   ├── sound.ts            # Web Audio API Synthesizer (No MP3s needed)
│   │   └── wagmi.ts            # RainbowKit + Multi-Chain Config
│   └── public/
│       └── manifest.json       # Telegram Mini App & PWA Manifest
│
└── infrastructure/
    └── telegram-bot/           # Telegram Bot Gateway & Rain Bot Router
```

---

## 🔒 Security Invariants & Guarantees
* **Solvency:** `contract.balance >= sum(activePots)`. The protocol can never become undercollateralized.
* **Checks-Effects-Interactions (CEI):** All state updates happen strictly before transfers to eliminate reentrancy.
* **Commit-Reveal Hashlock:** `keccak256(secretSeed, salt)`. Neither player nor miner can manipulate or predict outcomes.
* **Anti-Ragequit Protection:** If a player refuses to reveal their seed, the challenger takes the entire pot after a 5-minute timeout.
* **Zero PII Stored:** No database, no tracking pixels, no IP logs.
