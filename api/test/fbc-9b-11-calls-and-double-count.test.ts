import { runInNewContext } from "node:vm";
import { Hono } from "hono";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createUuidV7 } from "../src/admin/conversions/actor-envelope";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import admin from "../src/admin/router";
import type { AccessAuthVariables } from "../src/auth/access-auth";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const checkPath = "/api/admin/conversions/double-count-check";
const allOffers = { type: "all", value: "all" };
const pixelA = "123456789", pixelB = "987654321";
const owner = createUuidV7(), workspace = createUuidV7();
const quote = mintPublicId("quote");
const areaPath = "/api/admin/leadgen/dyn/l11/quotes/" + quote + "/connectors";
let db: SqliteDb;
let bindings: Env;

// Supply the Access identity to the real admin router. Both writers and the
// read-only check use the migrated database and their normal permission gates.
const router = new Hono<{ Bindings: Env; Variables: AccessAuthVariables }>();
router.use("*", async (c, next) => {
  const actor = c.req.header("X-Test-Actor") ?? "builder";
  c.set("access", { mode: "identity", email: actor + "@example.com", sub: "cf-" + actor, claims: {} });
  await next();
});
router.route("/", admin);
async function request(path: string, init?: RequestInit) {
  const { ctx, promises } = ctxCapture();
  const result = await router.request(path, init, bindings, ctx);
  await Promise.all(promises);
  return result;
}
function json(method: string, body: unknown): RequestInit {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) };
}
function check(body: Record<string, unknown>, actor = "builder") {
  const init = json("POST", { destination_connection_ids: [], offer_scope: allOffers, ...body });
  return request(checkPath, { ...init, headers: { ...init.headers, "X-Test-Actor": actor } });
}
beforeEach(() => {
  db = createDb();
  bindings = { ...env(db), CONVERSIONS_UI_ENABLED: "true" };
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  db.prepare(`INSERT INTO conversion_admin_principals
    (principal_id,canonical_email,access_subject,display_name,status,is_accountable_owner,created_at,updated_at)
    VALUES (?,'builder@example.com','cf-builder','Builder','active',1,0,0)`).run(owner);
  db.prepare(`INSERT INTO conversion_workspaces
    (workspace_id,workspace_name,status,reporting_currency,time_zone,accountable_owner_principal_id,created_at,updated_at)
    VALUES (?,'Builder','active','USD','UTC',?,0,0)`).run(workspace, owner);
  db.prepare(`INSERT INTO conversion_workspace_memberships
    (principal_id,workspace_id,role,status,capabilities_json,account_scope_json,created_at,updated_at)
    VALUES (?,?,'accountable_owner','active','["conversions.view","connections.manage"]','[]',0,0)`).run(owner, workspace);
  db.prepare(`INSERT INTO leadgen_quotes (id,public_id,quote_name,activity,verticals_json)
    VALUES (1,?,'Test funnel','quote_funnel','[]')`).run(quote);
});
afterEach(() => {
  db.close();
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

async function meta(dataset: string) {
  const id = createUuidV7();
  const result = await request("/api/admin/conversions/provider-connections/" + id + "/meta", json("PUT", {
    schema_version: "cms_meta_provider_config.v1", dataset_id: dataset, status: "test_only",
    action_source: "other", test_event_code: "TEST42", expected_head_row_version: null,
  }));
  expect(result.status, await result.text()).toBe(200);
  return id;
}
async function clickOffer(dataset: string, name: string, eventName = "Purchase") {
  const offers = "/api/admin/leadgen/offers";
  const created = await request(offers, json("POST", {
    offer_name: name, activity: "quote_funnel", vertical: "life", conversion_tracking_method: "s2s_postback",
    offer_type: "cpc", placements: ["p1"], calls_provider_api: true, bid_source: "response", cap_enabled: false,
  }));
  expect(created.status).toBe(201);
  const { public_id } = await created.json<{ public_id: string }>();
  const saved = await request(offers + "/" + public_id, json("PATCH", {
    clickout_meta_conversion: true, clickout_meta_dataset_id: dataset, clickout_meta_event_name: eventName,
  }));
  expect(saved.status, await saved.text()).toBe(200);
  return public_id;
}

it("preserves the Conversions reply bytes and adds pixel matches on the same read-only route", async () => {
  const destination = await meta(pixelA);
  const offer = await clickOffer(pixelA, "Offer A");
  const separate = await clickOffer(pixelB, "Offer B", "Contact");
  const selected = { destination_connection_ids: [destination] };
  const old = { offer_id: offer, offer_label: "Offer A", dataset_id: pixelA,
    destination_connection_id: destination, event_name: "Purchase" };
  db.prepare("PRAGMA query_only = ON").run();
  const oldBytes = JSON.stringify({ warnings: [old] });
  for (const extension of [{}, { pixel_ids: [] }]) {
    const response = await check({ ...selected, ...extension });
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(oldBytes);
  }
  const extended = await check({ ...selected, pixel_ids: [pixelA, pixelB] });
  expect(extended.status).toBe(200);
  expect(extended.headers.get("cache-control")).toBe("no-store");
  const { warnings } = await extended.json<{ warnings: unknown[] }>();
  expect(warnings).toHaveLength(4);
  expect(warnings[0]).toEqual(old);
  expect(warnings.slice(1)).toEqual(expect.arrayContaining([
    expect.objectContaining({ source: "meta_destination", dataset_id: pixelA, destination_connection_id: destination, status: "test_only" }),
    expect.objectContaining({ source: "offer_click", dataset_id: pixelA, offer_id: offer, event_name: "Purchase" }),
    expect.objectContaining({ source: "offer_click", dataset_id: pixelB, offer_id: separate, event_name: "Contact" }),
  ]));
  const pixelsOnly = { pixel_ids: [pixelA, pixelB], offer_scope: { type: "offer", value: separate } };
  expect(await (await check(pixelsOnly)).json()).toEqual({ warnings: [
    expect.objectContaining({ source: "meta_destination", destination_connection_id: destination }),
    expect.objectContaining({ source: "offer_click", offer_id: separate }),
  ] });
  expect(await (await check({ ...pixelsOnly, product_scope: "listicles" })).json()).toEqual({ warnings: [] });
  expect(await (await check({ pixel_ids: ["55555"] })).json()).toEqual({ warnings: [] });
});

it("keeps pixel lookup in the actor's workspace and rejects malformed, duplicate or excess IDs", async () => {
  await meta(pixelA);
  const other = createUuidV7();
  db.prepare(`INSERT INTO conversion_workspaces
    (workspace_id,workspace_name,status,reporting_currency,time_zone,accountable_owner_principal_id,created_at,updated_at)
    VALUES (?,'Other','active','USD','UTC',?,0,0)`).run(other, owner);
  const reader = createUuidV7();
  db.prepare(`INSERT INTO conversion_admin_principals
    (principal_id,canonical_email,access_subject,display_name,status,created_at,updated_at)
    VALUES (?,'reader@example.com','cf-reader','Reader','active',0,0)`).run(reader);
  db.prepare(`INSERT INTO conversion_workspace_memberships
    (principal_id,workspace_id,role,status,capabilities_json,account_scope_json,created_at,updated_at)
    VALUES (?,?,'reporter','active','["conversions.view"]','[]',0,0)`).run(reader, other);
  expect(await (await check({ pixel_ids: [pixelA] }, "reader")).json()).toEqual({ warnings: [] });
  expect((await check({ pixel_ids: [pixelA] }, "outsider")).status).toBe(403);
  for (const pixels of [null, pixelA, [12345], ["xy123"], ["1234"], ["1".repeat(21)], [pixelA, pixelA],
    Array.from({ length: 7 }, (_, n) => String(10000 + n))]) {
    const response = await check({ pixel_ids: pixels });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { code: "invalid_request" } });
  }
});

