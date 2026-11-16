const { expect } = require("chai");
const { ethers } = require("hardhat");
const { time } = require("@nomicfoundation/hardhat-toolbox/network-helpers");

describe("Clash99 Smart Contract Suite", function () {
  let owner;
  let playerA;
  let playerB;
  let stealthColdWallet;

  let stealthTreasury;
  let p2pEscrow;
  let parimutuelPool;

  const NATIVE_THRESHOLD = ethers.parseEther("0.1");
  const TOKEN_THRESHOLD = ethers.parseEther("250");
  const PLATFORM_FEE_BPS = 500; // 5%

  beforeEach(async function () {
    [owner, playerA, playerB, stealthColdWallet] = await ethers.getSigners();

    // 1. Deploy StealthTreasury
    const StealthTreasuryFactory = await ethers.getContractFactory("StealthTreasury");
    stealthTreasury = await StealthTreasuryFactory.deploy(
      owner.address,
      stealthColdWallet.address,
      NATIVE_THRESHOLD,
      TOKEN_THRESHOLD
    );
    await stealthTreasury.waitForDeployment();

    // 2. Deploy P2P1v1Escrow
    const P2PEscrowFactory = await ethers.getContractFactory("P2P1v1Escrow");
    p2pEscrow = await P2PEscrowFactory.deploy(
      owner.address,
      await stealthTreasury.getAddress(),
      PLATFORM_FEE_BPS
    );
    await p2pEscrow.waitForDeployment();

    // 3. Deploy ParimutuelPool
    const ParimutuelFactory = await ethers.getContractFactory("ParimutuelPool");
    parimutuelPool = await ParimutuelFactory.deploy(
      owner.address,
      await stealthTreasury.getAddress(),
      PLATFORM_FEE_BPS
    );
    await parimutuelPool.waitForDeployment();
  });

  describe("StealthTreasury Tests", function () {
    it("Should receive native fee and auto-sweep when threshold reached", async function () {
      const treasuryAddress = await stealthTreasury.getAddress();
      const coldWalletInitial = await ethers.provider.getBalance(stealthColdWallet.address);

      // Send 0.15 ETH (exceeds 0.1 threshold)
      await playerA.sendTransaction({
        to: treasuryAddress,
        value: ethers.parseEther("0.15"),
      });

      const coldWalletFinal = await ethers.provider.getBalance(stealthColdWallet.address);
      expect(coldWalletFinal).to.equal(coldWalletInitial + ethers.parseEther("0.15"));
      expect(await ethers.provider.getBalance(treasuryAddress)).to.equal(0n);
    });

    it("Should allow manual sweep if below threshold", async function () {
      const treasuryAddress = await stealthTreasury.getAddress();
      // Send 0.05 ETH (below 0.1 threshold)
      await playerA.sendTransaction({
        to: treasuryAddress,
        value: ethers.parseEther("0.05"),
      });

      expect(await ethers.provider.getBalance(treasuryAddress)).to.equal(ethers.parseEther("0.05"));

      const coldWalletInitial = await ethers.provider.getBalance(stealthColdWallet.address);
      await stealthTreasury.manualSweepNative();
      const coldWalletFinal = await ethers.provider.getBalance(stealthColdWallet.address);

      expect(coldWalletFinal).to.equal(coldWalletInitial + ethers.parseEther("0.05"));
      expect(await ethers.provider.getBalance(treasuryAddress)).to.equal(0n);
    });
  });

  describe("P2P1v1Escrow Tests", function () {
    it("Should execute a provably fair CoinFlip duel with 5% platform fee", async function () {
      const wager = ethers.parseEther("1.0");
      const secretSeed = 123456789n;
      const salt = ethers.encodeBytes32String("mysalt123");
      const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [secretSeed, salt]);

      // Player A creates duel (Choice: 0 = Heads)
      const txCreate = await p2pEscrow.connect(playerA).createDuel(
        ethers.ZeroAddress,
        wager,
        0, // CoinFlip
        0, // Choice 0
        commitment,
        { value: wager }
      );
      await txCreate.wait();

      // Player B joins duel
      const clientSeed = 987654321n;
      const txJoin = await p2pEscrow.connect(playerB).joinDuel(1, clientSeed, { value: wager });
      await txJoin.wait();

      const coldWalletInitial = await ethers.provider.getBalance(stealthColdWallet.address);
      const playerABalanceBefore = await ethers.provider.getBalance(playerA.address);

      // Player A reveals seed
      const txReveal = await p2pEscrow.connect(playerA).revealAndSettle(1, secretSeed, salt);
      const receipt = await txReveal.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;

      const duel = await p2pEscrow.duels(1);
      expect(duel.status).to.equal(2); // Settled

      // Total pot = 2 ETH. Fee (5%) = 0.1 ETH. Winner payout = 1.9 ETH.
      // Since 0.1 ETH meets the native threshold, StealthTreasury auto-sweeps to cold wallet!
      const coldWalletFinal = await ethers.provider.getBalance(stealthColdWallet.address);
      expect(coldWalletFinal).to.equal(coldWalletInitial + ethers.parseEther("0.1"));

      // Verify winner received 1.9 ETH
      if (duel.winner === playerA.address) {
        const playerABalanceAfter = await ethers.provider.getBalance(playerA.address);
        expect(playerABalanceAfter).to.equal(playerABalanceBefore + ethers.parseEther("1.9") - gasUsed);
      } else {
        expect(duel.winner).to.equal(playerB.address);
      }
    });

    it("Should allow Player B to claim timeout if Player A fails to reveal", async function () {
      const wager = ethers.parseEther("0.5");
      const secretSeed = 99999n;
      const salt = ethers.encodeBytes32String("salt");
      const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [secretSeed, salt]);

      // Player A creates duel
      await p2pEscrow.connect(playerA).createDuel(
        ethers.ZeroAddress,
        wager,
        0,
        0,
        commitment,
        { value: wager }
      );

      // Player B joins duel
      await p2pEscrow.connect(playerB).joinDuel(1, 11111n, { value: wager });

      // Fast forward time by 6 minutes (exceeding 5-minute timeout)
      await time.increase(360);

      const playerBBalanceBefore = await ethers.provider.getBalance(playerB.address);

      // Player B claims timeout
      const txClaim = await p2pEscrow.connect(playerB).claimTimeout(1);
      const receipt = await txClaim.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;

      const playerBBalanceAfter = await ethers.provider.getBalance(playerB.address);
      // Total pot 1 ETH - 5% fee (0.05 ETH) = 0.95 ETH to Player B
      expect(playerBBalanceAfter).to.equal(playerBBalanceBefore + ethers.parseEther("0.95") - gasUsed);

      const duel = await p2pEscrow.duels(1);
      expect(duel.status).to.equal(4); // TimeoutClaimed
    });

    it("Should allow Player A to cancel an unjoined duel and receive full refund", async function () {
      const wager = ethers.parseEther("0.5");
      const commitment = ethers.solidityPackedKeccak256(["uint256", "bytes32"], [123n, ethers.encodeBytes32String("s")]);

      const balanceBefore = await ethers.provider.getBalance(playerA.address);
      const txCreate = await p2pEscrow.connect(playerA).createDuel(
        ethers.ZeroAddress,
        wager,
        0,
        0,
        commitment,
        { value: wager }
      );
      const receiptCreate = await txCreate.wait();
      const gasCreate = receiptCreate.gasUsed * receiptCreate.gasPrice;

      const txCancel = await p2pEscrow.connect(playerA).cancelDuel(1);
      const receiptCancel = await txCancel.wait();
      const gasCancel = receiptCancel.gasUsed * receiptCancel.gasPrice;

      const balanceAfter = await ethers.provider.getBalance(playerA.address);
      expect(balanceAfter).to.equal(balanceBefore - gasCreate - gasCancel);
    });
  });

  describe("ParimutuelPool Tests (Cricket & Sports)", function () {
    it("Should correctly pool bets and distribute proportional winnings with platform fee", async function () {
      const currentTime = await time.latest();
      const lockTime = currentTime + 3600; // 1 hour in the future

      // Admin creates match: India (0) vs Australia (1)
      await parimutuelPool.createMatch(
        "India vs Australia - 2nd T20",
        "India",
        "Australia",
        ethers.ZeroAddress,
        lockTime
      );

      // Player A bets 2 ETH on India (Option 0)
      await parimutuelPool.connect(playerA).placeBet(1, 0, ethers.parseEther("2.0"), {
        value: ethers.parseEther("2.0"),
      });

      // Player B bets 1 ETH on Australia (Option 1)
      await parimutuelPool.connect(playerB).placeBet(1, 1, ethers.parseEther("1.0"), {
        value: ethers.parseEther("1.0"),
      });

      // Match locks and resolves: India (Option 0) wins!
      await time.increaseTo(lockTime + 100);
      await parimutuelPool.resolveMatch(1, 0);

      // Total Pool = 3 ETH.
      // Platform Fee (5%) = 0.15 ETH. Routed to StealthTreasury (and auto-swept to cold wallet!).
      // Net Distributable Pool = 2.85 ETH.
      // Since Player A is the sole bettor on India (winning side), Player A takes all 2.85 ETH!
      const playerABalanceBefore = await ethers.provider.getBalance(playerA.address);
      const txClaim = await parimutuelPool.connect(playerA).claimWinnings(1);
      const receipt = await txClaim.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;

      const playerABalanceAfter = await ethers.provider.getBalance(playerA.address);
      expect(playerABalanceAfter).to.equal(playerABalanceBefore + ethers.parseEther("2.85") - gasUsed);
    });

    it("Should allow full 100% refund if match is washed out or cancelled", async function () {
      const currentTime = await time.latest();
      const lockTime = currentTime + 3600;

      await parimutuelPool.createMatch(
        "CSK vs MI - IPL Final",
        "CSK",
        "MI",
        ethers.ZeroAddress,
        lockTime
      );

      const betAmount = ethers.parseEther("1.0");
      await parimutuelPool.connect(playerA).placeBet(1, 0, betAmount, { value: betAmount });

      // Match cancelled due to rain
      await parimutuelPool.cancelMatch(1);

      const balanceBefore = await ethers.provider.getBalance(playerA.address);
      const txRefund = await parimutuelPool.connect(playerA).claimRefund(1);
      const receipt = await txRefund.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;

      const balanceAfter = await ethers.provider.getBalance(playerA.address);
      expect(balanceAfter).to.equal(balanceBefore + betAmount - gasUsed);
    });

    it("Should guarantee ZERO house risk when 99% of pool is on the winning side", async function () {
      const currentTime = await time.latest();
      const lockTime = currentTime + 3600;

      // Match: Heavy favorite (9.9 ETH) vs Underdog (0.1 ETH)
      await parimutuelPool.createMatch(
        "Heavy Favorite vs Underdog",
        "Favorite",
        "Underdog",
        ethers.ZeroAddress,
        lockTime
      );

      // Player A bets 9.9 ETH on Favorite (Option 0)
      const betFavorite = ethers.parseEther("9.9");
      await parimutuelPool.connect(playerA).placeBet(1, 0, betFavorite, { value: betFavorite });

      // Player B bets 0.1 ETH on Underdog (Option 1)
      const betUnderdog = ethers.parseEther("0.1");
      await parimutuelPool.connect(playerB).placeBet(1, 1, betUnderdog, { value: betUnderdog });

      // Favorite wins
      await time.increaseTo(lockTime + 100);
      await parimutuelPool.resolveMatch(1, 0);

      // Total Pool = 10.0 ETH. Losing pool = 0.1 ETH.
      // Fee is capped at losingPool (0.1 ETH), so favorite gets 9.9 ETH back (zero loss to winner!)
      // House collects 0.1 ETH fee without paying 1 single wei out of pocket!
      const playerABalanceBefore = await ethers.provider.getBalance(playerA.address);
      const txClaim = await parimutuelPool.connect(playerA).claimWinnings(1);
      const receipt = await txClaim.wait();
      const gasUsed = receipt.gasUsed * receipt.gasPrice;

      const playerABalanceAfter = await ethers.provider.getBalance(playerA.address);
      expect(playerABalanceAfter).to.equal(playerABalanceBefore + betFavorite - gasUsed);

      // Verify contract balance is 0 (all funds accounted for, house paid $0.00)
      const poolContractBalance = await ethers.provider.getBalance(await parimutuelPool.getAddress());
      expect(poolContractBalance).to.equal(0n);
    });
  });
});
