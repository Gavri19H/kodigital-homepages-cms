// Slice S2-3.6b: the theme look panel (CONTRACT §8 F1; draw-api v1 §4, §10 CR-S9-7 / CR-S6-1). Owner: "the sections
// are, in the CMS logic, a designless card, and the theme define the design language".
// Driven by EXECUTING the served panel script (lookPanelScript, appended to themeScreenClientScript) in a node:vm
// context with a small fake DOM, whose fetch goes to the REAL admin router over a real node:sqlite D1 and an in-memory
// KV: the plan route reads the stored records, and the saves land through the real theme / funnel handlers.
// Checked: the element kinds listed are the roles with elements; tabs, hidden keys and declared states; a preset chip
// sends its option's keys; reset sends null; Save on the Themes page PATCHes the saved theme's looks only; Save in the
// quote editor PUTs the funnel's own looks only (saved theme untouched, other stored looks kept); an older-engine funnel
// shows one sentence and edits nothing; the plan route validates its input and writes nothing.
// describe("planted"): a panel whose quote-editor Save PATCHes the saved theme → the quote-editor check goes red.
import { isDeepStrictEqual } from "node:util";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

import admin from "../src/admin/router";
import { lookPanelKinds, lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { LOOK_PANEL_OLDER_ENGINE_TEXT, lookPanelScript, registerLookPanelMount } from "../src/admin/leadgen/look-panel/panel";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { LOOK_SHAPE, ROLES, lookKeyOffered } from "../src/public/leadgen/look/index";
import type { Env } from "../src/env";
import { createDb, env as sqliteEnv, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateLook } from "../src/public/leadgen/look/index";
import { adminCall, b3Setup } from "./helpers/dyn-look-b3";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";

const API = "/api/admin/leadgen";
const ANSWERS = '[data-insp-entry="part-defaults"] [data-insp-tab="Answers"]';
// Captured before any mount is registered (the mount test registers one).
const SCRIPT = lookPanelScript();

// ---------------------------------------------------------------------------------------------------------------------
// A small fake DOM: what the panel and the shell use, nothing more.
class Node {
  attrs = new Map<string, string>();
  children: Node[] = [];
  parentNode: Node | null = null;
  listeners: Record<string, Array<(ev: unknown) => void>> = {};
  textContent = "";
  value = "";
  hidden = false;
  disabled = false;
  constructor(public tagName: string, public ownerDocument: unknown) {}
  get firstChild(): Node | null { return this.children[0] ?? null; }
  appendChild(child: Node): Node { return this.insertBefore(child, null); }
  insertBefore(child: Node, ref: Node | null): Node {
    child.parentNode?.removeChild(child);
    const at = ref === null ? this.children.length : this.children.indexOf(ref);
    this.children.splice(at < 0 ? this.children.length : at, 0, child);
    child.parentNode = this;
    return child;
  }
  removeChild(child: Node): Node {
    this.children = this.children.filter(c => c !== child);
    child.parentNode = null;
    return child;
  }
  setAttribute(name: string, value: string) { this.attrs.set(name, String(value)); }
  getAttribute(name: string) { return this.attrs.get(name) ?? null; }
  hasAttribute(name: string) { return this.attrs.has(name); }
  addEventListener(type: string, fn: (ev: unknown) => void) { (this.listeners[type] ??= []).push(fn); }
  fire(type: string) { for (const fn of this.listeners[type] ?? []) fn({ type, target: this }); }
}
function walk(node: Node, out: Node[] = []): Node[] {
  out.push(node);
  for (const child of node.children) walk(child, out);
  return out;
}
const having = (root: Node, name: string, value?: string) =>
  walk(root).filter(n => n.hasAttribute(name) && (value === undefined || n.getAttribute(name) === value));
function one(root: Node, name: string, value?: string): Node {
  const found = having(root, name, value);
  if (found.length !== 1) throw new Error(`expected one [${name}${value === undefined ? "" : `="${value}"`}], found ${found.length}`);
  return found[0]!;
}
function fakeDocument() {
  const doc = {
    section: null as unknown as Node,
    createElement: (tag: string) => new Node(tag.toUpperCase(), doc),
    querySelector: (selector: string) => selector === ANSWERS ? doc.section : null,
  };
  doc.section = new Node("SECTION", doc);
  return doc;
}

// ---------------------------------------------------------------------------------------------------------------------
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
const req = (method: string, body?: unknown): RequestInit => ({
  method, headers: { "content-type": "application/json", Accept: "application/json" },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }),
});
async function json<T>(res: Response, label: string): Promise<T> {
  const text = await res.text();
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status} ${text}`);
  return JSON.parse(text) as T;
}

interface Fixture { sdb: SqliteDb; env: Env; funnel: string; themeId: string }
async function setup(o: { newer: boolean; funnelLooks?: unknown; themeLooks?: unknown }): Promise<Fixture> {
  const sdb = createDb();
  const env = { ...sqliteEnv(sdb), CACHE: memoryKv() } as Env;
  const quote = await json<{ funnels: { public_id: string }[] }>(await admin.request(`${API}/quotes`,
    req("POST", { quote_name: "Panel", activity: "quote_funnel", verticals: ["auto"], funnel_name: "Auto" }), env), "create quote");
  const funnel = quote.funnels[0]!.public_id;
  const theme = await json<{ item: { id: string } }>(await admin.request(`${API}/themes`, req("POST", {
    name: "Theme A",
    roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
    typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
    controls: { field_height: "large", button_size: "l", corners: "rounded" },
  }), env), "create theme");
  await json(await admin.request(`${API}/funnels/${funnel}/theme`, req("PUT", { theme_json: { theme_id: theme.item.id } }), env), "apply theme");
  if (o.newer) await markNewerEngine(sdb, funnel);
  if (o.themeLooks) await json(await admin.request(`${API}/themes/${theme.item.id}`, req("PATCH", { looks: o.themeLooks }), env), "theme looks");
  if (o.funnelLooks) await json(await admin.request(`${API}/funnels/${funnel}/theme`, req("PUT", { looks: o.funnelLooks }), env), "funnel looks");
  return { sdb, env, funnel, themeId: theme.item.id };
}
const savedTheme = async (f: Fixture) =>
  (await json<{ item: Record<string, unknown> }>(await admin.request(`${API}/themes/${f.themeId}`, req("GET"), f.env), "read theme")).item;
const storedFunnelTheme = (f: Fixture) => JSON.parse(String((f.sdb.prepare(
  "SELECT theme_json FROM leadgen_funnels WHERE public_id = ?").get(f.funnel) as { theme_json: string }).theme_json));
const plan = (f: Fixture, body: unknown) => admin.request(`${API}/looks/plan`, req("POST", body), f.env);

type Call = { url: string; method: string; body: unknown };
interface Panel { root: Node; calls: Call[]; settle(): Promise<void>; kind(role: string): Node; writes(): Call[] }

/** Runs the panel script on the Themes page (scope theme) or in the quote editor (scope funnel). */
async function bootPanel(f: Fixture, page: "themes" | "editor", script = SCRIPT): Promise<Panel> {
  const document = fakeDocument();
  const calls: Call[] = [];
  const pending: Promise<unknown>[] = [];
  const inspector = {
    populate() {}, openView() {},
    funnelContext: () => Promise.resolve({ public_id: f.funnel, theme_json: { theme_id: f.themeId } }),
  };
  const window: Record<string, unknown> = { __LG_INSPECTOR__: inspector, ...(page === "themes" && { __LG_THEME_FUNNELS__: [f.funnel] }) };
  const fetch = (url: string, init?: RequestInit) => {
    calls.push({ url, method: (init?.method ?? "GET").toUpperCase(), body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    const p = Promise.resolve(admin.request(`http://localhost${url}`, init, f.env));
    pending.push(p);
    return p;
  };
  runInNewContext(script, { window, document, fetch, console, JSON, Object, Array, String, Number, Promise, isFinite, parseFloat });
  const settle = async () => {
    for (let i = 0; i < 30; i++) {
      await Promise.allSettled(pending.slice());
      await new Promise(r => setTimeout(r, 0));
    }
  };
  (inspector.populate as (entry: string, record: unknown, target: unknown) => void)(
    "part-defaults", page === "themes" ? await savedTheme(f) : { theme_id: f.themeId }, { owner: "theme" });
  await settle();
  const root = document.section;
  return {
    root, calls, settle,
    kind: role => one(root, "data-look-kind", role),
    writes: () => calls.filter(c => c.method !== "GET" && !c.url.endsWith("/looks/plan")),
  };
}
async function openKind(p: Panel, role: string): Promise<Node> {
  one(p.root, "data-look-kind-toggle", role).fire("click");
  await p.settle();
  return p.kind(role);
}
function numberInput(kind: Node, key: string): Node {
  const row = one(kind, "data-look-key", key);
  return walk(one(row, "data-look-input")).find(n => n.tagName === "INPUT")!;
}
async function save(p: Panel, kind: Node): Promise<void> {
  one(kind, "data-look-save").fire("click");
  await p.settle();
}
const planBodies = (p: Panel) => p.calls.filter(c => c.url.endsWith("/looks/plan")).map(c => c.body as Record<string, unknown>);

