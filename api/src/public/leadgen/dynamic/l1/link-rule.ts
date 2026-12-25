// The words of the visitor's link, under their ready-made names. Apart from rule-refs.ts, so that
// the packs which read that file keep their bytes.
export const LINK_READY = /^ready:(ad_(first|latest)|click)_/;
const LINK_RULE = /^dyn:l1:ready_(ad_(first|latest)|click)_/;

export function hasLinkRule(value: unknown): boolean {
  if (value === null || typeof value !== "object") return false;
  const { when } = value as { when?: unknown };
  return (typeof when === "string" && LINK_RULE.test(when)) || Object.values(value).some(hasLinkRule);
}
