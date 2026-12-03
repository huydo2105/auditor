"use client";

import { useCallback, useEffect, useState } from "react";
import { BadgeCheck, GitBranch, GitCommitHorizontal, Unplug } from "lucide-react";

/** GitHub mark (lucide-react no longer ships brand icons). */
function Github({ size = 16 }: { size?: number; "aria-hidden"?: "true" }) {
  return <svg width={size} height={size} viewBox="0 0 16 16" fill="currentColor" aria-hidden="true" focusable="false">
    <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
  </svg>;
}
import { ensureWalletSession } from "@/lib/wallet-session";

type Status = { configured: boolean; connected: boolean; login: string | null; includePrivate: boolean };
type Repo = { fullName: string; htmlUrl: string; private: boolean; defaultBranch: string; permission: "admin" | "maintain" };
type Commit = { sha: string; message: string; date: string | null };

export const GITHUB_DRAFT_KEY = "auditor:program-draft";

/**
 * Issue #70: connect GitHub, pick a repository you administer, then a branch and commit.
 * The selection fills the pinned source URL + commit. The OAuth token never reaches the browser.
 */
export function GitHubSourcePicker({ sourceUrl, sourceRevision, onPick, beforeConnect }: {
  sourceUrl?: string;
  sourceRevision?: string;
  onPick: (url: string, sha: string) => void;
  beforeConnect: () => void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [repos, setRepos] = useState<Repo[]>([]);
  const [repo, setRepo] = useState("");
  const [branches, setBranches] = useState<string[]>([]);
  const [branch, setBranch] = useState("");
  const [commits, setCommits] = useState<Commit[]>([]);
  const [includePrivate, setIncludePrivate] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    const response = await fetch("/v1/github/status", { credentials: "same-origin", cache: "no-store" }).catch(() => null);
    const next: Status | null = response?.ok ? await response.json() : null;
    setStatus(next);
    if (next?.connected) {
      const list = await fetch("/v1/github/repos", { credentials: "same-origin", cache: "no-store" });
      const body = await list.json().catch(() => ({}));
      if (list.ok) setRepos(body.repos ?? []); else setError(body.error ?? "Could not load repositories.");
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial load from the API
    void refresh();
    const onSession = () => void refresh();
    window.addEventListener("auditor:session-changed", onSession);
    return () => window.removeEventListener("auditor:session-changed", onSession);
  }, [refresh]);

  async function post(path: string, body: unknown) {
    const session = await ensureWalletSession();
    const response = await fetch(path, { method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json", "x-auditor-csrf": session.csrfToken }, body: JSON.stringify(body) });
    const json = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(json.error || "GitHub request failed.");
    return json;
  }

  async function connect() {
    setBusy(true); setError("");
    try {
      const { authorizeUrl } = await post("/v1/github/connect", { includePrivate });
      beforeConnect();
      window.location.assign(authorizeUrl);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not start GitHub connection."); setBusy(false); }
  }

  async function disconnect() {
    setBusy(true); setError("");
    try { await post("/v1/github/disconnect", {}); setRepos([]); setRepo(""); setCommits([]); await refresh(); }
    catch (cause) { setError(cause instanceof Error ? cause.message : "Could not disconnect GitHub."); }
    finally { setBusy(false); }
  }

  async function loadCommits(fullName: string, ref?: string) {
    setBusy(true); setError("");
    try {
      const result = await post("/v1/github/commits", ref ? { repo: fullName, branch: ref } : { repo: fullName });
      setBranches(result.branches); setBranch(result.branch); setCommits(result.commits);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not load commits."); setCommits([]); }
    finally { setBusy(false); }
  }

  if (!status) return null;
  if (!status.configured) {
    return <div className="github-picker github-picker-muted" role="note">
      <Github size={16} aria-hidden="true" />
      <p>GitHub connection is not configured on this server. Enter the repository manually; the program will be labeled <strong>source not verified</strong>.</p>
    </div>;
  }

  const selectedRepo = repos.find(item => item.fullName === repo);
  return <section className="github-picker" aria-label="GitHub repository source">
    {!status.connected ? <>
      <div className="github-picker-head">
        <Github size={18} aria-hidden="true" />
        <div><strong>Prove you administer the repository</strong>
          <p>Connect GitHub to pick a repository where you have admin or maintain rights. Publishing a GitHub source requires it.</p></div>
      </div>
      <label className="github-picker-check"><input type="checkbox" checked={includePrivate} onChange={event => setIncludePrivate(event.target.checked)} />
        Include private repositories <span>(requests the broader <code>repo</code> scope)</span></label>
      <button type="button" className="site-action site-action-dark focus-ring" disabled={busy} onClick={() => void connect()}>
        <Github size={16} aria-hidden="true" />{busy ? "Opening GitHub…" : "Connect GitHub"}</button>
    </> : <>
      <div className="github-picker-head">
        <BadgeCheck size={18} aria-hidden="true" />
        <div><strong>Connected as @{status.login}</strong>
          <p>Only repositories you administer are listed. The token stays on the Auditor server.</p></div>
        <button type="button" className="draft-generate-button focus-ring" disabled={busy} onClick={() => void disconnect()}>
          <Unplug size={14} aria-hidden="true" /> Disconnect</button>
      </div>
      <div className="github-picker-grid">
        <label>Repository<select aria-label="Repository" value={repo} onChange={event => { setRepo(event.target.value); setCommits([]); if (event.target.value) void loadCommits(event.target.value); }}>
          <option value="">Choose a repository</option>
          {repos.map(item => <option key={item.fullName} value={item.fullName}>{item.fullName} · {item.permission}{item.private ? " · private" : ""}</option>)}
        </select></label>
        <label><span className="github-picker-label"><GitBranch size={14} aria-hidden="true" /> Branch</span><select aria-label="Branch" value={branch} disabled={!repo || busy} onChange={event => { setBranch(event.target.value); void loadCommits(repo, event.target.value); }}>
          {branches.map(name => <option key={name} value={name}>{name}</option>)}
        </select></label>
        <label className="github-picker-wide"><span className="github-picker-label"><GitCommitHorizontal size={14} aria-hidden="true" /> Commit to pin</span><select aria-label="Commit to pin" value={sourceRevision ?? ""} disabled={!commits.length}
          onChange={event => { if (selectedRepo && event.target.value) onPick(selectedRepo.htmlUrl, event.target.value); }}>
          <option value="">Choose a commit</option>
          {commits.map(item => <option key={item.sha} value={item.sha}>{item.sha.slice(0, 7)} · {item.message}</option>)}
        </select></label>
      </div>
      {selectedRepo && sourceUrl === selectedRepo.htmlUrl && sourceRevision && <p className="github-picker-pinned" role="status">
        <BadgeCheck size={14} aria-hidden="true" /> Pinned {selectedRepo.fullName}@{sourceRevision.slice(0, 10)}. Your {selectedRepo.permission} access is re-checked when you publish.</p>}
    </>}
    {error && <p role="alert" className="draft-error">{error}</p>}
  </section>;
}
