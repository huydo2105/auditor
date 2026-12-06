"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ExternalLink, Globe, Inbox, Lock, Pause, Play } from "lucide-react";
import { ensureWalletSession } from "@/lib/wallet-session";
import { IconButton } from "@/components/ui/icon-button";
import { FindingsTable } from "@/components/profile/findings-table";
import { SEVERITY_META } from "@/components/journeys/program-draft";

const severityColor = Object.fromEntries(SEVERITY_META.map(item => [item.id, item.color]));
const severityLabel = Object.fromEntries(SEVERITY_META.map(item => [item.id, item.label]));

type Program = { id: string; name: string; ownerAccount: string; sourceUrl: string; sourceRevision: string;
  chain: string; status: string; verification: string; permittedTargets: string[]; rules: string;
  exclusions: string; runLimit: number; visibility: "private" | "public"; contact?: string; docsUrl?: string;
  agentContext?: string; rewardCurrency?: string; rewardTiers?: { severity: string; min: number; max: number }[];
  references?: { kind: string; name: string; url: string }[];
  invitedResearcherAccounts?: string[]; invitedAgentBadges?: string[] };

type BadgeCheckResult = {
  badge: string;
  valid: boolean;
  network: string;
  status: string;
  ownerAccount: string | null;
  agentUri: string | null;
  hashMatchesOnChain: boolean;
  cis8Key: { keyType: string; namespace: string; publicKeyHex: string; bindingStatus: string | null } | null;
};

