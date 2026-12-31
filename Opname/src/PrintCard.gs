/**
 * ============================================================================
 * PRINTCARD.gs — Sheet-native A4 Material Print Cards (4 T-cards per A4 sheet).
 * ============================================================================
 *
 * Parity feature for OLD/GAS/PrintCardService.js without external CDN libraries
 * (no JsBarcode CDN, no Google Fonts CDN). Encodes ISO/IEC 15417 Code128B into
 * declarative SVG bar coordinates rendered directly inside PrintCardDialog.html.
 */

var PRINT_CARDS_PER_PAGE_ = 4;
var DIALOG_PRINT_WIDTH = 960;
var DIALOG_PRINT_HEIGHT = 720;

var PRINT_CODE128_PATTERNS_ = [
  '212222', '222122', '222221', '121223', '121322', '131222', '122213', '122312', // 0..7
  '132212', '221213', '221312', '231212', '112232', '122132', '122231', '113222', // 8..15
  '123122', '123221', '223211', '221132', '221231', '213212', '223112', '312131', // 16..23
  '311222', '321122', '321221', '312212', '322112', '322211', '212123', '212321', // 24..31
  '232121', '111323', '131123', '131321', '112313', '132113', '132311', '211313', // 32..39
  '231113', '231311', '112133', '112331', '132131', '113123', '113321', '133121', // 40..47
  '313121', '211331', '231131', '213113', '213311', '213131', '311123', '311321', // 48..55
  '331121', '312113', '312311', '332111', '314111', '221411', '431111', '111224', // 56..63
  '111422', '121124', '121421', '141122', '141221', '112214', '112412', '122114', // 64..71
  '122411', '142112', '142211', '241211', '221114', '413111', '241112', '134111', // 72..79
  '111242', '121142', '121241', '114212', '124112', '124211', '411212', '421112', // 80..87
  '421211', '212141', '214121', '412121', '111143', '111341', '131141', '114113', // 88..95
  '114311', '411113', '411311', '113141', '114131', '311141', '411131', '211412', // 96..103 (103=Start A)
  '211214', // 104: Start B
  '211232', // 105: Start C
  '2331112' // 106: Stop
];

/**
 * Strips non-printable characters so Code128B encoding stays valid ASCII 32..126.
 *
 * @param {*} rawText
 * @return {string}
 */
function normalizeCode128Input_(rawText) {
  var cleaned = String(rawText === undefined || rawText === null ? '' : rawText)
    .replace(/[\r\n\t]+/g, ' ')
    .trim();

  var out = '';
  for (var i = 0; i < cleaned.length; i++) {
    var code = cleaned.charCodeAt(i);
    if (code >= 32 && code <= 126) {
      out += cleaned.charAt(i);
    }
  }
  return out || '-';
}

/**
 * Pure ISO/IEC 15417 Code128B encoder returning SVG bar coordinates.
 *
 * @param {string} rawText
 * @param {Object=} options
 * @return {{value: string, totalWidth: number, height: number, bars: Array<{x: number, w: number}>}}
 */
function encodeCode128SvgData_(rawText, options) {
  var opts = options || {};
  var value = normalizeCode128Input_(rawText);
  var quiet = typeof opts.quietZoneModules === 'number' && opts.quietZoneModules >= 0
    ? Math.floor(opts.quietZoneModules)
    : 10;
  var moduleWidth = typeof opts.moduleWidth === 'number' && opts.moduleWidth > 0
    ? opts.moduleWidth
    : 1;
  var height = typeof opts.height === 'number' && opts.height > 0
    ? opts.height
    : 40;

  var START_B_CODE = 104;
  var STOP_CODE = 106;
  var codes = [START_B_CODE];
  var checksum = START_B_CODE;

  for (var i = 0; i < value.length; i++) {
    var symbolCode = value.charCodeAt(i) - 32;
    codes.push(symbolCode);
    checksum += symbolCode * (i + 1);
  }

  codes.push(checksum % 103);
  codes.push(STOP_CODE);

  var bars = [];
  var cursor = quiet;

  for (var c = 0; c < codes.length; c++) {
    var pattern = PRINT_CODE128_PATTERNS_[codes[c]];
    if (!pattern) continue;
    for (var j = 0; j < pattern.length; j++) {
      var widthModules = Number(pattern.charAt(j));
      if (j % 2 === 0) {
        bars.push({
          x: cursor * moduleWidth,
          w: widthModules * moduleWidth
        });
      }
      cursor += widthModules;
    }
  }

  cursor += quiet;

  return {
    value: value,
    totalWidth: cursor * moduleWidth,
    height: height,
    bars: bars
  };
}

