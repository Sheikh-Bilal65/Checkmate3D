import { NextRequest, NextResponse } from "next/server";
import { nanoEngineSequencer } from "@/lib/engine/sequencer";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const triggerCount = Math.min(5000, Math.max(10, Number(body.triggerCount) || 1000));

    const benchmark = await nanoEngineSequencer.runStressTest(triggerCount);

    return NextResponse.json({
      success: true,
      testName: `NanoEngine Microsecond Stress Test (${triggerCount} concurrent triggers)`,
      benchmark,
    });
  } catch (error: any) {
    return NextResponse.json(
      { success: false, error: error.message || "Stress test execution failed" },
      { status: 500 }
    );
  }
}