const KINDS = ROLES.filter(def => def.elements.length > 0).map(def => def.id);

describe("look panel model", () => {
  it("lists the roles that have elements, in shape order; reserved roles are not listed", () => {
    expect(lookPanelKinds().map(k => k.role)).toEqual(KINDS);
    expect(KINDS.length).toBeGreaterThan(0);
    expect(lookPanelKinds().map(k => k.role)).not.toContain(ROLES.find(def => def.elements.length === 0)!.id);
  });

  it("tabs Box, Text, Size, Placement, States, Motion; keys from the shape groups; hidden keys and undeclared states left out", () => {
    for (const role of KINDS) {
      const model = lookPanelRole(role);
      expect(model.tabs.map(t => t.label)).toEqual(["Box", "Text", "Size", "Placement", "States", "Motion"]);
      for (const tab of model.tabs) {
        for (const { key } of tab.keys) {
          expect(key.split(".")[0]).toBe(tab.group);
          expect(lookKeyOffered(role, key), `${role} ${key}`).toBe(true);
        }
      }
      const tab = (group: string) => model.tabs.find(t => t.group === group)!.keys.map(k => k.key);
      // Keys the shape does not offer this role (not_on, e.g. text.weight on progress_label) are left out.
      const groupKeys = (group: string) => Object.keys(LOOK_SHAPE.values)
        .filter(k => k.startsWith(group + ".") && !k.startsWith("place.above_after.") && lookKeyOffered(role, k));
      for (const group of ["box", "text", "size"]) expect(tab(group)).toEqual(groupKeys(group));
      const after = KINDS.map(r => `place.above_after.${r}`).filter(k => lookKeyOffered(role, k));
      // In shape order, the place.above_after.<role> entry expanded where it stands (v2 adds place keys after it).
      expect(tab("place")).toEqual(Object.keys(LOOK_SHAPE.values).filter(k => k.startsWith("place."))
        .flatMap(k => k.startsWith("place.above_after.") ? after : lookKeyOffered(role, k) ? [k] : []));
      const declared = Object.keys(ROLES.find(def => def.id === role)!.states ?? {});
      expect(new Set(tab("state").map(k => k.split(".")[1]))).toEqual(new Set(declared));
      expect(tab("state")).toHaveLength(declared.flatMap(n => Object.keys(LOOK_SHAPE.states.values).map(v => `state.${n}.${v}`))
        .filter(k => lookKeyOffered(role, k)).length); // v2: a state value may be offered on some states only (only_on)
      // v2: a motion value is offered on some phases only (only_on_phase), and a v2 addition only once drawn (T3b).
      expect(tab("motion")).toHaveLength(LOOK_SHAPE.motion.phases.flatMap(p => Object.keys(LOOK_SHAPE.motion.values)
        .map(v => `motion.${p}.${v}`)).filter(k => lookKeyOffered(role, k)).length);
    }
    // place.above_after is not offered on page (shape not_on): hidden there, shown on answer_card and (CR-S4-8) answer_picture.
    const place = (role: string) => lookPanelRole(role).tabs.find(t => t.group === "place")!.keys.map(k => k.key);
    expect(place("page").some(k => k.startsWith("place.above_after."))).toBe(false);
    expect(place("answer_picture").some(k => k.startsWith("place.above_after."))).toBe(true);
    expect(place("answer_card")).toContain("place.above_after.headline");
    expect(lookPanelRole("answer_card").states).toEqual(["picked", "hover"]);
    expect(lookPanelRole("headline").tabs.find(t => t.group === "state")!.keys).toEqual([]);
    const control = (role: string, key: string) => lookPanelRole(role).tabs.flatMap(t => t.keys).find(k => k.key === key)!.control;
    expect(control("answer_card", "box.fill.colour")).toEqual({ kind: "colour", roles: LOOK_SHAPE.colour_roles });
    expect(control("headline", "text.size")).toMatchObject({ kind: "number", unit: "px", step: 0.5, text: false });
    expect(control("headline", "text.case")).toEqual({ kind: "select", options: ["none", "upper", "lower", "title"] });
    expect(control("answer_card", "size.width")).toMatchObject({ kind: "switch" });
  });
});