/**
 * Parses range strings like "1-4, 7" or "4-1" into sorted, unique 1-based ordinals.
 *
 * @param {string} input
 * @param {number=} maxNo
 * @return {Array<number>}
 */
function parsePrintRange_(input, maxNo) {
  var raw = String(input === undefined || input === null ? '' : input).trim();
  if (!raw) return [1];

  var cap = typeof maxNo === 'number' && isFinite(maxNo) && maxNo > 0 ? Math.floor(maxNo) : null;
  var seen = {};
  var out = [];
  var parts = raw.split(/[,;\s]+/);

  for (var i = 0; i < parts.length; i++) {
    var token = parts[i].trim();
    if (!token) continue;

    var dashIdx = token.indexOf('-');
    if (dashIdx > 0 && dashIdx < token.length - 1) {
      var left = parseInt(token.slice(0, dashIdx), 10);
      var right = parseInt(token.slice(dashIdx + 1), 10);
      if (isFinite(left) && isFinite(right)) {
        var start = Math.max(1, Math.min(left, right));
        var end = Math.max(left, right);
        if (cap !== null && end > cap) end = cap;
        for (var n = start; n <= end; n++) {
          if (!seen[n]) {
            seen[n] = true;
            out.push(n);
          }
        }
      }
      continue;
    }

    var single = parseInt(token, 10);
    if (isFinite(single) && single >= 1) {
      if (cap === null || single <= cap) {
        if (!seen[single]) {
          seen[single] = true;
          out.push(single);
        }
      }
    }
  }

  if (out.length === 0) return [1];
  out.sort(function (a, b) { return a - b; });
  return out;
}

/**
 * Chunks cards into pages of 4 and pads the last page with blank cut-line fillers.
 *
 * @param {Array<Object>} cards
 * @param {number=} cardsPerPage
 * @return {Array<{pageNumber: number, cards: Array<Object>}>}
 */
function normalizeTCardPages_(cards, cardsPerPage) {
  var list = cards || [];
  if (list.length === 0) return [];

  var perPage = cardsPerPage && cardsPerPage > 0 ? Math.floor(cardsPerPage) : PRINT_CARDS_PER_PAGE_;
  var pages = [];
  var pageNumber = 1;

  for (var i = 0; i < list.length; i += perPage) {
    var pageCards = [];
    for (var slot = 0; slot < perPage; slot++) {
      var entry = list[i + slot];
      if (entry) {
        pageCards.push(entry);
      } else {
        pageCards.push({
          isBlank: true,
          slotIndex: slot,
          slotKey: 'blank-' + pageNumber + '-' + slot
        });
      }
    }
    pages.push({
      pageNumber: pageNumber,
      cards: pageCards
    });
    pageNumber += 1;
  }

  return pages;
}

/**
 * Separate company/print card logo configuration (Logo #2), independent of
 * ABOUT_CONFIG.LOGO_ID (Logo #1, school logo in About.gs).
 * Matches the KPM&LineFeeding_scirpt / STTP pattern: Drive file ID can be set
 * here or via Script Properties PRINT_LOGO_ID / OPNAME_LOGO_ID / KPM_LOGO_ID,
 * with the embedded REKA INKA Group PNG fallback when unset or unreachable.
 */
var PRINT_LOGO_CONFIG = {
  LOGO_ID: 'PASTE_YOUR_LOGO_FILE_ID_HERE'
};

var _printLogoMemoryCache = null;

var DEFAULT_REKA_LOGO_DATA_URL = 'data:image/png;base64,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';

/**
 * Resolves the company / print card logo File ID (Logo #2), completely
 * independent from ABOUT_CONFIG.LOGO_ID (Logo #1, school logo in About.gs).
 *
 * Checks Script Properties PRINT_LOGO_ID -> OPNAME_LOGO_ID -> KPM_LOGO_ID,
 * then falls back to PRINT_LOGO_CONFIG.LOGO_ID.
 *
 * @return {string}
 */
