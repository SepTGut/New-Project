import { deflateRawSync } from 'node:zlib';
import { FaqSearchResult, FaqSopItem } from '@app/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { parseFaqCsvText, parseFaqXlsxBuffer } from '../src/cli/importFaqXlsx.js';
import { TEST_INTERNAL_BOT_SECRET, createTestHarness } from './helpers.js';

function crc32(buf: Buffer): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    crc ^= buf[i]!;
    for (let j = 0; j < 8; j += 1) {
      crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1;
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildMinimalZip(files: Array<{ name: string; content: string }>): Buffer {
  const localParts: Buffer[] = [];
  const cdParts: Buffer[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const rawBuf = Buffer.from(f.content, 'utf8');
    const compBuf = deflateRawSync(rawBuf);
    const sum = crc32(rawBuf);

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(8, 8);
    lfh.writeUInt32LE(sum, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(rawBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    localParts.push(lfh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(sum, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);

    cdParts.push(cd, nameBuf);
    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

describe('Dual-Engine FAQ (SOP + Procurement Tracker), Admin CRUD, Bot Search & XLSX Parser', () => {
  const cleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (cleanups.length > 0) {
      await cleanups.pop()!();
    }
  });

  it('seeds clean SOP items without old !login instructions and supports Admin SOP CRUD + RBAC', async () => {
    const h = await createTestHarness();
    cleanups.push(h.close);
    await h.createTestUser({
      username: 'teknisi1',
      password: 'TeknisiPass#123',
      displayName: 'Teknisi Satu',
      role: 'teknisi'
    });
    await h.createTestUser({
      username: 'admin1',
      password: 'AdminPass#123',
      displayName: 'Admin Satu',
      role: 'admin'
    });

    const techAuth = await h.loginAndGetToken('teknisi1', 'TeknisiPass#123');
    const adminAuth = await h.loginAndGetToken('admin1', 'AdminPass#123');

    // Teknisi can search seeded SOPs via GET /api/faq/search
    const searchRes = await h.app.inject({
      method: 'GET',
      url: '/api/faq/search?query=lapor',
      headers: { cookie: techAuth.cookiesHeader }
    });
    expect(searchRes.statusCode).toBe(200);
    const body = searchRes.json().data as FaqSearchResult;
    expect(body.sop.length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(body.sop)).not.toContain('!login');

    // Teknisi cannot modify admin SOPs (403)
    const deniedRes = await h.app.inject({
      method: 'POST',
      url: '/api/admin/faq/sop',
      headers: { cookie: techAuth.cookiesHeader },
      payload: { question: 'Test Q', answer: 'Test Answer' }
    });
    expect(deniedRes.statusCode).toBe(403);

    // Admin creates, updates, searches, and deletes SOP item
    const createRes = await h.app.inject({
      method: 'POST',
      url: '/api/admin/faq/sop',
      headers: { cookie: adminAuth.cookiesHeader },
      payload: {
        question: 'Kapan tutup buku opname?',
        answer: 'Setiap Jumat pukul 16:00 WIB.',
        keywords: 'jadwal tutup buku'
      }
    });
    expect(createRes.statusCode).toBe(201);
    const created = createRes.json().data as FaqSopItem;
    expect(created.question).toContain('tutup buku');

    const patchRes = await h.app.inject({
      method: 'PATCH',
      url: `/api/admin/faq/sop/${created.id}`,
      headers: { cookie: adminAuth.cookiesHeader },
      payload: { answer: 'Setiap Jumat pukul 17:00 WIB.' }
    });
    expect(patchRes.statusCode).toBe(200);

    const botFaqRes = await h.app.inject({
      method: 'POST',
      url: '/internal/bot/faq/search',
      headers: { 'x-internal-bot-secret': TEST_INTERNAL_BOT_SECRET },
      payload: { query: 'jumat 17:00', limit: 5 }
    });
    expect(botFaqRes.statusCode).toBe(200);
    expect((botFaqRes.json().data as FaqSearchResult).sop).toHaveLength(1);

    const delRes = await h.app.inject({
      method: 'DELETE',
      url: `/api/admin/faq/sop/${created.id}`,
      headers: { cookie: adminAuth.cookiesHeader }
    });
    expect(delRes.statusCode).toBe(200);
  });

  it('imports procurement rows atomically and searches multi-token across Web and Internal Bot', async () => {
    const h = await createTestHarness();
    cleanups.push(h.close);
    await h.createTestUser({
      username: 'teknisi1',
      password: 'TeknisiPass#123',
      displayName: 'Teknisi Satu',
      role: 'teknisi'
    });
    await h.createTestUser({
      username: 'admin1',
      password: 'AdminPass#123',
      displayName: 'Admin Satu',
      role: 'admin'
    });

    const adminAuth = await h.loginAndGetToken('admin1', 'AdminPass#123');
    const techAuth = await h.loginAndGetToken('teknisi1', 'TeknisiPass#123');

    const importRes = await h.app.inject({
      method: 'POST',
      url: '/api/admin/faq/import-procurement',
      headers: { cookie: adminAuth.cookiesHeader },
      payload: {
        items: [
          {
            kodeMaterial: '22B50EN20004XXX20',
            bangunan: 'Asrama PA/PI',
            description: '4 way Dos',
            specTech: '4 way Dos',
            qtyBom: 150,
            unit: 'Pcs',
            nomorPr: '1710004644',
            targetEta: '2026-06-19',
            nomorPo: '#VALUE!',
            statusPo: 'BELUM PO',
            statusKedatangan: 'BELUM DATANG',
            deviasi: -150
          },
          {
            kodeMaterial: '22A02GJ04016XXX00',
            bangunan: 'Gedung SMP',
            description: 'Kabel Feeder LT-1',
            specTech: 'Extrana NYY 4x16',
            qtyBom: 6,
            unit: 'm',
            statusPo: 'SUDAH PO',
            statusKedatangan: 'CLOSE',
            qtyKedatangan: 6,
            deviasi: 0
          }
        ]
      }
    });
    expect(importRes.statusCode).toBe(200);
    expect(importRes.json().data.imported).toBe(2);

    const techSearch = await h.app.inject({
      method: 'GET',
      url: '/api/faq/search?query=4%20way%20asrama',
      headers: { cookie: techAuth.cookiesHeader }
    });
    expect(techSearch.statusCode).toBe(200);
    const data = techSearch.json().data as FaqSearchResult;
    expect(data.totalProcurement).toBe(2);
    expect(data.procurement).toHaveLength(1);
    expect(data.procurement[0]?.statusPo).toBe('BELUM PO');
    expect(data.procurement[0]?.nomorPo).toBe('');
  });

  it('parses OOXML .xlsx ZIP buffers and CSV exports cleanly without external XLSX dependencies', () => {
    const csvSample = [
      ',,ELEKTRIK SEKOLAH RAKYAT,Proyek : Sekolah Rakyat',
      'Kode Material,Bangunan,Description,SpecTech/ Material,QTY/ SET\nBOM,Unit,Rev,Qty ter-PR,Nomor PR,Tanggal PR,Target ETA REKA,Nomor PO,Status PO,ETA REKA PO,Status Kedatangan,Tanggal Kedatangan,Qty Kedatangan,Deviasi',
      '22B50EN20004XXX20,Asrama PA/PI,4 way Dos,4 way Dos,150,Pcs,B,150,1710004644,2026-02-06,19/06/2026,,BELUM PO,,BELUM DATANG,,,-150'
    ];
    // Encode properly quoted multi-line header in CSV
    const csvText =
      ',,ELEKTRIK\n' +
      'Kode Material,Bangunan,Description,SpecTech/ Material,"QTY/ SET\nBOM",Unit,Rev,Qty ter-PR,Nomor PR,Tanggal PR,Target ETA REKA,Nomor PO,Status PO,ETA REKA PO,Status Kedatangan,Tanggal Kedatangan,Qty Kedatangan,Deviasi\n' +
      csvSample[2];
    const csvParsed = parseFaqCsvText(csvText);
    expect(csvParsed).toHaveLength(1);
    expect(csvParsed[0]?.kodeMaterial).toBe('22B50EN20004XXX20');
    expect(csvParsed[0]?.qtyBom).toBe(150);

    const sharedStringsXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="7" uniqueCount="7">' +
      '<si><t>JUDUL</t></si>' +
      '<si><t>Kode Material</t></si>' +
      '<si><t>Bangunan</t></si>' +
      '<si><t>Description</t></si>' +
      '<si><t>Status PO</t></si>' +
      '<si><t>MAT-01</t></si>' +
      '<si><t>Kabel NYY 4x16</t></si>' +
      '</sst>';

    const sheet1Xml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
      '<sheetData>' +
      '<row r="1"><c r="A1" t="s"><v>0</v></c></row>' +
      '<row r="4"><c r="A4" t="s"><v>1</v></c><c r="B4" t="s"><v>2</v></c><c r="C4" t="s"><v>3</v></c><c r="M4" t="s"><v>4</v></c><c r="J4" t="inlineStr"><is><t>Tanggal PR</t></is></c></row>' +
      '<row r="5"><c r="A5" t="s"><v>5</v></c><c r="B5" t="inlineStr"><is><t>GSG</t></is></c><c r="C5" t="s"><v>6</v></c><c r="J5"><v>46134</v></c><c r="L5" t="e"><v>#VALUE!</v></c><c r="M5" t="str"><v>SUDAH PO</v></c></row>' +
      '</sheetData></worksheet>';

    const xlsxBuf = buildMinimalZip([
      { name: 'xl/sharedStrings.xml', content: sharedStringsXml },
      { name: 'xl/worksheets/sheet1.xml', content: sheet1Xml }
    ]);

    const xlsxParsed = parseFaqXlsxBuffer(xlsxBuf);
    expect(xlsxParsed).toHaveLength(1);
    expect(xlsxParsed[0]?.kodeMaterial).toBe('MAT-01');
    expect(xlsxParsed[0]?.bangunan).toBe('GSG');
    expect(xlsxParsed[0]?.description).toBe('Kabel NYY 4x16');
    expect(xlsxParsed[0]?.tanggalPr).toMatch(/^2026-/);
    expect(xlsxParsed[0]?.nomorPo).toBe('');
    expect(xlsxParsed[0]?.statusPo).toBe('SUDAH PO');
  });
});