describe.skipIf(!hasSqlite)("look panel in the editor pages", () => {
  it("the host appends the panel script to both theme screen scripts", () => {
    expect(themeScreenClientScript("theme").endsWith(SCRIPT)).toBe(true);
    expect(themeScreenClientScript("funnel-theme").endsWith(SCRIPT)).toBe(true);
  });

  it("lists one element kind per role with elements, in shape order, between the two mounts", async () => {
    const f = await setup({ newer: true });
    const p = await bootPanel(f, "themes");
    expect(having(p.root, "data-look-kind").map(n => n.getAttribute("data-look-kind"))).toEqual(KINDS);
    expect(having(p.root, "data-look-kind-toggle").map(n => n.textContent)).toEqual(lookPanelKinds().map(k => k.label));
    const panel = one(p.root, "data-look-panel");
    const order = walk(panel).filter(n => n.hasAttribute("data-look-mount") || n.hasAttribute("data-look-kinds"))
      .map(n => n.getAttribute("data-look-mount") ?? "kinds");
    expect(order).toEqual(["theme-look-top", "kinds", "theme-look-end"]);
    expect(p.writes()).toEqual([]);
  });

  it("an opened kind draws its tabs; a closed tab is one line; only declared states are listed", async () => {
    const f = await setup({ newer: true, themeLooks: { answer_card: { "box.corners.all": 8, "box.fill.colour": "accent" } } });
    const p = await bootPanel(f, "themes");
    const card = await openKind(p, "answer_card");
    expect(having(card, "data-look-tab").map(n => n.getAttribute("data-look-tab"))).toEqual(["box", "text", "size", "place", "state", "motion"]);
    const box = one(card, "data-look-tab", "box");
    expect(one(box, "data-look-summary").textContent).toBe("Fill colour accent, Corners 8 px");
    expect(one(one(card, "data-look-tab", "text"), "data-look-summary").textContent).toBe("Nothing set");
    const states = having(one(card, "data-look-tab", "state"), "data-look-key").map(n => n.getAttribute("data-look-key")!);
    expect(new Set(states.map(k => k.split(".")[1]))).toEqual(new Set(["picked", "hover"]));
    expect(having(one(card, "data-look-tab", "place"), "data-look-key").some(n => n.getAttribute("data-look-key") === "place.above_after.headline")).toBe(true);
    const picture = await openKind(p, "answer_picture");
    expect(having(picture, "data-look-key").some(n => n.getAttribute("data-look-key")!.startsWith("place.above_after."))).toBe(true); // CR-S4-8
    expect(numberInput(card, "box.corners.all").value).toBe("8");
  });

  it("Themes page: a preset chip sends its option's keys; Save PATCHes the saved theme's looks only", async () => {
    const f = await setup({ newer: true });
    const before = await savedTheme(f);
    const funnelBefore = storedFunnelTheme(f);
    const p = await bootPanel(f, "themes");
    const card = await openKind(p, "answer_card");
    const corners = lookPanelRole("answer_card").tabs.find(t => t.group === "box")!.presets.find(pr => pr.label === "Corners")!;
    const rounded = corners.options.find(o => o.label === "Rounded")!;
    one(one(card, "data-look-preset", corners.control), "data-look-chip", "Rounded").fire("click");
    await save(p, card);
    const sent = planBodies(p).at(-2)!;
    expect(sent).toEqual({ scope: "theme", targetId: f.themeId, role: "answer_card", changes: rounded.values });
    expect(rounded.values).toEqual({ "box.corners.all": 8 });
    expect(p.writes()).toEqual([{ url: `${API}/themes/${f.themeId}`, method: "PATCH", body: { looks: { answer_card: { "box.corners.all": 8 } } } }]);
    expect(await savedTheme(f)).toEqual({ ...before, looks: { answer_card: { "box.corners.all": 8 } } });
    expect(storedFunnelTheme(f)).toEqual(funnelBefore);
    expect(one(card, "data-look-status").textContent).toBe("Saved.");
    expect(one(card, "data-look-chip", "Rounded").getAttribute("aria-pressed")).toBe("true");
  });

  it("Themes page: reset sends null and the key is removed; other stored looks stay", async () => {
    const f = await setup({ newer: true, themeLooks: { answer_card: { "box.corners.all": 8, "box.fill.colour": "accent" }, headline: { "text.size": 30 } } });
    const p = await bootPanel(f, "themes");
    const card = await openKind(p, "answer_card");
    one(one(card, "data-look-key", "box.corners.all"), "data-look-reset").fire("click");
    await save(p, card);
    expect(planBodies(p).at(-2)!["changes"]).toEqual({ "box.corners.all": null });
    expect(p.writes()).toEqual([{ url: `${API}/themes/${f.themeId}`, method: "PATCH", body: { looks: { answer_card: { "box.corners.all": null } } } }]);
    expect((await savedTheme(f))["looks"]).toEqual({ answer_card: { "box.fill.colour": "accent" }, headline: { "text.size": 30 } });
  });

  it("the monitor button edits the desktop value", async () => {
    const f = await setup({ newer: true });
    const p = await bootPanel(f, "themes");
    const card = await openKind(p, "answer_card");
    const row = one(card, "data-look-key", "box.corners.all");
    one(row, "data-look-desktop").fire("click");
    expect(row.getAttribute("data-look-editing")).toBe("box.corners.all@desktop");
    const input = numberInput(card, "box.corners.all");
    input.value = "16";
    input.fire("change");
    await save(p, card);
    expect((await savedTheme(f))["looks"]).toEqual({ answer_card: { "box.corners.all@desktop": 16 } });
  });
});

