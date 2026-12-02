# Connect GitHub (Issue #70)

A DeFi team may only publish an audit program for a GitHub repository it **administers**.
When GitHub OAuth is configured, publishing a `https://github.com/<owner>/<repo>` source requires:

1. a signed-in Concordium **team** wallet session,
2. a GitHub account connected to that session via OAuth (single-use `state` bound to the wallet account, PKCE S256),
3. `admin` or `maintain` permission on the repository (`GET /repos/{owner}/{repo}` → `permissions`), and
4. the pinned 40-character commit existing in that repository.

The program stores a `sourceAuthorization` record (`verified`, GitHub login, repository, permission, time). Researchers see it on the public program view (without the GitHub user id).
When OAuth is **not** configured, or the source is not on GitHub, programs are still created but labeled `unverified`. They are never silently treated as verified.

## Scopes and token handling
| Choice | Scope requested | Why |
|---|---|---|
| Public repositories (default) | `read:user` | List repos and permissions; read public commits |
| "Include private repositories" | `read:user repo` | GitHub OAuth apps have no read-only private scope. The broader scope is opt-in and explained in the UI |

- The access token stays in the API process only: AES-256-GCM encrypted in memory, never sent to the browser or the Foundry worker, and never written to disk. After an API restart the team reconnects.
- **Disconnect** deletes the token and revokes the grant at GitHub (`DELETE /applications/{client_id}/grant`).
- A GitHub App with fine-grained read-only Contents + Metadata permission is the better long-term design (Issue #82).

## Local setup (2 minutes)
1. GitHub → Settings → Developer settings → **OAuth Apps** → *New OAuth App*.
   - Homepage URL: `http://localhost:3000`
   - Authorization callback URL: `http://localhost:3000/teams/github/callback`
2. Add to the gitignored root `.env` (never commit these):
   ```
   GITHUB_CLIENT_ID=...
   GITHUB_CLIENT_SECRET=...
   GITHUB_OAUTH_REDIRECT_URI=http://localhost:3000/teams/github/callback
   # optional, 64 hex chars; otherwise a random per-process key is used
   AUDITOR_TOKEN_ENCRYPTION_KEY=...
   ```
3. Start the API with `.local/start-api.ps1` (it loads `.env`) and open `/teams/new` → **Scope** → **Connect GitHub**.

## API
| Route | Auth | Purpose |
|---|---|---|
| `GET /v1/github/status` | optional | `{configured, connected, login, scopes}` (never the token) |
| `POST /v1/github/connect` `{includePrivate}` | team session + CSRF | returns the GitHub authorize URL |
| `POST /v1/github/callback` `{code, state}` | team session + CSRF | exchanges the code; state must match this wallet account |
| `GET /v1/github/repos` | team session | repos with admin/maintain only |
| `POST /v1/github/commits` `{repo, branch?}` | team session + CSRF | branches + 20 recent commits (admin/maintain re-checked) |
| `POST /v1/github/disconnect` | team session + CSRF | delete + revoke |
