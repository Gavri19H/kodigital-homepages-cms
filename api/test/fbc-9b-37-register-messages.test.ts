import { afterEach, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea, type ProjectedCell } from "../src/public/leadgen/dynamic/l11/shared/project";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const account: Connector = { id: crypto.randomUUID(), name: "Accounts", kind: "app_account",
  app_account: { base_url: "https://account.example" } };
const facebook: Connector = { id: crypto.randomUUID(), name: "Facebook", kind: "facebook",
  facebook: { pixel_ids: ["12345678"], browser: true, server: true, api_version: "v22.0" } };
const register: Cell = { key: "signup", connector_id: account.id, op: "register", event: "", fields: [], rules: {} };
const projectedRegister: ProjectedCell = { k: "signup", c: "app", e: "", f: [], r: {}, op: "register" };
const messages = {
  signup_failed: "  Please try signing up again.  ",
  already_has_account: "You can sign in with this email.",
  taking_too_long: "Sign-up is taking longer than usual.",
  paypro_pending: "Your order is being confirmed.",
};
const cellPath = "plan[0].cells[0].";

function area(...cells: Cell[]): ConnectorsArea {
  return { v: 1, connectors: [account, facebook], plan: [{ moment: "button_tapped", cells }] };
}

async function openEditor() {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const db = createDb();
  const bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: "register-messages-test-key" };
  const { ctx, promises } = ctxCapture();
  onTestFinished(async () => { try { await Promise.all(promises); } finally { db.close(); } });
  const request = (method: string, path: string, body?: unknown) => admin.request("/api/admin/leadgen" + path,
    { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, bindings, ctx);
  const created = await request("POST", "/quotes", { quote_name: "Membership", activity: "quote_funnel", verticals: ["life"] });
  expect(created.status).toBe(201);
  const quote = await created.json() as { id: number; public_id: string };
  await markNewerEngine(db); // CR-S2-8: the Funnel connections area (sign-up messages) is a newer-engine feature
  const path = "/dyn/l11/quotes/" + quote.public_id + "/connectors";
  const put = (settings: ConnectorsArea) => request("PUT", path, settings);
  expect((await put(area(register))).status).toBe(200);
  const stored = () => (db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
    .get(quote.id) as { json: string }).json;
  return { put, get: () => request("GET", path), stored };
}

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); __resetDynamicRegistryForTests(); });

it("round-trips four sign-up messages and 15 seconds through the admin routes and browser projection", async () => {
  const editor = await openEditor();
  const settings = area({ ...register, messages, wait_s: 15 });
  const saved = await editor.put(settings);
  expect(saved.status).toBe(200);
  expect(await saved.json()).toEqual(settings);
  const read = await editor.get();
  expect(read.status).toBe(200);
  expect(await read.json()).toEqual(settings);
  expect(editor.stored()).toBe(JSON.stringify({ ...settings, secret_answers: [] }));
  expect(projectConnectorsArea(JSON.parse(editor.stored()))?.m.button_tapped)
    .toStrictEqual([{ ...projectedRegister, msg: messages, wait_s: 15 }]);
});

it("stores either setting independently, including 120 Unicode characters and both wait bounds", async () => {
  const editor = await openEditor();
  const subset = { taking_too_long: "🌱".repeat(120) };
  const settings = area({ ...register, messages: subset },
    { ...register, key: "short", wait_s: 1 }, { ...register, key: "long", wait_s: 120 });
  expect((await editor.put(settings)).status).toBe(200);
  expect(JSON.parse(editor.stored()).plan).toEqual(settings.plan);
  expect(projectConnectorsArea(JSON.parse(editor.stored()))?.m.button_tapped).toStrictEqual([
    { ...projectedRegister, msg: subset }, { ...projectedRegister, k: "short", wait_s: 1 },
    { ...projectedRegister, k: "long", wait_s: 120 },
  ]);
});

