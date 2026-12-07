import type { ConnectorsArea } from "../shared/model";
import { validateConnectorsArea } from "../shared/validate";

interface LoadedArea {
  quoteId: number;
  area: ConnectorsArea;
}

const TTL_MS = 30_000;
const caches = new WeakMap<D1Database, Map<string, { loaded: LoadedArea; expires: number; generation: number }>>();
// An admin save in this isolate bumps its quote's generation. Cached and
// in-flight reads from an older generation are not reused after the save.
const generations = new Map<string, number>();
let lastGeneration = 0;

export function forgetConnectorsArea(quotePublicId: string): void {
  generations.set(quotePublicId, ++lastGeneration);
}

export async function loadConnectorsArea(db: D1Database, quotePublicId: string): Promise<LoadedArea | null> {
  let cache = caches.get(db);
  if (!cache) {
    cache = new Map();
    caches.set(db, cache);
  }
  const now = Date.now();
  const generation = generations.get(quotePublicId) ?? 0;
  const hit = cache.get(quotePublicId);
  if (hit && hit.expires > now && hit.generation === generation) return hit.loaded;
  // Entries are inserted in expiry order. Also release expired settings for
  // quotes that stop receiving events.
  for (const [id, entry] of cache) {
    if (entry.expires > now) break;
    cache.delete(id);
  }

  const row = await db.prepare(`
    SELECT q.id, s.json FROM leadgen_quotes q
    JOIN leadgen_dyn_quote_settings s ON s.quote_id = q.id AND s.area = 'connectors'
    WHERE q.public_id = ?
  `).bind(quotePublicId).first<{ id: number; json: string }>();
  if (!row) return null;
  try {
    const area: unknown = JSON.parse(row.json);
    // The save route rejects new mappings to hidden answers. Older mappings
    // can still deliver their public fields after the handler drops those refs.
    if (validateConnectorsArea(area, { secretAnswerKeys: [] }).length > 0) {
      cache.delete(quotePublicId);
      return null;
    }
    const loaded = { quoteId: row.id, area: area as ConnectorsArea };
    // Two concurrent misses can have loaded the same quote.
    cache.delete(quotePublicId);
    if ((generations.get(quotePublicId) ?? 0) === generation) {
      cache.set(quotePublicId, { loaded, expires: Date.now() + TTL_MS, generation });
    }
    return loaded;
  } catch {
    cache.delete(quotePublicId);
    return null;
  }
}
