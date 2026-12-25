import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { CONNECTORS_SCRIPT } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { ROUTES } from "../src/admin/leadgen/dynamic/l11/routes";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import type { Env } from "../src/env";
import { buildCellRequests, resolveSecrets } from "../src/public/leadgen/dynamic/l11/server/build";
import { vaultGet, vaultList, vaultPut } from "../src/leadgen/dyn-vault";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { PRESETS } from "../src/public/leadgen/dynamic/l11/shared/presets";
import { __resetDynamicRegistryForTests, dynAdminRoutes, registerDynAdminRoute, registerDynComponent } from "../src/public/leadgen/dynamic/registry";
import * as invalidation from "../src/public/leadgen/invalidate";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { dialogs } from "./helpers/answer-dialog";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env as sqliteEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const quote = "lgq_00000000000000000000000041";
const copy = "lgq_00000000000000000000000042";
const prefix = "/api/admin/leadgen/dyn";
const areaPath = (publicId = quote) => `${prefix}/l11/quotes/${publicId}/connectors`;
const vaultPath = (id: string) => `${prefix}/vault/connector/${id}`;
let sql: SqliteDb;
let env: Env;
let ctx: ExecutionContext;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
  // T14 mounts these same route objects on the quote tab.
  for (const route of ROUTES) {
    if (!dynAdminRoutes().some(r => r.path === route.path && r.method === route.method)) registerDynAdminRoute(route);
  }
  sql = createDb("0084");
  env = { ...sqliteEnv(sql), LEADGEN_CONFIG_SIGNING_KEY: "connector-admin-test-encryption" };
  ctx = ctxCapture().ctx;
  const add = sql.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, 'quote_funnel', '[]')");
  add.run(41, quote, "First quote");
  add.run(42, copy, "Copied quote");
});

afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.restoreAllMocks();
  sql.close();
});

const area = (...connectors: Connector[]): ConnectorsArea => ({ v: 1, connectors, plan: [] });
const web = (name: string): Connector => ({
  name, id: randomUUID(), kind: "web", web: { method: "POST", url: "https://partner.example/events", body: "json", headers: [] },
});
const put = (body: unknown, publicId = quote) => admin.request(areaPath(publicId), {
  method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
}, env, ctx);
async function getArea(publicId = quote): Promise<ConnectorsArea> {
  const response = await admin.request(areaPath(publicId), {}, env, ctx);
  expect(response.status).toBe(200);
  return response.json();
}

function seedFunnel(id: number, owner: number, pixel: string | null) {
  sql.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, meta_pixel_id) VALUES (?, ?, ?, 'Funnel', ?)")
    .run(id, "lgf_" + String(id).padStart(26, "0"), owner, pixel);
}

