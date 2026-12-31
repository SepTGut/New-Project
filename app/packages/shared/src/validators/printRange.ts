/**
 * Parses numeric selection range strings (e.g. `"1"`, `"1-4"`, `"4-1"`, `"1, 3, 7"`)
 * into a deduplicated, sorted array of 1-based item ordinals.
 */
export function parsePrintRange(input: string, maxNo?: number): number[] {
  const raw = String(input ?? '').trim();
  if (!raw) return [1];

  const cap = typeof maxNo === 'number' && Number.isFinite(maxNo) && maxNo > 0 ? Math.floor(maxNo) : undefined;
  const selected = new Set<number>();

  for (const part of raw.split(/[,;\s]+/)) {
    const token = part.trim();
    if (!token) continue;

    const dashIdx = token.indexOf('-');
    if (dashIdx > 0 && dashIdx < token.length - 1) {
      const left = Number.parseInt(token.slice(0, dashIdx), 10);
      const right = Number.parseInt(token.slice(dashIdx + 1), 10);
      if (Number.isFinite(left) && Number.isFinite(right)) {
        const start = Math.max(1, Math.min(left, right));
        const end = Math.max(left, right);
        const boundedEnd = cap !== undefined ? Math.min(end, cap) : end;
        for (let n = start; n <= boundedEnd; n += 1) {
          selected.add(n);
        }
      }
      continue;
    }

    const single = Number.parseInt(token, 10);
    if (Number.isFinite(single) && single >= 1) {
      if (cap === undefined || single <= cap) {
        selected.add(single);
      }
    }
  }

  if (selected.size === 0) return [1];
  return Array.from(selected).sort((a, b) => a - b);
}

/**
 * Chunks print items into fixed-size A4 sheets (default 4 cards/sheet) and pads
 * the trailing sheet with `null` blank T-card slots so cut lines align consistently.
 */
export function normalizeTCardPages<T>(
  items: readonly T[],
  cardsPerPage = 4
): Array<Array<T | null>> {
  const perPage = Math.max(1, Math.floor(cardsPerPage));
  if (items.length === 0) return [];

  const pages: Array<Array<T | null>> = [];
  for (let i = 0; i < items.length; i += perPage) {
    const page: Array<T | null> = [];
    for (let slot = 0; slot < perPage; slot += 1) {
      const item = items[i + slot];
      page.push(item === undefined ? null : item);
    }
    pages.push(page);
  }
  return pages;
}
