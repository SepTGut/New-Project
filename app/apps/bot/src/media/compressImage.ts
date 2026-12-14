import sharp from 'sharp';

export const PHOTO_MAX_BYTES = 500_000;
export const PHOTO_MAX_DIMENSION = 1200;

export interface CompressedPhotoResult {
  buffer: Buffer;
  dataUrl: string;
  mime: 'image/jpeg';
  width: number;
  height: number;
  sizeBytes: number;
}

/**
 * Normalizes EXIF rotation, resizes longest side to <= 1200px, and encodes JPEG
 * stepping quality down from 75 until size <= 500 KB (D0.5 / B5).
 */
export async function compressPhotoForGas(
  rawBuffer: Buffer,
  maxBytes = PHOTO_MAX_BYTES
): Promise<CompressedPhotoResult> {
  const qualities = [75, 60, 45, 35];

  for (const quality of qualities) {
    const { data, info } = await sharp(rawBuffer)
      .rotate()
      .resize(PHOTO_MAX_DIMENSION, PHOTO_MAX_DIMENSION, {
        fit: 'inside',
        withoutEnlargement: true
      })
      .jpeg({ quality, mozjpeg: false })
      .toBuffer({ resolveWithObject: true });

    if (data.length <= maxBytes || quality === qualities[qualities.length - 1]) {
      return {
        buffer: data,
        dataUrl: `data:image/jpeg;base64,${data.toString('base64')}`,
        mime: 'image/jpeg',
        width: info.width,
        height: info.height,
        sizeBytes: data.length
      };
    }
  }

  throw new Error('Gagal mengompresi foto.');
}
