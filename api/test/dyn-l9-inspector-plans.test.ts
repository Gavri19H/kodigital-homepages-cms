import { spawnSync } from "node:child_process";
import { classicPickerScript } from "../src/admin/leadgen/dynamic/var-picker";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { mintPublicId } from "../src/leadgen/ids";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { projectCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { fillSpans, type VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page } from "./helpers/x06-a2-sqlite";

const sources = "/api/admin/leadgen/dyn/l8/checkout-sources";
const sections = "/api/admin/leadgen/sections";
const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const other = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAW";
const auction = "lga_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const picture = "2026/12/07/sleep-reset.webp";
const catalogue = {
  auctions: [{ id: auction, name: "Walking plans", offers: [offer, other] }],
  offers: [
    { id: other, name: "PayPro", products: [
      { key: "four", name: "Alternate offer name", addon: false }, { key: "week", name: "One week", addon: false },
      { key: "sleep", name: "Sleep Reset", addon: true },
    ] },
    { id: offer, name: "Stripe", products: [
      { key: "four", name: "Four weeks", addon: false }, { key: "twelve", name: "Twelve weeks", addon: false },
      { key: "bundle", name: "The Reset Bundle", addon: true },
    ] },
  ],
};

type Props = Partial<CheckoutProps> & { dyn?: { vars: { spans: Record<string, VarSpan> } } };
function checkout(props: Props) {
  return { type: "Checkout", question_id: "walking_plans", props };
}
type Checkout = ReturnType<typeof checkout>;
type Handle = (node: Checkout, root: MiniNode) => void;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1, l9]);
});
afterEach(__resetDynamicRegistryForTests);

function group() {
  return dynInspectorGroups().find(entry => entry.key === "checkout")!;
}

function labelled(root: MiniNode, name: string): MiniNode {
  const label = root.querySelectorAll("label").find(el => el.textContent.trim() === name);
  const field = label && root.querySelector("#" + label.getAttribute("for"));
  if (!field) throw new Error("Missing control " + name);
  return field;
}

function options(select: MiniNode) {
  return select.querySelectorAll("option").map(el => el.textContent);
}

function edit(field: MiniNode, value: string | boolean) {
  if (typeof value === "boolean") field.checked = value;
  else field.value = value;
  field.fire("change");
}

function mount(fetch: (url: string) => Promise<Response>, document = miniDocument('<body><div data-dyn-group="checkout">' + group().html() + "</div></body>"),
  sectionId?: string) {
  const root = document.querySelector('[data-dyn-group="checkout"]') ?? document.body!;
  const register = vi.fn<(key: string, impl: { populate: Handle; collect: Handle }) => void>();
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?quote_id=17");
  const openMediaPicker = vi.fn((target: { input: MiniNode; onpick(): void }) => {
    target.input.value = picture;
    Object.assign(target.input, { dispatchEvent: (event: Event) => target.input.fire(event.type) });
    target.onpick();
  });
  const mediaSrc = vi.fn((key: string) => "/media/" + key);
  runInNewContext("(function () {\n" + group().script + "\n}());", {
    window: { __LG_STUDIO_DYN__: { group: register }, location }, location, URLSearchParams, document,
    state: { public_id: sectionId }, fetch, openMediaPicker, mediaSrc, Event,
  });
  const impl = register.mock.calls[0]![1];
  let node: Checkout;
  const collect = () => impl.collect(node, root);
  root.addEventListener("input", collect);
  root.addEventListener("change", collect);
  return {
    root, document, openMediaPicker, mediaSrc, collect,
    populate(next: Checkout) { node = next; impl.populate(node, root); },
    field: (name: string) => labelled(root, name),
    item: (key: string) => root.querySelector('[data-l9-item="' + key + '"]')!,
    variants: () => root.querySelectorAll("[data-l9-variant]").map(el => el.getAttribute("data-l9-variant")),
  };
}

