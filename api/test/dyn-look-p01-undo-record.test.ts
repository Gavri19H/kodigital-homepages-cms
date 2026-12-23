// B1, REQUESTS 2393. The first look can add phone padding to a bare
// question card even when the header or progress bar keeps its colour.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { LOOK_VERSION } from "../src/admin/leadgen/record-etag";
import { saveLooks } from "../src/public/leadgen/look/save";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ADMIN, FUNNEL, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const root = "/api/admin/leadgen/funnels/" + FUNNEL;
const themePath = root + "/theme";
const framePath = root + "/frame";
const fill = "box.fill.colour";
const next = "#872341";
const headline = { scope: "funnel", targetId: FUNNEL, role: "headline", changes: { "text.size": 33 } } as const;
const bare = {
  version: 1, template: "centered", section_slot: { padding: "s", card: "bare" },
  progress: { style: "bar", position: "under_header", width: "content" },
  header: { enabled: true },
};
const header = { ...bare, header: { ...bare.header, background_role: "own_315478" } };
const progress = { ...bare, progress: { ...bare.progress, color_role: "own_315478" } };
const marked = { engine: "dyn", looks: { body_text: { "text.size": 17 } } };
const scenarios = [
  { role: "header_row", frame: header, field: "header.background_role" },
  { role: "progress_fill", frame: progress, field: "progress.color_role" },
] as const;
type Scenario = typeof scenarios[number];
const failures = [500, 409, 412, "disconnect"] as const;
type Failure = typeof failures[number];

let db: SqliteDb;
let send: typeof fetch;
beforeEach(() => {
  db = seed();
  send = routerFetch(db);
});
afterEach(() => { db.close(); });

function start(frame: object, theme: object | null = null) {
  // Preserve even insignificant whitespace in the existing theme.
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?, theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify(frame), theme === null ? null : JSON.stringify(theme, null, 2), FUNNEL);
  return records();
}

function records() {
  return db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as {
    frame_config_json: string; theme_json: string | null;
  };
}

function variant() {
  return db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = (SELECT id FROM leadgen_funnels WHERE public_id = ?)")
    .get(FUNNEL) as { content_version: number };
}

// Each successful PUT advances the cache stamp embedded in the HTML.
// Use the same stamp for both renders, reloading all design data each time.
async function page(contentVersion: number) {
  const row = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as {
    quote_id: number;
  };
  const visitor = await todayRenderer();
  const input = await visitor.resolve(env(db).DB, {
    site_id: "offline", settings_overrides_json: null, quote_id: row.quote_id,
  }, row, { ...variant(), content_version: contentVersion });
  return visitor.page(input, null);
}

function drawn(html: string, role: Scenario["role"]) {
  const rule = role === "header_row"
    ? /\.lg-frame-header(?![\w-])[^{<>}]*\{[^}]*background-color:([^!;}]+)/
    : /\.lg-progress-fill\{background-color:([^!;}]+)/;
  return rule.exec(html)?.[1];
}

function inset(html: string) {
  return /\.lg-frame-slot--bare\{padding-inline:([^;}]+)/.exec(html)?.[1];
}

// Refuse only the headline. Replay the theme revision from before the
// colour change for a real 412 without a second writer changing the row.
async function refusedBatch({ role, field }: Scenario, failure: Failure, intervene?: () => Promise<void>) {
  const colour = { ...headline, role, changes: { [fill]: next } };
  let opened: string | null = null;
  let during: ReturnType<typeof records> | undefined;
  let refused: number | "disconnect" | undefined;
  const result = await saveLooks([colour, headline], { scope: "funnel", admin: ADMIN, async fetch(url, init) {
    const theme = new URL(url).pathname === themePath;
    if (theme && init.method === "PUT" && !during && JSON.parse(String(init.body)).looks?.headline) {
      during = records();
      await intervene?.();
      if (failure === "disconnect") {
        refused = failure;
        throw new TypeError("Connection lost");
      }
      if (failure === 412) {
        if (!opened) throw new Error("Expected a versioned theme read");
        const headers = new Headers(init.headers);
        headers.set("If-Match", opened);
        const reply = await send(url, { ...init, headers });
        refused = reply.status;
        return reply;
      }
      refused = failure;
      return new Response(null, { status: failure });
    }
    const reply = await send(url, init);
    if (theme && init.method === "GET") opened ??= reply.headers.get("ETag");
    return reply;
  } });
  expect(refused, "reached the later theme refusal").toBe(failure);
  expect(JSON.parse(during!.frame_config_json)).not.toHaveProperty(field);
  expect(JSON.parse(during!.theme_json!).looks[role][fill]).toBe(next);
  expect(result.ok).toBe(false);
  expect(result.refused.map(r => [r.role, r.key]).sort()).toEqual([[role, fill], ["headline", "text.size"]].sort());
  return result;
}

