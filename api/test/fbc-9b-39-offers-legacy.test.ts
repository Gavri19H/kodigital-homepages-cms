import { createContext, runInContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { inspectorClientScript } from "../src/admin/leadgen/inspector/engine";
import { renderControl } from "../src/admin/leadgen/inspector/render";
import type { WidgetBinding } from "../src/admin/leadgen/inspector/types";
import "../src/admin/leadgen/inspector/widgets/offers-legacy";
import { DEFAULT_OFFER_SETTINGS } from "../src/public/leadgen/dynamic/l8/model";
import { miniDocument, MiniNode, type MiniDocument } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const productRoute = "/admin/leadgen/dyn/l8/offers";
const leadRoute = "/admin/leadgen/offers";
const widget = "offers-legacy";
const productBlocks = {
  "#l8-products": ["products"],
  "#l8-pricelists": ["price_lists"],
  "#l8-codes": ["codes.items"],
  "[data-l8-settings]": ["settings.wallets", "settings.currency", "settings.labels", "settings.ltv"],
  "#l8-offer [data-lg-quote-id]": ["payment_settings", "label_settings"],
};
const leadBlocks = {
  "#lg-placements-rows": ["placements"],
  "[data-lg-static-creative]": ["static_brand_name", "static_logo_url", "static_headline", "static_subheadline", "static_disclaimer"],
  "#lg-offer-media-picker": ["static_logo_url"],
};
const schemaBlocks = {
  '[data-pb-pane="tree"]': ["schema_json.root.children"],
  "#lg-pb-editor": ["schema_json.root.children"],
  "#lg-pb-valuemap-modal": ["schema_json.root.children"],
  "#lg-pb-validation": [],
};
const mapBlocks = { "[data-studio-inspector-mapping]": ["answer_maps", "selected_offers"] };

let db: SqliteDb;
beforeEach(() => {
  db = createDb();
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  // The field editor reads select.options on selects imported from its template.
  Object.defineProperty(MiniNode.prototype, "options", {
    configurable: true, get(this: MiniNode) { return this.querySelectorAll("option"); },
  });
});
afterEach(() => {
  Reflect.deleteProperty(MiniNode.prototype, "options");
  db.close();
  vi.unstubAllGlobals();
});

async function post(path: string, body: unknown) {
  const response = await call(db, "POST", "/api" + path, body);
  expect(response.status, JSON.stringify(response.json)).toBe(201);
  return response.json;
}

function find(scope: MiniDocument | MiniNode, selector: string) {
  const element = scope.querySelector(selector);
  if (!element) throw new Error("Missing control " + selector);
  return element;
}

interface Inspector {
  populate(entry: string, record: unknown): void;
  collect(record: unknown): { record: unknown; changed: boolean };
}

async function open(path: string) {
  const document = miniDocument(await page(db, path));
  const location = new URL(path, "https://cms.example");
  const window = {
    location, addEventListener() {}, showToast() {},
    // Keep debounced previews and post-save navigation out of this request comparison.
    setTimeout: () => 0, clearTimeout() {},
    __LG_INSPECTOR__: undefined as Inspector | undefined,
  };
  const bindings = env(db);
  const fetch = vi.fn((url: string, init: RequestInit = {}) => admin.request(url, init, bindings));
  const context = createContext({ window, document, location, URL, URLSearchParams, Event, fetch,
    DOMParser: class { parseFromString(xml: string) { return { documentElement: miniDocument(xml).root.children[0] }; } },
    setTimeout: window.setTimeout, clearTimeout: window.clearTimeout });
  return { document, context, window, fetch };
}
type Editor = Awaited<ReturnType<typeof open>>;

// Render the same slots and use the same per-control config delivery as the screen bindings.
function mount(editor: Editor, host: MiniNode, blocks: Record<string, string[]>, record: unknown) {
  const { document, context, window } = editor;
  const root = host.appendChild(document.createElement("div"));
  root.setAttribute("data-insp-root", "");
  const entry = root.appendChild(document.createElement("div"));
  entry.setAttribute("data-insp-entry", "offers");
  const bindings: Record<string, WidgetBinding> = {};
  entry.innerHTML = Object.entries(blocks).map(([selector, owns], index) => {
    const id = "block-" + index;
    const binding: WidgetBinding = { kind: "widget", widget, covers: [id], owns, config: { selector } };
    bindings[id] = binding;
    return renderControl({ id, t: "table", label: selector, groupPath: [], isNew: false, tab: "" }, binding);
  }).join("");
  const bootstrap = root.appendChild(document.createElement("script"));
  bootstrap.setAttribute("id", "lg-inspector-bootstrap");
  bootstrap.textContent = JSON.stringify({ bindings, entries: {} });
  runInContext(inspectorClientScript(), context);
  const inspector = window.__LG_INSPECTOR__!;
  const slots = entry.querySelectorAll("[data-insp-widget-slot]");
  inspector.populate("offers", record);
  inspector.populate("offers", record);
  expect(inspector.collect(record)).toEqual({ record, changed: false });
  return slots;
}

// Inspect the real collectors between UI actions, before sending their result with the page's Save.
function observeCollector(script: string, declaration: string, expose: string) {
  expect(script.includes(declaration), declaration).toBe(true);
  return script.replace(declaration, expose + "\n" + declaration);
}

async function productEditor() {
  const saved = await post(productRoute, {
    name: "Membership", provider: "stripe", mode: "test",
    products: [{ key: "monthly", name: "Monthly", kind: "subscription", addon: false,
      interval: { unit: "week", count: 4 }, regular_cents: 1200, provider_ref: "price_monthly", labels: [] }],
    price_lists: [{ key: "club", name: "Club prices", kind: "code",
      items: [{ product: "monthly", price_cents: 900, provider_ref: "club_price" }] }],
    codes: { from_link: true, items: [{ code: "CLUB", kind: "discount", list: "club" }] },
    settings: { ...DEFAULT_OFFER_SETTINGS,
      currency: { code: "USD", show: "visitor", rates: [{ country: "CA", currency: "CAD", rate: 1.4, decimals: 2 }] },
      labels: [{ name: "edition", source: { text: "Pocket" }, on: ["payment"] }] },
    payment_settings: { plan_source: "offer", identity: "email", test_user_ids: ["member-1"] },
    label_settings: { static: { origin: "movetogether-payment" } },
  });
  const path = productRoute + "/" + saved.id;
  // Mount the blocks into the test's own slots using the classic editor's forms.
  const editor = await open(path + "?quote_id=q1&inspector=1");
  const script = editor.document.querySelectorAll("script").find(el => el.textContent.includes("function readOffer()"))!;
  runInContext(observeCollector(script.textContent, "function readOffer()", "window.offerBody = readOffer;"), editor.context);
  const form = find(editor.document, "#l8-offer");
  const read = () => runInContext("JSON.stringify(window.offerBody())", editor.context) as string;
  return { ...editor, saved, path, form, read };
}

async function seedLeadOffer(callsProvider: boolean) {
  const saved = await post(leadRoute, {
    offer_name: "Local offer", activity: "quote_funnel", vertical: "auto", conversion_tracking_method: "s2s_postback",
    offer_type: "cpl", cap_enabled: false, calls_provider_api: callsProvider, bid_source: "static", placements: ["main", "secondary"],
  });
  const path = leadRoute + "/" + saved.public_id;
  if (callsProvider) await post(path + "/payload-schemas", { schema_json: { version: 1, root: { type: "object", children: [
    { path: "count", name: "count", type: "number", source: "static", value: 2 },
    { path: "plan", name: "plan", type: "string", source: "answer", internal_field: "plan",
      label: "Plan name", value_map: { club: "member", basic: "standard" } },
  ] } } });
  return { path, saved };
}

async function leadEditor(callsProvider: boolean) {
  const { path, saved } = await seedLeadOffer(callsProvider);
  // FULL-FN (ruling C-27): the old editor, as above.
  const editor = await open(path + "/edit?inspector=1");
  const form = find(editor.document, "#lg-editor-form");
  // The lead editor reads its radio groups with the browser's :checked selector.
  const query = form.querySelector.bind(form);
  form.querySelector = selector => selector.endsWith(":checked")
    ? form.querySelectorAll(selector.slice(0, -8)).find(node => node.checked) ?? null : query(selector);
  const script = editor.document.querySelectorAll("script").find(el => el.textContent.includes("function collectBody(errors)"))!;
  const observed = observeCollector(script.textContent, "function collectBody(errors)", "window.offerBody = collectBody;");
  runInContext(observeCollector(observed, "function buildSchemaJson()", "window.schemaBody = buildSchemaJson;"), editor.context);
  const read = () => runInContext("JSON.stringify(window.offerBody({}))", editor.context) as string;
  const schema = () => runInContext("JSON.stringify(window.schemaBody())", editor.context) as string;
  await new Promise<void>(resolve => setImmediate(resolve)); // The payload island loads its sample answers on open.
  return { ...editor, path, form, saved, read, schema };
}

function move(editor: Editor, host: MiniNode, blocks: Record<string, string[]>, record: unknown, read: () => string) {
  const before = read();
  const requestCount = editor.fetch.mock.calls.length;
  const selectors = Object.keys(blocks);
  const originals = selectors.map(selector => find(editor.document, selector));
  const children = originals.map(node => [...node.childNodes]);
  const templates = editor.document.querySelectorAll("template").map(node => [node, node.parentNode] as const);
  const slots = mount(editor, host, blocks, record);
  selectors.forEach((selector, i) => {
    const original = originals[i]!;
    expect(original.parentNode === slots[i], selector).toBe(true);
    expect(find(editor.document, selector) === original, selector).toBe(true);
    expect(original.childNodes.length, selector).toBe(children[i]!.length);
    children[i]!.forEach((child, j) => expect(original.childNodes[j] === child).toBe(true));
  });
  for (const [template, parent] of templates) expect(template.parentNode === parent).toBe(true);
  expect(read()).toBe(before);
  expect(editor.fetch.mock.calls).toHaveLength(requestCount);
  return before;
}

function edit(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
  input.fire("change");
}

function changedField(before: string, path: string, value: unknown) {
  const expected = JSON.parse(before);
  const keys = path.split(".");
  const last = keys.pop()!;
  const parent = keys.reduce((row, key) => row[key], expected);
  expect(parent[last]).not.toEqual(value);
  parent[last] = value;
  return JSON.stringify(expected);
}

async function expectSave(editor: Editor, method: string, url: string, expected: string) {
  const calls = editor.fetch.mock.calls;
  const request = await vi.waitFor(() => {
    const matches = calls.filter(([target, init]) => target === url && init?.method === method);
    expect(matches, method + " " + url).toHaveLength(1);
    return matches[0]!;
  });
  expect(request[1]?.body).toBe(expected);
  const res = await editor.fetch.mock.results[calls.indexOf(request)]!.value;
  expect(res.ok, method + " " + url + " returned " + res.status).toBe(true);
}

describe("offers-legacy on the saved editors", () => {
  it("registers one lane 9b script widget", () => {
    expect(inspectorWidgets().filter(def => def.id === widget)).toMatchObject([{ lane: "9b", source: { kind: "script" } }]);
  });

  it.each([
    ["#l8-products", "product_name", "Club plan", "products.0.name", "Club plan"],
    ["#l8-pricelists", "price", "10.25", "price_lists.0.items.0.price_cents", 1025],
    ["#l8-codes", "code", "CLUB24", "codes.items.0.code", "CLUB24"],
    ["[data-l8-settings]", "rate", "1.52", "settings.currency.rates.0.rate", 1.52],
    ["[data-l8-settings]", "label_value", "Large print", "settings.labels.0.source.text", "Large print"],
    ["#l8-offer [data-lg-quote-id]", "test_user_ids", "member-2", "payment_settings.test_user_ids", ["member-2"]],
  ] as const)("preserves the product Save body and edits only %s %s", async (selector, name, value, path, stored) => {
    const editor = await productEditor();
    const before = move(editor, find(editor.form, "#l8-fields"), { [selector]: productBlocks[selector] }, editor.saved, editor.read);
    const block = find(editor.document, selector);
    edit(find(block, '[name="' + name + '"]'), value);
    const expected = changedField(before, path, stored);
    expect(editor.read()).toBe(expected);
    if (name === "product_name") expect(find(editor.form, "[data-l8-price-for]").textContent).toContain("Price for Club plan");
    editor.form.fire("submit");
    await expectSave(editor, "PUT", "/api" + editor.path, expected);
  });

  it("keeps the original product templates and form's Add and Remove actions working", async () => {
    const editor = await productEditor();
    const before = move(editor, find(editor.form, "#l8-fields"), productBlocks, editor.saved, editor.read);
    const lists = [["product", "#l8-products"], ["pricelist", "#l8-pricelists"], ["code", "#l8-codes"]] as const;
    for (const [action, host] of lists) {
      const rows = find(editor.form, host);
      const count = rows.children.length;
      find(editor.form, '[data-l8-action="add-' + action + '"]').click();
      expect(rows.children).toHaveLength(count + 1);
      const added = rows.children[count]!;
      if (action === "product") {
        const key = added.getAttribute("data-row-key");
        expect(find(editor.form, "#l8-pricelists").querySelector('[data-l8-price-for="' + key + '"]') !== null).toBe(true);
      }
      find(added, '[data-l8-action="remove-' + action + '"]').click();
      expect(editor.read()).toBe(before);
    }
  });

  it("keeps the payment-method radios in the same form as their settings", async () => {
    const editor = await productEditor();
    const before = move(editor, find(editor.form, "#l8-fields"), productBlocks, editor.saved, editor.read);
    const radios = editor.form.querySelectorAll('[data-l8-settings] [name="methods_layout"]');
    expect(radios).toHaveLength(2);
    for (const radio of radios) radio.checked = radio.value === "choice";
    find(editor.form, '[name="methods_layout"][value="choice"]').fire("change");
    const expected = changedField(before, "settings.wallets.layout", "choice");
    expect(editor.read()).toBe(expected);
    editor.form.fire("submit");
    await expectSave(editor, "PUT", "/api" + editor.path, expected);
  });

  it.each(["placement", "logo", "media library"])("keeps the lead offer's %s on its existing PATCH", async action => {
    const editor = await leadEditor(false);
    if (action !== "placement") find(editor.document, '[data-lg-tab-btn="static"]').click();
    const before = move(editor, editor.form, leadBlocks, editor.saved, editor.read);
    let expected: string;
    if (action === "placement") {
      const rows = find(editor.form, "#lg-placements-rows");
      const count = rows.children.length;
      find(editor.form, "#lg-placement-add").click();
      expect(rows.children).toHaveLength(count + 1);
      find(rows.children[count]!, "[data-placement-remove]").click();
      expect(editor.read()).toBe(before);
      edit(find(editor.form, '#lg-placements-rows [data-placement-field="label"]'), "Primary placement");
      expected = changedField(before, "placements.0.label", "Primary placement");
    } else if (action === "logo") {
      edit(find(editor.form, "#lg-edit-logo"), "/media/local.png");
      expected = changedField(before, "static_logo_url", "/media/local.png");
    } else {
      db.prepare("INSERT INTO media (filename, storage_key, mime_type) VALUES (?, ?, ?)").run("Logo", "library.png", "image/png");
      find(editor.form, "[data-logo-choose]").click();
      const picker = find(editor.form, "#lg-offer-media-picker");
      expect(picker.hidden).toBe(false);
      await vi.waitFor(() => expect(picker.querySelector("[data-media-pick]") !== null).toBe(true));
      find(picker, '[data-media-pick="library.png"]').click();
      expect(picker.hidden).toBe(true);
      expected = changedField(before, "static_logo_url", "/media/library.png");
    }
    expect(editor.read()).toBe(expected);
    find(editor.document, "#lg-editor-save").click();
    await expectSave(editor, "PATCH", "/api" + editor.path, expected);
  });

  it("supports separate logo and chooser slots inside the original creative card", async () => {
    const editor = await leadEditor(false);
    find(editor.document, '[data-lg-tab-btn="static"]').click();
    const card = find(editor.form, "[data-lg-static-creative]");
    const before = move(editor, card, { "#lg-edit-logo": ["static_logo_url"], "[data-logo-choose]": ["static_logo_url"] },
      editor.saved, editor.read);
    find(card, "[data-logo-choose]").click();
    const picker = find(editor.form, "#lg-offer-media-picker");
    await vi.waitFor(() => expect(find(picker, "#lg-offer-media-grid").textContent).toContain("No images"));
    find(picker, "[data-media-close]").click();
    expect(picker.hidden).toBe(true);
    edit(find(card, "#lg-edit-logo"), "/media/brand.png");
    const expected = changedField(before, "static_logo_url", "/media/brand.png");
    expect(editor.read()).toBe(expected);
    find(editor.document, "#lg-editor-save").click();
    await expectSave(editor, "PATCH", "/api" + editor.path, expected);
  });

  it.each(["field list", "chosen field", "value list", "checks"])("keeps the payload %s connected to the schema Save", async action => {
    const editor = await leadEditor(true);
    const { document } = editor;
    find(document, '[data-lg-tab-btn="payload"]').click();
    const offerBefore = editor.read();
    const record = { schema_json: JSON.parse(editor.schema()) };
    const blocks: Record<string, string[]> = action === "chosen field"
      ? { "#lg-pb-tree": schemaBlocks['[data-pb-pane="tree"]'], "#lg-pb-editor": schemaBlocks["#lg-pb-editor"] }
      : schemaBlocks;
    const before = move(editor, find(document, "#lg-offer-editor"), blocks, record, editor.schema);
    if (action === "field list") {
      edit(find(document, "#lg-pb-search"), "Plan");
      expect(find(document, "#lg-pb-tree").querySelector('[data-pb-select="count"]')).toBeNull();
    }
    let expected: string;
    if (action === "checks") {
      find(document, '#lg-pb-tree [data-pb-select="count"]').click();
      edit(find(document, '#lg-pb-editor [data-pb-static="number"]'), "");
      find(document, '#lg-pb-tree [data-pb-select="plan"]').click();
      find(document, '#lg-pb-validation [data-pb-jump="count"]').click();
      edit(find(document, '#lg-pb-editor [data-pb-static="number"]'), "3");
      expect(document.querySelector('#lg-pb-validation [data-pb-jump="count"]')).toBeNull();
      expected = changedField(before, "root.children.0.value", 3);
    } else if (action === "value list") {
      find(document, '#lg-pb-tree [data-pb-select="plan"]').click();
      find(document, "#lg-pb-editor [data-pb-valuemap-open]").click();
      const modal = find(document, "#lg-pb-valuemap-modal");
      const row = modal.querySelectorAll("[data-vm-row]").find(tr => find(tr, '[data-vm-in="internal"]').value === "club")!;
      edit(find(row, '[data-vm-in="output"]'), "plus");
      find(modal, "[data-vm-apply]").click();
      expected = changedField(before, "root.children.1.value_map.club", "plus");
    } else {
      find(document, '#lg-pb-tree [data-pb-select="plan"]').click();
      const label = find(document, '#lg-pb-editor [data-pb-field="label"]');
      expect(label.value).toBe("Plan name");
      edit(label, "Membership plan");
      expected = changedField(before, "root.children.1.label", "Membership plan");
    }
    expect(editor.schema()).toBe(expected);
    expect(editor.read()).toBe(offerBefore);
    find(document, "#lg-editor-save").click();
    await expectSave(editor, "PATCH", "/api" + editor.path, offerBefore);
    await expectSave(editor, "POST", "/api" + editor.path + "/payload-schemas",
      // Since 24 December a save says each field's name in the version in use, the links it takes away, and that version (dyn-look-payload-save).
      JSON.stringify({ schema_json: JSON.parse(expected), previous_paths: JSON.parse(expected).root.children.map(({ path }: { path: string }) => [path, path]), remove_links: [], expected_version: JSON.parse(expected).version }));
  });

  it("keeps the Studio's Offers picker connected to the section's mapping and selection", async () => {
    const { saved: offer } = await seedLeadOffer(true);
    const section = await post("/admin/leadgen/sections", { section_name: "Coverage", activity: "quote_funnel", vertical: "auto",
      headline_text: "Your plan", selected_offers: [offer.id], content_json: { components: [{ type: "EmailInputQuestion", question_id: "email",
        question_key: "email", internal_field: "email", answer_type: "string" }] } });
    const editor = await open("/admin/leadgen/sections/" + section.public_id + "/edit?inspector=1");
    const { document, context } = editor;
    const script = document.querySelectorAll("script").find(node => node.textContent.includes("function collectSection()"))!;
    runInContext(observeCollector(script.textContent, "function collectSection()", "window.sectionBody = collectSection;"), context);
    const panel = find(document, '[data-studio-panel="offers"]');
    expect(panel.querySelector("[data-studio-inspector-mapping]") !== null).toBe(true);
    find(document, '[data-studio-inspector-tab="offers"]').click();
    await vi.waitFor(() => expect(panel.querySelector("[data-inspector-quickmap]") !== null).toBe(true));
    const read = () => runInContext("JSON.stringify(window.sectionBody())", context) as string;
    const before = move(editor, panel.parentNode!, mapBlocks, section, read);
    const picker = find(document, "[data-inspector-quickmap]");
    expect(picker.value).toBe("");
    edit(picker, "plan");
    const after = JSON.parse(read());
    expect(after.answer_maps).toMatchObject([{ internal_field: "email", offer_id: offer.id, offer_payload_field_path: "plan" }]);
    expect(after.selected_offers).toEqual([offer.id]);
    expect(read()).toBe(changedField(before, "answer_maps", after.answer_maps));
    const sectionUrl = "/api/admin/leadgen/sections/" + section.public_id;
    const beforeSave = editor.fetch.mock.calls.length;
    find(document, "#lg-section-save").click();
    // R1-b2 ruling: a Save sends only the changed column (the picker changed answer_maps).
    await expectSave(editor, "PATCH", sectionUrl, JSON.stringify({ answer_maps: after.answer_maps }));
    // Studio reloads available offers after a successful Save. Finish that read before closing SQLite.
    await vi.waitFor(async () => {
      const index = editor.fetch.mock.calls.findIndex(([url], i) => i >= beforeSave && url === sectionUrl + "/offers");
      expect((await editor.fetch.mock.results[index]?.value)?.status).toBe(200);
    });
  });

  it.each([
    ["#l8-products", "body"],
    ["#l8-rates", "#l8-fields"],
    ["#l8-labels", "#l8-fields"],
  ])("preserves %s if a slot would detach it from its save reader", async (selector, host) => {
    const editor = await productEditor();
    const before = editor.read();
    const node = find(editor.document, selector);
    const parent = node.parentNode;
    const [slot] = mount(editor, find(editor.document, host), { [selector]: [] }, editor.saved);
    expect(slot!.textContent).toBe("This part of the editor could not be found — open the old editor");
    expect(node.parentNode === parent).toBe(true);
    expect(editor.read()).toBe(before);
    expect(editor.fetch).not.toHaveBeenCalled();
  });

  it("links a missing block to this saved offer's old editor and sends nothing", async () => {
    const editor = await productEditor();
    editor.window.location.searchParams.delete("inspector");
    const before = editor.read();
    const slot = mount(editor, editor.form, { "#missing-offer-block": ["products"] }, editor.saved)[0]!;
    expect(slot.textContent).toBe("This part of the editor could not be found — open the old editor");
    expect(slot.querySelectorAll("a")).toHaveLength(1);
    const link = find(slot, "a");
    expect(new URL(link.getAttribute("href")!, editor.window.location).href)
      .toBe(new URL(editor.path + "?quote_id=q1&inspector=1", editor.window.location).href);
    link.fire("input");
    expect(editor.window.__LG_INSPECTOR__!.collect(editor.saved)).toEqual({ record: editor.saved, changed: false });
    expect(editor.read()).toBe(before);
    expect(editor.fetch).not.toHaveBeenCalled();
  });
});
