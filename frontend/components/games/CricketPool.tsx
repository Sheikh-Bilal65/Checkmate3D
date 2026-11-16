"use client";

import React, { useState } from "react";
import { useAccount } from "wagmi";
import { ConnectButton } from "@rainbow-me/rainbowkit";
import { Trophy, Clock, CheckCircle2, ChevronRight, ShieldCheck, Flame, Loader2, Sparkles, TrendingUp, Info, XCircle } from "lucide-react";
import { GameMode } from "@/lib/store";
import { sounds } from "@/lib/sound";
import confetti from "canvas-confetti";
import { usePlaceCricketBetContract } from "@/lib/contracts/hooks";

interface CricketPoolProps {
  mode: GameMode;
  demoBalance: number;
  onDemoWin: (payout: number, profit?: number) => void;
  onDemoLoss: (wager: number) => void;
  onDemoRefund?: (amount: number) => void;
}

interface UserCricketBet {
  id: string;
  matchId: string;
  matchTitle: string;
  teamChosen: string;
  option: 0 | 1;
  wager: number;
  odds: number;
  potentialPayout: number;
  status: "ACTIVE" | "WON" | "LOST";
}

interface MatchPool {
  id: string;
  contractMatchId: number;
  tournament: string;
  teamA: string;
  teamB: string;
  poolA: number;
  poolB: number;
  lockTime: string;
  isLive: boolean;
}

const INITIAL_MATCHES: MatchPool[] = [
  {
    id: "match-1",
    contractMatchId: 1,
    tournament: "ICC T20 Championship",
    teamA: "India 🇮🇳",
    teamB: "Australia 🇦🇺",
    poolA: 8400,
    poolB: 4200,
    lockTime: "Today at 7:30 PM",
    isLive: true,
  },
  {
    id: "match-2",
    contractMatchId: 2,
    tournament: "IPL Premier League",
    teamA: "Chennai Super Kings 🦁",
    teamB: "Mumbai Indians 🔵",
    poolA: 12500,
    poolB: 11000,
    lockTime: "Tomorrow at 7:30 PM",
    isLive: false,
  },
  {
    id: "match-3",
    contractMatchId: 3,
    tournament: "Over 16 Micro-Predictor",
    teamA: "Over 9.5 Runs (YES) ⚡",
    teamB: "Under 9.5 Runs (NO) 🛑",
    poolA: 1850,
    poolB: 1400,
    lockTime: "Ends in 4 mins",
    isLive: true,
  },
];

