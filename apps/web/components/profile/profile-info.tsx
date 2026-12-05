"use client";

import { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";

type SessionInfo = {
  authenticated: boolean;
  account?: string;
  expiresAt?: number;
};

export function ProfileInfo() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;
    function load() { fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" })
      .then(res => (res.ok ? res.json() : { authenticated: false }))
      .then(data => { if (active) setSession(data); })
      .catch(() => { if (active) setSession({ authenticated: false }); })
      .finally(() => { if (active) setLoading(false); }); }
    load();
    window.addEventListener("auditor:session-changed", load);
    window.addEventListener("focus", load);
    const timer = window.setInterval(() => { if (!document.hidden) load(); }, 20_000);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener("auditor:session-changed", load); window.removeEventListener("focus", load); };
  }, []);

  async function copyAddress() {
    if (!session?.account || typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(session.account);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <main id="main" className="site-shell profile-page">
      <div className="section-head"><h1>Profile</h1></div>
      <article className="draft-preview mt-6">
        {loading ? (
          <p role="status">Loading account…</p>
        ) : !session?.authenticated || !session.account ? (
          <dl><div><dt>Concordium Account</dt><dd>Sign in to view your account.</dd></div>
            <div><dt>Network</dt><dd>Concordium Testnet</dd></div>
            <div><dt>Session Status</dt><dd>Signed out</dd></div></dl>
        ) : (
          <>
            <dl>
              <div>
                <dt>Concordium Account</dt>
                <dd className="flex flex-wrap items-center gap-3">
                  <span className="mono-data break-all">{session.account}</span>
                  <button type="button" className="report-secondary focus-ring" onClick={() => void copyAddress()}>
                    {copied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
                    {copied ? "Copied" : "Copy"}
                  </button>
                </dd>
              </div>
              <div>
                <dt>Network</dt>
                <dd>Concordium Testnet</dd>
              </div>
              <div>
                <dt>Session Status</dt>
                <dd>
                  Authenticated
                  {session.expiresAt ? ` · expires ${new Date(session.expiresAt).toLocaleString()}` : ""}
                </dd>
              </div>
            </dl>
          </>
        )}
      </article>
    </main>
  );
}