it("matches only an enabled Facebook Purchase postback with an identifiable target pixel", async () => {
  const path = "/api/admin/leadgen/media-platforms";
  const tracker = "https://www.facebook.com/tr?id=" + pixelA + "&ev={event_name}&token={auth_token}";
  const created = await request(path, json("POST", { platform: "facebook", enabled: true, postback_url_template: tracker }));
  expect(created.status, await created.text()).toBe(201);
  const matches = async () => (await check({ pixel_ids: [pixelA] })).json<{ warnings: unknown[] }>();
  const result = await matches();
  expect(result.warnings).toEqual([expect.objectContaining({ source: "facebook_postback", dataset_id: pixelA, event_name: "Purchase" })]);
  expect(JSON.stringify(result)).not.toContain("token");
  for (const changes of [
    { enabled: false }, { enabled: true, event_name: "Lead" },
    { event_name: "Purchase", postback_url_template: tracker.replace(pixelA, pixelB) },
    { postback_url_template: tracker.replace("&ev={event_name}", "&ev=Lead") },
    { postback_url_template: tracker.replace("www.facebook.com", "partner.example") },
    { postback_url_template: "https://www.facebook.com/tr?ev={event_name}" },
  ]) {
    expect((await request(path + "/facebook", json("PATCH", changes))).status).toBe(200);
    expect(await matches()).toEqual({ warnings: [] });
  }
});

