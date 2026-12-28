import { createHash, timingSafeEqual } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { APP_ROLES, AppRole } from '@app/shared';
import { FastifyReply, FastifyRequest } from 'fastify';
import { findTelegramBinding } from '../../db/repositories/telegramBindingRepo.js';
import { findUserById } from '../../db/repositories/userRepo.js';
import { errEnvelope } from '../envelope.js';
import { AuthUser, verifyAccessToken } from './jwt.js';

declare module 'fastify' {
  interface FastifyRequest {
    authUser?: AuthUser | undefined;
  }
}

export const ACCESS_COOKIE_NAME = 'access_token';
export const REFRESH_COOKIE_NAME = 'refresh_token';

function extractAccessToken(request: FastifyRequest): string | null {
  const authHeader = request.headers.authorization;
  if (typeof authHeader === 'string') {
    const match = authHeader.match(/^Bearer\s+(.+)$/i);
    if (match && match[1]) {
      return match[1].trim();
    }
  }
  const cookieToken = request.cookies?.[ACCESS_COOKIE_NAME];
  if (typeof cookieToken === 'string' && cookieToken.trim() !== '') {
    return cookieToken.trim();
  }
  return null;
}

function safeEqualStrings(a: string, b: string): boolean {
  const ha = createHash('sha256').update(a, 'utf8').digest();
  const hb = createHash('sha256').update(b, 'utf8').digest();
  return timingSafeEqual(ha, hb);
}

/**
 * Resolves the authoritative actor display name for Sheets writes (`by` / `user`).
 * Normal users cannot spoof another operator; shared kiosk accounts record both
 * operator and kiosk identity (BLUEPRINT §10 / docs/05 §2).
 */
export function resolveOperatorName(user: AuthUser, requestedName?: string): string {
  const cleanRequested = typeof requestedName === 'string' ? requestedName.trim() : '';
  if (user.isSharedKiosk && cleanRequested !== '') {
    return `${cleanRequested} (Kiosk: ${user.displayName})`;
  }
  return user.displayName;
}

export interface AuthGuards {
  requireAuth: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  requireRole: (
    ...roles: AppRole[]
  ) => (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  requireOpnameRead: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  requireOpnameWrite: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  requireOpnameCreate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  requireWplWrite: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  requireInternalBotSecret: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
}

export function createAuthGuards(deps: {
  db: DatabaseSync;
  accessSecret: string;
  internalBotSecret: string;
}): AuthGuards {
  const rejectUnauthorized = (
    request: FastifyRequest,
    reply: FastifyReply,
    message = 'Autentikasi diperlukan.'
  ) => {
    return reply.code(401).send(errEnvelope('UNAUTHORIZED', message, request.id));
  };

  const rejectForbidden = (
    request: FastifyRequest,
    reply: FastifyReply,
    message = 'Anda tidak memiliki izin untuk aksi ini.'
  ) => {
    return reply.code(403).send(errEnvelope('FORBIDDEN', message, request.id));
  };

  const requireAuth = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const token = extractAccessToken(request);
    if (!token) {
      await rejectUnauthorized(request, reply);
      return;
    }

    const claims = await verifyAccessToken(token, deps.accessSecret);
    if (!claims) {
      await rejectUnauthorized(request, reply, 'Sesi tidak valid atau kedaluwarsa.');
      return;
    }

    if (claims.telegramUserId) {
      const tg = findTelegramBinding(deps.db, claims.telegramUserId);
      if (!tg || !tg.active || !(APP_ROLES as readonly string[]).includes(tg.role)) {
        await rejectUnauthorized(request, reply, 'Akun Telegram tidak aktif atau dicabut.');
        return;
      }

      request.authUser = {
        id: 0,
        username: `tg_${tg.telegramUserId}`,
        displayName: tg.operatorName,
        role: tg.role,
        allowOpname: tg.allowOpname,
        allowWpl: tg.allowWpl,
        isSharedKiosk: false,
        telegramUserId: tg.telegramUserId
      };
      return;
    }

    const dbUser = findUserById(deps.db, claims.id);
    if (!dbUser || !dbUser.active || !(APP_ROLES as readonly string[]).includes(dbUser.role)) {
      await rejectUnauthorized(request, reply, 'Akun pengguna tidak aktif.');
      return;
    }

    request.authUser = {
      id: dbUser.id,
      username: dbUser.username,
      displayName: dbUser.displayName,
      role: dbUser.role,
      allowOpname: dbUser.allowOpname,
      allowWpl: dbUser.allowWpl,
      isSharedKiosk: dbUser.isSharedKiosk
    };
  };

  const requireRole =
    (...roles: AppRole[]) =>
    async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
      const user = request.authUser;
      if (!user) {
        await rejectUnauthorized(request, reply);
        return;
      }
      if (!roles.includes(user.role)) {
        await rejectForbidden(request, reply, `Akses ditolak untuk role "${user.role}".`);
      }
    };

  const requireOpnameRead = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const user = request.authUser;
    if (!user) {
      await rejectUnauthorized(request, reply);
      return;
    }
    const allowed =
      user.role === 'admin' ||
      user.role === 'gudang' ||
      user.role === 'viewer' ||
      (user.role === 'teknisi' && user.allowOpname);
    if (!allowed) {
      await rejectForbidden(request, reply, 'Akses baca Stock Opname tidak diizinkan.');
    }
  };

  const requireOpnameWrite = async (
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> => {
    const user = request.authUser;
    if (!user) {
      await rejectUnauthorized(request, reply);
      return;
    }
    const allowed =
      user.role === 'admin' ||
      (user.role === 'gudang' && user.allowOpname) ||
      (user.role === 'teknisi' && user.allowOpname);
    if (!allowed) {
      await rejectForbidden(
        request,
        reply,
        'Role Anda tidak memiliki izin mutasi stok Opname.'
      );
    }
  };

  const requireOpnameCreate = async (
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> => {
    const user = request.authUser;
    if (!user) {
      await rejectUnauthorized(request, reply);
      return;
    }
    const allowed = user.role === 'admin' || (user.role === 'gudang' && user.allowOpname);
    if (!allowed) {
      await rejectForbidden(
        request,
        reply,
        'Hanya admin atau petugas gudang berizin yang dapat menambah item baru.'
      );
    }
  };

  const requireWplWrite = async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    const user = request.authUser;
    if (!user) {
      await rejectUnauthorized(request, reply);
      return;
    }
    const allowed =
      user.role === 'admin' ||
      (user.role === 'teknisi' && user.allowWpl) ||
      (user.role === 'gudang' && user.allowWpl);
    if (!allowed) {
      await rejectForbidden(
        request,
        reply,
        'Role Anda tidak memiliki izin mengirim laporan WPL.'
      );
    }
  };

  const requireInternalBotSecret = async (
    request: FastifyRequest,
    reply: FastifyReply
  ): Promise<void> => {
    const headerVal = request.headers['x-internal-bot-secret'];
    const provided = Array.isArray(headerVal) ? (headerVal[0] ?? '') : (headerVal ?? '');
    if (!provided || !safeEqualStrings(provided, deps.internalBotSecret)) {
      await rejectUnauthorized(request, reply, 'Internal bot secret tidak valid.');
    }
  };

  return {
    requireAuth,
    requireRole,
    requireOpnameRead,
    requireOpnameWrite,
    requireOpnameCreate,
    requireWplWrite,
    requireInternalBotSecret
  };
}
