import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, afterEach, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import "../src/admin/leadgen/inspector/widgets/checkout";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { PaymentText } from "../src/public/leadgen/dynamic/l10/shared/texts";
import { paymentText } from "../src/public/leadgen/dynamic/l10/shared/texts";
import { projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { mediaUrl } from "../src/public/view-models/media-url";
import { SNAPSHOT_DIR } from "./helpers/sell-snapshot";
import { MiniNode, miniDocument, type MiniNode as Node } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
ensureDynamicRegistered();

// B1: the walk and walk-fit payment Checkouts (snapshot "Walk 39 payment", "WF P1 checkout_sheet") show no
// renewal/legal line today:
// the Checkout's Legal line above Pay, Secure line and Payment methods controls were not bound to their stored
// pay_look fields (keys K9a-12..16). Untouched = no write; one edit = one path; the visitor form shows the edit.
type Part = { type: string; question_id: string; props: Record<string, unknown>; children?: Part[] };
const file = SNAPSHOT_DIR + "/leadgen_sections.json";
const rows: { section_name: string; content_json: string | null }[] = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : [];
const flat = (nodes: Part[]): Part[] => nodes.flatMap(node => [node, ...flat(node.children ?? [])]);
const walkCheckouts = rows.filter(row => ["Walk 39 payment", "WF P1 checkout_sheet"].includes(row.section_name))
  .flatMap(row => flat(JSON.parse(row.content_json ?? "{}").components ?? []).filter(part => part.type === "Checkout"));
const entry = "part-checkout";
const id = (control: string) => entry + "/content/" + control;

interface Inspector {
  select(part: object): void;
  collect<T>(part: T): { record: T; changed: boolean };
  changes(): { control: string; path: string }[];
}
function panel() {
  const html = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: ["part-addon-offer", "part-plan-cards", entry] });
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

type Edit = { control: string; path: string; value: unknown; act(field: Node): void };
const press = (label: string) => (field: Node) =>
  field.querySelectorAll("button[data-insp-option]").find(button => button.getAttribute("data-insp-option") === label)!.click();
const type = (text: string) => (field: Node) => {
  const input = field.querySelector("[data-insp-input]")!;
  input.value = text;
  input.fire("input");
};
const LEGAL = "By subscribing, you authorise {site name} to charge you $29.99 every 4 weeks until you cancel.";
const edits: Edit[] = [
  { control: "guarantee-and-legal/legal-line-above-pay", path: "props.pay_look.legal_line_above", value: LEGAL, act: type(LEGAL) },
  { control: "guarantee-and-legal/secure-line", path: "props.pay_look.secure_line", value: "Secure 256-bit SSL encryption",
    act: type("Secure 256-bit SSL encryption") },
  { control: "payment-methods/wallet-buttons", path: "props.pay_look.wallet_buttons", value: "below_card", act: press("Below the card") },
  { control: "payment-methods/payment-method-picked-first", path: "props.pay_look.payment_method_picked", value: "card", act: press("Card") },
  { control: "payment-methods/card-brand-logos-in-the-card-field", path: "props.pay_look.card_brand_logos", value: true,
    act: field => { const input = field.querySelector("[data-insp-input]")!; input.checked = true; input.fire("change"); input.fire("input"); } },
];

const read = (record: object, path: string) => path.split(".").reduce<unknown>((at, key) => (at as Record<string, unknown> | undefined)?.[key], record);

it.skipIf(!walkCheckouts.length)("opens the walk and walk-fit payment Checkouts as the Checkout part and writes nothing untouched", () => {
  expect(walkCheckouts).toHaveLength(2);
  for (const part of walkCheckouts) {
    expect(entryForNode(part)).toBe(entry);
    expect(read(part, "props.pay_look")).toBeUndefined();
    const { client, document } = panel();
    client.select(part);
    for (const { control } of edits) expect(document.querySelector(`[data-insp-control="${id(control)}"]`), control).not.toBeNull();
    const untouched = client.collect(part);
    expect(untouched.changed).toBe(false);
    expect(JSON.stringify(untouched.record)).toBe(JSON.stringify(part));
    expect(client.changes()).toEqual([]);
  }
});

it.skipIf(!walkCheckouts.length).each(edits.map(edit => [edit.control, edit] as const))("%s: one edit writes exactly its stored field", (_name, edit) => {
  const part = walkCheckouts[0]!;
  const before = JSON.stringify(part);
  const { client, document } = panel();
  client.select(part);
  edit.act(document.querySelector(`[data-insp-control="${id(edit.control)}"]`)!);
  expect(client.changes().map(change => [change.control, change.path])).toEqual([[id(edit.control), edit.path]]);
  const { changed, record } = client.collect(part);
  expect(changed).toBe(true);
  expect(read(record, edit.path)).toEqual(edit.value);
  // Everything else is the stored part, byte for byte.
  const back = structuredClone(record) as Part;
  const look = back.props.pay_look as Record<string, unknown>;
  delete look[edit.path.split(".").pop()!];
  if (!Object.keys(look).length) delete back.props.pay_look;
  expect(JSON.stringify(back)).toBe(before);
  expect(validateCheckout(record)).toEqual([]);
  expect(JSON.stringify(part)).toBe(before);
});

// The visitor's payment form (l10/client/ui.ts) for the edited record, on the mini DOM as fbc-9a-19 drives it.
type PayUI = { pay: Node };
const { createPayUI } = await vi.importActual<{ createPayUI(el: Node, text: PaymentText, look?: object): PayUI }>(
  "../src/public/leadgen/dynamic/l10/client/ui");
afterEach(() => vi.unstubAllGlobals());

it.skipIf(!walkCheckouts.length)("the visitor sees the legal line the author typed, directly above Pay, with the site's name", () => {
  const { client, document: studio } = panel();
  const part = walkCheckouts[0]!;
  client.select(part);
  edits[0]!.act(studio.querySelector(`[data-insp-control="${id(edits[0]!.control)}"]`)!);
  const { record } = client.collect(part);
  const document = Object.assign(miniDocument(""), { title: "Walk Challenge" });
  vi.stubGlobal("document", document);
  const slot = document.root.appendChild(new MiniNode("div"));
  const before = createPayUI(slot, paymentText(), projectCheckout(part).props.pay_look);
  expect(slot.querySelector(".lg-dyn-pay-legal")).toBeNull();
  expect(before.pay).toBeTruthy();
  const after = document.root.appendChild(new MiniNode("div"));
  createPayUI(after, paymentText(), projectCheckout(record).props.pay_look);
  const form = after.querySelector(".lg-dyn-pay-form")!;
  const order = form.children.map(child => child.className);
  expect(form.querySelector(".lg-dyn-pay-legal")!.textContent)
    .toBe("By subscribing, you authorise Walk Challenge to charge you $29.99 every 4 weeks until you cancel.");
  expect(order.indexOf("lg-dyn-pay-legal")).toBe(order.indexOf("lg-dyn-pay-submit") - 1);
});
