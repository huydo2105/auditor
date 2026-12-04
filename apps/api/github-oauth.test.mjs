import test from "node:test";
import assert from "node:assert/strict";
import { createGitHubOAuth, parseGitHubRepoUrl } from "./github-oauth.mjs";
import { fakeGitHub } from "./github-fake.mjs";

const ACCOUNT = "4kL7NH18ytDXaKsoHZi8mfRC9LfNC9meiATmoqs2n2NnBZskhm";
const OTHER = "3XSLuJcXg6xEua6iBPnWacc3iWh93yEDMCqX8FbE3RDSbEnT9P";
const SHA = "361349bae6c0b77bcdd7f66c2504063bbdab40a4";
const CONFIG = { clientId: "Iv1.testclientid", clientSecret: "test-client-secret-0123456789",
  redirectUri: "http://127.0.0.1:3000/teams/github/callback", encryptionKeyHex: "ab".repeat(32) };

const connect = async (oauth, gh, account = ACCOUNT) => {
  const { authorizeUrl } = oauth.begin(account);
  const state = new URL(authorizeUrl).searchParams.get("state");
  return oauth.complete(account, { code: gh.validCode, state });
};

test("parseGitHubRepoUrl accepts only https://github.com/<owner>/<repo>", () => {
  assert.deepEqual(parseGitHubRepoUrl("https://github.com/team-dev/vault"), { owner: "team-dev", repo: "vault" });
  for (const bad of ["http://github.com/a/b", "https://github.com/a/b/tree/main", "https://gitlab.com/a/b", "https://github.com/a/..", "https://github.com.evil.io/a/b"]) {
    assert.equal(parseGitHubRepoUrl(bad), null, bad);
  }
});

test("unconfigured OAuth refuses to start and reports configured=false", () => {
  const oauth = createGitHubOAuth({ clientId: "", clientSecret: "", redirectUri: "" });
  assert.equal(oauth.status(ACCOUNT).configured, false);
  assert.throws(() => oauth.begin(ACCOUNT), error => error.status === 503);
});

test("authorize URL uses minimal scope, single-use state and PKCE S256", () => {
  const oauth = createGitHubOAuth({ ...CONFIG, fetchImpl: fakeGitHub().fetchImpl });
  const url = new URL(oauth.begin(ACCOUNT).authorizeUrl);
  assert.equal(url.origin + url.pathname, "https://github.com/login/oauth/authorize");
  assert.equal(url.searchParams.get("scope"), "read:user");
  assert.equal(url.searchParams.get("code_challenge_method"), "S256");
  assert.match(url.searchParams.get("state"), /^[A-Za-z0-9_-]{32}$/);
  assert.equal(new URL(oauth.begin(ACCOUNT, { includePrivate: true }).authorizeUrl).searchParams.get("scope"), "read:user repo");
});

test("callback rejects forged, reused, expired and cross-account state", async () => {
  const gh = fakeGitHub();
  let clock = 1_000;
  const oauth = createGitHubOAuth({ ...CONFIG, fetchImpl: gh.fetchImpl, now: () => clock });
  await assert.rejects(oauth.complete(ACCOUNT, { code: gh.validCode, state: "forged-state-value-000000" }), error => error.status === 400);
  const state1 = new URL(oauth.begin(ACCOUNT).authorizeUrl).searchParams.get("state");
  await assert.rejects(oauth.complete(OTHER, { code: gh.validCode, state: state1 }), error => error.status === 403);
  await assert.rejects(oauth.complete(ACCOUNT, { code: gh.validCode, state: state1 }), /expired or already used/, "state is single-use even after a failed attempt");
  const state2 = new URL(oauth.begin(ACCOUNT).authorizeUrl).searchParams.get("state");
  clock += 11 * 60_000;
  await assert.rejects(oauth.complete(ACCOUNT, { code: gh.validCode, state: state2 }), /expired/);
  const state3 = new URL(oauth.begin(ACCOUNT).authorizeUrl).searchParams.get("state");
  await assert.rejects(oauth.complete(ACCOUNT, { code: "wrong-code-999", state: state3 }), /rejected/);
  assert.equal(oauth.status(ACCOUNT).connected, false);
});

test("connected account: token never appears in status, repos limited to admin/maintain, commits listed", async () => {
  const gh = fakeGitHub();
  const oauth = createGitHubOAuth({ ...CONFIG, fetchImpl: gh.fetchImpl });
  const status = await connect(oauth, gh);
  assert.deepEqual({ connected: status.connected, login: status.login }, { connected: true, login: "team-dev" });
  assert.ok(!JSON.stringify(status).includes(gh.token));
  const repos = await oauth.listAdminRepos(ACCOUNT);
  assert.deepEqual(repos.map(repo => repo.fullName), ["team-dev/vault"]);
  const commits = await oauth.listCommits(ACCOUNT, { owner: "team-dev", repo: "vault" });
  assert.equal(commits.branch, "main");
  assert.deepEqual(commits.branches, ["main", "fix/rounding"]);
  assert.equal(commits.commits[0].message, "Pin audit revision");
  await assert.rejects(oauth.listCommits(ACCOUNT, { owner: "someone", repo: "fork" }), error => error.status === 403);
  await assert.rejects(oauth.listCommits(ACCOUNT, { owner: "../x", repo: "vault" }), error => error.status === 400);
  await assert.rejects(oauth.listAdminRepos(OTHER), error => error.status === 403, "another wallet cannot use this connection");
});

test("publish gate: admin + existing commit verified; push-only, missing commit and disconnected fail", async () => {
  const gh = fakeGitHub();
  const oauth = createGitHubOAuth({ ...CONFIG, fetchImpl: gh.fetchImpl });
  await assert.rejects(oauth.authorizeProgramSource(ACCOUNT, "https://github.com/team-dev/vault", SHA), error => error.status === 403);
  await connect(oauth, gh);
  const auth = await oauth.authorizeProgramSource(ACCOUNT, "https://github.com/team-dev/vault", SHA);
  assert.deepEqual({ status: auth.status, login: auth.login, permission: auth.permission, repository: auth.repository },
    { status: "verified", login: "team-dev", permission: "admin", repository: "team-dev/vault" });
  await assert.rejects(oauth.authorizeProgramSource(ACCOUNT, "https://github.com/someone/fork", SHA), /admin or maintain/);
  await assert.rejects(oauth.authorizeProgramSource(ACCOUNT, "https://github.com/team-dev/vault", "f".repeat(40)), /does not exist/);
  await assert.rejects(oauth.authorizeProgramSource(ACCOUNT, "https://github.com/nobody/private", SHA), error => error.status === 403);
  await oauth.disconnect(ACCOUNT);
  assert.ok(gh.calls.some(call => call.method === "DELETE" && call.url.includes("/applications/Iv1.testclientid/grant")), "token revoked at GitHub");
  await assert.rejects(oauth.authorizeProgramSource(ACCOUNT, "https://github.com/team-dev/vault", SHA), error => error.status === 403);
});
