// S9 F5 "move to the newer engine": "every card is drawn both ways ... moves only after confirm; writes one explicit
// engine marker" + CONTRACT §6 rule 4 "No silent engine switch". A look save never changes which engine a funnel runs;
// only POST looks-move/:funnelId with a fresh compare token does, by writing theme_json.engine = "dyn" on that funnel.
// Interface: draw-api v1 §4/§7 (decideEngine, readEngineMarker, writeEngineMarker, planLookSave, lookSaveRequests),
// CR-S9-1 (looks-move lane), CR-S9-3 (marker + compare token).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { looksMoveRoutes } from "../src/admin/leadgen/looks-move/route";
import { compareToken } from "../src/admin/leadgen/looks-move/token";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import {
  __resetDynamicRegistryForTests, dynAdminRoutes, dynComponents, dynThemeGroups, usesDynamic,
} from "../src/public/leadgen/dynamic/registry";
import { decideEngine, lookSaveRequests, planLookSave, readEngineMarker } from "../src/public/leadgen/look";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { createDb, env as sqliteEnv, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

const API = "/api/admin/leadgen";
const STALE = "The funnel changed since the comparison. Compare again.";
const next = { type: "ContinueButton", question_id: "next" };
type Id = { id: number; public_id: string };
type Quote = Id & { funnels: Array<Id & { variants: Id[] }> };
type Decide = typeof decideEngine;
type DecideInput = Parameters<Decide>[0];
const config = (sections: unknown[]) => ({ sections } as unknown as LeadgenPublicConfig);

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

// ---- pure engine checks -------------------------------------------------------------------------------------------

// Several look saves (role + keys) as the new panel sends them to planLookSave.
const SAVES: { role: string; changes: Record<string, string | number> }[] = [
  { role: "headline", changes: { "text.size": 28, "text.size@desktop": 34 } },
  { role: "answer_card", changes: { "box.fill.colour": "#F0F4F8", "state.picked.fill": "#1B3A5C" } },
  { role: "page", changes: { "motion.in.duration_ms": 200 } },
];

// Older-engine inputs: what decideEngine sees for a classic funnel.
function olderEngineInputs(): Record<string, DecideInput> {
  const editorOnly = dynThemeGroups().find(group => group.editorOnly);
  return {
    "no sections": { config: config([]) },
    "classic parts": { config: config([{ components: [next, { type: "TwoButtonYesNo", question_id: "answer" }] }]) },
    "marker false": { config: config([{ components: [next] }]), marker: false },
    ...(editorOnly && { "editor-only theme group": { config: config([{ components: [next] }]), themeDyn: { [editorOnly.key]: {} } } }),
  };
}

// The same input after a look save: every part carries node.look and the theme carries looks.
function withLooks(input: DecideInput, save: (typeof SAVES)[number]): DecideInput {
  const look = { [save.role]: save.changes };
  const sections = (input.config as unknown as { sections: { components: object[] }[] }).sections
    .map(section => ({ ...section, components: section.components.map(component => ({ ...component, look })) }));
  return { ...input, config: { ...input.config, sections, looks: look } as unknown as LeadgenPublicConfig };
}

function lookDrift(decide: Decide): string[] {
  const drift: string[] = [];
  for (const [name, input] of Object.entries(olderEngineInputs())) {
    const before = decide(input);
    if (before !== "classic") drift.push(`${name}: starts as ${before}`);
    for (const save of SAVES) if (decide(withLooks(input, save)) !== before) drift.push(`${name} + ${save.role}`);
  }
  return drift;
}

const carriesLooks = (value: unknown): boolean => value !== null && typeof value === "object" &&
  (Object.hasOwn(value, "look") || Object.hasOwn(value, "looks") || Object.values(value).some(carriesLooks));

// ---- admin fixture (real SQLite over every migration; generic quotes only) -----------------------------------------

function memoryKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(k: string, type?: string) { const v = store.get(k) ?? null; return v !== null && type === "json" ? JSON.parse(v) : v; },
    async getWithMetadata(k: string) { return { value: store.get(k) ?? null, metadata: null }; },
    async put(k: string, v: string) { store.set(k, v); },
    async delete(k: string) { store.delete(k); },
    async list() { return { keys: [...store.keys()].map(name => ({ name })), list_complete: true, cursor: "" }; },
  } as unknown as KVNamespace;
}

let db: SqliteDb;
let env: Env;
let recording = false;
const writes: string[] = [];

