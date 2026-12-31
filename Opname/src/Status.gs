/**
 * ============================================================================
 * STATUS.gs — Status derivation, "bad" flag preservation, and sorting.
 * ============================================================================
 *
 * Rules agreed with the operator:
 *   empty -> qty === 0
 *   low   -> 1 <= qty < LOW_THRESHOLD (10)
 *   good  -> qty >= LOW_THRESHOLD
 *   bad   -> MANUAL FLAG ONLY. It means "this item is physically damaged",
 *            which no quantity can express. It therefore WINS over any
 *            computed value and survives quantity changes until explicitly
 *            cleared by the operator.
 */

// ============================================================================
// STATUS COMPUTATION
// ============================================================================

/**
 * Derives the status from a quantity alone.
 *
 * @param {*} qty
 * @return {string} STATUS_EMPTY | STATUS_LOW | STATUS_GOOD
 */
function statusFromQty_(qty) {
  var value = toNumber_(qty);
  if (value === null || value <= 0) return STATUS_EMPTY;
  if (value < LOW_THRESHOLD) return STATUS_LOW;
  return STATUS_GOOD;
}

/**
 * Resolves the status to store, honouring an existing manual "bad" flag.
 *
 * @param {*} qty the quantity AFTER the movement
 * @param {string} existingStatus the status currently in the cell
 * @return {string}
 */
function resolveStatus_(qty, existingStatus) {
  if (normalizeKeyPart_(existingStatus) === STATUS_BAD) {
    return STATUS_BAD;
  }
  return statusFromQty_(qty);
}

/**
 * True when a status string is a valid value.
 *
 * @param {*} status
 * @return {boolean}
 */
function isValidStatus_(status) {
  return STATUS_VALUES.indexOf(normalizeKeyPart_(status)) !== -1;
}

/**
 * Maps a status to a short human label for dialogs.
 *
 * @param {string} status
 * @return {string}
 */
function statusLabel_(status) {
  switch (normalizeKeyPart_(status)) {
    case STATUS_GOOD: return 'Good';
    case STATUS_LOW: return 'Low';
    case STATUS_EMPTY: return 'Empty';
    case STATUS_BAD: return 'Bad / Rusak';
    default: return status ? String(status) : '-';
  }
}

// ============================================================================
// SORTING
// ============================================================================

/**
 * Returns a new array sorted according to the configured mode.
 *
 * SORT_MODE_SPEC      -> Spesification A-Z, then Lokasi, then Id
 * SORT_MODE_INSERTION -> Id ascending (creation order, since ids are monotonic)
 *
 * WHY INSERTION MODE SORTS BY ID:
 * Ids are issued from a monotonic counter, so ascending Id IS creation order —
 * and unlike "leave the array untouched", it survives rows being reordered by a
 * paste or a manual edit. A deterministic order also means the sheet looks the
 * same to two people opening it at once.
 *
 * Id is used as the final tie-break in both modes so equal names never swap
 * places between runs.
 *
 * @param {Array<Object>} items
 * @param {string=} mode defaults to the stored mode
 * @return {Array<Object>} a NEW array (input is not mutated)
 */
function sortItems_(items, mode) {
  var list = items.slice();
  var sortMode = mode || getSortMode_();

  if (sortMode === SORT_MODE_INSERTION) {
    list.sort(function (a, b) {
      return compareIds_(a.id, b.id);
    });
    return list;
  }

  list.sort(function (a, b) {
    var bySpec = compareText_(a.spesification, b.spesification);
    if (bySpec !== 0) return bySpec;

    var byLokasi = compareText_(a.lokasi, b.lokasi);
    if (byLokasi !== 0) return byLokasi;

    return compareIds_(a.id, b.id);
  });

  return list;
}

/**
 * Compares two ids in numeric order.
 *
 * Ids are stored zero-padded, so a plain string compare would already work — but
 * numeric comparison is used so a row with a non-padded id (typed by hand before
 * this feature existed) still sorts into the right place.
 *
 * @param {*} a
 * @param {*} b
 * @return {number}
 */
function compareIds_(a, b) {
  var left = normalizeId_(a);
  var right = normalizeId_(b);

  if (left === '' && right === '') return 0;
  if (left === '') return 1;   // rows without an id sort last
  if (right === '') return -1;

  return Number(left) - Number(right);
}

/**
 * Locale-independent, numeric-aware text comparison on normalised values.
 *
 * @param {*} a
 * @param {*} b
 * @return {number} negative / 0 / positive
 */
function compareText_(a, b) {
  var left = normalizeKeyPart_(a);
  var right = normalizeKeyPart_(b);

  if (left === right) return 0;
  if (left === '') return -1;
  if (right === '') return 1;

  return left.localeCompare(right, 'id', { numeric: true, sensitivity: 'base' });
}

/**
 * Renumbers column A to 1..N in the current array order.
 * Mutates the item objects in place; the caller then writes them.
 *
 * @param {Array<Object>} items
 * @return {Array<Object>} the same array
 */
function renumberItems_(items) {
  for (var i = 0; i < items.length; i++) {
    items[i].no = String(i + 1);
  }
  return items;
}
