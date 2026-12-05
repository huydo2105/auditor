"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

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

export function FindingsTable({ embedded = false, submissions, unavailable = false }: { embedded?: boolean; submissions?: FindingRow[]; unavailable?: boolean } = {}) {
  const [rows, setRows] = useState<FindingRow[]>([]);
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);

  useEffect(() => {
    if (submissions || unavailable) return;
    let active = true;
    async function load(withSpinner = true) {
      if (withSpinner) setLoading(true);
      setError("");
      if (withSpinner) setRows([]);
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
        if (active) { setRows([]); setError(cause instanceof Error ? cause.message : "Findings could not be loaded."); }
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    const onSessionChanged = () => { setRows([]); void load(); };
    const onFocus = () => { void load(false); };
    const timer = window.setInterval(() => { if (!document.hidden) void load(false); }, 20_000);
    window.addEventListener("auditor:session-changed", onSessionChanged);
    window.addEventListener("focus", onFocus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("auditor:session-changed", onSessionChanged); window.removeEventListener("focus", onFocus); };
  }, [refresh, submissions, unavailable]);

  const visibleRows = unavailable ? [] : submissions ?? rows;

  return (
    <div className="projects-view">
      {!embedded && <h2>Findings</h2>}
      <div className="projects-toolbar">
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
      {(unavailable || submissions || !loading) && visibleRows.length === 0 && (
        <div className="projects-empty">
          {unavailable ? <p>Sign in to view your findings.</p> : <>
          {error && <p role="alert">{error}</p>}
          {signedOut ? (
            <p>Sign in to view your findings.</p>
          ) : error ? (
            <button type="button" className="site-action focus-ring" onClick={() => setRefresh(value => value + 1)}>
              Retry
            </button>
          ) : (
            <p>No findings submitted to your authorized programs yet. Use an MCP AI agent or open Demo Vault to submit a PoC.</p>
          )}
          </>}
        </div>
      )}
    </div>
  );
}
