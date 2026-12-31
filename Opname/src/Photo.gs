/**
 * ============================================================================
 * PHOTO.gs — Drive folder resolution and image upload.
 * ============================================================================
 *
 * The dialog compresses the image client-side, then sends base64. This module
 * validates it, writes it into a Drive folder, shares it for viewing, and
 * returns a URL that renders as a clickable link inside the Foto cell.
 *
 * SCOPE NOTE: this project declares "drive.file", which grants access only to
 * files and folders THIS script creates or that you explicitly hand it. That is
 * the narrowest scope that can still upload, and it is why the folder is
 * created by the script rather than opened by id from an arbitrary URL.
 */

// ============================================================================
// FOLDER RESOLUTION
// ============================================================================

/**
 * Returns the photo folder, creating it on first use.
 *
 * Resolution order:
 *   1. Script Property PHOTO_FOLDER_ID, if it still resolves
 *   2. a folder named PHOTO_FOLDER_NAME in the deploying account's My Drive
 *   3. a newly created folder
 *
 * The id is cached in Script Properties so steps 2-3 happen once.
 *
 * @return {GoogleAppsScript.Drive.Folder}
 */
function getPhotoFolder_() {
  var storedId = getScriptProp_(PROP_PHOTO_FOLDER_ID, '');

  if (storedId) {
    try {
      return DriveApp.getFolderById(storedId);
    } catch (err) {
      // Folder was deleted or access was revoked — fall through and recreate.
      console.log('getPhotoFolder_ note: stored folder unusable (' + err.message + ')');
    }
  }

  var folder;
  try {
    var existing = DriveApp.getFoldersByName(PHOTO_FOLDER_NAME);
    folder = existing.hasNext() ? existing.next() : DriveApp.createFolder(PHOTO_FOLDER_NAME);
  } catch (err) {
    throwCoded_('DRIVE_UNAVAILABLE',
      'Tidak dapat mengakses Google Drive untuk menyimpan foto: ' + err.message);
  }

  setScriptProp_(PROP_PHOTO_FOLDER_ID, folder.getId());
  return folder;
}

/**
 * Describes the current photo folder for the setup report.
 *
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

// ============================================================================
// UPLOAD
// ============================================================================

/**
 * Strips a data-URL prefix from a base64 payload.
 *
 * @param {*} raw
 * @return {{data: string, mime: string}}
 */
function splitDataUrl_(raw) {
  var text = String(raw === null || raw === undefined ? '' : raw).trim();
  var match = text.match(/^data:([^;,]+)?;base64,(.*)$/is);
  if (match) {
    return { data: match[2], mime: (match[1] || '').trim() };
  }
  return { data: text, mime: '' };
}

/**
 * Validates the incoming base64 payload before spending an upload.
 *
 * @param {*} payload
 * @param {string=} declaredMime
 * @return {{ok: boolean, data: string, mime: string, error: string}}
 */
function validatePhotoPayload_(payload, declaredMime) {
  var split = splitDataUrl_(payload);
  var data = split.data;

  if (data === '') {
    return { ok: false, data: '', mime: '', error: 'Foto kosong.' };
  }

  if (data.length > PHOTO_MAX_BASE64_BYTES) {
    var mb = (PHOTO_MAX_BASE64_BYTES / 1000000).toFixed(1);
    return {
      ok: false, data: '', mime: '',
      error: 'Ukuran foto melebihi batas ' + mb + ' MB. Kompres dulu.'
    };
  }

  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(data)) {
    return { ok: false, data: '', mime: '', error: 'Data foto bukan base64 yang valid.' };
  }

  var mime = (split.mime || collapseWhitespace_(declaredMime) || 'image/jpeg').toLowerCase();
  if (mime === 'image/jpg') mime = 'image/jpeg';

  if (PHOTO_ALLOWED_MIMES.indexOf(mime) === -1) {
    return {
      ok: false, data: '', mime: '',
      error: 'Tipe gambar tidak didukung: ' + mime +
        '. Gunakan ' + PHOTO_ALLOWED_MIMES.join(', ') + '.'
    };
  }

  return { ok: true, data: data, mime: mime, error: '' };
}

