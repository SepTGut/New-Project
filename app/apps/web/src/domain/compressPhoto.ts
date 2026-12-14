export interface BrowserCompressedPhoto {
  dataUrl: string;
  width: number;
  height: number;
  sizeBytes: number;
}

function estimateDataUrlBytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  const b64 = dataUrl.slice(commaIdx + 1);
  return Math.ceil((b64.length * 3) / 4);
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Gagal membaca file gambar.'));
    img.src = src;
  });
}

/**
 * Compresses a browser File/Blob to JPEG <= 1200px longest side and <= 500 KB,
 * always revoking its temporary object URL (BLUEPRINT.md U9).
 */
export async function compressBrowserPhoto(
  file: File | Blob,
  maxDim = 1200,
  maxBytes = 500_000
): Promise<BrowserCompressedPhoto> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await loadImageElement(objectUrl);
    const srcWidth = img.naturalWidth || img.width || maxDim;
    const srcHeight = img.naturalHeight || img.height || maxDim;
    const scale = Math.min(1, maxDim / Math.max(srcWidth, srcHeight));
    const width = Math.max(1, Math.round(srcWidth * scale));
    const height = Math.max(1, Math.round(srcHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context tidak tersedia.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    const qualities = [0.75, 0.6, 0.45, 0.35];
    let bestDataUrl = '';
    let bestSize = 0;

    for (const q of qualities) {
      const dataUrl = canvas.toDataURL('image/jpeg', q);
      const bytes = estimateDataUrlBytes(dataUrl);
      bestDataUrl = dataUrl;
      bestSize = bytes;
      if (bytes <= maxBytes) break;
    }

    return {
      dataUrl: bestDataUrl,
      width,
      height,
      sizeBytes: bestSize
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
