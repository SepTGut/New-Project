import { DatabaseSync } from 'node:sqlite';
import { ApiEnv } from '@app/shared';
import { FastifyPluginAsync, FastifyReply, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { recordAuditEvent } from '../db/repositories/auditRepo.js';
import {
  TelegramBindingRecord,
  findTelegramBinding,
  upsertPendingTelegramUser
} from '../db/repositories/telegramBindingRepo.js';
import { resolveEffectiveTelegramConfig } from '../db/repositories/telegramConfigRepo.js';
import {
  findRefreshTokenByHash,
  findUserById,
  findUserByUsername,
  purgeExpiredRefreshTokens,
  revokeAllUserRefreshTokens,
  revokeRefreshToken,
  saveRefreshToken,
  toPublicUser
} from '../db/repositories/userRepo.js';
import { withTransaction } from '../db/sqlite.js';
import {
  AuthUser,
  hashRefreshToken,
  parseTtlToSeconds,
  signAccessToken,
  signRefreshToken,
  verifyRefreshToken
} from '../modules/auth/jwt.js';
import {
  ACCESS_COOKIE_NAME,
  AuthGuards,
  REFRESH_COOKIE_NAME
} from '../modules/auth/middleware.js';
import { verifyPassword } from '../modules/auth/password.js';
import { verifyTelegramWebAppInitData } from '../modules/auth/telegramWebAppAuth.js';
import { getEnvTelegramDefaults } from '../modules/bot-bridge/telegramStatusHelper.js';
import { errEnvelope, okEnvelope } from '../modules/envelope.js';

export interface AuthRouteDeps {
  db: DatabaseSync;
  env: ApiEnv;
  guards: AuthGuards;
}

const loginBodySchema = z.object({
  username: z.string().trim().min(1, 'Username wajib diisi.'),
  password: z.string().min(1, 'Password wajib diisi.')
});

const refreshBodySchema = z
  .object({
    refreshToken: z.string().trim().optional()
  })
  .optional();

const telegramWebAppBodySchema = z.object({
  initData: z.string().trim().min(10, 'initData Telegram tidak valid.').max(8192)
});

function telegramBindingToPublicUser(b: TelegramBindingRecord) {
  return {
    id: 0,
    username: `tg_${b.telegramUserId}`,
    displayName: b.operatorName,
    role: b.role,
    allowOpname: b.allowOpname,
    allowWpl: b.allowWpl,
    isSharedKiosk: false,
    active: b.active,
    createdAt: b.createdAt,
    updatedAt: b.updatedAt
  };
}

function shouldUseSecureCookies(request: FastifyRequest, isProd: boolean): boolean {
  if (!isProd) return false;
  const xfProto = request.headers['x-forwarded-proto'];
  if (typeof xfProto === 'string') {
    const proto = xfProto.split(',')[0]?.trim().toLowerCase();
    if (proto === 'https') return true;
    if (proto === 'http') return false;
  }
  return request.protocol === 'https';
}

function setAuthCookies(
  reply: FastifyReply,
  accessToken: string,
  refreshToken: string,
  accessMaxAgeSec: number,
  refreshMaxAgeSec: number,
  isProd: boolean
): void {
  reply.setCookie(ACCESS_COOKIE_NAME, accessToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: accessMaxAgeSec
  });
  reply.setCookie(REFRESH_COOKIE_NAME, refreshToken, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/api/auth',
    maxAge: refreshMaxAgeSec
  });
}

function clearAuthCookies(reply: FastifyReply, isProd: boolean): void {
  reply.clearCookie(ACCESS_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/'
  });
  reply.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/api/auth'
  });
}

