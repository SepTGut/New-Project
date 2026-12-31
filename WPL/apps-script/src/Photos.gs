/**
 * ============================================================================
 * Photos.gs — Drive upload WITH SHA-256 read-back verification.
 * ============================================================================
 *
 * RULE: a photo is only reported saved after the stored bytes are read back
 * from Drive and their SHA-256 matches what was uploaded.
 *
 * Clickable Drive URLs are written into Laporan columns P & Q, while the
 * SHA-256 digests are recorded in _Audit.
 */

/**
 * Returns the photo folder, creating it on first use.
 * @return {GoogleAppsScript.Drive.Folder}
 */
function getPhotoFolder_() {
  var storedId = getScriptProp_(PROP_PHOTO_FOLDER_ID, '');

  if (storedId) {
    try {
      return DriveApp.getFolderById(storedId);
    } catch (err) {
      console.log('getPhotoFolder_ note: stored folder unusable (' + err.message + ')');
    }
  }

  var existing = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
  if (existing && existing.hasNext()) {
    var reused = existing.next();
    setScriptProp_(PROP_PHOTO_FOLDER_ID, reused.getId());
    return reused;
  }

  var folder;
  try {
    folder = DriveApp.createFolder(PHOTO_FOLDER_NAME);
  } catch (err) {
    throwCoded_('DRIVE_UNAVAILABLE',
      'Tidak dapat mengakses Google Drive untuk menyimpan foto: ' + err.message +
      ' — pastikan izin Drive sudah disetujui lewat menu Setup / Validasi.');
  }

  setScriptProp_(PROP_PHOTO_FOLDER_ID, folder.getId());
  return folder;
}

/**
 * Strips a data-URL prefix and decodes base64 to bytes.
 * @param {string} dataUrl
 * @return {{bytes: GoogleAppsScript.Byte[], mime: string}}
 */
function decodeBase64Image_(dataUrl) {
  var s = String(dataUrl || '');
  if (!s) {
    throwCoded_('PHOTO_EMPTY', 'Data foto kosong.');
  }

  var mime = 'image/jpeg';
  var m = s.match(/^data:([^;]+);base64,(.*)$/);
  var b64 = m ? m[2] : s;
  if (m) mime = m[1];

  b64 = b64.replace(/\s/g, '');
  if (!b64) {
    throwCoded_('PHOTO_EMPTY', 'Data foto kosong setelah dibersihkan.');
  }

  var bytes;
  try {
    bytes = Utilities.base64Decode(b64);
  } catch (err) {
    throwCoded_('PHOTO_DECODE_FAILED', 'Data foto tidak valid (base64 rusak).');
  }

  if (!bytes || bytes.length === 0) {
    throwCoded_('PHOTO_EMPTY', 'Foto terdekode menjadi 0 byte.');
  }
  if (bytes.length > PHOTO_MAX_BYTES * 3) {
    throwCoded_('PHOTO_TOO_LARGE',
      'Foto terlalu besar. Kompres dulu di browser (target < ' +
      Math.round(PHOTO_MAX_BYTES / 1024) + ' KB).');
  }

  return { bytes: bytes, mime: mime };
}

/**
 * Saves one photo to Drive and VERIFIES it by reading the bytes back.
 *
 * @param {string} dataUrl base64 data URL
 * @param {string} fileName
 * @return {{fileId: string, url: string, sha256: string, bytes: number, shareWarning: string}}
 */
function savePhotoVerified_(dataUrl, fileName) {
  var decoded = decodeBase64Image_(dataUrl);
  var bytes = decoded.bytes;
  var expectedSha = sha256HexBytes_(bytes);

  var folder = getPhotoFolder_();
  var blob;
  try {
    blob = Utilities.newBlob(bytes, decoded.mime, fileName);
  } catch (err) {
    throwCoded_('PHOTO_BLOB_FAILED', 'Gagal menyiapkan berkas foto: ' + err.message);
  }

  var file;
  try {
    file = folder.createFile(blob);
  } catch (err) {
    throwCoded_('PHOTO_UPLOAD_FAILED', 'Gagal mengunggah foto ke Drive: ' + err.message);
  }

  var actualSha = '';
  try {
    var stored = DriveApp.getFileById(file.getId()).getBlob().getBytes();
    actualSha = sha256HexBytes_(stored);
  } catch (err) {
    throwCoded_('PHOTO_VERIFY_FAILED',
      'Foto terunggah tetapi tidak dapat dibaca ulang untuk verifikasi: ' + err.message);
  }

  if (actualSha !== expectedSha) {
    try { file.setTrashed(true); } catch (ignored) {}
    throwCoded_('PHOTO_HASH_MISMATCH',
      'Verifikasi foto gagal: hash tidak cocok. Foto dibatalkan, silakan ulangi.');
  }

  var shareWarning = '';
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    shareWarning = 'Foto tersimpan, namun sharing link publik dibatasi kebijakan Drive (' + err.message + ').';
  }

  var fileUrl = (file.getUrl && file.getUrl()) ||
    ('https://drive.google.com/file/d/' + file.getId() + '/view');

  return {
    fileId: file.getId(),
    url: fileUrl,
    sha256: actualSha,
    bytes: bytes.length,
    shareWarning: shareWarning
  };
}

/**
 * Saves an optional photo. Supports either a base64 data URL (upload + verify)
 * or an existing http/https URL (e.g. forwarded by wabot later).
 *
 * @param {string} input
 * @param {string} fileName
 * @return {{fileId: string, url: string, sha256: string, bytes: number, shareWarning: string}}
 */
function savePhotoOptional_(input, fileName) {
  var s = collapseWhitespace_(input);
  if (!s || s === '-') {
    return { fileId: '', url: '', sha256: '', bytes: 0, shareWarning: '' };
  }
  if (/^https?:\/\//i.test(s)) {
    return { fileId: '', url: s, sha256: '', bytes: 0, shareWarning: '' };
  }
  return savePhotoVerified_(input, fileName);
}

/**
 * Describes the photo folder for setup & health reports.
 * @return {{ok: boolean, id: string, name: string, url: string, error: string}}
 */
function describePhotoFolder_() {
  try {
    var folder = getPhotoFolder_();
    return {
      ok: true,
      id: folder.getId(),
      name: folder.getName(),
      url: folder.getUrl(),
      error: ''
    };
  } catch (err) {
    return { ok: false, id: '', name: '', url: '', error: err.message };
  }
}
