// A section's revision tag (sent as ETag, checked from If-Match on PATCH /sections/:id).
// It hashes every stored column a save can change, both versions and the save time, read
// from the API shape (sections-handlers.ts sectionRowToApi). The Studio page and the PATCH
// handler both hash that same shape, so any write made after the editor opened the section
// changes the tag and the stale save is refused instead of overwriting it.
const SECTION_REVISION_KEYS = [
  "section_name", "activity", "vertical", "headline_text", "subheadline_text", "image_json",
  "content_json", "continue_mode", "design_overrides_json", "address_validation_enabled", "status",
  "display_mode", "continue_timing", "dyn", "content_version", "section_mapping_version", "updated_at",
] as const;

export async function sectionRevision(section: object): Promise<string> {
  const record = section as Record<string, unknown>;
  const text = JSON.stringify(SECTION_REVISION_KEYS.map(key => record[key] ?? null));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  return '"s-' + Array.from(digest.slice(0, 16), byte => byte.toString(16).padStart(2, "0")).join("") + '"';
}

// The edge can weaken a tag (W/"..."). Same comparison as the progress route (l6/progress-handlers.ts).
export function sectionTagMatches(ifMatch: string, tag: string): boolean {
  return ifMatch.split(",").some(item => item.trim().replace(/^W\//, "") === tag);
}

export const SECTION_CHANGED_MESSAGE =
  "Someone else saved this section after you opened it, so nothing was saved. Reload to see their change, then make your edit again.";
