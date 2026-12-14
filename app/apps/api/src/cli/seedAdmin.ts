import path from 'node:path';
import readline from 'node:readline/promises';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { recordAuditEvent } from '../db/repositories/auditRepo.js';
import {
  PublicUserRecord,
  createUser,
  findUserByUsername,
  revokeAllUserRefreshTokens,
  toPublicUser,
  updateUser
} from '../db/repositories/userRepo.js';
import { openDatabase } from '../db/sqlite.js';
import { hashPassword } from '../modules/auth/password.js';

export interface SeedAdminInput {
  username: string;
  password: string;
  displayName?: string | undefined;
}

/**
 * Creates or updates an active admin user using Argon2id password hashing.
 * Contains zero hardcoded default passwords (BLUEPRINT.md S1).
 */
export async function seedAdminUser(
  db: DatabaseSync,
  input: SeedAdminInput
): Promise<{ created: boolean; user: PublicUserRecord }> {
  const cleanUsername = input.username.trim().toLowerCase();
  if (cleanUsername.length < 3 || !/^[a-z0-9_.-]+$/.test(cleanUsername)) {
    throw new Error(
      'Username admin minimal 3 karakter dan hanya boleh huruf, angka, titik, underscore, atau strip.'
    );
  }
  if (typeof input.password !== 'string' || input.password.length < 10) {
    throw new Error('Password admin minimal 10 karakter.');
  }

  const displayName = (input.displayName ?? '').trim() || cleanUsername;
  const passwordHash = await hashPassword(input.password);
  const existing = findUserByUsername(db, cleanUsername);

  if (existing) {
    const updated = updateUser(db, existing.id, {
      displayName,
      passwordHash,
      role: 'admin',
      allowOpname: true,
      allowWpl: true,
      active: true
    });
    revokeAllUserRefreshTokens(db, existing.id);
    recordAuditEvent(db, {
      actor: cleanUsername,
      channel: 'cli',
      action: 'cli.seed_admin.update',
      target: cleanUsername,
      ok: true
    });
    return { created: false, user: toPublicUser(updated!) };
  }

  const created = createUser(db, {
    username: cleanUsername,
    displayName,
    passwordHash,
    role: 'admin',
    allowOpname: true,
    allowWpl: true,
    isSharedKiosk: false,
    active: true
  });

  recordAuditEvent(db, {
    actor: cleanUsername,
    channel: 'cli',
    action: 'cli.seed_admin.create',
    target: cleanUsername,
    ok: true
  });

  return { created: true, user: toPublicUser(created) };
}

export function parseSeedAdminCliArgs(argv: string[]): Partial<SeedAdminInput> {
  const parsed: Partial<SeedAdminInput> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (!token || !token.startsWith('--')) continue;

    const eqIdx = token.indexOf('=');
    const flag = eqIdx >= 0 ? token.slice(0, eqIdx) : token;
    const value = eqIdx >= 0 ? token.slice(eqIdx + 1) : argv[i + 1];
    const hasInlineValue = eqIdx >= 0;

    if (value === undefined) continue;
    if (!hasInlineValue && value.startsWith('--')) continue;

    if (flag === '--username') {
      parsed.username = value;
    } else if (flag === '--password') {
      parsed.password = value;
    } else if (flag === '--name' || flag === '--display-name') {
      parsed.displayName = value;
    } else {
      continue;
    }

    if (!hasInlineValue) {
      i += 1;
    }
  }
  return parsed;
}

export async function runCli(argv: string[] = process.argv.slice(2)): Promise<void> {
  const sqlitePath = process.env.SQLITE_PATH?.trim() || './data/app.db';
  const cliArgs = parseSeedAdminCliArgs(argv);
  let username = (cliArgs.username ?? process.env.SEED_ADMIN_USER ?? '').trim();
  let displayName = (cliArgs.displayName ?? process.env.SEED_ADMIN_NAME ?? '').trim();
  let password = cliArgs.password ?? process.env.SEED_ADMIN_PASS ?? '';

  if (!username || !password) {
    if (!process.stdin.isTTY) {
      throw new Error(
        'Mode non-interaktif membutuhkan SEED_ADMIN_USER & SEED_ADMIN_PASS atau flag --username & --password (atau jalankan dengan TTY -it).'
      );
    }

    const rl = readline.createInterface({
      input: process.stdin,
      output: process.stdout
    });
    try {
      if (!username) {
        username = (await rl.question('Admin username (min 3 chars): ')).trim();
      }
      if (!displayName) {
        displayName = (await rl.question('Admin display name (optional): ')).trim();
      }
      if (!password) {
        password = await rl.question('Admin password (min 10 chars): ');
      }
    } finally {
      rl.close();
    }
  }

  const db = openDatabase(sqlitePath);
  try {
    const res = await seedAdminUser(db, {
      username,
      password,
      displayName
    });
    console.log(
      `[seed-admin] ${res.created ? 'Created' : 'Updated'} admin user "${res.user.username}" (id=${res.user.id}) in ${sqlitePath}`
    );
  } finally {
    db.close();
  }
}

const isEntrypoint =
  Boolean(process.argv[1]) &&
  path.resolve(process.argv[1]!) === path.resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  runCli().catch((err) => {
    console.error('[seed-admin] Failed:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
