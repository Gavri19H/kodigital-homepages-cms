import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { PublicPage } from "../src/edge/public-page";
import { mintPublicId } from "../src/leadgen/ids";
import { projectPopups } from "../src/public/leadgen/dynamic/l7/popups-model";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { addSite, createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Give the real PublicPage entrypoint the Workers cache binding it uses for tag purges.
vi.mock("cloudflare:workers", () => ({
  WorkerEntrypoint: class {
    constructor(readonly ctx: ExecutionContext, readonly env: unknown) {}
  },
}));

const quoteId = 17;
const site = "area-save-site";
const screen = mintPublicId("section");
const popup = mintPublicId("section");
const paths = {
  variables: `l1/variables?quote_id=${quoteId}`,
  popups: `l7/settings?quote=${quoteId}`,
  flow: `l12/flow?quote_id=${quoteId}`,
};
type Area = keyof typeof paths;
const settings = {
  variables: (points: number) => ({
    v: 1, calcs: [
      { id: "c1", label: "Points", tree: { num: points } },
      { id: "c2", label: "Total", tree: { var: "calc:c1" } },
    ], timers: [], samples: { "answer:email": "visitor@example.test" },
  }),
  // Projection supplies the omitted "once" setting before storage.
  popups: (seconds: number) => ({
    rules: [{ id: "offer", popup, trigger: { kind: "time_on_screen", seconds }, where: [screen] }],
  }),
  flow: (days: number) => ({
    v: 1, remember: { days }, screens: [{ section: screen, report_name: "welcome" }],
    prefill: [{ param: "email", question: "answer:email" }],
  }),
};

let sqlite: SqliteDb;
let bindings: ReturnType<typeof env>;
let capture: ReturnType<typeof ctxCapture>;
const cachePurge = vi.fn<CacheContext["purge"]>().mockResolvedValue({ success: true, errors: [] });
const noPublicChange = { versionBumps: 0, purgeLogRows: 0, cachePurges: 0 };
const onePublicChange = { versionBumps: 1, purgeLogRows: 1, cachePurges: 1 };

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  sqlite = createDb("0084");
  bindings = env(sqlite);
  capture = ctxCapture();
  const page = new PublicPage({
    ...capture.ctx, props: { siteKey: "host:" + site + ".example", variantKey: "snap" }, cache: { purge: cachePurge },
  }, bindings);
  Object.assign(capture.ctx, { exports: { PublicPage: page } });
  sqlite.prepare(`INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json)
    VALUES (?, ?, 'Area saves', 'quote_funnel', '[]')`).run(quoteId, mintPublicId("quote"));
  addSite(sqlite, site, "Area saves", "home");
  sqlite.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, ?, 1)").run(site, quoteId);
  const addSection = sqlite.prepare(`INSERT INTO leadgen_sections
    (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode, status)
    VALUES (?, ?, ?, 'quote_funnel', 'home', 'Welcome', ?, ?, 'active')`);
  addSection.run(1, screen, "Welcome", JSON.stringify({ components: [
    { type: "FreeTextQuestion", question_id: "q-email", question_key: "email", internal_field: "email",
      answer_type: "string", props: { label: "Email" } },
  ] }), "screen");
  addSection.run(2, popup, "Offer", '{"components":[]}', "popup");
  sqlite.prepare("INSERT INTO leadgen_funnel_variant_sections (section_id, quote_id, position) VALUES (1, ?, 0)").run(quoteId);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
  sqlite.close();
});

function stored(area: Area) {
  return sqlite.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = ?")
    .get(quoteId, area) as { json: string; updated_at: string } | undefined;
}

function published() {
  return sqlite.prepare(`SELECT content_version, (SELECT COUNT(*) FROM cache_purge_log) AS purge_count
    FROM sites WHERE id = ?`).get(site) as { content_version: number; purge_count: number };
}

function request(area: Area, body: unknown, headers: Record<string, string> = {}) {
  return admin.request("/api/admin/leadgen/dyn/" + paths[area], {
    method: "PUT", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body),
  }, bindings, capture.ctx);
}

async function put(area: Area, body: unknown, headers: Record<string, string> = {}) {
  const before = published();
  // The SQLite adapter calls prepare at execution for both D1 statements and each entry in D1.batch.
  // This catches even a DELETE matching zero rows or an upsert in the same timestamp second.
  const executed = vi.spyOn(sqlite, "prepare").mockClear();
  cachePurge.mockClear();
  const response = await request(area, body, headers);
  await Promise.all(capture.promises);
  const writes = executed.mock.calls.map(([sql]) => sql.match(/\b(?:INSERT|UPDATE|DELETE)\b/i)?.[0].toUpperCase()).filter(Boolean);
  const after = published();
  return {
    reply: { status: response.status, body: await response.text(), headers: Object.fromEntries(response.headers) },
    writes,
    publicChange: {
      versionBumps: after.content_version - before.content_version, purgeLogRows: after.purge_count - before.purge_count,
      cachePurges: cachePurge.mock.calls.length,
    },
  };
}

async function saveChange(area: Area, body: unknown, headers?: Record<string, string>) {
  const result = await put(area, body, headers);
  expect(result).toMatchObject({
    reply: { status: 200, body: JSON.stringify(area === "popups" ? { saved: true } : { settings: body }) },
    writes: ["INSERT", "UPDATE", "INSERT"], publicChange: onePublicChange,
  });
  expect(stored(area)).toEqual({
    json: JSON.stringify(area === "popups" ? projectPopups(body) : body), updated_at: expect.any(String),
  });
  return result.reply;
}

