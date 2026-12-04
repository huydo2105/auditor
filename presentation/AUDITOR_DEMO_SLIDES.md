# Auditor — demo slides and speaker script

**Draft for the feature freeze, 2 December 2026.** Seven slides for a three-minute presentation. This is slide content and a recording script; it is not a recorded demonstration or a claim that the open PRs have merged.

Use the checked-out `main` build for a single continuous recording. PRs [#85](https://github.com/huydo2105/auditor/pull/85), [#86](https://github.com/huydo2105/auditor/pull/86), [#88](https://github.com/huydo2105/auditor/pull/88), [#89](https://github.com/huydo2105/auditor/pull/89), and [#90](https://github.com/huydo2105/auditor/pull/90) are separate review branches as of this draft. Their screenshots can support an appendix, labeled **branch preview**. Do not splice them into a `main` walkthrough as if they were one running build.

| Time | Slide | On-slide copy | Visual and what to say |
| --- | --- | --- | --- |
| 0:00–0:20 | **1. Auditor** | **Researchers bring the agent. Teams authorize the scope. Auditor checks the claim.** | Show a current homepage capture. “Auditor connects DeFi teams with independent researchers. The researcher can use an AI agent to investigate, but a separate verifier checks the submitted PoC.” |
| 0:20–0:45 | **2. One program, two roles** | **Team:** defines target, source revision, rules, access. **Researcher:** investigates that scope and submits a private finding. | Show the two paths from the homepage and the demo program. “Both sides work in the same authorized program. A page switch does not grant API permission.” |
| 0:45–1:15 | **3. The trust boundary** | `Program scope → signed session / agent request → claim + PoC → controlled Foundry worker → private receipt` | Use [team flow](figures/01b-team-flow.svg) or [researcher flow](figures/01a-researcher-flow.svg), after checking the labels match the recorded build. “The agent proposes. Auditor checks authorization and runs a bounded test. Untrusted Solidity stays behind the worker boundary.” |
| 1:15–1:45 | **4. What the verdict means** | **Vulnerable fixture:** `reproduced`. **Patched fixture:** `not_reproduced`. **Same stated conditions; different outcome.** | Show real command output or the verification UI from the actual recording. “A passing exploit test demonstrates one tested behavior. It does not certify the contract or automatically award a bounty.” Include the exact command, commit and result on the final slide or in notes. |
| 1:45–2:15 | **5. Private evidence, public commitment** | **Private:** report, PoC, trace. **Public:** hash and transaction reference, when finalized. | Show a real receipt hash and its actual Testnet transaction only if the recording verifies both. The [#85 chain evidence](https://github.com/huydo2105/auditor/blob/0a43a039261d7381a0ac37d6cbf4d0023a75d97e/docs/evidence/issue-68-lifecycle-chain.testnet.json) is a branch preview made from real CI digests via the demo script, not a live UI click-through. “Concordium timestamps a commitment; it does not judge whether the finding is correct.” |
| 2:15–2:40 | **6. Team decision and retest** | **Human triage → patched retest → recorded outcome.** | Show the actual inbox and patch result from the recording. Existing [team](videos/team-bounty-e2e.webm) and [researcher](videos/researcher-audit-e2e.webm) clips are references; verify their build and state before reusing them. “The team decides severity, scope and payout. The patched test checks whether this PoC still reproduces.” |
| 2:40–3:00 | **7. Honest boundary** | **Shown:** scoped workflow, tested PoC, private receipt, Testnet evidence where verified. **Next:** reliable hosted deployment and independent production review. | End on the evidence links and the checked commit. “We can show a reproducible security workflow, with clear limits. A verdict is evidence under stated conditions, not a complete audit or a payment trigger.” |

## Recording order

1. Freeze a commit and write its SHA at the top of the recording notes. Record the branch name on camera or in the opening title. Start API and web using [the live runbook](LIVE_DEMO_RUNBOOK.md); check the API and Testnet status before recording.
2. Record one team and one researcher journey against the **same program**. Keep wallet secrets, API tokens, private keys, and unpublished PoC source out of public captures.
3. Capture the Foundry command and exit status, the vulnerable and patched verdicts, the private receipt hash, and any actual Testnet transaction URL. If a step fails, show the failure and explain it; do not substitute a screenshot from another build without a label.
4. Save the final video under `presentation/videos/` and an evidence note with commit SHA, commands, results, timestamps and transaction links. The current two videos are references, not verification of the new recording.

## Owner learning notes

- **Program scope:** the owner authorizes a particular target and revision. The API checks roles and invitations; navigation alone cannot authorize a submission.
- **PoC:** executable steps that try to demonstrate a claim. A Foundry run answers whether that claim reproduced under its pinned inputs and environment.
- **Receipt:** a private record of the tested inputs, verdict and output digest. A SHA-256 hash helps detect later alteration, but cannot prove the underlying claim is true.
- **Concordium anchor:** a finalized transaction can timestamp a digest without publishing the exploit. An anchor proves a commitment by the signing account, not independent code correctness.
- **Triage:** a human team decision about scope, duplicates, severity and payout. It remains separate from the verifier verdict.

**Three questions to practice:** Who authorizes a researcher or agent to test a program? What does `reproduced` prove and what does it leave open? What can a judge independently check on Testnet without seeing the private PoC?

## Evidence and limits to check before final export

- Current integrated recording: **not yet captured for this draft**.
- [PR visual review comments](https://github.com/huydo2105/auditor/pulls) link captures and code for all five open PRs. #88 and #90 had failing browser-test CI at the last check; refresh before presenting their branch work as accepted.
- The prior [slide script](SLIDES_AND_SCRIPT.md) used **VeriPoC**, unsourced market figures, “formal invariant proof,” and “mainnet ready” language. Those statements have been removed from this draft. Add sourced market data only after verifying it and explaining what was measured.
