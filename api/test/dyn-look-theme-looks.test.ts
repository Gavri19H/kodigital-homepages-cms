// S2-3.2b — theme looks storage (draw-api v1 §2, D9/B3). Owner: "the sections are, in the CMS logic, a designless
// card, and the theme define the design language". The saved theme's `looks` (themes PATCH / POST) and the funnel's
// own `theme_json.looks` (PUT /funnels/:id/theme {looks}) are checked, merged per element and key (a value set to
// null is removed, an emptied element and emptied looks are removed, nothing else changes) and stored. A theme_json
// holding looks (or the engine marker) beside theme_id is still a reference, so the funnel keeps its saved theme and
// its engine. Today's {theme_id} and {dyn} bodies store byte-identical rows.
// Real admin handlers on sqlite seeded from the production-config fixture (themes KV from its kv/ file). Funnels are
// picked at run time; no production ids, texts or hosts are written here.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { isThemeIdRef, themeJsonKind, winningThemeId } from "../src/public/leadgen/designs/theme";
import { getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynThemeGroups } from "../src/public/leadgen/dynamic/registry";
import { resolveFrameComposition, resolveThemeRecordFor } from "../src/public/leadgen/serve";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";

type Obj = Record<string, unknown>;
type Funnel = { id: number; public_id: string; theme_json: string | null };
const THEMES_KEY = "lg-funnel-themes";
const FIXTURE_THEMES = JSON.stringify(themes);

// Valid look values (shape.v1.json) on two G1 elements, and their removal.
const LOOKS = { headline: { "box.fill.colour": "#112233", "box.border.width": 2 }, answer_card: { "box.corners.all": 12 } };
const CLEAR = { headline: { "box.fill.colour": null, "box.border.width": null }, answer_card: { "box.corners.all": null } };

let db: SqliteDb;
let env: Env;
let store: Map<string, string>;
let ref: Funnel; // theme_json = {theme_id} of a saved theme in the store
let inline: Funnel; // theme_json = the funnel's own inline theme
let empty: Funnel; // theme_json NULL
let themeIds: string[];

const isObj = (v: unknown): v is Obj => v !== null && typeof v === "object" && !Array.isArray(v);
const parse = (text: unknown): unknown => (typeof text === "string" && text !== "" ? JSON.parse(text) : null);
const row = (f: Funnel) => (db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = ?").get(f.id) as { theme_json: string | null }).theme_json;
const setRow = (f: Funnel, text: string | null) => db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = ?").run(text, f.id);
const records = () => JSON.parse(store.get(THEMES_KEY)!) as Record<string, Obj>;

async function call(method: string, path: string, data?: unknown): Promise<{ status: number; json: Obj }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const response = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, env, ctx);
  await Promise.all(promises);
  return { status: response.status, json: await response.json() as Obj };
}
const putTheme = (f: Funnel, body: unknown) => call("PUT", `/funnels/${encodeURIComponent(f.public_id)}/theme`, body);

/** The saved theme a stored theme_json points the page at (the real rule: winningThemeId → isThemeIdRef). */
type SavedThemeOf = (themeJson: unknown) => string | null;
const realSavedThemeOf: SavedThemeOf = themeJson => winningThemeId(themeJson, null);

/** Checker: after a looks save beside theme_id, the stored theme_json still points the page at the same saved theme
 *  and still holds theme_id unchanged. */
function keepsSavedTheme(themeId: string, stored: unknown, savedThemeOf: SavedThemeOf = realSavedThemeOf): string[] {
  const problems: string[] = [];
  if (!isObj(stored) || stored.theme_id !== themeId) problems.push("theme_id was removed or changed");
  const now = savedThemeOf(stored);
  if (now !== themeId) problems.push(`the page uses ${now === null ? "no saved theme" : "another saved theme"}`);
  return problems;
}

/** The engine-free dyn group value used for the {dyn} body (a registered group whose defaults are valid). */
function dynSample(): Obj {
  ensureDynamicRegistered();
  const group = dynThemeGroups().find(g => isObj(g.defaults) && g.validate(g.defaults).length === 0);
  if (!group) throw new Error("no dyn theme group with valid defaults");
  return { [group.key]: group.defaults };
}

