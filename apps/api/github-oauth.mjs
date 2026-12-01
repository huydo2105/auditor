import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * GitHub OAuth for team programs (Issue #70).
 *
 * Goal: a team may only publish an audit program for a GitHub repository it administers.
 * - OAuth web flow with a single-use `state` bound to the signed-in Concordium account, plus PKCE.
 * - Minimal scopes: `read:user` (public repos). `repo` only if the team opts into private repos.
 * - The access token never leaves this process: it is AES-256-GCM encrypted in memory, never
 *   sent to the browser or the worker, never persisted, and revoked on disconnect.
 * - Publishing requires `admin` or `maintain` permission on the repo and that the pinned commit exists.
 */

const API_VERSION = "2022-11-28";
const STATE_TTL_MS = 10 * 60_000;
const MAX_PENDING = 200;
const REPO_RE = /^https:\/\/github\.com\/([A-Za-z0-9-]{1,39})\/([A-Za-z0-9._-]{1,100})\/?$/;
const NAME_RE = /^[A-Za-z0-9._-]{1,100}$/;
const OWNER_RE = /^[A-Za-z0-9-]{1,39}$/;
const SHA_RE = /^[a-f0-9]{40}$/;
const BRANCH_RE = /^[A-Za-z0-9._\/-]{1,200}$/;

const fail = (status, message) => Object.assign(new Error(message), { status });
const b64url = buffer => buffer.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export function parseGitHubRepoUrl(url) {
  const match = typeof url === "string" ? REPO_RE.exec(url.trim()) : null;
  if (!match || match[2] === "." || match[2] === "..") return null;
  return { owner: match[1], repo: match[2].replace(/\.git$/, "") };
}

export function createGitHubOAuth({
  clientId = process.env.GITHUB_CLIENT_ID,
  clientSecret = process.env.GITHUB_CLIENT_SECRET,
  redirectUri = process.env.GITHUB_OAUTH_REDIRECT_URI,
  encryptionKeyHex = process.env.AUDITOR_TOKEN_ENCRYPTION_KEY,
  fetchImpl = globalThis.fetch,
  oauthBase = "https://github.com",
  apiBase = "https://api.github.com",
  now = Date.now,
} = {}) {
  const configured = typeof clientId === "string" && clientId.length >= 8 && typeof clientSecret === "string"
    && clientSecret.length >= 16 && typeof redirectUri === "string" && /^https?:\/\/[^\s]+\/teams\/github\/callback$/.test(redirectUri);
  const key = /^[a-f0-9]{64}$/i.test(encryptionKeyHex ?? "") ? Buffer.from(encryptionKeyHex, "hex") : randomBytes(32);
  const pending = new Map();
  const connections = new Map();

  const seal = token => {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
    return { iv, data, tag: cipher.getAuthTag() };
  };
  const unseal = ({ iv, data, tag }) => {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  };

  async function github(path, token, { method = "GET", body } = {}) {
    const response = await fetchImpl(`${apiBase}${path}`, {
      method,
      headers: { accept: "application/vnd.github+json", "x-github-api-version": API_VERSION, "user-agent": "auditor-oauth",
        authorization: `Bearer ${token}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (response.status === 401) throw fail(401, "GitHub authorization expired; reconnect GitHub");
    if (response.status === 404) return null;
    if (!response.ok) throw fail(502, `GitHub API error (${response.status})`);
    return response.json();
  }

  function tokenFor(account) {
    const connection = connections.get(account);
    if (!connection) throw fail(403, "connect GitHub to prove you administer this repository");
    return { connection, token: unseal(connection.sealed) };
  }

  function prune() {
    const current = now();
    for (const [state, item] of pending) if (item.expiresAt <= current) pending.delete(state);
  }

  return {
    isConfigured: () => configured,

    status(account) {
      const connection = account ? connections.get(account) : null;
      return { configured, connected: Boolean(connection), login: connection?.login ?? null,
        scopes: connection?.scopes ?? [], includePrivate: connection?.includePrivate ?? false };
    },

    /** Step 1: authorize URL with single-use state bound to this Concordium account. */
    begin(account, { includePrivate = false } = {}) {
      if (!configured) throw fail(503, "GitHub OAuth is not configured on this server");
      if (!account) throw fail(401, "wallet session required");
      prune();
      if (pending.size >= MAX_PENDING) throw fail(503, "too many pending GitHub connections");
      const state = b64url(randomBytes(24));
      const verifier = b64url(randomBytes(32));
      const challenge = b64url(createHash("sha256").update(verifier).digest());
      const scope = includePrivate ? "read:user repo" : "read:user";
      pending.set(state, { account, verifier, includePrivate: Boolean(includePrivate), expiresAt: now() + STATE_TTL_MS });
      const url = new URL("/login/oauth/authorize", oauthBase);
      for (const [name, value] of Object.entries({ client_id: clientId, redirect_uri: redirectUri, scope, state,
        code_challenge: challenge, code_challenge_method: "S256", allow_signup: "false" })) url.searchParams.set(name, value);
      return { authorizeUrl: url.toString(), scope };
    },

    /** Step 2: exchange the code. State must exist, be unexpired, unused and belong to this account. */
    async complete(account, { code, state } = {}) {
      if (!configured) throw fail(503, "GitHub OAuth is not configured on this server");
      if (typeof code !== "string" || !/^[A-Za-z0-9_-]{8,128}$/.test(code)
        || typeof state !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(state)) throw fail(400, "invalid GitHub callback");
      const item = pending.get(state);
      pending.delete(state);
      if (!item || item.expiresAt <= now()) throw fail(400, "GitHub connection request expired or already used");
      if (item.account !== account) throw fail(403, "GitHub connection was started by a different account");
      const response = await fetchImpl(new URL("/login/oauth/access_token", oauthBase), {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: JSON.stringify({ client_id: clientId, client_secret: clientSecret, code, redirect_uri: redirectUri, code_verifier: item.verifier }),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || typeof result.access_token !== "string" || !result.access_token) {
        throw fail(400, "GitHub rejected the authorization code");
      }
      const user = await github("/user", result.access_token);
      if (!user?.login) throw fail(502, "GitHub user lookup failed");
      const previous = connections.get(account);
      connections.set(account, { sealed: seal(result.access_token), login: user.login, githubId: user.id,
        scopes: String(result.scope ?? "").split(/[,\s]+/).filter(Boolean), includePrivate: item.includePrivate,
        connectedAt: new Date(now()).toISOString() });
      if (previous) await this.revokeSealed(previous).catch(() => {});
      return this.status(account);
    },

    async revokeSealed(connection) {
      const token = unseal(connection.sealed);
      await fetchImpl(`${apiBase}/applications/${encodeURIComponent(clientId)}/grant`, {
        method: "DELETE",
        headers: { accept: "application/vnd.github+json", "content-type": "application/json",
          authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString("base64")}` },
        body: JSON.stringify({ access_token: token }),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
    },

    async disconnect(account) {
      const connection = connections.get(account);
      connections.delete(account);
      if (connection) await this.revokeSealed(connection).catch(() => {});
      return this.status(account);
    },

    /** Repos the connected user can administer (the only ones they may publish a program for). */
    async listAdminRepos(account) {
      const { token } = tokenFor(account);
      const repos = await github("/user/repos?per_page=100&sort=pushed&affiliation=owner,collaborator,organization_member", token) ?? [];
      return repos.filter(repo => repo?.permissions?.admin || repo?.permissions?.maintain).map(repo => ({
        fullName: repo.full_name, htmlUrl: repo.html_url, private: Boolean(repo.private), defaultBranch: repo.default_branch,
        permission: repo.permissions.admin ? "admin" : "maintain",
      }));
    },

    async listCommits(account, { owner, repo, branch }) {
      if (!OWNER_RE.test(owner ?? "") || !NAME_RE.test(repo ?? "") || (branch !== undefined && !BRANCH_RE.test(branch))) {
        throw fail(400, "invalid repository or branch");
      }
      const { token } = tokenFor(account);
      const access = await github(`/repos/${owner}/${repo}`, token);
      if (!access?.permissions?.admin && !access?.permissions?.maintain) throw fail(403, "admin or maintain permission required on this repository");
      const ref = branch ?? access.default_branch;
      const [branches, commits] = await Promise.all([
        github(`/repos/${owner}/${repo}/branches?per_page=100`, token),
        github(`/repos/${owner}/${repo}/commits?per_page=20&sha=${encodeURIComponent(ref)}`, token),
      ]);
      return {
        branch: ref,
        branches: (branches ?? []).map(item => item.name).filter(name => typeof name === "string"),
        commits: (commits ?? []).filter(item => SHA_RE.test(item?.sha ?? "")).map(item => ({
          sha: item.sha, message: String(item.commit?.message ?? "").split("\n")[0].slice(0, 120),
          date: item.commit?.committer?.date ?? null,
        })),
      };
    },

    /**
     * Publishing gate: the connected GitHub user must administer the repo and the pinned commit must exist.
     * Returns the authorization record stored on the program.
     */
    async authorizeProgramSource(account, sourceUrl, sourceRevision) {
      const parsed = parseGitHubRepoUrl(sourceUrl);
      if (!parsed) throw fail(400, "sourceUrl must be https://github.com/<owner>/<repo>");
      if (!SHA_RE.test(String(sourceRevision).toLowerCase())) throw fail(400, "sourceRevision must be a 40-character commit SHA");
      const { connection, token } = tokenFor(account);
      const repo = await github(`/repos/${parsed.owner}/${parsed.repo}`, token);
      if (!repo) throw fail(403, "repository not found or not visible to the connected GitHub account");
      const permission = repo.permissions?.admin ? "admin" : repo.permissions?.maintain ? "maintain" : null;
      if (!permission) throw fail(403, "admin or maintain permission required on this repository");
      const commit = await github(`/repos/${parsed.owner}/${parsed.repo}/commits/${String(sourceRevision).toLowerCase()}`, token);
      if (!commit || commit.sha?.toLowerCase() !== String(sourceRevision).toLowerCase()) throw fail(400, "pinned commit does not exist in this repository");
      return { status: "verified", provider: "github", login: connection.login, githubId: connection.githubId,
        repository: repo.full_name, repositoryId: repo.id, private: Boolean(repo.private), permission,
        verifiedAt: new Date(now()).toISOString() };
    },
  };
}
