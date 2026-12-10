"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import Link from "next/link";
import { Award, Bot, CheckCircle2, Coins, FileCode2, FolderOpen, FileText, Inbox, RefreshCw, Search, ShieldCheck } from "lucide-react";
import { ProjectTables } from "@/components/profile/project-tables";
import { FindingsTable } from "@/components/profile/findings-table";
import { ensureWalletSession } from "@/lib/wallet-session";
import { CommitmentCoSign, type ResearcherSignature } from "@/components/inbox/commitment-cosign";
import { LifecycleTimeline } from "@/components/inbox/lifecycle-timeline";

type FilterCategory = "all" | "new_finding" | "status_change" | "payment" | "badge";
type WorkspaceView = "inbox" | "projects" | "findings";
type TriageDecision = "accept" | "reject" | "needs_info";

type InboxJob = {
  id: string;
  fixture: "vulnerable" | "patched" | null;
  testContract?: string | null;
  sourceRevision?: string | null;
  pocFileName?: string | null;
  state: "queued" | "running" | "finished";
  isPatchRetest?: boolean;
  verdict: string | null;
  receiptHash: string | null;
  anchor?: {
    txHash: string;
    network: string;
    anchoredAt: string;
    explorerUrl: string;
  } | null;
  result?: {
    status: string;
    exitCode?: number | null;
    reason?: string;
    receipt?: { receiptHash?: string };
    financialEvidence?: { attackerBefore: string; attackerAfter: string; victimShares: string } | null;
  } | null;
};

type AdvisoryNote = {
  id: string;
  authorId: string;
  createdAt: string;
  summary: string;
  suggestedDecision: TriageDecision;
  suggestedPatch?: string;
  confidence: string;
  advisory: true;
  canFinalize: false;
};

type InboxSubmission = {
  id: string;
  programId: string;
  programName?: string;
  canManage?: boolean;
  authorId: string;
  claim?: string;
  targetSha256?: string;
  targetRevision?: string;
  pocFileName?: string;
  pocSource?: string;
  testContract?: string;
  createdAt?: string;
  report?: {
    title: string;
    location: string;
    rootCause: string;
    impact: string;
    invariant: string;
    reproduction: string;
    tools?: string;
  };
  advisoryNotes: AdvisoryNote[];
  commitment?: { digest: string } | null;
  researcherSignature?: ResearcherSignature | null;
  triage: { decision: TriageDecision; rationale: string; decidedBy: string; decidedAt: string; severity?: string } | null;
  jobs: InboxJob[];
  patchRetestJobs: InboxJob[];
  settlement?: {
    settled: true;
    txHash: string;
    amount: string;
    asset: string;
    network: string;
    explorerUrl?: string;
    settledAt: string;
  } | null;
};

type InboxItem = {
  id: string;
  category: Exclude<FilterCategory, "all">;
  programId: string;
  programName?: string;
  submissionId: string;
  jobId?: string;
  title: string;
  summary: string;
  actorId: string;
  createdAt: string;
  status: string;
};

type InboxResponse = {
  actor: { id: string; role: "team" | "researcher"; account?: string };
  counts: Record<FilterCategory, number>;
  items: InboxItem[];
  submissions: InboxSubmission[];
};

const FILTERS: { id: FilterCategory; label: string }[] = [
  { id: "all", label: "All inbox" },
  { id: "new_finding", label: "New findings" },
  { id: "status_change", label: "Status changes" },
  { id: "payment", label: "Payments" },
  { id: "badge", label: "Badges" },
];

const nextKey = (prefix: string) =>
  `${prefix}-${typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2, 12)}`;

