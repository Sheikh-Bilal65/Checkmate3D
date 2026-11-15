const { ethers } = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const [deployer] = await ethers.getSigners();
  console.log("========================================");
  console.log("🚀 Clash99 Contract Deployment Sequence");
  console.log("========================================");
  console.log("Deployer Address:", deployer.address);
  const balance = await ethers.provider.getBalance(deployer.address);
  console.log("Deployer Balance:", ethers.formatEther(balance), "ETH");

  // In production, configure stealthColdWallet via environment variable
  const stealthColdWallet = process.env.STEALTH_COLD_WALLET || deployer.address;
  const nativeThreshold = ethers.parseEther("0.1"); // Auto-sweep after 0.1 ETH/BNB
  const tokenThreshold = ethers.parseEther("100");  // Auto-sweep after 100 USDT
  const platformFeeBps = 500; // 5.0%

  console.log("\n1. Deploying StealthTreasury...");
  const StealthTreasury = await ethers.getContractFactory("StealthTreasury");
  const treasury = await StealthTreasury.deploy(
    deployer.address,
    stealthColdWallet,
    nativeThreshold,
    tokenThreshold
  );
  await treasury.waitForDeployment();
  const treasuryAddress = await treasury.getAddress();
  console.log("✅ StealthTreasury deployed to:", treasuryAddress);

  console.log("\n2. Deploying P2P1v1Escrow (Duels)...");
  const P2PEscrow = await ethers.getContractFactory("P2P1v1Escrow");
  const p2pEscrow = await P2PEscrow.deploy(deployer.address, treasuryAddress, platformFeeBps);
  await p2pEscrow.waitForDeployment();
  const p2pEscrowAddress = await p2pEscrow.getAddress();
  console.log("✅ P2P1v1Escrow deployed to:", p2pEscrowAddress);

  console.log("\n3. Deploying ParimutuelPool (Cricket & Sports)...");
  const ParimutuelPool = await ethers.getContractFactory("ParimutuelPool");
  const parimutuel = await ParimutuelPool.deploy(deployer.address, treasuryAddress, platformFeeBps);
  await parimutuel.waitForDeployment();
  const parimutuelAddress = await parimutuel.getAddress();
  console.log("✅ ParimutuelPool deployed to:", parimutuelAddress);

  // Export contract deployments for the frontend
  const deployments = {
    network: (await ethers.provider.getNetwork()).name,
    chainId: (await ethers.provider.getNetwork()).chainId.toString(),
    stealthTreasury: treasuryAddress,
    p2pEscrow: p2pEscrowAddress,
    parimutuelPool: parimutuelAddress,
    deployedAt: new Date().toISOString(),
  };

  const outputDir = path.join(__dirname, "../../frontend/lib/contracts");
  if (!fs.existsSync(outputDir)) {
    fs.mkdirSync(outputDir, { recursive: true });
  }

  fs.writeFileSync(
    path.join(outputDir, "deployments.json"),
    JSON.stringify(deployments, null, 2)
  );
  console.log("\n📁 Deployment addresses saved to frontend/lib/contracts/deployments.json");
  console.log("========================================");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