const account: Connector = { id: crypto.randomUUID(), kind: "app_account", name: "Local account",
  app_account: { base_url: "https://account.example" } };
function accountCell(action: Cell["op"], fields: string[], id = account.id): Cell {
  return { key: crypto.randomUUID(), event: "", op: action, connector_id: id, rules: {},
    fields: fields.map(name => ({ name, source: { const: "private mapping value" } })) };
}
function facebook(pixels: string[]): Connector {
  return { name: "Facebook", id: crypto.randomUUID(), kind: "facebook",
    facebook: { pixel_ids: pixels, browser: true, server: false, api_version: "v20.0" } };
}
function stored() {
  return db.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id=1 AND area='connectors'").get();
}
async function mount(settings: ConnectorsArea, send = request) {
  const saved = await request(areaPath, json("PUT", settings));
  expect(saved.status, await saved.text()).toBe(200);
  const document = miniDocument(await renderConnectorsPanel({ db: bindings.DB, quoteId: 1 }));
  const window = {} as { [L11_AREA_GLOBAL]: { get(): ConnectorsArea; set(value: ConnectorsArea): void } };
  const fetch = vi.fn(send);
  runInNewContext(CONNECTORS_SCRIPT, { window, document, fetch, crypto });
  const get = (selector: string) => document.querySelector(selector)!;
  const open = (connector: Connector) => get('[data-l11-card="' + connector.id + '"] [data-l11-edit]').click();
  const save = async () => {
    get("[data-l11-save]").click();
    await vi.waitFor(() => expect(get("[data-l11-status]").textContent).toBe("Saved"));
  };
  return { get, open, save, fetch, editor: get("[data-l11-editor]"), draft: window[L11_AREA_GLOBAL] };
}

it("lists every app account operation from this connector's draft cells, with moment labels and field names only", async () => {
  const other = { ...account, id: crypto.randomUUID(), name: "Other account" };
  const settings: ConnectorsArea = { v: 1, connectors: [account, other], plan: [
    { moment: "email_given", cells: [accountCell("register", ["email"]), accountCell("profile", ["age", "weight"]),
      accountCell("profile", ["weight"]), accountCell("set_password", ["otherField"], other.id)] },
    { moment: "account_made", cells: [accountCell("profile", ["age", "firstName"])] },
  ] };
  const ui = await mount(settings);
  const before = stored();
  ui.open(account);
  const table = ui.get("[data-l11-editor] table");
  expect(table.querySelector("caption")?.textContent).toBe("Calls");
  expect(table.querySelector("thead")!.querySelectorAll("th").map(th => th.textContent)).toEqual(["Call", "When", "Sends"]);
  expect(table.querySelector("input,textarea,select,button")).toBeNull();
  expect(table.querySelector("tbody")!.children.map(tr => tr.children.map(td => td.textContent))).toEqual([
    ["Register", "Email given", "email"], ["Save profile", "Email given, Account made", "age, weight, firstName"],
    ["Checkout opened", "not in the event plan", "—"], ["Set password", "not in the event plan", "—"],
  ]);
  expect(table.textContent).not.toContain("private mapping value");
  await ui.save();
  // F7 (CR-S7-3): opening a saved connection reads its "Last 50 sends" (one GET); nothing else goes out.
  expect(ui.fetch.mock.calls.map(([url, init]) => [url, init?.method ?? "GET"])).toEqual([[expect.stringMatching(/\/connectors\/[^/]+\/sends$/), "GET"]]);
  expect(stored()).toEqual(before);

  const changed = structuredClone(settings);
  changed.plan.push({ moment: "checkout_opened", cells: [accountCell("checkout_opened", ["visit.utm_source"])] });
  ui.draft.set(changed);
  ui.open(account);
  const row = ui.get('[data-l11-editor] [data-l11-call="checkout_opened"]');
  expect(row.children.map(td => td.textContent)).toEqual(["Checkout opened", "Checkout opened", "visit.utm_source"]);
  expect(stored()).toEqual(before);
  await ui.save();
  expect(ui.fetch).toHaveBeenCalledWith(areaPath, expect.objectContaining({ method: "PUT", body: JSON.stringify(changed) }));
});