/** The quote-editor check (also run on the planted panel): Save PUTs the funnel's own looks only — the saved theme is
 *  untouched and the funnel's other stored looks are kept. Returns what is wrong, in words ([] = all held). */
async function quoteEditorProblems(script: string): Promise<string[]> {
  const f = await setup({ newer: true, funnelLooks: { headline: { "text.size": 30 } }, themeLooks: { answer_card: { "box.fill.colour": "accent" } } });
  const themeBefore = await savedTheme(f);
  const p = await bootPanel(f, "editor", script);
  const card = await openKind(p, "answer_card");
  const problems: string[] = [];
  // Values shown at funnel scope: the saved theme's value comes through.
  if (one(one(card, "data-look-tab", "box"), "data-look-summary").textContent !== "Fill colour accent") problems.push("the saved theme's value is not shown");
  const input = numberInput(card, "box.corners.all");
  input.value = "12";
  input.fire("change");
  await save(p, card);
  const writes = p.writes();
  if (writes.some(w => w.url.startsWith(`${API}/themes`))) problems.push("the quote editor wrote the saved theme");
  if (!isDeepStrictEqual(planBodies(p).at(-2), { scope: "funnel", targetId: f.funnel, role: "answer_card", changes: { "box.corners.all": 12 } })) {
    problems.push("the save was not planned at funnel scope");
  }
  if (!isDeepStrictEqual(writes, [{ url: `${API}/funnels/${f.funnel}/theme`, method: "PUT", body: { looks: { answer_card: { "box.corners.all": 12 } } } }])) {
    problems.push(`the writes are not exactly the funnel's own looks: ${JSON.stringify(writes)}`);
  }
  if (!isDeepStrictEqual(await savedTheme(f), themeBefore)) problems.push("the saved theme changed");
  if (!isDeepStrictEqual(storedFunnelTheme(f), { theme_id: f.themeId, engine: "dyn",
    looks: { headline: { "text.size": 30 }, answer_card: { "box.corners.all": 12 } } })) {
    problems.push(`the funnel's stored theme is not its looks merged: ${JSON.stringify(storedFunnelTheme(f))}`);
  }
  return problems;
}

