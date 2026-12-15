import { describe, expect, it } from 'vitest';
import {
  CODE128_PATTERNS,
  encodeCode128,
  faqSopCreateSchema,
  normalizeTCardPages,
  parsePrintRange,
  procurementImportBatchSchema
} from '../src/browser.js';

describe('Code128B table & encoder, A4 print range helpers & FAQ schemas', () => {
  it('validates ISO/IEC 15417 Code128 pattern table invariants (uniqueness, sum=11/13, even bar parity)', () => {
    expect(CODE128_PATTERNS).toHaveLength(107);
    expect(new Set(CODE128_PATTERNS).size).toBe(107);

    CODE128_PATTERNS.forEach((pattern, code) => {
      const digits = pattern.split('').map(Number);
      const total = digits.reduce((a, b) => a + b, 0);
      const barSum = digits.filter((_, idx) => idx % 2 === 0).reduce((a, b) => a + b, 0);

      if (code === 106) {
        expect(digits).toHaveLength(7);
        expect(total).toBe(13);
      } else {
        expect(digits).toHaveLength(6);
        expect(total).toBe(11);
      }
      expect(barSum % 2).toBe(0);
    });
  });

  it('encodes canonical 5-digit IDs into deterministic Code128B SVG bar rectangles', () => {
    const encoded = encodeCode128('00042', { quietZoneModules: 10, moduleWidth: 1, height: 36 });
    expect(encoded.value).toBe('00042');
    expect(encoded.height).toBe(36);
    // Start B (11) + 5 chars (55) + Checksum (11) + Stop (13) + 2*10 quiet = 110 modules
    expect(encoded.totalWidth).toBe(110);
    expect(encoded.bars[0]?.x).toBe(10);
    expect(encoded.bars[0]?.w).toBe(2); // Start B begins with 2-module bar
    const lastBar = encoded.bars[encoded.bars.length - 1];
    expect(lastBar).toEqual({ x: 98, w: 2 }); // Stop ends at x=100

    const nonAscii = encodeCode128('ID\n\t99');
    expect(nonAscii.value).toBe('ID 99');
  });

  it('parses single, reversed range, multi-select print ranges and pads 4 cards per A4 page', () => {
    expect(parsePrintRange('')).toEqual([1]);
    expect(parsePrintRange('5', 10)).toEqual([5]);
    expect(parsePrintRange('4-1, 2, 7, 99', 10)).toEqual([1, 2, 3, 4, 7]);

    const pages = normalizeTCardPages(['A', 'B', 'C', 'D', 'E'], 4);
    expect(pages).toEqual([
      ['A', 'B', 'C', 'D'],
      ['E', null, null, null]
    ]);
    expect(normalizeTCardPages([], 4)).toEqual([]);
  });

  it('validates FAQ SOP inputs & sanitizes #VALUE! cells on procurement batch import', () => {
    const sop = faqSopCreateSchema.parse({
      question: '  Cara cek stok? ',
      answer: ' Gunakan !cari atau buka /opname ',
      keywords: 'stok,cari'
    });
    expect(sop.question).toBe('Cara cek stok?');
    expect(sop.active).toBe(true);

    const batch = procurementImportBatchSchema.parse({
      items: [
        {
          kodeMaterial: '22B50EN20004XXX20',
          bangunan: 'Asrama PA/PI',
          description: '4 way Dos',
          specTech: '4 way Dos',
          qtyBom: '150',
          unit: 'Pcs',
          nomorPo: '#VALUE!',
          statusPo: 'BELUM PO',
          statusKedatangan: 'BELUM DATANG',
          deviasi: '-150'
        }
      ]
    });

    expect(batch.items[0]?.qtyBom).toBe(150);
    expect(batch.items[0]?.nomorPo).toBe('');
    expect(batch.items[0]?.deviasi).toBe(-150);
  });
});
