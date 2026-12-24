// S2-R7 — the editor never misreads a funnel whose theme_json holds looks (interface review F7; D9 "every stored value
// today draws exactly as now"). Owner: "the sections are, in the CMS logic, a designless card, and the theme define
// the design language". draw-api §2 stores the funnel's own looks and the engine marker in theme_json (`looks`,
// `engine`); every editor read goes through editorThemeJson (designs/theme.ts), so for the editor
//   F2 = {looks}                       reads exactly like F1 = NULL,
//   F4 = {theme_id, looks, engine}     reads exactly like F3 = {theme_id},
//   F6 = {own palette, looks}          reads exactly like F5 = {own palette} (a theme with real lint findings).
// Real admin router on sqlite (every migration), one quote → one funnel → one version → one placed section. Only the
// funnel's stored theme_json is switched between the values (nothing else changes), so the editor endpoints, pages,
// publish lints and readable findings compare byte for byte. Test data only: no production record content.
import { lookHeldControls } from "../src/admin/leadgen/look-panel/model";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { editorThemeJson, validateTheme } from "../src/public/leadgen/designs/theme";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { createDb, env as makeEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, unknown>;
type Id = { id: number; public_id: string };
type Quote = Id & { funnels: (Id & { variants: Id[] })[] };
type Read = { name: string; read: () => Promise<string> };

const api = "/api/admin/leadgen";
const LOOKS = { headline: { "text.size": 30 } };
// A palette that fails the contrast pairs (fbc-1-28-check-panel.test.ts): its lint and readable rows are real findings.
const PALETTE = { text_primary: "#777777", page_background: "#ffffff", button_primary_text: "#ffffff", button_primary_bg: "#eeeeee" };

let db: SqliteDb;
let env: Env;
let quote: Quote;
let funnel: Id;
let variant: Id;
let section: Id;
let themeId: string;

async function call(method: string, path: string, body?: unknown): Promise<{ status: number; text: string }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const response = await admin.request(path.startsWith("/admin/") ? path : api + path, {
    method, headers: { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body),
  }, env, ctx);
  await Promise.all(promises);
  return { status: response.status, text: await response.text() };
}
async function ok<T = Obj>(method: string, path: string, body?: unknown): Promise<T> {
  const reply = await call(method, path, body);
  expect(reply.status, `${method} ${path} ${reply.text.slice(0, 300)}`).toBeLessThan(300);
  return JSON.parse(reply.text) as T;
}
async function body(method: string, path: string, data?: unknown): Promise<string> {
  const reply = await call(method, path, data);
  expect(reply.status, `${method} ${path} ${reply.text.slice(0, 300)}`).toBe(200);
  return reply.text;
}

const stored = () => (db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(funnel.id) as { theme_json: string | null }).theme_json;
const store = (text: string | null) => db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(text, funnel.id);

// P01 tab conflicts: the revision covers both stored columns, including looks.
// Keep every byte except a complete, quoted frame ETag in the boot data.
function normalizeFrame(html: string, expected: number) {
  const marks: string[] = [];
  const text = html.replace(/"frame_version":"\\"f-[0-9a-fA-F]{64}\.[0-9a-fA-F]{64}\\""/g, mark => {
    marks.push(mark);
    return '"frame_version":"fixed"';
  });
  expect(marks, "frame versions replaced").toHaveLength(expected);
  return { text, version: marks[0] };
}

async function quotePage() {
  return normalizeFrame(await body("GET", `/admin/leadgen/quotes/${encodeURIComponent(quote.public_id)}/edit`), 1);
}