it("checks all distinct funnel and connector pixels, displays both senders and preserves legacy Facebook settings", async () => {
  const destination = await meta(pixelA);
  await clickOffer(pixelB, "Offer <strong>B</strong>");
  const addFunnel = db.prepare("INSERT INTO leadgen_funnels (public_id,quote_id,funnel_name,meta_pixel_id) VALUES (?,1,?,?)");
  addFunnel.run(mintPublicId("funnel"), "A", pixelA);
  addFunnel.run(mintPublicId("funnel"), "B", "22222");
  const connectorPixels = ["22222", "11111", "33333", "44444", "55555", pixelB];
  const fb = facebook(connectorPixels);
  const ui = await mount({ v: 1, connectors: [fb], plan: [] });
  const before = stored();
  ui.open(fb);
  // R4-14: the log's list of moments that are not wired stands in the same editor; it is no warning.
  const lines = () => ui.editor.querySelectorAll("li").filter(li => !li.closest("[data-l11-unwired]")).map(li => li.textContent);
  await vi.waitFor(() => expect(lines()).toHaveLength(2));
  expect(lines()[0]).toContain(destination);
  expect(lines()[0]).toContain(pixelA);
  expect(lines()[1]).toContain("Offer <strong>B</strong>");
  expect(lines()[1]).toContain(pixelB);
  expect(ui.editor.querySelectorAll("li")[1]!.children).toHaveLength(0);
  expect(ui.editor.querySelector("dt")?.textContent).toBe("Funnel pixel (from Funnels board › Funnel settings)");
  expect(ui.editor.querySelector("dd")?.textContent).toBe(pixelA + ", 22222");
  const bodies = ui.fetch.mock.calls.filter(([path]) => path === checkPath).map(([, init]) => JSON.parse(String(init?.body)));
  expect(bodies).toEqual([[pixelA, ...connectorPixels.slice(0, 5)], [pixelB]].map(pixel_ids => ({
    destination_connection_ids: [], offer_scope: allOffers, product_scope: "leadgen", pixel_ids,
  })));
  ui.get("[data-l11-done]").click();
  expect(ui.draft.get().connectors).toEqual([fb]);
  await ui.save();
  expect(ui.fetch.mock.calls.some(([path]) => path === areaPath)).toBe(false);
  expect(stored()).toEqual(before);
});

it.each([403, 503])("clears stale warnings and keeps the Facebook editor usable after a %i", async status => {
  await meta(pixelA);
  const fb = facebook([pixelA]);
  let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  let checks = 0;
  const ui = await mount({ v: 1, connectors: [fb], plan: [] }, async (path, init) => {
    if (path === checkPath) {
      if (++checks === 1) await pending;
      else if (status === 403) return request(path, { ...init, headers: { ...init?.headers, "X-Test-Actor": "outsider" } });
      else return new Response(null, { status });
    }
    return request(path, init);
  });
  ui.open(fb);
  const pixel = ui.get('[name="pixel_id"]');
  pixel.value = pixelB;
  pixel.fire("change");
  expect(checks).toBe(2);
  release();
  await Promise.all(ui.fetch.mock.results.map(result => result.value));
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(ui.editor.querySelectorAll("li,[role=alert]").filter(el => !el.closest("[data-l11-unwired]"))).toEqual([]);
  expect(ui.get("[data-l11-editor-status]").textContent).toBe("");
  expect(ui.get("[data-l11-status]").textContent).toBe("");
  await ui.save();
  const edited = { v: 1, connectors: [{ ...fb, facebook: { ...fb.facebook, pixel_ids: [pixelB] } }], plan: [] };
  expect(ui.fetch).toHaveBeenCalledWith(areaPath, expect.objectContaining({ method: "PUT", body: JSON.stringify(edited) }));
  expect(stored()).toMatchObject({ json: JSON.stringify({ ...edited, secret_answers: [] }) });
});
