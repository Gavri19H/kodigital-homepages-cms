import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { dynThemeTabSections } from "../src/admin/leadgen/dynamic/slots";
import { dynInspectorGroupsFor, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { CLASSIC_VAR_PICKER_SCRIPT } from "../src/admin/leadgen/dynamic/var-picker";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { paymentTextDefaults } from "../src/public/leadgen/dynamic/l10/shared/texts";
import * as l9 from "../src/public/leadgen/dynamic/l9";
import { projectCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { fillSpans, type VarSpan } from "../src/public/leadgen/dynamic/shared/variables";
import { miniDocument, type MiniEvent, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, page } from "./helpers/x06-a2-sqlite";

const sourcesPath = "/api/admin/leadgen/dyn/l8/checkout-sources";
const sectionsPath = "/api/admin/leadgen/sections";
const auction = "lga_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const sources = {
  auctions: [{ id: auction, name: "Walk checkout", offers: [offer] }],
  offers: [{ id: offer, name: "Walk & run", products: [], price_lists: [], provider: "stripe", mode: "test" }],
};
const copyLabels = ["Button text", "Skip text", "Most popular text", "Guarantee text", "Discount line", "Total text", "Save line"];
const visitorCopy = [
  { key: "unit", label: "Unit text", placeholder: "per day", authored: "al día" },
  // contract C5 messages, L9a-20: these three rows now carry the catalogue's "Shown when" labels in Loading problems.
  { key: "load_error", label: "Prices did not load", placeholder: "Prices could not load. Please try again.", authored: "No se pudieron cargar los precios." },
  { key: "retry", label: "Prices: retry button", placeholder: "Retry", authored: "Reintentar" },
  { key: "no_offer", label: "No offer available", placeholder: "This offer isn't available right now.", authored: "Esta oferta no está disponible." },
  { key: "plans_label", label: "Plans label", placeholder: "Plans", authored: "Planes" },
] as const;
type Props = Partial<CheckoutProps> & { dyn?: { vars?: { spans: Record<string, VarSpan> }; [key: string]: unknown } };

function checkout(props: Props) {
  return { type: "Checkout", question_id: "walk_checkout", props };
}
type Node = ReturnType<typeof checkout>;
type Handler = (node: Node, root: MiniNode) => void;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l1, l9]);
});
afterEach(__resetDynamicRegistryForTests);

function group() {
  const group = dynInspectorGroupsFor(false).find(entry => entry.key === "checkout" && entry.lane === "l9");
  if (!group) throw new Error("Missing Checkout inspector");
  return group;
}

function control(root: MiniNode, name: string) {
  const label = root.querySelectorAll("label").find(el => el.childNodes
    .filter(child => !["INPUT", "SELECT", "TEXTAREA", "BUTTON"].includes(child.tagName))
    .map(child => child.textContent).join("").trim() === name);
  const id = label?.getAttribute("for");
  const field = id ? root.querySelector("#" + id) : label?.querySelector("input,select,textarea");
  if (!field) throw new Error("Missing labelled control: " + name);
  return field;
}