export function createAuthRoutes(deps: AuthRouteDeps): FastifyPluginAsync {
  const isProd = deps.env.NODE_ENV === 'production';

  return async (app) => {
    app.post(
      '/api/auth/login',
      {
        config: {
          rateLimit: {
            max: 10,
            timeWindow: '1 minute'
          }
        }
      },
      async (request, reply) => {
        const parsed = loginBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Username dan password wajib diisi.', request.id));
        }

        const { username, password } = parsed.data;
        const user = findUserByUsername(deps.db, username);
        if (!user || !user.active) {
          recordAuditEvent(deps.db, {
            actor: username,
            channel: 'web',
            action: 'auth.login',
            ok: false,
            detail: { reason: 'user_not_found_or_inactive' }
          });
          return reply
            .code(401)
            .send(errEnvelope('UNAUTHORIZED', 'Username atau password salah.', request.id));
        }

        const passwordOk = await verifyPassword(password, user.passwordHash);
        if (!passwordOk) {
          recordAuditEvent(deps.db, {
            actor: user.username,
            channel: 'web',
            action: 'auth.login',
            ok: false,
            detail: { reason: 'invalid_password' }
          });
          return reply
            .code(401)
            .send(errEnvelope('UNAUTHORIZED', 'Username atau password salah.', request.id));
        }

        const authUser: AuthUser = {
          id: user.id,
          username: user.username,
          displayName: user.displayName,
          role: user.role,
          allowOpname: user.allowOpname,
          allowWpl: user.allowWpl,
          isSharedKiosk: user.isSharedKiosk
        };

        const accessToken = await signAccessToken(
          authUser,
          deps.env.JWT_ACCESS_SECRET,
          deps.env.JWT_ACCESS_TTL
        );
        const refresh = await signRefreshToken(
          user.id,
          deps.env.JWT_REFRESH_SECRET,
          deps.env.JWT_REFRESH_TTL
        );

        withTransaction(deps.db, () => {
          purgeExpiredRefreshTokens(deps.db);
          saveRefreshToken(deps.db, {
            tokenHash: hashRefreshToken(refresh.token),
            userId: user.id,
            expiresAt: refresh.expiresAt
          });
        });

        recordAuditEvent(deps.db, {
          actor: user.username,
          channel: 'web',
          action: 'auth.login',
          ok: true
        });

        const useSecureCookie = shouldUseSecureCookies(request, isProd);
        setAuthCookies(
          reply,
          accessToken,
          refresh.token,
          parseTtlToSeconds(deps.env.JWT_ACCESS_TTL),
          refresh.maxAgeSec,
          useSecureCookie
        );

        return reply.code(200).send(
          okEnvelope(
            {
              user: toPublicUser(user),
              accessToken
            },
            request.id
          )
        );
      }
    );

    app.post(
      '/api/auth/refresh',
      {
        config: {
          rateLimit: {
            max: 20,
            timeWindow: '1 minute'
          }
        }
      },
      async (request, reply) => {
      const useSecureCookie = shouldUseSecureCookies(request, isProd);
      const bodyParsed = refreshBodySchema.safeParse(request.body);
      const rawToken =
        request.cookies?.[REFRESH_COOKIE_NAME] ??
        (bodyParsed.success ? bodyParsed.data?.refreshToken : undefined) ??
        '';

      if (!rawToken) {
        clearAuthCookies(reply, useSecureCookie);
        return reply
          .code(401)
          .send(errEnvelope('UNAUTHORIZED', 'Refresh token tidak ditemukan.', request.id));
      }

      const claims = await verifyRefreshToken(rawToken, deps.env.JWT_REFRESH_SECRET);
      if (!claims) {
        clearAuthCookies(reply, useSecureCookie);
        return reply
          .code(401)
          .send(errEnvelope('UNAUTHORIZED', 'Refresh token tidak valid.', request.id));
      }

      const tokenHash = hashRefreshToken(rawToken);
      const stored = findRefreshTokenByHash(deps.db, tokenHash);
      if (!stored) {
        clearAuthCookies(reply, useSecureCookie);
        return reply
          .code(401)
          .send(errEnvelope('UNAUTHORIZED', 'Refresh token tidak dikenali.', request.id));
      }

      // Token reuse detection: revoke all sessions for this user immediately.
      if (stored.revokedAt !== null) {
        revokeAllUserRefreshTokens(deps.db, stored.userId);
        clearAuthCookies(reply, useSecureCookie);
        recordAuditEvent(deps.db, {
          actor: String(stored.userId),
          channel: 'web',
          action: 'auth.refresh_reuse_detected',
          ok: false
        });
        return reply
          .code(401)
          .send(
            errEnvelope(
              'UNAUTHORIZED',
              'Refresh token telah digunakan ulang. Semua sesi dicabut.',
              request.id
            )
          );
      }

      if (Date.parse(stored.expiresAt) <= Date.now()) {
        revokeRefreshToken(deps.db, tokenHash);
        clearAuthCookies(reply, useSecureCookie);
        return reply
          .code(401)
          .send(errEnvelope('UNAUTHORIZED', 'Refresh token kedaluwarsa.', request.id));
      }

      const user = findUserById(deps.db, stored.userId);
      if (!user || !user.active) {
        revokeAllUserRefreshTokens(deps.db, stored.userId);
        clearAuthCookies(reply, useSecureCookie);
        return reply
          .code(401)
          .send(errEnvelope('UNAUTHORIZED', 'Akun pengguna tidak aktif.', request.id));
      }

      const authUser: AuthUser = {
        id: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        allowOpname: user.allowOpname,
        allowWpl: user.allowWpl,
        isSharedKiosk: user.isSharedKiosk
      };

      const nextAccess = await signAccessToken(
        authUser,
        deps.env.JWT_ACCESS_SECRET,
        deps.env.JWT_ACCESS_TTL
      );
      const nextRefresh = await signRefreshToken(
        user.id,
        deps.env.JWT_REFRESH_SECRET,
        deps.env.JWT_REFRESH_TTL
      );

      withTransaction(deps.db, () => {
        revokeRefreshToken(deps.db, tokenHash);
        saveRefreshToken(deps.db, {
          tokenHash: hashRefreshToken(nextRefresh.token),
          userId: user.id,
          expiresAt: nextRefresh.expiresAt
        });
      });

      setAuthCookies(
        reply,
        nextAccess,
        nextRefresh.token,
        parseTtlToSeconds(deps.env.JWT_ACCESS_TTL),
        nextRefresh.maxAgeSec,
        useSecureCookie
      );

      return reply.code(200).send(
        okEnvelope(
          {
            user: toPublicUser(user),
            accessToken: nextAccess
          },
          request.id
        )
      );
      }
    );

    app.post('/api/auth/logout', async (request, reply) => {
      const bodyParsed = refreshBodySchema.safeParse(request.body);
      const rawToken =
        request.cookies?.[REFRESH_COOKIE_NAME] ??
        (bodyParsed.success ? bodyParsed.data?.refreshToken : undefined) ??
        '';

      if (rawToken) {
        revokeRefreshToken(deps.db, hashRefreshToken(rawToken));
      }
      clearAuthCookies(reply, shouldUseSecureCookies(request, isProd));
      return reply.code(200).send(okEnvelope({ loggedOut: true }, request.id));
    });

    app.post(
      '/api/auth/telegram-webapp',
      {
        config: {
          rateLimit: {
            max: 20,
            timeWindow: '1 minute'
          }
        }
      },
      async (request, reply) => {
        const parsed = telegramWebAppBodySchema.safeParse(request.body);
        if (!parsed.success) {
          return reply
            .code(400)
            .send(
              errEnvelope(
                'VALIDATION',
                parsed.error.issues[0]?.message ?? 'initData Telegram wajib diisi.',
                request.id
              )
            );
        }

        const effective = resolveEffectiveTelegramConfig(
          deps.db,
          getEnvTelegramDefaults(deps.env),
          deps.env.INTERNAL_BOT_SECRET
        );
        if (!effective.enabled || !effective.botToken) {
          return reply
            .code(400)
            .send(errEnvelope('VALIDATION', 'Bot Telegram belum diaktifkan.', request.id));
        }

        const verified = verifyTelegramWebAppInitData(
          parsed.data.initData,
          effective.botToken
        );
        if (!verified.ok) {
          recordAuditEvent(deps.db, {
            actor: 'telegram-webapp',
            channel: 'telegram',
            action: 'auth.telegram_webapp',
            ok: false,
            detail: { reason: verified.reason }
          });
          return reply
            .code(401)
            .send(
              errEnvelope(
                'UNAUTHORIZED',
                'Sesi Telegram Mini App tidak valid atau kedaluwarsa. Tutup dan buka ulang dari bot.',
                request.id
              )
            );
        }

        const binding = findTelegramBinding(deps.db, verified.user.id);
        if (!binding) {
          upsertPendingTelegramUser(deps.db, {
            telegramUserId: verified.user.id,
            chatId: `tg:${verified.user.id}`,
            username: verified.user.username,
            displayName: verified.user.displayName
          });
          recordAuditEvent(deps.db, {
            actor: verified.user.displayName,
            channel: 'telegram',
            action: 'auth.telegram_webapp',
            target: verified.user.id,
            ok: false,
            detail: { reason: 'not_bound_captured_pending' }
          });
          return reply
            .code(403)
            .send(
              errEnvelope(
                'FORBIDDEN',
                'Akun Telegram Anda belum disetujui. Permintaan sudah dikirim ke Admin — minta Admin menyetujui di menu Pending Telegram.',
                request.id
              )
            );
        }

        if (!binding.active) {
          recordAuditEvent(deps.db, {
            actor: binding.operatorName,
            channel: 'telegram',
            action: 'auth.telegram_webapp',
            target: binding.telegramUserId,
            ok: false,
            detail: { reason: 'binding_inactive' }
          });
          return reply
            .code(403)
            .send(
              errEnvelope(
                'FORBIDDEN',
                'Akun operator Telegram Anda sedang dinonaktifkan.',
                request.id
              )
            );
        }

        const authUser: AuthUser = {
          id: 0,
          username: `tg_${binding.telegramUserId}`,
          displayName: binding.operatorName,
          role: binding.role,
          allowOpname: binding.allowOpname,
          allowWpl: binding.allowWpl,
          isSharedKiosk: false,
          telegramUserId: binding.telegramUserId
        };

        const accessToken = await signAccessToken(
          authUser,
          deps.env.JWT_ACCESS_SECRET,
          deps.env.JWT_ACCESS_TTL
        );

        reply.setCookie(ACCESS_COOKIE_NAME, accessToken, {
          httpOnly: true,
          sameSite: 'lax',
          secure: shouldUseSecureCookies(request, isProd),
          path: '/',
          maxAge: parseTtlToSeconds(deps.env.JWT_ACCESS_TTL)
        });

        recordAuditEvent(deps.db, {
          actor: binding.operatorName,
          channel: 'telegram',
          action: 'auth.telegram_webapp',
          target: binding.telegramUserId,
          ok: true
        });

        return reply.code(200).send(
          okEnvelope(
            {
              user: telegramBindingToPublicUser(binding),
              accessToken
            },
            request.id
          )
        );
      }
    );

    app.get(
      '/api/auth/me',
      { preHandler: [deps.guards.requireAuth] },
      async (request, reply) => {
        if (request.authUser!.telegramUserId) {
          const tg = findTelegramBinding(deps.db, request.authUser!.telegramUserId);
          if (!tg || !tg.active) {
            return reply
              .code(401)
              .send(errEnvelope('UNAUTHORIZED', 'Akun operator Telegram tidak aktif.', request.id));
          }
          return reply
            .code(200)
            .send(okEnvelope({ user: telegramBindingToPublicUser(tg) }, request.id));
        }

        const user = findUserById(deps.db, request.authUser!.id);
        if (!user || !user.active) {
          return reply
            .code(401)
            .send(errEnvelope('UNAUTHORIZED', 'Pengguna tidak ditemukan.', request.id));
        }
        return reply.code(200).send(okEnvelope({ user: toPublicUser(user) }, request.id));
      }
    );
  };
}