function getEffectivePrintLogoId() {
  try {
    var props = PropertiesService.getScriptProperties();
    var keys = ['PRINT_LOGO_ID', 'OPNAME_LOGO_ID', 'KPM_LOGO_ID'];
    for (var i = 0; i < keys.length; i++) {
      var val = props.getProperty(keys[i]);
      if (val) {
        var trimmed = String(val).trim();
        if (trimmed &&
            trimmed !== 'PASTE_YOUR_PRINT_LOGO_FILE_ID_HERE' &&
            trimmed !== 'PASTE_YOUR_LOGO_FILE_ID_HERE') {
          return trimmed;
        }
      }
    }
  } catch (e) {
    console.log('getEffectivePrintLogoId warning: ' + e.message);
  }

  var cfgId = (typeof PRINT_LOGO_CONFIG !== 'undefined' && PRINT_LOGO_CONFIG && PRINT_LOGO_CONFIG.LOGO_ID)
    ? String(PRINT_LOGO_CONFIG.LOGO_ID).trim()
    : '';
  if (!cfgId ||
      cfgId === 'PASTE_YOUR_PRINT_LOGO_FILE_ID_HERE' ||
      cfgId === 'PASTE_YOUR_LOGO_FILE_ID_HERE') {
    return '';
  }
  return cfgId;
}

/**
 * Resolves the company print logo safely (Logo #2).
 * Order: RAM cache -> ScriptCache -> DriveApp -> UrlFetchApp -> REKA INKA Group default.
 * Never falls back to getAboutLogoSafe() (which is Logo #1 for About Me).
 *
 * @return {string} data URI
 */
function getPrintLogoSafe_() {
  var defaultLogo = (typeof DEFAULT_REKA_LOGO_DATA_URL !== 'undefined' && DEFAULT_REKA_LOGO_DATA_URL)
    ? DEFAULT_REKA_LOGO_DATA_URL
    : "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='154' height='54' viewBox='0 0 154 54'><rect width='154' height='54' fill='%23FFFFFF'/><circle cx='28' cy='24' r='16' fill='%23D9232A'/><circle cx='28' cy='24' r='8' fill='%23253575'/><text x='50' y='28' font-family='Arial Black,sans-serif' font-size='26' font-weight='900' fill='%231F2326'>REKA</text><text x='50' y='46' font-family='Arial,sans-serif' font-size='13' font-weight='800' fill='%231F2326'>INKA</text><text x='88' y='46' font-family='Georgia,serif' font-style='italic' font-size='16' font-weight='bold' fill='%23D9232A'>Group</text></svg>";

  var logoId = getEffectivePrintLogoId();
  if (!logoId) {
    return defaultLogo;
  }

  // 1. RAM in-memory cache
  if (_printLogoMemoryCache && _printLogoMemoryCache.logoId === logoId) {
    return _printLogoMemoryCache.dataUrl;
  }

  // 2. ScriptCache
  try {
    var cached = CacheService.getScriptCache().get('APP_PRINT_LOGO_' + logoId);
    if (cached) {
      _printLogoMemoryCache = { logoId: logoId, dataUrl: cached };
      return cached;
    }
  } catch (e) {}

  var dataUrl = null;

  // 3. DriveApp fetch
  try {
    var file = DriveApp.getFileById(logoId);
    var blob = file.getBlob();
    var contentType = blob.getContentType();
    var base64 = Utilities.base64Encode(blob.getBytes());
    if (base64) {
      dataUrl = 'data:' + contentType + ';base64,' + base64;
    }
  } catch (driveErr) {
    console.log('getPrintLogoSafe_ DriveApp note: ' + driveErr.message);
  }

  // 4. UrlFetchApp fallback (useful under drive.file OAuth scope)
  if (!dataUrl && typeof UrlFetchApp !== 'undefined') {
    try {
      var thumbUrl = 'https://lh3.googleusercontent.com/d/' + encodeURIComponent(logoId) + '=w400';
      var res = UrlFetchApp.fetch(thumbUrl, { muteHttpExceptions: true });
      if (res && res.getResponseCode() === 200) {
        var resBlob = res.getBlob();
        var mime = resBlob ? resBlob.getContentType() : '';
        if (mime && String(mime).indexOf('image/') === 0) {
          var b64 = Utilities.base64Encode(resBlob.getBytes());
          if (b64) {
            dataUrl = 'data:' + mime + ';base64,' + b64;
          }
        }
      }
    } catch (fetchErr) {
      console.log('getPrintLogoSafe_ UrlFetchApp note: ' + fetchErr.message);
    }
  }

  if (!dataUrl) {
    return defaultLogo;
  }

  _printLogoMemoryCache = { logoId: logoId, dataUrl: dataUrl };
  try {
    if (dataUrl.length < 100000) {
      CacheService.getScriptCache().put('APP_PRINT_LOGO_' + logoId, dataUrl, 21600);
    }
  } catch (ce) {}

  return dataUrl;
}

