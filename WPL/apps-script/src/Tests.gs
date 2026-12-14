/**
 * ============================================================================
 * Tests.gs — In-Sheets live self-test runner (wplRunTests).
 * ============================================================================
 *
 * Non-destructive: validates integrity lock, helpers, MasterSync parser,
 * progress calculator, search engine, and workbook health check.
 */

/**
 * Runs the non-destructive live verification suite from the WPL menu or editor.
 * @return {Object} result envelope
 */
function wplRunTests() {
  return guarded_(function () {
    var passed = 0;
    var failed = 0;
    var notes = [];

    function check(name, cond, detail) {
      if (cond) {
        passed++;
      } else {
        failed++;
        notes.push('GAGAL: ' + name + (detail ? ' (' + detail + ')' : ''));
      }
    }

    check('verifyAppSignature() valid', verifyAppSignature() === true);
    check('normalizeSubPekerjaan electrical', normalizeSubPekerjaan_('electrical') === 'Elektrikal');
    check('normalizeSubPekerjaan custom Sipil', normalizeSubPekerjaan_('Sipil') === 'Sipil');
    check('normalizeProgres 45%', normalizeProgres_('45%') === 45);
    check('computePercentFromVolume 2/10', computePercentFromVolume_(2, 10).percent === 20);
    check('sanitizeCell exempts dash', sanitizeCell_('-') === '-');
    check('sanitizeCell quotes formula', sanitizeCell_('=1+1') === "'=1+1");
    check('extractSpreadsheetId URL',
      extractSpreadsheetId_('https://docs.google.com/spreadsheets/d/1abcDEF_1234567890xyz/edit') === '1abcDEF_1234567890xyz');

    var sampleParsed = parseMasterTable_([
      ['ID Titik', 'Gedung', 'Sub Pekerjaan', 'Titik Lokasi', 'Target', 'Satuan', 'Aktif'],
      ['', 'G.GSG', 'electrical', 'Titik Lampu A', '10', 'titik', 'Ya'],
      ['', '', '', 'Titik Lampu B', '', '', '']
    ]);
    check('parseMasterTable count', sampleParsed.count === 2, sampleParsed.count);
    check('parseMasterTable fill-down & auto-ID',
      sampleParsed.rows[0][0] === 'GSG-ELE-001' && sampleParsed.rows[1][0] === 'GSG-ELE-002');

    var hc = wplHealthCheck(true);
    check('wplHealthCheck executed', hc && hc.ok === true && hc.data && hc.data.ok === true);

    var summary = 'WPL Live Test: ' + passed + ' lulus, ' + failed + ' gagal.' +
      (notes.length ? '\n\n' + notes.join('\n') : '');
    Logger.log(summary);
    alertUser_(failed === 0 ? 'Tes Lulus Semua' : 'Ada Tes Gagal', summary);
    return { passed: passed, failed: failed, notes: notes };
  })();
}