beforeAll(async () => {
  vi.stubGlobal("fetch", () => Promise.reject(new Error("No external requests")));
  db = createDb();
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  env = makeEnv(db);
  const stub = makeKvStub();
  store = stub.store;
  // A save's cache purge lists by prefix; the stub's list ignores it and would wipe the themes key.
  env.CACHE = Object.assign(stub.kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
    async list(o?: { prefix?: string }) {
      return { keys: [...store.keys()].filter(k => k.startsWith(o?.prefix ?? "")).map(name => ({ name })), list_complete: true, cursor: "" };
    },
  });
  themeIds = Object.keys(themes).sort();
  const funnels = db.prepare("SELECT id, public_id, theme_json FROM leadgen_funnels ORDER BY id").all() as Funnel[];
  const kind = (f: Funnel) => {
    const v = parse(f.theme_json);
    if (v === null) return f.theme_json === null ? "empty" : "other";
    if (!isObj(v)) return "other";
    if ("theme_id" in v) return Object.keys(v).length === 1 && themeIds.includes(String(v.theme_id)) ? "ref" : "other";
    return "dyn" in v || "looks" in v || "engine" in v ? "other" : "inline";
  };
  const pick = (k: string) => {
    const f = funnels.find(x => kind(x) === k);
    if (!f) throw new Error(`no ${k} funnel in the fixture`);
    return f;
  };
  [ref, inline, empty] = [pick("ref"), pick("inline"), pick("empty")];
});

