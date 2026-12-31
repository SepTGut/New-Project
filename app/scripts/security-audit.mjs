import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.resolve(__dirname, '..');

const errors = [];
const checks = [];

function recordCheck(name, ok, detail) {
  checks.push({ name, ok, detail });
  if (!ok) {
    errors.push(`${name}: ${detail}`);
  }
}

function collectFiles(dirPath, allowedExts) {
  const results = [];
  if (!existsSync(dirPath)) return results;

  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist' || entry.name === '.git') {
      continue;
    }
    const full = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      results.push(...collectFiles(full, allowedExts));
    } else if (allowedExts.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

// 1. Scan source code produksi di packages/*/src & apps/*/src (S5, S6, S10, S11)
const sourceRoots = [
  path.join(appRoot, 'packages', 'shared', 'src'),
  path.join(appRoot, 'apps', 'api', 'src'),
  path.join(appRoot, 'apps', 'bot', 'src'),
  path.join(appRoot, 'apps', 'web', 'src')
];

const sourceFiles = sourceRoots.flatMap((root) =>
  collectFiles(root, ['.ts', '.js', '.mjs', '.vue'])
);

const forbiddenSourceRules = [
  {
    name: 'No external QR image API (S6)',
    pattern: /qrserver\.com|chart\.googleapis\.com\/chart\?.*qr/i
  },
  {
    name: 'No hardcoded GAS deployment ID (S10)',
    pattern: /script\.google\.com\/macros\/s\/AKfyc[a-zA-Z0-9_-]{15,}/
  },
  {
    name: 'No hardcoded WA operator phone number (S4)',
    pattern: /['"`](?!6281234567890['"`])628\d{7,}['"`]/
  },
  {
    name: 'No hardcoded weak default credentials (S10)',
    pattern: /['"`](admin123|dev-secret|changeme|supersecret)['"`]/i
  },
  {
    name: 'No innerHTML assignment in app source (S5)',
    pattern: /\.innerHTML\s*=/
  }
];

const sourceViolations = [];
for (const file of sourceFiles) {
  const content = readFileSync(file, 'utf8');
  const rel = path.relative(appRoot, file);

  for (const rule of forbiddenSourceRules) {
    if (rule.pattern.test(content)) {
      sourceViolations.push(`${rel} -> ${rule.name}`);
    }
  }

  if (file.endsWith('.vue')) {
    if (/\sv-html\s*=/.test(content)) {
      sourceViolations.push(`${rel} -> Vue v-html dilarang (S5 anti-XSS)`);
    }
    if (/:key=["'](?:index|idx|i)["']/.test(content)) {
      sourceViolations.push(`${rel} -> Vue :key berbasis indeks dilarang (gunakan ID stabil)`);
    }
  }
}

recordCheck(
  'Source code hygiene & anti-XSS scan',
  sourceViolations.length === 0,
  sourceViolations.length === 0
    ? `${sourceFiles.length} file sumber aman`
    : sourceViolations.join('; ')
);

// 2. Pastikan tidak ada berkas rahasia / DB / session WAHA mentah di dalam repo
const forbiddenArtifactViolations = [];
function scanForForbiddenFiles(dirPath) {
  for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') {
      continue;
    }
    const full = path.join(dirPath, entry.name);
    const rel = path.relative(appRoot, full);
    if (entry.isDirectory()) {
      if (entry.name === 'waha_sessions') {
        forbiddenArtifactViolations.push(rel);
        continue;
      }
      scanForForbiddenFiles(full);
    } else {
      const lower = entry.name.toLowerCase();
      if (lower === '.env' || (lower.startsWith('.env.') && lower !== '.env.example' && lower !== '.env.test')) {
        forbiddenArtifactViolations.push(rel);
      }
      if (lower.endsWith('.db') || lower.endsWith('.db-wal') || lower.endsWith('.db-shm') || lower.endsWith('.sqlite')) {
        forbiddenArtifactViolations.push(rel);
      }
    }
  }
}
scanForForbiddenFiles(appRoot);

recordCheck(
  'No secret .env / SQLite DB / WAHA sessions in workspace',
  forbiddenArtifactViolations.length === 0,
  forbiddenArtifactViolations.length === 0
    ? 'Bersih'
    : `Ditemukan berkas sensitif: ${forbiddenArtifactViolations.join(', ')}`
);

// 3. Validasi infra/.env.example (S10)
const envExamplePath = path.join(appRoot, 'infra', '.env.example');
if (!existsSync(envExamplePath)) {
  recordCheck('infra/.env.example exists', false, 'File tidak ada');
} else {
  const envText = readFileSync(envExamplePath, 'utf8');
  const envIssues = [];
  if (/AKfyc[a-zA-Z0-9_-]{15,}/.test(envText)) {
    envIssues.push('Mengandung Deployment ID GAS nyata');
  }
  if (/eyJ[a-zA-Z0-9_-]{20,}/.test(envText)) {
    envIssues.push('Mengandung token JWT/Cloudflared nyata');
  }
  for (const requiredLine of [
    'WHATSAPP_DEFAULT_ENGINE=GOWS',
    'WAHA_DASHBOARD_ENABLED=false',
    'WAHA_SWAGGER_ENABLED=false',
    'WA_ALLOW_GROUPS=false'
  ]) {
    if (!envText.includes(requiredLine)) {
      envIssues.push(`Wajib memuat ${requiredLine}`);
    }
  }
  recordCheck(
    'infra/.env.example hardening',
    envIssues.length === 0,
    envIssues.length === 0 ? 'Placeholder aman & flag GOWS/headless benar' : envIssues.join('; ')
  );
}

// 4. Validasi infra/compose.yaml (S6, S9: 5 service, zero published ports)
const composePath = path.join(appRoot, 'infra', 'compose.yaml');
if (!existsSync(composePath)) {
  recordCheck('infra/compose.yaml exists', false, 'File tidak ada');
} else {
  const composeText = readFileSync(composePath, 'utf8');
  const composeIssues = [];
  for (const svc of ['waha:', 'api:', 'bot:', 'web:', 'cloudflared:']) {
    if (!composeText.includes(svc)) {
      composeIssues.push(`Service ${svc} tidak ditemukan`);
    }
  }
  if (/^\s*ports\s*:/m.test(composeText)) {
    composeIssues.push('Dilarang membuka host ports: pada compose.yaml (gunakan cloudflared outbound tunnel)');
  }
  if (!composeText.includes('WHATSAPP_DEFAULT_ENGINE=GOWS')) {
    composeIssues.push('WAHA wajib memakai engine GOWS');
  }
  if (!composeText.includes('WAHA_DASHBOARD_ENABLED=false') || !composeText.includes('WAHA_SWAGGER_ENABLED=false')) {
    composeIssues.push('Dashboard dan Swagger WAHA wajib dinonaktifkan');
  }
  recordCheck(
    'infra/compose.yaml network isolation & GOWS flags',
    composeIssues.length === 0,
    composeIssues.length === 0 ? '5 service terisolasi, 0 host ports, GOWS headless' : composeIssues.join('; ')
  );
}

// 5. Validasi infra/nginx.conf CSP & headers (S5, S6)
const nginxPath = path.join(appRoot, 'infra', 'nginx.conf');
if (!existsSync(nginxPath)) {
  recordCheck('infra/nginx.conf exists', false, 'File tidak ada');
} else {
  const nginxText = readFileSync(nginxPath, 'utf8');
  const nginxIssues = [];
  for (const required of [
    'server_tokens off;',
    'Content-Security-Policy',
    "script-src 'self'",
    'X-Content-Type-Options',
    'X-Frame-Options',
    'Permissions-Policy'
  ]) {
    if (!nginxText.includes(required)) {
      nginxIssues.push(`Header/direktif '${required}' hilang`);
    }
  }
  if (
    !nginxText.includes("frame-ancestors 'none'") &&
    !nginxText.includes("frame-ancestors 'self' https://web.telegram.org")
  ) {
    nginxIssues.push("frame-ancestors wajib ketat ('none' atau 'self' https://web.telegram.org)");
  }
  if (/unsafe-eval/i.test(nginxText) || /script-src[^;]*\*/.test(nginxText)) {
    nginxIssues.push('CSP terlalu permisif (unsafe-eval atau wildcard *)');
  }
  recordCheck(
    'infra/nginx.conf CSP & security headers',
    nginxIssues.length === 0,
    nginxIssues.length === 0 ? 'CSP ketat & security headers lengkap' : nginxIssues.join('; ')
  );
}

// 6. Validasi Containerfiles non-root
for (const relCf of ['apps/api/Containerfile', 'apps/bot/Containerfile', 'apps/web/Containerfile']) {
  const cfPath = path.join(appRoot, relCf);
  if (!existsSync(cfPath)) {
    recordCheck(`${relCf} exists`, false, 'File tidak ada');
    continue;
  }
  const cfText = readFileSync(cfPath, 'utf8');
  const hasNonRoot = /\bUSER\s+node\b/.test(cfText) || /nginx-unprivileged/.test(cfText);
  const sizeOk = statSync(cfPath).size > 0;
  recordCheck(
    `${relCf} rootless runtime`,
    hasNonRoot && sizeOk,
    hasNonRoot ? 'Menjalankan runtime non-root' : 'Runtime harus non-root (USER node / nginx-unprivileged)'
  );
}

console.log('\n=== Security & Isolation Audit ===');
for (const c of checks) {
  console.log(`${c.ok ? '[PASS]' : '[FAIL]'} ${c.name}: ${c.detail}`);
}

if (errors.length > 0) {
  console.error(`\n[AUDIT GAGAL] ${errors.length} pelanggaran ditemukan.`);
  process.exit(1);
}

console.log(`\n[AUDIT LULUS] Semua ${checks.length} pemeriksaan keamanan terpenuhi.`);
