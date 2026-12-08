const PASS_THROUGH_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}

async function decode(file: Blob): Promise<Decoded> {
  if ('createImageBitmap' in window) {
    try {
      const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      /* fall through to <img> decoding */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return {
      source: img,
      width: img.naturalWidth,
      height: img.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
}

/**
 * Shrinks a camera photo so its longest edge is at most `maxEdge` pixels and re-encodes
 * it as JPEG. Keeps uploads small on a yard's patchy mobile data.
 */
export async function downscaleImage(
  file: Blob,
  maxEdge: number = 1600,
  quality: number = 0.82,
): Promise<Blob> {
  let decoded: Decoded;
  try {
    decoded = await decode(file);
  } catch {
    // The browser cannot decode it. Formats the API accepts can still go up as they are.
    if (PASS_THROUGH_TYPES.has(file.type)) return file;
    throw new Error('This photo could not be read. Take it again with the camera.');
  }

  try {
    const scale = Math.min(1, maxEdge / Math.max(decoded.width, decoded.height));
    const width = Math.max(1, Math.round(decoded.width * scale));
    const height = Math.max(1, Math.round(decoded.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('This photo could not be prepared. Please try again.');
    // JPEG has no alpha: paint a white ground so transparent PNGs do not turn black.
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(decoded.source, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', quality),
    );
    if (!blob) throw new Error('This photo could not be prepared. Please try again.');
    return blob;
  } finally {
    decoded.release();
  }
}
