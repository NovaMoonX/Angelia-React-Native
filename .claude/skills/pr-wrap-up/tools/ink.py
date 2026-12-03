#!/usr/bin/env python3
"""Measure what is drawn inside a region of a screenshot, so alignment is a number, not a guess.

usage: ink.py <png> <x> <y> <w> <h> [--scale 3] [--threshold 40] [--gap 6]

  x y w h      the region in image pixels (crop inside a pill's or card's border, or the border counts as ink)
  --scale      pixels per point: 3 on the iPhone 16 Pro simulator; on Android `adb shell wm density` / 160
  --threshold  how far (0-255, any channel) a pixel must differ from the background to count as ink
  --gap        columns/rows of background (in pixels) that split one element from the next

Prints, in points: the ink box and its inset from each side of the region, then the ink columns
(left to right) and ink rows (top to bottom) as runs with the gaps between them. The background is the
most common colour on the region's border. Reading PNGs needs a decoder and python here has only the
stdlib, so pixels come from ffmpeg (`brew install ffmpeg`).

Examples (iOS, 3 px per point):
  a pill's content centred?  crop a 12 px band through the pill's middle, border included, at a low
    threshold so a light outline counts:  ink.py shot.png 40 2040 1130 12 --threshold 20
    -> "columns: [16.0..17.7] gap 53.3 [71.0..91.3] ... [338.0..339.3] gap 45.0 [384.3..386.0]"
    The first and last gaps are the space inside the outline on each side: 53.3 vs 45.0 is off-centre.
  two Texts on one baseline?  crop one capital or digit from each (same font size) and compare "T":
    equal tops mean equal baselines.
  a connector reaching an avatar?  crop a strip along the line and the avatar; a gap between the
    line's run and the avatar's run is the line stopping short.
"""
import argparse
import collections
import subprocess
import sys


def runs(flags, gap):
    out, start, last = [], None, None
    for i, on in enumerate(flags):
        if not on:
            continue
        if start is None:
            start = last = i
        elif i - last > gap:
            out.append((start, last))
            start = i
        last = i
    if start is not None:
        out.append((start, last))
    return out


def main():
    p = argparse.ArgumentParser()
    p.add_argument("png")
    p.add_argument("box", nargs=4, type=int, metavar=("x", "y", "w", "h"))
    p.add_argument("--scale", type=float, default=3.0)
    p.add_argument("--threshold", type=int, default=40)
    p.add_argument("--gap", type=int, default=6)
    a = p.parse_args()
    x, y, w, h = a.box
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", a.png, "-vf", f"crop={w}:{h}:{x}:{y}",
         "-f", "rawvideo", "-pix_fmt", "rgb24", "-"],
        capture_output=True, check=True).stdout
    if len(raw) != w * h * 3:
        sys.exit(f"crop {w}x{h}+{x}+{y} is outside the image")
    px = [tuple(raw[i:i + 3]) for i in range(0, len(raw), 3)]
    border = [px[c] for c in range(w)] + [px[(h - 1) * w + c] for c in range(w)]
    border += [px[r * w] for r in range(h)] + [px[r * w + w - 1] for r in range(h)]
    bg = collections.Counter(border).most_common(1)[0][0]
    ink = [max(abs(c[0] - bg[0]), abs(c[1] - bg[1]), abs(c[2] - bg[2])) > a.threshold for c in px]
    cols = [any(ink[r * w + c] for r in range(h)) for c in range(w)]
    rows = [any(ink[r * w:(r + 1) * w]) for r in range(h)]
    s = a.scale
    pt = lambda v: round(v / s, 1)
    print(f"region {pt(w)}x{pt(h)}pt at ({pt(x)},{pt(y)})pt, background rgb{bg}")
    if not any(cols):
        print("no ink in region")
        return
    c0, c1 = cols.index(True), w - 1 - cols[::-1].index(True)
    r0, r1 = rows.index(True), h - 1 - rows[::-1].index(True)
    print(f"ink box x {pt(x + c0)}..{pt(x + c1 + 1)}  y {pt(y + r0)}..{pt(y + r1 + 1)}")
    print(f"inset L {pt(c0)} R {pt(w - 1 - c1)} T {pt(r0)} B {pt(h - 1 - r1)}"
          f"  (L-R {pt(c0 - (w - 1 - c1))}, T-B {pt(r0 - (h - 1 - r1))})")
    for name, rr, origin in (("columns", runs(cols, a.gap), x), ("rows", runs(rows, a.gap), y)):
        parts, prev = [], None
        for lo, hi in rr:
            if prev is not None:
                parts.append(f"gap {pt(lo - prev - 1)}")
            parts.append(f"[{pt(origin + lo)}..{pt(origin + hi + 1)}]")
            prev = hi
        print(f"{name}: " + " ".join(parts))


if __name__ == "__main__":
    main()
