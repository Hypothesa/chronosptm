#!/usr/bin/env python3
"""Generate the ChronosPTM marks in docs/assets/brand/. Needs only the standard library.

The frame is the one shared by the PhosKinTime projects: a navy rounded square with two copper angle brackets. The glyph is
this repository's subject: three stacked time series over a database cylinder. The letters are
monoline strokes drawn here (no font outlines); the subtitle is SVG text in the viewer's sans-serif font. All shapes are
original work of this project.

Usage:
    python3 tools/build_brand.py [--no-rasters]
Rasters (PNG, ICO) are made from the SVGs with Inkscape when it is on PATH."""
import argparse
import shutil
import struct
import subprocess
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "docs" / "assets" / "brand"
NAVY, NAVY_DARK, COPPER = "#1f2a44", "#141c30", "#c4692f"
TEAL, BLUE, AMBER, RED = "#2ec4b6", "#3a8fd6", "#ffbf69", "#e71d36"
NAME = "ChronosPTM"
SUBTITLE = "Time-resolved PTM series, stored and served"
FONT = "'Segoe UI', 'Helvetica Neue', Helvetica, Arial, sans-serif"
SERIES = ((158, 56, AMBER), (220, 42, TEAL), (282, 50, RED))         # baseline y, peak height, colour; drawn, not data


def brackets(left, right, top, bottom, depth, width):
    """The two copper angle brackets of the shared frame."""
    mid = (top + bottom) / 2
    d = f"M{left + depth} {top}L{left} {mid:g}L{left + depth} {bottom}M{right - depth} {top}L{right} {mid:g}L{right - depth} {bottom}"
    return f'<path d="{d}" fill="none" stroke="{COPPER}" stroke-width="{width}" stroke-linecap="round" stroke-linejoin="round"/>'


def wave(y, peak, x0=136, x1=376):
    """One time series: flat, a peak, then a decay to a new level."""
    w = x1 - x0
    return (f"M{x0} {y}C{x0 + w * .16:.1f} {y} {x0 + w * .18:.1f} {y - peak} {x0 + w * .34:.1f} {y - peak}"
            f"C{x0 + w * .54:.1f} {y - peak} {x0 + w * .58:.1f} {y - peak * .3:.1f} {x1} {y - peak * .3:.1f}")


def cylinder(x0, x1, top, bottom, ry, width):
    """The database: two visible rims and the sides."""
    rx = (x1 - x0) / 2
    return (f'<path d="M{x0} {top}a{rx:g} {ry} 0 0 1 {x1 - x0} 0a{rx:g} {ry} 0 0 1 -{x1 - x0} 0'
            f'V{bottom}a{rx:g} {ry} 0 0 0 {x1 - x0} 0V{top}" fill="none" stroke="{BLUE}" stroke-width="{width}" '
            f'stroke-linecap="round" stroke-linejoin="round"/>')


def mark():
    """The full mark on a 512 x 512 canvas."""
    lines = "".join(f'<path d="{wave(y, peak)}" fill="none" stroke="{color}" stroke-width="19" stroke-linecap="round"/>'
                    for y, peak, color in SERIES)
    return f'<rect width="512" height="512" rx="104" fill="{NAVY}"/>{brackets(38, 474, 168, 344, 30, 18)}{lines}{cylinder(136, 376, 336, 406, 30, 19)}'


def favicon():
    """Simplified for 16 px: frame, one series, the cylinder."""
    return (f'<rect width="64" height="64" rx="14" fill="{NAVY}"/>{brackets(5, 59, 21, 43, 4, 3.5)}'
            f'<path d="{wave(27, 13, 17, 47)}" fill="none" stroke="{AMBER}" stroke-width="5" stroke-linecap="round"/>'
            f'{cylinder(18, 46, 38, 47, 4.5, 4.5)}')


# Monoline glyphs, cap height 72, baseline y = 112: (path at pen position x, advance width).
GLYPHS = {
    "C": (lambda x: f"M{x + 54} 52q-10 -12 -24 -12q-26 0 -26 36q0 36 26 36q14 0 24 -12", 64),
    "P": (lambda x: f"M{x + 6} 112V40H{x + 32}a20 17 0 0 1 0 34H{x + 6}", 60),
    "h": (lambda x: f"M{x + 6} 36V112M{x + 6} 80q0 -22 22 -22q22 0 22 22V112", 58),
    "o": (lambda x: f"M{x + 4} 85a24 27 0 1 0 48 0a24 27 0 1 0 -48 0Z", 60),
    "s": (lambda x: f"M{x + 42} 64q-6 -6 -18 -6q-18 0 -18 13q0 12 18 14q20 2 20 14q0 13 -20 13q-14 0 -22 -8", 52),
    "n": (lambda x: f"M{x + 6} 58V112M{x + 6} 80q0 -22 22 -22q22 0 22 22V112", 58),
    "T": (lambda x: f"M{x} 40H{x + 56}M{x + 28} 40V112", 64),
    "M": (lambda x: f"M{x + 6} 112V40L{x + 36} 84L{x + 66} 40V112", 78),
    "r": (lambda x: f"M{x + 6} 58V112M{x + 6} 84q0 -26 26 -26", 42),
}