// The editor's endpoints and pages that send theme_json or decide on it (every point in the S2-R7 list).
function reads(): Read[] {
  const q = encodeURIComponent(quote.public_id), f = encodeURIComponent(funnel.public_id);
  return [
    { name: "GET /quotes/:id", read: () => body("GET", `/quotes/${q}`) },
    { name: "GET /quotes/:id/funnels", read: () => body("GET", `/quotes/${q}/funnels`) },
    { name: "GET /quotes/:id/structure", read: () => body("GET", `/quotes/${q}/structure`) },
    { name: "GET /funnels/:id", read: () => body("GET", `/funnels/${f}`) },
    { name: "GET /funnels/:id/theme", read: () => body("GET", `/funnels/${f}/theme`) },
    { name: "publish lints (GET /quotes/:id/activation)",
      read: async () => (await body("GET", `/quotes/${q}/activation`)).replace(/"computed_at":\d+/g, '"computed_at":0') },
    { name: "readable findings (GET /dyn/check/section/:id?scope=quotes)",
      read: () => body("GET", `/dyn/check/section/${encodeURIComponent(section.public_id)}?scope=quotes`) },
    { name: "quote editor page", read: async () => unholdLooks((await quotePage()).text) },
    { name: "themes manager page", read: () => body("GET", `/admin/leadgen/themes?tab=this-funnel&funnel=${f}`) },
    { name: "Studio page opened from the quote",
      read: async () => {
        const html = await body("GET", `/admin/leadgen/sections/${encodeURIComponent(section.public_id)}/edit?quote_id=${q}`);
        return unholdLooks(normalizeFrame(html, 0).text);
      } },
  ];
}

// The editor's saves that answer with theme_json, each put back afterwards (row, version numbers).
function writes(save: unknown): Read[] {
  const f = encodeURIComponent(funnel.public_id);
  const restore = (before: Obj, versions: Obj[]) => {
    db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ?, frame_template_id = ?, updated_at = ? WHERE id = ?")
      .run(before.theme_json, before.frame_config_json, before.frame_template_id, before.updated_at, funnel.id);
    for (const v of versions) db.prepare("UPDATE leadgen_funnel_variants SET content_version = ? WHERE id = ?").run(v.content_version, v.id);
  };
  const kept = async (method: string, path: string, data: unknown) => {
    const before = db.prepare("SELECT * FROM leadgen_funnels WHERE id = ?").get(funnel.id) as Obj;
    const versions = db.prepare("SELECT id, content_version FROM leadgen_funnel_variants WHERE funnel_id = ?").all(funnel.id) as Obj[];
    try {
      const text = await body(method, path, data);
      // An editor save never drops the stored looks / engine marker (slice 3.2b): what was stored beside is still there.
      const was = JSON.parse(String(before.theme_json ?? "null")) as Obj | null;
      const now = JSON.parse(stored() ?? "null") as Obj | null;
      for (const key of ["looks", "engine"]) expect(now?.[key], `${method} ${path} kept ${key}`).toEqual(was?.[key]);
      return text.replace(/"updated_at":\d+/g, '"updated_at":0');
    } finally {
      restore(before, versions);
    }
  };
  return [
    { name: "PUT /funnels/:id/theme (the editor's theme)", read: () => kept("PUT", `/funnels/${f}/theme`, { theme_json: save }) },
    { name: "POST /funnels/:id/apply-template", read: () => kept("POST", `/funnels/${f}/apply-template`, { template_id: null }) },
  ];
}

// Fix round 2 (fix1d R-i, S0 conflict ruling): with a look stored, the editor pages hide the old controls the look holds
// (inspector/engine.ts holdLookControls: each in <div data-insp-look-held hidden>, one note per entry). The two pages are
// compared after frame normalization with only that hiding undone; heldUndone counts the wrappers removed, so the
// R-i case below proves the hiding happened and is the only change. Every other read stays exact.
let heldUndone = 0;
function unholdLooks(html: string): string {
  const OPEN = "<div data-insp-look-held hidden>";
  let out = html.replace(/<p class="form-help" data-insp-look-held-note>[^<]*<\/p>/g, "");
  for (let at = out.indexOf(OPEN); at >= 0; at = out.indexOf(OPEN, at)) {
    const tokens = /<script\b[\s\S]*?<\/script>|<div\b|<\/div>/g;
    tokens.lastIndex = at + 4;
    let depth = 1;
    let token = tokens.exec(out);
    for (; token && depth; token = depth ? tokens.exec(out) : token) {
      if (token[0] === "<div") depth++;
      else if (token[0] === "</div>") depth--;
    }
    if (!token) throw new Error("an unclosed look-held wrapper");
    out = out.slice(0, at) + out.slice(at + OPEN.length, token.index) + out.slice(token.index + 6);
    heldUndone++;
  }
  return out;
}

