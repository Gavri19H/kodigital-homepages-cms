// SAVE-ROUTES-24, the server's half: a save from an older window is refused in plain words and nothing is stored;
// the newest window saves twice in a row; a sender that says nothing about versions works as before.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { savedThemeProviderScript } from "../src/admin/leadgen/inspector/screen-host";
import { CHANGED_ONLY } from "../src/admin/leadgen/record-etag";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Json = Record<string, any>;
const API = "/api/admin/leadgen";
let db: SqliteDb, bindings: ReturnType<typeof env>, quote: string, variant: string, sections: string[];
async function send(method: string, path: string, body?: unknown, tag?: string | null) {
  const res = await admin.request(API + path, { method, headers: { "content-type": "application/json", ...(tag && { "If-Match": tag }) },
    body: body === undefined ? undefined : JSON.stringify(body) }, bindings);
  return { status: res.status, tag: res.headers.get("ETag"), json: await res.json() as Json };
}
async function made(path: string, body: unknown): Promise<Json> {
  const res = await send("POST", path, body);
  expect(res.status, JSON.stringify(res.json)).toBeLessThan(300);
  return res.json;
}
beforeEach(async () => {
  ensureDynamicRegistered();
  db = createDb();
  bindings = env(db);
  addSite(db, "site-a", "Alpha", "health");
  addSite(db, "site-b", "Beta", "health");
  quote = (await made("/quotes", { quote_name: "Quote", activity: "quote_funnel", verticals: ["life"] })).public_id;
  const got = (await send("GET", `/quotes/${quote}`)).json;
  variant = (db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v").get() as Json | undefined)?.public_id ?? got.variants[0].public_id;
  sections = [];
  for (const [name, mode] of [["Welcome", null], ["Details", null], ["Notice", "popup"], ["Offer", "popup"]] as const) {
    const made1 = await made("/sections", { section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name, content_json: { components: [{ type: "TextBlock", question_id: "q_text", props: { text: name } }] } });
    if (mode) db.prepare("UPDATE leadgen_sections SET display_mode = ? WHERE public_id = ?").run(mode, made1.public_id);
    sections.push(made1.public_id);
  }
});
afterEach(() => db.close());
const refused = (res: { status: number; json: Json }) => {
  expect(res.status).toBe(412);
  expect(res.json.error).toMatch(/Reload/);
};

it("shared first page", async () => {
  const put = (id: string, tag?: string) => send("PUT", `/quotes/${quote}/shared-page`, { slots: [{ kind: "fixed", section_id: id }] }, tag);
  await made(`/quotes/${quote}/shared-page`, { slots: [{ kind: "fixed", section_id: sections[0] }] });
  const opened = (await put(sections[0]!)).json.shared_page.pages_tag as string;
  const first = await put(sections[1]!, opened);
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  refused(await put(sections[0]!, opened));
  expect(JSON.stringify((await put(sections[1]!, first.json.shared_page.pages_tag)).json.shared_page.sections)).toContain(sections[1]);
  expect((await put(sections[0]!)).status).toBe(200);
});

it("pop-up rules", async () => {
  const path = `/dyn/l7/settings?quote=${quote}`;
  const rule = (id: string, n: number) => ({ id, popup: sections[n], trigger: { kind: "leave" }, where: [], once: true });
  const opened = (await send("GET", path)).tag;
  const first = await send("PUT", path, { rules: [rule("one", 2)] }, opened);
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  refused(await send("PUT", path, { rules: [rule("two", 3)] }, opened));
  refused(await send("PUT", path, { rules: [] }, opened));
  expect((await send("GET", path)).json.rules).toMatchObject([{ id: "one" }]);
  expect((await send("GET", path)).tag).toBe(first.tag);
  const second = await send("PUT", path, { rules: [rule("one", 2), rule("two", 3)] }, first.tag);
  expect(second.status).toBe(200);
  const emptied = await send("PUT", path, { rules: [] }, second.tag);
  expect(emptied.status).toBe(200);
  expect((await send("PUT", path, { rules: [rule("two", 3)] }, emptied.tag)).status).toBe(200);
  expect((await send("PUT", path, { rules: [] })).status).toBe(200);
});

it("connections: the save answers with the tag of what it stored", async () => {
  const path = `/dyn/l11/quotes/${quote}/connectors`;
  const opened = await send("GET", path);
  const connector = { id: "hook", type: "webhook", enabled: false, config: {} };
  const area = { ...opened.json, connectors: [{ ...(opened.json.connectors?.[0] ?? {}), ...connector }] };
  const first = await send("PUT", path, opened.json, opened.tag);
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  expect(first.tag).toBe((await send("GET", path)).tag);
  expect((await send("PUT", path, area, '"older"')).status).toBe(412);
});

it("funnel order", async () => {
  for (const name of ["Second", "Third"]) await made(`/quotes/${quote}/funnels`, { funnel_name: name });
  const ids = () => (db.prepare("SELECT public_id FROM leadgen_funnels ORDER BY display_order, id").all() as Json[]).map(row => row.public_id as string);
  const opened = ids(), [a, b, c] = opened as [string, string, string];
  const put = (order: string[], from?: string[]) => send("PUT", `/quotes/${quote}/funnel-order`, { order, opened: from });
  const first = await put([b, a, c], opened);
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  refused(await put([a, c, b], opened));
  expect(ids()).toEqual([b, a, c]);
  expect((await put([b, c, a], [b, a, c])).status).toBe(200);
  expect((await put(opened)).status).toBe(200);
});

it("site on/off, address and settings", async () => {
  const put = (body: Json) => send("PUT", `/quotes/${quote}/activation/site-a`, { enabled: false, ...body });
  const stored = () => db.prepare("SELECT slug, settings_overrides_json AS s FROM leadgen_site_quotes").get() as Json;
  const opened = { enabled: false, slug: null, settings: null };
  const mine = { ga4_measurement_id: "G-NEW1234567" };
  const first = await put({ slug: "one", settings_overrides: mine, opened });
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  refused(await put({ slug: "two", opened }));
  expect(stored()).toMatchObject({ slug: "one", s: JSON.stringify(mine) });
  expect((await put({ slug: "two", settings_overrides: mine, opened: { enabled: false, slug: "one", settings: mine } })).status).toBe(200);
  expect((await put({ slug: "three" })).status).toBe(200);
});

it("a version's own look", async () => {
  const put = (look: Json | null, opened?: Json | null) => send("PUT", `/variants/${variant}`, { frame_overrides_json: look, opened_frame_overrides: opened });
  const one = { progress: { thickness: "l" } }, two = { progress: { thickness: "s" } };
  const first = await put(one, null);
  expect(first.status, JSON.stringify(first.json)).toBe(200);
  refused(await put(two, null));
  expect((await put(two, one)).status).toBe(200);
  expect((await put(one)).status).toBe(200);
});

it("Apple Pay file", async () => {
  const path = "/dyn/l10/site-files", opened = (await send("GET", path)).tag;
  const first = await send("PUT", path, { body: "new", site_ids: ["site-a", "site-b"] }, opened);
  expect(first.status).toBe(200);
  refused(await send("PUT", path, { body: "old", site_ids: ["site-a"] }, opened));
  expect((await send("GET", path)).json).toMatchObject({ body: "new", sites: [{ enabled: true }, { enabled: true }] });
  expect((await send("PUT", path, { body: "newer", site_ids: ["site-b"] }, first.tag)).status).toBe(200);
  expect((await send("PUT", path, { body: "old", site_ids: [] })).status).toBe(200);
});

it("saved theme: the settings panel keeps what another window changed in the same group", async () => {
  let provider: { read(): Promise<Json>; write(record: Json, paths: string[]): Promise<void> } | undefined;
  let stored: Json = { id: "t1", name: "Theme", controls: { corners: "rounded", button_size: "m" }, dyn: { motion: { speed: "slow", enter: "fade" } } };
  const sent: Json[] = [];
  runInNewContext(savedThemeProviderScript("t1"), {
    window: { __LG_INSPECTOR__: { records: (_: string, p: typeof provider) => { provider = p; } } },
    fetch: async (_: string, init: Json) => {
      if (init.method === "PATCH") sent.push(JSON.parse(init.body));
      return { ok: true, status: 200, text: async () => JSON.stringify({ item: stored }) };
    },
  });
  const record = structuredClone(await provider!.read());
  stored = { ...stored, controls: { corners: "square", button_size: "m" }, dyn: { motion: { speed: "slow", enter: "none" } } };
  record.controls.button_size = "l";
  delete record.dyn.motion.speed;
  await provider!.write(record, ["controls.button_size", "dyn.motion.speed"]);
  expect(sent).toHaveLength(1);
  expect(sent[0]!.controls).toEqual({ corners: "square", button_size: "l" });
  expect(sent[0]!.dyn.motion).toEqual({ enter: "none" });
});

it("a form sends only the settings changed in it; a new record sends all", () => {
  const only = runInNewContext(`(${CHANGED_ONLY})`) as (now: Json, opened: Json | null) => Json;
  expect({ ...only({ a: 1, b: { c: [1] }, d: null }, { a: 1, b: { c: [2] }, d: "x" }) }).toEqual({ b: { c: [1] }, d: null });
  expect({ ...only({ a: 1, d: null }, null) }).toEqual({ a: 1, d: null });
});