def letters(text, x, color, width=14, spacing=10):
    """``text`` as stroked glyphs starting at ``x``; returns (svg, advance width)."""
    parts, pen = [], x
    for ch in text:
        draw, advance = GLYPHS[ch]
        parts.append(draw(pen))
        pen += advance + spacing
    return (f'<path d="{"".join(parts)}" fill="none" stroke="{color}" stroke-width="{width}" stroke-linecap="round" '
            f'stroke-linejoin="round"/>'), pen - x


def svg(w, h, body, label):
    return f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="{label}">{body}</svg>\n'


def lettering(x, ink, accent, sub):
    """Name and subtitle; returns (svg, right edge)."""
    a, wa = letters("Chronos", x, ink)
    b, wb = letters("PTM", x + wa + 10, accent)
    text = f'<text x="{x + 2}" y="176" font-family="{FONT}" font-size="30" font-weight="600" fill="{sub}">{SUBTITLE}</text>'
    return a + b + text, max(x + wa + 10 + wb, x + 660)        # room for the subtitle, whose font varies


def wordmark(ink, accent, sub):
    body, right = lettering(196, ink, accent, sub)
    return svg(round(right + 12), 184, f'<g transform="translate(0 6) scale({168 / 512})">{mark()}</g>{body}', f"{NAME}: {SUBTITLE}")


def social():
    """The 1280 x 640 GitHub card: mark above the lettering."""
    body, right = lettering(0, "#f4f6fb", TEAL, "#e8935c")
    scale = 1.0
    return svg(1280, 640, f'<rect width="1280" height="640" fill="{NAVY_DARK}"/><g transform="translate(500 70) scale({280 / 512})">{mark()}</g>'
               f'<g transform="translate({(1280 - right * scale) / 2:.1f} 370) scale({scale})">{body}</g>', f"{NAME}: {SUBTITLE}")


def svgs():
    return {"logo.svg": svg(512, 512, mark(), NAME).replace("<svg ", '<svg width="512" height="512" ', 1),
            "favicon.svg": svg(64, 64, favicon(), NAME).replace("<svg ", '<svg width="64" height="64" ', 1),
            "wordmark-light.svg": wordmark(NAVY, "#12857b", "#a3531f"),
            "wordmark-dark.svg": wordmark("#f4f6fb", TEAL, "#e8935c")}


def rasters():
    inkscape = shutil.which("inkscape")
    if not inkscape:
        print("inkscape not found: logo-512.png, apple-touch-icon.png, favicon.ico, social-preview.png not written")
        return
    with tempfile.TemporaryDirectory() as tmp:
        tmp = Path(tmp)
        (tmp / "social.svg").write_text(social())

        def png(src, out, w, h):
            subprocess.run([inkscape, str(src), "-w", str(w), "-h", str(h), "-o", str(out)], check=True, capture_output=True)
        png(OUT / "logo.svg", OUT / "logo-512.png", 512, 512)
        png(OUT / "logo.svg", OUT / "apple-touch-icon.png", 180, 180)
        png(tmp / "social.svg", OUT / "social-preview.png", 1280, 640)
        sizes = (16, 32, 48)
        for s in sizes:
            png(OUT / "favicon.svg", tmp / f"{s}.png", s, s)
        data = [(tmp / f"{s}.png").read_bytes() for s in sizes]
    # ICO container with PNG entries
    head, offset = bytearray(struct.pack("<HHH", 0, 1, len(sizes))), 6 + 16 * len(sizes)
    for s, d in zip(sizes, data):
        head += struct.pack("<BBBBHHII", s, s, 0, 0, 1, 32, len(d), offset)
        offset += len(d)
    (OUT / "favicon.ico").write_bytes(bytes(head) + b"".join(data))


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--no-rasters", action="store_true", help="write only the SVGs")
    args = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    for name, text in svgs().items():
        (OUT / name).write_text(text)
    if not args.no_rasters:
        rasters()
    print("wrote", ", ".join(sorted(p.name for p in OUT.iterdir())))


if __name__ == "__main__":
    main()
