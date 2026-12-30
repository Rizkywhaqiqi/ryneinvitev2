import sys, os
import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

def keyout(src, dst, maxdim=1200):
    im = Image.open(src).convert("RGB")
    im.thumbnail((maxdim, maxdim), Image.LANCZOS)
    a = np.asarray(im).astype(np.int16)
    sat = a.max(axis=2) - a.min(axis=2)
    bright = a.min(axis=2)
    mask = (sat < 12) & (bright > int(os.environ.get("BT","180")))
    lab, n = ndimage.label(mask)
    h, w = mask.shape
    border = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    sizes = ndimage.sum(mask, lab, range(1, n + 1))
    keep = np.zeros(n + 1, bool)
    for i in range(1, n + 1):
        if i in border or sizes[i - 1] > 0.01 * h * w:
            keep[i] = True
    bg = keep[lab]
    bg = ndimage.binary_opening(bg, iterations=1)
    alpha = Image.fromarray(np.where(bg, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(1.2))
    out = im.convert("RGBA")
    out.putalpha(alpha)
    out.save(dst, "WEBP", quality=82, method=6)

def photo(src, dst, maxdim=1400):
    im = Image.open(src).convert("RGB")
    im.thumbnail((maxdim, maxdim), Image.LANCZOS)
    im.save(dst, "WEBP", quality=78, method=6)

if __name__ == "__main__":
    mode, src, dst = sys.argv[1:4]
    (keyout if mode == "key" else photo)(src, dst)
