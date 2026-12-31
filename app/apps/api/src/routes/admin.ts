import { DatabaseSync } from 'node:sqlite';
import {
  ApiEnv,
  OpnameGasClient,
  TELEGRAM_BOT_TOKEN_PATTERN,
  WplGasClient,
  appRoleSchema,
  operatorBindingSchema
} from '@app/shared';
import { FastifyPluginAsync } from 'fastify';
import { z } from 'zod';
import { listAuditEvents, recordAuditEvent } from '../db/repositories/auditRepo.js';
import {
  deletePhoneBinding,
  findLidMapping,
  listPendingLids,
  listPhoneBindings,
  normalizePhoneDigits,
  updatePhoneBinding,
  upsertLidMapping,
  upsertPhoneBinding
} from '../db/repositories/bindingRepo.js';
import {
  deletePendingTelegramUser,
  deleteTelegramBinding,
  findPendingTelegramUser,
  listPendingTelegramUsers,
  listTelegramBindings,
  normalizeTelegramUserId,
  updateTelegramBinding,
  upsertTelegramBinding
} from '../db/repositories/telegramBindingRepo.js';
import {
  clearStoredTelegramConfig,
  resolveEffectiveTelegramConfig,
  saveStoredTelegramConfig
} from '../db/repositories/telegramConfigRepo.js';
import {
  createUser,
  findUserById,
  findUserByUsername,
  listUsers,
  revokeAllUserRefreshTokens,
  toPublicUser,
  updateUser
} from '../db/repositories/userRepo.js';
import { checkDatabaseHealth } from '../db/sqlite.js';
import { AuthGuards } from '../modules/auth/middleware.js';
import { hashPassword } from '../modules/auth/password.js';
import {
  HttpTelegramAdminClient,
  TelegramAdminClient
} from '../modules/bot-bridge/telegramAdminClient.js';
import {
  getEnvTelegramDefaults,
  resolveTelegramStatus
} from '../modules/bot-bridge/telegramStatusHelper.js';
import { WahaClient, WahaHttpError } from '../modules/bot-bridge/wahaClient.js';
import { errEnvelope, okEnvelope } from '../modules/envelope.js';
import { executeWplMasterSync, masterSyncBodySchema } from './wpl.js';

export interface AdminRouteDeps {
  db: DatabaseSync;
  env?: ApiEnv | undefined;
  opnameClient: OpnameGasClient;
  wplClient: WplGasClient;
  wahaClient: WahaClient;
  waEnabled?: boolean | undefined;
  telegramClient?: TelegramAdminClient | undefined;
  telegramFetchImpl?: typeof fetch | undefined;
  botReloadFetchImpl?: typeof fetch | undefined;
  guards: AuthGuards;
}

const createUserBodySchema = z.object({
  username: z.string().trim().min(3, 'Username minimal 3 karakter.').max(40),
  displayName: z.string().trim().min(1, 'Nama tampil wajib diisi.').max(80),
  password: z.string().min(8, 'Password minimal 8 karakter.').max(128),
  role: appRoleSchema,
  allowOpname: z.boolean().default(true),
  allowWpl: z.boolean().default(true),
  isSharedKiosk: z.boolean().optional(),
  active: z.boolean().optional()
});

const patchUserBodySchema = z.object({
  displayName: z.string().trim().min(1).max(80).optional(),
  password: z.string().min(8).max(128).optional(),
  role: appRoleSchema.optional(),
  allowOpname: z.boolean().optional(),
  allowWpl: z.boolean().optional(),
  isSharedKiosk: z.boolean().optional(),
  active: z.boolean().optional()
});

const phoneBindingBodySchema = z.object({
  phoneE164: z.string().trim().min(8).max(20),
  operatorName: z.string().trim().min(1).max(80),
  role: appRoleSchema,
  allowOpname: z.boolean().default(false),
  allowWpl: z.boolean().default(true),
  active: z.boolean().default(true)
});

