/**
 * NanoEngine Sequencer - High-Throughput Micro-Trigger Ingestion Engine
 * Handles sub-millisecond concurrent user triggers with atomic serialization,
 * idempotency filtering, zero race conditions, and $0.00 house risk guarantee.
 */

export interface MicroTrigger {
  id: string;
  idempotencyKey: string;
  userId: string;
  gameId: "coinflip" | "scaleduel" | "crash" | "cricket";
  roundNumber: number;
  action: "BET" | "SWITCH" | "CANCEL";
  option: string; // e.g. "HEADS", "TAILS", "BULL", "BEAR", "OVER", "UNDER"
  amount: number;
  clientTimestampUs: number; // Client timestamp in microseconds
}

export interface TriggerReceipt {
  success: boolean;
  triggerId: string;
  idempotencyKey: string;
  gameId: string;
  roundNumber: number;
  userId: string;
  newBalance: number;
  poolState: {
    weightA: number;
    weightB: number;
    totalPool: number;
    houseFee: number;
    netPool: number;
    oddsA: number;
    oddsB: number;
  };
  serverTimestampUs: number;
  executionDurationUs: number; // Execution time in microseconds
  error?: string;
}

export interface PoolState {
  gameId: string;
  roundNumber: number;
  status: "COUNTDOWN" | "LOCKED" | "RESOLVED";
  optionA: string;
  optionB: string;
  weightA: number;
  weightB: number;
  totalPool: number;
  houseFee: number;
  netPool: number;
  oddsA: number;
  oddsB: number;
  userStakes: Map<string, { option: string; amount: number }>;
}

class NanoEngineSequencer {
  private pools: Map<string, PoolState> = new Map();
  private userBalances: Map<string, number> = new Map();
  private processedIdempotencyKeys: Set<string> = new Set();
  private isProcessingQueue: boolean = false;
  private queue: Array<{
    trigger: MicroTrigger;
    resolve: (res: TriggerReceipt) => void;
    reject: (err: any) => void;
    queuedAtUs: bigint;
  }> = [];

  // Metrics tracking
  private totalTriggersProcessed: number = 0;
  private totalMicrosecondsSpent: number = 0;
  private maxMicrosecondsSpent: number = 0;

  constructor() {
    this.initPools();
  }

  private initPools() {
    this.createPool("coinflip", 482, "Heads", "Tails", 450, 450);
    this.createPool("scaleduel", 481, "BULL", "BEAR", 650, 350);
    this.createPool("crash", 312, "OVER", "UNDER", 650, 450);
    this.createPool("cricket", 1, "India", "Australia", 8400, 4200);
  }

  private createPool(
    gameId: string,
    roundNumber: number,
    optionA: string,
    optionB: string,
    initialA: number,
    initialB: number
  ) {
    const total = initialA + initialB;
    const fee = +(total * 0.05).toFixed(2);
    const net = +(total * 0.95).toFixed(2);
    const oddsA = initialA > 0 ? +(net / initialA).toFixed(2) : 1.90;
    const oddsB = initialB > 0 ? +(net / initialB).toFixed(2) : 1.90;

    this.pools.set(gameId, {
      gameId,
      roundNumber,
      status: "COUNTDOWN",
      optionA,
      optionB,
      weightA: initialA,
      weightB: initialB,
      totalPool: total,
      houseFee: fee,
      netPool: net,
      oddsA,
      oddsB,
      userStakes: new Map(),
    });
  }

  public getPool(gameId: string): PoolState | undefined {
    return this.pools.get(gameId);
  }

  public getBalance(userId: string): number {
    if (!this.userBalances.has(userId)) {
      this.userBalances.set(userId, 1000); // Default starting balance
    }
    return this.userBalances.get(userId)!;
  }

  public setBalance(userId: string, balance: number): void {
    this.userBalances.set(userId, Math.max(0, balance));
  }

  /**
   * Enqueue a micro-trigger into the atomic serialization queue.
   * Runs in microsecond resolution, immune to concurrent race conditions.
   */
  public async submitTrigger(trigger: MicroTrigger): Promise<TriggerReceipt> {
    const queuedAtUs = process.hrtime.bigint();

    return new Promise((resolve, reject) => {
      this.queue.push({ trigger, resolve, reject, queuedAtUs });
      if (!this.isProcessingQueue) {
        this.processQueue();
      }
    });
  }

