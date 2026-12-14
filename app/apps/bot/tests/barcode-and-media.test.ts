import { BarcodeFormat, BitMatrix, QRCodeWriter } from '@zxing/library';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { compressPhotoForGas, PHOTO_MAX_BYTES } from '../src/media/compressImage.js';
import {
  defaultZxingDecoder,
  extractSearchTokens,
  scanProductPhoto
} from '../src/modules/stock/barcodePipeline.js';

function renderQrPng(text: string, size = 240): Promise<Buffer> {
  const writer = new QRCodeWriter();
  const matrix: BitMatrix = writer.encode(text, BarcodeFormat.QR_CODE, size, size, new Map());
  const w = matrix.getWidth();
  const h = matrix.getHeight();
  const pixels = Buffer.alloc(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      pixels[y * w + x] = matrix.get(x, y) ? 0 : 255;
    }
  }
  return sharp(pixels, { raw: { width: w, height: h, channels: 1 } }).png().toBuffer();
}

describe('Sharp photo compression & Barcode → OCR pipeline', () => {
  it('resizes oversized images to <= 1200px and <= 500 KB JPEG data URL', async () => {
    // Generate a 1600x1200 noisy RGB image buffer
    const rawPixels = Buffer.alloc(1600 * 1200 * 3);
    for (let i = 0; i < rawPixels.length; i += 3) {
      rawPixels[i] = (i * 17) % 256;
      rawPixels[i + 1] = (i * 31) % 256;
      rawPixels[i + 2] = (i * 47) % 256;
    }
    const oversizedPng = await sharp(rawPixels, {
      raw: { width: 1600, height: 1200, channels: 3 }
    })
      .png()
      .toBuffer();

    const compressed = await compressPhotoForGas(oversizedPng);
    expect(compressed.mime).toBe('image/jpeg');
    expect(compressed.width).toBeLessThanOrEqual(1200);
    expect(compressed.height).toBeLessThanOrEqual(1200);
    expect(compressed.sizeBytes).toBeLessThanOrEqual(PHOTO_MAX_BYTES);
    expect(compressed.dataUrl.startsWith('data:image/jpeg;base64,')).toBe(true);
  });

  it('decodes real QR barcode via Sharp + @zxing/library fast path without invoking OCR', async () => {
    const qrPng = await renderQrPng('00042');
    let ocrCalled = false;

    const result = await scanProductPhoto(qrPng, {
      barcodeDecoder: defaultZxingDecoder,
      ocrRecognizer: async () => {
        ocrCalled = true;
        return 'SHOULD NOT RUN';
      }
    });

    expect(result).toEqual({
      strategy: 'barcode',
      query: '00042',
      rawText: '00042'
    });
    expect(ocrCalled).toBe(false);
  });

  it('falls back to OCR token extraction when no barcode is detected', async () => {
    const blankImg = await sharp({
      create: { width: 320, height: 240, channels: 3, background: { r: 240, g: 240, b: 240 } }
    })
      .png()
      .toBuffer();

    const result = await scanProductPhoto(blankImg, {
      barcodeDecoder: () => null,
      ocrRecognizer: async () => 'Nama Barang: MCB ABB S201 ID 00042 (12 Pcs)'
    });

    expect(result.strategy).toBe('ocr');
    if (result.strategy === 'ocr') {
      expect(result.query).toBe('00042');
      expect(result.tokens).toContain('00042');
      expect(result.tokens).toContain('MCB');
      expect(result.tokens).toContain('S201');
    }

    expect(extractSearchTokens('Rak A2 Stok 6204-2RS Bearing')).toEqual(['A2', '6204-2RS', 'Bearing']);
  });
});