/** The outermost control elements of `held` in a page (a held control inside another held one is wrapped with it). */
function outermostHeld(html: string, held: ReadonlyMap<string, unknown>): number {
  const spans: [number, number][] = [];
  for (const open of html.matchAll(/<div [^>]*?data-insp-control="([^"]+)"/g)) {
    const start = open.index!;
    if (!held.has(open[1]!) || spans.some(([from, to]) => start > from && start < to)) continue;
    const tokens = /<script\b[\s\S]*?<\/script>|<div\b|<\/div>/g;
    tokens.lastIndex = start + 4;
    let depth = 1;
    for (let token = tokens.exec(html); token && depth; token = tokens.exec(html)) {
      if (token[0] === "<div") depth++;
      else if (token[0] === "</div>") depth--;
      if (!depth) spans.push([start, tokens.lastIndex]);
    }
  }
  return spans.length;
}

async function bodiesAt(list: Read[], themeJson: string | null): Promise<Map<string, string>> {
  store(themeJson);
  const out = new Map<string, string>();
  for (const { name, read } of list) out.set(name, await read());
  expect(stored(), "the reads and saves leave the stored value as it was").toBe(themeJson);
  return out;
}

// "Save as new theme" (Themes script) needs the funnel's looks: these two reads carry them in one named field, and only there.
const NEW_THEME_READS = ["GET /funnels/:id/theme", "quote editor page"];
function withoutNewTheme(text: string): { text: string; value?: { looks?: unknown } } {
  const mark = ',"as_new_theme":', at = text.indexOf(mark);
  if (at < 0) return { text };
  const from = at + mark.length;
  let depth = 0, end = from, quoted = false;
  do {
    const ch = text[end]!;
    if (ch === "\\") end++;
    else if (ch === '"') quoted = !quoted;
    else if (!quoted && ch === "{") depth++;
    else if (!quoted && ch === "}") depth--;
    end++;
  } while (depth);
  return { text: text.slice(0, at) + text.slice(end), value: JSON.parse(text.slice(from, end)) as { looks?: unknown } };
}

/** Checker: the endpoints whose body differs between the two stored values. */
async function differing(list: Read[], left: string | null, right: string | null): Promise<string[]> {
  const a = await bodiesAt(list, left);
  const b = await bodiesAt(list, right);
  const read = (map: Map<string, string>, name: string) =>
    NEW_THEME_READS.includes(name) ? withoutNewTheme(map.get(name)!).text : map.get(name);
  return list.map(r => r.name).filter(name => read(a, name) !== read(b, name));
}

const F1 = null;
const F2 = () => JSON.stringify({ looks: LOOKS });
const F3 = () => JSON.stringify({ theme_id: themeId });
// CR-S2-22 (S0 2026-12-19): F4 also stores the engine marker, which R-h′ lets the canvas follow (the marker's own effect is
// I2's job); F4 is compared with F3e, the same marker without looks, so only the looks differ.
const F3e = () => JSON.stringify({ theme_id: themeId, engine: "dyn" });
const F4 = () => JSON.stringify({ theme_id: themeId, looks: LOOKS, engine: "dyn" });
const F5 = JSON.stringify({ version: 1, palette: PALETTE });
const F6 = JSON.stringify({ version: 1, palette: PALETTE, looks: LOOKS });

