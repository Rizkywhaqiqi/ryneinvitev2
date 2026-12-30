import numpy as np, glob
from PIL import Image
from scipy import ndimage
for f in glob.glob("/app/templates/_src/out/[bc]_*.webp"):
    im = Image.open(f).convert("RGBA"); a = np.asarray(im).astype(int)
    op = a[:,:,3] > 128; sat = a[:,:,:3].max(2) - a[:,:,:3].min(2)
    lab, n = ndimage.label(op); h, w = op.shape
    sizes = ndimage.sum(op, lab, range(1, n+1)); msat = ndimage.mean(sat, lab, range(1, n+1))
    kill = np.zeros(n+1, bool)
    for i in range(n):
        if sizes[i] < 0.002*h*w and msat[i] < 25: kill[i+1] = True
    alpha = a[:,:,3].copy(); alpha[kill[lab]] = 0
    out = np.asarray(im).copy(); out[:,:,3] = alpha
    Image.fromarray(out.astype(np.uint8), "RGBA").save(f, "WEBP", quality=82, method=6)
