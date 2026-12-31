import fs from 'node:fs';
import path from 'node:path';
import { OpnameItem, computeVolumePercent } from '@app/shared/browser';
import { describe, expect, it } from 'vitest';
import { sanitizeRedirectPath } from '../src/domain/safeRedirect';
import { buildOpnameCsv, buildWplRekapCsv } from '../src/domain/sanitizeCsv';
import { filterOpnameItems } from '../src/domain/searchOpname';

function collectVueFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...collectVueFiles(full));
    } else if (entry.name.endsWith('.vue')) {
      out.push(full);
    }
  }
  return out;
}

describe('Frontend domain helpers & static XSS/key hygiene (S4, S8, S10, U6, U7)', () => {
  const sampleItems: OpnameItem[] = [
    {
      rowIndex: 6,
      no: 1,
      id: '00042',
      key: '00042',
      lokasi: 'R-A2',
      kodeMaterial: '-',
      spesification: '=CMD("calc") MCB ABB',
      status: 'good',
      statusLabel: 'Tersedia',
      qty: 12,
      uom: 'Pcs',
      description: '+1+1, @SUM(A1)',
      latestUpdate: '2026-12-14 09:00:00',
      by: '-malicious',
      foto: 'https://drive.google.com/file/d/abc123/view'
    },
    {
      rowIndex: 7,
      no: 2,
      id: '00043',
      key: '00043',
      lokasi: 'R-B1',
      kodeMaterial: 'MAT-43',
      spesification: 'Contactor Schneider',
      status: 'low',
      statusLabel: 'Menipis',
      qty: 3,
      uom: 'Pcs',
      description: 'Stok cadangan',
      latestUpdate: '2026-12-14 09:05:00',
      by: 'Budi',
      foto: ''
    }
  ];

  it('neutralizes CSV formula injection payloads in Opname & WPL Rekap exports (S8)', () => {
    const opnCsv = buildOpnameCsv(sampleItems);
    expect(opnCsv).toContain('"\'=CMD(""calc"") MCB ABB"');
    expect(opnCsv).toContain('"\'+1+1, @SUM(A1)"');
    expect(opnCsv).toContain("'-malicious");

    const rekapCsv = buildWplRekapCsv([
      {
        gedung: '=HYPERLINK("http://evil")',
        totalTitik: 10,
        titikDilaporkan: 5,
        laporan: 8,
        rataRataProgres: 50,
        latestProgresAvg: 75
      }
    ]);
    expect(rekapCsv).toContain('"\'=HYPERLINK(""http://evil"")"');
  });

  it('excludes item.foto Drive URLs from client search so "http" does not match (U6)', () => {
    expect(filterOpnameItems(sampleItems, 'http')).toEqual([]);
    expect(filterOpnameItems(sampleItems, 'schneider R-B1')).toHaveLength(1);
    expect(filterOpnameItems(sampleItems, '00042')).toHaveLength(1);
  });

  it('computes WPL volume to percentage accurately', () => {
    expect(computeVolumePercent(3, 4)).toEqual({
      ok: true,
      data: { percent: 75, done: 3, target: 4, rawRatio: '3/4', clamped: false }
    });
  });

  it('contains zero v-html directives and zero index :key bindings in all .vue files', () => {
    const candidate = path.resolve(process.cwd(), 'src');
    const srcDir = fs.existsSync(candidate) ? candidate : path.resolve(process.cwd(), 'apps/web/src');
    const vueFiles = collectVueFiles(srcDir);
    expect(vueFiles.length).toBeGreaterThanOrEqual(12);

    for (const file of vueFiles) {
      const content = fs.readFileSync(file, 'utf8');
      expect(content, `v-html forbidden in ${file}`).not.toMatch(/\bv-html\b/);
      expect(content, `index key forbidden in ${file}`).not.toMatch(/:key="(?:idx|index)"/);
    }
  });

  it('rejects external, protocol-relative, backslash, scheme, and loop redirects on login', () => {
    expect(sanitizeRedirectPath('/opname/print?ids=00001')).toBe('/opname/print?ids=00001');
    expect(sanitizeRedirectPath('/admin')).toBe('/admin');
    expect(sanitizeRedirectPath('/faq')).toBe('/faq');

    expect(sanitizeRedirectPath('//evil.com')).toBe('/');
    expect(sanitizeRedirectPath('https://evil.com')).toBe('/');
    expect(sanitizeRedirectPath('/\\evil.com')).toBe('/');
    expect(sanitizeRedirectPath('javascript:alert(1)')).toBe('/');
    expect(sanitizeRedirectPath('/\t/evil')).toBe('/');
    expect(sanitizeRedirectPath('/login')).toBe('/');
    expect(sanitizeRedirectPath('/login?redirect=/admin')).toBe('/');
    expect(sanitizeRedirectPath(null)).toBe('/');
  });
});
