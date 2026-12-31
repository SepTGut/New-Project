import { createHmac, timingSafeEqual } from 'node:crypto';

export interface VerifiedTelegramWebAppUser {
  id: string;
  username: string | null;
  displayName: string;
}

export type TelegramWebAppVerifyResult =
  | { ok: true; user: VerifiedTelegramWebAppUser; authDate: number }
  | { ok: false; reason: string };

/**
 * Verifies Telegram Mini App `window.Telegram.WebApp.initData` using HMAC-SHA256
 * with `"WebAppData"` + botToken key derivation per Telegram Mini Apps docs.
 */
export function verifyTelegramWebAppInitData(
  initData: string,
  botToken: string,
  opts: { nowSec?: number | undefined; maxAgeSec?: number | undefined } = {}
): TelegramWebAppVerifyResult {
  const cleanInit = initData.trim();
  const cleanToken = botToken.trim();
  if (!cleanInit || !cleanToken) {
    return { ok: false, reason: 'empty_init_data_or_token' };
  }

  const params = new URLSearchParams(cleanInit);
  const hashHex = (params.get('hash') ?? '').trim();
  if (!/^[0-9a-f]{64}$/i.test(hashHex)) {
    return { ok: false, reason: 'invalid_hash_format' };
  }

  const authDateRaw = (params.get('auth_date') ?? '').trim();
  if (!/^\d+$/.test(authDateRaw)) {
    return { ok: false, reason: 'missing_auth_date' };
  }
  const authDate = Number(authDateRaw);
  const nowSec = opts.nowSec ?? Math.floor(Date.now() / 1000);
  const maxAgeSec = opts.maxAgeSec ?? 300;
  if (!Number.isFinite(authDate) || authDate <= 0 || nowSec - authDate > maxAgeSec || authDate - nowSec > 60) {
    return { ok: false, reason: 'expired_auth_date' };
  }

  const userRaw = params.get('user');
  if (!userRaw) {
    return { ok: false, reason: 'missing_user_payload' };
  }

  const checkLines = Array.from(params.entries())
    .filter(([k]) => k !== 'hash')
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`);

  const dataCheckString = checkLines.join('\n');
  const secretKey = createHmac('sha256', 'WebAppData').update(cleanToken, 'utf8').digest();
  const expectedDigest = createHmac('sha256', secretKey).update(dataCheckString, 'utf8').digest();
  const actualDigest = Buffer.from(hashHex, 'hex');

  if (expectedDigest.length !== actualDigest.length || !timingSafeEqual(expectedDigest, actualDigest)) {
    return { ok: false, reason: 'hmac_mismatch' };
  }

  try {
    const parsedUser = JSON.parse(userRaw) as {
      id?: unknown;
      username?: unknown;
      first_name?: unknown;
      last_name?: unknown;
    } | null;

    const rawId = parsedUser?.id;
    const idStr =
      typeof rawId === 'number' && Number.isInteger(rawId) && rawId > 0
        ? String(rawId)
        : typeof rawId === 'string' && /^\d{4,20}$/.test(rawId.trim())
          ? rawId.trim()
          : '';
    if (!idStr) {
      return { ok: false, reason: 'invalid_user_id' };
    }

    const username =
      typeof parsedUser?.username === 'string' && parsedUser.username.trim() !== ''
        ? parsedUser.username.trim().replace(/^@/, '')
        : null;
    const fullName = [parsedUser?.first_name, parsedUser?.last_name]
      .filter((v): v is string => typeof v === 'string' && v.trim() !== '')
      .join(' ')
      .trim();
    const displayName = fullName || (username ? `@${username}` : `Telegram ${idStr}`);

    return {
      ok: true,
      authDate,
      user: {
        id: idStr,
        username,
        displayName: displayName.slice(0, 80)
      }
    };
  } catch {
    return { ok: false, reason: 'invalid_user_json' };
  }
}