async function send(method: string, url: string, body?: unknown): Promise<Response> {
  const path = url.startsWith("/api/") ? url : API + url;
  return admin.request(path, { method, headers: { "content-type": "application/json", Accept: "application/json" },
    ...(body === undefined ? {} : { body: typeof body === "string" ? body : JSON.stringify(body) }) }, env);
}
async function call<T = Id>(method: string, url: string, body?: unknown, status = 200): Promise<T> {
  const res = await send(method, url, body);
  const text = await res.text();
  expect(res.status, `${method} ${url} ${text.slice(0, 600)}`).toBe(status);
  return JSON.parse(text) as T;
}
const engine = async (funnel: string) => (await call<{ dyn_engine: boolean }>("GET", `/funnels/${funnel}/engine`)).dyn_engine;
const compare = (funnel: string) =>
  call<{ token: string; cards: { section_public_id: string }[] }>("GET", `/dyn/looks-move/${funnel}/compare`);
const move = async (funnel: string, body?: unknown) => {
  recording = true;
  try { return await send("POST", `/dyn/looks-move/${funnel}`, body); } finally { recording = false; }
};
const funnelRows = () => db.prepare("SELECT * FROM leadgen_funnels ORDER BY id").all() as Record<string, unknown>[];
const sectionRows = () => db.prepare("SELECT * FROM leadgen_sections ORDER BY id").all();

async function quoteWith(name: string, screens: string[]) {
  const quote = await call<Quote>("POST", "/quotes", { quote_name: name, activity: "quote_funnel", verticals: ["life"] }, 201);
  const funnel = quote.funnels[0]!;
  await markOlderEngine(db, funnel.public_id); // only an older funnel can be moved; a new one is born on the newer engine
  const sections: string[] = [];
  for (const screen of screens) {
    sections.push((await call("POST", "/sections", { section_name: `${name} ${screen}`, headline_text: screen,
      activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
      content_json: { components: [next] } }, 201)).public_id);
  }
  await call("PUT", `/variants/${funnel.variants[0]!.public_id}`, {
    pages: sections.map(section => ({ slots: [{ kind: "fixed", section_id: section }] })),
  });
  return { funnel: funnel.public_id, sections };
}

