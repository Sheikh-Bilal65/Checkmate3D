import { NextRequest, NextResponse } from "next/server";
import { nanoEngineSequencer, MicroTrigger } from "@/lib/engine/sequencer";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();

    const {
      userId = "demo-user-1",
      gameId = "coinflip",
      roundNumber = 482,
      action = "BET",
      option = "Heads",
      amount = 50,
      idempotencyKey = `idemp-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
    } = body;

    const trigger: MicroTrigger = {
      id: `trig-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`,
      idempotencyKey,
      userId,
      gameId,
      roundNumber,
      action,
      option,
      amount: Number(amount),
      clientTimestampUs: Date.now() * 1000,
    };

    const receipt = await nanoEngineSequencer.submitTrigger(trigger);

    return NextResponse.json(receipt, {
      status: receipt.success ? 200 : 400,
      headers: {
        "X-Engine-Latency-Us": receipt.executionDurationUs.toString(),
        "X-Engine-Timestamp": receipt.serverTimestampUs.toString(),
      },
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Engine trigger failed" },
      { status: 500 }
    );
  }
}