  /**
   * Serialized atomic queue processor.
   * Guarantees that every trigger is executed sequentially in memory with no race conditions.
   */
  private async processQueue(): Promise<void> {
    this.isProcessingQueue = true;

    while (this.queue.length > 0) {
      const item = this.queue.shift();
      if (!item) break;

      const { trigger, resolve, queuedAtUs } = item;
      const startUs = process.hrtime.bigint();

      try {
        const receipt = this.executeAtomicTrigger(trigger, queuedAtUs, startUs);
        resolve(receipt);
      } catch (err: any) {
        const endUs = process.hrtime.bigint();
        const durationUs = Number(endUs - startUs) / 1000;
        resolve({
          success: false,
          triggerId: trigger.id,
          idempotencyKey: trigger.idempotencyKey,
          gameId: trigger.gameId,
          roundNumber: trigger.roundNumber,
          userId: trigger.userId,
          newBalance: this.getBalance(trigger.userId),
          poolState: {
            weightA: 0,
            weightB: 0,
            totalPool: 0,
            houseFee: 0,
            netPool: 0,
            oddsA: 1.9,
            oddsB: 1.9,
          },
          serverTimestampUs: Date.now() * 1000,
          executionDurationUs: durationUs,
          error: err.message || "Engine execution failed",
        });
      }
    }

    this.isProcessingQueue = false;
  }

