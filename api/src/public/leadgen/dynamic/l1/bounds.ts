export const VALUE_RULE = /^dyn:l1:(calc|timer)_/;
// The Studio stores a comparison number typed for a calculation or timer as text ("5.5"),
// which the page's comparison never matches. Read such a number as the number it is.
// "is", "is not", "one of" and "not one of" too (W2-H: Walk 12 "calc_c17 is 1" stayed hidden
// at 1): a calculation reads every numeric-looking value as a number (l1/calc.ts normalizeLeaf).
const numericText = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && isFinite(+value);
export function numberBounds(node: unknown): void {
  if (node && typeof node === "object") {
    const rule = node as { when?: unknown; op?: unknown; value?: unknown; values?: unknown };
    if (typeof rule.when === "string" && VALUE_RULE.test(rule.when)) {
      if (/^([gl]te?|n?eq)$/.test(rule.op as string) && numericText(rule.value)) rule.value = +rule.value;
      if (/^(not_)?in$/.test(rule.op as string) && Array.isArray(rule.values)) {
        rule.values = rule.values.map(value => numericText(value) ? +value : value);
      }
    }
    Object.values(node).forEach(numberBounds);
  }
}