it.each(["variables", "popups", "flow"] as const)("preserves the %s row and reply on a repeat save, then writes an edit", async area => {
  const body = settings[area](7);
  const first = await saveChange(area, body);
  const before = stored(area);
  const headers: Record<string, string> = {};
  if (area === "variables") {
    expect(first.headers["x-l1-revision"]).toMatch(/^[a-f0-9]{16}$/);
    headers["x-l1-revision"] = first.headers["x-l1-revision"]!;
  }

  const repeat = await put(area, body, headers);
  expect(repeat).toEqual({ reply: first, writes: [], publicChange: noPublicChange });
  expect(stored(area)).toEqual(before);

  const edited = await saveChange(area, settings[area](8), headers);
  if (area === "variables") expect(edited.headers["x-l1-revision"]).not.toBe(first.headers["x-l1-revision"]);
});

it("deletes the last pop-up rule once and skips deletes when the row is absent", async () => {
  const empty = { rules: [] };
  const absent = await put("popups", empty);
  expect(absent).toMatchObject({ reply: { status: 200, body: '{"saved":true}' }, writes: [], publicChange: noPublicChange });
  expect(stored("popups")).toBeUndefined();
  await saveChange("popups", settings.popups(7));
  expect(await put("popups", empty)).toEqual({ reply: absent.reply, writes: ["DELETE", "UPDATE", "INSERT"], publicChange: onePublicChange });
  expect(stored("popups")).toBeUndefined();
  expect(await put("popups", empty)).toEqual(absent);
});

it("preserves an existing pop-up row whose stored text already has an empty rules list", async () => {
  const empty = { rules: [] };
  sqlite.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'popups', ?)")
    .run(quoteId, JSON.stringify(empty));
  const before = stored("popups");
  expect(await put("popups", empty)).toMatchObject({ reply: { status: 200 }, writes: [], publicChange: noPublicChange });
  expect(stored("popups")).toEqual(before);
});

it.each([
  ["popups", "update", settings.popups(8)],
  ["popups", "delete", { rules: [] }],
  ["flow", "update", settings.flow(8)],
] as const)("publishes two overlapping %s %s requests only once", async (area, operation, body) => {
  await saveChange(area, settings[area](7));
  const before = published();
  cachePurge.mockClear();
  const responses = await Promise.all([request(area, body), request(area, body)]);
  await Promise.all(capture.promises);
  expect(responses.map(response => response.status)).toEqual([200, 200]);
  expect(published()).toEqual({ content_version: before.content_version + 1, purge_count: before.purge_count + 1 });
  expect(cachePurge).toHaveBeenCalledTimes(1);
  if (operation === "delete") expect(stored(area)).toBeUndefined();
  else expect(stored(area)?.json).toBe(JSON.stringify(area === "popups" ? projectPopups(body) : body));
});

it.each([
  ["X-L1-Revision", "stale", { error: "Someone else saved this funnel. Reload to see their changes." }],
  ["X-L1-Removed-Variables", "calc:c1", { issues: [{ path: "calc:c1", code: "variable_in_use" }] }],
] as const)("still checks %s when the Variables JSON matches", async (header, value, error) => {
  const body = settings.variables(7);
  await saveChange("variables", body);
  const before = stored("variables");
  const refused = await put("variables", body, { [header]: value });
  expect(refused).toMatchObject({ reply: { status: 409 }, writes: [], publicChange: noPublicChange });
  expect(JSON.parse(refused.reply.body)).toMatchObject(error);
  expect(stored("variables")).toEqual(before);
});

it("returns the Variables save conflict if another editor changes the row during reference checks", async () => {
  const body = settings.variables(7);
  const first = await saveChange("variables", body);
  const newer = JSON.stringify(settings.variables(8));
  const otherEditor = sqlite.prepare("UPDATE leadgen_dyn_quote_settings SET json = ? WHERE quote_id = ? AND area = 'variables'");
  const prepare = bindings.DB.prepare.bind(bindings.DB);
  vi.spyOn(bindings.DB, "prepare").mockImplementation(sql => {
    if (sql.includes("FROM leadgen_funnel_variant_sections p")) otherEditor.run(newer, quoteId);
    return prepare(sql);
  });
  const refused = await put("variables", body, { "x-l1-revision": first.headers["x-l1-revision"]! });
  expect(refused).toMatchObject({ reply: { status: 409 }, writes: [], publicChange: noPublicChange });
  expect(JSON.parse(refused.reply.body)).toEqual({ error: "Variables changed during this save. Reload the Variables tab and try again." });
  expect(stored("variables")?.json).toBe(newer);
});

it.each([
  ["popups", ["invalid_popup", "invalid_screen"]],
  ["flow", ["unknown_prefill_question", "unknown_screen_section"]],
] as const)("revalidates the stored %s references when their targets disappear", async (area, codes) => {
  const body = settings[area](7);
  await saveChange(area, body);
  const before = stored(area);
  sqlite.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE quote_id = ?").run(quoteId);
  sqlite.prepare("UPDATE leadgen_sections SET status = 'archived' WHERE public_id = ?").run(popup);
  const refused = await put(area, body);
  expect(refused).toMatchObject({ reply: { status: 400 }, writes: [], publicChange: noPublicChange });
  expect(JSON.parse(refused.reply.body).issues.map((issue: { code: string }) => issue.code)).toEqual(codes);
  expect(stored(area)).toEqual(before);
});
