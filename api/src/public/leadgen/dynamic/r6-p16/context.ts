import { pickerChange } from "../../../../admin/leadgen/inspector/widgets/r6/p16-bindings";
import { escapeHtml } from "../../../../admin/templates/layout";
import { CATALOGUE } from "../../../../admin/leadgen/inspector/catalogue.generated";
import { apiJson, type UiContext } from "../../../../admin/leadgen/ui";
import type { CatalogueControl } from "../../../../admin/leadgen/inspector/types";

export const screens = ["scr-funnel-offer-rules", "scr-answer-offer-map", "scr-connections", "scr-build-path"] as const;
export type Screen = typeof screens[number];
export const h = escapeHtml;
export const enc = encodeURIComponent;

export async function read<T>(c: UiContext, path: string): Promise<T> {
  const result = await apiJson<T>(c.env, "/api/admin/leadgen/" + path);
  if (!result.ok) throw new Error(result.error);
  return result.body;
}

interface Usage { quote_id: number; quote_public_id: string; quote_name: string; variant_public_id: string | null }
interface Version { id: number; public_id: string; variant_label: string; auction_id: number | null }
interface Funnel { public_id: string; funnel_name: string; variants: Version[] }
interface Quote { id: number; public_id: string; quote_name: string; funnels: Funnel[] }
export interface Scope {
  section: string; quotes: { id: number; public_id: string; name: string }[]; quote?: Quote; funnels: Funnel[];
  funnel?: Funnel; variant?: Version;
}

// A null variant is a shared page or a quote-wide pop-up. All of that quote's versions can use it.
export async function scopeFor(c: UiContext): Promise<Scope> {
  const section = c.req.query("section") ?? "";
  const requested = c.req.query("quote_id");
  let usage: Usage[] = [];
  if (section) {
    const result = await read<{ usage: { variants: Usage[]; rules: { id: number }[] } }>(c, "sections/" + enc(section) + "/usage");
    usage = result.usage.variants;
    if (result.usage.rules.length) {
      const targeted = await c.env.DB.prepare(`SELECT DISTINCT q.id AS quote_id, q.public_id AS quote_public_id,
        q.quote_name, v.public_id AS variant_public_id FROM leadgen_funnel_rules r
        JOIN leadgen_funnel_variants v ON v.id=r.variant_id JOIN leadgen_funnels f ON f.id=v.funnel_id
        JOIN leadgen_quotes q ON q.id=f.quote_id JOIN leadgen_sections s ON s.id=r.target_section_id
        WHERE s.public_id=? OR s.id=? ORDER BY q.quote_name,v.id`).bind(section,Number(section) || null).all<Usage>();
      usage = [...usage, ...targeted.results];
    }
  }
  const quotes = [...new Map(usage.map(u => [u.quote_public_id, { id: u.quote_id, public_id: u.quote_public_id, name: u.quote_name }])).values()];
  const use = requested ? quotes.find(q => q.public_id === requested || String(q.id) === requested) : quotes[0];
  const id = use?.public_id ?? (!section && requested);
  if (!id) return { section, quotes, funnels: [] };
  const quote = await read<Quote>(c, "quotes/" + enc(id));
  if (!section) quotes.push({ id: quote.id, public_id: quote.public_id, name: quote.quote_name });
  const versions = new Set(usage.filter(u => u.quote_id === quote.id).map(u => u.variant_public_id));
  const funnels = quote.funnels.map(f => ({ ...f,
    variants: f.variants.filter(v => !section || versions.has(null) || versions.has(v.public_id)),
  })).filter(f => f.variants.length);
  const selectedVersion = c.req.query("variant");
  const funnel = funnels.find(f => f.public_id === c.req.query("funnel"))
    ?? funnels.find(f => f.variants.some(v => v.public_id === selectedVersion)) ?? funnels[0];
  const variant = funnel?.variants.find(v => v.public_id === selectedVersion) ?? funnel?.variants[0];
  return { section, quotes, quote, funnels, funnel, variant };
}

export function control(screen: Screen, tab: string, label: string): CatalogueControl {
  const entry = CATALOGUE.find(e => e.id === screen)!;
  const c = entry.controls.flatMap(c => c.items ?? [c]).find(c => c.tab === tab && c.label === label);
  if (!c) throw new Error("Missing catalogue field " + screen + "/" + tab + "/" + label);
  return c;
}

// X5: declared under its own name (exported as field) so the Worker bundle's top-level names leave the classic
// pages' embedded functions as they were (test/dyn-x5-flag-off-bytes.test.ts).
function catalogueField(c: CatalogueControl, body: string, hidden = false): string {
  return `<div class="form-group" data-insp-control="${h(c.id)}"${hidden ? " hidden" : ""}>`
    + (c.label ? `<div class="form-label">${h(c.label)}</div>` : "") + body + "</div>";
}
export { catalogueField as field };

export function select(label: string, name: string, options: readonly (readonly [string, string])[], value: string, empty: string): string {
  return `<select class="form-select" name="${h(name)}" aria-label="${h(label)}" data-picker="${h(name)}"${options.length ? "" : " disabled"}>`
    + (options.length ? options.map(([v, text]) => `<option value="${h(v)}"${v === value ? " selected" : ""}>${h(text)}</option>`).join("")
      : `<option value="">${h(empty)}</option>`) + "</select>";
}

export function choices(scope: Scope, screen: Screen) {
  const labels = ["Quote", "Funnel", "Version"];
  const values = [
    select(labels[0]!, "quote_id", scope.quotes.map(q => [q.public_id, q.name]), scope.quote?.public_id ?? "", "No funnel uses this section"),
    select(labels[1]!, "funnel", scope.funnels.map(f => [f.public_id, f.funnel_name]), scope.funnel?.public_id ?? "", "No funnel"),
    select(labels[2]!, "variant", (scope.funnel?.variants ?? []).map(v => [v.public_id, v.variant_label]), scope.variant?.public_id ?? "", "No version"),
  ];
  return '<div class="p16-choices">' + values.map((input, i) => screen === screens[0] ? catalogueField(control(screen, "Rules", labels[i]!), input)
    : `<label class="form-group"><span class="form-label">${h(labels[i]!)}</span>${input}</label>`).join("") + "</div>";
}

export function linkHere(c: UiContext, changes: Record<string, string | null>): string {
  const url = new URL(c.req.url);
  url.searchParams.delete("inspector");
  for (const [key, value] of Object.entries(changes)) {
    if (value === null) url.searchParams.delete(key);
    else url.searchParams.set(key, value);
  }
  return url.pathname + url.search;
}

export function table(cols: readonly string[], rows: readonly (readonly string[])[]): string {
  return '<div class="table-wrapper"><table class="table"><thead><tr>' + cols.map(c => '<th scope="col">' + h(c) + '</th>').join("")
    + "</tr></thead><tbody>" + rows.map(row => "<tr>" + row.map(cell => "<td>" + h(cell) + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>";
}

// The inspector receives only escaped markup and data. Its event handlers ship with the
// widget, never in the response. Standalone bookmarks still own a complete document.
export interface PageBody { html: string; script?: string; panel?: Record<string, unknown> }
export function inInspector(c: UiContext): boolean {
  return c.req.query("panel") === "1" && c.req.query("inspector") !== "1";
}

export const selectScript = `
document.addEventListener('change', function (event) {
  var picker = event.target.closest('[data-picker]');
  if (!picker) return;
  var url = new URL(window.location.href);
  url.searchParams.delete('inspector');
${pickerChange}  window.location.assign(url.pathname + url.search);
});`;
