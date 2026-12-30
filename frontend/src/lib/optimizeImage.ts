// Customer photos only; never recompress master template artwork.
export const MAX_PHOTO_BYTES = 1024 * 1024;
const MAX_INPUT = 20 * 1024 * 1024;
const ACCEPTED = new Set(["image/jpeg", "image/png", "image/webp"]);

export async function optimizeImage(file: File): Promise<Blob> {
  if (!ACCEPTED.has(file.type)) throw new Error("Pilih foto JPG, PNG, atau WebP.");
  if (!file.size || file.size > MAX_INPUT) throw new Error("Foto asli maksimal 20 MB.");
  const bmp = await createImageBitmap(file).catch(() => { throw new Error("Foto tidak dapat dibaca. Gunakan JPG, PNG, atau WebP yang valid."); });
  const canvas = document.createElement("canvas");
  try {
    if (!bmp.width || !bmp.height || bmp.width * bmp.height > 40_000_000) throw new Error("Resolusi foto terlalu besar (maks. 40 megapiksel).");
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) throw new Error("Perangkat tidak mendukung kompresi gambar.");
    // First try to retain quality and resolution; then reduce size if necessary.
    for (const limit of [1600, 1280, 1024, 768, 512]) {
      const scale = Math.min(1, limit / Math.max(bmp.width, bmp.height));
      canvas.width = Math.max(1, Math.round(bmp.width * scale));
      canvas.height = Math.max(1, Math.round(bmp.height * scale));
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.84, 0.72, 0.60]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/webp", quality));
        // Some browsers silently return PNG when WebP encoding is unavailable.
        if (!blob || blob.type !== "image/webp") throw new Error("Browser belum mendukung penyimpanan WebP. Coba Chrome, Edge, atau Safari terbaru.");
        if (blob.size <= 350 * 1024 || (quality === 0.60 && blob.size <= MAX_PHOTO_BYTES)) return blob;
      }
    }
    throw new Error("Foto belum bisa dikompres hingga 1 MB. Pilih foto yang lebih kecil.");
  } finally {
    bmp.close();
    canvas.width = canvas.height = 0;
  }
}