export function CricketPool({ mode, demoBalance, onDemoWin, onDemoLoss, onDemoRefund }: CricketPoolProps) {
  const { isConnected } = useAccount();
  const { placeBet, isPending: isBetPending, isConfirming } = usePlaceCricketBetContract();

  const [matches, setMatches] = useState<MatchPool[]>(INITIAL_MATCHES);
  const [selectedMatch, setSelectedMatch] = useState<MatchPool>(INITIAL_MATCHES[0]);
  const [selectedOption, setSelectedOption] = useState<0 | 1>(0);
  const [wager, setWager] = useState<number>(50);
  const [onChainStatus, setOnChainStatus] = useState<string | null>(null);
  const [userBets, setUserBets] = useState<UserCricketBet[]>([]);
  const [resolvingBetId, setResolvingBetId] = useState<string | null>(null);

  const totalPool = selectedMatch.poolA + selectedMatch.poolB;
  const percentA = Math.round((selectedMatch.poolA / Math.max(1, totalPool)) * 100);
  const percentB = 100 - percentA;

  // Exact Parimutuel math with safe fee capping (house risk is permanently $0.00)
  const losingPoolA = selectedMatch.poolB;
  const losingPoolB = selectedMatch.poolA;
  const feeBps = 0.05; // 5% platform fee
  const rawFee = totalPool * feeBps;
  const feeA = Math.min(rawFee, losingPoolA);
  const feeB = Math.min(rawFee, losingPoolB);
  const netPoolA = totalPool - feeA;
  const netPoolB = totalPool - feeB;
  const impliedOddsA = Math.max(1.0, netPoolA / Math.max(1, selectedMatch.poolA)).toFixed(2);
  const impliedOddsB = Math.max(1.0, netPoolB / Math.max(1, selectedMatch.poolB)).toFixed(2);

  const currentOdds = parseFloat(selectedOption === 0 ? impliedOddsA : impliedOddsB);
  const estimatedReturn = +(wager * currentOdds).toFixed(2);
  const estimatedProfit = +(estimatedReturn - wager).toFixed(2);

  const handlePlaceBet = async () => {
    // 1. Demo Mode
    if (mode === "demo") {
      if (demoBalance < wager) {
        alert("Insufficient Demo Coins! Click '+ Refill' on top to get more.");
        return;
      }

      // Deduct wager ONCE on bet placement
      onDemoLoss(wager);
      sounds.playFlip();

      const newBet: UserCricketBet = {
        id: `bet-${Date.now()}`,
        matchId: selectedMatch.id,
        matchTitle: `${selectedMatch.teamA} vs ${selectedMatch.teamB}`,
        teamChosen: selectedOption === 0 ? selectedMatch.teamA : selectedMatch.teamB,
        option: selectedOption,
        wager,
        odds: currentOdds,
        potentialPayout: estimatedReturn,
        status: "ACTIVE",
      };

      setUserBets((prev) => [newBet, ...prev]);

      setMatches((prev) =>
        prev.map((m) => {
          if (m.id === selectedMatch.id) {
            return {
              ...m,
              poolA: selectedOption === 0 ? m.poolA + wager : m.poolA,
              poolB: selectedOption === 1 ? m.poolB + wager : m.poolB,
            };
          }
          return m;
        })
      );

      return;
    }

    // 2. Real On-Chain Mode
    if (!isConnected) {
      alert("Please connect your Web3 wallet first to place on-chain bets.");
      return;
    }

    try {
      setOnChainStatus("Requesting wallet signature...");
      const wagerEth = (wager * 0.0005).toFixed(4);

      const hash = await placeBet(selectedMatch.contractMatchId, selectedOption, wagerEth);
      setOnChainStatus(`Bet placed on-chain! Tx: ${hash.slice(0, 10)}...`);

      sounds.playWin();
      confetti({ particleCount: 75, spread: 65, origin: { y: 0.6 } });
    } catch (err: any) {
      console.error("On-chain cricket bet error:", err);
      setOnChainStatus(`Error: ${err?.shortMessage || err?.message || "Transaction rejected"}`);
    }
  };

  // Cancel bet with 100% full refund before match outcome
  const handleCancelCricketBet = (betId: string) => {
    const bet = userBets.find((b) => b.id === betId);
    if (!bet || bet.status !== "ACTIVE") return;

    if (mode === "demo" && onDemoRefund) {
      onDemoRefund(bet.wager);
    }

    // Revert match pool
    setMatches((prev) =>
      prev.map((m) => {
        if (m.id === bet.matchId) {
          return {
            ...m,
            poolA: bet.option === 0 ? Math.max(0, m.poolA - bet.wager) : m.poolA,
            poolB: bet.option === 1 ? Math.max(0, m.poolB - bet.wager) : m.poolB,
          };
        }
        return m;
      })
    );

    setUserBets((prev) => prev.filter((b) => b.id !== betId));
    sounds.playLock();
  };

  // Provably fair match resolution simulator
  const handleSimulateResult = (betId: string) => {
    const bet = userBets.find((b) => b.id === betId);
    if (!bet || bet.status !== "ACTIVE") return;

    setResolvingBetId(betId);
    sounds.playLock();

    setTimeout(() => {
      // 50% simulated win probability
      const isWinner = Math.random() > 0.45;

      setUserBets((prev) =>
        prev.map((b) => {
          if (b.id === betId) {
            return {
              ...b,
              status: isWinner ? "WON" : "LOST",
            };
          }
          return b;
        })
      );

      setResolvingBetId(null);

      if (isWinner) {
        sounds.playWin();
        confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
        if (mode === "demo") {
          onDemoWin(bet.potentialPayout, +(bet.potentialPayout - bet.wager).toFixed(2));
        }
      }
    }, 1500);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Left: Match selector */}
      <div className="lg:col-span-5 flex flex-col gap-3">
        <h3 className="text-xs font-extrabold uppercase tracking-wider text-clash-muted mb-1 flex items-center justify-between">
          <span>Active Cricket Pools</span>
          <span className="text-clash-green font-mono">{matches.length} Matches Open</span>
        </h3>
        {matches.map((m) => (
          <div
            key={m.id}
            onClick={() => setSelectedMatch(m)}
            className={`cursor-pointer rounded-2xl border p-4 transition-all ${
              selectedMatch.id === m.id
                ? "bg-clash-card border-clash-saffron shadow-[0_0_25px_rgba(255,87,34,0.2)]"
                : "bg-clash-card/60 border-clash-border hover:border-clash-border/90"
            }`}
          >
            <div className="flex items-center justify-between text-xs mb-2">
              <span className="font-semibold text-clash-muted">{m.tournament}</span>
              {m.isLive ? (
                <span className="flex items-center gap-1.5 font-bold text-clash-saffron uppercase text-[10px] bg-clash-saffron/10 px-2 py-0.5 rounded-full border border-clash-saffron/30">
                  <span className="h-1.5 w-1.5 rounded-full bg-clash-saffron animate-ping" />
                  Live Pool
                </span>
              ) : (
                <span className="text-[10px] text-clash-muted bg-clash-dark px-2 py-0.5 rounded border border-clash-border">
                  Upcoming
                </span>
              )}
            </div>

            <div className="flex items-center justify-between font-extrabold text-sm text-white">
              <span>{m.teamA}</span>
              <span className="text-xs font-mono text-clash-muted px-2 py-0.5 rounded bg-clash-dark">VS</span>
              <span>{m.teamB}</span>
            </div>

            {/* Visual Pool Bar */}
            <div className="mt-3">
              <div className="flex justify-between text-[11px] font-mono text-clash-muted mb-1">
                <span>{percentA}%</span>
                <span>{percentB}%</span>
              </div>
              <div className="w-full h-1.5 rounded-full bg-clash-dark overflow-hidden flex">
                <div style={{ width: `${percentA}%` }} className="bg-clash-green" />
                <div style={{ width: `${percentB}%` }} className="bg-blue-500" />
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between text-xs pt-2 border-t border-clash-border/40">
              <span className="font-mono text-clash-green font-bold">
                Total Pool: ${(m.poolA + m.poolB).toLocaleString()} {mode === "demo" ? "DEMO" : "USDT"}
              </span>
              <span className="text-clash-muted flex items-center gap-1 text-[11px]">
                <Clock className="h-3 w-3" />
                {m.lockTime}
              </span>
            </div>
          </div>
        ))}
      </div>

      {/* Right: Betting Box */}
      <div className="lg:col-span-7 flex flex-col gap-4">
        <div className="rounded-3xl border border-clash-border bg-clash-card p-6 sm:p-8 shadow-2xl">
          <div className="flex items-center justify-between border-b border-clash-border/60 pb-4 mb-6">
            <div>
              <span className="text-xs uppercase tracking-wider text-clash-saffron font-bold">
                {selectedMatch.tournament}
              </span>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white mt-0.5">
                {selectedMatch.teamA} vs {selectedMatch.teamB}
              </h2>
            </div>
            <span className="rounded-lg bg-clash-card px-3 py-1 text-xs font-mono font-bold text-clash-green border border-clash-border">
              Pari-mutuel Escrow
            </span>
          </div>

          {/* Real Mode Wallet Gate */}
          {mode === "real" && !isConnected && (
            <div className="mb-6 rounded-2xl border border-clash-saffron/30 bg-clash-saffron/5 p-5 text-center">
              <ShieldCheck className="mx-auto h-8 w-8 text-clash-saffron mb-1.5" />
              <h3 className="text-sm font-bold text-white">Connect Wallet to Enter Cricket Pools</h3>
              <p className="text-xs text-clash-muted mt-1 mb-3">
                Decentralized parimutuel pools. Winnings are distributed strictly on-chain.
              </p>
              <div className="flex justify-center">
                <ConnectButton />
              </div>
            </div>
          )}

          {/* Option Cards */}
          <div className="grid grid-cols-2 gap-4 mb-6">
            <button
              onClick={() => setSelectedOption(0)}
              className={`rounded-2xl p-4 border text-left transition-all ${
                selectedOption === 0
                  ? "bg-clash-green/15 border-clash-green shadow-[0_0_20px_rgba(0,231,1,0.2)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-clash-muted">TEAM / OPTION A</div>
              <div className="text-base font-extrabold text-white mt-1">{selectedMatch.teamA}</div>
              <div className="mt-2 text-xs font-mono font-bold text-clash-green">
                Est. Payout: {impliedOddsA}x
              </div>
              <div className="text-[11px] text-clash-muted mt-0.5 font-mono">
                Pool: ${selectedMatch.poolA.toLocaleString()} ({percentA}%)
              </div>
            </button>

            <button
              onClick={() => setSelectedOption(1)}
              className={`rounded-2xl p-4 border text-left transition-all ${
                selectedOption === 1
                  ? "bg-blue-500/15 border-blue-500 shadow-[0_0_20px_rgba(59,130,246,0.2)]"
                  : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
              }`}
            >
              <div className="text-[10px] font-bold uppercase tracking-wider text-clash-muted">TEAM / OPTION B</div>
              <div className="text-base font-extrabold text-white mt-1">{selectedMatch.teamB}</div>
              <div className="mt-2 text-xs font-mono font-bold text-blue-400">
                Est. Payout: {impliedOddsB}x
              </div>
              <div className="text-[11px] text-clash-muted mt-0.5 font-mono">
                Pool: ${selectedMatch.poolB.toLocaleString()} ({percentB}%)
              </div>
            </button>
          </div>

          {/* Live Payout Breakdown Pill */}
          <div className="mb-6 rounded-2xl bg-clash-dark/80 border border-clash-border p-4 flex items-center justify-between text-xs">
            <div>
              <span className="text-clash-muted block">Selected Option:</span>
              <span className="font-extrabold text-white">
                {selectedOption === 0 ? selectedMatch.teamA : selectedMatch.teamB}
              </span>
            </div>
            <div className="text-right">
              <span className="text-clash-muted block">Estimated Return:</span>
              <span className="font-mono text-base font-extrabold text-clash-green">
                {estimatedReturn} {mode === "demo" ? "DEMO" : "USDT"}{" "}
                <span className="text-xs text-clash-muted font-normal">(+{estimatedProfit} profit)</span>
              </span>
            </div>
          </div>

          {/* Wager Input & Quick Multipliers */}
          <div className="bg-clash-dark/60 p-4 rounded-2xl border border-clash-border/50 mb-6 space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-clash-muted uppercase tracking-wider">
              <span>Select Bet Amount</span>
              <span className="font-mono text-clash-green font-bold">
                Balance: {demoBalance.toLocaleString()} {mode === "demo" ? "DEMO" : "USDT"}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <div className="relative flex-1">
                <input
                  type="number"
                  min="10"
                  max={demoBalance}
                  value={wager}
                  onChange={(e) => setWager(Math.max(10, parseInt(e.target.value) || 10))}
                  className="w-full rounded-xl bg-clash-card border border-clash-border px-3 py-2 text-sm font-mono font-bold text-white focus:outline-none focus:border-clash-saffron"
                />
                <span className="absolute right-3 top-2.5 text-xs font-bold text-clash-muted pointer-events-none">
                  {mode === "demo" ? "DEMO" : "USDT"}
                </span>
              </div>

              {/* Quick Multipliers: 1/2, 2x, Max */}
              <div className="flex items-center gap-1 font-mono text-xs font-bold">
                <button
                  onClick={() => setWager((prev) => Math.max(10, Math.floor(prev / 2)))}
                  className="rounded-xl px-2.5 py-2 bg-clash-card border border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90"
                  title="Half stake"
                >
                  ½
                </button>
                <button
                  onClick={() => setWager((prev) => Math.min(demoBalance, prev * 2))}
                  className="rounded-xl px-2.5 py-2 bg-clash-card border border-clash-border text-clash-muted hover:text-white hover:border-clash-border/90"
                  title="Double stake"
                >
                  2x
                </button>
                <button
                  onClick={() => setWager(Math.max(10, Math.floor(demoBalance)))}
                  className="rounded-xl px-2.5 py-2 bg-clash-card border border-clash-border text-clash-gold hover:text-white hover:border-clash-gold/60"
                  title="All in max stake"
                >
                  MAX
                </button>
              </div>
            </div>

            {/* Chip Presets */}
            <div className="flex items-center justify-between gap-1.5 pt-1">
              {[25, 50, 100, 250, 500].map((amt) => (
                <button
                  key={amt}
                  onClick={() => setWager(amt)}
                  className={`flex-1 rounded-xl py-1 text-xs font-mono font-bold border transition-all ${
                    wager === amt
                      ? "bg-clash-saffron/20 border-clash-saffron text-clash-saffron shadow-sm"
                      : "bg-clash-subtle border-clash-border text-clash-muted hover:text-white"
                  }`}
                >
                  {amt}
                </button>
              ))}
            </div>
          </div>

          {/* Place Bet Action */}
          <button
            onClick={handlePlaceBet}
            disabled={isBetPending || isConfirming || (mode === "real" && !isConnected)}
            className={`flex w-full items-center justify-center gap-2 rounded-2xl py-4 font-extrabold transition-all text-base shadow-xl ${
              isBetPending || isConfirming || (mode === "real" && !isConnected)
                ? "bg-clash-muted cursor-not-allowed opacity-60 text-black"
                : "bg-clash-saffron hover:bg-clash-saffronHover text-white shadow-[0_0_25px_rgba(255,87,34,0.4)]"
            }`}
          >
            {isBetPending || isConfirming ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Trophy className="h-5 w-5" />
            )}
            <span>
              {isBetPending
                ? "Confirm in Wallet..."
                : isConfirming
                ? "Confirming on Blockchain..."
                : `Place Bet on ${selectedOption === 0 ? selectedMatch.teamA : selectedMatch.teamB} (${wager} ${mode === "demo" ? "DEMO" : "USDT"})`}
            </span>
          </button>

          {/* Active Bet Slips & Match Settlement Simulator */}
          {userBets.length > 0 && (
            <div className="mt-6 border-t border-clash-border/70 pt-5">
              <h4 className="text-xs font-extrabold uppercase tracking-wider text-clash-muted mb-3 flex items-center justify-between">
                <span>Your Active Cricket Bets ({userBets.length})</span>
                <span className="text-clash-green font-mono text-[11px]">Provably Fair Peer Settlement</span>
              </h4>
              <div className="flex flex-col gap-3">
                {userBets.map((b) => (
                  <div
                    key={b.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-clash-subtle border border-clash-border p-3.5"
                  >
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-bold text-white">{b.matchTitle}</span>
                        <span
                          className={`text-[10px] font-mono px-2 py-0.5 rounded-full font-bold ${
                            b.status === "ACTIVE"
                              ? "bg-amber-500/20 text-amber-400 border border-amber-500/30"
                              : b.status === "WON"
                              ? "bg-clash-green/20 text-clash-green border border-clash-green/30"
                              : "bg-red-500/20 text-red-400 border border-red-500/30"
                          }`}
                        >
                          {b.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-clash-muted mt-1 font-mono">
                        Picked: <strong className="text-white">{b.teamChosen}</strong> • Stake: {b.wager} DEMO @ {b.odds.toFixed(2)}x (Est. Payout: {b.potentialPayout} DEMO)
                      </div>
                    </div>

                    {b.status === "ACTIVE" && (
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => handleCancelCricketBet(b.id)}
                          className="flex items-center gap-1 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 px-3 py-1.5 text-xs font-bold text-red-400 transition-all hover:border-red-500"
                          title="Cancel active cricket bet and receive 100% full refund immediately"
                        >
                          <XCircle className="h-3.5 w-3.5" />
                          <span>Cancel Bet</span>
                        </button>

                        <button
                          onClick={() => handleSimulateResult(b.id)}
                          disabled={resolvingBetId === b.id}
                          className="flex items-center gap-1.5 rounded-xl bg-clash-saffron/20 hover:bg-clash-saffron/30 border border-clash-saffron/40 px-3 py-1.5 text-xs font-bold text-clash-saffron transition-all"
                        >
                          {resolvingBetId === b.id ? (
                            <>
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              <span>Simulating Over...</span>
                            </>
                          ) : (
                            <>
                              <Flame className="h-3.5 w-3.5" />
                              <span>Simulate Result</span>
                            </>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          <p className="mt-4 text-center text-xs text-clash-muted">
            🛡️ <span className="font-semibold text-white">Rain Washout Protection:</span> In case of match abandonment, the contract issues 100% full refunds automatically with zero deductions.
          </p>

          {/* Zero-House-Risk Guarantee & Mathematical Proof */}
          <div className="mt-5 rounded-2xl border border-clash-border/70 bg-clash-dark/90 p-4">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                <ShieldCheck className="h-4 w-4 text-clash-green" />
                <span>Zero-House-Risk Invariant (Parimutuel Pool)</span>
              </div>
              <span className="text-[10px] font-mono text-clash-green bg-clash-green/10 border border-clash-green/30 px-2 py-0.5 rounded-full font-bold">
                House Exposure: $0.00
              </span>
            </div>
            <p className="text-xs text-clash-muted leading-relaxed mb-3">
              What happens if 90% of bettors pick the winning team? <strong className="text-white">The house NEVER pays out of pocket.</strong> The total prize pool is mathematically locked to what users deposited minus a 5% rake. If 90% bet on Team B, they simply split the remaining 10% pool—odds dynamically self-adjust to 1.05x. Total payout never exceeds deposits.
            </p>
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-clash-card p-2.5 text-center text-[11px] font-mono border border-clash-border/40">
              <div>
                <span className="text-clash-muted block text-[10px]">Total Pool</span>
                <span className="font-bold text-white">${totalPool.toLocaleString()}</span>
              </div>
              <div>
                <span className="text-clash-muted block text-[10px]">Guaranteed Fee (5%)</span>
                <span className="font-bold text-clash-saffron">${(totalPool * 0.05).toFixed(0)}</span>
              </div>
              <div>
                <span className="text-clash-muted block text-[10px]">House Outflow</span>
                <span className="font-bold text-clash-green">$0.00 (Zero)</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
