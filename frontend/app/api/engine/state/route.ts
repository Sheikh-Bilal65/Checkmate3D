import { NextResponse } from "next/server";
import { nanoEngineSequencer } from "@/lib/engine/sequencer";

export const runtime = "nodejs";

export async function GET() {
  try {
    const stats = nanoEngineSequencer.getStats();

    return NextResponse.json({
      status: "HEALTHY",
      engine: "NanoEngine v1.0 (High-Throughput Micro-Trigger Sequencer)",
      serverTime: new Date().toISOString(),
      stats,
    });
  } catch (error: any) {
    return NextResponse.json(
      { status: "ERROR", error: error.message },
      { status: 500 }
    );
  }
}