/**
 * Server RPC & bootstrap builder: builds paginated 4/A4 T-card data with Code128 SVGs.
 *
 * @param {string=} rangeInput
 * @param {string=} barcodeMode 'id' (default) | 'kodeMaterial'
 * @return {Object} result envelope
 */
function opnameBuildPrintCardsData(rangeInput, barcodeMode) {
  return guarded_('opnameBuildPrintCardsData', function () {
    if (!verifyAppSignature()) {
      return failResult_('SIGNATURE_INVALID', 'Integritas sistem tidak valid. Hak cipta telah dimodifikasi.');
    }

    var items = readAllItems_();
    var mode = String(barcodeMode || 'id').trim() === 'kodeMaterial' ? 'kodeMaterial' : 'id';
    var rawRange = String(rangeInput === undefined || rangeInput === null ? '' : rangeInput).trim();

    var maxOrdinal = items.length;
    var resolvedNos = [];
    for (var i = 0; i < items.length; i++) {
      var numNo = toNumber_(items[i].no);
      var ordinal = (numNo !== null && numNo >= 1) ? Math.floor(numNo) : (i + 1);
      resolvedNos.push(ordinal);
      if (ordinal > maxOrdinal) maxOrdinal = ordinal;
    }

    var selectedItems = [];
    if (items.length > 0) {
      if (!rawRange) {
        selectedItems = items.slice();
      } else {
        var wantedNos = parsePrintRange_(rawRange, maxOrdinal);
        var wantedLookup = {};
        for (var w = 0; w < wantedNos.length; w++) {
          wantedLookup[wantedNos[w]] = true;
        }
        for (var k = 0; k < items.length; k++) {
          if (wantedLookup[resolvedNos[k]]) {
            selectedItems.push(items[k]);
          }
        }
      }
    }

    var cards = [];
    for (var idx = 0; idx < selectedItems.length; idx++) {
      var item = selectedItems[idx];
      var canonicalId = normalizeId_(item.id) || String(item.no || (idx + 1));
      var kode = item.kodeMaterial || KODE_MATERIAL_BLANK;
      var rawBarcode = (mode === 'kodeMaterial' && kode && kode !== KODE_MATERIAL_BLANK)
        ? kode
        : canonicalId;
      var barcode = encodeCode128SvgData_(rawBarcode, {
        quietZoneModules: 10,
        moduleWidth: 1,
        height: 36
      });

      cards.push({
        isBlank: false,
        slotKey: 'card-' + canonicalId + '-' + idx,
        no: item.no || String(idx + 1),
        id: canonicalId,
        lokasi: item.lokasi || '-',
        kodeMaterial: kode,
        spesification: item.spesification || '-',
        uom: item.uom || DEFAULT_UOM,
        barcodeValue: barcode.value,
        barcode: barcode
      });
    }

    var pages = normalizeTCardPages_(cards, PRINT_CARDS_PER_PAGE_);

    return okResult_({
      totalItems: items.length,
      selectedCount: cards.length,
      pageCount: pages.length,
      rangeInput: rawRange,
      barcodeMode: mode,
      logo: getPrintLogoSafe_(),
      pages: pages
    });
  });
}

/**
 * Menu entry point: opens the 4-cards-per-A4 Material T-Card print dialog.
 *
 * @return {Object} result envelope
 */
function opnamePrintCards() {
  return guarded_('opnamePrintCards', function () {
    if (!verifyAppSignature()) {
      var msg = 'Integritas sistem tidak valid. Hak cipta telah dimodifikasi.';
      alertUser_('Peringatan Kritis', msg);
      return failResult_('SIGNATURE_INVALID', msg);
    }

    flushPendingEdit_();

    var res = opnameBuildPrintCardsData('', 'id');
    if (!res.success) return res;

    var template = HtmlService.createTemplateFromFile('PrintCardDialog');
    template.bootstrapJson = safeJsonForScript_(res.data);

    var output = template.evaluate()
      .setWidth(DIALOG_PRINT_WIDTH)
      .setHeight(DIALOG_PRINT_HEIGHT)
      .setTitle('Cetak Kartu Material (4/A4)');

    SpreadsheetApp.getUi().showModalDialog(output, '🏷️ Cetak Kartu Material (4/A4)');

    return okResult_({
      opened: true,
      totalItems: res.data.totalItems,
      pageCount: res.data.pageCount
    });
  });
}
