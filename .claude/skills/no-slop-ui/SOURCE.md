# Vendored skill: no-slop-ui

- Upstream: https://github.com/LeoStehlik/no-slop-ui
- Pinned commit: `c5f80190f0a6cbd906b81d54e79e2756931077fb` (2026-11-22, "Add proven UI stack recipes and shipped examples (#6)")
- Skill version (SKILL.md frontmatter): 0.8.0
- License: MIT (see `LICENSE`, copied unmodified)
- Upstream validator `scripts/validate_skill_repo.py` was run once against the pinned clone (outside this repo, `python -I`): `skill repo validation passed`.

## What is vendored

Only the instruction files an agent reads. Files are byte-identical to the pinned commit:

| File | sha256 |
|------|--------|
| `SKILL.md` | `29e20f743789de48ca46189642e021261ff8307329685d511210ea8c80320b99` |
| `LICENSE` | `1794c05e376d7a08fba1e938d8f85c581700db906bc611aef82ce61b6129b2bc` |
| `references/banned-patterns.md` | `6323359c81da300b29399bd2ec6d97d087133b2552a55af166d38ae63e90e0bb` |
| `references/colour-palettes.md` | `2933bd0a38a717778cfb9a9ac15677e629f146f4bb103bda5eeb8b3a5aa9ba66` |
| `references/stack-recipes.md` | `3c3f5adbd4ef1063173d26d6f99b983103893fa4d637f3d10d67c4cbf8f16731` |
| `examples/review-checklist.md` | `c6b144d51a0956b052f9b2d3a82dd856c0cd47b4b33813b28104effc7c4e9a15` |

Not vendored: screenshots/assets, the `before-after.html` demo, the maintainer validator script, upstream CI and `.agent/` task notes. Nothing here executes code; it is Markdown guidance only.

## Auditor-specific precedence

SKILL.md itself says it "must not override product requirements, accessibility, security, localization, data correctness, or the repository's existing design system". In Auditor:

1. Security/trust copy (verdict wording, "not a payout", demo labels) and accessibility always win.
2. Existing tokens in `apps/web/app/globals.css` are the palette — do not import a palette from `references/colour-palettes.md`.
3. The stack stays Next.js App Router + Tailwind (`docs/FRONTEND_ARCHITECTURE.md`). Ignore the Astro / shadcn-init stack recipes; never run `npx shadcn init` or install extra agent skills because of this file.
4. Landing motion: scroll-assisted reveals stay (Issue #39) but are **opacity-only** — no translate/scale — per `docs/INTERACTIVE_LANDING.md`.

## Updating

Re-clone into an empty temp directory, review the diff against this folder, update the commit SHA and hashes above, and land it as its own reviewed PR.
