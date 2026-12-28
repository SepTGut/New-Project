import { createHash, timingSafeEqual } from 'node:crypto';

function sha256(value: string): Buffer {
  return createHash('sha256').update(value, 'utf8').digest();
}

/**
 * Constant-time verification for Telegram `X-Telegram-Bot-Api-Secret-Token`.
 */
export function verifyTelegramSecretToken(
  providedHeader: string | undefined,
  expectedSecret: string
): boolean {
  if (!providedHeader || !expectedSecret) return false;
  const provided = providedHeader.trim();
  if (!provided) return false;
  return timingSafeEqual(sha256(provided), sha256(expectedSecret));
}