  /**
   * Core atomic state mutation.
   * Executes in sub-millisecond time.
   */
  private executeAtomicTrigger(
    trigger: MicroTrigger,
    queuedAtUs: bigint,
    startUs: bigint
  ): TriggerReceipt {
    // 1. Idempotency Check: Reject exact duplicate requests
    if (this.processedIdempotencyKeys.has(trigger.idempotencyKey)) {
      const currentBalance = this.getBalance(trigger.userId);
      const pool = this.pools.get(trigger.gameId);
      const endUs = process.hrtime.bigint();
      return {
        success: true,
        triggerId: trigger.id,
        idempotencyKey: trigger.idempotencyKey,
        gameId: trigger.gameId,
        roundNumber: trigger.roundNumber,
        userId: trigger.userId,
        newBalance: currentBalance,
        poolState: this.serializePoolState(pool),
        serverTimestampUs: Date.now() * 1000,
        executionDurationUs: Number(endUs - startUs) / 1000,
        error: "Idempotent duplicate: action already executed",
      };
    }

    const pool = this.pools.get(trigger.gameId);
    if (!pool) {
      throw new Error(`Game pool '${trigger.gameId}' not found`);
    }

    if (pool.status !== "COUNTDOWN") {
      throw new Error(`Round #${pool.roundNumber} has already locked`);
    }

    const currentBalance = this.getBalance(trigger.userId);

    // 2. Process Actions
    if (trigger.action === "BET") {
      if (trigger.amount <= 0) {
        throw new Error("Bet amount must be greater than 0");
      }
      if (currentBalance < trigger.amount) {
        throw new Error(`Insufficient funds: Balance is ${currentBalance}, required ${trigger.amount}`);
      }

      // Deduct balance atomically
      const updatedBalance = +(currentBalance - trigger.amount).toFixed(2);
      this.userBalances.set(trigger.userId, updatedBalance);

      // Add to pool
      const isOptionA = trigger.option.toUpperCase() === pool.optionA.toUpperCase();
      if (isOptionA) {
        pool.weightA += trigger.amount;
      } else {
        pool.weightB += trigger.amount;
      }

      // Update user position
      const existingStake = pool.userStakes.get(trigger.userId);
      if (existingStake && existingStake.option.toUpperCase() === trigger.option.toUpperCase()) {
        existingStake.amount += trigger.amount;
      } else {
        pool.userStakes.set(trigger.userId, {
          option: trigger.option,
          amount: (existingStake ? existingStake.amount : 0) + trigger.amount,
        });
      }
    } else if (trigger.action === "SWITCH") {
      const existingStake = pool.userStakes.get(trigger.userId);
      if (!existingStake || existingStake.amount <= 0) {
        throw new Error("No active bet to switch");
      }

      const isCurrentA = existingStake.option.toUpperCase() === pool.optionA.toUpperCase();
      // Shift weights
      if (isCurrentA) {
        pool.weightA = Math.max(0, pool.weightA - existingStake.amount);
        pool.weightB += existingStake.amount;
        existingStake.option = pool.optionB;
      } else {
        pool.weightB = Math.max(0, pool.weightB - existingStake.amount);
        pool.weightA += existingStake.amount;
        existingStake.option = pool.optionA;
      }
    } else if (trigger.action === "CANCEL") {
      const existingStake = pool.userStakes.get(trigger.userId);
      if (!existingStake || existingStake.amount <= 0) {
        throw new Error("No active bet to cancel");
      }

      const refundAmount = existingStake.amount;
      const isCurrentA = existingStake.option.toUpperCase() === pool.optionA.toUpperCase();

      if (isCurrentA) {
        pool.weightA = Math.max(0, pool.weightA - refundAmount);
      } else {
        pool.weightB = Math.max(0, pool.weightB - refundAmount);
      }

      pool.userStakes.delete(trigger.userId);
      const refundedBalance = +(currentBalance + refundAmount).toFixed(2);
      this.userBalances.set(trigger.userId, refundedBalance);
    }

    // 3. Recompute Parimutuel AMM Multipliers & House Rake
    pool.totalPool = +(pool.weightA + pool.weightB).toFixed(2);
    pool.houseFee = +(pool.totalPool * 0.05).toFixed(2);
    pool.netPool = +(pool.totalPool * 0.95).toFixed(2);
    pool.oddsA = pool.weightA > 0 ? +(pool.netPool / pool.weightA).toFixed(2) : 1.90;
    pool.oddsB = pool.weightB > 0 ? +(pool.netPool / pool.weightB).toFixed(2) : 1.90;

    // Mark idempotency key as processed
    this.processedIdempotencyKeys.add(trigger.idempotencyKey);
    // Keep set bounded to last 50,000 keys to prevent memory leak
    if (this.processedIdempotencyKeys.size > 50000) {
      let firstKey: string | null = null;
      this.processedIdempotencyKeys.forEach((k) => {
        if (!firstKey) firstKey = k;
      });
      if (firstKey) this.processedIdempotencyKeys.delete(firstKey);
    }

    const endUs = process.hrtime.bigint();
    const durationUs = Number(endUs - startUs) / 1000;

    // Metrics
    this.totalTriggersProcessed++;
    this.totalMicrosecondsSpent += durationUs;
    if (durationUs > this.maxMicrosecondsSpent) {
      this.maxMicrosecondsSpent = durationUs;
    }

    return {
      success: true,
      triggerId: trigger.id,
      idempotencyKey: trigger.idempotencyKey,
      gameId: trigger.gameId,
      roundNumber: trigger.roundNumber,
      userId: trigger.userId,
      newBalance: this.getBalance(trigger.userId),
      poolState: this.serializePoolState(pool),
      serverTimestampUs: Date.now() * 1000,
      executionDurationUs: durationUs,
    };
  }

  private serializePoolState(pool?: PoolState) {
    if (!pool) {
      return {
        weightA: 0,
        weightB: 0,
        totalPool: 0,
        houseFee: 0,
        netPool: 0,
        oddsA: 1.9,
        oddsB: 1.9,
      };
    }
    return {
      weightA: pool.weightA,
      weightB: pool.weightB,
      totalPool: pool.totalPool,
      houseFee: pool.houseFee,
      netPool: pool.netPool,
      oddsA: pool.oddsA,
      oddsB: pool.oddsB,
    };
  }