beforeAll(async () => {
  vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("No external requests"));
  db = createDb();
  env = makeEnv(db);
  const { kv, store: kvStore } = makeKvStub();
  // A save's cache purge lists by prefix; the stub's list ignores it and would wipe the themes key.
  env.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: kvStore.get(key) ?? null, metadata: null }; },
    async list(o?: { prefix?: string }) {
      return { keys: [...kvStore.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
    },
  });
  quote = await ok<Quote>("POST", "/quotes", { quote_name: "Looks reader", activity: "quote_funnel", verticals: ["finance"] });
  funnel = quote.funnels[0]!;
  variant = quote.funnels[0]!.variants[0]!;
  section = await ok<Id>("POST", "/sections", { section_name: "Reader", headline_text: "Reader", status: "active",
    activity: "quote_funnel", vertical: "finance",
    content_json: { components: [{ type: "TextBlock", question_id: "copy", props: { text: "Welcome" } }, { type: "ContinueButton", question_id: "next" }] } });
  await ok("PUT", `/variants/${encodeURIComponent(variant.public_id)}`, { pages: [{ slots: [{ kind: "fixed", section_id: section.public_id }] }] });
  const theme = await ok<{ item: { id: string } }>("POST", "/themes", {
    name: "Reader theme", roles: { brand_primary: "#123456", accent: "#339966", page_bg: "#101820",
      card: "#262626", text: "#FFFFFF", success: "#0E7C3A", error: "#B23A2C" },
    typography: { headline_font: "Poppins", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  });
  themeId = theme.item.id;
});

afterAll(() => {
  db.close();
  vi.restoreAllMocks();
});

describe("editorThemeJson (the editor's view of theme_json)", () => {
  it.each<[string, unknown, unknown]>([
    ["NULL", null, null],
    ["{}", {}, {}],
    ["only looks → no theme", { looks: LOOKS }, null],
    ["only engine → no theme", { engine: "dyn" }, null],
    ["looks + engine → no theme", { looks: LOOKS, engine: "dyn" }, null],
    ["theme_id + looks + engine → theme_id", { theme_id: "t", looks: LOOKS, engine: "dyn" }, { theme_id: "t" }],
    ["own palette + looks → own palette", { palette: PALETTE, looks: LOOKS }, { palette: PALETTE }],
    ["text: theme_id + looks → text", '{"theme_id":"t","looks":{}}', '{"theme_id":"t"}'],
    ["text: only looks → NULL", '{"looks":{}}', null],
    ["a list", [1], [1]],
  ])("%s", (_name, value, expected) => {
    expect(editorThemeJson(value)).toEqual(expected);
  });

  it("returns a value without looks / engine as it is (same object, same text)", () => {
    const value = { theme_id: "t" };
    expect(editorThemeJson(value)).toBe(value);
    for (const text of ['{"theme_id":"t"}', '{ "palette" : {} }', "{not json", ""]) expect(editorThemeJson(text)).toBe(text);
  });
});