export function TeamInbox({ embedded = false }: { embedded?: boolean } = {}) {
  const [csrfToken, setCsrfToken] = useState("");
  const [walletAccount, setWalletAccount] = useState("");
  const [data, setData] = useState<InboxResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [authState, setAuthState] = useState<"checking" | "signed-out" | "signed-in" | "error">("checking");
  const [signingIn, setSigningIn] = useState(false);
  const requestId = useRef(0);
  const [category, setCategory] = useState<FilterCategory>("all");
  const [view, setView] = useState<WorkspaceView>("inbox");
  const [query, setQuery] = useState("");
  const [selectedSubId, setSelectedSubId] = useState<string | null>(null);

  const [noteSummary, setNoteSummary] = useState("");
  const [noteDecision, setNoteDecision] = useState<TriageDecision>("accept");
  const [notePatch, setNotePatch] = useState("");
  const [triageRationale, setTriageRationale] = useState("");
  const [triageSeverity, setTriageSeverity] = useState("");
  const [patchCommitSha, setPatchCommitSha] = useState("");
  const [settleAmount, setSettleAmount] = useState("25");
  const [settleRecipient, setSettleRecipient] = useState("");
  const [settleTxHash, setSettleTxHash] = useState("");
  const [settleTerms, setSettleTerms] = useState<{ amount: string; asset: string; network: string; recipient: string; memo: string } | null>(null);
  const [busyAction, setBusyAction] = useState("");
  const [actionMessage, setActionMessage] = useState("");

  const authHeaders = useCallback((withCsrf = false): Record<string, string> => {
    return withCsrf && csrfToken ? { "x-auditor-csrf": csrfToken } : {};
  }, [csrfToken]);

  const loadInbox = useCallback(async (withSpinner = true) => {
    const currentRequest = ++requestId.current;
    let sessionVerified = false;
    if (withSpinner) setLoading(true);
    setError("");
    try {
      const meRes = await fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" });
      if (currentRequest !== requestId.current) return;
      if (!meRes.ok) throw new Error("Could not check your sign-in status.");
      const me = await meRes.json();
      if (currentRequest !== requestId.current) return;
      if (!me?.authenticated || typeof me.account !== "string") {
        setData(null);
        setSelectedSubId(null);
        setCsrfToken("");
        setWalletAccount("");
        setAuthState("signed-out");
        return;
      }
      setAuthState("signed-in");
      sessionVerified = true;
      setCsrfToken(typeof me.csrfToken === "string" ? me.csrfToken : "");
      setWalletAccount(me.account);
      const res = await fetch("/v1/inbox", { credentials: "same-origin", cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (currentRequest !== requestId.current) return;
      if (!res.ok) {
        setData(null);
        setSelectedSubId(null);
        setCsrfToken("");
        setWalletAccount("");
        if (res.status === 401) {
          setData(null);
          setCsrfToken("");
          setWalletAccount("");
          setAuthState("signed-out");
        } else {
          setAuthState("error");
          setError(json.error || "Unable to load private inbox.");
        }
        return;
      }
      setData(json as InboxResponse);
      const requested = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("submission") : null;
      setSelectedSubId(prev => prev ?? (requested && json.submissions?.some((s: InboxSubmission) => s.id === requested) ? requested : json.submissions?.[0]?.id) ?? null);
    } catch {
      if (currentRequest === requestId.current) {
        setData(null);
        setSelectedSubId(null);
        setCsrfToken("");
        setWalletAccount("");
        setAuthState(sessionVerified ? "signed-in" : "error");
        setError(sessionVerified ? "Unable to load private inbox. Please retry." : "Could not check your sign-in status. Please retry.");
      }
    } finally {
      if (currentRequest === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    const requests = requestId;
    queueMicrotask(() => { if (active) void loadInbox(); });
    const onSessionChanged = (event: Event) => {
      const session = (event as CustomEvent<{ authenticated?: boolean } | null>).detail;
      if (!session?.authenticated) {
        ++requestId.current;
        setData(null);
        setSelectedSubId(null);
        setCsrfToken("");
        setWalletAccount("");
        setAuthState("signed-out");
        setLoading(false);
        return;
      }
      setData(null);
      void loadInbox();
    };
    const onFocus = () => { void loadInbox(false); };
    const onVisible = () => { if (document.visibilityState === "visible") void loadInbox(false); };
    window.addEventListener("auditor:session-changed", onSessionChanged);
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => { if (!document.hidden) void loadInbox(false); }, 20_000);
    return () => {
      active = false;
      window.clearInterval(timer);
      ++requests.current;
      window.removeEventListener("auditor:session-changed", onSessionChanged);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [loadInbox]);

  async function signIn() {
    setSigningIn(true);
    setError("");
    try {
      await ensureWalletSession();
      await loadInbox();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not sign in with Concordium.");
    } finally {
      setSigningIn(false);
    }
  }

  const visibleItems = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    return data.items.filter(item => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      return `${item.title} ${item.summary} ${item.actorId}`.toLowerCase().includes(q);
    });
  }, [data, category, query]);

  const activeSubmission = useMemo(() => {
    if (!data?.submissions?.length) return null;
    return data.submissions.find(s => s.id === selectedSubId) ?? data.submissions[0];
  }, [data, selectedSubId]);

  const hasActiveJobs = useMemo(() => {
    if (!activeSubmission) return false;
    return [...activeSubmission.jobs, ...activeSubmission.patchRetestJobs].some(
      job => job.state === "queued" || job.state === "running",
    );
  }, [activeSubmission]);

  useEffect(() => {
    if (!hasActiveJobs) return;
    const timer = setTimeout(() => { void loadInbox(); }, 500);
    return () => clearTimeout(timer);
  }, [hasActiveJobs, loadInbox]);

  const canManageActive = activeSubmission ? (activeSubmission.canManage ?? data?.actor.role === "team") : false;

  async function postTeamAction(subId: string, endpoint: string, body?: object, extraHeaders: Record<string, string> = {}) {
    if (!activeSubmission) return;
    setBusyAction(endpoint);
    setActionMessage("");
    setError("");
    try {
      const headers: Record<string, string> = {
        ...authHeaders(true),
        "content-type": "application/json",
        ...extraHeaders,
      };
      const res = await fetch(`/v1/programs/${activeSubmission.programId}/submissions/${subId}/${endpoint}`, {
        method: "POST",
        credentials: "same-origin",
        headers,
        body: JSON.stringify(body ?? {}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || `Request to ${endpoint} failed.`);
        return;
      }
      setActionMessage(`Updated submission (${endpoint}).`);
      await loadInbox();
    } catch {
      setError("Verification API is unavailable.");
    } finally {
      setBusyAction("");
    }
  }

  async function submitAdvisoryNote(event: FormEvent) {
    event.preventDefault();
    if (!activeSubmission || !noteSummary.trim()) return;
    await postTeamAction(activeSubmission.id, "agent-note", {
      summary: noteSummary.trim(),
      suggestedDecision: noteDecision,
      ...(notePatch.trim() ? { suggestedPatch: notePatch.trim() } : {}),
      confidence: "high",
    });
    setNoteSummary("");
    setNotePatch("");
  }

  async function submitTriage(decision: TriageDecision) {
    if (!activeSubmission) return;
    const rationale = triageRationale.trim() || `Team marked finding as ${decision} after reviewing Foundry evidence.`;
    await postTeamAction(activeSubmission.id, "triage", { decision, rationale,
      ...(decision === "accept" && triageSeverity ? { severity: triageSeverity } : {}) });
  }

  async function triggerPatchRetest() {
    if (!activeSubmission) return;
    if (activeSubmission.programId === "demo-vault") {
      await postTeamAction(activeSubmission.id, "patch-retest", {}, { "idempotency-key": nextKey("retest") });
      return;
    }
    const sha = patchCommitSha.trim();
    if (!/^[a-fA-F0-9]{40}$/.test(sha)) {
      setError("Enter the 40-character hexadecimal Git commit SHA of the patched branch.");
      return;
    }
    await postTeamAction(activeSubmission.id, "patch-retest", { patchCommitSha: sha }, { "idempotency-key": nextKey("retest") });
  }

  async function anchorJob(jobId: string) {
    if (!activeSubmission) return;
    setBusyAction(`anchor-${jobId}`);
    setActionMessage("");
    setError("");
    try {
      const res = await fetch(`/v1/programs/${activeSubmission.programId}/jobs/${jobId}/anchor`, {
        method: "POST",
        credentials: "same-origin",
        headers: { ...authHeaders(true), "content-type": "application/json", "idempotency-key": nextKey("anchor") },
        body: JSON.stringify({}),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.reason || json.error || "Unable to anchor receipt on Concordium Testnet.");
        return;
      }
      setActionMessage(`Anchored on Concordium Testnet (${json.anchor?.txHash?.slice(0, 12)}…).`);
      await loadInbox();
    } catch {
      setError("Verification API is unavailable.");
    } finally {
      setBusyAction("");
    }
  }

  async function requestX402Settle(withPayment = false) {
    if (!activeSubmission) return;
    setBusyAction("settle");
    setActionMessage("");
    setError("");
    if (!withPayment) {
      setSettleTerms(null);
      setSettleTxHash("");
    }
    try {
      const extraHeaders: Record<string, string> = {};
      if (withPayment && settleTerms) {
        const cleanTx = settleTxHash.trim().toLowerCase();
        if (!/^[a-f0-9]{64}$/.test(cleanTx)) {
          setError("Enter a valid 64-character hex Concordium Testnet transaction hash.");
          setBusyAction("");
          return;
        }
        const paymentPayload = {
          txHash: cleanTx,
          recipient: settleTerms.recipient,
          payer: walletAccount || "team",
          memo: settleTerms.memo,
          amount: settleTerms.amount,
          asset: settleTerms.asset,
          network: settleTerms.network,
        };
        extraHeaders["x-payment"] = btoa(JSON.stringify(paymentPayload));
      }
      const res = await fetch(`/v1/programs/${activeSubmission.programId}/submissions/${activeSubmission.id}/settle`, {
        method: "POST",
        credentials: "same-origin",
        headers: { ...authHeaders(true), "content-type": "application/json", "idempotency-key": nextKey("settle"), ...extraHeaders },
        body: JSON.stringify({
          amount: Number(settleAmount),
          ...(settleRecipient.trim() ? { recipient: settleRecipient.trim() } : {}),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 402 && json.x402) {
        setSettleTerms(json.x402);
        setActionMessage(`HTTP 402 Payment Required: pay ${json.x402.amount} ${json.x402.asset} and submit your Testnet txHash below.`);
        return;
      }
      if (!res.ok) {
        setError(json.reason || json.error || "Unable to complete x402 settlement.");
        return;
      }
      setSettleTerms(null);
      setSettleTxHash("");
      setActionMessage(`x402 reward settled (${json.settlement?.txHash?.slice(0, 12)}…).`);
      await loadInbox();
    } catch {
      setError("Verification API is unavailable.");
    } finally {
      setBusyAction("");
    }
  }

  const workspaceNav = <nav className="inbox-nav" aria-label="Workspace views">
    <button type="button" className={`inbox-nav-link focus-ring${view === "inbox" ? " is-active" : ""}`} aria-current={view === "inbox" ? "page" : undefined} onClick={() => setView("inbox")}><Inbox size={15} aria-hidden="true" /> Inbox</button>
    <button type="button" className={`inbox-nav-link focus-ring${view === "projects" ? " is-active" : ""}`} aria-current={view === "projects" ? "page" : undefined} onClick={() => setView("projects")}><FolderOpen size={15} aria-hidden="true" /> My projects</button>
    <button type="button" className={`inbox-nav-link focus-ring${view === "findings" ? " is-active" : ""}`} aria-current={view === "findings" ? "page" : undefined} onClick={() => setView("findings")}><FileText size={15} aria-hidden="true" /> My findings</button>
  </nav>;

  const inner = (
    <>
      <div className="inbox-top">
        <div>
          <h1>{view === "inbox" ? "Findings, private receipts & triage" : view === "projects" ? "My projects" : "My findings"}</h1>
        </div>
        {view === "inbox" && data && <button type="button" className="report-secondary focus-ring" onClick={() => void loadInbox()} disabled={loading}>
          <RefreshCw size={15} aria-hidden="true" /> Refresh
        </button>}
      </div>

      {!data && <div className={`inbox-layout${view === "inbox" ? " inbox-layout-filtered" : ""}`}>
        <aside className="inbox-sidebar" aria-label="Workspace navigation">{workspaceNav}</aside>
        {view === "projects" && <section className="inbox-main inbox-workspace-content" aria-label="My projects"><ProjectTables embedded unavailable /></section>}
        {view === "findings" && <section className="inbox-main inbox-workspace-content" aria-label="My findings"><FindingsTable embedded unavailable /></section>}
        {view === "inbox" && <section className="inbox-main" aria-label="Private notifications and submission timeline">
          <div className="inbox-search-row"><div className="faq-search-wrap">
            <Search size={16} aria-hidden="true" />
            <input type="search" placeholder="Search findings, receipts, agent badges…" aria-label="Search notifications" disabled />
          </div></div>
          <div className="inbox-empty" role="status">
            <p>{loading ? "Checking sign-in status…" : authState === "signed-out" ? "Sign in to view your private inbox." : "Private inbox data will appear when your session is available."}</p>
            {!loading && authState === "signed-out" && <button type="button" className="site-action site-action-dark focus-ring" disabled={signingIn} onClick={() => void signIn()}>
              {signingIn ? "Signing in…" : "Sign in with Concordium"}
            </button>}
          </div>
        </section>}
        {view === "inbox" && <aside className="inbox-filter-sidebar" aria-label="Inbox filters">
          <div className="inbox-filters" role="group" aria-label="Filter inbox items">
            <span className="inbox-filters-heading">Filters</span>
            {FILTERS.map(f => <button key={f.id} type="button" className={`inbox-filter-btn focus-ring${category === f.id ? " is-active" : ""}`}
              aria-pressed={category === f.id} onClick={() => setCategory(f.id)}><span>{f.label}</span><span className="inbox-count">–</span></button>)}
          </div>
        </aside>}
      </div>}

      {data && (
        <div className={`inbox-layout${view === "inbox" ? " inbox-layout-filtered" : ""}`}>
          <aside className="inbox-sidebar" aria-label="Workspace navigation">
            <div className="inbox-role-card" data-testid="inbox-actor-banner">
              <ShieldCheck size={16} aria-hidden="true" />
              <div>
                <strong>{data.actor.role === "team" ? "Team Reviewer" : "Invited Researcher"}</strong>
                <span className="mono-data">{data.actor.id}</span>
              </div>
            </div>

            {workspaceNav}

          </aside>

          {view === "projects" && <section className="inbox-main inbox-workspace-content" aria-label="My projects"><ProjectTables embedded /></section>}
          {view === "findings" && <section className="inbox-main inbox-workspace-content" aria-label="My findings"><FindingsTable embedded submissions={data.submissions} /></section>}
          {view === "inbox" && <section className="inbox-main" aria-label="Private notifications and submission timeline">
            <div className="inbox-search-row">
              <div className="faq-search-wrap">
                <Search size={16} aria-hidden="true" />
                <input
                  type="search"
                  value={query}
                  onChange={e => setQuery(e.target.value)}
                  placeholder="Search findings, receipts, agent badges…"
                  aria-label="Search notifications"
                />
              </div>
            </div>

            {error && <p role="alert" className="verification-error rounded-lg p-3 text-sm mb-4" data-testid="inbox-error">{error}</p>}
            {actionMessage && <p role="status" className="inbox-status-ok">{actionMessage}</p>}

            {visibleItems.length === 0 ? (
              <div className="inbox-empty" role="status">
                <p>No private notifications match this filter yet.</p>
              </div>
            ) : (
              <ul className="inbox-list" aria-label="Inbox items">
                {visibleItems.map(item => (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`inbox-item-btn focus-ring${activeSubmission?.id === item.submissionId ? " is-selected" : ""}`}
                      onClick={() => setSelectedSubId(item.submissionId)}
                    >
                      <span className="inbox-item-title">{item.title}</span>
                      <span className="inbox-item-summary">{item.summary}</span>
                      <span className="inbox-item-meta">
                        <span>{item.actorId}</span>
                        <span>{item.status}</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {activeSubmission && (
              <article className="inbox-timeline-card" aria-label="Submission verification timeline">
                <div className="inbox-timeline-head">
                  <div>
                    <p className="text-xs text-muted">{activeSubmission.programName ?? activeSubmission.programId}</p>
                    <h2>{activeSubmission.report?.title ?? `Submission: ${activeSubmission.claim ?? activeSubmission.pocFileName ?? activeSubmission.id.slice(0, 8)}`}</h2>
                  </div>
                  <span className="status-chip">
                    {activeSubmission.triage ? `Decision: ${activeSubmission.triage.decision}` : "Pending team review"}
                  </span>
                </div>

                {activeSubmission.report && (
                  <dl className="inbox-report-dl">
                    <div><dt>Location</dt><dd className="mono-data">{activeSubmission.report.location}</dd></div>
                    <div><dt>Root cause</dt><dd>{activeSubmission.report.rootCause}</dd></div>
                    <div><dt>Impact</dt><dd>{activeSubmission.report.impact}</dd></div>
                    <div><dt>Invariant</dt><dd>{activeSubmission.report.invariant}</dd></div>
                    <div><dt>Reproduction</dt><dd>{activeSubmission.report.reproduction}</dd></div>
                  </dl>
                )}

                {activeSubmission.programId !== "demo-vault" && <LifecycleTimeline key={activeSubmission.id}
                  programId={activeSubmission.programId} submissionId={activeSubmission.id} canManage={canManageActive}
                  csrfToken={csrfToken} researcherSignatureTx={activeSubmission.researcherSignature?.txHash ?? null} />}

                <ol className="inbox-timeline" aria-label="Verification lifecycle steps">
                  <li className="timeline-step">
                    <Award size={16} aria-hidden="true" />
                    <div>
                      <strong>1. Researcher / Agent Identity</strong>
                      <p className="mono-data">
                        {activeSubmission.authorId} · target {(activeSubmission.targetRevision ?? activeSubmission.targetSha256 ?? "").slice(0, 16)}…
                        {activeSubmission.pocFileName ? ` · PoC ${activeSubmission.pocFileName}` : ""}
                      </p>
                      {activeSubmission.authorId.startsWith("agent:") && <Link href={`/leaderboard/${activeSubmission.authorId.slice(6)}`}>View agent profile and disclosure settings</Link>}
                      <CommitmentCoSign programId={activeSubmission.programId} submissionId={activeSubmission.id}
                        authorId={activeSubmission.authorId} commitmentDigest={activeSubmission.commitment?.digest}
                        researcherSignature={activeSubmission.researcherSignature} walletAccount={walletAccount}
                        csrfToken={csrfToken} onSigned={() => void loadInbox(false)} />
                    </div>
                  </li>

                  <li className="timeline-step">
                    <FileCode2 size={16} aria-hidden="true" />
                    <div>
                      <strong>2. Exploit Reproduction Evidence</strong>
                      {activeSubmission.jobs.length === 0 ? (
                        <p>No exploit verification job run yet.</p>
                      ) : activeSubmission.jobs.map(job => (
                        <div key={job.id} className="mt-1">
                          <p className="mono-data">
                            Job {job.id.slice(0, 8)}… ({job.fixture ?? job.testContract ?? "verify"}) → {job.verdict ?? job.state}
                            {job.receiptHash ? ` · receipt ${job.receiptHash.slice(0, 16)}…` : ""}
                          </p>
                          {job.anchor?.txHash ? (
                            <p className="mono-data">
                              Concordium Testnet Anchor:{" "}
                              <a href={job.anchor.explorerUrl} target="_blank" rel="noopener noreferrer">
                                {job.anchor.txHash.slice(0, 16)}…
                              </a>
                            </p>
                          ) : canManageActive && job.state === "finished" && job.result?.receipt ? (
                            <button
                              type="button"
                              className="report-secondary focus-ring mt-2"
                              disabled={Boolean(busyAction)}
                              onClick={() => void anchorJob(job.id)}
                            >
                              Anchor on Concordium Testnet
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  </li>

                  <li className="timeline-step">
                    <Bot size={16} aria-hidden="true" />
                    <div>
                      <strong>3. Advisory Team-Agent Notes (cannot finalize decisions)</strong>
                      {activeSubmission.advisoryNotes.length === 0 ? (
                        <p>No team-agent summary posted yet.</p>
                      ) : activeSubmission.advisoryNotes.map(note => (
                        <div key={note.id} className="advisory-note-box">
                          <span className="status-chip">Advisory only · Suggests: {note.suggestedDecision}</span>
                          <p>{note.summary}</p>
                          {note.suggestedPatch && <pre className="mono-data">{note.suggestedPatch}</pre>}
                        </div>
                      ))}

                      {canManageActive && (
                        <form className="inbox-subform" onSubmit={submitAdvisoryNote}>
                          <label htmlFor="advisory-summary">Team agent advisory summary</label>
                          <textarea
                            id="advisory-summary"
                            rows={2}
                            value={noteSummary}
                            onChange={e => setNoteSummary(e.target.value)}
                            placeholder="Summarize receipt evidence and root cause (advisory only)"
                          />
                          <div className="inbox-subform-row">
                            <select aria-label="Suggested decision" value={noteDecision} onChange={e => setNoteDecision(e.target.value as TriageDecision)}>
                              <option value="accept">Suggest: accept</option>
                              <option value="needs_info">Suggest: needs_info</option>
                              <option value="reject">Suggest: reject</option>
                            </select>
                            <input
                              aria-label="Suggested patch note"
                              value={notePatch}
                              onChange={e => setNotePatch(e.target.value)}
                              placeholder="Optional patch hint (e.g. VIRTUAL_SHARES)"
                            />
                            <button type="submit" className="report-secondary focus-ring" disabled={Boolean(busyAction) || !noteSummary.trim()}>
                              Post advisory note
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  </li>

                  <li className="timeline-step">
                    <CheckCircle2 size={16} aria-hidden="true" />
                    <div>
                      <strong>4. Human Triage &amp; Patch Retest</strong>
                      {activeSubmission.triage ? (
                        <p>Final decision: <strong>{activeSubmission.triage.decision}</strong> — {activeSubmission.triage.rationale}</p>
                      ) : (
                        <p>Awaiting explicit human team decision.</p>
                      )}

                      {activeSubmission.patchRetestJobs.map(job => (
                        <p key={job.id} className="mono-data">
                          Patch retest ({job.fixture ?? job.sourceRevision?.slice(0, 12) ?? "patch"}) → {job.verdict ?? job.state}
                          {job.receiptHash ? ` · receipt ${job.receiptHash.slice(0, 16)}…` : ""}
                        </p>
                      ))}

                      {canManageActive && (
                        <div className="inbox-triage-actions">
                          <input
                            aria-label="Triage rationale"
                            value={triageRationale}
                            onChange={e => setTriageRationale(e.target.value)}
                            placeholder="Human triage rationale (optional)"
                          />
                          {activeSubmission.programId !== "demo-vault" && (
                            <input
                              aria-label="Patch commit SHA"
                              value={patchCommitSha}
                              onChange={e => setPatchCommitSha(e.target.value)}
                              placeholder="40-char patched Git commit SHA for retest"
                            />
                          )}
                          <select aria-label="Accepted severity" value={triageSeverity} onChange={event => setTriageSeverity(event.target.value)}>
                            <option value="">Severity not decided</option><option value="critical">Critical</option>
                            <option value="high">High</option><option value="medium">Medium</option>
                            <option value="low">Low</option><option value="informational">Informational</option>
                          </select>
                          <div className="inbox-btn-row">
                            <button type="button" className="site-action site-action-dark focus-ring" disabled={Boolean(busyAction)} onClick={() => void submitTriage("accept")}>Accept</button>
                            <button type="button" className="report-secondary focus-ring" disabled={Boolean(busyAction)} onClick={() => void submitTriage("needs_info")}>Needs info</button>
                            <button type="button" className="report-secondary focus-ring" disabled={Boolean(busyAction)} onClick={() => void submitTriage("reject")}>Reject</button>
                            <button type="button" className="report-secondary focus-ring" disabled={Boolean(busyAction)} onClick={() => void triggerPatchRetest()}>
                              {activeSubmission.programId === "demo-vault" ? "Run PatchedVault retest" : "Run patch commit retest"}
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  </li>

                  <li className="timeline-step">
                    <Coins size={16} aria-hidden="true" />
                    <div>
                      <strong>5. Testnet x402 Reward Settlement</strong>
                      {activeSubmission.settlement?.settled ? (
                        <p className="mono-data">
                          Settled {activeSubmission.settlement.amount} {activeSubmission.settlement.asset} ·{" "}
                          {activeSubmission.settlement.explorerUrl ? (
                            <a href={activeSubmission.settlement.explorerUrl} target="_blank" rel="noopener noreferrer">
                              {activeSubmission.settlement.txHash.slice(0, 16)}…
                            </a>
                          ) : activeSubmission.settlement.txHash.slice(0, 16)}
                        </p>
                      ) : (
                        <>
                          <p>Requires both a finished reproduced exploit receipt and a patched not_reproduced receipt.</p>
                          {settleTerms && (
                            <div className="advisory-note-box mono-data">
                              <span>402 Challenge: {settleTerms.amount} {settleTerms.asset} → {settleTerms.recipient.slice(0, 16)}… · memo {settleTerms.memo.slice(0, 16)}…</span>
                            </div>
                          )}
                          {canManageActive && (
                            <div className="inbox-triage-actions mt-2">
                              <div className="inbox-subform-row">
                                <input
                                  type="number"
                                  min="1"
                                  max="100"
                                  aria-label="Testnet CCD reward amount"
                                  value={settleAmount}
                                  onChange={e => setSettleAmount(e.target.value)}
                                />
                                <input
                                  aria-label="Recipient Testnet address"
                                  value={settleRecipient}
                                  onChange={e => setSettleRecipient(e.target.value)}
                                  placeholder="Optional researcher Concordium address"
                                />
                                <button type="button" className="report-secondary focus-ring" disabled={Boolean(busyAction)} onClick={() => void requestX402Settle(false)}>
                                  Request x402 settlement
                                </button>
                              </div>
                              {settleTerms && (
                                <div className="inbox-subform-row">
                                  <input
                                    aria-label="Testnet payment txHash"
                                    value={settleTxHash}
                                    onChange={e => setSettleTxHash(e.target.value)}
                                    placeholder="Paste 64-hex Testnet CCD txHash for X-PAYMENT"
                                  />
                                  <button type="button" className="site-action site-action-dark focus-ring" disabled={Boolean(busyAction) || !settleTxHash.trim()} onClick={() => void requestX402Settle(true)}>
                                    Verify &amp; Settle X-PAYMENT
                                  </button>
                                </div>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </div>
                  </li>
                </ol>
              </article>
            )}
          </section>}
          {view === "inbox" && <aside className="inbox-filter-sidebar" aria-label="Inbox filters">
            <div className="inbox-filters" role="group" aria-label="Filter inbox items">
              <span className="inbox-filters-heading">Filters</span>
              {FILTERS.map(f => (
                <button
                  key={f.id}
                  type="button"
                  className={`inbox-filter-btn focus-ring${category === f.id ? " is-active" : ""}`}
                  aria-pressed={category === f.id}
                  onClick={() => setCategory(f.id)}
                >
                  <span>{f.label}</span>
                  <span className="inbox-count">{data.counts[f.id] ?? 0}</span>
                </button>
              ))}
            </div>
          </aside>}
        </div>
      )}
    </>
  );
  return embedded ? inner : <main id="main" className="site-shell inbox-page">{inner}</main>;
}
