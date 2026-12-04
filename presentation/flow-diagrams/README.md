# Flow diagrams (DeFi team / researcher)

Hand-drawn (Excalidraw-style) journey diagrams for the homepage, generated from one spec.

```
npm install                       # roughjs (pinned)
node build.mjs                    # out/<id>.svg|png|excalidraw  (static figures)
node animate.mjs [id] [--fps 15]  # out/frames/<id>/*.png        (step-by-step animation)
python make_gif.py [id] [--width 1000]   # out/<id>.gif
```

- `diagrams.mjs` – content/layout (lanes as columns: You | Auditor | Concordium; steps 1–9 top→bottom)
- `diagrams-rows.mjs` – earlier row layout (kept for reference, not built)
- `lib.mjs` – rough.js renderer + Excalidraw export; `animate.mjs` – transition timeline
- Assets: Lucide icons (lucide-static 0.469.0, ISC), Excalifont/Virgil (OFL, from @excalidraw/excalidraw),
  Concordium wordmark (from concordium.com – check brand guidelines before public use).
