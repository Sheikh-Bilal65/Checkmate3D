import { getDefaultConfig } from "@rainbow-me/rainbowkit";
import { arbitrumSepolia, baseSepolia, bscTestnet, arbitrum, base } from "wagmi/chains";

export const config = getDefaultConfig({
  appName: "Clash99 - P2P Web3 Arena",
  projectId: process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID || "3a8170812b534d0ff9d794f168fa7d3f",
  chains: [arbitrumSepolia, baseSepolia, bscTestnet, arbitrum, base],
  ssr: true,
});
