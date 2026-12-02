"use client";

import { useCallback, useEffect, useState } from "react";
import { CircleAlert, CircleCheck, CircleDashed, ExternalLink, Link2, Link2Off, RefreshCw } from "lucide-react";

type AnchorStatus = "pending" | "anchored" | "unconfigured" | "failed";
type AnchorEntry = {
  kind: "scope" | "sub" | "rcpt" | "triage" | "retest";
  subject: string;
  digest: string;
  status: AnchorStatus;
  txHash: string | null;
  explorerUrl: string | null;
  reason: string | null;
  createdAt: string;
  anchoredAt: string | null;
};
type ChainResponse = { scope: AnchorEntry[]; finding: AnchorEntry[]; chainLinked: boolean };

const LABELS: Record<AnchorEntry["kind"], { title: string; detail: string }> = {
  scope: { title: "Scope committed", detail: "Source, commit, rules and reward tiers fixed by the team" },
  sub: { title: "Finding submitted", detail: "Salted commitment to the private report + PoC" },
  rcpt: { title: "Verification receipt recorded", detail: "Foundry worker outcome recorded for this run" },
  triage: { title: "Team decision", detail: "Human triage decision and rationale" },
  retest: { title: "Patch retested", detail: "Same PoC against the patched commit" },
};
const STATUS_TEXT: Record<AnchorStatus, string> = {
  anchored: "Anchored on Concordium Testnet",
  pending: "Anchoring…",
  unconfigured: "Not anchored: signer not configured",
  failed: "Anchoring failed",
};
const EXPECTED: AnchorEntry["kind"][] = ["sub", "rcpt", "triage", "retest"];

/**
 * Issue #72: per-finding lifecycle timeline backed by the real anchor chain (#68).
 * Never shows an explorer link unless a transaction hash was actually recorded.
 */
export function LifecycleTimeline({ programId, submissionId, canManage, csrfToken, researcherSignatureTx }: {
  programId: string;
  submissionId: string;
  canManage: boolean;
  csrfToken: string;
  researcherSignatureTx?: string | null;
}) {
  const [chain, setChain] = useState<ChainResponse | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const response = await fetch(`/v1/programs/${programId}/submissions/${submissionId}/anchors`, { credentials: "same-origin", cache: "no-store" })
      .catch(() => null);
    if (!response?.ok) { setUnavailable(true); return null; }
    const body = await response.json() as ChainResponse;
    setChain(body); setUnavailable(false);
    return body;
  }, [programId, submissionId]);

  useEffect(() => {
    const initial = window.setTimeout(() => { void load(); }, 0);
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 3000);
    const onVisibilityChange = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      window.clearTimeout(initial);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [load]);

  async function retry() {
    setRetrying(true); setError("");
    try {
      const response = await fetch(`/v1/programs/${programId}/anchors/retry`, { method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json", "x-auditor-csrf": csrfToken }, body: "{}" });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.reason || body.error || "Anchoring retry failed.");
      await load();
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Anchoring retry failed."); }
    finally { setRetrying(false); }
  }

  if (unavailable || !chain) return null;
  const scope = chain.scope[chain.scope.length - 1];
  const steps = [...(scope ? [scope] : []), ...chain.finding];
  const missing = EXPECTED.filter(kind => !chain.finding.some(entry => entry.kind === kind));
  const retryable = [...chain.scope, ...chain.finding].some(entry => entry.status === "failed" || entry.status === "unconfigured");

  return <section className="lifecycle" aria-labelledby={`lifecycle-${submissionId}`}>
    <div className="lifecycle-head">
      <h3 id={`lifecycle-${submissionId}`}>On-chain record</h3>
      <span className={`lifecycle-link${chain.chainLinked ? " is-ok" : " is-broken"}`}>
        {chain.chainLinked ? <Link2 size={14} aria-hidden="true" /> : <Link2Off size={14} aria-hidden="true" />}
        {chain.chainLinked ? "Every step links to the previous one" : "Chain link broken"}
      </span>
    </div>
    <ol className="lifecycle-steps" aria-label="Concordium lifecycle record">
      {steps.map(entry => {
        const Icon = entry.status === "anchored" ? CircleCheck : entry.status === "pending" ? CircleDashed : CircleAlert;
        const label = LABELS[entry.kind];
        const when = entry.anchoredAt ?? entry.createdAt;
        return <li key={`${entry.kind}-${entry.subject}-${entry.digest}`} className={`lifecycle-step is-${entry.status}`} data-kind={entry.kind}>
          <Icon size={18} aria-hidden="true" className="lifecycle-icon" />
          <div className="lifecycle-body">
            <div className="lifecycle-title"><strong>{label.title}</strong>
              <time dateTime={when}>{new Date(when).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</time></div>
            <p>{label.detail}</p>
            <p className="lifecycle-status"><span>{STATUS_TEXT[entry.status]}</span>
              {entry.status === "anchored" && entry.txHash && entry.explorerUrl && <a href={entry.explorerUrl} target="_blank" rel="noopener noreferrer">
                tx {entry.txHash.slice(0, 10)}… <ExternalLink size={12} aria-hidden="true" /><span className="sr-only"> (opens Concordium explorer)</span></a>}
            </p>
            {entry.kind === "sub" && researcherSignatureTx && <p className="lifecycle-cosign">Also signed by the researcher&apos;s wallet · tx {researcherSignatureTx.slice(0, 10)}…</p>}
            <p className="mono-data lifecycle-digest">digest {entry.digest.slice(0, 16)}…</p>
          </div>
        </li>;
      })}
      {missing.map(kind => <li key={kind} className="lifecycle-step is-future" data-kind={kind}>
        <CircleDashed size={18} aria-hidden="true" className="lifecycle-icon" />
        <div className="lifecycle-body"><div className="lifecycle-title"><strong>{LABELS[kind].title}</strong></div><p>Not yet</p></div>
      </li>)}
    </ol>
    {canManage && retryable && <button type="button" className="site-action focus-ring" disabled={retrying} onClick={() => void retry()}>
      <RefreshCw size={14} aria-hidden="true" /> {retrying ? "Retrying…" : "Retry anchoring"}</button>}
    {error && <p role="alert" className="draft-error">{error}</p>}
  </section>;
}
