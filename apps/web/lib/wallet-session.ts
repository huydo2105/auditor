export type WalletSession = { authenticated: true; account: string; csrfToken: string; expiresAt?: number };

type ConcordiumProvider = {
  requestAccounts?: () => Promise<string[] | undefined>;
  connect?: () => Promise<string | undefined>;
  signMessage: (account: string, message: string) => Promise<unknown>;
};

export class WalletSignInError extends Error {}

async function concordiumProvider(): Promise<ConcordiumProvider> {
  const { detectConcordiumProvider } = await import("@concordium/browser-wallet-api-helpers");
  try {
    return await detectConcordiumProvider(2000) as unknown as ConcordiumProvider;
  } catch {
    throw new WalletSignInError("Concordium Browser Wallet not detected. Install or unlock the extension to connect.");
  }
}

async function selectedAccount(provider: ConcordiumProvider): Promise<string> {
  let account: string | undefined;
  if (typeof provider.requestAccounts === "function") account = (await provider.requestAccounts())?.[0];
  if (!account && typeof provider.connect === "function") account = await provider.connect();
  if (!account) throw new WalletSignInError("No Concordium account was selected in the wallet.");
  return account;
}

/** Wallet connection is local to the browser and does not depend on the Auditor API. */
export async function connectConcordiumWallet(): Promise<string> {
  return selectedAccount(await concordiumProvider());
}

/** Returns the current Auditor session, or null when the visitor is not signed in. */
export async function currentWalletSession(): Promise<WalletSession | null> {
  const existing = await fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" })
    .then(response => response.ok ? response.json() : null).catch(() => null);
  return existing?.authenticated && typeof existing.account === "string" && typeof existing.csrfToken === "string"
    ? existing : null;
}

/** Sign a challenge only when the user explicitly requests an Auditor session. */
export async function signInWithConcordium(): Promise<WalletSession> {
  const provider = await concordiumProvider();
  const account = await selectedAccount(provider);

  const challengeResponse = await fetch("/v1/auth/concordium/challenge", {
    method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ account }),
  });
  const challenge = await challengeResponse.json().catch(() => ({}));
  if (!challengeResponse.ok) throw new WalletSignInError(challenge.error || "Could not request a wallet challenge.");
  const signature = await provider.signMessage(account, challenge.message);
  const verifyResponse = await fetch("/v1/auth/concordium/verify", {
    method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" },
    body: JSON.stringify({ account, challengeId: challenge.challengeId, signature }),
  });
  const session = await verifyResponse.json().catch(() => ({}));
  if (!verifyResponse.ok) throw new WalletSignInError(session.error || "Wallet signature could not be verified.");
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("auditor:session-changed", { detail: session }));
  }
  return session;
}

export async function ensureWalletSession(): Promise<WalletSession> {
  return (await currentWalletSession()) ?? signInWithConcordium();
}
