import {
  BarcodeFormat,
  BinaryBitmap,
  DecodeHintType,
  HybridBinarizer,
  MultiFormatReader,
  RGBLuminanceSource
} from '@zxing/library';
import sharp from 'sharp';

export type BarcodeScanResult =
  | { strategy: 'barcode'; query: string; rawText: string }
  | { strategy: 'ocr'; query: string; tokens: string[]; rawText: string }
  | { strategy: 'none'; rawText: string };

export type BarcodeDecoderFn = (
  grayscale: Uint8ClampedArray,
  width: number,
  height: number
) => Promise<string | null> | string | null;

export type OcrRecognizerFn = (jpegBuffer: Buffer) => Promise<string>;

export interface ScanProductPhotoDeps {
  barcodeDecoder?: BarcodeDecoderFn | undefined;
  ocrRecognizer?: OcrRecognizerFn | undefined;
}

const OCR_STOPWORDS = new Set([
  'yang',
  'dan',
  'atau',
  'untuk',
  'dari',
  'dengan',
  'the',
  'and',
  'for',
  'with',
  'pcs',
  'unit',
  'set',
  'box',
  'rak',
  'stok',
  'stock',
  'qty',
  'kode',
  'item',
  'nama',
  'barang',
  'lokasi'
]);

const SUPPORTED_FORMATS = [
  BarcodeFormat.QR_CODE,
  BarcodeFormat.CODE_128,
  BarcodeFormat.CODE_39,
  BarcodeFormat.EAN_13,
  BarcodeFormat.EAN_8,
  BarcodeFormat.ITF,
  BarcodeFormat.DATA_MATRIX
];

export function defaultZxingDecoder(
  grayscale: Uint8ClampedArray,
  width: number,
  height: number
): string | null {
  try {
    const hints = new Map<DecodeHintType, unknown>();
    hints.set(DecodeHintType.POSSIBLE_FORMATS, SUPPORTED_FORMATS);
    hints.set(DecodeHintType.TRY_HARDER, true);

    const reader = new MultiFormatReader();
    reader.setHints(hints);

    const luminance = new RGBLuminanceSource(grayscale, width, height);
    const bitmap = new BinaryBitmap(new HybridBinarizer(luminance));
    const decoded = reader.decode(bitmap);
    const text = decoded.getText().trim();
    return text || null;
  } catch {
    return null;
  }
}

export async function defaultTesseractOcr(jpegBuffer: Buffer): Promise<string> {
  const { createWorker } = await import('tesseract.js');
  const worker = await createWorker('ind+eng');
  try {
    const res = await worker.recognize(jpegBuffer);
    return res.data?.text ?? '';
  } finally {
    await worker.terminate();
  }
}

/**
 * Extracts informative search tokens from noisy OCR text:
 *   1. Prioritizes 5-digit Opname IDs (`00042`).
 *   2. Follows with alphanumeric model/material tokens (`MCB`, `S201`, `6204`).
 */
export function extractSearchTokens(ocrText: string): string[] {
  const cleaned = ocrText.replace(/\u00A0/g, ' ').trim();
  if (!cleaned) return [];

  const seen = new Set<string>();
  const fiveDigitIds: string[] = [];
  const otherTokens: string[] = [];

  const idMatches = cleaned.match(/\b\d{5}\b/g) ?? [];
  for (const id of idMatches) {
    const lower = id.toLowerCase();
    if (!seen.has(lower)) {
      seen.add(lower);
      fiveDigitIds.push(id);
    }
  }

  const rawTokens = cleaned.match(/[A-Za-z0-9][A-Za-z0-9\-/_.]{1,30}/g) ?? [];
  for (const token of rawTokens) {
    const trimmed = token.replace(/^[._/-]+|[._/-]+$/g, '');
    if (trimmed.length < 2) continue;
    const lower = trimmed.toLowerCase();
    if (OCR_STOPWORDS.has(lower)) continue;
    if (seen.has(lower)) continue;
    seen.add(lower);
    otherTokens.push(trimmed);
  }

  return [...fiveDigitIds, ...otherTokens].slice(0, 8);
}

/**
 * Preprocesses a product/rack image with Sharp, runs fast ZXing barcode decoding,
 * and falls back to OCR + token extraction if no barcode is decoded.
 */
export async function scanProductPhoto(
  rawBuffer: Buffer,
  deps: ScanProductPhotoDeps = {}
): Promise<BarcodeScanResult> {
  const decoder = deps.barcodeDecoder ?? defaultZxingDecoder;
  const recognizer = deps.ocrRecognizer ?? defaultTesseractOcr;

  const basePipeline = sharp(rawBuffer)
    .rotate()
    .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
    .grayscale();

  const { data: grayBuf, info } = await basePipeline
    .clone()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const grayscale = new Uint8ClampedArray(
    grayBuf.buffer,
    grayBuf.byteOffset,
    grayBuf.byteLength
  );

  const decoded = await decoder(grayscale, info.width, info.height);
  if (decoded && decoded.trim() !== '') {
    const clean = decoded.trim();
    return {
      strategy: 'barcode',
      query: clean,
      rawText: clean
    };
  }

  const jpegForOcr = await basePipeline.clone().jpeg({ quality: 80 }).toBuffer();
  const ocrText = (await recognizer(jpegForOcr)).trim();
  const tokens = extractSearchTokens(ocrText);

  if (tokens.length > 0) {
    const hasFiveDigit = /^\d{5}$/.test(tokens[0] ?? '');
    const query = hasFiveDigit ? tokens[0]! : tokens.slice(0, 3).join(' ');
    return {
      strategy: 'ocr',
      query,
      tokens,
      rawText: ocrText
    };
  }

  return {
    strategy: 'none',
    rawText: ocrText
  };
}
