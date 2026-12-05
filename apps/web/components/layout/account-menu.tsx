"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Inbox, LogIn, LogOut, SlidersHorizontal, UserRound, Wallet } from "lucide-react";
import { toast } from "sonner";
import { connectConcordiumWallet, signInWithConcordium, type WalletSession } from "@/lib/wallet-session";


function shortAddress(account: string): string {
  return account.length > 14 ? `${account.slice(0, 6)}…${account.slice(-4)}` : account;
}

const walletAccountKey = "auditor:connected-wallet";

export function AccountMenu() {
  const [session, setSession] = useState<WalletSession | null>(null);
  const [walletAccount, setWalletAccount] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (error) {
      toast.error(error, { id: "wallet-auth-error", testId: "wallet-auth-error", duration: Infinity });
    } else {
      toast.dismiss("wallet-auth-error");
    }
  }, [error]);

  useEffect(() => {
    let active = true;
    queueMicrotask(() => { if (active) setWalletAccount(window.sessionStorage.getItem(walletAccountKey)); });
    const refreshSession = () => { fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" })
      .then(res => (res.ok ? res.json() : null))
      .then(data => {
        if (!active) return;
        const next = data?.authenticated && typeof data.account === "string" && typeof data.csrfToken === "string" ? data as WalletSession : null;
        setSession(next);
        if (next) {
          setWalletAccount(next.account);
          window.sessionStorage.setItem(walletAccountKey, next.account);
        }
      })
      .catch(() => { if (active) setSession(null); }); };
    refreshSession();
    window.addEventListener("focus", refreshSession);
    const timer = window.setInterval(() => { if (!document.hidden) refreshSession(); }, 20_000);

    const onSessionChanged = (event: Event) => {
      const detail = (event as CustomEvent<WalletSession | null>).detail;
      if (active && !detail) {
        setSession(null);
        return;
      }
      if (active && detail?.authenticated && typeof detail.account === "string") {
        setSession(detail);
        setWalletAccount(detail.account);
        window.sessionStorage.setItem(walletAccountKey, detail.account);
      }
    };
    window.addEventListener("auditor:session-changed", onSessionChanged);

    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", refreshSession);
      window.removeEventListener("auditor:session-changed", onSessionChanged);
    };
  }, []);

  useEffect(() => {
    if (!menuOpen && !error) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenuOpen(false);
        setError(null);
      }
    };
    const onPointerDown = (event: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [menuOpen, error]);

  async function connectConcordium() {
    setBusy(true);
    setError(null);
    try {
      const account = await connectConcordiumWallet();
      window.sessionStorage.setItem(walletAccountKey, account);
      setWalletAccount(account);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet connection was cancelled or failed.");
    } finally {
      setBusy(false);
    }
  }

  async function signIn() {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const authenticated = await signInWithConcordium();
      setSession(authenticated);
      setWalletAccount(authenticated.account);
      window.sessionStorage.setItem(walletAccountKey, authenticated.account);
      setMenuOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Wallet sign-in was cancelled or failed.");
    } finally {
      setBusy(false);
    }
  }

  async function signOut() {
    if (!session || busy) return;
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/v1/auth/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: { "x-auditor-csrf": session.csrfToken },
      });
      if (!response.ok) {
        setError("Could not sign out. Your Auditor session is still active.");
        return;
      }
      setSession(null);
      setWalletAccount(null);
      window.sessionStorage.removeItem(walletAccountKey);
      setMenuOpen(false);
      window.dispatchEvent(new CustomEvent("auditor:session-changed", { detail: null }));
    } catch {
      setError("Could not sign out. Your Auditor session is still active.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div ref={wrapRef} className="account-menu-wrap">
      {!walletAccount && !session ? (
        <button
          type="button"
          className="header-connect-btn focus-ring"
          onClick={connectConcordium}
          disabled={busy}
          aria-label="Connect Concordium wallet"
        >
          <Wallet size={15} aria-hidden="true" />
          <span className="header-connect-label">{busy ? "Check your wallet…" : "Connect Concordium"}</span>
        </button>
      ) : (
        <div className="account-authed">
          <button
            type="button"
            className="header-avatar-btn focus-ring"
            aria-haspopup="menu"
            aria-expanded={menuOpen}
            aria-label={`Account menu for ${shortAddress(walletAccount ?? session!.account)}`}
            onClick={() => setMenuOpen(open => !open)}
          >
            <span className="header-avatar-mark" aria-hidden="true">{(walletAccount ?? session!.account).slice(0, 2).toUpperCase()}</span>
          </button>
          {menuOpen && (
            <div className="account-dropdown" role="menu" aria-label="Connected Concordium account">
              <div className="account-dropdown-head">
                <strong className="mono-data" data-testid="connected-account">{shortAddress(walletAccount ?? session!.account)}</strong>
              </div>
              <div className="account-dropdown-links">
                <Link href="/profile" className="account-dropdown-item focus-ring" role="menuitem" onClick={() => setMenuOpen(false)}>
                  <UserRound size={15} aria-hidden="true" /><span>Profile</span>
                </Link>
                <Link href="/inbox" className="account-dropdown-item focus-ring" role="menuitem" onClick={() => setMenuOpen(false)}>
                  <Inbox size={15} aria-hidden="true" /><span>Inbox</span>
                </Link>
                <Link href="/teams/new" className="account-dropdown-item focus-ring" role="menuitem" onClick={() => setMenuOpen(false)}>
                  <SlidersHorizontal size={15} aria-hidden="true" />
                  <span>Create a program</span>
                </Link>
                {session ? <button
                  type="button"
                  className="account-dropdown-item account-signout focus-ring"
                  role="menuitem"
                  disabled={busy}
                  onClick={signOut}
                >
                  <LogOut size={15} aria-hidden="true" />
                  <span>Sign out</span>
                </button> : <button
                  type="button"
                  className="account-dropdown-item focus-ring"
                  role="menuitem"
                  disabled={busy}
                  onClick={() => void signIn()}
                >
                  <LogIn size={15} aria-hidden="true" />
                  <span>{busy ? "Signing in…" : "Sign in to Auditor"}</span>
                </button>}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
