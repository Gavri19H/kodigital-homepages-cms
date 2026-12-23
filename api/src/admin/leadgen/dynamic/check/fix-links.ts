import type { CheckFinding, CheckModel, CheckTab } from "./traps";

const tabs: readonly CheckTab[] = ["content", "style", "animation", "action", "show when"];

function validId(id: unknown): id is string {
  return typeof id === "string" && /^[A-Za-z0-9_-]+$/.test(id);
}

export function fixUrl(f: CheckFinding, model: CheckModel): string {
  if (!validId(f.section)) {
    const quote = model.quote.public_id;
    return validId(quote) ? `/admin/leadgen/quotes/${encodeURIComponent(quote)}/edit` : "/admin/leadgen/quotes";
  }

  const section = `/admin/leadgen/sections/${encodeURIComponent(f.section)}/edit`;
  if (!validId(f.qid)) {
    // The Section's own tabs. "action" is a part's group "After", which the Section doesn't have.
    const tab = f.tab === "action" ? "content" : f.tab;
    return tab === "content" || tab === "timing" || tab === "show when" ? `${section}?tab=${encodeURIComponent(tab)}` : section;
  }

  // Studio's openTab maps the URL word to its catalogue label.
  const part = `${section}?q=${encodeURIComponent(f.qid)}`;
  return f.tab && tabs.includes(f.tab) ? `${part}&tab=${encodeURIComponent(f.tab)}` : part;
}
