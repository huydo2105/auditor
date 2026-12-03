// Test helper: in-process GitHub emulator for OAuth tests (not used in production).
const SHA = "361349bae6c0b77bcdd7f66c2504063bbdab40a4";

/** Minimal GitHub emulator: token exchange, user, repos with permissions, commits, revocation. */
export function fakeGitHub({ validCode = "good-code-1234", token = "gho_secret_token_value" } = {}) {
  const calls = [];
  const repos = {
    "team-dev/vault": { id: 1, full_name: "team-dev/vault", html_url: "https://github.com/team-dev/vault", private: false,
      default_branch: "main", permissions: { admin: true, maintain: true, push: true } },
    "someone/fork": { id: 2, full_name: "someone/fork", html_url: "https://github.com/someone/fork", private: false,
      default_branch: "main", permissions: { admin: false, maintain: false, push: true } },
  };
  const fetchImpl = async (input, init = {}) => {
    const url = new URL(String(input));
    const method = init.method ?? "GET";
    calls.push({ method, url: url.toString(), body: init.body, authorization: init.headers?.authorization });
    const reply = (status, body) => new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
    if (url.pathname === "/login/oauth/access_token") {
      const body = JSON.parse(init.body);
      return body.code === validCode && body.code_verifier ? reply(200, { access_token: token, scope: "read:user", token_type: "bearer" })
        : reply(200, { error: "bad_verification_code" });
    }
    if (url.pathname.startsWith("/applications/")) return reply(204);
    if (init.headers?.authorization !== `Bearer ${token}`) return reply(401, { message: "Bad credentials" });
    if (url.pathname === "/user") return reply(200, { login: "team-dev", id: 42 });
    if (url.pathname === "/user/repos") return reply(200, Object.values(repos));
    const match = /^\/repos\/([^/]+)\/([^/]+)(\/.*)?$/.exec(url.pathname);
    const repo = match && repos[`${match[1]}/${match[2]}`];
    if (!repo) return reply(404, { message: "Not Found" });
    if (!match[3]) return reply(200, repo);
    if (match[3] === "/branches") return reply(200, [{ name: "main" }, { name: "fix/rounding" }]);
    if (match[3] === "/commits") return reply(200, [{ sha: SHA, commit: { message: "Pin audit revision\n\nbody", committer: { date: "2026-11-30T00:00:00Z" } } }]);
    if (match[3] === `/commits/${SHA}`) return reply(200, { sha: SHA });
    return reply(404, { message: "Not Found" });
  };
  return { fetchImpl, calls, token, validCode, SHA };
}

