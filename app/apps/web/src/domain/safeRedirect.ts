/**
 * Validates post-login redirect targets to allow strictly local SPA paths.
 * Rejects protocol-relative URLs (`//...`), schemes (`https:`, `javascript:`),
 * backslashes, control characters, and `/login` redirect loops.
 */
export function sanitizeRedirectPath(raw: unknown, fallback = '/'): string {
  if (typeof raw !== 'string') return fallback;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return fallback;
  if (trimmed.startsWith('//') || trimmed.includes('\\')) return fallback;
  if (/[\x00-\x1F\x7F]/.test(trimmed)) return fallback;
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return fallback;
  if (trimmed === '/login' || trimmed.startsWith('/login?') || trimmed.startsWith('/login/')) {
    return fallback;
  }
  return trimmed;
}