it.each([
  ["identify", account, "identify"], ["profile", account, "profile"], ["checkout", account, "checkout_opened"],
  ["password", account, "set_password"], ["event", account, "event"], ["omitted operation", account, undefined],
  ["non-account register", facebook, "register"],
] satisfies [string, Connector, Cell["op"]][])("refuses both settings on %s and omits them from every projected leg", async (_name, target, op) => {
  const editor = await openEditor();
  const previous = editor.stored();
  const cell = { ...register, connector_id: target.id, op, event: "Visited" };
  const settings = area({ ...cell, messages, wait_s: 15 });
  const refused = await editor.put(settings);
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ issues: [
    { path: cellPath + "messages", message: "Set sign-up messages only for app account registration." },
    { path: cellPath + "wait_s", message: 'Set "Wait at most" only for app account registration.' },
  ] });
  expect(editor.stored()).toBe(previous);
  const cells = projectConnectorsArea(settings)?.m.button_tapped;
  expect(cells?.map(c => c.c)).toEqual(target === facebook ? ["fb", "s"] : ["app"]);
  expect(cells).toStrictEqual(projectConnectorsArea(area(cell))?.m.button_tapped);
});

const textIssue = "Enter a message of up to 120 characters.";
const waitIssue = "Enter a whole number of seconds from 1 to 120.";
it.each([
  ["empty object", { messages: {} }, "messages", "Enter at least one sign-up message."],
  ["null messages", { messages: null }, "messages", "Provide the settings as an object."],
  ["messages array", { messages: ["Try again."] }, "messages", "Provide the settings as an object."],
  ["unknown message", { messages: { ...messages, mismatch_text: "No match." } }, "messages", "Remove the unrecognized setting."],
  ["empty message", { messages: { signup_failed: "" } }, "messages.signup_failed", textIssue],
  ["blank message", { messages: { already_has_account: " \t " } }, "messages.already_has_account", textIssue],
  ["non-text message", { messages: { taking_too_long: 42 } }, "messages.taking_too_long", textIssue],
  ["121 characters", { messages: { paypro_pending: "x".repeat(120) + " " } }, "messages.paypro_pending", textIssue],
  ["saved key reference", { messages: { signup_failed: "Try {{vault:signup_key}}" } }, "messages.signup_failed",
    "Choose a value without a saved key reference here."],
  ["zero seconds", { wait_s: 0 }, "wait_s", waitIssue],
  ["fractional seconds", { wait_s: 1.5 }, "wait_s", waitIssue],
  ["121 seconds", { wait_s: 121 }, "wait_s", waitIssue],
  ["text seconds", { wait_s: "15" }, "wait_s", waitIssue],
] satisfies [string, Record<string, unknown>, string, string][])("refuses %s on PUT and preserves the stored plan", async (_name, invalid, field, message) => {
  const editor = await openEditor();
  const previous = editor.stored();
  const refused = await editor.put(area(Object.assign({}, register, invalid)));
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ issues: [{ path: cellPath + field, message }] });
  expect(editor.stored()).toBe(previous);
});

it("keeps unknown message keys, saved key references and malformed waits out of a direct public projection", () => {
  const cell = Object.assign({}, register, { messages: { paypro_pending: messages.paypro_pending,
    signup_failed: "{{vault:signup_key}}", other: "Unrecognized" }, wait_s: "15" });
  expect(projectConnectorsArea(area(cell))?.m.button_tapped)
    .toStrictEqual([{ ...projectedRegister, msg: { paypro_pending: messages.paypro_pending } }]);
});

