"use client";

import { useState } from "react";
import { BadgeCheck, PenLine } from "lucide-react";

export type ResearcherSignature = { verified: true; txHash: string; sender: string; explorerUrl: string; verifiedAt: string };

type Props = {
  programId: string;
  submissionId: string;
  authorId: string;
  commitmentDigest?: string | null;
  researcherSignature?: ResearcherSignature | null;
  walletAccount: string;
  csrfToken: string;
  onSigned: () => void;
};

type WalletProvider = { sendTransaction: (account: string, type: number, payload: unknown) => Promise<string> };

/**
 * Issue #71: the researcher registers the exact submission commitment bytes from their own
 * Concordium wallet. The server then checks on-chain that the sender is the signed-in author and
 * that the registered bytes equal the commitment, so the provenance no longer rests only on Auditor.
 */
export function CommitmentCoSign({ programId, submissionId, authorId, commitmentDigest, researcherSignature, walletAccount, csrfToken, onSigned }: Props) {
  const [state, setState] = useState<"idle" | "wallet" | "confirming">("idle");
  const [error, setError] = useState("");
  if (!commitmentDigest) return null;

  async function cosign() {
    setError(""); setState("wallet");
    try {
      const anchors = await fetch(`/v1/programs/${programId}/submissions/${submissionId}/anchors`, { credentials: "same-origin", cache: "no-store" });
      const chain = await anchors.json();
      const payload: string | undefined = chain.finding?.find((entry: { kind: string }) => entry.kind === "sub")?.payload;
      if (!anchors.ok || !payload) throw new Error(chain.error || "Commitment payload is not available yet.");
      const [{ detectConcordiumProvider }, { AccountTransactionType, DataBlob }] = await Promise.all([
        import("@concordium/browser-wallet-api-helpers"), import("@concordium/web-sdk")]);
      const provider = await detectConcordiumProvider(2000) as unknown as WalletProvider;
      const bytes = new TextEncoder().encode(payload);
      const txHash = await provider.sendTransaction(walletAccount, AccountTransactionType.RegisterData,
        { data: new DataBlob(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer) });
      setState("confirming");
      // The server only accepts a finalized transaction; poll while it is pending.
      for (let attempt = 0; attempt < 30; attempt++) {
        const response = await fetch(`/v1/programs/${programId}/submissions/${submissionId}/commitment-signature`, {
          method: "POST", credentials: "same-origin",
          headers: { "content-type": "application/json", "x-auditor-csrf": csrfToken }, body: JSON.stringify({ txHash }),
        });
        const body = await response.json().catch(() => ({}));
        if (response.ok) { onSigned(); setState("idle"); return; }
        if (response.status !== 409 || !/not finalized/.test(body.error ?? "")) throw new Error(body.error || "Co-signature could not be verified.");
        await new Promise(resolve => setTimeout(resolve, 3000));
      }
      throw new Error("Transaction was not finalized in time. Try again with the same transaction later.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Wallet co-signing failed.");
      setState("idle");
    }
  }

  return <div className="cosign" data-testid="commitment-cosign">
    <p className="mono-data">Commitment {commitmentDigest.slice(0, 16)}…</p>
    {researcherSignature?.verified ? (
      <p className="cosign-ok"><BadgeCheck size={14} aria-hidden="true" /> Co-signed by researcher wallet {researcherSignature.sender.slice(0, 8)}… ·{" "}
        <a href={researcherSignature.explorerUrl} target="_blank" rel="noopener noreferrer">tx {researcherSignature.txHash.slice(0, 12)}…</a></p>
    ) : walletAccount && walletAccount === authorId ? (
      <button type="button" className="site-action focus-ring" disabled={state !== "idle"} onClick={() => void cosign()}>
        <PenLine size={14} aria-hidden="true" />
        {state === "wallet" ? "Approve in your wallet…" : state === "confirming" ? "Waiting for finalization…" : "Co-sign commitment with my Concordium wallet"}
      </button>
    ) : (
      <p className="cosign-pending">Platform-anchored only. Not yet co-signed by the researcher&apos;s wallet.</p>
    )}
    {error && <p role="alert" className="draft-error">{error}</p>}
  </div>;
}
