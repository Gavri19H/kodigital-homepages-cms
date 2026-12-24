// A section's revision tag (sent as ETag, checked from If-Match on PATCH /sections/:id).
// The tag holds one short hash per column a save can change, read from the API shape
// (sections-handlers.ts sectionRowToApi). The Studio page and the PATCH handler hash that
// same shape. A save is refused only when a column it changes was changed by someone else
// after the editor opened the section; edits to different columns merge.
// [tag part, API key, stored column]
const SECTION_REVISION_PARTS = [
  ["section_name", "section_name", "section_name"],
  ["activity", "activity", "activity"],
  ["vertical", "vertical", "vertical"],
  ["headline_text", "headline_text", "headline_text"],
  ["subheadline_text", "subheadline_text", "subheadline_text"],
  ["image_json", "image_json", "image_json"],
  ["content_json", "content_json", "content_json"],
  ["continue_mode", "continue_mode", "continue_mode"],
  ["design_overrides_json", "design_overrides_json", "design_overrides_json"],
  ["address_validation_enabled", "address_validation_enabled", "address_validation_enabled"],
  ["status", "status", "status"],
  ["display_mode", "display_mode", "display_mode"],
  ["continue_timing", "continue_timing", "continue_timing_json"],
  ["dyn", "dyn", "dyn_json"],
  // Answer maps and offer choices live in their own tables; every write to them bumps this version.
  ["maps", "section_mapping_version", "section_mapping_version"],
] as const;

// PATCH body field -> the tag part it changes.
const FIELD_PART: Record<string, string> = {
  image: "image_json", content: "content_json", design_overrides: "design_overrides_json",
  answer_maps: "maps", selected_offers: "maps",
};

async function partHash(value: unknown): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value ?? null))));
  return Array.from(digest.slice(0, 4), byte => byte.toString(16).padStart(2, "0")).join("");
}

async function revisionParts(section: object): Promise<string[]> {
  const record = section as Record<string, unknown>;
  return Promise.all(SECTION_REVISION_PARTS.map(([, key]) => partHash(record[key])));
}

// The section routes take the mark of a batch's undo from here, beside the revision they check.
export { undoesTo } from "./record-etag";

export async function sectionRevision(section: object): Promise<string> {
  return '"s-' + (await revisionParts(section)).join(".") + '"';
}

// The tag parts the PATCH fields change (each known part once).
export function sectionPartsFor(fields: readonly string[]): string[] {
  const known = new Set<string>(SECTION_REVISION_PARTS.map(([part]) => part));
  return [...new Set(fields.map(field => FIELD_PART[field] ?? field).filter(part => known.has(part)))];
}

// True when every changed part still has the value the client opened. The edge can
// weaken a tag (W/"..."), as on the progress route (l6/progress-handlers.ts).
export async function sectionPartsMatch(ifMatch: string, section: object, parts: readonly string[]): Promise<boolean> {
  const current = await revisionParts(section);
  return ifMatch.split(",").some(item => {
    const tag = item.trim().replace(/^W\//, "");
    const opened = /^"s-[0-9a-f.]+"$/.test(tag) ? tag.slice(3, -1).split(".") : [];
    if (opened.length !== current.length) return false;
    return parts.every(part => {
      const i = SECTION_REVISION_PARTS.findIndex(([name]) => name === part);
      return opened[i] === current[i];
    });
  });
}

// For the Studio: `tag` with the content part of `from`. A save of the content alone never takes over the parts it did
// not look at, so somebody else's newer headline is still refused later.
export const SECTION_CONTENT_TAG = `function lgContentTag(tag, from) {
    var at = ${SECTION_REVISION_PARTS.findIndex(([part]) => part === "content_json")};
    var to = String(tag || '').split('.'), next = String(from || '').split('.');
    if (to.length !== next.length || to.length <= at) { return from || tag; }
    to[at] = next[at];
    return to.join('.');
  }`;

// The in-write guard. The PATCH rewrites the whole row from the copy it read, so every
// stored column (not only the changed ones) must still hold that copy's value when the
// batch runs; a write that landed in between is refused, never overwritten.
export function sectionGuardColumns(row: object): { column: string; value: unknown }[] {
  const record = row as Record<string, unknown>;
  return [...SECTION_REVISION_PARTS.map(([, , column]) => column), "content_version"]
    .filter(column => column in record)
    .map(column => ({ column, value: record[column] ?? null }));
}

// It names nobody: the newer save can be this person's own, stored while its answer got lost on the way back.
export const SECTION_CHANGED_MESSAGE =
  "This section was saved after you opened it. Reload to see what is stored, then make your edit again.";
