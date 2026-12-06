"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, ShieldCheck, X } from "lucide-react";
import type { OrbitProof } from "@/components/games/OrbitCrash3D";
import { deriveCrashMultiplier, deriveMinePositions, sha256Hex } from "@/lib/localFairness";

interface FairnessDialogProps {
  proof: OrbitProof | null;
  onClose: () => void;
}

export function FairnessDialog({ proof, onClose }: FairnessDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [verifiedHash, setVerifiedHash] = useState("");
  const [computedOutcome, setComputedOutcome] = useState("");
  const [hashMatches, setHashMatches] = useState<boolean | null>(null);

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    setVerifiedHash("");
    setComputedOutcome("");
    setHashMatches(null);
    if (proof && !dlg.open) dlg.showModal();
    else if (!proof && dlg.open) dlg.close();
  }, [proof]);

  // Fallback light-dismiss for Safari when closedby="any" is unsupported
  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg || "closedBy" in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => { pressedOutside = isOutside(e); };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) onClose();
    };
    dlg.addEventListener("pointerdown", onDown);
    dlg.addEventListener("pointerup", onUp);
    return () => {
      dlg.removeEventListener("pointerdown", onDown);
      dlg.removeEventListener("pointerup", onUp);
    };
  }, [onClose]);

  const handleVerify = async () => {
    if (!proof?.serverSeed) return;
    const digest = await sha256Hex(proof.serverSeed);
    setVerifiedHash(digest);
    setHashMatches(digest === proof.serverSeedHash);
    if (proof.roundId.startsWith("min_")) {
      const mines = await deriveMinePositions(proof.serverSeed, proof.clientSeed, proof.nonce || 3);
      setComputedOutcome(`Mine tile indices (0–24): ${mines.join(", ")}`);
    } else {
      const mult = await deriveCrashMultiplier(proof.serverSeed, proof.clientSeed, proof.nonce);
      setComputedOutcome(`Derived crash altitude: ${mult.toFixed(2)}x`);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      className="clash-dialog fairness-dialog"
      aria-labelledby="fairness-dialog-title"
      {...({ closedby: "any" } as Record<string, string>)}
      onClose={onClose}
    >
      <div className="dialog-header">
        <h1 id="fairness-dialog-title">
          <ShieldCheck size={18} aria-hidden="true" /> Provably Fair Verification
        </h1>
        <button type="button" className="btn-icon-sm" onClick={onClose} aria-label="Close fairness dialog">
          <X size={16} />
        </button>
      </div>

      {proof && (
        <div className="fairness-body">
          <div className="fairness-field">
            <span>Round ID</span>
            <code>{proof.roundId}</code>
          </div>
          <div className="fairness-field">
            <span>Committed Server Seed Hash (SHA-256)</span>
            <code>{proof.serverSeedHash}</code>
          </div>
          <div className="fairness-field">
            <span>Client Seed / Parameter</span>
            <code>{proof.clientSeed} (nonce: {proof.nonce})</code>
          </div>
          <div className="fairness-field">
            <span>Revealed Server Seed</span>
            <code>{proof.serverSeed ? proof.serverSeed : "Hidden until round finishes (anti-cheat locked)"}</code>
          </div>

          {proof.serverSeed ? (
            <>
              <button type="button" className="btn-launch-lg" onClick={handleVerify}>
                Verify SHA-256 Cryptographic Proof
              </button>
              {verifiedHash && (
                <div className={`fairness-result ${hashMatches ? "is-valid" : "is-invalid"}`}>
                  <CheckCircle2 size={16} aria-hidden="true" />
                  <div>
                    <strong>{hashMatches ? "Verified: Server seed matches initial hash!" : "Hash mismatch"}</strong>
                    <p>{computedOutcome}</p>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="fairness-note">
              The server committed to the SHA-256 hash above before this round began. Once the round settles, the raw server seed is revealed here so you can verify zero tampering.
            </p>
          )}
        </div>
      )}
    </dialog>
  );
}
