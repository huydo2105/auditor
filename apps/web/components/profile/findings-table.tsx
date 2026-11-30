"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { ensureWalletSession } from "@/lib/wallet-session";

type FindingRow = {
  id: string;
  programId: string;
  programName?: string;
  authorId: string;
  claim?: string;
  pocFileName?: string;
  targetSha256?: string;
  targetRevision?: string;
  report?: { title: string; location: string };
  triage: { decision: string } | null;
  jobs: { state: string; verdict: string | null }[];
  settlement?: { settled: boolean; amount: string; asset: string } | null;
};

export function FindingsTable({ embedded = false, submissions }: { embedded?: boolean; submissions?: FindingRow[] } = {}) {
  const [rows, setRows] = useState<FindingRow[]>([]);
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (submissions) return;
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      try {
        const meRes = await fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" });
        if (!meRes.ok) throw new Error("Findings could not be loaded.");
        const me = await meRes.json();
        if (!me.authenticated) {
          if (active) { setSignedOut(true); setRows([]); }
          return;
        }
        const inboxRes = await fetch("/v1/inbox", { credentials: "same-origin", cache: "no-store" });
        if (!inboxRes.ok) throw new Error("Findings could not be loaded.");
        const inbox = await inboxRes.json();
        if (active) {
          setRows(Array.isArray(inbox.submissions) ? inbox.submissions : []);
          setSignedOut(false);
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Findings could not be loaded.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [refresh, submissions]);

  const visibleRows = submissions ?? rows;

  async function signIn() {
    setBusy(true);
    setError("");
    try {
      await ensureWalletSession();
      setRefresh(value => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Wallet sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="projects-view">
      {!embedded && <h2>Findings</h2>}
      <div className="projects-toolbar">
        <span>{!submissions && loading ? "Loading findings…" : `${visibleRows.length} ${visibleRows.length === 1 ? "finding" : "findings"}`}</span>
        {!embedded && <Link href="/inbox" className="site-action site-action-dark focus-ring">Open Team Inbox</Link>}
      </div>
      <div className="projects-table-scroll">
        <table className="projects-table">
          <caption className="sr-only">Submitted findings across your authorized programs</caption>
          <thead>
            <tr>
              <th scope="col">Finding</th>
              <th scope="col">Program</th>
              <th scope="col">Author</th>
              <th scope="col">Verdict</th>
              <th scope="col">Triage / Payout</th>
              <th scope="col"><span className="sr-only">Open</span></th>
            </tr>
          </thead>
          <tbody>
            {visibleRows.map(row => {
              const latestJob = row.jobs[row.jobs.length - 1];
              const verdict = latestJob?.verdict ?? latestJob?.state ?? "pending";
              const payoutLabel = row.settlement?.settled
                ? `Settled (${row.settlement.amount} ${row.settlement.asset})`
                : row.triage?.decision ?? "pending review";
              return (
                <tr key={row.id}>
                  <td>
                    <Link href={`/inbox?submission=${row.id}`} className="projects-name focus-ring">
                      {row.report?.title ?? row.pocFileName ?? row.claim ?? row.id.slice(0, 8)}
                    </Link>
                    <small>{(row.targetRevision ?? row.targetSha256 ?? "").slice(0, 12)}</small>
                  </td>
                  <td>{row.programName ?? row.programId}</td>
                  <td className="mono-data">{row.authorId}</td>
                  <td><span className="projects-status">{verdict}</span></td>
                  <td>{payoutLabel}</td>
                  <td>
                    <Link href={`/inbox?submission=${row.id}`} className="projects-open focus-ring" aria-label={`Review ${row.report?.title ?? row.id}`}>
                      Review <ArrowRight size={15} aria-hidden="true" />
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {(submissions || !loading) && visibleRows.length === 0 && (
        <div className="projects-empty">
          {error && <p role="alert">{error}</p>}
          {signedOut ? (
            <button type="button" className="site-action focus-ring" disabled={busy} onClick={signIn}>
              {busy ? "Signing in…" : "Sign with Concordium"}
            </button>
          ) : error ? (
            <button type="button" className="site-action focus-ring" onClick={() => setRefresh(value => value + 1)}>
              Retry
            </button>
          ) : (
            <p>No findings submitted to your authorized programs yet. Use an MCP AI agent or open Demo Vault to submit a PoC.</p>
          )}
        </div>
      )}
    </div>
  );
}
