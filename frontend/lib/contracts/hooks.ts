"use client";

import { useState } from "react";
import { useAccount, useWriteContract, useWaitForTransactionReceipt, useReadContract } from "wagmi";
import { parseEther, formatEther, keccak256, encodePacked, toHex } from "viem";
import p2pEscrowAbi from "./abis/P2P1v1Escrow.json";
import parimutuelAbi from "./abis/ParimutuelPool.json";
import deployments from "./deployments.json";

export const CONTRACT_ADDRESSES = {
  p2pEscrow: (deployments.p2pEscrow as `0x${string}`) || "0xe7f1725E7734CE288F8367e1Bb143E90bb3F0512",
  parimutuelPool: (deployments.parimutuelPool as `0x${string}`) || "0x9fE46736679d2D9a65F0992F2272dE9f3c7fa6e0",
  stealthTreasury: (deployments.stealthTreasury as `0x${string}`) || "0x5FbDB2315678afecb367f032d93F642f64180aa3",
};

/**
 * Generates a cryptographically secure random seed and salt for commit-reveal duels.
 */
export function generateCommitment() {
  const randomBytes = crypto.getRandomValues(new Uint8Array(32));
  const saltBytes = crypto.getRandomValues(new Uint8Array(32));

  const secretSeed = BigInt("0x" + Array.from(randomBytes).map(b => b.toString(16).padStart(2, "0")).join(""));
  const salt = ("0x" + Array.from(saltBytes).map(b => b.toString(16).padStart(2, "0")).join("")) as `0x${string}`;

  // keccak256(abi.encodePacked(secretSeed, salt))
  const commitmentHash = keccak256(
    encodePacked(["uint256", "bytes32"], [secretSeed, salt])
  );

  return { secretSeed, salt, commitmentHash };
}

/**
 * Hook to create a 1v1 on-chain duel.
 */
export function useCreateDuelContract() {
  const { writeContractAsync, data: hash, isPending, error } = useWriteContract();
  const { isLoading: isConfirming, isSuccess: isConfirmed } = useWaitForTransactionReceipt({ hash });

  const createDuel = async (
    wagerEth: string,
    gameType: number, // 0 = CoinFlip
    choice: number,   // 0 = Heads, 1 = Tails
    commitmentHash: `0x${string}`
  ) => {
    const wagerWei = parseEther(wagerEth);

    const txHash = await writeContractAsync({
      address: CONTRACT_ADDRESSES.p2pEscrow,
      abi: p2pEscrowAbi,
      functionName: "createDuel",
      args: [
        "0x0000000000000000000000000000000000000000", // native ETH/BNB
        wagerWei,
        gameType,
        choice,
        commitmentHash,
      ],
      value: wagerWei,
    });

    return txHash;
  };

  return {
    createDuel,
    hash,
    isPending,
    isConfirming,
    isConfirmed,
    error,
  };
}

/**
 * Hook to join an existing on-chain duel.
 */
export function useJoinDuelContract() {
  const { writeContractAsync, data: hash, isPending, error } = useWriteContract();
  const { isLoading: isConfirming, isSuccess: isConfirmed } = useWaitForTransactionReceipt({ hash });

  const joinDuel = async (duelId: number, wagerEth: string) => {
    // Generate random client seed for Player B
    const randomBytes = crypto.getRandomValues(new Uint8Array(32));
    const clientSeed = BigInt("0x" + Array.from(randomBytes).map(b => b.toString(16).padStart(2, "0")).join(""));
    const wagerWei = parseEther(wagerEth);

    const txHash = await writeContractAsync({
      address: CONTRACT_ADDRESSES.p2pEscrow,
      abi: p2pEscrowAbi,
      functionName: "joinDuel",
      args: [BigInt(duelId), clientSeed],
      value: wagerWei,
    });

    return txHash;
  };

  return {
    joinDuel,
    hash,
    isPending,
    isConfirming,
    isConfirmed,
    error,
  };
}

/**
 * Hook to reveal seed and settle the duel.
 */
export function useRevealDuelContract() {
  const { writeContractAsync, data: hash, isPending, error } = useWriteContract();
  const { isLoading: isConfirming, isSuccess: isConfirmed } = useWaitForTransactionReceipt({ hash });

  const revealAndSettle = async (duelId: number, secretSeed: bigint, salt: `0x${string}`) => {
    const txHash = await writeContractAsync({
      address: CONTRACT_ADDRESSES.p2pEscrow,
      abi: p2pEscrowAbi,
      functionName: "revealAndSettle",
      args: [BigInt(duelId), secretSeed, salt],
    });

    return txHash;
  };

  return {
    revealAndSettle,
    hash,
    isPending,
    isConfirming,
    isConfirmed,
    error,
  };
}

/**
 * Hook to place a bet in a sports / cricket parimutuel pool.
 */
export function usePlaceCricketBetContract() {
  const { writeContractAsync, data: hash, isPending, error } = useWriteContract();
  const { isLoading: isConfirming, isSuccess: isConfirmed } = useWaitForTransactionReceipt({ hash });

  const placeBet = async (matchId: number, option: number, amountEth: string) => {
    const amountWei = parseEther(amountEth);

    const txHash = await writeContractAsync({
      address: CONTRACT_ADDRESSES.parimutuelPool,
      abi: parimutuelAbi,
      functionName: "placeBet",
      args: [BigInt(matchId), option, amountWei],
      value: amountWei,
    });

    return txHash;
  };

  return {
    placeBet,
    hash,
    isPending,
    isConfirming,
    isConfirmed,
    error,
  };
}

/**
 * Hook to claim sports / cricket winnings.
 */
export function useClaimCricketWinningsContract() {
  const { writeContractAsync, data: hash, isPending, error } = useWriteContract();
  const { isLoading: isConfirming, isSuccess: isConfirmed } = useWaitForTransactionReceipt({ hash });

  const claimWinnings = async (matchId: number) => {
    const txHash = await writeContractAsync({
      address: CONTRACT_ADDRESSES.parimutuelPool,
      abi: parimutuelAbi,
      functionName: "claimWinnings",
      args: [BigInt(matchId)],
    });

    return txHash;
  };

  return {
    claimWinnings,
    hash,
    isPending,
    isConfirming,
    isConfirmed,
    error,
  };
}