describe.skipIf(!hasSqlite)("look panel in the quote editor", () => {
  it("Save PUTs the funnel's own looks only; the saved theme is untouched; other stored looks are kept", async () => {
    expect(await quoteEditorProblems(SCRIPT)).toEqual([]);
  });

  it("an older-engine funnel shows one plain sentence and nothing to edit; the route refuses its changes", async () => {
    const f = await setup({ newer: false });
    const themeBefore = await savedTheme(f);
    const funnelBefore = storedFunnelTheme(f);
    const p = await bootPanel(f, "editor");
    const message = one(p.root, "data-look-message");
    expect(message.hidden).toBe(false);
    expect(message.textContent).toBe(LOOK_PANEL_OLDER_ENGINE_TEXT);
    expect(having(p.root, "data-look-kind")).toEqual([]);
    expect(having(p.root, "data-look-mount").length).toBe(2);
    const refused = await plan(f, { scope: "funnel", targetId: f.funnel, role: "answer_card", changes: { "box.corners.all": 4 } });
    expect(refused.status).toBe(409);
    expect(p.writes()).toEqual([]);
    expect(await savedTheme(f)).toEqual(themeBefore);
    expect(storedFunnelTheme(f)).toEqual(funnelBefore);
  });
});

describe.skipIf(!hasSqlite)("plan route", () => {
  it("validates at the boundary (400), answers 404 for a missing target, and writes nothing", async () => {
    const f = await setup({ newer: true });
    const themeBefore = await savedTheme(f);
    const funnelBefore = storedFunnelTheme(f);
    const status = async (body: unknown) => (await plan(f, body)).status;
    expect(await status({ scope: "part", targetId: f.funnel })).toBe(400);
    expect(await status({ scope: "theme" })).toBe(400);
    expect(await status({ scope: "theme", targetId: f.themeId, role: "no_such_role" })).toBe(400);
    expect(await status({ scope: "theme", targetId: f.themeId, role: "answer_card", changes: { "box.nope": 1 } })).toBe(400);
    expect(await status({ scope: "theme", targetId: f.themeId, role: "page", changes: { "place.above_after.headline": 4 } })).toBe(400);
    expect(await status({ scope: "theme", targetId: f.themeId, changes: { "box.corners.all": 4 } })).toBe(400);
    expect(await status({ scope: "theme", targetId: f.themeId, role: "answer_card", changes: { "box.corners.all": "big" } })).toBe(400);
    expect(await status({ scope: "theme", targetId: "no-such-theme" })).toBe(404);
    expect(await status({ scope: "funnel", targetId: "lgf_00000000000000000000000000" })).toBe(404);
    const ok = await json<Record<string, unknown>>(await plan(f, { scope: "funnel", targetId: f.funnel, role: "answer_card",
      changes: { "box.corners.all": 4 } }), "plan");
    expect(ok).toMatchObject({ scope: "funnel", targetId: f.funnel, engine: "dyn", role: "answer_card",
      requests: [{ method: "PUT", url: `${API}/funnels/${f.funnel}/theme`, body: { looks: { answer_card: { "box.corners.all": 4 } } } }] });
    expect(Object.keys(ok).sort()).toEqual(["engine", "model", "requests", "role", "scope", "sources", "targetId", "values"]);
    expect(await savedTheme(f)).toEqual(themeBefore);
    expect(storedFunnelTheme(f)).toEqual(funnelBefore);
  });
});