const patchPhoneBindingBodySchema = z.object({
  operatorName: z.string().trim().min(1).max(80).optional(),
  role: appRoleSchema.optional(),
  allowOpname: z.boolean().optional(),
  allowWpl: z.boolean().optional(),
  active: z.boolean().optional()
});

const linkLidBodySchema = z.object({
  phoneE164: z.string().trim().min(8).max(20)
});

const pairingCodeBodySchema = z.object({
  phoneNumber: z.string().trim().min(8, 'Nomor WA wajib diisi.').max(20)
});

const telegramBindingBodySchema = z.object({
  telegramUserId: z.string().trim().min(4, 'Telegram User ID wajib diisi.').max(24),
  username: z.string().trim().max(64).nullable().optional(),
  displayName: z.string().trim().max(120).nullable().optional(),
  operatorName: z.string().trim().min(1, 'Nama operator wajib diisi.').max(80),
  role: appRoleSchema,
  allowOpname: z.boolean().default(false),
  allowWpl: z.boolean().default(true),
  active: z.boolean().default(true)
});

const patchTelegramBindingBodySchema = z.object({
  operatorName: z.string().trim().min(1).max(80).optional(),
  role: appRoleSchema.optional(),
  allowOpname: z.boolean().optional(),
  allowWpl: z.boolean().optional(),
  active: z.boolean().optional()
});

const approvePendingTelegramSchema = z.object({
  operatorName: z.string().trim().min(1).max(80).optional(),
  role: appRoleSchema.default('teknisi'),
  allowOpname: z.boolean().default(false),
  allowWpl: z.boolean().default(true)
});

const putTelegramConfigBodySchema = z.object({
  enabled: z.boolean(),
  botToken: z.string().trim().max(256).optional(),
  allowGroups: z.boolean().optional(),
  miniAppUrl: z.string().trim().max(512).optional()
});

function parseMiniAppHttpsUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!trimmed || /<[^>]+>/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return trimmed;
  } catch {
    return null;
  }
}

async function resolveStatus(deps: AdminRouteDeps) {
  return resolveTelegramStatus({
    db: deps.db,
    env: deps.env,
    telegramClient: deps.telegramClient,
    telegramFetchImpl: deps.telegramFetchImpl
  });
}

