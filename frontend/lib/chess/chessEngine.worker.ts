import type { ChessVariant } from "@/lib/telegram";
import { analyzePosition, type AiTier } from "./engine";

self.onmessage = (
  event: MessageEvent<{
    id: number;
    fen: string;
    tier: AiTier;
    variant?: ChessVariant;
    checks?: { whiteChecks: number; blackChecks: number };
  }>
) => {
  const { id, fen, tier, variant = "standard", checks } = event.data;
  try {
    const result = analyzePosition(fen, tier, variant, checks);
    self.postMessage({ id, result });
  } catch (err) {
    self.postMessage({ id, result: null, error: err instanceof Error ? err.message : "Engine failure" });
  }
};
