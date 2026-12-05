"use client";

import { Fragment, useEffect, useState, type KeyboardEvent } from "react";
import Link from "next/link";
import { ChevronDown, Plus } from "lucide-react";
import { IconButton } from "@/components/ui/icon-button";
import { SavedPrograms } from "@/components/journeys/saved-programs";

type Project = {
  id: string;
  name: string;
  chain: string;
  visibility: "public" | "private";
  status: string;
  verification: string;
  sourceRevision: string;
};
type Tab = "owned" | "invited";

async function readProjects(path: string, allowForbidden = false): Promise<Project[]> {
  const response = await fetch(path, { credentials: "same-origin", cache: "no-store" });
  if (allowForbidden && response.status === 403) return [];
  if (!response.ok) throw new Error("Projects could not be loaded. Try again.");
  const body = await response.json();
  if (!Array.isArray(body.programs)) throw new Error("Projects could not be loaded. Try again.");
  return body.programs;
}

export function ProjectTables({ embedded = false, unavailable = false }: { embedded?: boolean; unavailable?: boolean } = {}) {
  const [tab, setTab] = useState<Tab>("owned");
  const [owned, setOwned] = useState<Project[]>([]);
  const [invited, setInvited] = useState<Project[]>([]);
  const [signedOut, setSignedOut] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refresh, setRefresh] = useState(0);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    if (unavailable) return;
    let active = true;
    async function load(withSpinner = true) {
      if (withSpinner) setLoading(true);
      setError("");
      if (withSpinner) { setOwned([]); setInvited([]); }
      try {
        const response = await fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" });
        if (!response.ok) throw new Error("Projects could not be loaded. Try again.");
        const session = await response.json();
        if (!session.authenticated) {
          if (active) { setSignedOut(true); setOwned([]); setInvited([]); }
          return;
        }
        const [mine, invitations] = await Promise.all([
          readProjects("/v1/programs/mine", true), readProjects("/v1/programs/invited"),
        ]);
        if (active) { setOwned(mine); setInvited(invitations); setSignedOut(false); }
      } catch (cause) {
        if (active) { setOwned([]); setInvited([]); setError(cause instanceof Error ? cause.message : "Projects could not be loaded. Try again."); }
      } finally { if (active) setLoading(false); }
    }
    void load();
    const onSessionChanged = () => { setOwned([]); setInvited([]); void load(); };
    const onFocus = () => { void load(false); };
    const timer = window.setInterval(() => { if (!document.hidden) void load(false); }, 20_000);
    window.addEventListener("auditor:session-changed", onSessionChanged);
    window.addEventListener("focus", onFocus);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("auditor:session-changed", onSessionChanged); window.removeEventListener("focus", onFocus); };
  }, [refresh, unavailable]);

  function switchWithKeyboard(event: KeyboardEvent<HTMLButtonElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === "Home" ? "owned" : event.key === "End" ? "invited"
      : tab === "owned" ? "invited" : "owned";
    setTab(next);
    setExpandedId(null);
    document.getElementById(`${next}-projects-tab`)?.focus();
  }

  const projects = unavailable ? [] : tab === "owned" ? owned : invited;
  return <div className="projects-view">
    {!embedded && <h2>Projects</h2>}
    <div className="projects-tabs" role="tablist" aria-label="Project access">
      {(["owned", "invited"] as const).map(value => <button key={value} type="button"
        id={`${value}-projects-tab`} role="tab" aria-selected={tab === value}
        aria-controls={`${value}-projects-panel`} tabIndex={tab === value ? 0 : -1}
        className="focus-ring" onKeyDown={switchWithKeyboard} onClick={() => { setTab(value); setExpandedId(null); }}>
        {value === "owned" ? "Owned" : "Invited"}</button>)}
    </div>
    <section id={`${tab}-projects-panel`} role="tabpanel" aria-labelledby={`${tab}-projects-tab`}>
      <div className="projects-toolbar">
        {tab === "owned" && <IconButton label="Create program" icon={Plus} href="/teams/new" tone="primary" showLabel />}
      </div>
      <div className="projects-table-scroll"><table className="projects-table">
        <caption className="sr-only">{tab === "owned" ? "Owned projects" : "Invited projects"}</caption>
        <thead><tr><th scope="col">Project</th><th scope="col">Network</th><th scope="col">Visibility</th><th scope="col">Status</th><th scope="col">Verification</th><th scope="col"><span className="sr-only">Details</span></th></tr></thead>
        <tbody>{projects.map(project => {
          const open = expandedId === project.id;
          return <Fragment key={project.id}>
            <tr className={open ? "projects-row-open" : undefined}>
              <td><Link href={`/programs/${project.id}`} className="projects-name focus-ring">{project.name}</Link><small>Revision {project.sourceRevision.slice(0, 12)}</small></td>
              <td>{project.chain}</td><td>{project.visibility}</td><td><span className="projects-status">{project.status}</span></td>
              <td>{project.verification}</td>
              <td><button type="button" className="projects-open focus-ring" aria-expanded={open} aria-controls={`project-detail-${project.id}`}
                aria-label={`${open ? "Collapse" : "Expand"} details for ${project.name}`} onClick={() => setExpandedId(open ? null : project.id)}>
                {open ? "Hide" : "Details"} <ChevronDown size={15} aria-hidden="true" className={open ? "projects-chevron is-open" : "projects-chevron"} /></button></td>
            </tr>
            {open && <tr className="projects-detail-row"><td colSpan={6}>
              <div id={`project-detail-${project.id}`} className="project-expanded" role="region" aria-label={`${project.name} details`}>
                <SavedPrograms id={project.id} embedded />
              </div>
            </td></tr>}
          </Fragment>;
        })}</tbody>
      </table></div>
      {projects.length > 0 && <p className="projects-scroll-hint">Scroll right for status and verification details →</p>}
      {(unavailable || !loading) && projects.length === 0 && <div className="projects-empty">
        {unavailable ? <p>Sign in to view your {tab} projects.</p> : <>
        {error && <p role="alert">{error}</p>}
        {signedOut ? <p>Sign in to view your {tab} projects.</p>
          : error ? <button type="button" className="site-action focus-ring" onClick={() => setRefresh(value => value + 1)}>Retry</button>
            : <p>{tab === "owned" ? "No owned projects yet." : "No invitations yet."}</p>}
        </>}
      </div>}
      {error && projects.length > 0 && <p role="alert" className="projects-error">{error}</p>}
    </section>
  </div>;
}