it("keeps the saved and projected JSON of a registration with neither setting byte-identical", async () => {
  const editor = await openEditor();
  const original = area(register);
  const read = await editor.get();
  expect(read.status).toBe(200);
  expect(await read.text()).toBe(JSON.stringify(original));
  const stored = editor.stored();
  const saved = await editor.put(original);
  expect(saved.status).toBe(200);
  expect(await saved.text()).toBe(JSON.stringify(original));
  expect(editor.stored()).toBe(stored);
  expect(stored).toBe(JSON.stringify({ ...original, secret_answers: [] }));
  // a1019481 browserCell and projectConnectorsArea emit these keys in this order.
  expect(JSON.stringify(projectConnectorsArea(JSON.parse(stored)))).toBe(JSON.stringify({
    fb_owned: true, m: { button_tapped: [projectedRegister] }, app: { base_url: "https://account.example" },
  }));
});

async function runMoment(cells: ProjectedCell[], accountRunner: (cell: ProjectedCell) => void | Promise<void>) {
  const win = Object.assign(new EventTarget(), { location: new URL("https://quote.example/funnel") });
  const doc = Object.assign(miniDocument('<html><body><section id="signup"></section></body></html>'), { cookie: "", referrer: "" });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  // Load the real browser source without pulling the DOM library into the Worker typecheck.
  const corePath = "../src/public/leadgen/dynamic/l11/client/core";
  const { createCore } = await import(corePath);
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const pixel = vi.fn(() => []);
  createCore({ config: { quote_id: "quote", funnel_variant_id: "variant", sections: [{ section_public_id: "signup", components: [] }] },
    sectionEl: () => doc.getElementById("signup"), answers: () => ({}), current: () => 0 },
    { m: { button_tapped: [...cells, { k: "after-accounts", c: "al" }] } },
    { vars: () => undefined }, { account: accountRunner, pixel });
  win.dispatchEvent(new CustomEvent("button_tapped", { detail: {} }));
  return pixel;
}

it.each([
  ["ten seconds", { wait_s: 10 }, 8000, true],
  ["the original cap", {}, 6000, false],
  ["one second", { wait_s: 1 }, 1000, false],
] as const)("waits for an eight-second account runner with %s", async (_name, settings, elapsed, completed) => {
  let registered = false;
  const pixel = await runMoment([{ ...projectedRegister, ...settings }], () => new Promise<void>(resolve => {
    setTimeout(() => { registered = true; resolve(); }, 8000);
  }));
  await vi.advanceTimersByTimeAsync(elapsed - 1);
  expect(pixel).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(registered).toBe(completed);
  expect(pixel).toHaveBeenCalledOnce();
  await vi.advanceTimersByTimeAsync(8000 - elapsed);
  expect(vi.getTimerCount()).toBe(0);
});

it("keeps one shared six-second cap for the other app cells in the same moment", async () => {
  const called: string[] = [];
  const pixel = await runMoment([{ ...projectedRegister, wait_s: 10 }, { k: "profile", c: "app", op: "profile" },
    { ...projectedRegister, k: "old-register" }], cell => {
    called.push(cell.k);
    return new Promise<void>(resolve => { if (cell.k === "signup") setTimeout(resolve, 2000); });
  });
  await vi.advanceTimersByTimeAsync(5999);
  expect(called).toEqual(["signup", "profile"]);
  expect(pixel).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(called).toEqual(["signup", "profile", "old-register"]);
  expect(pixel).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});

it("starts each configured wait at its own cell and keeps the existing shared deadline across it", async () => {
  const called: string[] = [];
  const pixel = await runMoment([{ k: "identify", c: "app", op: "identify" }, { ...projectedRegister, wait_s: 10 },
    { k: "profile", c: "app", op: "profile" }], cell => {
    called.push(cell.k);
    return new Promise<void>(resolve => { if (cell.k === "identify") setTimeout(resolve, 2000); });
  });
  await vi.advanceTimersByTimeAsync(11999);
  expect(called).toEqual(["identify", "signup"]);
  expect(pixel).not.toHaveBeenCalled();
  await vi.advanceTimersByTimeAsync(1);
  expect(called).toEqual(["identify", "signup", "profile"]);
  expect(pixel).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