async function notifyBotTelegramReload(
  deps: AdminRouteDeps
): Promise<{ botReloaded: boolean; botReloadError?: string | undefined }> {
  const botBaseUrl = deps.env?.BOT_INTERNAL_URL?.trim();
  const internalSecret = deps.env?.INTERNAL_BOT_SECRET?.trim();
  if (!botBaseUrl || !internalSecret) {
    return { botReloaded: false, botReloadError: 'BOT_INTERNAL_URL tidak terkonfigurasi.' };
  }

  const fetchImpl = deps.botReloadFetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') {
    return { botReloaded: false, botReloadError: 'Fetch client tidak tersedia.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5_000);
  try {
    const res = await fetchImpl(`${botBaseUrl.replace(/\/+$/, '')}/internal/telegram/reload`, {
      method: 'POST',
      headers: {
        'X-Internal-Bot-Secret': internalSecret
      },
      signal: controller.signal
    });
    if (!res.ok) {
      return {
        botReloaded: false,
        botReloadError: `Bot reload gagal (HTTP ${res.status}).`
      };
    }
    return { botReloaded: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      botReloaded: false,
      botReloadError: `Gagal menghubungi bot worker: ${msg}`
    };
  } finally {
    clearTimeout(timer);
  }
}

function handleWahaFailure(err: unknown, requestId: string) {
  if (err instanceof WahaHttpError) {
    return {
      status: err.statusCode >= 500 ? 502 : 503,
      envelope: errEnvelope('OFFLINE', err.message, requestId)
    };
  }
  const detail = err instanceof Error ? err.message : String(err);
  return {
    status: 503,
    envelope: errEnvelope('OFFLINE', `Layanan WAHA tidak dapat dihubungi: ${detail}`, requestId)
  };
}

export function createAdminRoutes(deps: AdminRouteDeps): FastifyPluginAsync {
  const adminOnly = [deps.guards.requireAuth, deps.guards.requireRole('admin')];

  return async (app) => {
    // ── Users ─────────────────────────────────────────────────────────────────
    app.get('/api/admin/users', { preHandler: adminOnly }, async (request, reply) => {
      return reply.code(200).send(okEnvelope(listUsers(deps.db), request.id));
    });

    app.post('/api/admin/users', { preHandler: adminOnly }, async (request, reply) => {
      const parsed = createUserBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              parsed.error.issues[0]?.message ?? 'Data pengguna tidak valid.',
              request.id
            )
          );
      }

      const existing = findUserByUsername(deps.db, parsed.data.username);
      if (existing) {
        return reply
          .code(409)
          .send(errEnvelope('VALIDATION', 'Username sudah terdaftar.', request.id));
      }

      const passwordHash = await hashPassword(parsed.data.password);
      const created = createUser(deps.db, {
        username: parsed.data.username,
        displayName: parsed.data.displayName,
        passwordHash,
        role: parsed.data.role,
        allowOpname: parsed.data.allowOpname,
        allowWpl: parsed.data.allowWpl,
        isSharedKiosk: parsed.data.isSharedKiosk,
        active: parsed.data.active
      });

      recordAuditEvent(deps.db, {
        actor: request.authUser!.username,
        channel: 'web',
        action: 'admin.user.create',
        target: created.username,
        ok: true,
        detail: { role: created.role }
      });

      return reply.code(201).send(okEnvelope(toPublicUser(created), request.id));
    });

    app.patch<{ Params: { id: string } }>(
      '/api/admin/users/:id',
      { preHandler: adminOnly },
      async (request, reply) => {
        const userId = Number(request.params.id);
        if (!Number.isInteger(userId) || userId <= 0) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'ID user tidak valid.', request.id));
        }

        const parsed = patchUserBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Patch user tidak valid.',
                request.id
              )
            );
        }

        const existing = findUserById(deps.db, userId);
        if (!existing) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Pengguna tidak ditemukan.', request.id));
        }

        const passwordHash =
          parsed.data.password !== undefined
            ? await hashPassword(parsed.data.password)
            : undefined;

        const updated = updateUser(deps.db, userId, {
          displayName: parsed.data.displayName,
          passwordHash,
          role: parsed.data.role,
          allowOpname: parsed.data.allowOpname,
          allowWpl: parsed.data.allowWpl,
          isSharedKiosk: parsed.data.isSharedKiosk,
          active: parsed.data.active
        });

        if (
          parsed.data.password !== undefined ||
          parsed.data.role !== undefined ||
          parsed.data.active === false
        ) {
          revokeAllUserRefreshTokens(deps.db, userId);
        }

        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.user.update',
          target: existing.username,
          ok: true
        });

        return reply.code(200).send(okEnvelope(toPublicUser(updated!), request.id));
      }
    );

    // ── Phone Bindings ────────────────────────────────────────────────────────
    app.get('/api/admin/phone-bindings', { preHandler: adminOnly }, async (request, reply) => {
      return reply.code(200).send(okEnvelope(listPhoneBindings(deps.db), request.id));
    });

    app.post('/api/admin/phone-bindings', { preHandler: adminOnly }, async (request, reply) => {
      const parsed = phoneBindingBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              parsed.error.issues[0]?.message ?? 'Data binding nomor WA tidak valid.',
              request.id
            )
          );
      }

      const normalizedPhone = normalizePhoneDigits(parsed.data.phoneE164);
      const checked = operatorBindingSchema.safeParse({
        phoneE164: normalizedPhone,
        operatorName: parsed.data.operatorName,
        role: parsed.data.role,
        allowOpname: parsed.data.allowOpname,
        allowWpl: parsed.data.allowWpl,
        active: parsed.data.active
      });

      if (!checked.success) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              checked.error.issues[0]?.message ?? 'Format nomor WA tidak valid.',
              request.id
            )
          );
      }

      const saved = upsertPhoneBinding(deps.db, {
        ...checked.data,
        boundBy: request.authUser!.username
      });

      recordAuditEvent(deps.db, {
        actor: request.authUser!.username,
        channel: 'web',
        action: 'admin.phone_binding.upsert',
        target: saved.phoneE164,
        ok: true,
        detail: {
          operatorName: saved.operatorName,
          role: saved.role,
          allowOpname: saved.allowOpname,
          allowWpl: saved.allowWpl,
          active: saved.active
        }
      });

      return reply.code(200).send(okEnvelope(saved, request.id));
    });

    app.patch<{ Params: { phoneE164: string } }>(
      '/api/admin/phone-bindings/:phoneE164',
      { preHandler: adminOnly },
      async (request, reply) => {
        const parsed = patchPhoneBindingBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Patch binding nomor tidak valid.',
                request.id
              )
            );
        }

        const updated = updatePhoneBinding(deps.db, request.params.phoneE164, {
          operatorName: parsed.data.operatorName,
          role: parsed.data.role,
          allowOpname: parsed.data.allowOpname,
          allowWpl: parsed.data.allowWpl,
          active: parsed.data.active,
          boundBy: request.authUser!.username
        });

        if (!updated) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Binding nomor WA tidak ditemukan.', request.id));
        }

        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.phone_binding.update',
          target: updated.phoneE164,
          ok: true
        });

        return reply.code(200).send(okEnvelope(updated, request.id));
      }
    );

    app.delete<{ Params: { phoneE164: string } }>(
      '/api/admin/phone-bindings/:phoneE164',
      { preHandler: adminOnly },
      async (request, reply) => {
        const cleanPhone = normalizePhoneDigits(request.params.phoneE164);
        const deleted = deletePhoneBinding(deps.db, cleanPhone);
        if (!deleted) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Binding nomor WA tidak ditemukan.', request.id));
        }

        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.phone_binding.delete',
          target: cleanPhone,
          ok: true
        });

        return reply.code(200).send(okEnvelope({ deleted: true, phoneE164: cleanPhone }, request.id));
      }
    );

    // ── Pending LIDs ──────────────────────────────────────────────────────────
    app.get('/api/admin/lids/pending', { preHandler: adminOnly }, async (request, reply) => {
      return reply.code(200).send(okEnvelope(listPendingLids(deps.db), request.id));
    });

    app.post<{ Params: { lid: string } }>(
      '/api/admin/lids/:lid/link',
      { preHandler: adminOnly },
      async (request, reply) => {
        const lid = decodeURIComponent(request.params.lid).trim();
        if (!lid) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'LID wajib diisi.', request.id));
        }

        const parsed = linkLidBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Nomor WA E.164 wajib diisi.', request.id));
        }

        const phone = normalizePhoneDigits(parsed.data.phoneE164);
        if (!/^\d{8,15}$/.test(phone)) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Nomor WA harus 8..15 digit.', request.id));
        }

        const existing = findLidMapping(deps.db, lid);
        const saved = upsertLidMapping(deps.db, {
          lid,
          phoneE164: phone,
          pushName: existing?.pushName,
          source: 'admin-link'
        });

        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.lid.link',
          target: lid,
          ok: true,
          detail: { phoneE164: phone }
        });

        return reply.code(200).send(okEnvelope(saved, request.id));
      }
    );

    // ── WPL Master Sync ───────────────────────────────────────────────────────
    app.post('/api/admin/wpl/master/sync', { preHandler: adminOnly }, async (request, reply) => {
      const parsed = masterSyncBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              parsed.error.issues[0]?.message ?? 'URL atau ID sheet Master wajib diisi.',
              request.id
            )
          );
      }

      const result = await executeWplMasterSync(deps, {
        urlOrId: parsed.data.urlOrId,
        tabName: parsed.data.tabName,
        actor: request.authUser!.username,
        requestId: request.id
      });
      return reply.code(result.status).send(result.envelope);
    });

    // ── WAHA Bot Proxy ────────────────────────────────────────────────────────
    const waEnabled = deps.waEnabled !== false;

    app.get('/api/admin/bot/status', { preHandler: adminOnly }, async (request, reply) => {
      if (!waEnabled) {
        return reply.code(200).send(
          okEnvelope(
            {
              enabled: false,
              name: '',
              status: 'DISABLED',
              me: null
            },
            request.id
          )
        );
      }

      try {
        const status = await deps.wahaClient.getStatus();
        return reply.code(200).send(okEnvelope({ enabled: true, ...status }, request.id));
      } catch (err) {
        const failed = handleWahaFailure(err, request.id);
        return reply.code(failed.status).send(failed.envelope);
      }
    });

    app.get('/api/admin/bot/qr', { preHandler: adminOnly }, async (request, reply) => {
      if (!waEnabled) {
        return reply
          .code(400)
          .send(errEnvelope('VALIDATION', 'Channel WhatsApp (WAHA) sedang dinonaktifkan.', request.id));
      }

      try {
        const qr = await deps.wahaClient.getQr();
        return reply.code(200).send(okEnvelope(qr, request.id));
      } catch (err) {
        const failed = handleWahaFailure(err, request.id);
        return reply.code(failed.status).send(failed.envelope);
      }
    });

    app.post('/api/admin/bot/pairing-code', { preHandler: adminOnly }, async (request, reply) => {
      if (!waEnabled) {
        return reply
          .code(400)
          .send(errEnvelope('VALIDATION', 'Channel WhatsApp (WAHA) sedang dinonaktifkan.', request.id));
      }

      const parsed = pairingCodeBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              parsed.error.issues[0]?.message ?? 'Nomor telepon tidak valid.',
              request.id
            )
          );
      }

      const cleanPhone = normalizePhoneDigits(parsed.data.phoneNumber);
      try {
        const result = await deps.wahaClient.requestPairingCode(cleanPhone);
        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.bot.pairing_code',
          target: cleanPhone,
          ok: true
        });
        return reply.code(200).send(okEnvelope(result, request.id));
      } catch (err) {
        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.bot.pairing_code',
          target: cleanPhone,
          ok: false
        });
        const failed = handleWahaFailure(err, request.id);
        return reply.code(failed.status).send(failed.envelope);
      }
    });

    app.post('/api/admin/bot/reset-session', { preHandler: adminOnly }, async (request, reply) => {
      if (!waEnabled) {
        return reply
          .code(400)
          .send(errEnvelope('VALIDATION', 'Channel WhatsApp (WAHA) sedang dinonaktifkan.', request.id));
      }

      try {
        const result = await deps.wahaClient.resetSession();
        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.bot.reset_session',
          ok: true
        });
        return reply.code(200).send(okEnvelope(result, request.id));
      } catch (err) {
        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.bot.reset_session',
          ok: false
        });
        const failed = handleWahaFailure(err, request.id);
        return reply.code(failed.status).send(failed.envelope);
      }
    });

    // ── Telegram Bot & Operator Bindings ──────────────────────────────────────
    app.get('/api/admin/telegram/status', { preHandler: adminOnly }, async (request, reply) => {
      const status = await resolveStatus(deps);
      return reply.code(200).send(okEnvelope(status, request.id));
    });

    app.put('/api/admin/telegram/config', { preHandler: adminOnly }, async (request, reply) => {
      const parsed = putTelegramConfigBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              parsed.error.issues[0]?.message ?? 'Konfigurasi Telegram tidak valid.',
              request.id
            )
          );
      }

      const encryptionSecret = deps.env?.INTERNAL_BOT_SECRET ?? '';
      const current = resolveEffectiveTelegramConfig(
        deps.db,
        getEnvTelegramDefaults(deps.env),
        encryptionSecret
      );

      const submittedToken = parsed.data.botToken?.trim() ?? '';
      const tokenChanged = submittedToken.length > 0 && submittedToken !== current.botToken;
      if (submittedToken && !TELEGRAM_BOT_TOKEN_PATTERN.test(submittedToken)) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              'Format token BotFather tidak valid (contoh: 123456789:AA...).',
              request.id
            )
          );
      }

      const effectiveToken = submittedToken || current.botToken;
      if (parsed.data.enabled && !effectiveToken) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              'Token Bot Telegram dari @BotFather wajib diisi untuk mengaktifkan Telegram.',
              request.id
            )
          );
      }

      let verifiedUsername: string | null = null;
      if (parsed.data.enabled) {
        const verifier = new HttpTelegramAdminClient({
          token: effectiveToken,
          mode: current.mode,
          webhookUrl: current.webhookUrl,
          fetchImpl: deps.telegramFetchImpl
        });
        const probe = await verifier.getStatus();
        if (!probe.ok || !probe.bot) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                probe.error ?? 'Gagal memverifikasi token bot ke api.telegram.org.',
                request.id
              )
            );
        }
        verifiedUsername = probe.bot.username;
      }

      const allowGroups = parsed.data.allowGroups ?? current.allowGroups;
      let miniAppUrl = current.miniAppUrl;
      if (parsed.data.miniAppUrl !== undefined) {
        const rawMini = parsed.data.miniAppUrl.trim();
        if (rawMini === '') {
          miniAppUrl = '';
        } else {
          const validMini = parseMiniAppHttpsUrl(rawMini);
          if (!validMini) {
            return reply
              .code(400)
              .send(
                errEnvelope(
                  'VALIDATION',
                  'Mini App URL Telegram wajib menggunakan HTTPS (contoh: https://xxxx.trycloudflare.com atau https://domain-anda.com).',
                  request.id
                )
              );
          }
          miniAppUrl = validMini;
        }
      }

      saveStoredTelegramConfig(
        deps.db,
        encryptionSecret,
        {
          enabled: parsed.data.enabled,
          botToken: effectiveToken,
          mode: current.mode,
          webhookUrl: current.webhookUrl,
          webhookSecret: current.webhookSecret,
          allowGroups,
          miniAppUrl
        },
        request.authUser!.username
      );

      recordAuditEvent(deps.db, {
        actor: request.authUser!.username,
        channel: 'web',
        action: 'admin.telegram_config.update',
        target: verifiedUsername ? `@${verifiedUsername}` : null,
        ok: true,
        detail: {
          enabled: parsed.data.enabled,
          tokenChanged,
          allowGroups,
          hasMiniApp: Boolean(miniAppUrl),
          botUsername: verifiedUsername
        }
      });

      const reload = await notifyBotTelegramReload(deps);
      const status = await resolveStatus(deps);

      return reply.code(200).send(
        okEnvelope(
          {
            status,
            botReloaded: reload.botReloaded,
            ...(reload.botReloadError ? { botReloadError: reload.botReloadError } : {})
          },
          request.id
        )
      );
    });

    app.delete('/api/admin/telegram/config', { preHandler: adminOnly }, async (request, reply) => {
      const cleared = clearStoredTelegramConfig(deps.db);
      recordAuditEvent(deps.db, {
        actor: request.authUser!.username,
        channel: 'web',
        action: 'admin.telegram_config.reset',
        ok: true,
        detail: { cleared }
      });

      const reload = await notifyBotTelegramReload(deps);
      const status = await resolveStatus(deps);

      return reply.code(200).send(
        okEnvelope(
          {
            reset: true,
            status,
            botReloaded: reload.botReloaded,
            ...(reload.botReloadError ? { botReloadError: reload.botReloadError } : {})
          },
          request.id
        )
      );
    });

    app.get('/api/admin/telegram/bindings', { preHandler: adminOnly }, async (request, reply) => {
      return reply.code(200).send(okEnvelope(listTelegramBindings(deps.db), request.id));
    });

    app.post('/api/admin/telegram/bindings', { preHandler: adminOnly }, async (request, reply) => {
      const parsed = telegramBindingBodySchema.safeParse(request.body);
      if (!parsed.success) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              parsed.error.issues[0]?.message ?? 'Data binding Telegram tidak valid.',
              request.id
            )
          );
      }

      const cleanTgId = normalizeTelegramUserId(parsed.data.telegramUserId);
      if (!cleanTgId) {
        return reply
          .code(400)
          .send(
            errEnvelope(
              'VALIDATION',
              'Telegram User ID wajib berupa angka 4-20 digit.',
              request.id
            )
          );
      }

      const saved = upsertTelegramBinding(deps.db, {
        telegramUserId: cleanTgId,
        username: parsed.data.username,
        displayName: parsed.data.displayName,
        operatorName: parsed.data.operatorName,
        role: parsed.data.role,
        allowOpname: parsed.data.allowOpname,
        allowWpl: parsed.data.allowWpl,
        active: parsed.data.active,
        boundBy: request.authUser!.username
      });

      recordAuditEvent(deps.db, {
        actor: request.authUser!.username,
        channel: 'web',
        action: 'admin.telegram_binding.upsert',
        target: saved.telegramUserId,
        ok: true,
        detail: {
          operatorName: saved.operatorName,
          role: saved.role,
          allowOpname: saved.allowOpname,
          allowWpl: saved.allowWpl,
          active: saved.active
        }
      });

      return reply.code(200).send(okEnvelope(saved, request.id));
    });

    app.patch<{ Params: { telegramUserId: string } }>(
      '/api/admin/telegram/bindings/:telegramUserId',
      { preHandler: adminOnly },
      async (request, reply) => {
        const parsed = patchTelegramBindingBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Patch binding Telegram tidak valid.',
                request.id
              )
            );
        }

        const updated = updateTelegramBinding(deps.db, request.params.telegramUserId, {
          operatorName: parsed.data.operatorName,
          role: parsed.data.role,
          allowOpname: parsed.data.allowOpname,
          allowWpl: parsed.data.allowWpl,
          active: parsed.data.active,
          boundBy: request.authUser!.username
        });

        if (!updated) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Binding Telegram tidak ditemukan.', request.id));
        }

        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.telegram_binding.update',
          target: updated.telegramUserId,
          ok: true
        });

        return reply.code(200).send(okEnvelope(updated, request.id));
      }
    );

    app.delete<{ Params: { telegramUserId: string } }>(
      '/api/admin/telegram/bindings/:telegramUserId',
      { preHandler: adminOnly },
      async (request, reply) => {
        const cleanTgId = normalizeTelegramUserId(request.params.telegramUserId);
        const deleted = deleteTelegramBinding(deps.db, cleanTgId);
        if (!deleted) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Binding Telegram tidak ditemukan.', request.id));
        }

        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.telegram_binding.delete',
          target: cleanTgId,
          ok: true
        });

        return reply
          .code(200)
          .send(okEnvelope({ deleted: true, telegramUserId: cleanTgId }, request.id));
      }
    );

    app.get('/api/admin/telegram/pending', { preHandler: adminOnly }, async (request, reply) => {
      return reply.code(200).send(okEnvelope(listPendingTelegramUsers(deps.db), request.id));
    });

    app.post<{ Params: { telegramUserId: string } }>(
      '/api/admin/telegram/pending/:telegramUserId/approve',
      { preHandler: adminOnly },
      async (request, reply) => {
        const cleanTgId = normalizeTelegramUserId(request.params.telegramUserId);
        if (!cleanTgId) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                'Telegram User ID wajib berupa angka 4-20 digit.',
                request.id
              )
            );
        }

        const parsed = approvePendingTelegramSchema.safeParse(request.body ?? {});
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'Data persetujuan Telegram tidak valid.',
                request.id
              )
            );
        }

        const pending = findPendingTelegramUser(deps.db, cleanTgId);
        if (!pending) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Pengguna Telegram pending tidak ditemukan.', request.id));
        }

        const fallbackName =
          pending.displayName ||
          (pending.username ? `@${pending.username}` : `Telegram ${cleanTgId}`);
        const operatorName = (parsed.data.operatorName || fallbackName).trim().slice(0, 80);

        const saved = upsertTelegramBinding(deps.db, {
          telegramUserId: cleanTgId,
          username: pending.username,
          displayName: pending.displayName,
          operatorName,
          role: parsed.data.role,
          allowOpname: parsed.data.allowOpname,
          allowWpl: parsed.data.allowWpl,
          active: true,
          boundBy: request.authUser!.username
        });

        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.telegram_pending.approve',
          target: cleanTgId,
          ok: true,
          detail: {
            operatorName: saved.operatorName,
            role: saved.role,
            allowOpname: saved.allowOpname,
            allowWpl: saved.allowWpl
          }
        });

        return reply.code(200).send(okEnvelope(saved, request.id));
      }
    );

    app.delete<{ Params: { telegramUserId: string } }>(
      '/api/admin/telegram/pending/:telegramUserId',
      { preHandler: adminOnly },
      async (request, reply) => {
        const cleanTgId = normalizeTelegramUserId(request.params.telegramUserId);
        const deleted = deletePendingTelegramUser(deps.db, cleanTgId);
        if (!deleted) {
          return reply
            .code(404)
            .send(errEnvelope('NOT_FOUND', 'Pengguna Telegram pending tidak ditemukan.', request.id));
        }

        recordAuditEvent(deps.db, {
          actor: request.authUser!.username,
          channel: 'web',
          action: 'admin.telegram_pending.dismiss',
          target: cleanTgId,
          ok: true
        });

        return reply
          .code(200)
          .send(okEnvelope({ deleted: true, telegramUserId: cleanTgId }, request.id));
      }
    );

    // ── Deep Health & Audit ───────────────────────────────────────────────────
    app.get('/api/admin/health/deep', { preHandler: adminOnly }, async (request, reply) => {
      const sqliteOk = checkDatabaseHealth(deps.db);
      const [opnProbe, wplProbe, wahaProbe, telegramProbe] = await Promise.allSettled([
        deps.opnameClient.health(),
        deps.wplClient.health(),
        waEnabled ? deps.wahaClient.getStatus() : Promise.resolve({ name: '', status: 'DISABLED' }),
        resolveStatus(deps)
      ]);

      const opname =
        opnProbe.status === 'fulfilled'
          ? { ok: opnProbe.value.ok, data: opnProbe.value.data, error: opnProbe.value.error }
          : { ok: false, error: { code: 'OFFLINE', message: String(opnProbe.reason) } };

      const wpl =
        wplProbe.status === 'fulfilled'
          ? { ok: wplProbe.value.ok, data: wplProbe.value.data, error: wplProbe.value.error }
          : { ok: false, error: { code: 'OFFLINE', message: String(wplProbe.reason) } };

      const waha = !waEnabled
        ? { enabled: false, ok: true, status: 'DISABLED', me: null }
        : wahaProbe.status === 'fulfilled'
          ? {
              enabled: true,
              ok: true,
              status: wahaProbe.value.status,
              me: 'me' in wahaProbe.value ? (wahaProbe.value.me ?? null) : null
            }
          : { enabled: true, ok: false, status: 'UNREACHABLE' };

      const telegram =
        telegramProbe.status === 'fulfilled'
          ? telegramProbe.value
          : {
              enabled: true,
              mode: 'polling' as const,
              ok: false,
              bot: null,
              webhookUrl: null,
              error: String(telegramProbe.reason)
            };

      return reply.code(200).send(
        okEnvelope(
          {
            sqlite: { ok: sqliteOk },
            opname,
            wpl,
            waha,
            telegram
          },
          request.id
        )
      );
    });

    app.get('/api/admin/audit', { preHandler: adminOnly }, async (request, reply) => {
      const q = z.object({ limit: z.coerce.number().int().positive().max(500).optional() }).safeParse(request.query);
      const limit = q.success && q.data.limit !== undefined ? q.data.limit : 100;
      return reply.code(200).send(okEnvelope(listAuditEvents(deps.db, limit), request.id));
    });
  };
}
