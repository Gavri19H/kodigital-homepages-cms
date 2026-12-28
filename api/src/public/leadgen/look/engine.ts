// The one engine decision (draw-api v1 §4 decideEngine / readEngineMarker, §7). Owner: "the sections are, in the CMS
// logic, a designless card, and the theme define the design language" — a look is design only, so it never picks the
// page engine (CONTRACT §6 rule 4). This file is the only caller of usesDynamic (rule test dyn-look-i2-engine).
// registry.ts imports this file and this file imports registry.ts: both use the other only inside functions.
// Pure (no I/O) except writeEngineMarker; runs in the Worker and in tests.
import type { LeadgenPublicConfig } from "../config-dto";
import { usesDynamic } from "../dynamic/registry";

export type Engine = "dyn" | "classic";

export interface EngineInput {
  config: LeadgenPublicConfig;
  themeDyn?: Record<string, unknown> | null;
  /** How many packs the frame's progress style adds (a lane's style draws with the newer engine). */
  framePacks?: number;
  /** The funnel's stored engine marker (readEngineMarker). */
  marker?: boolean;
  /** Preview routes only: draws with the given engine, never stored. */
  previewOverride?: Engine;
}

/** The page engine: a preview override first, then the funnel's marker, then today's data rule over the config
 *  without its looks. */
export function decideEngine(i: EngineInput): Engine {
  if (i.previewOverride !== undefined) return i.previewOverride;
  if (i.marker === true) return "dyn";
  return usesDynamic(stripLooks(i.config), i.themeDyn) || (i.framePacks ?? 0) > 0 ? "dyn" : "classic";
}

/** True when the funnel's theme_json (stored text or parsed object) carries engine = "dyn". */
export function readEngineMarker(themeJson: unknown): boolean {
  let theme = themeJson;
  if (typeof theme === "string") {
    try {
      theme = JSON.parse(theme);
    } catch {
      return false;
    }
  }
  return isRecord(theme) && theme.engine === "dyn";
}

/** F5 "Move to the new engine" (S9), and the engine guard's "keep the engine" write (look/engine-guard.ts
 *  engineSwitchRefusal, slice 3.1f CR-S6-6: a funnel already on the newer engine that a save leaving a look in its
 *  place would otherwise move to the classic one, since looks never reach the decision; written before that save). No
 *  save path calls it otherwise: stores engine = "dyn" in the funnel's theme_json (`funnelId` = leadgen_funnels.id) with
 *  exactly one write, the one PUT /funnels/:id/theme makes (frame-handlers.ts). Every other theme_json key stays as
 *  stored (none → {engine}).
 *  Throws, writing nothing, when the funnel is missing or its theme_json is not a JSON object. */
export async function writeEngineMarker(db: D1Database, funnelId: string): Promise<void> {
  const row = await db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").bind(funnelId)
    .first<{ theme_json: string | null }>();
  if (row === null) throw new Error(`writeEngineMarker: no funnel ${funnelId}`);
  let theme: unknown = {};
  if (row.theme_json !== null && row.theme_json !== "") {
    try {
      theme = JSON.parse(row.theme_json);
    } catch {
      theme = undefined;
    }
  }
  if (!isRecord(theme)) throw new Error(`writeEngineMarker: funnel ${funnelId} theme_json is not a JSON object`);
  await db.prepare("UPDATE leadgen_funnels SET theme_json = ?, updated_at = MAX(updated_at + 1, unixepoch()) WHERE id = ?")
    .bind(JSON.stringify({ ...theme, engine: "dyn" }), funnelId).run();
}

/** The config without looks: `look` on a part (sections[].components[], through children) and `looks` at any depth.
 *  The same object when there is nothing to remove, so a page without looks decides exactly as before. */
export function stripLooks(config: LeadgenPublicConfig): LeadgenPublicConfig {
  return strip(config, "config") as LeadgenPublicConfig;
}

type Place = "config" | "section" | "part" | "other";

// Where the values under a key sit: the config's sections, a section's parts, a part's child parts, or anything else.
function below(place: Place, key: string): Place {
  if (place === "config" && key === "sections") return "section";
  if ((place === "section" && key === "components") || (place === "part" && key === "children")) return "part";
  return "other";
}

// The value itself when nothing below it is a look, else a copy without them (other keys keep their order).
function strip(value: unknown, place: Place): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) {
    let copy: unknown[] | undefined;
    value.forEach((item, index) => {
      const next = strip(item, place);
      if (next !== item) (copy ??= value.slice())[index] = next;
    });
    return copy ?? value;
  }
  let changed = false;
  const entries: [string, PropertyDescriptor][] = [];
  for (const key of Object.keys(value)) {
    if (key === "looks" || (place === "part" && key === "look")) {
      changed = true;
      continue;
    }
    // Descriptors, not values: a getter is kept and never run (stored configs are JSON and have none).
    const d = Object.getOwnPropertyDescriptor(value, key)!;
    if ("value" in d) {
      const item: unknown = d.value;
      const next = Array.isArray(item) ? strip(item, below(place, key)) : strip(item, "other");
      if (next !== item) { changed = true; d.value = next; }
    }
    entries.push([key, d]);
  }
  return changed ? Object.defineProperties({}, Object.fromEntries(entries)) : value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