describe("panel shell API (CR-S6-1)", () => {
  it("lookTabs draws a role from given values with grey values, reports each edit, and edits the desktop twin", () => {
    const doc = fakeDocument();
    const host = doc.createElement("div");
    const changes: [string, unknown][] = [];
    lookTabs(host, { role: "answer_card", model: lookPanelRole("answer_card"), values: { "text.size": 18 },
      grey: { "box.corners.all": 8 }, onChange: (key, value) => { changes.push([key, value]); } });
    const row = one(host, "data-look-key", "box.corners.all");
    const input = walk(row).find(n => n.tagName === "INPUT")!;
    expect(input.getAttribute("placeholder")).toBe("8 px");
    input.value = "10";
    input.fire("change");
    one(row, "data-look-desktop").fire("click");
    const desktop = walk(one(host, "data-look-key", "box.corners.all")).find(n => n.tagName === "INPUT")!;
    desktop.value = "12";
    desktop.fire("change");
    expect(changes).toEqual([["box.corners.all", 10], ["box.corners.all@desktop", 12]]);
    expect(one(one(host, "data-look-tab", "box"), "data-look-summary").textContent).toBe("Corners 10 px, Corners on desktop 12 px");
    expect(one(one(host, "data-look-tab", "text"), "data-look-summary").textContent).toBe("Text size 18 px");
  });
});

describe.skipIf(!hasSqlite)("mounts (CR-S9-7)", () => {
  it("a registered mount script runs in its box with the panel's scope", async () => {
    registerLookPanelMount({ mount: "theme-look-top", key: "test-top", script: "box.setAttribute('data-test-ran', ctx.scope + ' ' + ctx.engine);" });
    const f = await setup({ newer: false });
    const p = await bootPanel(f, "editor", lookPanelScript());
    expect(one(p.root, "data-look-mount", "theme-look-top").getAttribute("data-test-ran")).toBe("funnel classic");
  });
});

describe.skipIf(!hasSqlite)("planted", () => {
  it("a panel whose quote-editor Save PATCHes the saved theme → the quote-editor check is red", async () => {
    const from = "start('funnel', row.public_id)";
    expect(SCRIPT).toContain(from);
    const planted = SCRIPT.replace(from, "start('theme', row.theme_json.theme_id)");
    expect(await quoteEditorProblems(planted)).toContain("the quote editor wrote the saved theme");
  });
});