describe("every editor read and save: a funnel's looks never change what the editor sees", () => {
  it("each endpoint reads the theme at all (its body moves with F1 → F3 or F1 → F5)", async () => {
    const seen = new Set([...await differing(reads(), F1, F3()), ...await differing(reads(), F1, F5)]);
    expect(reads().map(r => r.name).filter(name => !seen.has(name))).toEqual([]);
    const saves = writes({ version: 1, palette: PALETTE });
    expect(await differing(saves, F1, F5)).toEqual(saves.map(r => r.name));
  });

  it("R-i: with a stored look the editor pages hide the held controls, and F1 hides none (the one change undone above)", async () => {
    heldUndone = 0;
    await bodiesAt(reads(), F1);
    expect(heldUndone, "F1 (no look) hides nothing").toBe(0);
    await bodiesAt(reads(), F2());
    expect(heldUndone, "F2 (looks) hides the old controls its looks hold").toBeGreaterThan(0);
    // S0 condition: per page, F2's wrappers = the controls R-i holds for F2's stored kinds that F1's page draws
    // (outermost only, as the hiding wraps them), so the undo can never strip more than the hiding wrote.
    const held = lookHeldControls(Object.keys(LOOKS));
    const q = encodeURIComponent(quote.public_id);
    for (const path of [`/admin/leadgen/quotes/${q}/edit`, `/admin/leadgen/sections/${encodeURIComponent(section.public_id)}/edit?quote_id=${q}`]) {
      store(F1);
      const plain = await body("GET", path);
      store(F2());
      const hidden = await body("GET", path);
      const wrappers = hidden.split("<div data-insp-look-held hidden>").length - 1;
      expect(wrappers, path).toBe(outermostHeld(plain, held));
    }
    store(F1);
  });

  it("the quote frame version changes with looks and stays stable between reads", async () => {
    store(F1);
    const plain = (await quotePage()).version;
    store(F2());
    const looks = (await quotePage()).version;
    expect(looks).not.toBe(plain);
    expect((await quotePage()).version).toBe(looks);
  });

  it("the funnel's looks reach the editor only as the source of a new theme", async () => {
    const plain = await bodiesAt(reads(), F1), looks = await bodiesAt(reads(), F2());
    for (const name of NEW_THEME_READS) {
      expect(withoutNewTheme(plain.get(name)!).value?.looks, name).toBeUndefined();
      expect(withoutNewTheme(looks.get(name)!).value?.looks, name).toEqual(LOOKS);
    }
    for (const [name, text] of looks) if (!NEW_THEME_READS.includes(name)) expect(text, name).not.toContain('"as_new_theme":');
  });

  it("F2 = {looks} reads exactly like F1 = NULL", async () => {
    expect(await differing(reads(), F1, F2())).toEqual([]);
    expect(await differing(writes({ version: 1, palette: PALETTE }), F1, F2())).toEqual([]);
  });

  it("F4 = {theme_id, looks, engine} reads exactly like F3 = {theme_id}", async () => {
    expect(await differing(reads(), F3e(), F4())).toEqual([]);
    expect(await differing(writes({ theme_id: themeId }), F3e(), F4())).toEqual([]);
  });

  it("F6 = {own palette, looks} reads exactly like F5 = {own palette} (real lint and readable findings)", async () => {
    const lints = JSON.parse((await bodiesAt(reads(), F5)).get("publish lints (GET /quotes/:id/activation)")!) as
      { activation_preflight: { problems: { path: string }[] } };
    expect(lints.activation_preflight.problems.some(p => p.path.startsWith("theme.palette."))).toBe(true);
    expect(await differing(reads(), F5, F6)).toEqual([]);
    expect(await differing(writes(JSON.parse(F5)), F5, F6)).toEqual([]);
  });

  it("the start state reads the same after every save (the saves are put back)", async () => {
    const first = await bodiesAt(reads(), F1);
    await bodiesAt(writes({ version: 1, palette: PALETTE }), F2());
    expect(await bodiesAt(reads(), F1)).toEqual(first);
  });
});

describe("planted", () => {
  // The funnel record as GET /funnels/:id sent it before S2-R7: the parsed column, no editorThemeJson.
  const rawRecord: Read = {
    name: "planted: GET /funnels/:id without the helper",
    read: async () => {
      const row = db.prepare("SELECT * FROM leadgen_funnels WHERE id = ?").get(funnel.id) as Obj;
      return JSON.stringify({ ...row, theme_json: JSON.parse(String(row.theme_json ?? "null")) });
    },
  };
  // The publish lint gate as readFunnelV25State read it before S2-R7: any parsed object is a theme to lint.
  const rawLintGate: Read = {
    name: "planted: publish lint gate without the helper",
    read: async () => {
      const parsed = JSON.parse(stored() ?? "null") as unknown;
      return String(parsed !== null && typeof parsed === "object" && validateTheme(parsed).theme !== null);
    },
  };

  it("an endpoint that sends theme_json without the helper is caught (F2 vs F1, F4 vs F3)", async () => {
    expect(await differing([...reads(), rawRecord], F1, F2())).toEqual([rawRecord.name]);
    expect(await differing([...reads(), rawRecord], F3e(), F4())).toEqual([rawRecord.name]);
  });

  it("a lint that reads theme_json without the helper is caught (F2 vs F1)", async () => {
    expect(await differing([rawLintGate], F1, F2())).toEqual([rawLintGate.name]);
  });
});
