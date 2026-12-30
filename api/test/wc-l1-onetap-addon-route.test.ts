import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import "../src/admin/leadgen/inspector/widgets/checkout";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
ensureDynamicRegistered();

// Walk 41 coaching_upsell and Walk 42 exclusive_offer from the production snapshot store
// one-tap add-ons with the payment panel hidden (mode one_tap, show.payment false).
const snapshot = PROD_CONFIG_DIR + "/leadgen_sections.json";
type Part = { type: string; question_id: string; props: Record<string, unknown> & { texts?: Record<string, string> }; children?: Part[] };
type Row = { section_name: string; content_json: string | null };
function checkouts(nodes: Part[]): Part[] {
  return nodes.flatMap(node => [...(node.type === "Checkout" ? [node] : []), ...checkouts(node.children ?? [])]);
}
const rows: Row[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
const walkAddons = ["Walk 41 coaching_upsell", "Walk 42 exclusive_offer"].map(name => {
  const row = rows.find(item => item.section_name === name);
  return [name, row ? checkouts(JSON.parse(row.content_json ?? "{}").components ?? []) : []] as const;
});
const addon = "part-addon-offer";
const planCards = "part-plan-cards";

interface Inspector {
  select(part: object): void;
  collect<T>(part: T): { record: T; changed: boolean };
  changes(): { control: string; path: string }[];
}
function panel() {
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [addon, planCards, "part-checkout"] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2");
  const window = { addEventListener() {}, location, __LG_INSPECTOR__: undefined as unknown as Inspector, __LG_STUDIO_DYN__: {
    _groups: Object.create(null) as Record<string, unknown>,
    group(key: string, impl: unknown) { this._groups[key] = impl; },
  } };
  const fetch = async () => new Response("{}", { status: 404 });
  const scope = { window, document, location, URLSearchParams, fetch, Event, console, mediaSrc: mediaUrl };
  runInNewContext(dynInspectorGroups().find(group => group.key === "checkout")!.script, scope);
  runInNewContext(inspectorClientScript(), scope);
  return { document, client: window.__LG_INSPECTOR__ };
}
function shown(node: MiniNode | null): boolean {
  for (let at = node; at; at = at.parentNode as MiniNode | null) if (at.hidden) return false;
  return true;
}

it.skipIf(!rows.length).each(walkAddons)("%s opens as One-tap add-on and saves only the edited button or skip text", (_name, stored) => {
  expect(stored).toHaveLength(1);
  const part = stored[0]!;
  const before = JSON.stringify(part);
  expect(part.props).toMatchObject({ mode: "one_tap", show: { payment: false } });
  expect(entryForNode(part)).toBe(addon);
  expect(validateCheckout(part)).toEqual([]);
  for (const [suffix, key] of [["button-text", "button"], ["skip-text", "skip"]] as const) {
    const { client, document } = panel();
    client.select(part);
    expect(document.querySelector('[data-insp-entry="' + addon + '"]')!.hidden).toBe(false);
    expect(document.querySelector('[data-insp-entry="' + planCards + '"]')!.hidden).toBe(true);
    const untouched = client.collect(part);
    expect(untouched.changed).toBe(false);
    expect(JSON.stringify(untouched.record)).toBe(before);
    const field = document.querySelector('[data-insp-control="' + addon + "/content/" + suffix + '"]')!;
    expect(shown(field)).toBe(true);
    const input = field.querySelector("[data-insp-input]")!;
    expect(input.value).toBe(part.props.texts![key]);
    input.value = "Different wording";
    input.fire("input");
    const edited = client.collect(part);
    expect(client.changes().map(change => [change.control, change.path]))
      .toEqual([[addon + "/content/" + suffix, "props.texts." + key]]);
    expect(edited).toEqual({ changed: true,
      record: { ...part, props: { ...part.props, texts: { ...part.props.texts, [key]: "Different wording" } } } });
    expect(validateCheckout(edited.record)).toEqual([]);
    expect(JSON.stringify(part)).toBe(before);
  }
});

it("keeps a buy Checkout with its payment panel hidden on Plan cards and a regular Checkout on Checkout", () => {
  const source = { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" };
  const hidden = { plans: true, summary: false, payment: false, guarantee: false };
  expect(entryForNode({ type: "Checkout", props: { mode: "buy", source, show: hidden } })).toBe(planCards);
  expect(entryForNode({ type: "Checkout", props: { source, show: hidden } })).toBe(planCards);
  expect(entryForNode({ type: "Checkout", props: { mode: "one_tap", source, show: hidden } })).toBe(addon);
  expect(entryForNode({ type: "Checkout", props: { mode: "buy", source } })).toBe("part-checkout");
});