// R-i (S2 spec-fix1d; CONTRACT §6 rule 2 "Each value is stored once."): the panel offers an element kind only if every
// old control writing that kind's values is mapped ("look"), or is a "behaviour" row of a file R-b probes (I5's
// G1_FILES, read from dyn-look-i5-parity.test.ts), or is hidden in the funnel's editor screens while a look for that
// kind is stored at the funnel's scope. Rows: every row of every look/map/*.json (read at run time) whose role is the
// kind, plus the empty-role rows of the named table (KIND_TABLE). Hidden: the quote editor (theme screens) and the Section Studio opened from that quote (part entries), as the
// admin router serves them for a newer-engine funnel whose theme_json stores a look for every offered kind; a control
// is shown when a node with its id is not hidden below its entry and tab (screen and tab switching are not hiding).
const MAP_DIR = fileURLToPath(new URL("../src/public/leadgen/look/map/", import.meta.url));
type ReadRow = { control: string; kind: string; role: string; file: string };
const MAP_READ: ReadRow[] = readdirSync(MAP_DIR).filter(f => f.endsWith(".json") && !f.startsWith("_")).sort().flatMap(f =>
  (JSON.parse(readFileSync(MAP_DIR + f, "utf8")) as Omit<ReadRow, "file">[]).map(r => ({ ...r, file: f.slice(0, -5) })));
const R_B_FILES = JSON.parse(/const G1_FILES = (\[[^\]]*\])/.exec(readFileSync(fileURLToPath(
  new URL("./dyn-look-i5-parity.test.ts", import.meta.url)), "utf8"))![1]!) as string[];
// The named table (spec-fix1d R-i, S2-D3 stop-contradiction 23:18Z): map files whose rows write a kind's values while
// their role field is empty (the role field never names page or header_row). Only empty-role rows are added; it is
// checked against the map files at run time: a missing file, or an entry that matches no empty-role row, fails.
// A role name that is no element kind (no ROLES entry) is linked the same way (lead, 23:30Z): to the kind whose values its
// rows write, or to null with the reason it draws on no offered kind. Every such row must be linked: an unlinked one fails.
const KIND_TABLE: { file?: string; role?: string; control?: RegExp; kind: string | null; why?: string }[] = [
  { file: "theme-header", kind: "header_row" },
  { file: "theme-fonts", kind: "headline" },
  { file: "part-text", kind: "headline" },
  // The page background group's own rows (not its content-area or back-button sub-groups).
  { file: "theme-frame", control: /^theme-frame\/background\/[^/]+$/, kind: "page" },
  { role: "frame_background", control: /^theme-frame\/background\/(colour|style)$/, kind: "page" },
  { role: "frame_background", control: /\/content-area\/width-on-desktop$/, kind: "column" },
  { role: "answer_tick", kind: "answer_card", why: "the tick is drawn on the answer card (its picked state)" },
  { role: "back_button", kind: null, why: "the back button is no offered kind's element" },
  { role: "answer_list", kind: null, why: "the answer list's layout (per row, width, gap, list height, entrance) is no offered kind's element" },
];
const tableRows = (e: (typeof KIND_TABLE)[number]) => MAP_READ.filter(r => (e.role !== undefined ? r.role === e.role : r.file === e.file
  && r.role === "") && (!e.control || e.control.test(r.control)));
/** A kind's rows: those whose role is the kind, plus the empty-role rows the table links to it. */
const rowsOf = (role: string) => [...MAP_READ.filter(r => r.role === role), ...KIND_TABLE.filter(e => e.kind === role).flatMap(tableRows)];