describe.each(scenarios)("B1 · changed $field", scenario => {
  // BASE red for both starts: the old colour becomes a new look. With no
  // previous look the visitor also gains a phone inset. Fixed: the page and
  // both columns return byte for byte, including SQL NULL or the hidden marker.
  it.each(failures.flatMap(failure => [
    { failure, name: "no looks", theme: null },
    { failure, name: "existing look and engine marker", theme: marked },
  ]))("$name, later theme $failure", async ({ failure, theme }) => {
    const before = start(scenario.frame, theme);
    const version = variant().content_version;
    const html = await page(version);
    expect(html).toMatch(/class="[^"]*\blg-frame-slot--bare\b/);
    if (!theme) expect(inset(html)).toBeUndefined();
    expect(drawn(html, scenario.role)).toBe("#315478");
    const result = await refusedBatch(scenario, failure);
    expect.soft(result.written).toEqual([]);
    if (failure === 409 || failure === 412) {
      expect.soft(result.conflict).toEqual({ url: themePath, status: failure, restored: 2 });
    }
    const after = records();
    const visitor = await page(version);
    expect.soft(inset(visitor), "bare question card phone padding").toBe(inset(html));
    expect.soft(visitor === html, "visitor page byte-identical after refusal").toBe(true);
    expect.soft(after.frame_config_json, "original frame_config_json").toBe(before.frame_config_json);
    expect.soft(after.theme_json, "original theme_json").toBe(before.theme_json);
  });
});

async function put(path: string, body: object, versioned: boolean) {
  const headers = new Headers({ "Content-Type": "application/json", ...(versioned && LOOK_VERSION) });
  if (versioned) {
    const opened = await send(ADMIN + path, { method: "GET", headers: LOOK_VERSION });
    const tag = opened.headers.get("ETag");
    if (!opened.ok || !tag) throw new Error("Missing revision for " + path);
    headers.set("If-Match", tag);
  }
  return send(ADMIN + path, { method: "PUT", headers, body: JSON.stringify(body) });
}

// BASE and fixed green: a later writer owns the changed column. Count
// restorations against the actual columns, including a blocked frame undo.
it.each([
  { column: "frame_config_json", path: framePath },
  { column: "theme_json", path: themePath },
] as const)("B1 · another session changes $column before undo", async ({ column, path }) => {
  const before = start(header);
  let other: ReturnType<typeof records> | undefined;
  let status: number | undefined;
  const result = await refusedBatch(scenarios[0], 409, async () => {
    const body = path === framePath
      ? { frame_config_json: { ...bare, section_slot: { ...bare.section_slot, padding: "m" } } }
      : { looks: marked.looks };
    status = (await put(path, body, true)).status;
    other = records();
  });
  expect(status).toBe(200);
  const after = records();
  expect(after[column]).toBe(other![column]);
  if (path === framePath) expect(JSON.parse(after.frame_config_json).section_slot.padding).toBe("m");
  else expect(JSON.parse(after.theme_json!).looks.body_text).toEqual(marked.looks.body_text);
  const missing = [];
  if (after.frame_config_json !== before.frame_config_json) missing.push(framePath);
  if (after.theme_json !== before.theme_json) missing.push(themePath);
  expect(result.written.map(w => w.url).sort()).toEqual(missing.sort());
  expect(result.conflict).toEqual({ url: themePath, status: 409, restored: 2 - missing.length });
});

// BASE and fixed green: ordinary saves still migrate the colour, and
// invalid frames leave both columns unchanged even with a colour edit.
describe.each(["versioned", "unversioned"])("B1 · ordinary %s frame save", mode => {
  it("moves the old header colour into looks", async () => {
    start(bare);
    const reply = await put(framePath, { frame_config_json: header }, mode === "versioned");
    expect(reply.status).toBe(200);
    const after = records();
    expect(JSON.parse(after.frame_config_json)).not.toHaveProperty("header.background_role");
    expect(JSON.parse(after.theme_json!).looks.header_row[fill]).toBe("#315478");
    expect(drawn(await page(variant().content_version), "header_row")).toBe("#315478");
  });

  it("refuses an invalid question card without storing either column", async () => {
    const before = start(bare);
    const invalid = { ...header, section_slot: { ...bare.section_slot, card: "invalid" } };
    const reply = await put(framePath, { frame_config_json: invalid }, mode === "versioned");
    expect(reply.status).toBe(400);
    expect(await reply.json()).toMatchObject({ error: "Validation failed" });
    expect(records()).toEqual(before);
  });
});
