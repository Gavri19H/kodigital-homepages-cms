import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-offers";
import "../src/admin/leadgen/inspector/widgets/checkout";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
ensureDynamicRegistered();

// WF P1 checkout_sheet (walk-fit) from the production snapshot: a payment-only
// Checkout whose own exit price list times the Pay amount (l9/client/pay.ts:73).
const snapshot = PROD_CONFIG_DIR + "/leadgen_sections.json";
type Part = { type: string; question_id: string; props: Record<string, unknown>; children?: Part[] };
type Row = { section_name: string; content_json: string | null };
function checkouts(nodes: Part[]): Part[] {
  return nodes.flatMap(node => [...(node.type === "Checkout" ? [node] : []), ...checkouts(node.children ?? [])]);
}
const rows: Row[] = existsSync(snapshot) ? JSON.parse(readFileSync(snapshot, "utf8")) : [];
const sheetRow = rows.find(row => row.section_name === "WF P1 checkout_sheet");
const stored = sheetRow ? checkouts(JSON.parse(sheetRow.content_json ?? "{}").components ?? []) : [];

interface Inspector {
  select(part: object): void;
  collect<T>(part: T): { record: T; changed: boolean };
  changes(): { control: string; path: string }[];
}

function panel(entry: string) {
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [entry] });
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

it.skipIf(!stored.length)("saves the payment sheet's own timed price list from the Offer from slot, and nothing else", () => {
  expect(stored).toHaveLength(1);
  const part = stored[0]!;
  const before = JSON.stringify(part);
  expect(part.props.timed_list).toEqual({ list: "exit_discount", timer: "t1" });
  expect(part.props.show).toMatchObject({ plans: false, payment: true });
  expect(entryForNode(part)).toBe("part-checkout");
  expect(validateCheckout(part)).toEqual([]);

  const { client, document } = panel("part-checkout");
  client.select(part);
  const untouched = client.collect(part);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  expect(client.changes()).toEqual([]);

  const slot = document.querySelector('[data-insp-entry="part-checkout"] [data-insp-widget-slot="checkout"]')!;
  const list = slot.querySelector("#l9-timed-list")!;
  expect(shown(list)).toBe(true);
  // INT-M19 ruling: shown in plain words, and only for a payment-only Checkout.
  expect(slot.querySelector("[data-l9-timed]")!.querySelector("legend")!.textContent).toBe("Sale price until a timer ends");
  expect(list.value).toBe("exit_discount");
  const option = list.appendChild(document.createElement("option"));
  option.value = "summer_sale";
  option.textContent = "Summer sale";
  list.value = "summer_sale";
  list.fire("change");

  const edited = client.collect(part);
  expect(edited.changed).toBe(true);
  expect(client.changes().map(change => [change.control, change.path]))
    .toEqual([["part-checkout/content/offer-from", "props.timed_list"]]);
  expect(edited.record).toEqual({ ...part, props: { ...part.props, timed_list: { list: "summer_sale", timer: "t1" } } });
  expect(validateCheckout(edited.record)).toEqual([]);
  expect(JSON.stringify(part)).toBe(before);
});

// INT-M19 ruling: every other Checkout keeps the catalogue's single Offer-from select.
it.skipIf(!stored.length)("keeps only the Offer from select for a Checkout that shows its plans", () => {
  const part = JSON.parse(JSON.stringify(stored[0]!)) as typeof stored[number];
  part.props.show = { ...(part.props.show as Record<string, unknown>), plans: true };
  const before = JSON.stringify(part);
  const { client, document } = panel("part-checkout");
  client.select(part);
  const slot = document.querySelector('[data-insp-entry="part-checkout"] [data-insp-widget-slot="checkout"]')!;
  expect(shown(slot.querySelector("#l9-source"))).toBe(true);
  expect(shown(slot.querySelector("#l9-timed-list"))).toBe(false);
  expect(slot.children.filter(child => !child.hidden)).toHaveLength(1);
  expect(client.collect(part).changed).toBe(false);
  expect(JSON.stringify(part)).toBe(before);
});

it("lets the part-checkout Offer from widget write props.timed_list", () => {
  const binding = spec.bindings["part-checkout/content/offer-from"];
  expect(binding).toMatchObject({ kind: "widget", widget: "checkout" });
  expect(binding?.kind === "widget" && binding.owns).toContain("props.timed_list");
});
