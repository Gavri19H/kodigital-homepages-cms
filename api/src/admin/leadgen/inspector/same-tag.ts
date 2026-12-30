/** A server on the way may mark a version tag as weak (W/ in front): it is the same version. Embedded in the editor's scripts. */
export function sameTag(a: unknown, b: unknown): boolean {
  function bare(tag: unknown) { return String(tag).trim().replace(/^W\//, ""); }
  return bare(a) === bare(b);
}
