// The Studio ES5 generator can embed only helpers declared in the same file as registrationParts.
import { originalName } from "../public/leadgen/dynamic/r6-p14/form";
export { originalName };

// Page requests can supply an all-letter action id. Only the stored ending needs a digit.
export const isCopyId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-z]{6}$/.test(value);

// Older part copies may be nested or copied again with a new id. Only privacy
// filters may infer a contact from these ambiguous names.
export function protectedName(name: string): string {
  for (;;) {
    const base = originalName(name).replace(/_copy[0-9]*$/, "").trim();
    if (!base || base === name) return name;
    name = base;
  }
}

// Shared with the ES5 Studio island. Page copies need the same result in every
// section, so encode all-letter ids deterministically (26^6 fits in 6 * 36^5).
export function copiedName(base: string, id: string, taken: (name: string) => boolean, limit: number): string {
  if (!/[0-9]/.test(id)) {
    var number = 0;
    for (var i = 0; i < id.length; i++) number = number * 26 + id.charCodeAt(i) - 97;
    id = ("000000" + number.toString(36)).slice(-6);
  }
  // Leave room for derived fields and counters. Preserve the date hint used by Meta.
  var hint = base.match(/birth|dob/i) || base.match(/born/i);
  for (var n = 1; ; n++) {
    var suffix = "_c" + id + (n === 1 ? "" : "_" + n);
    var size = Math.min(44, limit - suffix.length);
    var stem = base.slice(0, size);
    if (hint && stem.indexOf(hint[0]) < 0) stem = stem.slice(0, size - hint[0].length - 1) + "_" + hint[0];
    if (!taken(stem + suffix)) return stem + suffix;
  }
}
