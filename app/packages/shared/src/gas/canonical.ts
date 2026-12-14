/**
 * Deterministic JSON serialization with recursively sorted object keys.
 * Matches `webhookCanonicalJson_()` in both `Opname/src/Webhook.gs` and
 * `WPL/apps-script/src/Webhook.gs`, as well as `scripts/verify-gas-webhooks.mjs`.
 */
export function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null';
  if (typeof value === 'function' || typeof value === 'symbol') return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (value instanceof Date) return JSON.stringify(value);

  if (Array.isArray(value)) {
    const items = value.map((elem) => {
      if (elem === undefined || typeof elem === 'function' || typeof elem === 'symbol') {
        return 'null';
      }
      return canonicalJson(elem);
    });
    return `[${items.join(',')}]`;
  }

  const record = value as Record<string, unknown>;
  const keys = Object.keys(record).sort();
  const parts: string[] = [];
  for (const key of keys) {
    const v = record[key];
    if (v === undefined || typeof v === 'function' || typeof v === 'symbol') {
      continue;
    }
    parts.push(`${JSON.stringify(key)}:${canonicalJson(v)}`);
  }
  return `{${parts.join(',')}}`;
}
