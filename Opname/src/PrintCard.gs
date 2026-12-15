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
 * Resolves the institution print logo safely (optional PRINT_LOGO_ID or About logo).
 *
 * @return {string} data URI
 */
function getPrintLogoSafe_() {
  try {
    var printLogoId = getScriptProp_('PRINT_LOGO_ID', '');
    if (printLogoId && printLogoId !== 'PASTE_YOUR_PRINT_LOGO_FILE_ID_HERE') {
      var cached = CacheService.getScriptCache().get('APP_PRINT_LOGO_' + printLogoId);
      if (cached) return cached;
      try {
        var file = DriveApp.getFileById(printLogoId);
        var blob = file.getBlob();
        var dataUrl = 'data:' + blob.getContentType() + ';base64,' + Utilities.base64Encode(blob.getBytes());
        if (dataUrl.length < 100000) {
          CacheService.getScriptCache().put('APP_PRINT_LOGO_' + printLogoId, dataUrl, 21600);
        }
        return dataUrl;
      } catch (driveErr) {
        console.log('getPrintLogoSafe_ fallback note: ' + driveErr.message);
      }
    }
  } catch (err) {
    console.log('getPrintLogoSafe_ note: ' + err.message);
  }
  return getAboutLogoSafe();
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