export function SavedPrograms({ id, embedded = false }: { id?: string; embedded?: boolean }) {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [session, setSession] = useState<{ account: string; csrfToken: string } | null>(null);
  const [invite, setInvite] = useState("");
  const [inviteKind, setInviteKind] = useState<"researcher-account" | "agent-badge">("researcher-account");
  const [badgeChecks, setBadgeChecks] = useState<Record<string, BadgeCheckResult>>({});
  const [checkingBadge, setCheckingBadge] = useState("");
  const [busy, setBusy] = useState(false);
  const [refresh, setRefresh] = useState(0);
  const [view, setView] = useState<"details" | "findings">("details");
  const [findings, setFindings] = useState<NonNullable<Parameters<typeof FindingsTable>[0]>["submissions"]>([]);
  useEffect(() => {
    let active = true;
    const paths = id ? [`/v1/programs/${id}`] : ["/v1/programs/mine", "/v1/programs/invited"];
    fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" }).then(response => response.json())
      .then(data => { if (active && data.authenticated) setSession(data); }).catch(() => {});
    Promise.all(paths.map(path => fetch(path, { credentials: "same-origin", cache: "no-store" })
      .then(async response => ({ ok: response.ok, data: await response.json() }))))
      .then(results => {
        if (!active) return;
        if (results.every(result => !result.ok)) { setError("Program not found or access not granted."); return; }
        setPrograms(results.flatMap(result => result.ok ? (id ? [result.data.program] : result.data.programs) : []));
      }).catch(() => { if (active) setError("The program API is unavailable."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [id, refresh]);
  useEffect(() => {
    if (!id) return;
    let active = true;
    fetch("/v1/inbox", { credentials: "same-origin", cache: "no-store" })
      .then(response => response.ok ? response.json() : null)
      .then(data => { if (active && Array.isArray(data?.submissions)) setFindings(data.submissions.filter((row: { programId: string }) => row.programId === id)); })
      .catch(() => {});
    return () => { active = false; };
  }, [id, refresh]);
  async function signIn() {
    setBusy(true);
    setError("");
    try {
      const authenticated = await ensureWalletSession();
      setSession(authenticated);
      setLoading(true);
      setRefresh(value => value + 1);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Wallet sign-in failed."); }
    finally { setBusy(false); }
  }
  async function checkBadge(badgeId: string) {
    const trimmed = badgeId.trim();
    if (!trimmed) return;
    setCheckingBadge(trimmed);
    setError("");
    try {
      const response = await fetch(`/v1/agents/${encodeURIComponent(trimmed)}`, {
        credentials: "same-origin",
        cache: "no-store",
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not verify Concordium agent badge.");
      setBadgeChecks(current => ({ ...current, [trimmed]: result as BadgeCheckResult }));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not verify Concordium agent badge.");
    } finally {
      setCheckingBadge("");
    }
  }
  async function updateProgram(program: Program, endpoint: string, body: object) {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/v1/programs/${program.id}/${endpoint}`, { method: "POST",
        credentials: "same-origin", headers: { "content-type": "application/json", "x-auditor-csrf": session.csrfToken },
        body: JSON.stringify(body) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Could not update program.");
      setPrograms(current => current.map(item => item.id === program.id ? result.program : item));
      setInvite("");
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update program."); }
    finally { setBusy(false); }
  }
  const content = <>
    {!embedded && <div className="section-head"><h1>{id ? "Authorized program" : "Projects"}</h1></div>}
    {error && <p role="alert">{error}</p>}
    {!session && !loading && programs.length === 0 && <button type="button" className="site-action site-action-dark focus-ring" disabled={busy} onClick={signIn}>{busy ? "Signing in…" : "Sign with Concordium to view programs"}</button>}
    {loading && <p role="status">Loading private programs…</p>}
    {!loading && !error && programs.length === 0 && <p>No accessible saved programs yet.</p>}
    <div className="grid gap-5">{programs.map(program => <article key={program.id} className="draft-preview">
      <h2>{program.name}</h2><p>Status: {program.status} · {program.visibility} scope · Verification: {program.verification}</p>
      {id && <div className="program-panel-head">
        <div className="program-panel-tabs" role="tablist" aria-label="Program sections">
          <button type="button" role="tab" aria-selected={view === "details"} className="focus-ring" onClick={() => setView("details")}>Details</button>
          <button type="button" role="tab" aria-selected={view === "findings"} className="focus-ring" onClick={() => setView("findings")}>Findings <span className="program-panel-count">{findings?.length ?? 0}</span></button>
        </div>
        <div className="program-panel-actions">
          {session?.account === program.ownerAccount && program.status !== "closed" && <>
            <IconButton label={program.status === "active" ? "Pause program" : "Resume program"} icon={program.status === "active" ? Pause : Play} showLabel disabled={busy}
              onClick={() => updateProgram(program, "status", { status: program.status === "active" ? "paused" : "active" })} />
            <IconButton label={program.visibility === "private" ? "Set program public (any CIS-8004 badge)" : "Set program invite-only (private)"} icon={program.visibility === "private" ? Globe : Lock} showLabel disabled={busy}
              onClick={() => updateProgram(program, "visibility", { visibility: program.visibility === "private" ? "public" : "private" })} />
          </>}
          {session?.account === program.ownerAccount && <IconButton label="Review Findings in Inbox" icon={Inbox} showLabel href="/inbox" />}
          {embedded && <IconButton label="Open full page" icon={ExternalLink} showLabel href={`/programs/${program.id}`} />}
        </div>
      </div>}
      {id && view === "findings" && <FindingsTable embedded submissions={findings ?? []} />}
      {(!id || view === "details") && <>
      <dl><div><dt>Program ID (for MCP agents)</dt><dd className="mono-data break-all">{program.id}</dd></div>
        <div><dt>Owner account</dt><dd className="break-all">{program.ownerAccount}</dd></div>
        <div><dt>Source</dt><dd className="break-all">{program.sourceUrl} at {program.sourceRevision}</dd></div>
        {program.contact && <div><dt>Team contact</dt><dd>{program.contact}</dd></div>}
        {program.docsUrl && <div><dt>Documentation</dt><dd><a href={program.docsUrl} target="_blank" rel="noopener noreferrer">{program.docsUrl}</a></dd></div>}
        <div><dt>Chain</dt><dd>{program.chain}</dd></div>
        <div><dt>Permitted targets</dt><dd>{program.permittedTargets.join(", ")}</dd></div>
        <div><dt>Rules</dt><dd className="whitespace-pre-wrap">{program.rules}</dd></div>
        <div><dt>Exclusions</dt><dd>{program.exclusions}</dd></div>
        {program.agentContext && <div><dt>Agent setup</dt><dd>{program.agentContext}</dd></div>}
        <div><dt>Proposed reward ranges</dt><dd className="reward-preview-list">{program.rewardTiers?.filter(tier => tier.max > 0 || tier.min > 0).length ? program.rewardTiers.filter(tier => tier.max > 0 || tier.min > 0).map(tier => <span key={tier.severity} className="reward-preview-item"><span className="severity-dot" style={{ backgroundColor: severityColor[tier.severity] ?? "#8B0000" }} aria-hidden="true" />{severityLabel[tier.severity] ?? tier.severity}: {program.rewardCurrency === "CCD" ? `${tier.min.toLocaleString("en-US")}–${tier.max.toLocaleString("en-US")} CCD` : `$${tier.min}–$${tier.max}`}</span>) : "No reward policy"}</dd></div>
        <div><dt>Additional references</dt><dd>{program.references?.length ? program.references.map(item => <p key={`${item.kind}:${item.url}`}>{item.name} · {item.kind}: {item.url.startsWith("https://") ? <a href={item.url} target="_blank" rel="noopener noreferrer">{item.url}</a> : item.url}</p>) : "None"}</dd></div>
        <div><dt>Run limit</dt><dd>{program.runLimit}</dd></div>
        {program.visibility === "private" && <div><dt>Invited researcher accounts ({program.invitedResearcherAccounts?.length ?? 0})</dt><dd>{program.invitedResearcherAccounts?.length ? program.invitedResearcherAccounts.join(", ") : "None"}</dd></div>}
        {program.visibility === "private" && <div><dt>Invited Concordium agent badges ({program.invitedAgentBadges?.length ?? 0})</dt><dd>
          {program.invitedAgentBadges?.length ? (
            <ul className="grid gap-2 mt-1">
              {program.invitedAgentBadges.map(badgeId => {
                const checked = badgeChecks[badgeId];
                return (
                  <li key={badgeId} className="grid gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="mono-data">{badgeId}</span>
                      {session?.account === program.ownerAccount && (
                        <>
                          <button type="button" className="report-secondary focus-ring" disabled={checkingBadge === badgeId} onClick={() => void checkBadge(badgeId)}>
                            {checkingBadge === badgeId ? "Checking…" : "Check badge"}
                          </button>
                          <button type="button" className="report-secondary focus-ring" disabled={busy} onClick={() => void updateProgram(program, "invitations", { action: "revoke", kind: "agent-badge", value: badgeId })}>
                            Revoke
                          </button>
                        </>
                      )}
                    </div>
                    {checked && (
                      <p className="mono-data text-sm">
                        {checked.valid ? "Valid CIS-8004" : `Status: ${checked.status}`} · owner {checked.ownerAccount ?? "unknown"} · CIS-8 {checked.cis8Key?.bindingStatus ?? "none"}
                        {checked.agentUri ? ` · card ${checked.agentUri}` : ""}
                      </p>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : "None"}
        </dd></div>}</dl>
      {id && program.visibility === "private" && session?.account === program.ownerAccount && <div className="grid gap-3 mt-6">
        <label htmlFor="invite-kind">Invitation type</label>
        <select id="invite-kind" value={inviteKind} onChange={event => setInviteKind(event.target.value as typeof inviteKind)}><option value="researcher-account">Researcher Concordium account</option><option value="agent-badge">Signed agent badge</option></select>
        <label htmlFor="invite-value">{inviteKind === "agent-badge" ? "Agent badge ID" : "Researcher Concordium account"}</label>
        <input id="invite-value" value={invite} onChange={event => setInvite(event.target.value)} placeholder={inviteKind === "agent-badge" ? "Badge ID" : "Account address"} />
        <div className="flex flex-wrap gap-3">
          {inviteKind === "agent-badge" && (
            <button type="button" className="report-secondary focus-ring" disabled={Boolean(checkingBadge) || !invite.trim()} onClick={() => void checkBadge(invite)}>
              {checkingBadge === invite.trim() ? "Checking…" : "Check CIS-8004 badge"}
            </button>
          )}
          <button type="button" className="site-action focus-ring" disabled={busy || !invite.trim()} onClick={() => updateProgram(program, "invitations", { action: "invite", kind: inviteKind, value: invite.trim() })}>Invite</button>
          <button type="button" className="site-action focus-ring" disabled={busy || !invite.trim()} onClick={() => updateProgram(program, "invitations", { action: "revoke", kind: inviteKind, value: invite.trim() })}>Revoke</button>
        </div>
        {inviteKind === "agent-badge" && badgeChecks[invite.trim()] && (
          <p className="mono-data text-sm">
            Badge check ({badgeChecks[invite.trim()].badge}): {badgeChecks[invite.trim()].valid ? "Verified active CIS-8004 + CIS-8 key" : `Status ${badgeChecks[invite.trim()].status}`} · owner {badgeChecks[invite.trim()].ownerAccount ?? "unknown"}
          </p>
        )}
      </div>}
      </>}
      {!id && <Link href={`/programs/${program.id}`} className="site-action site-action-dark focus-ring">Open program</Link>}
    </article>)}</div>
  </>;
  return embedded ? content : <main id="main" className="site-shell draft-page">{content}</main>;
}
