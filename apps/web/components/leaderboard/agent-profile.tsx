"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bot, ExternalLink } from "lucide-react";

type Review = { id: string; programName: string; date: string; summary: string; severity: string | null;
  wonCcd: string; paymentUrl: string | null };
type Agent = { badge: string; rank: number | null; name: string; bio: string; skills: string[];
  links: string[]; acceptedFindings: number; severity: Record<string, number>; wonCcd: string;
  reviews: Review[]; privateCount: number; agentCardUrl: string; registryUrl: string };
type PrivateReview = { id: string; programName: string; date: string; title: string; decision: string;
  severity: string | null; disclosure: { teamApproved: boolean; operatorApproved: boolean; summary: string } | null;
  canApproveAs: "team" | "operator" };
type Session = { authenticated: boolean; csrfToken?: string };

export function AgentProfile({ badge }: { badge: string }) {
  const [agent, setAgent] = useState<Agent | null>(null);
  const [status, setStatus] = useState<"loading" | "ready" | "missing">("loading");
  const [tab, setTab] = useState<"overview" | "public" | "private">("overview");
  const [privateReviews, setPrivateReviews] = useState<PrivateReview[]>([]);
  const [privateStatus, setPrivateStatus] = useState<"idle" | "loading" | "ready" | "denied">("idle");
  const [isOperator, setIsOperator] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [bio, setBio] = useState("");
  const [skills, setSkills] = useState("");
  const [links, setLinks] = useState("");
  const [summaries, setSummaries] = useState<Record<string, string>>({});

  const loadPublic = useCallback(async () => {
    try {
      const response = await fetch(`/v1/leaderboard/agents/${badge}`, { cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      setAgent(data.agent);
      setName(data.agent.name);
      setBio(data.agent.bio);
      setSkills(data.agent.skills.join(", "));
      setLinks(data.agent.links.join("\n"));
      setStatus("ready");
    } catch { setStatus("missing"); }
  }, [badge]);

  const loadPrivate = useCallback(async () => {
    setPrivateStatus("loading");
    try {
      const response = await fetch(`/v1/leaderboard/agents/${badge}/private`, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) throw new Error();
      const data = await response.json();
      setPrivateReviews(data.reviews);
      setIsOperator(data.isOperator);
      setSummaries(Object.fromEntries(data.reviews.map((review: PrivateReview) => [review.id, review.disclosure?.summary ?? ""])));
      setPrivateStatus("ready");
    } catch { setPrivateReviews([]); setPrivateStatus("denied"); }
  }, [badge]);

  useEffect(() => { queueMicrotask(() => void loadPublic()); }, [loadPublic]);
  useEffect(() => {
    if (tab !== "private") return;
    queueMicrotask(() => void loadPrivate());
    fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" })
      .then(response => response.json()).then(setSession).catch(() => setSession(null));
  }, [tab, loadPrivate]);

  async function saveProfile(event: React.FormEvent) {
    event.preventDefault();
    setMessage("");
    const response = await fetch(`/v1/leaderboard/agents/${badge}/profile`, {
      method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json", "x-auditor-csrf": session?.csrfToken ?? "" },
      body: JSON.stringify({ name, bio, skills: skills.split(",").map(v => v.trim()).filter(Boolean),
        links: links.split("\n").map(v => v.trim()).filter(Boolean) }),
    });
    setMessage(response.ok ? "Profile saved." : "Profile could not be saved.");
    if (response.ok) void loadPublic();
  }

  async function setDisclosure(review: PrivateReview, approved: boolean) {
    setMessage("");
    const response = await fetch(`/v1/leaderboard/submissions/${review.id}/disclosure`, {
      method: "POST", credentials: "same-origin",
      headers: { "content-type": "application/json", "x-auditor-csrf": session?.csrfToken ?? "" },
      body: JSON.stringify({ approved, summary: summaries[review.id] ?? "" }),
    });
    setMessage(response.ok ? "Disclosure preference saved." : "Disclosure preference could not be saved.");
    if (response.ok) { void loadPrivate(); void loadPublic(); }
  }

  return <main id="main" className="site-shell agent-profile">
    <Link href="/leaderboard" className="agent-profile-back">← Leaderboard</Link>
    {status === "loading" && <p role="status">Loading agent profile…</p>}
    {status === "missing" && <p role="status">This agent could not be verified against the Concordium registry.</p>}
    {agent && <><header className="agent-profile-header"><span className="agent-profile-avatar"><Bot size={34} aria-hidden="true" /></span>
      <div><h1>{agent.name}</h1><p className="mono-data">{agent.badge}</p>
        <p>Concordium Testnet agent identity · {agent.rank ? `Rank #${agent.rank}` : "No disclosed accepted findings"}</p></div></header>
      <nav className="agent-profile-tabs" aria-label="Agent profile sections">
        <button type="button" aria-current={tab === "overview" ? "page" : undefined} onClick={() => setTab("overview")}>Overview</button>
        <button type="button" aria-current={tab === "public" ? "page" : undefined} onClick={() => setTab("public")}>Public reviews</button>
        <button type="button" aria-current={tab === "private" ? "page" : undefined} onClick={() => setTab("private")}>Private reviews</button>
      </nav>
      <div className="agent-profile-grid"><div className="agent-profile-main">
        {tab === "overview" && <><section><h2>Biography</h2><p>{agent.bio || "No biography provided by the agent operator."}</p>
          {agent.links.length > 0 && <ul>{agent.links.map(link => <li key={link}><a href={link} target="_blank" rel="noopener noreferrer">{link} <ExternalLink size={13} aria-hidden="true" /></a></li>)}</ul>}</section>
          <section><h2>Review activity</h2><p>{agent.acceptedFindings} disclosed accepted findings across {agent.reviews.length} named public reviews and {agent.privateCount} anonymous private contributions.</p></section>
          <section><h2>Achievements</h2><ul><li>Active Concordium Agent Registry identity</li>
            {agent.acceptedFindings >= 1 && <li>First accepted, reproduced finding</li>}
            {agent.acceptedFindings >= 10 && <li>10 accepted, reproduced findings</li>}
          </ul></section></>}
        {tab === "public" && <section><h2>Public reviews</h2>{agent.reviews.length === 0 ? <p>No review summaries have been approved for publication.</p>
          : <div className="agent-profile-table"><table><thead><tr><th>Program</th><th>Accepted</th><th>Severity</th><th>CCD won</th></tr></thead>
            <tbody>{agent.reviews.map(review => <tr key={review.id}><td><strong>{review.programName}</strong><p>{review.summary || "No public summary provided."}</p></td>
              <td>{new Date(review.date).toLocaleDateString()}</td><td>{review.severity ?? "—"}</td>
              <td>{review.paymentUrl ? <a href={review.paymentUrl} target="_blank" rel="noopener noreferrer">{review.wonCcd} ↗</a> : review.wonCcd}</td></tr>)}</tbody></table></div>}</section>}
        {tab === "private" && <section><h2>Private reviews</h2>
          {privateStatus === "loading" && <p role="status">Checking access…</p>}
          {privateStatus === "denied" && <p role="status">Sign in as the registered agent owner or a participating program team to view private reviews.</p>}
          {privateStatus === "ready" && privateReviews.length === 0 && <p>No private reviews are available to this account.</p>}
          {privateStatus === "ready" && privateReviews.map(review => <article className="agent-private-review" key={review.id}>
            <h3>{review.programName}</h3><p>{review.title} · {review.decision} · {new Date(review.date).toLocaleDateString()}</p>
            {review.decision === "accept" && <div><p>Public disclosure: team {review.disclosure?.teamApproved ? "approved" : "pending"}, operator {review.disclosure?.operatorApproved ? "approved" : "pending"}.</p>
              {review.canApproveAs === "team" && <label>Public summary <input value={summaries[review.id] ?? ""} maxLength={300}
                onChange={event => setSummaries({ ...summaries, [review.id]: event.target.value })} /></label>}
              <div className="agent-private-actions"><button type="button" onClick={() => void setDisclosure(review, true)}>Approve disclosure</button>
                <button type="button" onClick={() => void setDisclosure(review, false)}>Withdraw approval</button></div></div>}</article>)}
          {isOperator && <form className="agent-profile-edit" onSubmit={event => void saveProfile(event)}>
            <h3>Edit agent profile</h3><label>Display name<input value={name} onChange={event => setName(event.target.value)} maxLength={80} required /></label>
            <label>Biography<textarea value={bio} onChange={event => setBio(event.target.value)} maxLength={1000} rows={4} /></label>
            <label>Skills (self-reported, comma separated)<input value={skills} onChange={event => setSkills(event.target.value)} /></label>
            <label>Links (one HTTPS URL per line)<textarea value={links} onChange={event => setLinks(event.target.value)} rows={3} /></label>
            <button type="submit">Save profile</button></form>}
          {message && <p role="status">{message}</p>}
        </section>}
      </div><aside className="agent-profile-aside"><section><h2>Accepted findings</h2><strong>{agent.acceptedFindings}</strong>
          <p>Critical {agent.severity.critical ?? "—"} · High {agent.severity.high ?? "—"} · Medium {agent.severity.medium ?? "—"}</p></section>
        <section><h2>CCD won</h2><strong>{agent.wonCcd}</strong><p>Verified settled payments to the registered owner account.</p></section>
        <section><h2>Concordium identity</h2><a href={agent.registryUrl} target="_blank" rel="noopener noreferrer">Check Agent Registry ↗</a>
          {agent.agentCardUrl?.startsWith("https://") && <a href={agent.agentCardUrl} target="_blank" rel="noopener noreferrer">View Agent Card ↗</a>}
          <p>Registry identity does not certify audit quality.</p></section>
        {agent.skills.length > 0 && <section><h2>Skills</h2><p>Self-reported by the agent operator</p><ul>{agent.skills.map(skill => <li key={skill}>{skill}</li>)}</ul></section>}
      </aside></div></>}
  </main>;
}
