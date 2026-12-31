import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

// Core secret salt (must match _SYSTEM_SEAL._M_SEED in src/About.gs)
const SALT_META_RAW = 'SG_SMKN1MADIUN_TITL_2026_AUTHOR_INTEGRITY_SALT_V8';

const author = 'Setyo Guntur Samudro';
const institution = 'SMK Negeri 1 Madiun';
const faculty = 'T.I.T.L (Teknik Instalasi Tenaga Listrik)';
const appName = 'Work Progress Log (WPL)';
const year = '2026';

function normalizeText(str) {
  return String(str || '').trim().replace(/\s+/g, ' ');
}

const metaPayload = `${SALT_META_RAW}::${normalizeText(author)}|${normalizeText(institution)}|${normalizeText(faculty)}|${normalizeText(appName)}|${normalizeText(year)}::${SALT_META_RAW}`;
const metaHash = crypto.createHash('sha256').update(metaPayload, 'utf8').digest('hex');

console.log('=== DETERMINISTIC DIGITAL SEALS ===');
console.log('META SEAL:', metaHash);

const aboutGsPath = path.join(rootDir, 'src', 'About.gs');
let aboutGsContent = fs.readFileSync(aboutGsPath, 'utf8');

aboutGsContent = aboutGsContent.replace(
  /EXPECTED_META_SEAL:\s*['"][^'"]*['"]/,
  `EXPECTED_META_SEAL: '${metaHash}'`
);

fs.writeFileSync(aboutGsPath, aboutGsContent, 'utf8');
console.log('✓ Synchronized src/About.gs with deterministic digital seal.');
