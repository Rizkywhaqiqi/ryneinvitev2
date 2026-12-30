"""Adaptive checkerboard key-out for generated layer art: python3 keyout_adaptive.py (run in _src)."""
import glob
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage


def key(src, dst):
    im = Image.open(src).convert("RGB"); im.thumbnail((1200, 1200), Image.LANCZOS)
    a = np.asarray(im).astype(int); sat = a.max(2) - a.min(2); v = a.min(2)
    vals = v[(sat < 8) & (v > 100)] // 4 * 4
    u, c = np.unique(vals, return_counts=True); order = u[np.argsort(-c)]
    g = [order[0]]
    for x in order[1:]:
        if abs(x - g[0]) > 16: g.append(x); break
    mask = (sat < 14) & np.any([np.abs(v - gg) <= 12 for gg in g], axis=0)
    mask = ndimage.binary_closing(mask, iterations=2) & (sat < 20)
    lab, n = ndimage.label(mask); h, w = mask.shape
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool)
    for i in range(1, n + 1):
        if i in border or sizes[i - 1] > 0.004 * h * w: keep[i] = True
    bg = ndimage.binary_opening(keep[lab], iterations=1)
    alpha = Image.fromarray(np.where(bg, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.0))
    out = im.convert("RGBA"); out.putalpha(alpha); out.save(dst, "WEBP", quality=82, method=6)


if __name__ == "__main__":
    for f in sorted(glob.glob("b_*.jpg") + glob.glob("c_*.jpg")):
        key(f, "out/" + f[:-4] + ".webp")
