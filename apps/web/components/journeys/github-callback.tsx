"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ensureWalletSession } from "@/lib/wallet-session";

/** Receives GitHub's redirect and hands code + state to the API, which validates the state server-side. */
export function GitHubCallback() {
  const params = useSearchParams();
  const router = useRouter();
  const started = useRef(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = params.get("code");
    const state = params.get("state");
    const denied = params.get("error");
    (async () => {
      if (denied || !code || !state) throw new Error(denied === "access_denied" ? "GitHub access was not granted." : "GitHub did not return an authorization code.");
      const session = await ensureWalletSession();
      const response = await fetch("/v1/github/callback", { method: "POST", credentials: "same-origin",
        headers: { "content-type": "application/json", "x-auditor-csrf": session.csrfToken }, body: JSON.stringify({ code, state }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || "GitHub connection failed.");
      router.replace("/teams/new?github=connected");
    })().catch(cause => setError(cause instanceof Error ? cause.message : "GitHub connection failed."));
  }, [params, router]);

  return <main id="main" className="site-shell draft-page">
    <div className="section-head">
      <h1>{error ? "GitHub connection failed" : "Connecting GitHub…"}</h1>
      {error ? <p role="alert" className="draft-error">{error}</p> : <p role="status">Verifying the authorization with the Auditor server.</p>}
      {error && <Link href="/teams/new" className="site-action focus-ring">Back to the program draft</Link>}
    </div>
  </main>;
}