async function savedStudio(initial: Props) {
  const db = createDb("0084");
  onTestFinished(() => db.close());
  const created = await call(db, "POST", sections, {
    section_name: "Walking plans", headline_text: "Choose a plan", activity: "quote_funnel", vertical: "life",
    content_json: JSON.stringify({ components: [checkout(initial)] }),
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const id = String(created.json.public_id);
  const document = miniDocument(await page(db, "/admin/leadgen/sections/" + id + "/edit?inspector=1"));
  const state = JSON.parse(document.getElementById("lg-section-data")!.textContent);
  return { db, id, document, node: state.content.components[0] as Checkout };
}

it("serves the plan controls and item templates in the registered Checkout inspector and emits a parseable group", async () => {
  const { document } = await savedStudio({ source: { offer } });
  const root = document.querySelector('[data-studio-panel="content"] [data-dyn-group="checkout"]')!;
  expect(root.querySelector("[data-l9-plans-settings]")).toBeTruthy();
  const form = root.querySelector("[data-l9-plans-form]")!.content!;
  for (const name of ["Picked first", "Most popular"]) expect(labelled(form, name).tagName).toBe("SELECT");
  const product = root.querySelector("[data-l9-product-row]")!.content!;
  expect(product.querySelector("label")!.textContent.trim()).toBe("Show");
  expect(product.querySelector("input")!.getAttribute("type")).toBe("checkbox");
  const version = root.querySelector("[data-l9-version-row]")!.content!.querySelector("[data-l9-variant]")!;
  expect(version.querySelector("label")!.textContent.trim()).toBe("Picked first for");
  expect(version.querySelector("select")).toBeTruthy();
  const item = root.querySelector("[data-l9-item-row]")!.content!.querySelector("[data-l9-item]")!;
  expect(item.querySelectorAll("label").map(el => el.textContent)).toEqual(["Heading above the card", "Name shown", "Line under the name", "Name in the summary", "Badge",
    "Ribbon text", "After the visitor picks a plan other than", "An exit price list applies", "A discount code applies"]);
  expect(item.querySelectorAll("button").map(el => el.textContent)).toEqual([
    "+ Variable", "+ Variable", "+ Variable", "+ Variable", "+ Variable", "+ Variable", "Choose picture", "Remove picture",
  ]);

  // The older editor (?inspector=1) is served the script without the newer editor's own lines.
  const script = classicPickerScript(group().script);
  expect(document.querySelectorAll("script").some(el => el.textContent.includes(script))).toBe(true);
  const checked = spawnSync(process.execPath, ["--check"], { input: "(function () {\n" + script + "\n}());", encoding: "utf8" });
  expect(checked.status, checked.error?.message ?? checked.stderr).toBe(0);
  expect(script).toContain("openMediaPicker(");
  expect(script).toContain("'/usage'");
  expect(script).toContain("'/variants'");
  const allowed = new Set<keyof Props>(["source", "mode", "show", "plans_look", "products", "picked_first", "picked_first_by_variant",
    "most_popular", "popular_text", "price_shown", "items", "texts", "show_save_line", "timed_list", "dyn"]);
  for (const match of script.matchAll(/\bprops\.([a-z_]\w*)/g)) expect(allowed.has(match[1] as keyof Props)).toBe(true);
});

it("discovers versions on shared and variant pages and round-trips the choices, copy and media through the section API", async () => {
  const { db, id, document, node } = await savedStudio({
    source: { auction }, picked_first_by_variant: [{ label: "Old version", product: "four" }],
  });
  const d1 = env(db).DB;
  const quote = mintPublicId("quote");
  await d1.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Walk', 'quote_funnel', '[]')")
    .bind(quote).run();
  await d1.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (1, ?, 1, 'Walk')")
    .bind(mintPublicId("funnel")).run();
  for (const [i, label] of ["A", "B"].entries()) {
    await d1.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (?, ?, 1, ?)")
      .bind(i + 1, mintPublicId("funnel_variant"), label).run();
  }
  // A uses the section directly. Both versions also use it on the quote's shared page.
  for (const [variant, shared] of [[1, null], [null, 1]] as const) {
    await d1.prepare(`INSERT INTO leadgen_funnel_variant_sections (variant_id, quote_id, section_id, position)
      VALUES (?, ?, (SELECT id FROM leadgen_sections WHERE public_id = ?), 0)`).bind(variant, shared, id).run();
  }
  const fetch = vi.fn(async (url: string) => {
    if (url === sources) return Response.json(catalogue);
    const response = await call(db, "GET", url);
    return Response.json(response.json, { status: response.status });
  });
  const ui = mount(fetch, document, id);
  ui.populate(node);
  await vi.waitFor(() => expect(ui.variants()).toEqual(["A", "B", "Old version"]));
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([sources, sections + "/" + id + "/usage", "/api/admin/leadgen/quotes/" + quote + "/variants"]);
  expect(options(ui.field("Picked first"))).toEqual(["Four weeks", "Twelve weeks", "One week"]);
  expect(ui.field("Show Four weeks").checked).toBe(true);
  const retired = ui.field("Picked first for Old version").closest("[data-l9-variant]")!;
  expect(retired.getAttribute("data-l9-variant")).toBe("Old version");
  expect(retired.querySelector("[data-l9-retired]")!.hidden).toBe(false);
  expect(ui.field("Picked first for Old version").value).toBe("four");
  edit(ui.field("Picked first for Old version"), "");
  expect(ui.variants()).toEqual(["A", "B"]);
  expect(node.props).not.toHaveProperty("picked_first_by_variant");

  edit(ui.field("Show One week"), false);
  expect(options(ui.field("Most popular"))).toEqual(["None", "Four weeks", "Twelve weeks"]);
  expect(options(ui.field("Picked first for B"))).toEqual(["Same as above", "Four weeks", "Twelve weeks"]);
  edit(ui.field("Picked first"), "four");
  edit(ui.field("Most popular"), "twelve");
  edit(ui.field("Picked first for A"), "four");
  edit(ui.field("Picked first for B"), "twelve");
  const row = ui.item("four");
  expect(labelled(row, "Name shown").getAttribute("placeholder")).toBe("Four weeks");
  const copy = { name: "4週間プラン", note: "毎日の散歩", summary_name: "4 semanas", badge: "38% OFF" };
  edit(labelled(row, "Name shown"), copy.name);
  edit(labelled(row, "Line under the name"), copy.note);
  edit(labelled(row, "Name in the summary"), copy.summary_name);
  edit(labelled(row, "Badge"), copy.badge);
  row.querySelector("[data-l9-choose]")!.click();
  expect(ui.openMediaPicker).toHaveBeenCalledOnce();
  expect(ui.mediaSrc).toHaveBeenCalledWith(picture);
  expect(row.querySelector("img")!.getAttribute("src")).toBe(mediaUrl(picture));
  expect(row.querySelector("img")!.getAttribute("alt")).toBe(copy.name);
  expect(row.querySelector("img")!.hidden).toBe(false);
  const item = { ...copy, media: picture, media_alt: copy.name };
  const variants = [{ label: "A", product: "four" }, { label: "B", product: "twelve" }];
  expect(node.props).toMatchObject({ products: ["four", "twelve"], picked_first: "four", most_popular: "twelve", picked_first_by_variant: variants });
  expect(node.props.items).toEqual({ four: item });
  const content = { components: [node] };
  expect(validateSectionContent(content)).toEqual({ ok: true, errors: [], warnings: [] });
  const saved = await call(db, "PATCH", sections + "/" + id, { content_json: JSON.stringify(content) });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  const read = await call(db, "GET", sections + "/" + id);
  expect(read.status).toBe(200);
  expect(read.json.content_json).toEqual(content);
  const [stored] = (read.json.content_json as { components: [Checkout] }).components;
  // contract C26, L9a-13
  const projected = projectCheckout(stored).props;
  expect(projected).toEqual(projectCheckout(node).props);
  expect(projected.items).toEqual({ four: { ...item, media: mediaUrl(picture) } });
  ui.populate(stored);
  expect(ui.field("Show One week").checked).toBe(false);
  expect(ui.field("Picked first for B").value).toBe("twelve");
  expect(ui.item("four").querySelector("img")!.getAttribute("src")).toBe(mediaUrl(picture));
  ui.collect();
  expect(stored.props).toEqual(node.props);
});

it("filters each source and mode, keeps unchecked item copy and omits cleared settings", async () => {
  const ui = mount(async () => Response.json(catalogue));
  const node = checkout({ source: { auction }, products: ["four"], items: { four: { name: "Four!" } } });
  ui.populate(node);
  await vi.waitFor(() => expect(ui.item("four")).toBeTruthy());
  edit(ui.field("Offer from"), "offer:" + other);
  expect(options(ui.field("Picked first"))).toEqual(["Alternate offer name"]);
  edit(ui.field("Mode"), "one_tap");
  expect(options(ui.field("Picked first"))).toEqual(["Sleep Reset"]);
  expect(ui.field("Show Sleep Reset").checked).toBe(true);
  expect(node.props).not.toHaveProperty("products");
  edit(ui.field("Offer from"), "auction:" + auction);
  expect(options(ui.field("Picked first"))).toEqual(["The Reset Bundle", "Sleep Reset"]);
  expect(ui.item("four")).toBeNull();
  const row = ui.item("bundle");
  const name = labelled(row, "Name shown");
  row.querySelector("[data-l9-choose]")!.click();
  expect(node.props.items?.bundle).toEqual({ media: picture, media_alt: "The Reset Bundle" });
  edit(name, "Both guides");
  expect(node.props.items?.bundle?.media_alt).toBe("Both guides");
  edit(ui.field("Picked first"), "bundle");
  edit(ui.field("Most popular"), "bundle");
  edit(ui.field("Show The Reset Bundle"), false);
  expect(row.hidden).toBe(true);
  expect(node.props.products).toEqual(["sleep"]);
  expect(node.props.picked_first).toBeUndefined();
  expect(node.props.most_popular).toBeUndefined();
  edit(ui.field("Show Sleep Reset"), false);
  expect(node.props.products).toEqual([]);
  expect(ui.field("Picked first").disabled).toBe(true);
  edit(ui.field("Show Sleep Reset"), true);
  edit(ui.field("Show The Reset Bundle"), true);
  expect(node.props).not.toHaveProperty("products");
  expect(row.hidden).toBe(false);
  expect(name.value).toBe("Both guides");
  row.querySelector("[data-l9-remove]")!.click();
  expect(row.querySelector("img")!.hasAttribute("src")).toBe(false);
  expect(row.querySelector("img")!.hidden).toBe(true);
  expect(row.querySelector("[data-l9-remove]")!.hidden).toBe(true);
  edit(name, "");
  expect(node.props.items).toEqual({ four: { name: "Four!" } });
});

it("preserves saved choices while lookups are pending or unavailable and binds late results to the selected Checkout", async () => {
  let finishSources!: (response: Response) => void;
  let finishUsage!: (response: Response) => void;
  const ui = mount(url => new Promise<Response>(resolve => {
    if (url === sources) finishSources = resolve;
    else finishUsage = resolve;
  }), undefined, mintPublicId("section"));
  const earlier = checkout({ source: { auction }, items: { four: { name: "Original" } } });
  const selections = { picked_first_by_variant: [{ label: 'B "walk"', product: "sleep" }], picked_first: "sleep",
    most_popular: "sleep", items: { sleep: { media: picture, media_alt: "A sleeping walker" } } };
  const current = checkout({ source: { offer: other }, mode: "one_tap", ...selections });
  ui.populate(earlier);
  ui.populate(current);
  ui.collect();
  expect(current.props).toMatchObject(selections);
  finishSources(Response.json(catalogue));
  finishUsage(new Response(null, { status: 503 }));
  await vi.waitFor(() => expect(ui.root.querySelector("[data-l9-versions-status]")!.textContent).toContain("Could not load all versions"));
  expect(options(ui.field("Picked first"))).toEqual(["Sleep Reset"]);
  expect(ui.field('Picked first for B "walk"').value).toBe("sleep");
  expect(ui.root.querySelector("[data-l9-retired]")!.hidden).toBe(true);
  edit(labelled(ui.item("sleep"), "Name shown"), "Evening walks");
  expect(current.props.items?.sleep).toEqual({ ...selections.items.sleep, name: "Evening walks" });
  expect(earlier.props.items).toEqual({ four: { name: "Original" } });
});

it("switches to add-ons while products load and keeps a retired version until explicitly cleared", async () => {
  const id = mintPublicId("section");
  const usage = { variant_public_id: mintPublicId("funnel_variant"), quote_public_id: mintPublicId("quote"), variant_label: "Walk" };
  let respond!: (response: Response) => void;
  const fetch = vi.fn((url: string) => url === sources ? new Promise<Response>(resolve => { respond = resolve; }) :
    Promise.resolve(Response.json({ usage: { variants: [usage, usage] } })));
  const ui = mount(fetch, undefined, id);
  const retired = { label: "Spring", product: "four" };
  const node = checkout({ source: { auction }, products: ["four"], picked_first: "four", most_popular: "four",
    picked_first_by_variant: [{ label: "Walk", product: "twelve" }, retired] });
  ui.populate(node);
  await vi.waitFor(() => expect(ui.root.querySelector("[data-l9-versions-status]")!.hidden).toBe(true));
  expect(ui.variants()).toEqual(["Walk", "Spring"]);
  edit(ui.field("Mode"), "one_tap");
  expect(node.props.picked_first_by_variant).toEqual([retired]);
  respond(Response.json(catalogue));
  await vi.waitFor(() => expect(options(ui.field("Picked first"))).toEqual(["The Reset Bundle", "Sleep Reset"]));
  expect(node.props.products).toBeUndefined();
  expect(node.props.picked_first).toBeUndefined();
  expect(node.props.most_popular).toBeUndefined();
  const choices = ui.field("Picked first for Spring");
  expect(options(choices)).toEqual(["Same as above", "The Reset Bundle", "Sleep Reset"]);
  edit(choices, "");
  expect(ui.variants()).toEqual(["Walk"]);
  expect(node.props.picked_first_by_variant).toBeUndefined();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([sources, sections + "/" + id + "/usage"]);
});

it("uses the shared picker for product copy and keeps its binding distinct from the Checkout button's", async () => {
  const goal = { var: "answer:goal" };
  const fetch = vi.fn(async (url: string) => url === sources ? Response.json(catalogue) :
    Response.json({ groups: [{ group: "Visit", items: [{ id: "ready:day", label: "Today", valueType: "text" }] }] }));
  const ui = mount(fetch);
  const node = checkout({ source: { offer }, texts: { button: "Start {{v:s1}}" }, dyn: { vars: { spans: { s1: goal } } } });
  ui.populate(node);
  await vi.waitFor(() => expect(ui.item("four")).toBeTruthy());
  const row = ui.item("four");
  const note = labelled(row, "Line under the name");
  const button = row.querySelector('[data-dyn-var-target="' + note.id + '"]')!;
  expect(button.textContent).toBe("+ Variable");
  const dialog = ui.document.getElementById(button.getAttribute("aria-controls")!)!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
  note.value = "Day ";
  Object.assign(note, {
    selectionStart: note.value.length, selectionEnd: note.value.length,
    setRangeText: (text: string, start: number, end: number) => { note.value = note.value.slice(0, start) + text + note.value.slice(end); },
    insertAdjacentElement: (_position: string, chips: MiniNode) => note.parentNode!.appendChild(chips),
    dispatchEvent: (event: Event) => note.fire(event.type),
  });
  button.click();
  await vi.waitFor(() => expect(dialog.querySelector("[data-dyn-var-list] button")?.textContent).toBe("Today"));
  dialog.querySelector("[data-dyn-var-list] button")!.click();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([sources, "/api/admin/leadgen/dyn/variables?quote_id=17"]);
  const spans = node.props.dyn!.vars.spans;
  expect(fillSpans(node.props.items!.four!.note!, spans, ref => ref)).toBe("Day ready:day");
  expect(fillSpans(node.props.texts!.button!, spans, ref => ref)).toBe("Start answer:goal");
  edit(note, "");
  expect(node.props.items).toBeUndefined();
  expect(node.props.dyn!.vars.spans).toEqual({ s1: goal });
});
