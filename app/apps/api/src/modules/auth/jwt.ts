import { createHash, randomBytes } from 'node:crypto';
import { APP_ROLES, AppRole } from '@app/shared';
import { SignJWT, jwtVerify } from 'jose';

export interface AuthUser {
  id: number;
  username: string;
  displayName: string;
  role: AppRole;
  allowOpname: boolean;
  allowWpl: boolean;
  isSharedKiosk: boolean;
  telegramUserId?: string | undefined;
}

export interface RefreshTokenPayload {
  userId: number;
  jti: string;
}

const TTL_UNIT_SECONDS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400
};

export function parseTtlToSeconds(ttl: string): number {
  const clean = ttl.trim().toLowerCase();
  const match = clean.match(/^(\d+)([smhd])?$/);
  if (!match || !match[1]) {
    throw new Error(`Invalid TTL duration: "${ttl}"`);
  }
  const value = Number(match[1]);
  const unit = match[2] ?? 's';
  const mult = TTL_UNIT_SECONDS[unit];
  if (!Number.isFinite(value) || value <= 0 || !mult) {
    throw new Error(`Invalid TTL duration: "${ttl}"`);
  }
  return value * mult;
}

function encodeSecret(secret: string): Uint8Array {
  return new TextEncoder().encode(secret);
}

export function hashRefreshToken(rawToken: string): string {
  return createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

export async function signAccessToken(
  user: AuthUser,
  secret: string,
  ttl: string
): Promise<string> {
  const expSec = parseTtlToSeconds(ttl);
  return new SignJWT({
    typ: 'access',
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    allowOpname: user.allowOpname,
    allowWpl: user.allowWpl,
    isSharedKiosk: user.isSharedKiosk,
    ...(user.telegramUserId ? { telegramUserId: user.telegramUserId } : {})
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(user.id))
    .setIssuedAt()
    .setExpirationTime(`${expSec}s`)
    .sign(encodeSecret(secret));
}

export async function verifyAccessToken(
  token: string,
  secret: string
): Promise<AuthUser | null> {
  try {
    const { payload } = await jwtVerify(token, encodeSecret(secret), {
      algorithms: ['HS256']
    });
    if (payload.typ !== 'access') return null;

    const id = Number(payload.sub);
    const role = typeof payload.role === 'string' ? payload.role : '';
    const telegramUserId =
      typeof payload.telegramUserId === 'string' && payload.telegramUserId.trim() !== ''
        ? payload.telegramUserId.trim()
        : undefined;
    if (!Number.isInteger(id) || (telegramUserId ? id < 0 : id <= 0)) return null;
    if (!(APP_ROLES as readonly string[]).includes(role)) return null;
    if (typeof payload.username !== 'string' || typeof payload.displayName !== 'string') {
      return null;
    }

    return {
      id,
      username: payload.username,
      displayName: payload.displayName,
      role: role as AppRole,
      allowOpname: Boolean(payload.allowOpname),
      allowWpl: Boolean(payload.allowWpl),
      isSharedKiosk: Boolean(payload.isSharedKiosk),
      ...(telegramUserId ? { telegramUserId } : {})
    };
  } catch {
    return null;
  }
}

export async function signRefreshToken(
  userId: number,
  secret: string,
  ttl: string
): Promise<{ token: string; jti: string; expiresAt: string; maxAgeSec: number }> {
  const maxAgeSec = parseTtlToSeconds(ttl);
  const jti = randomBytes(16).toString('hex');
  const expiresAt = new Date(Date.now() + maxAgeSec * 1000).toISOString();

  const token = await new SignJWT({ typ: 'refresh' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setJti(jti)
    .setIssuedAt()
    .setExpirationTime(`${maxAgeSec}s`)
    .sign(encodeSecret(secret));

  return { token, jti, expiresAt, maxAgeSec };
}

export async function verifyRefreshToken(
  token: string,
  secret: string
): Promise<RefreshTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(token, encodeSecret(secret), {
      algorithms: ['HS256']
    });
    if (payload.typ !== 'refresh') return null;
    const userId = Number(payload.sub);
    if (!Number.isInteger(userId) || userId <= 0 || typeof payload.jti !== 'string') {
      return null;
    }
    return { userId, jti: payload.jti };
  } catch {
    return null;
  }
}
