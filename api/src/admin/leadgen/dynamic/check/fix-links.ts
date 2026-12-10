import type { CheckFinding, CheckModel, CheckTab } from "./traps";

const tabs: readonly CheckTab[] = ["content", "style", "animation", "action"];

function validId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]+$/.test(id);
}

export function fixUrl(f: CheckFinding, model: CheckModel): string {
  if (!validId(f.section)) {
    const quote = model.quote.public_id;
    return validId(quote) ? `/admin/leadgen/quotes/${encodeURIComponent(quote)}/edit` : "/admin/leadgen/quotes";
  }

  const section = `/admin/leadgen/sections/${encodeURIComponent(f.section)}/edit`;
  if (!validId(f.qid)) return section;

  // ui-sections.ts:1023 enables V2. Studio's openTab (ui-section-studio.ts:4825) maps the URL word to its catalogue label.
  const part = `${section}?inspector=2&q=${encodeURIComponent(f.qid)}`;
  return f.tab && tabs.includes(f.tab) ? `${part}&tab=${encodeURIComponent(f.tab)}` : part;
}
