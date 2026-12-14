import { OpnameItem } from '@app/shared/browser';

/**
 * Multi-token case-insensitive client search across Opname fields.
 * Explicitly excludes `item.foto` URLs so searching "http" never matches
 * Drive links (BLUEPRINT.md U6).
 */
export function filterOpnameItems(items: OpnameItem[], query: string): OpnameItem[] {
  const clean = query.trim().toLowerCase();
  if (!clean) return items;

  const tokens = clean.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return items;

  return items.filter((item) => {
    const haystack = [
      item.id,
      String(item.no),
      item.lokasi,
      item.kodeMaterial,
      item.spesification,
      item.description,
      item.by,
      item.statusLabel || item.status
    ]
      .join(' ')
      .toLowerCase();

    return tokens.every((tok) => haystack.includes(tok));
  });
}
