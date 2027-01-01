// Customer photos only; never recompress master template artwork.
export const MAX_PHOTO_BYTES = 1024 * 1024;
const MAX_INPUT = 20 * 1024 * 1024;

async function header(blob: Blob) {
  return String.fromCharCode(
    ...new Uint8Array(await blob.slice(0, 12).arrayBuffer()),
  );
}
function webp(h: string) {
  return h.startsWith("RIFF") && h.slice(8) === "WEBP";
}

async function decodePhoto(file: File) {
  if (typeof createImageBitmap === "function") {
    try {
      const image = await createImageBitmap(file);
      return { image, release: () => image.close() };
    } catch {
      // Some mobile browsers support more image types through <img>.
    }
  }
  const image = new Image();
  const url = URL.createObjectURL(file);
  const release = () => {
    image.removeAttribute("src");
    URL.revokeObjectURL(url);
  };
  try {
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = reject;
      image.src = url;
    });
    return { image, release };
  } catch {
    release();
    throw new Error(
      "Foto tidak dapat dibaca di perangkat ini. Coba simpan sebagai JPG atau PNG.",
    );
  }
}

type Encoder = (pixels: ImageData, quality: number) => Promise<ArrayBuffer>;

export async function optimizeImage(
  file: File,
  fallback?: Encoder,
): Promise<Blob> {
  if (!file.size || file.size > MAX_INPUT)
    throw new Error("Foto asli maksimal 20 MB.");
  // Camera pickers can omit MIME information. Only decode recognized photos.
  const h = await header(file);
  if (
    !h.startsWith("\xff\xd8\xff") &&
    !h.startsWith("\x89PNG\r\n\x1a\n") &&
    !webp(h) &&
    !/^ftyp(heic|heix|hevc|hevx|mif1|msf1)$/.test(h.slice(4))
  ) {
    throw new Error("Pilih foto JPG, PNG, WebP, atau HEIC yang valid.");
  }
  const { image, release } = await decodePhoto(file);
  const canvas = document.createElement("canvas");
  try {
    const width =
      image instanceof HTMLImageElement ? image.naturalWidth : image.width;
    const height =
      image instanceof HTMLImageElement ? image.naturalHeight : image.height;
    if (!width || !height || width * height > 50_000_000)
      throw new Error("Resolusi foto terlalu besar (maks. 50 megapiksel).");
    const ctx = canvas.getContext("2d", { alpha: true });
    if (!ctx) throw new Error("Perangkat tidak mendukung kompresi gambar.");
    let native = true;
    for (const limit of [1600, 1280, 1024, 768, 512]) {
      const scale = Math.min(1, limit / Math.max(width, height));
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
      let pixels: ImageData | undefined;
      for (const quality of [0.84, 0.72, 0.6]) {
        let blob: Blob | null = null;
        if (native) {
          blob = await new Promise<Blob | null>((resolve) =>
            canvas.toBlob(resolve, "image/webp", quality),
          ).catch(() => null);
          native =
            !!blob && blob.type === "image/webp" && webp(await header(blob));
        }
        if (!native && fallback) {
          pixels ??= ctx.getImageData(0, 0, canvas.width, canvas.height);
          const bytes = await fallback(pixels, quality).catch(() => {
            throw new Error(
              "Konversi WebP gagal. Periksa koneksi dan coba lagi.",
            );
          });
          blob = new Blob([bytes], { type: "image/webp" });
        }
        if (!blob || blob.type !== "image/webp" || !webp(await header(blob)))
          throw new Error("Foto gagal dikonversi ke WebP.");
        if (
          blob.size <= 350 * 1024 ||
          (quality === 0.6 && blob.size <= MAX_PHOTO_BYTES)
        )
          return blob;
      }
    }
    throw new Error(
      "Foto belum bisa dikompres hingga 1 MB. Pilih foto yang lebih kecil.",
    );
  } finally {
    release();
    canvas.width = canvas.height = 0;
  }
}
