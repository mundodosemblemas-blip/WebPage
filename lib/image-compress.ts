// Browser-side photo preparation before upload.
//
// Supabase's free plan has no on-the-fly resizing, so photos are resized and
// re-encoded here instead: longest side capped at 1600px, WebP at 85% quality.
// A typical 4 MB phone photo becomes roughly 150–300 KB, which keeps product
// pages fast on mobile data and stretches the free storage and bandwidth.
//
// Transparency survives (WebP keeps alpha). On the rare browser that cannot
// encode WebP, it falls back to JPEG on a white background, so transparent
// PNG pins do not end up on black.

const MAX_DIMENSION = 1600;
const QUALITY = 0.85;
const MAX_BYTES = 5 * 1024 * 1024; // matches the bucket's own limit

const UPLOADABLE = new Set(["image/webp", "image/jpeg", "image/png"]);

type Decoded = { source: CanvasImageSource; width: number; height: number; close: () => void };

async function decode(file: File): Promise<Decoded> {
  // createImageBitmap honours EXIF orientation, so portrait phone photos are
  // not saved sideways.
  if (typeof createImageBitmap === "function") {
    try {
      const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
      return { source: bmp, width: bmp.width, height: bmp.height, close: () => bmp.close() };
    } catch {
      // fall through to the <img> path (older Safari, unusual formats)
    }
  }

  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = "async";
    img.src = url;
    await img.decode();
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      close: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new Error("Não foi possível ler esta imagem. Use JPG, PNG ou WebP.");
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, QUALITY));
}

export async function compressImage(file: File): Promise<Blob> {
  if (!file.type.startsWith("image/")) {
    throw new Error("Escolha um ficheiro de imagem.");
  }

  const img = await decode(file);
  try {
    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));

    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("O navegador não conseguiu processar a imagem.");

    ctx.drawImage(img.source, 0, 0, width, height);
    let out = await toBlob(canvas, "image/webp");

    // Browsers that cannot encode WebP silently return PNG instead.
    if (!out || out.type !== "image/webp") {
      ctx.globalCompositeOperation = "destination-over";
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, width, height);
      out = await toBlob(canvas, "image/jpeg");
    }
    if (!out) throw new Error("O navegador não conseguiu processar a imagem.");

    // Never make a photo worse: if the original is already small, correctly
    // sized and an uploadable format, keep it as it is.
    const originalFits = scale === 1 && UPLOADABLE.has(file.type) && file.size <= out.size;
    const result = originalFits ? file : out;

    if (result.size > MAX_BYTES) {
      throw new Error("Imagem demasiado grande, mesmo depois de reduzida (máx. 5 MB).");
    }
    return result;
  } finally {
    img.close();
  }
}
