// S9 F5 "Move to the new engine" (draw-api v1 CR-S9-3): the compare token. It names exactly what the owner compared —
// the funnel's served version and each served section's revision tag — so the move can refuse a funnel that changed
// since. Pure and Worker-safe (no Node crypto): FNV-1a 64-bit over one canonical string.

/** Order-independent (sections sorted by id); changes when the version id or any section's revision changes. */
export function compareToken(i: { versionId: string; sections: { id: string; revision: string }[] }): string {
  const sections = i.sections.map(s => [s.id, s.revision]).sort(([a], [b]) => (a! < b! ? -1 : a! > b! ? 1 : 0));
  return "lm1-" + fnv1a64(JSON.stringify([i.versionId, sections]));
}

/** What a write is built from, as one short mark (Apply template and its Undo, frame-handlers.ts). */
export const stateToken = (...state: unknown[]): string => `"t-${fnv1a64(JSON.stringify(state))}"`;

function fnv1a64(text: string): string {
  let hash = 0xcbf29ce484222325n;
  for (let index = 0; index < text.length; index++) {
    hash ^= BigInt(text.charCodeAt(index));
    hash = (hash * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return hash.toString(16).padStart(16, "0");
}