/**
 * Builds a safe, sortable filename.
 *
 * @param {string} itemName
 * @param {string} mime
 * @return {string}
 */
function buildPhotoFileName_(itemName, mime) {
  var extension = 'jpg';
  if (mime === 'image/png') extension = 'png';
  else if (mime === 'image/webp') extension = 'webp';

  var slug = normalizeKeyPart_(itemName)
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .substring(0, 40);

  if (slug === '') slug = 'item';

  return nowFileStamp_() + '_' + slug + '.' + extension;
}

/**
 * Uploads a base64 image to the photo folder and makes it viewable by link.
 *
 * IMPORTANT BEHAVIOUR: a sharing failure does NOT abort the movement. The file
 * is still created and its URL is still returned, with a warning attached. A
 * stock count must never be lost because a Drive policy blocked a permission
 * change — that is the same class of bug as BLUEPRINT B6 (failure reported as
 * success) inverted into "success reported as failure".
 *
 * @param {*} payload base64 or data-URL
 * @param {string} itemName used in the filename
 * @param {string=} declaredMime
 * @return {{ok: boolean, url: string, fileId: string, warning: string, error: string}}
 */
function uploadPhoto_(payload, itemName, declaredMime) {
  var checked = validatePhotoPayload_(payload, declaredMime);
  if (!checked.ok) {
    return { ok: false, url: '', fileId: '', warning: '', error: checked.error };
  }

  var blob;
  try {
    blob = Utilities.newBlob(
      Utilities.base64Decode(checked.data),
      checked.mime,
      buildPhotoFileName_(itemName, checked.mime)
    );
  } catch (err) {
    return { ok: false, url: '', fileId: '', warning: '', error: 'Gagal membaca data foto: ' + err.message };
  }

  var file;
  try {
    file = getPhotoFolder_().createFile(blob);
  } catch (err) {
    return { ok: false, url: '', fileId: '', warning: '', error: 'Gagal mengunggah foto ke Drive: ' + err.message };
  }

  var warning = '';
  try {
    file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
  } catch (err) {
    warning = 'Foto tersimpan, tetapi izin "siapa saja dengan link" ditolak kebijakan Drive. ' +
      'Foto hanya bisa dibuka oleh pemilik folder.';
  }

  return {
    ok: true,
    url: file.getUrl(),
    fileId: file.getId(),
    warning: warning,
    error: ''
  };
}

/**
 * Resolves the Foto cell value for a transaction.
 *
 * Three cases:
 *   - a new photo was uploaded   -> use the new URL
 *   - no photo but one was kept  -> reuse the existing cell value
 *   - neither                    -> empty string
 *
 * @param {*} payload base64 payload (may be empty)
 * @param {string} existingUrl the item's current Foto value
 * @param {string} itemName
 * @param {string=} declaredMime
 * @return {{ok: boolean, url: string, warning: string, error: string, uploaded: boolean}}
 */
function resolvePhotoForTransaction_(payload, existingUrl, itemName, declaredMime) {
  var hasPayload = collapseWhitespace_(payload) !== '';

  if (!hasPayload) {
    return {
      ok: true,
      url: collapseWhitespace_(existingUrl),
      warning: '',
      error: '',
      uploaded: false
    };
  }

  var result = uploadPhoto_(payload, itemName, declaredMime);
  if (!result.ok) {
    return {
      ok: false,
      url: collapseWhitespace_(existingUrl),
      warning: '',
      error: result.error,
      uploaded: false
    };
  }

  return {
    ok: true,
    url: result.url,
    warning: result.warning,
    error: '',
    uploaded: true
  };
}