async function savedTheme(name: string, dyn?: Record<string, unknown>): Promise<string> {
  const id = (await call<{ item: { id: string } }>("POST", "/themes", { name,
    roles: { brand_primary: "#1B3A5C", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 15 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" } }, 201)).item.id;
  if (dyn) await call("PATCH", `/themes/${id}`, { dyn });
  return id;
}

const sqliteHooks = () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-01T09:00:00Z"));
    db = createDb();
    env = { ...sqliteEnv(db), CACHE: memoryKv() } as Env;
    const inner = env.DB;
    writes.length = 0;
    env.DB = {
      prepare(sql: string) {
        if (recording && !/^\s*(SELECT|WITH)\b/i.test(sql)) writes.push(sql);
        return inner.prepare(sql);
      },
      batch: (statements: D1PreparedStatement[]) => inner.batch(statements),
    } as unknown as D1Database;
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Unexpected external request"));
  });
  afterEach(() => {
    try { expect(fetch).not.toHaveBeenCalled(); } finally { vi.restoreAllMocks(); vi.useRealTimers(); db.close(); }
  });
};

// ---- cases ---------------------------------------------------------------------------------------------------------

describe.skipIf(!hasSqlite)("S9 §5 move case 1 · no look save switches an older-engine funnel's engine", () => {
  sqliteHooks();
  it("decideEngine and funnelRunsDynEngine keep their answer after theme, funnel and part look saves (+ planted looks reader)", async () => {
    expect(lookDrift(decideEngine)).toEqual([]);
    // Planted: a decision that also reads looks is caught by the same checker.
    const planted: Decide = input => carriesLooks(input.config) ? "dyn" : decideEngine(input);
    expect(lookDrift(planted).length).toBe(Object.keys(olderEngineInputs()).length * SAVES.length);

    const { funnel, sections } = await quoteWith("Older engine", ["Intro", "Details"]);
    const theme = await savedTheme("Older engine theme");
    await call("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: theme } });
    expect(await engine(funnel)).toBe(false);
    const themeRecord = await call<{ item: unknown }>("GET", `/themes/${theme}`);
    for (const save of SAVES) {
      const plans = [
        planLookSave({ scope: "theme", targetId: theme, current: themeRecord.item, rows: [], ...save }),
        planLookSave({ scope: "funnel", targetId: funnel, current: { theme: { theme_id: theme }, frame: {} }, rows: [], ...save }),
      ];
      for (const plan of plans) {
        for (const request of lookSaveRequests(plan)) {
          const res = await send(request.method, request.url, request.body);
          expect(res.status, `${request.method} ${request.url} ${await res.clone().text()}`).toBeLessThan(300);
        }
        expect(await engine(funnel), `${save.role}`).toBe(false);
      }
    }
    // A part save is planned too (draw-api §4 part form: current = { section, nodePath }) but, like every look, never
    // reaches the engine input. A headline part, so the headline save is one this part draws.
    const headlineSection = await call<Record<string, unknown>>("POST", "/sections", { section_name: "Older engine headline",
      headline_text: "Headline", activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
      content_json: { components: [{ type: "QuestionHeadline", question_id: "headline", props: { text: "Pick one" } }, next] } }, 201);
    expect(planLookSave({ scope: "part", targetId: String(headlineSection.public_id),
      current: { section: headlineSection, nodePath: [0] }, rows: [], ...SAVES[0]! })).toBeTruthy();
    expect(readEngineMarker(JSON.parse(String(funnelRows().find(row => row.public_id === funnel)!.theme_json)))).toBe(false);
  });
});

describe.skipIf(!hasSqlite)("S9 §5 move case 2 · move without a token is refused", () => {
  sqliteHooks();
  it("answers 400 for a missing token and writes nothing", async () => {
    const { funnel } = await quoteWith("No token", ["Intro"]);
    const before = funnelRows();
    for (const body of [undefined, {}, { token: "" }]) {
      expect((await move(funnel, body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(writes).toEqual([]);
    expect(funnelRows()).toEqual(before);
    expect(await engine(funnel)).toBe(false);
  });
});

describe.skipIf(!hasSqlite)("S9 §5 move case 3 · a stale compare token is refused", () => {
  sqliteHooks();
  it("answers 409 with the plain message when a section changed after compare, then moves on a fresh compare", async () => {
    // The token is order-independent and changes with any revision or the version id.
    const sections = [{ id: "lgs_a", revision: '"s-1"' }, { id: "lgs_b", revision: '"s-2"' }];
    const token = compareToken({ versionId: "v1", sections });
    expect(compareToken({ versionId: "v1", sections: [...sections].reverse() })).toBe(token);
    expect(compareToken({ versionId: "v1", sections: [sections[0]!, { id: "lgs_b", revision: '"s-3"' }] })).not.toBe(token);
    expect(compareToken({ versionId: "v2", sections })).not.toBe(token);

    const fixture = await quoteWith("Stale", ["Intro", "Details"]);
    const first = await compare(fixture.funnel);
    db.prepare("UPDATE leadgen_sections SET headline_text = ? WHERE public_id = ?").run("Details changed", fixture.sections[1]);
    const before = funnelRows();
    const stale = await move(fixture.funnel, { token: first.token });
    expect(stale.status).toBe(409);
    expect(await stale.text()).toContain(STALE);
    expect(writes).toEqual([]);
    expect(funnelRows()).toEqual(before);

    const fresh = await compare(fixture.funnel);
    expect(fresh.token).not.toBe(first.token);
    expect((await move(fixture.funnel, { token: fresh.token })).status).toBe(200);
  });
});

describe.skipIf(!hasSqlite)("S9 §5 move case 4 · a confirmed move writes one marker on that funnel only", () => {
  sqliteHooks();
  it("writes theme_json.engine = \"dyn\" once and leaves every other funnel's engine answer and row unchanged", async () => {
    const moved = await quoteWith("Moved", ["Intro", "Details"]);
    const otherClassic = await quoteWith("Other classic", ["Intro"]);
    const otherDyn = await quoteWith("Other newer", ["Intro"]);
    // Newer-engine through the one allowed path (a save that switches the engine is refused by S2's engine guard).
    expect((await move(otherDyn.funnel, { token: (await compare(otherDyn.funnel)).token })).status).toBe(200);
    writes.length = 0; // that setup move is not the write under test
    const others = [otherClassic.funnel, otherDyn.funnel];
    const answersBefore = await Promise.all(others.map(engine));
    expect(answersBefore).toEqual([false, true]);
    expect(await engine(moved.funnel)).toBe(false);
    const rowsBefore = funnelRows();
    const sectionsBefore = sectionRows();
    const ownBefore = rowsBefore.find(row => row.public_id === moved.funnel)!;
    expect(readEngineMarker(ownBefore.theme_json === null ? null : JSON.parse(String(ownBefore.theme_json)))).toBe(false);

    const res = await move(moved.funnel, { token: (await compare(moved.funnel)).token });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ engine: "dyn" });
    expect(writes.length, writes.join("\n")).toBe(1);
    expect(writes[0]).toMatch(/leadgen_funnels/);

    const rowsAfter = funnelRows();
    const ownAfter = rowsAfter.find(row => row.public_id === moved.funnel)!;
    const themeBefore = ownBefore.theme_json === null ? {} : JSON.parse(String(ownBefore.theme_json));
    expect(JSON.parse(String(ownAfter.theme_json))).toEqual({ ...themeBefore, engine: "dyn" });
    expect(readEngineMarker(JSON.parse(String(ownAfter.theme_json)))).toBe(true);
    expect({ ...ownAfter, theme_json: null, updated_at: null }).toEqual({ ...ownBefore, theme_json: null, updated_at: null });
    expect(rowsAfter.filter(row => row.public_id !== moved.funnel)).toEqual(rowsBefore.filter(row => row.public_id !== moved.funnel));
    expect(sectionRows()).toEqual(sectionsBefore);
    expect(await Promise.all(others.map(engine))).toEqual(answersBefore);
    expect(await engine(moved.funnel)).toBe(true);
    expect(decideEngine({ config: config([{ components: [next] }]), marker: true })).toBe("dyn");
  });
});

describe.skipIf(!hasSqlite)("S9 §5 move case 5 · compare lists every served card", () => {
  sqliteHooks();
  it("returns one card per served section of the funnel and no unplaced section, through the registered lane", async () => {
    const registered = dynAdminRoutes().map(route => `${route.method} ${route.path.replace(/^\//, "")}`);
    for (const route of looksMoveRoutes) expect(registered).toContain(`${route.method} ${route.path.replace(/^\//, "")}`);
    expect(looksMoveRoutes.map(route => `${route.method} ${route.path.replace(/^\//, "")}`).sort())
      .toEqual(["GET looks-move/:funnelId/compare", "POST looks-move/:funnelId"]);

    const fixture = await quoteWith("Compare", ["Intro", "Details", "Finish"]);
    const unplaced = (await call("POST", "/sections", { section_name: "Compare unplaced", headline_text: "Unplaced",
      activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
      content_json: { components: [next] } }, 201)).public_id;
    const before = funnelRows();
    const result = await compare(fixture.funnel);
    expect(typeof result.token).toBe("string");
    expect(result.token.length).toBeGreaterThan(0);
    expect(result.cards.length).toBe(fixture.sections.length);
    expect(result.cards.map(card => card.section_public_id).sort()).toEqual([...fixture.sections].sort());
    expect(result.cards.map(card => card.section_public_id)).not.toContain(unplaced);
    expect(funnelRows()).toEqual(before);
  });
});

describe("S9 §5 move case 6 · marker absent → today's answer", () => {
  it("decideEngine with no marker or marker false equals usesDynamic for several configs", () => {
    const dynType = dynComponents()[0]?.type;
    const themeGroup = dynThemeGroups().find(group => !group.editorOnly)?.key;
    expect(dynType).toBeTruthy();
    expect(themeGroup).toBeTruthy();
    const editorOnly = dynThemeGroups().find(group => group.editorOnly)?.key;
    const cases: [string, LeadgenPublicConfig, Record<string, unknown> | null][] = [
      ["no sections", config([]), null],
      ["classic parts", config([{ components: [next] }]), null],
      ["newer part", config([{ components: [next, { type: dynType, question_id: "newer" }] }]), null],
      ["section dyn field", config([{ components: [next], dyn: { any: 1 } }]), null],
      ["pop-up section", config([{ components: [next], display_mode: "popup" }]), null],
      ["continue timing", config([{ components: [next], continue_timing: { delay_ms: 500 } }]), null],
      ["saved theme dyn group", config([{ components: [next] }]), { [themeGroup!]: {} }],
      ...(editorOnly ? [["editor-only theme group", config([{ components: [next] }]), { [editorOnly]: {} }] as [string, LeadgenPublicConfig, Record<string, unknown>]] : []),
    ];
    const answers = new Set<string>();
    for (const [name, cfg, themeDyn] of cases) {
      const today = usesDynamic(cfg, themeDyn) ? "dyn" : "classic";
      answers.add(today);
      expect(decideEngine({ config: cfg, themeDyn }), `${name} (no marker)`).toBe(today);
      expect(decideEngine({ config: cfg, themeDyn, marker: false }), `${name} (marker false)`).toBe(today);
    }
    expect([...answers].sort()).toEqual(["classic", "dyn"]);
  });
});
