// A show-when the Section Studio Rules tab saves on a dynamic part
// (ui-section-studio.ts collectConditional writes node.conditional). The
// catalog parts already publish it (config-dto.ts projectCatalogComponent) and
// carry the engine's hide hook (presets.ts hydration data-lg-node). A dynamic
// part does the same through these two helpers: its config carries the rule so
// the engine's dependency pass evaluates it, and its client marks the part's
// host so render.ts applyComponentVisibility can hide and show it.

export function partRule(node: Record<string, unknown>): { conditional?: unknown } {
  return node.conditional === undefined ? {} : { conditional: node.conditional };
}

export function markRuleHost(comp: { question_id?: string; conditional?: unknown }, host: Element): void {
  if (comp.conditional !== undefined && comp.question_id) host.setAttribute("data-lg-node", comp.question_id);
}