/** One look value per kind that the funnel scope accepts (the first offered key that takes one of a few plain values). */
function oneLook(role: string): Record<string, unknown> {
  for (const { key } of lookPanelRole(role).tabs.flatMap(t => t.keys)) {
    for (const v of [4, 1, 0, "accent", "upper", true]) if (!validateLook({ [role]: { [key]: v } }, "funnel").length) return { [key]: v };
  }
  throw new Error(`no funnel-scope look value for ${role}`);
}
function shownIn(doc: MiniDocument, control: string): boolean {
  return doc.querySelectorAll(`[data-insp-control="${control}"]`).some(node => {
    for (let n: MiniNode | null = node; n && !n.hasAttribute("data-insp-entry") && !n.hasAttribute("data-insp-tab"); n = n.parentNode) {
      if (n.hasAttribute("hidden")) return false;
    }
    return true;
  });
}
let editorDrawn: Promise<MiniDocument[]> | undefined;
/** The funnel's editor pages, drawn after a look for every offered kind is stored in its theme_json. */
function drawEditor(): Promise<MiniDocument[]> {
  return editorDrawn ??= (async () => {
    const h = await b3Setup();
    h.reset();
    const looks = Object.fromEntries(lookPanelKinds().map(k => [k.role, oneLook(k.role)]));
    const put = await adminCall(h.env, "PUT", `/funnels/${encodeURIComponent(String(h.a.public_id))}/theme`, { looks });
    if (put.status !== 200) throw new Error(`storing the looks: HTTP ${put.status} ${put.text}`);
    expect(h.themeJson(h.a)?.["looks"]).toEqual(looks);
    const draw = async (path: string) => {
      const res = await admin.request(path, {}, h.env);
      if (res.status !== 200) throw new Error(`GET ${path} → ${res.status}`);
      return miniDocument(await res.text());
    };
    const quote = await draw(`/admin/leadgen/quotes/${Number(h.a.quote_id)}/edit`);
    expect(quote.getElementById("lg-quote-editor")?.getAttribute("data-funnel-public-id")).toBe(String(h.a.public_id));
    const section = h.db.prepare("SELECT public_id FROM leadgen_sections ORDER BY id LIMIT 1").get() as { public_id: string };
    return [quote, await draw(`/admin/leadgen/sections/${section.public_id}/edit?quote_id=${Number(h.a.quote_id)}`)];
  })();
}
/** A kind's rows by class, and the controls of the other rows that stay shown. */
function kindReport(role: string, rows: ReadRow[], docs: MiniDocument[]) {
  const look = rows.filter(r => r.kind === "look");
  const behaviour = rows.filter(r => r.kind === "behaviour" && R_B_FILES.includes(r.file));
  const other = rows.filter(r => !look.includes(r) && !behaviour.includes(r));
  const drawn = other.filter(r => docs.some(d => d.querySelectorAll(`[data-insp-control="${r.control}"]`).length));
  const failing = other.filter(r => docs.some(d => shownIn(d, r.control))).map(r => r.control);
  return { line: `[R-i] ${role}: rows=${rows.length} look=${look.length} behaviour(R-b)=${behaviour.length} unmapped=${other.length} `
    + `(drawn ${drawn.length}) failing=${failing.length}: ${failing.join(" ")}`, failing };
}

describe.skipIf(!hasSqlite)("kinds × mapping (R-i)", () => {
  it("the class: the offered kinds and the map rows read at run time", () => {
    const rows = KINDS.flatMap(rowsOf);
    console.log(`[R-i] kinds=${KINDS.length} map rows=${MAP_READ.length} rows of offered kinds=${rows.length} R-b files=${R_B_FILES.join(",")}`);
    expect(R_B_FILES.length).toBeGreaterThan(0);
    const files = new Set(readdirSync(MAP_DIR));
    for (const e of KIND_TABLE) {
      console.log(`[R-i] table ${e.role ?? e.file}${e.control ? ` ${e.control.source}` : ""} → ${e.kind ?? `none (${e.why})`}: ${tableRows(e).length} rows`);
      if (e.file !== undefined) expect(files.has(`${e.file}.json`), `table file ${e.file}.json`).toBe(true);
      if (e.kind !== null) expect(KINDS, `table kind ${e.kind}`).toContain(e.kind);
      else expect(e.why, `table entry ${e.role ?? e.file} → none needs its reason`).toBeTruthy();
      expect(tableRows(e).length, `stale table entry ${e.role ?? e.file} → ${e.kind}`).toBeGreaterThan(0);
    }
    // Every row whose role names no element kind is linked by the table (to a kind, or to none with its reason).
    const known = new Set(ROLES.map(def => def.id));
    const unlinked = MAP_READ.filter(r => r.role !== "" && !known.has(r.role) && !KIND_TABLE.some(e => tableRows(e).includes(r)));
    expect(unlinked.map(r => `${r.file} ${r.control} (role ${r.role})`), "rows whose role is no element kind, not in the table").toEqual([]);
    for (const role of KINDS) expect(rowsOf(role).length, role).toBeGreaterThan(0);
  });

  for (const role of KINDS) {
    it(`${role}: every old control writing its values is a look row, an R-b behaviour row, or hidden while a look for it is stored`, async () => {
      const report = kindReport(role, rowsOf(role), await drawEditor());
      console.log(report.line);
      expect(report.failing, `${role}: old controls still shown while the funnel stores a look for ${role}`).toEqual([]);
    }, 120_000);
  }
});