function seedSections(variantQuestionType = "FreeTextQuestion") {
  seedFunnel(51, 41, null);
  sql.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (61, 'lgn_00000000000000000000000061', 51)").run();
  const question = (key: string, label: string, secret: boolean) => ({
    type: "FreeTextQuestion", question_id: "part_" + key, question_key: key, internal_field: "stored_" + key,
    answer_type: "string", props: { label, dyn: { partner_option: { secret } } },
  });
  const sections = [
    { id: 71, owner: 41, variant: null, name: "Shared contact screen", parts: [{ type: "Stack", children: [
      question("private_pin", "Enter your PIN", true), question("nickname", "Your <nickname>", false),
    ] }] },
    { id: 72, owner: null, variant: 61, name: "Account screen", parts: [{ ...question("other_pin", "Account PIN", true), type: variantQuestionType }] },
    { id: 73, owner: 42, variant: null, name: "Separate quote", parts: [question("outside", "Outside this quote", true)] },
  ];
  for (const s of sections) {
    sql.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
      VALUES (?, ?, ?, 'quote_funnel', 'life', ?, ?)`).run(s.id, "lgs_" + s.id, s.name, s.name, JSON.stringify({ components: s.parts }));
    sql.prepare("INSERT INTO leadgen_funnel_pages (id, public_id, quote_id, variant_id, position) VALUES (?, ?, ?, ?, 1)")
      .run(s.id, "lgpg_" + s.id, s.owner, s.variant);
    sql.prepare("INSERT INTO leadgen_funnel_variant_sections (page_id, quote_id, variant_id, section_id, position) VALUES (?, ?, ?, ?, 1)")
      .run(s.id, s.owner, s.variant, s.id);
  }
}

const render = (extras = {}) => renderConnectorsPanel({ db: env.DB, quoteId: 41 }, extras);

function button(root: MiniNode, name: string): MiniNode {
  const match = root.querySelectorAll("button").find(b => b.textContent.trim() === name);
  if (!match) throw new Error("Missing button " + name);
  return match;
}
function field(root: MiniNode, name: string): MiniNode {
  const match = root.querySelector(`[name="${name}"]`);
  if (!match) throw new Error("Missing input " + name);
  return match;
}
function fill(node: MiniNode, value: string) {
  node.value = value;
  node.fire("input");
  node.fire("change");
}
function labelOf(root: MiniNode, control: MiniNode): string | undefined {
  const label = control.closest("label") ?? root.querySelectorAll("label").find(l => control.id && l.getAttribute("for") === control.id);
  const copy = label?.cloneNode(true);
  for (const child of copy?.querySelectorAll("input,select,textarea,button") ?? []) child.parentNode?.removeChild(child);
  return copy?.textContent.trim();
}
interface AreaAccess {
  get(): ConnectorsArea;
  set(value: ConnectorsArea): void;
  changed(fn: () => void): void;
}
async function mount(beforeRequest?: (path: string, init?: RequestInit) => void | Promise<void>) {
  const document = miniDocument(await render());
  const asked = dialogs(document);
  const fetch = vi.fn(async (path: string, init?: RequestInit) => {
    if (beforeRequest) await beforeRequest(path, init);
    return admin.request(path, init, env, ctx);
  });
  const window = Object.assign(new EventTarget(), { document, fetch, crypto, confirm: () => true, __L11_AREA__: undefined as AreaAccess | undefined });
  runInNewContext(CONNECTORS_SCRIPT, { window, document, crypto, fetch, confirm: window.confirm });
  const root = document.querySelector("[data-l11-connectors]")!;
  const picker = root.querySelector("dialog[data-l11-picker]")!;
  const editor = root.querySelector("dialog[data-l11-editor]")!;
  function add(label: string) {
    button(root, "+ Connector").click();
    expect(picker.hasAttribute("open")).toBe(true);
    button(picker, label).click();
    expect(picker.hasAttribute("open")).toBe(false);
    expect(editor.hasAttribute("open")).toBe(true);
  }
  function done() {
    button(editor, "Done").click();
    expect(editor.hasAttribute("open")).toBe(false);
  }
  async function remove() {
    button(root.querySelector("[data-l11-card]")!, "Remove").click();
    return asked.answer(true);
  }
  const canLeave = () => window.dispatchEvent(new Event("beforeunload", { cancelable: true }));
  return { root, picker, editor, access: window.__L11_AREA__!, fetch, add, done, remove, canLeave };
}

it("renders the saved cards and supplies the two mounts and only this quote's section and part choices", async () => {
  seedSections();
  const hook = web("</script><img src=x>");
  expect((await put(area(hook))).ok).toBe(true);
  const html = await render({ planHtml: "<h3>Event plan</h3>", testLinkHtml: "<button>Make a test link</button>" });
  const doc = miniDocument(html);
  const root = doc.querySelector("section[data-l11-connectors]")!;
  expect(root.getAttribute("data-quote-public-id")).toBe(quote);
  expect(root.querySelector("[data-l11-plan]")?.textContent).toBe("Event plan");
  expect(root.querySelector("[data-l11-test-link]")?.textContent).toBe("Make a test link");
  expect(root.querySelector('[role="status"]')).toBeTruthy();
  const card = root.querySelector("[data-l11-card]")!;
  expect(card.textContent).toContain(hook.name);
  expect(card.textContent).toContain("Send to a web address");
  expect(button(card, "Edit")).toBeTruthy();
  expect(button(card, "Remove")).toBeTruthy();
  expect(root.querySelector("img")).toBeNull();
  const initial = root.querySelector('script[type="application/json"][data-l11-area]')!.textContent;
  expect(initial).not.toContain("<");
  expect(JSON.parse(initial)).toEqual(area(hook));
  const sections = root.querySelector('script[type="application/json"][data-l11-sections]')!.textContent;
  expect(sections).not.toContain("<");
  expect(JSON.parse(sections)).toEqual({ sections: [
    { public_id: "lgs_71", name: "Shared contact screen", parts: [
      { id: "part_private_pin", label: "Enter your PIN" }, { id: "part_nickname", label: "Your <nickname>" },
    ] },
    { public_id: "lgs_72", name: "Account screen", parts: [{ id: "part_other_pin", label: "Account PIN" }] },
  ] });
});

it("places Save beside + Connector above the cards and the event plan", async () => {
  const root = miniDocument(await render({ planHtml: renderPlanMount() })).root;
  const add = button(root, "+ Connector"), save = button(root, "Save");
  expect(root.querySelectorAll("[data-l11-save]")).toHaveLength(1);
  expect(add.parentNode?.querySelectorAll("button").map(b => b.textContent)).toEqual(["+ Connector", "Save"]);
  const nodes = root.all();
  expect(nodes.indexOf(save)).toBeLessThan(nodes.indexOf(root.querySelector("[data-l11-list]")!));
  expect(nodes.indexOf(save)).toBeLessThan(nodes.indexOf(root.querySelector("[data-l11-grid]")!));
});

it("keeps the column names pinned within the scrollable event plan", async () => {
  const root = miniDocument(await render({ planHtml: renderPlanMount() })).root;
  expect(root.querySelector("[data-l11-plan] .table-wrapper [data-l11-grid] thead th")?.textContent).toBe("Moment");
  const css = root.querySelector("style")?.textContent;
  expect(css).toMatch(/\[data-l11-plan\] \.table-wrapper\s*\{[^}]*max-height:\s*\d+vh/);
  expect(css).toMatch(/\[data-l11-plan\] \.table-wrapper\s*\{[^}]*overflow:\s*auto/);
  expect(css).toMatch(/\[data-l11-grid\] thead th\s*\{[^}]*position:\s*sticky/);
  expect(css).toMatch(/\[data-l11-grid\] thead th\s*\{[^}]*top:\s*0/);
});

it("hides only the read-only token input in the variable picker and leaves the chip and button visible", async () => {
  const root = miniDocument(await render({ planHtml: renderPlanMount() })).root;
  const box = root.querySelector("[data-l11-field-template]")!.content!.querySelector("[data-l11-variable]")!;
  const target = box.querySelector("input[readonly][data-dyn-pick-only]")!;
  expect(box.querySelector("[data-dyn-var-target]")?.getAttribute("data-dyn-var-target")).toBe(target.id);
  expect(root.querySelector("style")?.textContent)
    .toMatch(/\[data-l11-variable\] input\[readonly\]\[data-dyn-pick-only\]\s*\{\s*display:\s*none/);
});

it("offers all eight destinations and saves the labelled settings for each, including the quote's existing Facebook pixels", async () => {
  seedFunnel(51, 41, "123450");
  seedFunnel(52, 41, "234560");
  seedFunnel(53, 41, "123450");
  seedFunnel(54, 41, null);
  seedFunnel(55, 42, "999999");
  const ui = await mount();
  const choices = ["Send to a web address", "Amplitude", "Facebook", "Google Analytics (server)", "Loops", "App account", "Google Ads", "AppLovin"];
  // S7 F4 (CR-S7-1): the picker also offers the one Pixel choice (its editor is covered by dyn-look-s7-custom-pixel-editor).
  expect(ui.picker.querySelectorAll("[data-l11-choice]").map(b => b.textContent.trim())).toEqual([...choices, "Pixel"]);
  for (const choice of choices) {
    ui.add(choice);
    const e = ui.editor;
    const preset = Object.values(PRESETS).find(p => p.label === choice);
    if (choice !== "Loops") {
      expect(e.querySelectorAll('[name="test_addresses_only"],[name="test_address_pattern"]')).toHaveLength(0);
    }
    for (const key of preset?.keyFields ?? []) {
      const input = e.querySelectorAll('input[type="password"]').find(i => labelOf(e, i) === key.label)!;
      expect(input.getAttribute("autocomplete")).toBe("off");
    }
    for (const input of e.querySelectorAll("input,select,textarea")) {
      if (!input.closest("[hidden]") && input.getAttribute("type") !== "hidden") expect(labelOf(e, input)).toBeTruthy();
    }
    fill(field(e, "name"), "Local " + choice);
    if (choice === "Google Ads") fill(field(e, "tag_id"), "AW-98765");
    else if (choice === "AppLovin") fill(field(e, "event_key"), "purchase-tag");
    else if (choice === "App account") fill(field(e, "base_url"), "https://account.example");
    else {
      fill(field(e, "url"), choice === "Google Analytics (server)" ? "https://collect.example/g/collect" : "https://partner.example/events");
      if (choice === "Send to a web address") {
        expect(field(e, "method").querySelectorAll("option").map(o => o.value).sort()).toEqual(["GET", "POST", "PUT"]);
        expect(field(e, "body").querySelectorAll("option").map(o => o.textContent.trim())).toEqual(["JSON", "Address parameters", "Form"]);
        fill(field(e, "method"), "PUT");
        fill(field(e, "body"), "form");
      }
      if (choice === "Facebook") {
        expect(e.querySelectorAll('[name="pixel_id"]').map(n => n.value).sort()).toEqual(["123450", "234560"]);
        button(e, "Add pixel ID").click();
        fill(e.querySelectorAll('[name="pixel_id"]').at(-1)!, "345670");
        button(e, "Remove pixel ID").click();
        field(e, "browser").checked = false;
        field(e, "browser").fire("change");
        expect(field(e, "server").checked).toBe(true);
      }
      if (choice === "Loops") {
        const testMode = field(e, "test_addresses_only");
        expect(labelOf(e, testMode)).toBe("Test mode: only send for test email addresses");
        testMode.checked = true;
        testMode.fire("change");
        const endings = field(e, "test_address_pattern");
        expect(labelOf(e, endings)).toBe("Test email endings");
        fill(endings, "@walk.invalid, @qa.example");
      }
    }
    ui.done();
  }
  button(ui.root, "Save").click();
  const local = ui.access.get();
  await vi.waitFor(async () => expect(await getArea()).toEqual(local));
  expect(local.connectors.map(c => c.name)).toEqual(choices.map(choice => "Local " + choice));
  expect(local.connectors.map(c => [c.kind, c.preset])).toEqual([
    ["web", undefined], ["web", "amplitude"], ["facebook", "facebook_server"], ["web", "ga4_server"],
    ["web", "loops"], ["app_account", "app_account"], ["google_ads", undefined], ["applovin", undefined],
  ]);
  expect(new Set(local.connectors.map(c => c.id)).size).toBe(choices.length);
  expect(local.connectors[0]?.web).toMatchObject({ method: "PUT", body: "form" });
  expect(local.connectors[2]?.facebook).toMatchObject({ pixel_ids: ["234560", "345670"], browser: false, server: true });
  expect(local.connectors[4]?.web).toMatchObject({ test_addresses_only: true, test_address_pattern: "@walk.invalid, @qa.example" });
  expect(local.connectors[5]?.app_account?.base_url).toBe("https://account.example");
  expect(local.connectors[6]?.google_ads?.tag_id).toBe("AW-98765");
  expect(local.connectors[7]?.applovin?.event_key).toBe("purchase-tag");
});

// contract untouched connector settings, L9b-43
it.each([
  ["@walk.invalid$", "@walk.invalid"],
  ["@qa\\.example$", "@qa.example"],
  ["@(example|test)\\.com$", "@example.com, @test.com"],
  [" @Mixed.Example, @QA.Example ", "@mixed.example, @qa.example"],
  ["", ""],
])("shows %s as email endings and preserves the stored Loops filter until it is edited", async (old, endings) => {
  const loops: Connector = { ...web("Walk mail"), preset: "loops", web: { ...PRESETS.loops.defaults, test_address_pattern: old } };
  expect((await put(area(loops))).ok).toBe(true);
  const ui = await mount();
  const save = button(ui.root, "Save");
  const status = ui.root.querySelector("[data-l11-status]")!;
  button(ui.root, "Edit").click();
  expect(field(ui.editor, "test_address_pattern").value).toBe(endings);
  ui.done();
  save.click();
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  expect(JSON.stringify(await getArea())).toBe(JSON.stringify(area(loops)));
  expect(ui.fetch.mock.calls.filter(([url, init]) => url === areaPath() && init?.method === "PUT")).toHaveLength(0);

  button(ui.root, "Edit").click();
  const edited = "@edited.invalid, @qa.example";
  fill(field(ui.editor, "test_address_pattern"), edited);
  ui.done();
  save.click();
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  const expected = area({ ...loops, web: { ...loops.web!, test_address_pattern: edited } });
  expect(JSON.stringify(await getArea())).toBe(JSON.stringify(expected));
});

// R7-335: "old regex shown as unmatched in editor". A pattern that still works must not be called unmatched.
it.each([
  [".*", ".*"],
  ["@(qa|walk)\\.invalid$", "@(qa|walk).invalid"],
  [".*@qa.invalid, @walk.invalid", ".*@qa.invalid"],
  ["^qa@walk\\.invalid$", "^qa@walk\\.invalid$"],
  // Review of 2a3c01e3: these matched nobody and got no note. The last four matched as bare endings before "@" was required.
  ["@example\\.com$|@test\\.com$", "@example.com$|@test.com"],
  ["@example.com|@test.com", "@example.com|@test.com"],
  [".*qa@example.com", ".*qa@example.com"],
  ["*@example.com", "*@example.com"],
  [".+@example.com, .+qa@example.com", ".+@example.com, .+qa@example.com"],
  ["@example.com; @test.com", "@example.com; @test.com"],
  ["@.example.com", "@.example.com"],
  ["@example.com, .example.com", ".example.com"],
  [".com", ".com"],
  ["com", "com"],
  ["-shop.example", "-shop.example"],
  ["@qa\\.invalid$", undefined],
  ["@example.com", undefined],
  ["example.com", undefined],
  ["qa@example.com, .qa@test.invalid, first.last+qa@test.invalid", undefined],
  ["@my-shop.co.example, @xn--bcher-kva.example, @b\u00fccher.example, @1a.example", undefined],
  ["@(example|test)\\.com$", undefined],
  ["+qa@test.invalid, example.com", undefined],
  [undefined, undefined],
])("says which stored Loops test endings never match: %s", async (old, unmatched) => {
  const loops: Connector = { ...web("Walk mail"), preset: "loops", web: { ...PRESETS.loops.defaults, test_address_pattern: old } };
  expect((await put(area(loops))).ok).toBe(true);
  const ui = await mount();
  button(ui.root, "Edit").click();
  const endings = field(ui.editor, "test_address_pattern");
  const notes = () => endings.parentNode!.querySelectorAll("p").filter(p => !p.hidden).map(p => p.textContent)
    .filter(text => /never match/i.test(text));
  if (unmatched === undefined) {
    expect(notes()).toEqual([]);
    return;
  }
  expect(notes()).toHaveLength(1);
  expect(notes()[0]).toContain(": " + unmatched + ". ");
  expect(endings.getAttribute("aria-describedby")!.split(" ").map(id => ui.editor.querySelector("#" + id)?.textContent))
    .toContain(notes()[0]);
  fill(endings, "@walk.invalid");
  expect(notes()).toEqual([]);
});

it.each(["Done", "Save"])("%s keeps every pending key in the editor until the vault confirms it", async action => {
  const ui = await mount();
  const save = button(ui.root, "Save"), status = ui.root.querySelector("[data-l11-status]")!;
  save.click();
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  ui.add("Facebook");
  fill(field(ui.editor, "pixel_id"), "123456");
  const accessToken = field(ui.editor, "capi_token"), testCode = field(ui.editor, "test_event_code");
  fill(accessToken, "fixture-access-pending-1234");
  fill(testCode, "fixture-test-pending-5678");
  expect(status.textContent).not.toBe("Saved");
  const finish = action === "Done" ? button(ui.editor, "Done") : save;
  const saves = ui.editor.querySelectorAll("button").filter(b => b.textContent === "Save key");
  ui.fetch.mockClear();
  for (const [index, input, last4] of [[0, accessToken, "1234"], [1, testCode, "5678"]] as const) {
    finish.click();
    expect(ui.editor.hasAttribute("open")).toBe(true);
    expect(ui.editor.querySelector("[data-l11-editor-status]")?.textContent).toContain("Save key");
    expect(status.textContent).not.toBe("Saved");
    expect(input.value.endsWith(last4)).toBe(true);
    expect(ui.fetch.mock.calls.some(([path]) => path === areaPath())).toBe(false);
    saves[index]!.click();
    await vi.waitFor(() => expect(ui.editor.textContent).toContain("ends in " + last4));
  }
  ui.done();
  save.click();
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  const stored = await getArea(), id = stored.connectors[0]!.id;
  expect((await vaultList(env.DB, { kind: "connector", id })).map(k => k.last4).sort()).toEqual(["1234", "5678"]);
  expect(JSON.stringify(stored)).not.toContain("fixture-");
  for (const test of [true,false]) {
    const request = await delivery(stored.connectors[0]!,test);
    expect(new URL(request.url).searchParams.get("access_token")).toBe("fixture-access-pending-1234");
    expect(JSON.parse(request.body!).test_event_code).toBe(test ? "fixture-test-pending-5678" : undefined);
  }
});

it("keeps a late area save from announcing Saved over a newly typed replacement key", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ui = await mount((path, init) => { if (path === areaPath() && init?.method === "PUT") return gate; });
  const save = button(ui.root, "Save");
  save.click();
  await vi.waitFor(() => expect(ui.fetch.mock.calls.some(([path]) => path === areaPath())).toBe(true));
  ui.add("Amplitude");
  fill(field(ui.editor, "api_key"), "fixture-new-pending-key");
  release();
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(ui.root.querySelector("[data-l11-status]")?.textContent).not.toBe("Saved");
});

it("warns before unload until the latest connector revision is saved, including after a rejected save", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ui = await mount((path, init) => { if (path === areaPath() && init?.method === "PUT") return gate; });
  const save = button(ui.root, "Save");
  const status = ui.root.querySelector("[data-l11-status]")!;
  expect(ui.canLeave()).toBe(true);
  ui.add("Amplitude");
  ui.done();
  expect(ui.canLeave()).toBe(false);
  save.click();
  await vi.waitFor(() => expect(ui.fetch.mock.calls.some(([path]) => path === areaPath())).toBe(true));
  button(ui.root, "Edit").click();
  fill(field(ui.editor, "url"), "http://invalid.example/events");
  ui.done();
  release();
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect(status.textContent).toBe("Unsaved changes");
  expect(ui.canLeave()).toBe(false);
  save.click();
  await vi.waitFor(() => expect(status.textContent).toContain("Enter an HTTPS address."));
  expect(ui.canLeave()).toBe(false);
  button(ui.root, "Edit").click();
  fill(field(ui.editor, "url"), "https://partner.example/events");
  ui.done();
  save.click();
  await vi.waitFor(() => expect(status.textContent).toBe("Saved"));
  expect(ui.canLeave()).toBe(true);
});

it("warns before unload while a key write is pending on a saved connector", async () => {
  const connector: Connector = { ...web("Metrics"), preset: "amplitude" };
  expect((await put(area(connector))).ok).toBe(true);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ui = await mount((path, init) => { if (path === vaultPath(connector.id) + "/api_key" && init?.method === "PUT") return gate; });
  button(ui.root, "Edit").click();
  fill(field(ui.editor, "api_key"), "fixture-metrics-1234");
  const saveKey = button(ui.editor, "Save key");
  saveKey.click();
  button(ui.editor, "Cancel").click();
  const couldLeaveDuringWrite = ui.canLeave();
  release();
  await vi.waitFor(() => expect(saveKey.disabled).toBe(false));
  expect(couldLeaveDuringWrite).toBe(false);
  expect(ui.canLeave()).toBe(true);
});

it("warns before unload until canceling a draft finishes deleting its saved key", async () => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ui = await mount((_path, init) => { if (init?.method === "DELETE") return gate; });
  ui.add("Amplitude");
  fill(field(ui.editor, "api_key"), "fixture-abandoned-1234");
  button(ui.editor, "Save key").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("ends in 1234"));
  button(ui.editor, "Cancel").click();
  await vi.waitFor(() => expect(ui.fetch.mock.calls.some(([, init]) => init?.method === "DELETE")).toBe(true));
  const couldLeaveDuringDelete = ui.canLeave();
  release();
  await vi.waitFor(() => expect(ui.editor.hasAttribute("open")).toBe(false));
  expect(couldLeaveDuringDelete).toBe(false);
  expect(ui.canLeave()).toBe(true);
});

it("shows Key missing for a required key and replaces it with the masked vault hint when saved", async () => {
  const connector: Connector = { ...web("Metrics"), preset: "amplitude" };
  expect((await put(area(connector))).ok).toBe(true);
  const ui = await mount();
  button(ui.root, "Edit").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("Key missing"));
  fill(field(ui.editor, "api_key"), "fixture-new-key-1357");
  button(ui.editor, "Save key").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("Saved · ends in 1357"));
  expect(ui.editor.textContent).not.toContain("Key missing");
  // R6B-30: the key is stored by its own button, so Done leaves nothing unsaved.
  ui.done();
  expect(ui.root.querySelector("[data-l11-status]")!.textContent).not.toContain("Unsaved");
  expect(ui.canLeave()).toBe(true);
});

it("saves a masked preset key immediately and restores only its vault hint when reopened", async () => {
  const ui = await mount();
  ui.add("Amplitude");
  const input = field(ui.editor, "api_key");
  expect(input.getAttribute("type")).toBe("password");
  expect(input.getAttribute("autocomplete")).toBe("off");
  const secret = "fixture-amplitude-key-4916";
  fill(input, secret);
  button(ui.editor, "Save key").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("Saved · ends in 4916"));
  expect(input.value).toBe("");
  expect(await getArea()).toEqual(area());

  ui.done();
  const id = ui.access.get().connectors[0]!.id;
  const ownerPath = vaultPath(id);
  const write = ui.fetch.mock.calls.find(([path, init]) => path === ownerPath + "/api_key" && init?.method === "PUT");
  expect(JSON.parse(String(write?.[1]?.body))).toEqual({ value: secret });
  expect(ui.fetch.mock.calls.slice(ui.fetch.mock.calls.indexOf(write!) + 1)
    .some(([path, init]) => path === ownerPath && (init?.method ?? "GET") === "GET")).toBe(true);
  const info = await admin.request(ownerPath, {}, env, ctx);
  expect(await info.json()).toEqual([{ name: "api_key", last4: "4916", updated_at: expect.any(String) }]);
  const storedKey = sql.prepare("SELECT cipher FROM leadgen_dyn_vault WHERE owner_id = ?").get(id);
  expect(storedKey).toMatchObject({ cipher: expect.any(String) });
  expect(JSON.stringify(storedKey)).not.toContain(secret);

  button(ui.root, "Save").click();
  await vi.waitFor(async () => expect(await getArea()).toEqual(ui.access.get()));
  const areaWrite = ui.fetch.mock.calls.find(([path, init]) => path === areaPath() && init?.method === "PUT");
  expect(String(areaWrite?.[1]?.body)).not.toContain(secret);
  expect(JSON.stringify(await getArea())).not.toContain(secret);
  expect(await render()).not.toContain(secret);
  const reopened = await mount();
  button(reopened.root, "Edit").click();
  await vi.waitFor(() => expect(reopened.editor.textContent).toContain("Saved · ends in 4916"));
  const replace = field(reopened.editor, "api_key");
  expect(replace.value).toBe("");
  fill(replace, "tinykey");
  button(reopened.editor, "Save key").click();
  await vi.waitFor(() => {
    expect(replace.value).toBe("");
    expect(reopened.editor.textContent).toContain("Saved");
    expect(reopened.editor.textContent).not.toContain("4916");
  });
  expect((await vaultList(env.DB, { kind: "connector", id }))[0]?.last4).toBeNull();
  expect(reopened.root.innerHTML).not.toContain("tinykey");
});

it("keeps a plain header value and a saved header key separate on the web connector", async () => {
  const ui = await mount();
  ui.add("Send to a web address");
  const e = ui.editor;
  fill(field(e, "url"), "https://research.example/visit");
  button(e, "Add header").click();
  fill(field(e, "header_name"), "Content-Language");
  fill(field(e, "header_value"), "en");
  button(e, "Add header").click();
  fill(e.querySelectorAll('[name="header_name"]')[1]!, "Authorization");
  const source = e.querySelectorAll('[name="header_source"]')[1]!;
  expect(source.querySelectorAll("option").map(n => n.textContent.trim())).toContain("Use a saved key");
  fill(source, "vault");
  fill(field(e, "key_name"), "partner_key");
  const input = field(e, "header_key");
  expect(labelOf(e, input)).toBeTruthy();
  expect(input.getAttribute("type")).toBe("password");
  expect(input.getAttribute("autocomplete")).toBe("off");
  const key = "fixture-only-header-8571";
  fill(input, key);
  button(e, "Save key").click();
  await vi.waitFor(() => expect(e.textContent).toContain("Saved · ends in 8571"));
  expect(input.value).toBe("");
  ui.done();
  button(ui.root, "Save").click();
  const local = ui.access.get();
  await vi.waitFor(async () => expect(await getArea()).toEqual(local));
  expect(local.connectors[0]?.web?.headers).toEqual([
    { name: "Content-Language", value: "en" }, { name: "Authorization", vault: "partner_key" },
  ]);
  expect(await render()).not.toContain(key);
  expect(JSON.stringify(local)).not.toContain(key);
});

it("preserves a masked header value while the operator finishes naming its vault key", async () => {
  const ui = await mount();
  ui.add("Send to a web address");
  button(ui.editor, "Add header").click();
  fill(field(ui.editor, "header_source"), "vault");
  fill(field(ui.editor, "header_key"), "fixture-header-pending-9876");
  fill(field(ui.editor, "key_name"), "header_key");
  button(ui.editor, "Done").click();
  expect(ui.editor.hasAttribute("open")).toBe(true);
  expect(field(ui.editor, "header_key").value.endsWith("9876")).toBe(true);
  button(ui.editor, "Save key").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("ends in 9876"));
});

it("keeps a failed masked key available for retry through the same Save key button", async () => {
  const ui = await mount();
  ui.add("Amplitude");
  const input = field(ui.editor, "api_key");
  fill(input, "fixture-retry-key-4368");
  ui.fetch.mockResolvedValueOnce(new Response(null, { status: 503 }));
  const saveKey = button(ui.editor, "Save key");
  saveKey.click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("Could not save the key"));
  button(ui.root, "Save").click();
  expect(input.value.endsWith("4368")).toBe(true);
  expect(ui.editor.hasAttribute("open")).toBe(true);
  expect(ui.fetch.mock.calls.some(([path]) => path === areaPath())).toBe(false);
  saveKey.click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("ends in 4368"));
  expect(input.value).toBe("");
});

it("ships the connector editor as ASCII with ES5 syntax", () => {
  expect(/[^\x00-\x7f]/.test(CONNECTORS_SCRIPT)).toBe(false);
  expect(/=>|\b(?:let|const|async|await)\b|\bcatch\s*\{/.test(CONNECTORS_SCRIPT)).toBe(false);
});

it.each(["Cancel", "Remove"])("discards a saved key when a new connector is abandoned with %s before the area is saved", async action => {
  const ui = await mount();
  ui.add("Amplitude");
  fill(field(ui.editor, "api_key"), "discarded-fixture-3851");
  button(ui.editor, "Save key").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("Saved · ends in 3851"));
  const row = sql.prepare("SELECT owner_id FROM leadgen_dyn_vault WHERE owner_kind = 'connector' AND key_name = 'api_key'")
    .get() as { owner_id: string };
  if (action === "Cancel") {
    button(ui.editor, "Cancel").click();
  } else {
    ui.done();
    expect(ui.access.get().connectors[0]?.id).toBe(row.owner_id);
    expect((await ui.remove())[1]).toContain("It was not saved yet: its keys are gone for good at once.");
  }
  await vi.waitFor(async () => {
    expect(ui.editor.hasAttribute("open")).toBe(false);
    expect(ui.access.get()).toEqual(area());
    expect(await vaultList(env.DB, { kind: "connector", id: row.owner_id })).toEqual([]);
  });
  expect(await getArea()).toEqual(area());
});

it.each(["before", "after"])("discards a new connector's key when Remove is pressed %s its area save returns 400", async timing => {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const ui = await mount((url, init) => { if (url === areaPath() && init?.method === "PUT") return gate; });
  ui.add("Amplitude");
  fill(field(ui.editor, "url"), "http://insecure.example/events");
  fill(field(ui.editor, "api_key"), "rejected-fixture-3851");
  button(ui.editor, "Save key").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("Saved · ends in 3851"));
  ui.done();
  const { id } = ui.access.get().connectors[0]!;
  const save = button(ui.root, "Save");
  save.click();
  const index = await vi.waitFor(() => {
    const at = ui.fetch.mock.calls.findIndex(([url, init]) => url === areaPath() && init?.method === "PUT");
    expect(at).toBeGreaterThanOrEqual(0);
    return at;
  });
  if (timing === "before") await ui.remove();
  release();
  expect((await ui.fetch.mock.results[index]!.value).status).toBe(400);
  if (timing === "after") {
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    await ui.remove();
  }
  await vi.waitFor(async () => {
    expect(ui.access.get()).toEqual(area());
    expect(await vaultList(env.DB, { kind: "connector", id })).toEqual([]);
  });
  expect(await getArea()).toEqual(area());
});

it("reconciles a committed vault PUT with a lost response when the draft is canceled", async () => {
  const ui = await mount();
  ui.add("Amplitude");
  const input = field(ui.editor, "api_key");
  ui.fetch.mockImplementationOnce(async (path, init) => {
    await admin.request(path, init, env, ctx);
    throw new TypeError("Response lost");
  });
  fill(input, "lost-response-fixture");
  button(ui.editor, "Save key").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("Could not save the key"));
  expect(input.value).toBe("lost-response-fixture");
  expect(ui.editor.innerHTML).not.toContain("lost-response-fixture");
  const { owner_id: id } = sql.prepare("SELECT owner_id FROM leadgen_dyn_vault WHERE key_name = ?")
    .get("api_key") as { owner_id: string };
  const owner = { kind: "connector" as const, id };
  await vaultPut(env.DB, env, owner, "other_key", "other-key-fixture");
  const beforeCancel = ui.fetch.mock.calls.length;
  button(ui.editor, "Cancel").click();
  await vi.waitFor(() => expect(ui.editor.hasAttribute("open")).toBe(false));
  expect(ui.fetch.mock.calls.slice(beforeCancel).map(([path, init]) => [init?.method ?? "GET", path])).toEqual([
    ["GET", vaultPath(id)], ["DELETE", vaultPath(id) + "/api_key"],
  ]);
  expect((await vaultList(env.DB, owner)).map(key => key.name)).toEqual(["other_key"]);
  expect(await getArea()).toEqual(area());
});

it.each([401, 403])("discards a new connector after access returns following a %i quote save", async status => {
  const ui = await mount();
  ui.add("Amplitude");
  fill(field(ui.editor, "api_key"), "auth-rejected-fixture-3851");
  button(ui.editor, "Save key").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("Saved · ends in 3851"));
  ui.done();
  const { id } = ui.access.get().connectors[0]!;
  ui.fetch.mockImplementationOnce(async (path, init) => status === 401
    ? admin.request(path, init, { ...env, DEV_BYPASS_AUTH: "false" }, ctx)
    : Response.json({ error: "Forbidden: service token not allowed" }, { status }));
  const save = button(ui.root, "Save");
  save.click();
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  expect((await ui.fetch.mock.results.at(-1)!.value).status).toBe(status);
  expect(await getArea()).toEqual(area());
  await ui.remove();
  await vi.waitFor(async () => {
    expect(ui.access.get()).toEqual(area());
    expect(await vaultList(env.DB, { kind: "connector", id })).toEqual([]);
  });
});

it("does not recreate an existing connector's key when a slow key PUT finishes during removal", async () => {
  const hook: Connector = { ...web("Existing partner"), preset: "amplitude" };
  expect((await put(area(hook))).ok).toBe(true);
  let releaseKey!: () => void;
  const gate = new Promise<void>(resolve => { releaseKey = resolve; });
  const path = vaultPath(hook.id) + "/api_key";
  const ui = await mount((url, init) => { if (url === path && init?.method === "PUT") return gate; });
  button(ui.root, "Edit").click();
  fill(field(ui.editor, "api_key"), "slow-partner-fixture");
  button(ui.editor, "Save key").click();
  const index = await vi.waitFor(() => {
    const at = ui.fetch.mock.calls.findIndex(([url, init]) => url === path && init?.method === "PUT");
    expect(at).toBeGreaterThanOrEqual(0);
    return at;
  });
  const keyWrite: Promise<Response> = ui.fetch.mock.results[index]!.value;

  const save = button(ui.root, "Save");
  let saveRequested = false;
  async function removeAndSave() {
    if (ui.editor.hasAttribute("open")) button(ui.editor, "Done").click();
    if (ui.editor.hasAttribute("open")) return;
    const card = ui.root.querySelector("[data-l11-card]");
    if (card && !button(card, "Remove").disabled) await ui.remove();
    if (!ui.access.get().connectors.length && !saveRequested && !save.disabled) {
      save.click();
      saveRequested = true;
    }
  }
  await removeAndSave();
  // Give an already-dispatched area write a full turn to finish before releasing the key PUT.
  await new Promise<void>(resolve => setImmediate(resolve));
  releaseKey();
  expect((await keyWrite).ok).toBe(true);
  await vi.waitFor(async () => {
    await removeAndSave();
    expect(await getArea()).toEqual(area());
    expect(await vaultList(env.DB, { kind: "connector", id: hook.id })).toEqual([]);
  });
});

it("notifies the event plan of edits and removal, and saves the current shared area", async () => {
  const first = web("First research partner"), second = web("Second research partner");
  const initial = area(first, second);
  const cellFor = (c: Connector): Cell => ({ key: randomUUID(), connector_id: c.id, event: "arrival", rules: {}, fields: [] });
  initial.plan.push({ moment: "screen_seen", cells: [cellFor(first), cellFor(second)] });
  const ui = await mount();
  const changed = vi.fn(() => ui.access.get().connectors.map(c => c.name));
  ui.access.changed(changed);
  ui.access.set(initial);
  expect(changed.mock.results.at(-1)?.value).toEqual([first.name, second.name]);
  button(ui.root, "Edit").click();
  fill(field(ui.editor, "name"), "Updated name");
  ui.done();
  expect(changed.mock.results.at(-1)?.value).toEqual(["Updated name", second.name]);
  await ui.remove();
  expect(changed.mock.results.at(-1)?.value).toEqual([second.name]);
  const expected = area(second);
  expected.plan.push({ moment: "screen_seen", cells: [initial.plan[0]!.cells.find(c => c.connector_id === second.id)!] });
  expect(ui.access.get()).toEqual(expected);
  button(ui.root, "Save").click();
  await vi.waitFor(async () => expect(await getArea()).toEqual(expected));
});

it("rejects invalid settings with a plain message, preserving the previous area", async () => {
  const original = area(web("Existing partner"));
  expect((await put(original)).ok).toBe(true);
  const invalid = web("Broken address");
  invalid.web!.url = "no address";
  const result = await put(area(invalid));
  expect(result.status).toBe(400);
  expect(await result.json()).toMatchObject({ issues: [{ code: "invalid_url", message: expect.stringContaining("Enter an HTTPS address.") }] });
  expect(await getArea()).toEqual(original);
  expect((await put(original, "lgq_00000000000000000000000043")).status).toBe(404);
  expect((await admin.request(areaPath(), {}, { ...env, DEV_BYPASS_AUTH: "false" }, ctx)).status).toBe(401);
});

it("keeps unrecognized stored credentials out of the editor and GET, and accepts replacement settings", async () => {
  const hook = web("Partner");
  const sample = "unrecognized-credential-fixture";
  const invalid = { ...hook, web: { ...hook.web!, unrecognized_key: sample } };
  sql.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (41, 'connectors', ?)")
    .run(JSON.stringify(area(invalid)));
  const response = await admin.request(areaPath(), {}, env, ctx);
  expect(response.status).toBe(500);
  expect(await response.json()).toEqual({ error: "The saved connector settings could not be read." });
  const html = await render();
  expect(html).not.toContain(sample);
  expect(miniDocument(html).querySelector("[data-l11-area]")).toBeNull();
  const malformed = await put({ ...area(hook), secret_answers: sample });
  expect(malformed.status).toBe(400);
  expect(await malformed.text()).not.toContain(sample);
  expect((await put(area(hook))).ok).toBe(true);
  expect(await getArea()).toEqual(area(hook));
  expect((await render())).not.toContain(sample);
});

it("derives hidden answers from shared questions and registered answer parts and accepts them only for setting an app account password", async () => {
  const type = "T8PartnerInput";
  registerDynComponent({ lane: "l11", type, packs: [], validate: () => [], project: node => node,
    catalog: { category: "input", scope: "section", produces: "string", tokenSlots: [] } });
  seedSections(type);
  await markNewerEngine(sql, 51); // CR-S2-8: the Event plan (Funnel connections) is a newer-engine feature
  const account: Connector = { name: "Accounts", id: randomUUID(), kind: "app_account", preset: "app_account", app_account: { base_url: "https://account.example" } };
  const settings = area(account);
  const cell: Cell = {
    key: randomUUID(), connector_id: account.id, op: "register", event: "", rules: {},
    fields: ["private_pin", "other_pin"].map(key => ({ name: key, source: { template: "{{v:p}}", spans: { p: { var: `answer:${key}` } } } })),
  };
  settings.plan.push({ moment: "email_given", cells: [cell] });
  const denied = await put({ ...settings, secret_answers: [] });
  expect(denied.status).toBe(400);
  const { issues } = await denied.json() as { issues: Array<{ code: string; message: string }> };
  expect(issues.map(i => i.code)).toEqual(["secret_answer", "secret_answer"]);
  expect(issues[0]?.message).toBe("A hidden-typing answer can only be used to set an app account password.");
  expect(await getArea()).toEqual(area());

  cell.op = "set_password";
  expect((await put({ ...settings, secret_answers: ["outside"] })).ok).toBe(true);
  const row = sql.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = 41 AND area = 'connectors'").get() as { json: string };
  expect((JSON.parse(row.json) as ConnectorsArea).secret_answers?.sort()).toEqual([
    "other_pin", "private_pin", "q_part_other_pin", "q_part_private_pin",
  ]);
  expect(await getArea()).toEqual(settings);
  const initial = miniDocument(await render()).querySelector("[data-l11-area]")!;
  expect(JSON.parse(initial.textContent)).toEqual(settings);
});

it("deletes every key of an unreferenced connector and preserves keys belonging to a copy or another owner", async () => {
  const onlyHere = web("Original partner"), shared = web("Shared partner");
  expect((await put(area(onlyHere, shared))).ok).toBe(true);
  expect((await put(area(shared), copy)).ok).toBe(true);
  const connectorOwner = (c: Connector) => ({ kind: "connector" as const, id: c.id });
  for (const c of [onlyHere, shared]) {
    for (const name of ["partner_key", "test_code"]) await vaultPut(env.DB, env, connectorOwner(c), name, "fixture-key-value-" + name);
  }
  const unrelated = { kind: "quote" as const, id: onlyHere.id };
  await vaultPut(env.DB, env, unrelated, "quote_key", "unrelated-fixture");
  expect((await put(area())).ok).toBe(true);
  expect(await vaultList(env.DB, connectorOwner(onlyHere))).toEqual([]);
  expect((await vaultList(env.DB, connectorOwner(shared))).map(info => info.name)).toEqual(["partner_key", "test_code"]);
  expect(await getArea(copy)).toEqual(area(shared));
  expect((await put(area(), copy)).ok).toBe(true);
  expect((await put(area(), copy)).ok).toBe(true);
  expect(await vaultList(env.DB, connectorOwner(shared))).toEqual([]);
  expect((await vaultList(env.DB, unrelated)).map(info => info.name)).toEqual(["quote_key"]);
});

it("keeps the connector and its keys together when the replacement settings cannot be written", async () => {
  const hook = web("Existing partner");
  const owner = { kind: "connector" as const, id: hook.id };
  expect((await put(area(hook))).ok).toBe(true);
  await vaultPut(env.DB, env, owner, "api_key", "sample-partner-key");
  const before = await vaultList(env.DB, owner);
  sql.prepare(`CREATE TEMP TRIGGER reject_test_save BEFORE UPDATE OF json ON leadgen_dyn_quote_settings
    BEGIN SELECT RAISE(ABORT, 'Test write failed'); END`).run();
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await put(area())).status).toBe(500);
  expect(await getArea()).toEqual(area(hook));
  expect(await vaultList(env.DB, owner)).toEqual(before);
  sql.prepare("DROP TRIGGER reject_test_save").run();
  expect((await put(area())).ok).toBe(true);
  expect(await vaultList(env.DB, owner)).toEqual([]);
});

it("retains a key while another quote's references are unreadable and can clean it up after that quote is repaired", async () => {
  const hook = web("Shared partner");
  const owner = { kind: "connector" as const, id: hook.id };
  expect((await put(area(hook))).ok).toBe(true);
  await vaultPut(env.DB, env, owner, "api_key", "sample-shared-key");
  sql.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (42, 'connectors', ?)")
    .run(JSON.stringify(area(hook)).slice(0, -1));
  expect((await put(area())).ok).toBe(true);
  expect((await vaultList(env.DB, owner)).map(entry => entry.name)).toEqual(["api_key"]);
  expect((await put(area(hook), copy)).ok).toBe(true);
  expect((await put(area(), copy)).ok).toBe(true);
  expect(await vaultList(env.DB, owner)).toEqual([]);
});

it("awaits published-shell purges for just the enabled sites of a successfully saved quote", async () => {
  const add = sql.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, ?, ?)");
  add.run("first", 41, 1);
  add.run("second", 41, 1);
  add.run("disabled", 41, 0);
  add.run("other", 42, 1);
  const finished: string[] = [];
  const purge = vi.spyOn(invalidation, "invalidateOnQuoteActivation").mockImplementation(async (_, siteId) => {
    await new Promise<void>(resolve => setImmediate(resolve));
    finished.push(siteId);
    return { site_id: siteId, cache_keys_deleted: 0 };
  });
  expect((await put({})).status).toBe(400);
  await getArea();
  expect(purge).not.toHaveBeenCalled();
  expect((await put(area(web("A partner")))).ok).toBe(true);
  expect(finished.sort()).toEqual(["first", "second"]);
  for (const siteId of finished) expect(purge).toHaveBeenCalledWith(env, siteId, quote, ctx);
});

async function delivery(connector: Connector, test: boolean) {
  const preset = PRESETS[connector.preset!];
  const [request] = await buildCellRequests(connector, {
    connector_id: connector.id, key:"local", event:"local", fields:[], rules:{},
  }, { envelope: { event_id:"one", visitor_id:"sample", props:{}, ts:1, test }, values:{}, page:{} } as never,preset);
  return resolveSecrets(request!, name => vaultGet(env.DB, env, { kind:"connector", id:connector.id }, name));
}

it.each(["Amplitude","Loops"])("builds %s delivery with only that connection's freshly saved key",async choice => {
  const ui = await mount();
  ui.add(choice);
  const key = randomUUID();
  fill(field(ui.editor,"api_key"),key);
  button(ui.editor,"Save key").click();
  await vi.waitFor(() => expect(ui.editor.textContent).toContain("ends in " + key.slice(-4)));
  ui.done();
  button(ui.root,"Save").click();
  await vi.waitFor(async () => expect((await getArea()).connectors).toHaveLength(1));
  const stored = await getArea();
  expect(JSON.stringify(stored)).not.toContain(key);
  const request = await delivery(stored.connectors[0]!,false);
  if (choice === "Amplitude") expect(JSON.parse(request.body!).api_key).toBe(key);
  else expect(new Headers(request.headers).get("Authorization")).toBe("Bearer " + key);
});
