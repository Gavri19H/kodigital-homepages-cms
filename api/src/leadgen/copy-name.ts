// The Studio ES5 generator can embed only helpers declared in the same file as registrationParts.
import { originalName } from "../public/leadgen/dynamic/r6-p14/form";
export { originalName };

// Page requests can supply an all-letter action id. Only the stored ending needs a digit.
export const isCopyId = (value: unknown): value is string => typeof value === "string" && /^[0-9a-z]{6}$/.test(value);

// Only privacy filters use this candidate. Matching and copying still require originalName.
// Track the last contiguous run in one pass, even for long chains of mixed endings.
export function protectedName(name: string, keepNumbered?: (base: string) => boolean): string {
  name = name.trim();
  const ending = /_c(?=[a-z]{0,5}\d)[a-z0-9]{5,6}|_?copy|_?\d|\(\d+\)|\s+\d?/gi;
  let start = 0, firstEnd = 0, end = 0;
  for (let match; (match = ending.exec(name)); ) {
    if (match.index !== end) {
      start = match.index;
      firstEnd = ending.lastIndex;
    }
    end = ending.lastIndex;
  }
  if (!start || end !== name.length) return name;
  // A number can belong to the protected key itself (e.g. addressline1_copy).
  if (keepNumbered?.(name.slice(0, firstEnd))) return name.slice(0, firstEnd);
  return name.slice(0, start);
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
