import type { ConnectorsArea } from "../shared/model";
import { validateConnectorsArea } from "../shared/validate";
import { linkRows, loadPersonalValues, personalParameters, type PersonalValues } from "../../../personal-answers";
import { usesGoogleAnalytics } from "./personal";

interface LoadedArea {
  quoteId: number;
  area: ConnectorsArea;
  testAll: boolean;
  /** Only where Google Analytics is connected or links fill answers; null when the screens could not be read. */
  personal?: PersonalValues | null;
  personalParameters?: string[];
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

function marksEveryVisit(flow: string | null): boolean {
  if (flow === null) return false;
  try {
    return JSON.parse(flow)?.test_all === true;
  } catch {
    return false;
  }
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
    SELECT q.id, s.json, f.json AS flow_json FROM leadgen_quotes q
    JOIN leadgen_dyn_quote_settings s ON s.quote_id = q.id AND s.area = 'connectors'
    LEFT JOIN leadgen_dyn_quote_settings f ON f.quote_id = q.id AND f.area = 'flow'
    WHERE q.public_id = ?
  `).bind(quotePublicId).first<{ id: number; json: string; flow_json: string | null }>();
  if (!row) return null;
  try {
    const area: unknown = JSON.parse(row.json);
    // The save route rejects new mappings to hidden answers. Older mappings
    // can still deliver their public fields after the handler drops those refs.
    if (validateConnectorsArea(area, { secretAnswerKeys: [] }).length > 0) {
      cache.delete(quotePublicId);
      return null;
    }
    const rows = linkRows(row.flow_json);
    // With no screens read (null) this names every link parameter that fills an answer.
    const reads = usesGoogleAnalytics(area as ConnectorsArea) || personalParameters(rows, null).length > 0;
    const personal = reads ? await loadPersonalValues(db, row.id).catch(() => null) : null;
    const loaded = {
      quoteId: row.id, area: area as ConnectorsArea, testAll: marksEveryVisit(row.flow_json),
      ...(reads && { personal, personalParameters: personalParameters(rows, personal) }),
    };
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
