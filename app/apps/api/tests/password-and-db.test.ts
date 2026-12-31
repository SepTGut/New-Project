import { describe, expect, it } from 'vitest';
import { parseSeedAdminCliArgs, runCli, seedAdminUser } from '../src/cli/seedAdmin.js';
import { listAuditEvents } from '../src/db/repositories/auditRepo.js';
import { findUserByUsername } from '../src/db/repositories/userRepo.js';
import { checkDatabaseHealth, openDatabase } from '../src/db/sqlite.js';
import { hashPassword, verifyPassword } from '../src/modules/auth/password.js';

describe('Argon2id passwords, SQLite migrations & admin seeder', () => {
  it('hashes with Argon2id PHC format and rejects wrong or plaintext passwords (S6)', async () => {
    const hash = await hashPassword('SuperSecretPass123!');
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=\d+,t=\d+,p=\d+\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);

    expect(await verifyPassword('SuperSecretPass123!', hash)).toBe(true);
    expect(await verifyPassword('WrongPassword', hash)).toBe(false);
    expect(await verifyPassword('plaintext', 'plaintext')).toBe(false);
    expect(await verifyPassword('', hash)).toBe(false);
  });

  it('runs SQLite migrations idempotently and enables foreign keys', () => {
    const db = openDatabase(':memory:');
    try {
      expect(checkDatabaseHealth(db)).toBe(true);

      const fkRow = db.prepare('PRAGMA foreign_keys').get() as { foreign_keys?: number };
      expect(fkRow.foreign_keys).toBe(1);

      const tables = db
        .prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
        .all() as Array<{ name: string }>;
      const tableNames = tables.map((t) => t.name);
      expect(tableNames).toEqual(
        expect.arrayContaining([
          'users',
          'refresh_tokens',
          'phone_bindings',
          'lid_mappings',
          'wizard_sessions',
          'idempotency_cache',
          'read_cache',
          'audit_events',
          'schema_migrations'
        ])
      );
    } finally {
      db.close();
    }
  });

  it('seeds and updates an admin user via seedAdminUser without hardcoded passwords (S1)', async () => {
    const db = openDatabase(':memory:');
    try {
      await expect(
        seedAdminUser(db, { username: 'ad', password: 'long-enough-password' })
      ).rejects.toThrow();
      await expect(
        seedAdminUser(db, { username: 'admin', password: 'short' })
      ).rejects.toThrow();

      const first = await seedAdminUser(db, {
        username: 'AdminUtama',
        password: 'InitialPassword#2026',
        displayName: 'Admin PKL'
      });
      expect(first.created).toBe(true);
      expect(first.user.username).toBe('adminutama');
      expect(first.user.role).toBe('admin');

      const dbUser = findUserByUsername(db, 'adminutama');
      expect(dbUser).not.toBeNull();
      expect(await verifyPassword('InitialPassword#2026', dbUser!.passwordHash)).toBe(true);

      const updated = await seedAdminUser(db, {
        username: 'adminutama',
        password: 'RotatedPassword#2026',
        displayName: 'Admin Utama'
      });
      expect(updated.created).toBe(false);
      expect(updated.user.displayName).toBe('Admin Utama');

      const audits = listAuditEvents(db, 10);
      expect(audits.some((a) => a.action === 'cli.seed_admin.create' && a.channel === 'cli')).toBe(
        true
      );
      expect(audits.some((a) => a.action === 'cli.seed_admin.update' && a.channel === 'cli')).toBe(
        true
      );
    } finally {
      db.close();
    }
  });

  it('parses CLI flags (--username/--password/--name and --flag=value) and rejects empty non-TTY args', async () => {
    expect(
      parseSeedAdminCliArgs([
        '--username',
        'admin',
        '--password',
        'Pass123456!',
        '--name',
        'Admin Utama'
      ])
    ).toEqual({
      username: 'admin',
      password: 'Pass123456!',
      displayName: 'Admin Utama'
    });

    expect(
      parseSeedAdminCliArgs(['--username=admin2', '--display-name=Op', '--password=SecretPass#1'])
    ).toEqual({
      username: 'admin2',
      displayName: 'Op',
      password: 'SecretPass#1'
    });

    if (!process.stdin.isTTY) {
      const prevUser = process.env.SEED_ADMIN_USER;
      const prevPass = process.env.SEED_ADMIN_PASS;
      delete process.env.SEED_ADMIN_USER;
      delete process.env.SEED_ADMIN_PASS;
      try {
        await expect(runCli([])).rejects.toThrow(/non-interaktif/i);
      } finally {
        if (prevUser !== undefined) process.env.SEED_ADMIN_USER = prevUser;
        if (prevPass !== undefined) process.env.SEED_ADMIN_PASS = prevPass;
      }
    }
  });
});
