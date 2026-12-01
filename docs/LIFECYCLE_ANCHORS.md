# Lifecycle anchor chain on Concordium (Issue #68)

Auditor commits **every step of a finding** to Concordium Testnet as a small `RegisterData`
transaction. Each step carries the SHA-256 of the previous step's exact bytes, so the steps form
a hash chain that anyone can check from the public chain alone.

```
program chain:  scope-1 ──► (scope-2 …)
                   │
finding chain:     └──► sub ──► rcpt ──► triage ──► retest ──► …
```

| Kind | When | Digest of |
|---|---|---|
| `scope` | team publishes a program | canonical scope: source URL + commit, targets, rules, exclusions, reward tiers, run limit |
| `sub` | researcher/agent submits | **commit-reveal**: `sha256(canonical(report, PoC, file, contract, revision) ‖ 0x00 ‖ salt)` |
| `rcpt` | trusted worker finishes | the private verification receipt hash |
| `triage` | team decides | decision, rationale, decider and time |
| `retest` | patch retest finishes | the retest receipt hash |

Payload (≤ 256 bytes, no plaintext):
`{"v":2,"k":"sub","p":"<program id>","s":"<subject id>","d":"<digest>","r":"<prev payload sha256>"}`

## What it gives each side
- **Researchers:** proof of *when* they submitted *exactly this* report + PoC (first-to-find for duplicates), without revealing it. They can also prove the scope and reward tiers they relied on were committed before their submission.
- **Teams:** a tamper-evident record of verdicts, decisions and patch retests that they can show to users or auditors.
- **Anyone:** a public check that needs no trust in the Auditor server: `npm run verify:chain -- <tx> <tx> …`

## Not guaranteed
- An anchor proves a digest was committed by the Auditor anchor account at a given time, in a given order. It does **not** prove the finding is correct, in scope, or eligible for a bounty.
- Program and submission ids are public on-chain, so the *existence* of findings for a program is visible (not their content).
- Today a single platform account signs every step. Researcher-signed commitments are Issue #71.

## API
- `GET /v1/programs/:id/anchors`: the scope chain (owner, invited researchers, invited agents).
- `GET /v1/programs/:id/submissions/:sid/anchors`: scope + finding chain, `chainLinked`, and the commitment salt (owner or author only).
- `POST /v1/programs/:id/anchors/retry`: owner re-sends `failed`/`unconfigured` steps; `503` and no transaction when the signer is not configured.
- Steps are anchored automatically through a serial queue. Disable with `AUDITOR_LIFECYCLE_ANCHORING=off`.

## Live Testnet evidence
`docs/evidence/issue-68-lifecycle-chain.testnet.json`. Receipt digests come from the real CI worker run
[46558465726](https://github.com/huydo2105/auditor/actions/runs/46558465726) (`vulnerable` = reproduced, `patched` = not_reproduced).

```
npm run verify:chain -- 7e61d28b579aa82ae2a22ab55dc17f91367e9eb8f587838ea539d41cb4257a52 \
  c8205515e90dcdd745ed60cac724ecf78a8fa2c36331e865de16ac368cd5740a 46810b439fd05249f36f3874fe2699b3429cf8d189f450d1c2212d8829bf57ff \
  13d64cdf9d717dfa2d6a13cb7aa5fa56dba3f3a39f5ad6866a25a15f3fa9ab1a 6aa02f6468941b9ed81c0a31f646d142e8f96e2cc3fd4d9e991ff2f921d9ffa2
```
