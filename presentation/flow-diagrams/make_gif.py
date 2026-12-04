"""Assemble out/frames/<id>/f*.png into out/<id>.gif.

Usage: python make_gif.py [ids...] [--width 1000] [--fps 15]
Uses one shared palette (built from representative frames) and no dithering, so static
areas stay pixel-identical between frames; Pillow then only stores the changed region of
each frame and merges identical consecutive frames into longer durations.
"""
import sys
from pathlib import Path
from PIL import Image

HERE = Path(__file__).parent
args = sys.argv[1:]
def opt(name, default):
    return type(default)(args[args.index(name) + 1]) if name in args else default
width = opt("--width", 1000)
fps = opt("--fps", 15)
skip = {args[i + 1] for i, a in enumerate(args) if a.startswith("--")}
ids = [a for a in args if not a.startswith("--") and a not in skip] or ["team-flow", "researcher-flow"]

for gid in ids:
    files = sorted((HERE / "out" / "frames" / gid).glob("f*.png"))
    if not files:
        sys.exit(f"no frames for {gid}; run: node animate.mjs {gid}")
    first = Image.open(files[0])
    height = round(first.height * width / first.width)
    frames = [Image.open(f).convert("RGB").resize((width, height), Image.LANCZOS) for f in files]

    # palette from a mosaic of frames sampled across the timeline (dimmed, glowing, full)
    sample = frames[:: max(1, len(frames) // 12)] + [frames[-1]]
    mosaic = Image.new("RGB", (width, height * len(sample)))
    for i, fr in enumerate(sample):
        mosaic.paste(fr, (0, i * height))
    palette = mosaic.quantize(colors=255, method=Image.Quantize.MEDIANCUT)

    pal_frames = [fr.quantize(palette=palette, dither=Image.Dither.NONE) for fr in frames]
    out = HERE / "out" / f"{gid}.gif"
    pal_frames[0].save(out, save_all=True, append_images=pal_frames[1:], duration=round(1000 / fps),
                       loop=0, optimize=False, disposal=1)
    print(f"{out.name}: {len(frames)} frames, {width}x{height}, {out.stat().st_size / 1e6:.2f} MB")