async function savedStudio() {
  const db = createDb("0084");
  onTestFinished(() => db.close());
  const created = await call(db, "POST", sectionsPath, {
    section_name: "Walk checkout", headline_text: "Choose a plan", activity: "quote_funnel", vertical: "life",
    content_json: JSON.stringify({ components: [checkout({ source: { offer } })] }),
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const id = created.json.public_id;
  const document = miniDocument(await page(db, "/admin/leadgen/sections/" + id + "/edit?inspector=1&quote_id=17"));
  return { db, id, document };
}

// mini-dom supplies the DOM tree. Model the native textbox behavior used by the picker.
function prepareTextControl(field: MiniNode) {
  let value = field.value;
  Object.defineProperty(field, "value", {
    get: () => value,
    set: (next: string) => { value = field.tagName === "TEXTAREA" ? next.replace(/\r\n?/g, "\n") : next.replace(/[\r\n]/g, ""); },
  });
  Object.assign(field, {
    selectionStart: null, selectionEnd: null,
    setRangeText: (token: string, start: number, end: number) => {
      field.value = value.slice(0, start) + token + value.slice(end);
    },
    insertAdjacentElement: (_position: string, row: MiniNode) => {
      const parent = field.parentNode!;
      row.parentNode = parent;
      parent.childNodes.splice(parent.childNodes.indexOf(field) + 1, 0, row);
    },
    dispatchEvent: (event: Event) => {
      const stop = (ev: MiniEvent) => ev.stopPropagation();
      if (!event.bubbles) field.addEventListener(event.type, stop);
      field.fire(event.type);
      if (!event.bubbles) field.removeEventListener(event.type, stop);
    },
  });
}

function mount(
  fetch: (url: string) => Promise<Response>,
  document = miniDocument("<body>" + studioDynInspectorPanels().content + "</body>"),
) {
  const register = vi.fn<(key: string, impl: { populate: Handler; collect: Handler }) => void>();
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?quote_id=17");
  const window = { __LG_STUDIO_DYN__: { group: register }, location };
  const root = document.querySelector('[data-dyn-group="checkout"]')!;
  root.querySelectorAll('input[type="text"],textarea').forEach(prepareTextControl);
  runInNewContext("(function () {\n" + group().script + "\n}());", { document, window, location, URLSearchParams, URL, Event, fetch });
  expect(register.mock.calls.map(([key]) => key)).toEqual(["checkout"]);
  const impl = register.mock.calls[0]![1];
  const pickerButton = root.querySelector("[data-dyn-var-target]")!;
  const dialog = document.getElementById(pickerButton.getAttribute("aria-controls")!)!;
  Object.assign(dialog, { showModal: () => dialog.setAttribute("open", ""), close: () => dialog.removeAttribute("open") });
  root.hidden = false;
  return {
    root, dialog, field: (name: string) => control(root, name),
    populate: (node: Node) => impl.populate(node, root),
    collect: (node: Node) => impl.collect(node, root),
  };
}

it("serves the Checkout content group, labelled controls and picker targets on a saved section", async () => {
  const { document } = await savedStudio();
  const root = document.querySelector('[data-studio-panel="content"] [data-dyn-group="checkout"]')!;
  expect(root.getAttribute("data-dyn-types")).toBe("Checkout");
  expect(root.getAttribute("data-dyn-target")).toBe("component");
  expect(root.querySelector(".studio-panel-eyebrow")?.textContent).toBe("Checkout");
  const { script } = group();
  expect(document.querySelectorAll("script").some(el => el.textContent.includes(script))).toBe(true);
  const pickerScript = CLASSIC_VAR_PICKER_SCRIPT.replace(/[^\x00-\x7f]/g, ch => "\\u" + ch.charCodeAt(0).toString(16).padStart(4, "0"));
  expect(script.split(pickerScript)).toHaveLength(2);
  expect(control(root, "Offer from").tagName).toBe("SELECT");
  for (const [name, options] of [
    ["Mode", [["buy", "Buy"], ["one_tap", "One-tap add-on"]]],
    ["Plans look", [["theme", "From theme"], ["cards", "Cards"], ["list", "List"], ["tabs", "Tabs"]]],
    ["Price shown", [["per_day", "Per day"], ["per_week", "Per week"], ["total", "Total"]]],
  ] as const) {
    expect(control(root, name).querySelectorAll("option").map(el => [el.value, el.textContent])).toEqual(options);
  }
  for (const name of ["Plans", "Order summary", "Payment", "Guarantee line", "Show what they save"]) {
    expect(control(root, name).getAttribute("type")).toBe("checkbox");
  }
  for (const name of copyLabels) {
    const field = control(root, name);
    expect(field.tagName === "TEXTAREA" || (field.tagName === "INPUT" && field.getAttribute("type") === "text")).toBe(true);
    expect(root.querySelector('[data-dyn-var-target="' + field.id + '"]')?.textContent).toBe("+ Variable");
  }
  const ids = root.querySelectorAll("[id]").map(el => el.id);
  expect(ids.every(id => id.startsWith("l9-"))).toBe(true);
  expect(new Set(ids).size).toBe(ids.length);
  expect(root.textContent).toContain("{list} = the price list's name, {%} = the saving");
  expect(root.textContent).toContain("{amount} = the saving in money");
  const fields = root.querySelectorAll("input,textarea,select,[data-l9-plans-settings]");
  const plans = fields[fields.indexOf(control(root, "Price shown")) + 1]!;
  expect(plans.hasAttribute("data-l9-plans-settings")).toBe(true);
  expect(plans.children).toHaveLength(0);

  const ui = mount(async () => Response.json({ groups: [] }), document);
  const guarantee = ui.field("Guarantee text");
  const picker = root.querySelector('[data-dyn-var-target="' + guarantee.id + '"]')!;
  expect(ui.dialog.hasAttribute("open")).toBe(false);
  picker.click();
  expect(ui.dialog.hasAttribute("open")).toBe(true);
  expect(picker.getAttribute("aria-expanded")).toBe("true");
  await vi.waitFor(() => expect(ui.dialog.querySelector('[role="status"]')?.textContent).toBe("No matching variables."));
});

it("emits ASCII ES5 inspector and theme scripts with only contracted Checkout prop names", () => {
  const { script } = group();
  const themeScript = dynThemeTabSections().find(section => section.lane === "l9" && section.key === "checkout")?.script;
  expect(themeScript).toBeTypeOf("string");
  const scripts = script + "\n" + themeScript;
  const dir = mkdtempSync(join(tmpdir(), "l9-inspector-"));
  onTestFinished(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "checkout.js");
  writeFileSync(path, "(function () {\n" + scripts + "\n}());");
  const checked = spawnSync(process.execPath, ["--check", path], { encoding: "utf8" });
  expect(checked.status, checked.error?.message ?? checked.stderr).toBe(0);
  expect(scripts).not.toMatch(/=>|\x60|\b(?:const|let|async|await)\b/);
  expect(Buffer.byteLength(scripts, "utf8")).toBe(scripts.length);
  const allowed = new Set<keyof Props>([
    "source", "mode", "show", "plans_look", "price_shown", "texts", "popular_text", "show_save_line", "dyn",
    "items", "products", "picked_first", "picked_first_by_variant", "most_popular", "timed_list",
  ]);
  for (const match of script.matchAll(/\bprops\.([a-z_]\w*)/g)) expect(allowed.has(match[1] as keyof Props)).toBe(true);
});

it.each([404, 206])("keeps each section's saved source selectable while loading and after HTTP %i", async status => {
  let respond!: (response: Response) => void;
  const fetch = vi.fn((_url: string) => new Promise<Response>(resolve => { respond = resolve; }));
  const ui = mount(fetch);
  const first = checkout({ source: { auction } });
  const second = checkout({ source: { offer } });
  const source = ui.field("Offer from");
  ui.populate(first);
  ui.collect(first);
  expect(first.props.source).toEqual({ auction });
  ui.populate(second);
  expect(source.value).toBe("offer:" + offer);
  respond(new Response(JSON.stringify(sources), { status }));
  const unavailable = "Could not load product offers. Try again.";
  await vi.waitFor(() => expect(ui.root.all().some(el => el.textContent === unavailable && !el.closest("[hidden]"))).toBe(true));
  expect(source.querySelectorAll("option").filter(el => el.value).map(el => [el.value, el.textContent]))
    .toEqual([["offer:" + offer, "Saved choice"]]);
  ui.collect(second);
  expect(second.props.source).toEqual({ offer });
  ui.populate(first);
  expect(source.value).toBe("auction:" + auction);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([sourcesPath]);
});

it.each(["network error", "empty catalogue"] as const)("reports the %s result in the offer picker", async result => {
  const ui = mount(async () => {
    if (result === "network error") throw new TypeError("Network error");
    return Response.json({ auctions: [], offers: [] });
  });
  const node = checkout({ source: { offer } });
  ui.populate(node);
  const status = ui.root.querySelector("#l9-source-status")!;
  expect(status.textContent).toBe("Loading offers…");
  const message = result === "network error" ? "Could not load product offers. Try again." :
    "No product offers yet. Create one under Offers › Product offers.";
  await vi.waitFor(() => expect(status.textContent).toBe(message));
  expect(status.closest("[hidden]")).toBeNull();
  ui.collect(node);
  expect(node.props.source).toEqual({ offer });
});

it("uses the five visitor defaults as placeholders and round-trips authored copy under texts through the section API", async () => {
  const { db, id, document } = await savedStudio();
  const ui = mount(async () => Response.json(sources), document);
  const node = checkout({ source: { offer }, texts: { guarantee: "Our promise" } });
  ui.populate(node);
  for (const { label, placeholder } of visitorCopy) {
    const field = ui.field(label);
    expect(field.value).toBe("");
    expect(field.getAttribute("placeholder")).toBe(placeholder);
    expect(ui.root.querySelector('[data-dyn-var-target="' + field.id + '"]')?.textContent).toBe("+ Variable");
  }
  ui.collect(node);
  expect(node.props.texts).toEqual({ guarantee: "Our promise" });
  for (const { label, authored } of visitorCopy) ui.field(label).value = authored;
  ui.collect(node);
  expect(node.props.texts).toEqual({
    guarantee: "Our promise", ...Object.fromEntries(visitorCopy.map(field => [field.key, field.authored])),
  });
  const path = sectionsPath + "/" + id;
  const content = { components: [node] };
  const patch = await call(db, "PATCH", path, { content_json: JSON.stringify(content) });
  expect(patch.status, JSON.stringify(patch.json)).toBe(200);
  const read = await call(db, "GET", path);
  expect(read.status).toBe(200);
  expect(read.json.content_json).toEqual(content);
  const [saved] = (read.json.content_json as { components: [Node] }).components;
  ui.populate(checkout({}));
  ui.populate(saved);
  for (const { label, authored } of visitorCopy) {
    expect(ui.field(label).value).toBe(authored);
    ui.field(label).value = "";
  }
  ui.collect(saved);
  expect(saved.props.texts).toEqual({ guarantee: "Our promise" });
});

it("keeps a saved empty no-offer override when another control changes", () => {
  const ui = mount(async () => Response.json(sources));
  const node = checkout({ source: { offer }, texts: { no_offer: "" } });
  ui.populate(node);
  ui.field("Plans look").value = "list";
  ui.collect(node);
  expect(node.props.texts).toEqual({ no_offer: "" });
});

it("offers every English payment placeholder and saves only the wording edited in Studio", async () => {
  const { db, id, document } = await savedStudio();
  const ui = mount(async () => Response.json(sources), document);
  const node = checkout({ source: { offer }, texts: { retry: "Recargar precios" } });
  ui.populate(node);
  // contract C5 messages, L9a-20: the folded "Payment wording" list is split into the catalogue's message groups,
  // which also hold the three price-loading texts.
  const groups = ui.root.querySelectorAll("details").filter(el => el.hasAttribute("data-l9-messages"));
  const defaults = Object.entries(paymentTextDefaults);
  expect(groups.flatMap(group => group.querySelectorAll("textarea"))).toHaveLength(defaults.length + 3);
  for (const [key, placeholder] of defaults) {
    const group = groups.find(el => el.querySelector("#l9-payment-" + key.replace(/_/g, "-")))!;
    const field = group.querySelector("#l9-payment-" + key.replace(/_/g, "-"))!;
    expect(field.value).toBe("");
    expect(field.getAttribute("placeholder")).toBe(placeholder);
    expect(group.querySelector('label[for="' + field.id + '"]')?.textContent).toMatch(/\S/);
  }
  ui.collect(node);
  expect(node.props.texts).toEqual({ retry: "Recargar precios" });
  ui.field("Pay button").value = "Pagar";
  ui.field("Try again button").value = "Reintentar el pago"; // contract C5 messages, L9a-20 (was "Retry payment button")
  ui.field("Pay button with amount").value = "{amount}を支払う";
  ui.collect(node);
  const expected = { retry: "Recargar precios", pay: "Pagar", payment_retry: "Reintentar el pago", pay_amount: "{amount}を支払う" };
  const path = sectionsPath + "/" + id;
  const patched = await call(db, "PATCH", path, { content_json: JSON.stringify({ components: [node] }) });
  expect(patched.status, JSON.stringify(patched.json)).toBe(200);
  const read = await call(db, "GET", path);
  expect(read.status).toBe(200);
  const [saved] = (read.json.content_json as { components: [Node] }).components;
  expect(saved.props.texts).toEqual(expected);
  ui.populate(saved);
  expect(ui.field("Pay button with amount").value).toBe(expected.pay_amount);
  ui.field("Pay button").value = "";
  ui.collect(saved);
  expect(saved.props.texts).not.toHaveProperty("pay");
  expect(saved.props.texts?.retry).toBe(expected.retry);
  expect(saved.props.texts?.payment_retry).toBe(expected.payment_retry);
});

function expectControlVisible(root: MiniNode, label: string, visible: boolean) {
  const input = control(root, label);
  const caption = root.querySelector('label[for="' + input.id + '"]')!;
  const picker = root.querySelector('[data-dyn-var-target="' + input.id + '"]');
  for (const element of [input, caption, ...(picker ? [picker] : [])]) {
    expect(element.closest("[hidden]") === null, label).toBe(visible);
  }
}

it("shows the controls used by each Checkout mode and preserves hidden settings across switches", () => {
  const ui = mount(async () => Response.json(sources));
  const show = { plans: true, summary: false, payment: true, guarantee: false };
  const texts = { button: "Add now", skip: "Pass", guarantee: "Our promise", save_line: "Save {amount}" };
  const node = checkout({ source: { offer }, show, show_save_line: true, texts });
  function expectMode(mode: "buy" | "one_tap") {
    for (const label of ["Plans", "Order summary", "Payment", "Guarantee line", "Guarantee text", "Discount line",
      "Total text", "Show what they save", "Save line"]) expectControlVisible(ui.root, label, mode === "buy");
    for (const label of ["Button text", "Skip text"]) expectControlVisible(ui.root, label, mode === "one_tap");
    for (const label of ["Plans look", "Price shown", "Most popular text"]) expectControlVisible(ui.root, label, true);
  }
  ui.populate(node);
  expectMode("buy");
  for (const mode of ["one_tap", "buy"] as const) {
    ui.field("Mode").value = mode;
    ui.collect(node);
    expectMode(mode);
    expect(node.props).toMatchObject({ mode, show, show_save_line: true, texts });
  }
  ui.populate(checkout({ mode: "one_tap" }));
  expectMode("one_tap");
});

it("hides the summary name on one-tap products, including when the source arrives after a mode change", async () => {
  const products = [{ key: "plan", name: "Walking plan", addon: false }, { key: "guide", name: "Guide", addon: true }];
  const ui = mount(async () => Response.json({ offers: [{ id: offer, name: "Walking", products }] }));
  const items = { plan: { summary_name: "Weekly walks" }, guide: { summary_name: "Companion" } };
  const node = checkout({ source: { offer }, items });
  ui.populate(node);
  ui.field("Mode").value = "one_tap";
  ui.collect(node);
  await vi.waitFor(() => expect(ui.root.querySelector('[data-l9-item="guide"]')).toBeTruthy());
  const guide = ui.root.querySelector('[data-l9-item="guide"]')!;
  expectControlVisible(guide, "Name in the summary", false);
  expectControlVisible(guide, "Name shown", true);
  expectControlVisible(ui.root, "Show Guide", true);
  ui.field("Mode").value = "buy";
  ui.collect(node);
  const plan = ui.root.querySelector('[data-l9-item="plan"]')!;
  expectControlVisible(plan, "Name in the summary", true);
  expect(control(plan, "Name in the summary").value).toBe("Weekly walks");
  expect(node.props.items).toEqual(items);
});

it.each(["strike", "strike_muted", "strike_colour"])("shows the crossed-price colour only for a coloured strike, starting at %s", crossed => {
  const tab = dynThemeTabSections().find(section => section.key === "checkout" && section.lane === "l9")!;
  const theme = {
    id: "thm_walk", name: "Walk", roles: { brand_primary: "#111111", accent: "#222222", page_bg: "#ffffff",
      card: "#ffffff", text: "#333333", success: "#117733", error: "#bb2222" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    dyn: { checkout: { crossed, crossed_colour: "success" } },
  } as const;
  const document = miniDocument('<form data-tm-dyn="checkout">' + tab.render(theme) + "</form>");
  const root = document.querySelector("form")!;
  runInNewContext(tab.script ?? "", { document });
  const style = control(root, "Crossed price");
  expectControlVisible(root, "Crossed price colour", crossed === "strike_colour");
  for (const next of ["strike_colour", "strike_muted", "strike", "strike_colour"]) {
    style.value = next;
    style.fire("change");
    expectControlVisible(root, "Crossed price colour", next === "strike_colour");
    expect(control(root, "Crossed price colour").value).toBe("success");
  }
});

it("keeps field and product references distinct across edits, then removes unused spans and empty text", () => {
  const ui = mount(async () => Response.json(sources));
  const goal = { var: "answer:goal" };
  const day = { var: "ready:day", format: "date" };
  const items = { four_week: { note: "Start {{v:s1}}" } };
  const other = { enabled: true };
  const node = checkout({
    source: { auction }, picked_first: "four_week", items,
    texts: { button: "Buy {{v:s1}}", guarantee: "Ends {{v:date}}", skip: "Skip {{v:date}}" }, popular_text: "{{v:s1}}",
    dyn: { other, vars: { spans: { s1: goal, date: day, stale: { var: "answer:gone" } } } },
  });
  ui.populate(node);
  const button = ui.field("Button text");
  const guarantee = ui.field("Guarantee text");
  const refs = (field: MiniNode) => JSON.parse(field.getAttribute("data-dyn-spans") ?? "null");
  expect(refs(button)).toEqual({ s1: goal });
  expect(refs(guarantee)).toEqual({ date: day });
  expect(refs(ui.field("Skip text"))).toEqual({ date: day });
  expect(refs(ui.field("Most popular text"))).toEqual({ s1: goal });

  // The shared picker allocates keys within a field, so a new pick can also be s1.
  const name = { var: "answer:first_name" };
  guarantee.value = "For {{v:s1}} and {{v:date}}";
  guarantee.setAttribute("data-dyn-spans", JSON.stringify({ s1: name, date: day }));
  ui.collect(node);
  const spans = node.props.dyn!.vars!.spans;
  expect(spans).not.toHaveProperty("stale");
  expect(spans.s1).toEqual(goal);
  expect(spans.date).toEqual(day);
  expect(fillSpans(node.props.texts!.guarantee!, spans, ref => ref)).toBe("For answer:first_name and ready:day");
  expect(fillSpans(guarantee.value, refs(guarantee), ref => ref)).toBe("For answer:first_name and ready:day");
  const firstCollect = structuredClone(node.props);
  ui.collect(node);
  expect(node.props).toEqual(firstCollect);

  for (const label of copyLabels) ui.field(label).value = "";
  ui.collect(node);
  expect(node.props).not.toHaveProperty("texts");
  expect(node.props).not.toHaveProperty("popular_text");
  expect(node.props).toMatchObject({ picked_first: "four_week", items, dyn: { other, vars: { spans: { s1: goal } } } });
  expect(Object.keys(node.props.dyn!.vars!.spans)).toEqual(["s1"]);
  node.props.items = {};
  ui.collect(node);
  expect(node.props.dyn).toEqual({ other });
});

it("preserves multiline Checkout copy byte for byte when another control changes", () => {
  const ui = mount(async () => Response.json(sources));
  const texts = { guarantee: "Your {{v:s1}}\r\nhas a guarantee.", button: "Start\nwalking" };
  const popular = "Most\rpopular";
  const node = checkout({ source: { offer }, texts, popular_text: popular, dyn: { vars: { spans: { s1: { var: "answer:plan" } } } } });
  ui.populate(node);
  expect(ui.field("Guarantee text").value).toBe("Your {{v:s1}}\nhas a guarantee.");
  expect(ui.field("Most popular text").value).toBe("Most\npopular");
  ui.field("Plans look").value = "list";
  ui.collect(node);
  expect(node.props.texts).toEqual(texts);
  expect(node.props.popular_text).toBe(popular);
  ui.field("Guarantee text").value = "One line\nand another";
  ui.collect(node);
  expect(node.props.texts?.guarantee).toBe("One line\nand another");
});

it("uses the currently selected frame quote when opening a variable picker", async () => {
  const frame = '<select data-frame-pick-quote><option value=""></option><option value="42">Second quote</option></select>';
  const document = miniDocument("<body>" + frame + studioDynInspectorPanels().content + "</body>");
  const fetch = vi.fn(async (url: string) => Response.json(url === sourcesPath ? sources : { groups: [] }));
  const ui = mount(fetch, document);
  ui.populate(checkout({ source: { offer } }));
  document.querySelector("[data-frame-pick-quote]")!.value = "42";
  ui.root.querySelector("[data-dyn-var-target]")!.click();
  await vi.waitFor(() => expect(ui.dialog.querySelector('[role="status"]')?.textContent).toBe("No matching variables."));
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([sourcesPath, "/api/admin/leadgen/dyn/variables?quote_id=42"]);
});

it("picks a quote answer in Buy and one-tap and round-trips both modes' settings through the section API", async () => {
  const { db, id, document } = await savedStudio();
  const groups = [{ group: "Answers", items: [{ id: "answer:walking_goal", label: "Walking goal", valueType: "text" }] }];
  const fetch = vi.fn(async (url: string) => {
    if (url === sourcesPath) return Response.json(sources);
    if (url === "/api/admin/leadgen/dyn/variables?quote_id=17") return Response.json({ groups });
    throw new Error("Unexpected picker request " + url);
  });
  const ui = mount(fetch, document);
  const node: Node = JSON.parse(document.getElementById("lg-section-data")!.textContent).content.components[0];
  async function pickGoal(field: MiniNode) {
    ui.root.querySelector('[data-dyn-var-target="' + field.id + '"]')!.click();
    await vi.waitFor(() => expect(ui.dialog.querySelector("[data-dyn-var-list] button")?.textContent).toBe("Walking goal"));
    ui.dialog.querySelector("[data-dyn-var-list] button")!.click();
  }
  ui.populate(node);
  const source = ui.field("Offer from");
  await vi.waitFor(() => expect(source.querySelectorAll("option").filter(el => el.value).map(el => [el.value, el.textContent]))
    .toEqual([["auction:" + auction, "Auction · Walk checkout"], ["offer:" + offer, "Offer · Walk & run"]]));
  expect(source.value).toBe("offer:" + offer);
  expect(ui.field("Mode").value).toBe("buy");
  expect(ui.field("Plans look").value).toBe("theme");
  expect(ui.field("Price shown").value).toBe("per_day");
  const skip = ui.field("Skip text");
  expect(skip.closest("[hidden]")).not.toBeNull();
  source.value = "auction:" + auction;
  ui.field("Order summary").checked = false;
  ui.field("Plans look").value = "tabs";
  ui.field("Price shown").value = "total";
  ui.field("Show what they save").checked = true;
  ui.field("Most popular text").value = "Favourite";
  ui.field("Discount line").value = "{list} ({%})";
  ui.field("Total text").value = "Due today";
  ui.field("Save line").value = "Save {amount}";

  const guarantee = ui.field("Guarantee text");
  guarantee.value = "A promise for ";
  await pickGoal(guarantee);

  ui.field("Mode").value = "one_tap";
  ui.field("Mode").fire("change");
  ui.collect(node);
  expect(skip.closest("[hidden]")).toBeNull();
  const button = ui.field("Button text");
  button.value = "Add ";
  await pickGoal(button);
  skip.value = "Continue";
  ui.collect(node);
  // contract C26, L9a-13
  expect(node.props).toEqual({
    source: { auction }, mode: "one_tap", plans_look: "tabs", price_shown: "total",
    show: { summary: false }, show_save_line: true, popular_text: "Favourite",
    texts: { button: "Add {{v:s1}}", skip: "Continue", guarantee: "A promise for {{v:s1}}", discount_line: "{list} ({%})",
      total: "Due today", save_line: "Save {amount}" },
    dyn: { vars: { spans: { s1: { var: "answer:walking_goal" } } } },
  });
  const projected = projectCheckout(node).props;
  expect(projected.show).toEqual({ plans: true, summary: false, payment: true, guarantee: true });
  expect(projected).toMatchObject({ mode: "one_tap", plans_look: "tabs", price_shown: "total" });
  const path = sectionsPath + "/" + id;
  const saved = await call(db, "PATCH", path, { content_json: JSON.stringify({ components: [node] }) });
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  const read = await call(db, "GET", path);
  expect(read.status).toBe(200);
  expect(read.json.content_json).toEqual({ components: [node] });

  const chips = ui.root.querySelectorAll('[role="group"]').find(el => el.getAttribute("aria-label") === "Inserted variables")!;
  expect(chips.textContent).toBe("Walking goal");
  const edit = vi.fn();
  ui.root.addEventListener("input", edit);
  ui.populate(checkout({ source: { offer } }));
  expect(chips.hidden).toBe(true);
  ui.populate(node);
  expect(chips.hidden).toBe(false);
  expect(chips.textContent).toBe("Walking goal");
  expect(edit).not.toHaveBeenCalled();
});
