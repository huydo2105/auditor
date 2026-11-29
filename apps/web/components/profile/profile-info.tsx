"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Check, Copy, Inbox, Plus, Wallet } from "lucide-react";
import { ensureWalletSession } from "@/lib/wallet-session";

type SessionInfo = {
  authenticated: boolean;
  account?: string;
  expiresAt?: number;
};

export function ProfileInfo() {
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" })
      .then(res => (res.ok ? res.json() : { authenticated: false }))
      .then(data => { if (active) setSession(data); })
      .catch(() => { if (active) setSession({ authenticated: false }); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function signIn() {
    setBusy(true);
    setError("");
    try {
      const next = await ensureWalletSession();
      setSession(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Wallet sign-in failed.");
    } finally {
      setBusy(false);
    }
  }

  async function copyAddress() {
    if (!session?.account || typeof navigator === "undefined" || !navigator.clipboard) return;
    await navigator.clipboard.writeText(session.account);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <main id="main" className="site-shell profile-page">
      <div className="section-head">
        <h1>Profile</h1>
      </div>

      <article className="draft-preview mt-6">
        {loading ? (
          <p role="status">Loading account…</p>
        ) : !session?.authenticated || !session.account ? (
          <div className="grid gap-4">
            <p>Connect and sign with your Concordium wallet to view your profile details.</p>
            {error && <p role="alert" className="verification-danger">{error}</p>}
            <div>
              <button type="button" className="site-action site-action-dark focus-ring" disabled={busy} onClick={() => void signIn()}>
                <Wallet size={16} aria-hidden="true" />
                {busy ? "Signing in…" : "Sign with Concordium"}
              </button>
            </div>
          </div>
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