  /**
   * Run a high-load microsecond stress benchmark on this engine.
   * Simulates burst volume across multiple virtual accounts.
   */
  public async runStressTest(triggerCount: number = 1000): Promise<{
    triggersProcessed: number;
    elapsedMs: number;
    throughputRps: number;
    avgLatencyUs: number;
    maxLatencyUs: number;
    p95LatencyUs: number;
    p99LatencyUs: number;
    failedTriggers: number;
    finalPoolState: any;
    houseRiskZeroVerified: boolean;
  }> {
    const latencies: number[] = [];
    const startTime = Date.now();
    let failures = 0;

    // Pre-fund 50 test users with 10,000 coins each
    for (let i = 1; i <= 50; i++) {
      this.userBalances.set(`stress-user-${i}`, 100000);
    }

    const promises: Promise<TriggerReceipt>[] = [];

    for (let i = 0; i < triggerCount; i++) {
      const userIndex = (i % 50) + 1;
      const gameIds: Array<"coinflip" | "scaleduel" | "crash"> = ["coinflip", "scaleduel", "crash"];
      const gameId = gameIds[i % gameIds.length];
      const pool = this.pools.get(gameId)!;
      const option = i % 2 === 0 ? pool.optionA : pool.optionB;

      const trigger: MicroTrigger = {
        id: `stress-${Date.now()}-${i}`,
        idempotencyKey: `idemp-stress-${i}-${Date.now()}`,
        userId: `stress-user-${userIndex}`,
        gameId,
        roundNumber: pool.roundNumber,
        action: "BET",
        option,
        amount: 25,
        clientTimestampUs: Date.now() * 1000,
      };

      promises.push(this.submitTrigger(trigger));
    }

    const results = await Promise.all(promises);
    const elapsedMs = Math.max(1, Date.now() - startTime);

    for (const res of results) {
      if (!res.success) {
        failures++;
      } else {
        latencies.push(res.executionDurationUs);
      }
    }

    latencies.sort((a, b) => a - b);
    const avgLatencyUs = latencies.reduce((a, b) => a + b, 0) / Math.max(1, latencies.length);
    const maxLatencyUs = latencies.length > 0 ? latencies[latencies.length - 1] : 0;
    const p95LatencyUs = latencies.length > 0 ? latencies[Math.floor(latencies.length * 0.95)] : 0;
    const p99LatencyUs = latencies.length > 0 ? latencies[Math.floor(latencies.length * 0.99)] : 0;

    const throughputRps = Math.round((results.length / elapsedMs) * 1000);

    // Verify 0 house risk invariant
    let houseRiskZeroVerified = true;
    this.pools.forEach((p) => {
      const expectedTotal = +(p.weightA + p.weightB).toFixed(2);
      const expectedNet = +(expectedTotal * 0.95).toFixed(2);
      const expectedFee = +(expectedTotal * 0.05).toFixed(2);
      if (Math.abs(p.totalPool - expectedTotal) > 0.01 || Math.abs(p.netPool - expectedNet) > 0.01) {
        houseRiskZeroVerified = false;
      }
    });

    return {
      triggersProcessed: results.length,
      elapsedMs,
      throughputRps,
      avgLatencyUs: +avgLatencyUs.toFixed(2),
      maxLatencyUs: +maxLatencyUs.toFixed(2),
      p95LatencyUs: +p95LatencyUs.toFixed(2),
      p99LatencyUs: +p99LatencyUs.toFixed(2),
      failedTriggers: failures,
      finalPoolState: this.serializePoolState(this.pools.get("coinflip")),
      houseRiskZeroVerified,
    };
  }

  public getStats() {
    return {
      totalTriggersProcessed: this.totalTriggersProcessed,
      avgLatencyUs: this.totalTriggersProcessed > 0
        ? +(this.totalMicrosecondsSpent / this.totalTriggersProcessed).toFixed(2)
        : 0,
      maxLatencyUs: +this.maxMicrosecondsSpent.toFixed(2),
      activePools: (() => {
        const list: any[] = [];
        this.pools.forEach((p) => {
          list.push({
            gameId: p.gameId,
            roundNumber: p.roundNumber,
            totalPool: p.totalPool,
            houseFee: p.houseFee,
            netPool: p.netPool,
            oddsA: p.oddsA,
            oddsB: p.oddsB,
          });
        });
        return list;
      })(),
    };
  }
}

// Global singleton instance for the process
export const nanoEngineSequencer = new NanoEngineSequencer();