beforeEach(() => {
  store.clear();
  store.set(THEMES_KEY, FIXTURE_THEMES);
  for (const f of [ref, inline, empty]) setRow(f, f.theme_json);
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("themeJsonKind (looks and engine are not theme settings)", () => {
  it.each<[string, string, unknown]>([
    ["NULL", "none", null],
    ["undefined", "none", undefined],
    ["empty text", "none", ""],
    ["unreadable text", "none", "{not json"],
    ["a list", "none", "[1]"],
    ["{}", "none", {}],
    ["only looks", "none", { looks: LOOKS }],
    ["only engine (text)", "none", '{"engine":"dyn"}'],
    ["looks and engine", "none", { looks: LOOKS, engine: "dyn" }],
    ["theme_id", "ref", { theme_id: "t" }],
    ["theme_id (text)", "ref", '{"theme_id":"t"}'],
    ["theme_id + looks", "ref", { theme_id: "t", looks: LOOKS }],
    ["theme_id + looks + engine (text)", "ref", JSON.stringify({ theme_id: "t", looks: LOOKS, engine: "dyn" })],
    ["inline palette", "inline", { palette: { brand_primary: "accent" } }],
    ["inline + looks", "inline", { version: 1, looks: LOOKS }],
    ["only dyn", "inline", { dyn: {} }],
    ["theme_id + palette", "inline", { theme_id: "t", palette: {} }],
    ["theme_id + dyn + engine", "inline", { theme_id: "t", dyn: {}, engine: "dyn" }],
  ])("%s → %s", (_name, kind, value) => {
    expect(themeJsonKind(value)).toBe(kind);
  });
});

describe("saved theme looks (themes PATCH / POST)", () => {
  it("PATCH {looks} stores them, merging per element and key; a body without looks keeps them", async () => {
    const id = themeIds[0]!;
    const before = records()[id]!;
    expect(before.looks).toBeUndefined();

    expect((await call("PATCH", `/themes/${id}`, { looks: LOOKS })).status).toBe(200);
    let record = records()[id]!;
    expect(record.looks).toEqual(LOOKS);
    const { looks: _set, ...others } = record;
    expect(others).toEqual(before);

    expect((await call("PATCH", `/themes/${id}`, { looks: { headline: { "box.border.width@desktop": 4 } } })).status).toBe(200);
    record = records()[id]!;
    expect(record.looks).toEqual({ headline: { ...LOOKS.headline, "box.border.width@desktop": 4 }, answer_card: LOOKS.answer_card });

    const typography = { ...(before.typography as Obj), base_px: (before.typography as Obj).base_px === 16 ? 17 : 16 };
    expect((await call("PATCH", `/themes/${id}`, { typography })).status).toBe(200);
    record = records()[id]!;
    expect(record.typography).toEqual(typography);
    expect(record.looks).toEqual({ headline: { ...LOOKS.headline, "box.border.width@desktop": 4 }, answer_card: LOOKS.answer_card });
    expect((await getThemeRecord(env.CACHE, id))?.looks).toEqual(record.looks);
  });

  it("null removes a value; an emptied element and emptied looks are removed; nothing else changes", async () => {
    const id = themeIds[themeIds.length - 1]!;
    const before = records()[id]!;
    await call("PATCH", `/themes/${id}`, { looks: LOOKS });

    expect((await call("PATCH", `/themes/${id}`, { looks: { headline: { "box.fill.colour": null } } })).status).toBe(200);
    expect(records()[id]!.looks).toEqual({ headline: { "box.border.width": 2 }, answer_card: LOOKS.answer_card });

    await call("PATCH", `/themes/${id}`, { looks: { headline: { "box.border.width": null } } });
    expect(records()[id]!.looks).toEqual({ answer_card: LOOKS.answer_card });

    await call("PATCH", `/themes/${id}`, { looks: { answer_card: { "box.corners.all": null } } });
    const record = records()[id]!;
    expect("looks" in record).toBe(false);
    expect(record).toEqual(before);
  });

  it("invalid looks are refused in plain English and nothing is stored", async () => {
    const id = themeIds[0]!;
    const kept = store.get(THEMES_KEY);
    const cases: [unknown, string, RegExp][] = [
      [{ headline: { "box.border.width": 99 } }, "looks.headline.box.border.width", /from 0 to 20/],
      [{ nowhere: { "box.fill.colour": "#112233" } }, "looks.nowhere", /not a known page element/],
      [{ headline: { "box.wobble": 1 } }, "looks.headline.box.wobble", /not a known look setting/],
      ["red", "looks", /set of page elements/],
    ];
    for (const [looks, field, message] of cases) {
      const reply = await call("PATCH", `/themes/${id}`, { looks });
      expect(reply.status, field).toBe(400);
      expect((reply.json.fields as Obj)[field], field).toMatch(message);
    }
    expect(store.get(THEMES_KEY)).toBe(kept);
  });

  it("POST creates a saved theme with looks", async () => {
    const source = records()[themeIds[0]!]!;
    const { id: _id, ...body } = source;
    const reply = await call("POST", "/themes", { ...body, name: "Looks storage test", looks: LOOKS });
    expect(reply.status).toBe(201);
    const item = reply.json.item as Obj;
    expect(item.looks).toEqual(LOOKS);
    expect(records()[String(item.id)]!.looks).toEqual(LOOKS);
  });
});

it("standing beside the next part is a choice of one part: refused for a theme and a funnel, neighbours kept", async () => {
  const id = themeIds[0]!, words = "Set row placement on the part itself.";
  await call("PATCH", `/themes/${id}`, { looks: { slot: { "size.basis": 60 } } });
  await putTheme(ref, { looks: { slot: { "size.basis": 60 } } });
  const theme = JSON.stringify(records()[id]), funnel = row(ref);
  for (const key of ["place.row", "place.row@phone", "place.row@desktop"]) {
    const looks = { slot: { [key]: "with_next" }, headline: { "box.border.width": 2 } };
    for (const reply of [
      await call("PATCH", `/themes/${id}`, { looks }),
      await call("POST", "/themes", { ...records()[id], name: "Another", looks }),
      await putTheme(ref, { looks }),
      await putTheme(ref, { theme_json: { ...(parse(funnel) as Obj), looks } }),
    ]) {
      expect(reply.status).toBe(400);
      expect(reply.json.fields).toEqual({ [`looks.slot.${key}`]: words });
    }
  }
  expect(JSON.stringify(records()[id])).toBe(theme);
  expect(row(ref)).toBe(funnel);
  // One stored before this rule: other edits still save, and it can be taken out.
  setRow(ref, JSON.stringify({ ...(parse(funnel) as Obj), looks: { slot: { "size.basis": 60, "place.row": "own" } } }));
  expect((await putTheme(ref, { looks: { slot: { "size.basis": 70, "place.row": "own" } } })).status).toBe(200);
  expect((await putTheme(ref, { looks: { slot: { "place.row": null } } })).status).toBe(200);
  expect((parse(row(ref)) as Obj).looks).toEqual({ slot: { "size.basis": 70 } });
});

describe("the funnel's own looks (PUT /funnels/:id/theme {looks})", () => {
  it("beside theme_id: stored, theme_id kept, the page still uses the saved theme", async () => {
    const before = row(ref)!;
    const themeId = (parse(before) as Obj).theme_id as string;
    const source = { frame_config_json: null, frame_overrides_json: null };
    const record = await resolveThemeRecordFor(env, { ...source, theme_json: before });
    const tokens = (await call("GET", `/funnels/${ref.public_id}/theme`)).json.effective_tokens;
    expect(record?.id).toBe(themeId);

    expect((await putTheme(ref, { looks: LOOKS })).status).toBe(200);
    const after = row(ref)!;
    expect(after).toBe(JSON.stringify({ ...(parse(before) as Obj), looks: LOOKS }));
    expect(keepsSavedTheme(themeId, parse(after))).toEqual([]);
    expect(await resolveThemeRecordFor(env, { ...source, theme_json: after })).toEqual(record);
    const got = await call("GET", `/funnels/${ref.public_id}/theme`);
    expect(got.json.effective_tokens).toEqual(tokens);
    expect((got.json.problems as { severity: string }[]).filter(p => p.severity === "error")).toEqual([]);

    expect((await putTheme(ref, { looks: CLEAR })).status).toBe(200);
    expect(row(ref)).toBe(before);
  });

  it("inside an inline theme: every other key unchanged, and a theme save without looks keeps them", async () => {
    const before = row(inline)!;
    const own = parse(before) as Obj;
    expect((await putTheme(inline, { looks: LOOKS })).status).toBe(200);
    expect(row(inline)).toBe(JSON.stringify({ ...own, looks: LOOKS }));

    // An editor that does not show looks re-saves the inline theme without them (C-34): they stay.
    expect((await putTheme(inline, { theme_json: own })).status).toBe(200);
    expect(row(inline)).toBe(JSON.stringify({ ...own, looks: LOOKS }));

    expect((await putTheme(inline, { looks: CLEAR })).status).toBe(200);
    expect(row(inline)).toBe(before);
  });

  it("on an empty theme_json: creates {looks}; removing them all leaves it empty", async () => {
    expect(row(empty)).toBeNull();
    expect((await putTheme(empty, { looks: LOOKS })).status).toBe(200);
    expect(row(empty)).toBe(JSON.stringify({ looks: LOOKS }));
    expect((await putTheme(empty, { looks: { headline: CLEAR.headline } })).status).toBe(200);
    expect(row(empty)).toBe(JSON.stringify({ looks: { answer_card: LOOKS.answer_card } }));
    expect((await putTheme(empty, { looks: { answer_card: null } })).status).toBe(200);
    expect(row(empty)).toBeNull();
  });

  it("a funnel with no theme_json keeps its theme mode after PUT {looks}: still none, nothing else drawn differently", async () => {
    const frame = (db.prepare("SELECT frame_config_json FROM leadgen_funnels WHERE id = ?").get(empty.id) as Obj).frame_config_json as
      string | null;
    const view = async () => {
      const source = { frame_config_json: frame, theme_json: row(empty), frame_overrides_json: null };
      const record = await resolveThemeRecordFor(env, source);
      const got = await call("GET", `/funnels/${empty.public_id}/theme`);
      return {
        kind: themeJsonKind(row(empty)),
        record,
        tokens: got.json.effective_tokens,
        problems: got.json.problems,
        composition: JSON.stringify(resolveFrameComposition(source, getFunnelDesign("default"), record)),
      };
    };
    const before = await view();
    expect(before.kind).toBe("none");
    expect((await putTheme(empty, { looks: LOOKS })).status).toBe(200);
    expect(row(empty)).toBe(JSON.stringify({ looks: LOOKS }));
    expect(await view()).toEqual(before);
    // Still a funnel with no theme of its own: its own style settings ({dyn}) are accepted, not refused as a saved theme.
    expect((await putTheme(empty, { dyn: dynSample() })).status).toBe(200);
    expect(themeJsonKind(row(empty))).toBe("inline");
  });

  it("invalid funnel looks are refused in plain English and nothing is stored", async () => {
    for (const f of [ref, inline, empty]) {
      const before = row(f);
      const reply = await putTheme(f, { looks: { headline: { "box.border.width": 99 } } });
      expect(reply.status).toBe(400);
      expect((reply.json.fields as Obj)["looks.headline.box.border.width"]).toMatch(/from 0 to 20/);
      const full = await putTheme(f, { theme_json: { ...(parse(before) as Obj ?? {}), looks: { nowhere: {} } } });
      expect(full.status).toBe(400);
      expect((full.json.fields as Obj)["looks.nowhere"]).toMatch(/not a known page element/);
      expect(row(f)).toBe(before);
    }
  });

  it("today's {theme_id} and {dyn} bodies store byte-identical rows", async () => {
    const other = themeIds.find(id => id !== (parse(ref.theme_json) as Obj).theme_id)!;
    expect((await putTheme(ref, { theme_json: { theme_id: other } })).status).toBe(200);
    expect(row(ref)).toBe(JSON.stringify({ theme_id: other }));
    expect((await putTheme(empty, { theme_json: { theme_id: other } })).status).toBe(200);
    expect(row(empty)).toBe(JSON.stringify({ theme_id: other }));
    const { version, ...unversioned } = parse(inline.theme_json) as Obj;
    const edited = version === undefined ? { ...unversioned, version: 1 } : unversioned; // a real change
    expect((await putTheme(inline, { theme_json: edited })).status).toBe(200);
    expect(row(inline)).toBe(JSON.stringify(edited));

    const dyn = dynSample();
    setRow(empty, null);
    expect((await putTheme(empty, { dyn })).status).toBe(200);
    expect(row(empty)).toBe(JSON.stringify({ dyn }));
    setRow(inline, inline.theme_json);
    expect((await putTheme(inline, { dyn })).status).toBe(200);
    expect(row(inline)).toBe(JSON.stringify({ ...(parse(inline.theme_json) as Obj), dyn }));
    setRow(ref, ref.theme_json);
    expect((await putTheme(ref, { dyn })).status).toBe(409);
    expect(row(ref)).toBe(ref.theme_json);
  });

  it("a theme save never sets or clears the engine marker; a dangling reference keeps the funnel's own looks", async () => {
    const themeId = (parse(ref.theme_json) as Obj).theme_id as string;
    expect(isThemeIdRef({ theme_id: themeId, engine: "dyn", looks: LOOKS })).toBe(true);
    expect((await putTheme(ref, { theme_json: { theme_id: themeId, engine: "dyn" } })).status).toBe(400);
    expect(row(ref)).toBe(ref.theme_json);

    const marked = JSON.stringify({ theme_id: themeId, engine: "dyn" });
    setRow(ref, marked);
    const other = themeIds.find(id => id !== themeId)!;
    expect((await putTheme(ref, { theme_json: { theme_id: other } })).status).toBe(200);
    expect(row(ref)).toBe(JSON.stringify({ theme_id: other, engine: "dyn" }));
    expect((await putTheme(ref, { looks: LOOKS })).status).toBe(200);
    expect(row(ref)).toBe(JSON.stringify({ theme_id: other, engine: "dyn", looks: LOOKS }));

    setRow(ref, JSON.stringify({ theme_id: "thm_looks_test_deleted", looks: LOOKS }));
    const dyn = dynSample();
    expect((await putTheme(ref, { dyn })).status).toBe(200);
    expect(row(ref)).toBe(JSON.stringify({ looks: LOOKS, dyn }));
  });
});

describe("planted", () => {
  it("an isThemeIdRef copy with the old one-key rule: the 'beside theme_id keeps the saved theme' case catches it", () => {
    const oldIsThemeIdRef = (value: unknown): value is { theme_id: string } =>
      isObj(value) && typeof value.theme_id === "string" && value.theme_id.trim() !== "" && Object.keys(value).length === 1;
    const oldSavedThemeOf: SavedThemeOf = themeJson => (oldIsThemeIdRef(themeJson) ? themeJson.theme_id : null);
    const themeId = (parse(ref.theme_json) as Obj).theme_id as string;
    const stored = { ...(parse(ref.theme_json) as Obj), looks: LOOKS };
    expect(keepsSavedTheme(themeId, stored)).toEqual([]);
    expect(keepsSavedTheme(themeId, stored, oldSavedThemeOf)).toEqual(["the page uses no saved theme"]);
  });
});
