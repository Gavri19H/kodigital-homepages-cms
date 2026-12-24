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
import { saveLooks } from "../src/public/leadgen/look/save";
import { isDeepStrictEqual } from "node:util";
import { runInNewContext } from "node:vm";
import { parse } from "postcss";
import { describe, expect, it, vi } from "vitest";

import admin from "../src/admin/router";
import { mergeThemeLooks } from "../src/public/leadgen/look/css";
import { lookPanelKinds, lookPanelRole, panelKeyOffered } from "../src/admin/leadgen/look-panel/model";
import { LOOK_PANEL_OLDER_ENGINE_TEXT, lookPanelScript, registerLookPanelMount } from "../src/admin/leadgen/look-panel/panel";
import { lookTabs } from "../src/admin/leadgen/look-panel/shell";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { LOOK_SHAPE, ROLES, lookKeyOffered } from "../src/public/leadgen/look/index";
import type { Env } from "../src/env";
import { createDb, env as sqliteEnv, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { validateLook } from "../src/public/leadgen/look/index";
import { adminCall, b3Setup } from "./helpers/dyn-look-b3";
import { computedStyle, parseDom, specIfMatches, type Rule } from "./helpers/leadgen-visible-paint";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { readThemeRecords, writeThemeRecords } from "../src/public/leadgen/designs/theme-store";
import { miniDocument, type MiniDocument, type MiniNode } from "./helpers/mini-dom";
import { NO_FUNNEL_REFUSAL, OLDER_ENGINE_REFUSAL } from "../src/admin/leadgen/look-panel/plan-route";
import { PART_LOOK_TYPES, lookEntryOf } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { affectedFunnels } from "../src/public/leadgen/look/engine-guard";
import type { LeadgenSectionRow } from "../src/admin/leadgen/db-types";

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
  fire(type: string, more: Record<string, unknown> = {}) { for (const fn of this.listeners[type] ?? []) fn({ type, target: this, ...more }); }
  focus() { (this.ownerDocument as { activeElement?: Node }).activeElement = this; }
  click() { this.fire("click"); }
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
  else await markOlderEngine(sdb, funnel); // a new funnel is born on the newer engine; these cases are about an older one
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

/** Whether a person sees the node: neither it nor anything around it is hidden. */
const inSight = (node: Node | null): boolean => !node || (!node.hidden && inSight(node.parentNode));
/** The look groups whose controls are drawn. */
const openGroups = (root: Node) => having(root, "data-look-tab")
  .filter(tab => having(tab, "data-look-key").some(inSight)).map(tab => tab.getAttribute("data-look-tab"));
/** What a group's label says. */
const labelOf = (root: Node, group: string) => walk(one(root, "data-look-tab-toggle", group))
  .filter(n => !n.children.length && inSight(n)).map(n => n.textContent).join(" ").trim();
/** What the control of one look key holds; "" when nothing is set. */
const held = (root: Node, key: string) => walk(one(root, "data-look-key", key))
  .filter(n => n.tagName === "INPUT" || n.tagName === "SELECT").map(n => n.value).join("");
const GROUPS = { box: "Box", text: "Text", size: "Size", place: "Placement", state: "States", motion: "Motion" };
const press = (root: Node, group: string) => one(root, "data-look-tab-toggle", group).fire("click");

describe("typing while the previous look field is redrawn", () => {
  const x = "box.shadow.x", y = "box.shadow.y", blur = "box.shadow.blur", colour = "box.shadow.colour";
  const large = { [x]: 0, [y]: 8, [blur]: 24, "box.shadow.spread": 0, [colour]: "#1B3A5C14" };
  const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0));

  // Give the page stand-in document releases, row lookup and focus loss on removal.
  function open(step = true) {
    const events = new Node("DOCUMENT", null);
    class Element extends Node {
      selected = false;
      select() { this.selected = true; }
      contains(field: Node) { return walk(this).includes(field); }
      closest() {
        let at: Node | null = this;
        while (at && !at.hasAttribute("data-look-key")) at = at.parentNode;
        return at;
      }
      querySelectorAll(tags: string) { return walk(this).filter(n => tags.split(",").includes(n.tagName.toLowerCase())); }
      override removeChild(child: Node) {
        if (doc.activeElement && walk(child).includes(doc.activeElement)) doc.activeElement = null;
        return super.removeChild(child);
      }
    }
    const doc = {
      activeElement: null as Node | null,
      createElement: (tag: string): Element => new Element(tag.toUpperCase(), doc),
      addEventListener: events.addEventListener.bind(events),
      removeEventListener(name: string, fn: unknown) {
        events.listeners[name] = events.listeners[name]!.filter(f => f !== fn);
      },
    };
    const host = doc.createElement("div") as Element & { onkeydown(): void; onpointerdown(): void };
    const changes: [string, unknown][] = [];
    const mount = (values = {}) => lookTabs(host, {
      role: "answer_card", values, grey: step ? { "box.shadow.step": "lg" } : {},
      model: { ...lookPanelRole("answer_card", []), drawn: { "box.shadow.step": { lg: large } } },
      onChange: (key, value) => changes.push([key, value]),
    });
    mount();
    const field = (key: string) => numberInput(host, key) as Element;
    function edit(key: string, text: string) {
      const input = field(key);
      input.focus();
      input.value = text;
      input.fire("input");
    }
    function leave(key: string, change = true) {
      const input = field(key);
      if (change) input.fire("change");
      doc.activeElement = null;
      input.fire("blur");
    }
    function move(from: string, to: string, mouse = false) {
      if (mouse) host.onpointerdown(); else host.onkeydown();
      leave(from);
      field(to).focus();
    }
    function release(mouse = false) {
      events.fire(mouse ? "pointerup" : "keyup");
      return tick();
    }
    return { doc, host, field, edit, leave, move, release, mount, changes };
  }

  it.each([[x, y, "8"], [y, x, "0"], [y, blur, "24"], [blur, colour, "#1B3A5C14"]] as const)(
    "selects the replacement of %s's neighbour %s", async (first, next, filled) => {
      const p = open();
      p.edit(first, "5");
      const original = p.field(next);
      p.move(first, next, true);
      expect(original.value).toBe("");
      await p.release(true);
      expect(p.field(next)).not.toBe(original);
      expect(p.doc.activeElement).toBe(p.field(next));
      expect(p.field(next).value).toBe(filled);
      expect(p.field(next).selected).toBe(true);
    });

  it.each(["", "@desktop"])("Tab through all five shadow settings%s sends each correction once", async end => {
    const p = open();
    const edits: [string, number | string][] = [[x, 5], [y, 6], [blur, 7], ["box.shadow.spread", 3], [colour, "#123456"]];
    if (end) for (const [key] of edits) one(one(p.host, "data-look-key", key), "data-look-desktop").click();
    let previous = "";
    for (const [key, value] of edits) {
      if (previous) {
        p.move(previous, key);
        await p.release();
        expect(p.doc.activeElement).toBe(p.field(key));
        expect(p.field(key).selected).toBe(true);
      }
      p.edit(key, String(value));
      previous = key;
    }
    p.leave(previous);
    for (const [key, value] of edits) expect(p.field(key).value).toBe(String(value));
    const initial = Object.entries({ ...large, [x]: 5 });
    expect(p.changes).toEqual([...initial, ...edits.slice(1)].map(([key, value]) => [key + end, value]));
  });

  it.each([["box.corners.tl", "box.corners.tr"], ["box.pad.top", "box.pad.right"]] as const)(
    "a filled neighbour of %s is selected only on replacement", async (first, next) => {
      const p = open();
      p.edit(next, "12");
      p.leave(next);
      p.host.onpointerdown();
      p.field(next).focus();
      await p.release(true);
      expect(p.field(next).selected).toBe(false);
      p.edit(first, "5");
      p.move(first, next, true);
      await p.release(true);
      expect(p.field(next).selected).toBe(true);
      p.edit(next, "6");
      p.leave(next);
      expect(p.changes).toEqual([[next, 12], [first, 5], [next, 6]]);
    });

  it.each(["6", "247", "-6"])("keeps %s typed before Tab is up until leaving the panel, then draws once", async text => {
    const p = open();
    p.edit(x, "5");
    p.move(x, y);
    const next = p.field(y);
    p.host.onkeydown();
    // A lone minus reads as the empty string in a number input.
    p.edit(y, text === "-6" ? "" : text);
    await p.release();
    expect(p.field(y)).toBe(next);
    if (text === "-6") p.edit(y, text);
    p.leave(y);
    expect(p.field(y).value).toBe(text);
    expect(p.field(blur).value).toBe("24");
    const drawn = p.field(y);
    p.host.onpointerdown();
    drawn.focus();
    await p.release(true);
    expect(p.field(y)).toBe(drawn);
    expect(drawn.selected).toBe(false);
    expect(p.changes.filter(([key]) => key === y)).toEqual([[y, 8], [y, Number(text)]]);
  });

  it.each([true, false])("waits through undo with no change, then redraws on leaving (outside = %s)", async outside => {
    const p = open();
    p.edit(x, "5");
    p.move(x, y);
    p.edit(y, "6");
    await p.release();
    p.host.onkeydown();
    p.edit(y, "");
    await p.release();
    expect(p.field(y).value).toBe("");
    if (!outside) p.host.onkeydown();
    p.leave(y, false);
    if (!outside) { p.field(blur).focus(); await p.release(); }
    expect(p.field(y).value).toBe("8");
    expect(p.changes.filter(([key]) => key === y)).toEqual([[y, 8]]);
    expect(p.doc.activeElement).toBe(outside ? null : p.field(blur));
  });

  it("commits Enter and arrow changes in place once per key and keeps focus", async () => {
    const p = open(false);
    for (const text of ["5", "6", "5"]) {
      p.host.onkeydown();
      p.edit(x, text);
      const before = p.field(x);
      before.fire("change");
      await p.release();
      expect(p.field(x)).not.toBe(before);
      expect(p.doc.activeElement).toBe(p.field(x));
      expect(p.field(x).value).toBe(text);
      expect(p.field(y).value).toBe("");
    }
    expect(p.changes.filter(([key]) => key === x)).toEqual([[x, 5], [x, 6], [x, 5]]);
  });

  it.each(["reset", "desktop"])("keeps the %s click after typing, even with a key release outstanding", async action => {
    const p = open();
    p.edit(x, "5");
    p.move(x, y);
    await p.release();
    const button = one(one(p.host, "data-look-key", y), "data-look-" + action);
    const before = p.field(y);
    p.host.onkeydown();
    p.edit(y, "6");
    const keyUp = p.release();
    p.host.onpointerdown();
    p.leave(y);
    button.focus();
    await keyUp;
    expect(p.field(y).value).toBe("6");
    expect(p.field(y)).toBe(before);
    button.click();
    await p.release(true);
    expect(p.field(y).value).toBe(action === "reset" ? "8" : "");
    if (action === "desktop") button.click();
    expect(p.field(y).value).toBe(action === "reset" ? "8" : "6");
    expect(p.changes.filter(([key, value]) => key === y && value === 6)).toHaveLength(1);
  });

  it("an old release cannot redraw the box mounted after Save", async () => {
    const p = open();
    p.edit(x, "5");
    p.move(x, y);
    const keyUp = p.release();
    p.mount({ [y]: 14 });
    const next = p.field(y);
    next.focus();
    const created = vi.spyOn(p.doc, "createElement");
    await keyUp;
    expect(created).not.toHaveBeenCalled();
    expect(p.doc.activeElement).toBe(next);
    expect(next.value).toBe("14");
    expect(next.selected).toBe(false);
  });
});

/** Movements offered per element: entrance 6 and loop 3 on every part that is one element of its own; the rest has a drawing part around it. */
const MOTION_KEYS: Record<string, number> = { page: 2, popup: 10, pinned_bar: 15, headline: 12, answer_list: 10, group_box: 10, info_card: 10,
  sub_line: 9, body_text: 9, legal_text: 9, chip: 9, button: 9, input: 9, picture: 9, divider: 9 };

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
        .filter(k => k.startsWith(group + ".") && !k.startsWith("place.above_after.") && panelKeyOffered(role, k));
      for (const group of ["box", "text", "size"]) expect(tab(group)).toEqual(groupKeys(group));
      const after = KINDS.map(r => `place.above_after.${r}`).filter(k => lookKeyOffered(role, k));
      // In shape order, the place.above_after.<role> entry expanded where it stands (v2 adds place keys after it).
      expect(tab("place")).toEqual(Object.keys(LOOK_SHAPE.values).filter(k => k.startsWith("place."))
        .flatMap(k => k.startsWith("place.above_after.") ? after : panelKeyOffered(role, k) ? [k] : []));
      const declared = Object.keys(ROLES.find(def => def.id === role)!.states ?? {});
      expect(new Set(tab("state").map(k => k.split(".")[1]))).toEqual(new Set(declared));
      expect(tab("state")).toHaveLength(declared.flatMap(n => Object.keys(LOOK_SHAPE.states.values).map(v => `state.${n}.${v}`))
        .filter(k => panelKeyOffered(role, k)).length); // v2: a state value may be offered on some states only (only_on); markup-only keys need a drawing row (W3-M1)
      // Only what plays there is offered (look/motion-played.ts; every one is played in dyn-look-c1-movement.test.ts).
      expect(tab("motion"), role).toHaveLength(MOTION_KEYS[role] ?? 0);
    }
    expect(lookPanelRole("slot", undefined, "theme").tabs.flatMap(t => t.keys.map(k => k.key))).not.toContain("place.row");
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

  // Design: plan v2 section 6 F1 (handover/reference/plan-v2-frozen.html, the "segA" row): the look groups are one row of tabs that
  // say only Box · Text · Size · Placement · States · Motion; the picked tab's controls show below, exactly one at a time
  // (PLAN-P07 revision 3.1, WI-39 and WI-10a).
  it("an opened kind draws its groups as tabs, exactly one open; only declared states are listed", async () => {
    const f = await setup({ newer: true, themeLooks: { answer_card: { "box.corners.all": 8, "box.fill.colour": "accent" } } });
    const p = await bootPanel(f, "themes");
    const card = await openKind(p, "answer_card");
    expect(having(card, "data-look-tab").map(n => n.getAttribute("data-look-tab"))).toEqual(["box", "text", "size", "place", "state", "motion"]);
    expect(held(card, "box.fill.colour")).toBe("accent");
    expect(having(one(card, "data-look-tab", "text"), "data-look-key").map(n => held(card, n.getAttribute("data-look-key")!)).join("")).toBe("");
    const states = having(one(card, "data-look-tab", "state"), "data-look-key").map(n => n.getAttribute("data-look-key")!);
    expect(new Set(states.map(k => k.split(".")[1]))).toEqual(new Set(["picked", "hover"]));
    expect(having(one(card, "data-look-tab", "place"), "data-look-key").some(n => n.getAttribute("data-look-key") === "place.above_after.headline")).toBe(true);
    const picture = await openKind(p, "answer_picture");
    expect(having(picture, "data-look-key").some(n => n.getAttribute("data-look-key")!.startsWith("place.above_after."))).toBe(true); // CR-S4-8
    expect(numberInput(card, "box.corners.all").value).toBe("8");
    expect(Object.keys(GROUPS).map(g => labelOf(card, g))).toEqual(Object.values(GROUPS));
    expect(openGroups(card)).toHaveLength(1);
    for (const group of ["box", "text", "text"]) { // a click on the open one leaves it open
      press(card, group);
      expect(openGroups(card)).toEqual([group]);
    }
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

// REQUESTS 2319 and row S0-0004: one choice in two forms (exclusive_pairs). A person clicks several times, then saves once.
describe("several picks, one save: only the last one is kept", () => {
  const SHADOW = "theme-popups/pop-up-frame/shadow";
  const NONE = { "box.shadow.x": 0, "box.shadow.y": 0, "box.shadow.blur": 0, "box.shadow.spread": 0 };
  const chip = (kind: Node, control: string, name: string) => one(one(kind, "data-look-preset", control), "data-look-chip", name);
  const type = (kind: Node, key: string, value: string) => {
    const input = numberInput(kind, key);
    input.value = value;
    input.fire("change");
  };
  const looks = async (f: Fixture, role: string) => ((await savedTheme(f))["looks"] as Record<string, unknown> | undefined)?.[role];

  it.each([[["Strong", "None"], NONE], [["None", "Strong"], { "box.shadow.step": "xl" }], [["Strong", "None", "Soft"], { "box.shadow.step": "md" }]])(
    "pop-up shadow %j, Save", async (names, stored) => {
      const f = await setup({ newer: true });
      const p = await bootPanel(f, "themes"), popup = await openKind(p, "popup");
      for (const name of names) chip(popup, SHADOW, name).fire("click");
      const pressed = having(one(popup, "data-look-preset", SHADOW), "data-look-chip").filter(c => c.getAttribute("aria-pressed") === "true");
      expect(pressed.map(c => c.getAttribute("data-look-chip"))).toEqual([names.at(-1)]);
      await save(p, popup);
      expect(one(popup, "data-look-status").textContent).toBe("Saved.");
      expect(await looks(f, "popup")).toEqual(stored);
    });

  it("a stored Strong, then None in a later visit", async () => {
    const f = await setup({ newer: true, themeLooks: { popup: { "box.shadow.step": "xl" } } });
    const p = await bootPanel(f, "themes"), popup = await openKind(p, "popup");
    chip(popup, SHADOW, "None").fire("click");
    await save(p, popup);
    expect(await looks(f, "popup")).toEqual(NONE);
  });

  it("the size step and the exact size, typed one after the other, both ways", async () => {
    for (const [first, last, stored] of [
      [["text.scale", "1.1"], ["text.size", "27"], { "text.size": 27 }], [["text.size", "27"], ["text.scale", "1.1"], { "text.scale": 1.1 }],
    ] as const) {
      const f = await setup({ newer: true });
      const p = await bootPanel(f, "themes"), text = await openKind(p, "answer_text");
      type(text, first[0], first[1]);
      type(text, last[0], last[1]);
      await save(p, text);
      expect(await looks(f, "answer_text")).toEqual(stored);
    }
  });

  it("the desktop value has its own pick", async () => {
    const f = await setup({ newer: true, themeLooks: { answer_text: { "text.scale": 1.1 } } });
    const p = await bootPanel(f, "themes"), text = await openKind(p, "answer_text");
    one(one(text, "data-look-key", "text.size"), "data-look-desktop").fire("click");
    type(text, "text.size", "27");
    await save(p, text);
    expect(await looks(f, "answer_text")).toEqual({ "text.scale": 1.1, "text.size@desktop": 27 });
  });

  // Large = 0 8px 24px rgba(27,58,92,.08) in the plain theme (designs/default-funnel/tokens.ts).
  it("Large, then only the blur: the shadow keeps its other numbers, and no step stays", async () => {
    const f = await setup({ newer: true, themeLooks: { info_card: { "box.shadow.step": "lg" } } });
    const p = await bootPanel(f, "themes"), card = await openKind(p, "info_card");
    type(card, "box.shadow.blur", "40");
    await save(p, card);
    expect(await looks(f, "info_card")).toEqual({ "box.shadow.x": 0, "box.shadow.y": 8, "box.shadow.blur": 40, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C14" });
  });
  // S0-0013: a pick now stores the step; saves made before it hold five numbers (a pick's own, or typed ones).
  it.each([
    ["themes", "a pick's own", { "box.shadow.x": 0, "box.shadow.y": 16, "box.shadow.blur": 48, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C1A" }],
    ["themes", "typed", { "box.shadow.x": 1, "box.shadow.y": 6, "box.shadow.blur": 20, "box.shadow.spread": 2, "box.shadow.colour": "#112233" }],
    ["editor", "a pick's own", { "box.shadow.x": 0, "box.shadow.y": 16, "box.shadow.blur": 48, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C1A" }],
    ["editor", "typed", { "box.shadow.x": 1, "box.shadow.y": 6, "box.shadow.blur": 20, "box.shadow.spread": 2, "box.shadow.colour": "#112233" }],
  ] as const)("%s: a shadow stored before as five numbers (%s) is shown as numbers and kept by a save", async (page, _, numbers) => {
    const f = await setup({ newer: true, ...(page === "themes" ? { themeLooks: { popup: numbers } } : { themeLooks: { popup: { "box.shadow.step": "sm" } }, funnelLooks: { popup: numbers } }) });
    const own = async () => page === "themes" ? looks(f, "popup") : storedFunnelTheme(f).looks.popup;
    const p = await bootPanel(f, page), popup = await openKind(p, "popup");
    for (const [key, value] of Object.entries(numbers)) {
      const inputs = one(popup, "data-look-key", key).children.flatMap(function all(n: Node): Node[] { return [n, ...n.children.flatMap(all)]; }).filter(n => n.tagName.toUpperCase() === "INPUT");
      expect(inputs.map(n => n.value.toUpperCase()), key).toContain(String(value).toUpperCase());
    }
    const pressed = having(one(popup, "data-look-preset", SHADOW), "data-look-chip").filter(c => c.getAttribute("aria-pressed") === "true");
    expect(pressed.map(c => c.getAttribute("data-look-chip"))).not.toContain("None");
    type(popup, "box.border.width", "3");
    await save(p, popup);
    expect(await own()).toEqual({ ...numbers, "box.border.width": 3 });
  });
  it("the funnel's own numbers and old choice over a theme with its own old choice: Reset takes the theme's number, not the old choice's", async () => {
    const f = await setup({ newer: true });
    const records = await readThemeRecords(f.env.CACHE);
    await writeThemeRecords(f.env.CACHE, { ...records, [f.themeId]: { ...records[f.themeId]!, dyn: { popups: { shadow: "soft" } } } as never });
    f.sdb.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...storedFunnelTheme(f),
      dyn: { popups: { shadow: "strong" } }, looks: { popup: { "box.shadow.x": 1, "box.shadow.y": 6, "box.shadow.blur": 20, "box.shadow.spread": 2, "box.shadow.colour": "#112233" } } }), f.funnel);
    const p = await bootPanel(f, "editor"), popup = await openKind(p, "popup");
    one(one(popup, "data-look-key", "box.shadow.blur"), "data-look-reset").fire("click");
    await save(p, popup);
    // Soft's blur is 8, Strong's 48. The other four were changed too, so they stay.
    expect(storedFunnelTheme(f).looks.popup).toEqual({ "box.shadow.x": 1, "box.shadow.y": 6, "box.shadow.blur": 8, "box.shadow.spread": 2, "box.shadow.colour": "#112233" });
    expect(storedFunnelTheme(f).dyn?.popups?.shadow).toBeUndefined();
  });
  // The two forms the other way round, and a control that holds more than the shadow. Both stay as the look says.
  it.each([
    ["the button look Soft beside its own numbers", "button", { button_style: { fill: "soft" } },
      { "box.shadow.x": 1, "box.shadow.y": 6, "box.shadow.blur": 20, "box.shadow.spread": 2, "box.shadow.colour": "#112233" }],
    ["the old None beside its own step", "popup", { dyn: { popups: { shadow: "none" } } }, { "box.shadow.step": "lg" }],
  ])("Themes page, %s: another shadow is never stored by a save of the corners", async (_, role, old, own) => {
    const f = await setup({ newer: true });
    const records = await readThemeRecords(f.env.CACHE);
    await writeThemeRecords(f.env.CACHE, { ...records, [f.themeId]: { ...records[f.themeId]!, ...old, looks: { [role]: own } } as never });
    const p = await bootPanel(f, "themes"), kind = await openKind(p, role);
    type(kind, "box.corners.all", "4");
    await save(p, kind);
    const stored = (await looks(f, role)) as Record<string, unknown>;
    expect(stored["box.corners.all"]).toBe(4);
    expect(Object.fromEntries(Object.entries(stored).filter(([key]) => key.startsWith("box.shadow.")))).toEqual(own);
  });
  // S0-0015: one level can hold its own five numbers AND an old Shadow choice. The page draws the numbers; so the panel
  // shows them alone, a save keeps them, and neither a change nor a Reset brings the old choice back.
  describe.each(["themes", "editor"] as const)("%s: an old Shadow choice beside the level's own numbers", page => {
    const OWN = { "box.shadow.x": 1, "box.shadow.y": 6, "box.shadow.blur": 20, "box.shadow.spread": 2, "box.shadow.colour": "#112233" };
    const both = async (choice: string, end = "") => {
      const own = Object.fromEntries(Object.entries(OWN).map(([key, value]) => [key + end, value]));
      const f = await setup({ newer: true });
      if (page === "themes") {
        const records = await readThemeRecords(f.env.CACHE);
        await writeThemeRecords(f.env.CACHE, { ...records, [f.themeId]: { ...records[f.themeId]!, dyn: { popups: { shadow: choice } }, looks: { popup: own } } as never });
      } else {
        f.sdb.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
          .run(JSON.stringify({ ...storedFunnelTheme(f), dyn: { popups: { shadow: choice } }, looks: { popup: own } }), f.funnel);
      }
      const now = async () => (page === "themes" ? await savedTheme(f) : storedFunnelTheme(f)) as { looks?: { popup?: object }; dyn?: { popups?: { shadow?: string } } };
      expect((await now()).dyn?.popups?.shadow).toBe(choice);
      const p = await bootPanel(f, page);
      return { p, popup: await openKind(p, "popup"), now, own };
    };
    const pressed = (kind: Node) => having(one(kind, "data-look-preset", SHADOW), "data-look-chip")
      .filter(c => c.getAttribute("aria-pressed") === "true").map(c => c.getAttribute("data-look-chip"));

    it.each(["none", "soft", "strong"])("%s: no chip is pressed, and one changed number keeps the other four", async choice => {
      const { p, popup, now } = await both(choice);
      expect(pressed(popup)).toEqual([]);
      type(popup, "box.shadow.blur", "40");
      await save(p, popup);
      expect((await now()).looks?.popup).toEqual({ ...OWN, "box.shadow.blur": 40 });
      expect((await now()).dyn?.popups?.shadow).toBeUndefined();
    });
    it.each(["none", "soft", "strong"])("%s: Reset of a number takes the five away and never stores the old choice", async choice => {
      const { p, popup, now } = await both(choice);
      one(one(popup, "data-look-key", "box.shadow.blur"), "data-look-reset").fire("click");
      await save(p, popup);
      expect((await now()).looks?.popup ?? {}).toEqual({});
      expect((await now()).dyn?.popups?.shadow).toBeUndefined();
    });
    it.each(["none", "soft", "strong"])("%s: a new chip replaces both", async choice => {
      const { p, popup, now } = await both(choice);
      chip(popup, SHADOW, choice === "strong" ? "Soft" : "Strong").fire("click");
      await save(p, popup);
      expect((await now()).looks?.popup).toEqual({ "box.shadow.step": choice === "strong" ? "md" : "xl" });
      expect((await now()).dyn?.popups?.shadow).toBeUndefined();
    });
    it("strong: a save of another setting keeps the numbers", async () => {
      const { p, popup, now } = await both("strong");
      type(popup, "box.border.width", "3");
      await save(p, popup);
      expect((await now()).looks?.popup).toEqual({ ...OWN, "box.border.width": 3 });
    });
    it("strong, with numbers for phone alone: a changed phone number keeps the other four, and the old choice stays for desktop", async () => {
      const { p, popup, now, own } = await both("strong", "@phone");
      expect(pressed(popup)).toEqual(["Strong"]);
      type(popup, "box.border.width", "3");
      await save(p, popup);
      expect((await now()).looks?.popup).toEqual({ ...own, "box.border.width": 3 });
      expect((await now()).dyn?.popups?.shadow).toBe("strong");
    });
  });

  it("the numbers come from this theme's own shadow level", async () => {
    const f = await setup({ newer: true });
    const record = await savedTheme(f);
    await json(await admin.request(`${API}/themes/${f.themeId}`, req("PATCH", { scales: { ...(record["scales"] as object), shadow: "high" }, looks: { info_card: { "box.shadow.step": "lg" } } }), f.env), "high shadows");
    const p = await bootPanel(f, "themes"), card = await openKind(p, "info_card");
    type(card, "box.shadow.spread", "2");
    await save(p, card);
    expect(await looks(f, "info_card")).toEqual({ "box.shadow.x": 0, "box.shadow.y": 16, "box.shadow.blur": 48, "box.shadow.spread": 2, "box.shadow.colour": "#1B3A5C1A" });
  });

  // The level below draws Large; this level changes numbers. Every edit goes through the panel's own row or Reset.
  it.each(["", "@desktop"])("Reset of one number over a step below brings the step back%s", end => {
    const LARGE = { "box.shadow.x": 0, "box.shadow.y": 8, "box.shadow.blur": 24, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C14" };
    const at = (numbers: Record<string, unknown>) => Object.fromEntries(Object.entries(numbers).map(([key, value]) => [key + end, value]));
    const host = new Node("DIV", fakeDocument()), stored: Record<string, unknown> = {};
    lookTabs(host, { role: "info_card", model: { ...lookPanelRole("info_card"), drawn: { "box.shadow.step": { lg: LARGE } } }, values: {},
      grey: { "box.shadow.step": "lg" }, onChange: (key, value) => { if (value === null) delete stored[key]; else stored[key] = value; } });
    const row = (key: string) => one(host, "data-look-key", key);
    const reset = (key: string) => one(row(key), "data-look-reset").fire("click");
    if (end) for (const key of ["box.shadow.blur", "box.shadow.spread"]) one(row(key), "data-look-desktop").fire("click");
    type(host, "box.shadow.blur", "40");
    expect(stored).toEqual(at({ ...LARGE, "box.shadow.blur": 40 }));
    reset("box.shadow.blur");
    expect(stored).toEqual({});
    type(host, "box.shadow.blur", "40");
    type(host, "box.shadow.spread", "3");
    reset("box.shadow.blur");
    expect(stored).toEqual(at({ ...LARGE, "box.shadow.spread": 3 }));
    reset("box.shadow.spread");
    expect(stored).toEqual({});
  });
  it("None over a step below, then Reset of one number: nothing stays", async () => {
    const f = await setup({ newer: true, themeLooks: { popup: { "box.shadow.step": "lg" } } });
    const p = await bootPanel(f, "editor"), popup = await openKind(p, "popup");
    chip(popup, SHADOW, "None").fire("click");
    await save(p, popup);
    expect(storedFunnelTheme(f).looks).toEqual({ popup: NONE });
    one(one(popup, "data-look-key", "box.shadow.y"), "data-look-reset").fire("click");
    await save(p, popup);
    expect(storedFunnelTheme(f).looks?.popup ?? {}).toEqual({});
  });

  // The theme's own shadow, as a step or as five numbers; the funnel stored one change over it, and takes it back later.
  it.each([
    ["a step", { "box.shadow.step": "lg" }],
    ["five numbers", { "box.shadow.x": 1, "box.shadow.y": 6, "box.shadow.blur": 20, "box.shadow.spread": 2, "box.shadow.colour": "#112233" }],
  ])("Reset after a save, over the theme's %s: the funnel stores nothing of its own", async (_, own) => {
    const f = await setup({ newer: true, themeLooks: { popup: own } });
    let p = await bootPanel(f, "editor"), popup = await openKind(p, "popup");
    type(popup, "box.shadow.blur", "40");
    await save(p, popup);
    expect(storedFunnelTheme(f).looks.popup["box.shadow.blur"]).toBe(40);
    p = await bootPanel(f, "editor");
    popup = await openKind(p, "popup");
    one(one(popup, "data-look-key", "box.shadow.blur"), "data-look-reset").fire("click");
    await save(p, popup);
    expect(storedFunnelTheme(f).looks?.popup ?? {}).toEqual({});
  });
  it.each(["themes", "editor"] as const)("%s: a number edited over a step, then Reset, one Save: the step is back", async page => {
    const f = await setup({ newer: true, themeLooks: { popup: { "box.shadow.step": "xl" } } });
    const p = await bootPanel(f, page), popup = await openKind(p, "popup");
    type(popup, "box.shadow.blur", "40");
    one(one(popup, "data-look-key", "box.shadow.blur"), "data-look-reset").fire("click");
    const pressed = having(one(popup, "data-look-preset", SHADOW), "data-look-chip").filter(c => c.getAttribute("aria-pressed") === "true");
    expect(pressed.map(c => c.getAttribute("data-look-chip"))).toEqual(["Strong"]);
    await save(p, popup);
    expect(await looks(f, "popup")).toEqual({ "box.shadow.step": "xl" });
    expect(storedFunnelTheme(f).looks?.popup ?? {}).toEqual({});
  });
  it("the funnel's own step replaced and Reset in one visit: the funnel's step is back, not the theme's", async () => {
    const f = await setup({ newer: true, themeLooks: { popup: { "box.shadow.step": "lg" } }, funnelLooks: { popup: { "box.shadow.step": "xl" } } });
    const p = await bootPanel(f, "editor"), popup = await openKind(p, "popup");
    type(popup, "box.shadow.blur", "40");
    one(one(popup, "data-look-key", "box.shadow.blur"), "data-look-reset").fire("click");
    await save(p, popup);
    expect(storedFunnelTheme(f).looks.popup).toEqual({ "box.shadow.step": "xl" });
  });
  it("None after a typed number, then Reset of any number: the funnel's own step is back, also when the theme has the same", async () => {
    for (const key of Object.keys(NONE)) {
      const f = await setup({ newer: true, themeLooks: { popup: { "box.shadow.step": "xl" } }, funnelLooks: { popup: { "box.shadow.step": "xl" } } });
      const p = await bootPanel(f, "editor"), popup = await openKind(p, "popup");
      type(popup, "box.shadow.blur", "40");
      chip(popup, SHADOW, "None").fire("click");
      one(one(popup, "data-look-key", key), "data-look-reset").fire("click");
      await save(p, popup);
      expect(storedFunnelTheme(f).looks.popup, key).toEqual({ "box.shadow.step": "xl" });
    }
  });
  it("Themes page, saved numbers with no step below: Reset of one takes all five, never a hard edge", async () => {
    const f = await setup({ newer: true, themeLooks: { popup: { "box.shadow.step": "lg" } } });
    let p = await bootPanel(f, "themes"), popup = await openKind(p, "popup");
    type(popup, "box.shadow.blur", "40");
    await save(p, popup);
    p = await bootPanel(f, "themes");
    popup = await openKind(p, "popup");
    one(one(popup, "data-look-key", "box.shadow.blur"), "data-look-reset").fire("click");
    await save(p, popup);
    expect(await looks(f, "popup") ?? {}).toEqual({});
  });
  it.each([
    ["a step", { "box.shadow.step@desktop": "xl" }],
    ["five numbers", { "box.shadow.x@desktop": 1, "box.shadow.y@desktop": 6, "box.shadow.blur@desktop": 20, "box.shadow.spread@desktop": 2, "box.shadow.colour@desktop": "#112233" }],
  ])("Reset in a later visit on desktop, over the theme's own desktop %s: the funnel stores nothing", async (_, desktop) => {
    const f = await setup({ newer: true, themeLooks: { info_card: { "box.shadow.step": "lg", ...desktop } } });
    const open = async () => {
      const p = await bootPanel(f, "editor"), card = await openKind(p, "info_card"), row = one(card, "data-look-key", "box.shadow.blur");
      one(row, "data-look-desktop").fire("click");
      return { p, card, row };
    };
    let at = await open();
    type(at.card, "box.shadow.blur", "40");
    await save(at.p, at.card);
    expect(storedFunnelTheme(f).looks.info_card["box.shadow.blur@desktop"]).toBe(40);
    at = await open();
    one(at.row, "data-look-reset").fire("click");
    await save(at.p, at.card);
    expect(storedFunnelTheme(f).looks?.info_card ?? {}).toEqual({});
  });

  // Every short run of clicks on one shadow: each panel, phone and desktop mixed, each thing that can lie below or be stored
  // already (also by an older version), with and without a visit in between. The page's own merge and widths decide what is
  // drawn. Whatever is left must be a whole shadow, never a hard edge or one in the text colour that nobody chose.
  // With "refused" the runs that hold a number Save refuses; every save goes through the real check of the admin.
  it.each(["valid", "refused"])("no run of picks, numbers, Resets and visits, phone and desktop mixed, leaves a broken shadow: %s numbers", kindOfRun => {
    const SIZES = ["x", "y", "blur", "spread"].map(name => `box.shadow.${name}`), COLOUR = "box.shadow.colour", KEYS = [...SIZES, COLOUR];
    const STEP = "box.shadow.step", DESK = "@desktop";
    const LARGE = { "box.shadow.x": 0, "box.shadow.y": 8, "box.shadow.blur": 24, "box.shadow.spread": 0, [COLOUR]: "#1B3A5C14" };
    const drawn = { [STEP]: { md: { ...LARGE, "box.shadow.y": 4, "box.shadow.blur": 8 }, lg: LARGE, xl: { ...LARGE, "box.shadow.y": 16, "box.shadow.blur": 48 } } };
    type Values = Record<string, any>;
    const FIVE = { "box.shadow.x": 1, "box.shadow.y": 6, "box.shadow.blur": 20, "box.shadow.spread": 2, [COLOUR]: "#112233" };
    const desk = (numbers: Values) => Object.fromEntries(Object.entries(numbers).map(([key, value]) => [key + DESK, value]));
    const lg = { [STEP]: "lg" };
    const BELOW: Values[] = [{}, lg, FIVE, NONE, { ...lg, [STEP + DESK]: "xl" }, { ...lg, ...desk(FIVE) }];
    const BOTH = { ...FIVE, ...desk({ ...LARGE, "box.shadow.blur": 30 }) };
    const OWN: Values[] = [{}, { [STEP]: "xl" }, { ...FIVE, ["box.shadow.spread" + DESK]: 4 }, NONE, BOTH];
    const OPS = ["type blur", "type spread", "reset blur", "reset y", "visit", "chip None", "chip Soft", "type blur@desktop", "reset blur@desktop", "reset y@desktop"];
    const FAR = ["far blur", "far blur@desktop"];
    const model = lookPanelRole("popup"), box = { ...model, tabs: model.tabs.filter(tab => tab.group === "box") };
    /** What the page draws at a width: a step, or the numbers with the base width's under them. */
    const drawnAt = (low: Values, own: Values, width: string): Values | string | undefined => {
      const page: Values = mergeThemeLooks({ popup: low }, { popup: own })["popup"] as Values ?? {};
      const at = (end: string) => page[STEP + end] ?? (KEYS.some(k => page[k + end] !== undefined) ? Object.fromEntries(KEYS.map(k => [k, page[k + end]])) : undefined);
      const base = at(""), here = width ? at(width) : base;
      if (here === undefined || typeof here === "string" || !width) return here ?? base;
      return Object.fromEntries(KEYS.map(k => [k, here[k] ?? (typeof base === "object" ? base[k] : undefined)]));
    };
    const broken = (shadow: Values | string | undefined) => typeof shadow === "object"
      && (SIZES.some(k => shadow[k]) && shadow[COLOUR] === undefined || Boolean(shadow["box.shadow.x"] || shadow["box.shadow.y"]) && !shadow["box.shadow.blur"]);
    const problems: string[] = [];
    let runs = 0;
    const tryRun = (panel: "theme" | "funnel" | "part", low: Values, own: Values, ops: readonly string[]) => {
      let stored: Values = { ...own }, saved: Values = { ...own }, pending: Values = {};
      let host!: Node;
      const save = () => {
        const refused = Object.values(pending).includes(999)
          ? saveLooks([{ scope: "theme", targetId: "t", role: "popup", changes: pending }], { scope: "theme", dryRun: true }).refused.map(r => r.key) : [];
        for (const [key, value] of Object.entries(pending)) if (!refused.includes(key)) { if (value === null) delete saved[key]; else saved[key] = value; }
      };
      const visit = () => {
        save();
        stored = { ...saved };
        pending = {};
        host = new Node("DIV", fakeDocument());
        lookTabs(host, {
          role: "popup", model: { ...box, drawn, ...(panel === "funnel" && { levels: { own: { ...stored }, below: low } }) },
          values: panel === "funnel" ? { ...mergeThemeLooks({ popup: low }, { popup: stored })["popup"] as Values } : { ...stored },
          ...(panel === "part" && { grey: low }),
          onChange: (key, value) => { pending[key] = value; if (value === null) delete stored[key]; else stored[key] = value; },
        });
      };
      const say = (what: string) => problems.push(`${panel} below ${JSON.stringify(low)} own ${JSON.stringify(own)}: ${ops.join(", ")} -> ${what} ${JSON.stringify(stored)}`);
      visit();
      for (const op of ops) {
        const [what, full] = op.split(" "), [key, desktop] = (full ?? "").split("@");
        if (what === "visit") visit();
        else if (what === "chip") chip(host, SHADOW, key!).fire("click");
        else {
          const row = one(host, "data-look-key", `box.shadow.${key}`), twin = one(row, "data-look-desktop"), reset = one(row, "data-look-reset");
          if (desktop) twin.fire("click");
          if (what !== "reset") type(host, `box.shadow.${key}`, what === "far" ? "999" : "40"); else if (!reset.hidden) reset.fire("click");
          if (desktop) twin.fire("click");
          if (what === "type" && (drawnAt(low, stored, desktop ? DESK : "") as Values)[`box.shadow.${key}`] !== 40) say(`lost ${op}`);
        }
      }
      runs++;
      save();
      stored = saved;
      if (own === BOTH && !ops.some(op => op.endsWith(DESK)) && KEYS.some(key => stored[key + DESK] !== own[key + DESK])) say("lost the desktop shadow");
      for (const width of ["", DESK]) {
        if (broken(drawnAt(low, stored, width))) say(`broken${width}`);
        if (STEP + width in stored && KEYS.some(key => key + width in stored)) say(`both forms${width}`);
      }
      return stored;
    };
    for (const panel of ["theme", "funnel", "part"] as const) for (const low of panel === "theme" ? [{}] : BELOW) for (const own of OWN) {
      if (!Object.keys({ ...low, ...own }).length) continue; // a number typed where there is no shadow at all: an own start
      if (kindOfRun === "refused") {
        const ALL = [...OPS, ...FAR];
        for (const a of ALL) for (const b of ALL) for (const c of ALL) if ([a, b, c].some(op => FAR.includes(op))) tryRun(panel, low, own, [a, b, c]);
        continue;
      }
      for (const a of OPS) for (const b of OPS) for (const c of a === "visit" ? ["visit"] : OPS) tryRun(panel, low, own, [a, b, c]);
      // The only edit taken back in the same visit: what was there is there again.
      if (own !== NONE && !(own as Values)["box.shadow.x"]) for (const end of ["", DESK]) {
        expect(tryRun(panel, low, own, [`type blur${end}`, `reset blur${end}`]), `${panel} ${JSON.stringify([low, own, end])}`).toEqual(own);
        if (!Object.keys(own).length) expect(tryRun(panel, low, own, [`type blur${end}`, "visit", `reset blur${end}`]), `${panel} later ${JSON.stringify([low, end])}`).toEqual({});
      }
    }
    // P01: resetting the phone keeps the desktop spread and the numbers it leaned on.
    expect(tryRun("theme", {}, OWN[2]!, ["reset blur"])).toEqual(desk({ ...FIVE, "box.shadow.spread": 4 }));
    expect(runs).toBeGreaterThan(10_000);
    expect(problems.slice(0, 12), `${problems.length} of ${runs}`).toEqual([]);
  }, 120_000);

  // GitHub run 51459092985, dyn-look-p01-b6-panels: a number that Save refuses brought a colour along, which was then stored.
  // What a refused number must never do: change the stored shadow, or let a later edit build on it.
  describe.each(["themes", "editor"] as const)("%s: a shadow number that Save refuses", page => {
    const LG = { "box.shadow.step": "lg" }, FILL = { "box.fill.colour": "accent" };
    const FIVE = { "box.shadow.x": 1, "box.shadow.y": 6, "box.shadow.blur": 20, "box.shadow.spread": 2, "box.shadow.colour": "#112233" };
    /** The funnel page: the theme's looks lie below. `own` is the edited level's. */
    async function open(own: Record<string, unknown>, themeLooks: Record<string, unknown> = {}) {
      const f = await setup({ newer: true, themeLooks: { info_card: page === "themes" ? { ...FILL, ...own } : { ...FILL, ...themeLooks } },
        ...(page === "editor" && { funnelLooks: { info_card: { "text.weight": 600, ...own } } }) });
      const p = await bootPanel(f, page), card = await openKind(p, "info_card"), row = (name: string) => one(card, "data-look-key", `box.shadow.${name}`);
      const kept = page === "themes" ? FILL : { "text.weight": 600 };
      return {
        type: (name: string, value: string, desktop = false) => {
          if (desktop) one(row(name), "data-look-desktop").fire("click");
          type(card, `box.shadow.${name}`, value);
          if (desktop) one(row(name), "data-look-desktop").fire("click");
        },
        reset: (name: string) => one(row(name), "data-look-reset").fire("click"),
chip: (label: string) => chip(card, "part-card/style/shadow", label).fire("click"),
        save: async () => { await save(p, card); return String(one(card, "data-look-status").textContent); },
        sent: () => (planBodies(p).filter(b => (b as { changes?: object }).changes).at(-1) as { changes: Record<string, unknown> }).changes,
        shadow: async () => {
          const all = (page === "themes" ? await looks(f, "info_card") : storedFunnelTheme(f).looks.info_card) as Record<string, unknown>;
          expect(all).toMatchObject(kept);
          return Object.fromEntries(Object.entries(all).filter(([key]) => key.startsWith("box.shadow.")));
        },
      };
    }

    it.each([["999", {}], ["12.5", {}], ["999", LG], ["12.5", LG], ["999", FIVE]])("%s alone over %j: it alone is sent, nothing changes", async (value, own) => {
      for (const desktop of [false, true]) {
        const at = await open(own);
        at.type("blur", value, desktop);
        expect(await at.save()).toMatch(/blur/i);
        expect(at.sent()).toEqual({ [`box.shadow.blur${desktop ? "@desktop" : ""}`]: Number(value) });
        expect(await at.shadow()).toEqual(own);
      }
    });
    it("corrected after the refusal: the whole shadow, as if typed right at once", async () => {
      for (const own of [{}, LG]) for (const desktop of [false, true]) {
        const wrong = await open(own), right = await open(own);
        wrong.type("blur", "999", desktop);
        await wrong.save();
        wrong.type("blur", "30", desktop);
        expect(await wrong.save()).toBe("Saved.");
        right.type("blur", "30", desktop);
        await right.save();
        expect(await wrong.shadow()).toEqual(await right.shadow());
        expect(await wrong.shadow()).toMatchObject({ [`box.shadow.blur${desktop ? "@desktop" : ""}`]: 30 });
      }
    });
    it("a refused desktop number, then a phone chip: only the chip is stored", async () => {
      const at = await open(LG);
      at.type("blur", "999", true);
      at.chip("Small");
      await at.save();
      expect(await at.shadow()).toEqual(await (async () => { const b = await open(LG); b.chip("Small"); await b.save(); return b.shadow(); })());
    });
    it("a refused number, then Reset of it: what was there", async () => {
      const at = await open(LG);
      at.type("blur", "999");
      at.reset("blur");
      await at.save();
      expect(await at.shadow()).toEqual(LG);
    });

    // S0-0009 (2): numbers take the place of a step, and one of them is refused.
    it.each([["spread, then blur", [["spread", "3"], ["blur", "999"]]], ["blur, then spread", [["blur", "999"], ["spread", "3"]]], ["blur twice", [["blur", "30"], ["blur", "999"]]]])(
      "%s over a step, one Save: the step stays, the message says so once; corrected, the shadow is whole", async (_, edits) => {
        for (const desktop of [false, true]) for (const below of page === "themes" ? [false] : [false, true]) {
          const end = desktop ? "@desktop" : "", own = below ? {} : LG, at = await open(own, below ? LG : {});
          for (const [name, value] of edits) at.type(name!, value!, desktop);
          const message = await at.save();
          expect(message.match(/The shadow stays as it was\./g), message).toHaveLength(1);
          expect(message).toMatch(/blur/i);
          expect(message).not.toMatch(/spread/i);
          expect(await at.shadow()).toEqual(own);
          at.type("blur", "30", desktop);
          expect(await at.save()).toBe("Saved.");
          const stored = await at.shadow();
          expect(stored).toMatchObject({ [`box.shadow.y${end}`]: 8, [`box.shadow.blur${end}`]: 30, [`box.shadow.colour${end}`]: expect.stringMatching(/^#/) });
          if (edits[0]![0] !== edits[1]![0]) expect(stored).toMatchObject({ [`box.shadow.spread${end}`]: 3 });
        }
      });
    it("spread 3 and blur 999 on a shadow with its own five numbers: the spread is stored, the blur stays", async () => {
      const at = await open(FIVE);
      at.type("spread", "3");
      at.type("blur", "999");
      expect(await at.save()).not.toContain("stays as it was");
      expect(await at.shadow()).toEqual({ ...FIVE, "box.shadow.spread": 3 });
    });
  });

  it("a kind with an old stored pair still saves another setting", async () => {
    const old = { "text.size": 27, "text.scale": 1.1 };
    const f = await setup({ newer: true });
    f.sdb.prepare("UPDATE leadgen_funnels SET theme_json = json_set(theme_json, '$.looks', json(?)) WHERE public_id = ?")
      .run(JSON.stringify({ answer_text: old }), f.funnel);
    const p = await bootPanel(f, "editor"), text = await openKind(p, "answer_text");
    type(text, "text.weight", "600");
    await save(p, text);
    expect(one(text, "data-look-status").textContent).toBe("Saved.");
    expect(storedFunnelTheme(f).looks.answer_text).toEqual({ ...old, "text.weight": 600 });
  });

  it("the server refuses a save that brings both, in plain words, and stores nothing", async () => {
    const f = await setup({ newer: true });
    const before = await savedTheme(f);
    for (const changes of [{ "box.shadow.step": "lg", "box.shadow.blur": 40 }, { "text.size": 27, "text.scale": 1.1 }]) {
      const res = await plan(f, { scope: "theme", targetId: f.themeId, role: "text.size" in changes ? "answer_text" : "popup", changes });
      const reply = await res.json() as { error?: string; requests?: unknown[] };
      expect(res.status).toBe(400);
      expect(reply.error).toMatch(/^Choose either .+ or .+, not both\./);
      expect(reply.requests).toBeUndefined();
    }
    expect(await savedTheme(f)).toEqual(before);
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
  if (held(card, "box.fill.colour") !== "accent") problems.push("the saved theme's value is not shown");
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
  it("the Medium chip is pressed only with no height and saves a reset after Thin", async () => {
    const f = await setup({ newer: true, funnelLooks: { progress_track: { "size.height": "4px" } } });
    const p = await bootPanel(f, "editor");
    const track = await openKind(p, "progress_track");
    const row = one(track, "data-look-preset", "theme-progress/look/thickness");
    const thin = one(row, "data-look-chip", "Thin");
    const medium = one(row, "data-look-chip", "Medium");
    expect(thin.getAttribute("aria-pressed")).toBe("true");
    expect(medium.getAttribute("aria-pressed")).toBe("false");
    expect(one(track, "data-look-save").disabled).toBe(true);
    medium.fire("click");
    expect(thin.getAttribute("aria-pressed")).toBe("false");
    expect(medium.getAttribute("aria-pressed")).toBe("true");
    expect(one(track, "data-look-save").disabled).toBe(false);
    await save(p, track);
    expect(planBodies(p).at(-2)!["changes"]).toEqual({ "size.height": null });
    expect(p.writes()).toEqual([{ url: `${API}/funnels/${f.funnel}/theme`, method: "PUT", body: { looks: { progress_track: { "size.height": null } } } }]);
    expect(storedFunnelTheme(f).looks).toBeUndefined();
    expect(one(track, "data-look-chip", "Medium").getAttribute("aria-pressed")).toBe("true");
  });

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

describe.skipIf(!hasSqlite)("plan route: custom styling (CR-S9-16)", () => {
  const CSS = ".lg-page h1{letter-spacing:1px}";
  it("a read without a role carries the stored text (theme: its looks; funnel: its own theme_json looks), last", async () => {
    const f = await setup({ newer: true, themeLooks: { custom_styling: CSS }, funnelLooks: { custom_styling: "b{c:d}" } });
    const theme = await plan(f, { scope: "theme", targetId: f.themeId });
    const themeText = await theme.text();
    expect(theme.status).toBe(200);
    expect(themeText.endsWith(`,"customStyling":${JSON.stringify(CSS)}}`)).toBe(true);
    const funnel = await json<Record<string, unknown>>(await plan(f, { scope: "funnel", targetId: f.funnel }), "funnel read");
    expect(funnel["customStyling"]).toBe("b{c:d}");
    const bare = await setup({ newer: true });
    expect((await json<Record<string, unknown>>(await plan(bare, { scope: "funnel", targetId: bare.funnel }), "bare"))["customStyling"]).toBe(null);
  });

  it("a plan without customStyling that names a role gives the same bytes as before: no customStyling anywhere", async () => {
    const f = await setup({ newer: true, themeLooks: { custom_styling: CSS }, funnelLooks: { custom_styling: CSS } });
    for (const body of [
      { scope: "theme", targetId: f.themeId, role: "answer_card" },
      { scope: "funnel", targetId: f.funnel, role: "answer_card" },
      { scope: "funnel", targetId: f.funnel, role: "answer_card", changes: { "box.corners.all": 4 } },
    ]) {
      const text = await (await plan(f, body)).text();
      expect(text, JSON.stringify(body)).not.toContain("customStyling");
      expect(Object.keys(JSON.parse(text) as object).sort(), JSON.stringify(body)).toEqual(
        ["engine", "model", ..."changes" in body ? ["requests"] : [], "role", "scope", "sources", "targetId", "values"]);
    }
  });

  it("a save plans the scope's own write; null removes; bad text, a part, or an older-engine funnel is refused; nothing is written", async () => {
    const f = await setup({ newer: true });
    const themeBefore = await savedTheme(f);
    const funnelBefore = storedFunnelTheme(f);
    const saved = await json<Record<string, unknown>>(await plan(f, { scope: "funnel", targetId: f.funnel, customStyling: CSS }), "save");
    expect(saved["requests"]).toEqual([{ method: "PUT", url: `${API}/funnels/${f.funnel}/theme`, body: { looks: { custom_styling: CSS } } }]);
    expect(saved["customStyling"]).toBe(null);
    const theme = await json<Record<string, unknown>>(await plan(f, { scope: "theme", targetId: f.themeId, customStyling: null }), "clear");
    expect((theme["requests"] as { method: string }[]).map(r => r.method)).toEqual(["PATCH"]);
    const status = async (body: unknown) => (await plan(f, body)).status;
    expect(await status({ scope: "funnel", targetId: f.funnel, customStyling: 4 })).toBe(400);
    expect(await status({ scope: "funnel", targetId: f.funnel, customStyling: "x".repeat(20_001) })).toBe(400);
    expect(await status({ scope: "funnel", targetId: f.funnel, customStyling: CSS, role: "answer_card", changes: { "box.corners.all": 4 } })).toBe(400);
    expect(await status({ scope: "part", targetId: "1", part: { partType: "Headline", partIndex: 0 }, customStyling: CSS })).toBe(400);
    const older = await setup({ newer: false });
    expect((await plan(older, { scope: "funnel", targetId: older.funnel, customStyling: CSS })).status).toBe(409);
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
    expect(held(host, "box.corners.all")).toBe("12"); // the row shows the desktop value …
    one(row, "data-look-desktop").fire("click");
    expect(held(host, "box.corners.all")).toBe("10"); // … and the phone value again
    expect(held(host, "text.size")).toContain("18");
    // Design (plan v2 section 6 F1): a click on any tab shows its controls and no others, and an edit does not change the tab.
    for (const group of Object.keys(GROUPS)) {
      press(host, group);
      expect(openGroups(host)).toEqual(group === "motion" ? [] : [group]); // an answer card moves with its list: the tab says so
      if (group === "motion") expect(walk(host).some(n => n.getAttribute("data-look-empty") !== null)).toBe(true);
    }
    press(host, "box");
    one(one(host, "data-look-key", "box.corners.all"), "data-look-reset").fire("click");
    expect(openGroups(host)).toEqual(["box"]);
  });
});

// The tab row by keyboard, and what each helper hands a control kind (kinds/index.ts KindHelpers). The values are made up.
describe("look tabs by keyboard and the control-kind helpers (WI-39)", () => {
  type Ctx = Record<string, any>;
  /** Draws answer_card with one kind written here, next to the built-in "field"; returns the host and every value written. */
  function drawKind(kind: string, render: (ctx: Ctx) => void, values: Record<string, unknown> = {}, grey: Record<string, unknown> = {}) {
    const doc = fakeDocument();
    const host = doc.createElement("div");
    const written: [string, unknown][] = [];
    const summary = () => "";
    lookTabs(host, { role: "answer_card", model: lookPanelRole("answer_card"), values, grey,
      kinds: { field: { render: (ctx: Ctx) => ctx.helpers.field(ctx), summary }, [kind]: { render, summary } },
      onChange: (key, value) => { written.push([key, value]); } });
    return { doc, host, written, row: (key: string) => one(host, "data-look-key", key) };
  }
  /** The row's one input or list, looked up again each time: an edit redraws the row. */
  function only(row: Node, tag: "INPUT" | "SELECT"): Node {
    const found = walk(row).filter(n => n.tagName === tag);
    if (found.length !== 1) throw new Error(`expected one ${tag} in the row, found ${found.length}`);
    return found[0]!;
  }
  function enter(node: Node, value: string): void { node.value = value; node.fire("change"); }
  /** The words of a list's picked choice. */
  const picked = (list: Node) => list.children.find(n => n.value === list.value)?.textContent;
  /** Picks a list's choice by the words a person reads. */
  function choose(list: Node, label: string): void {
    const choice = list.children.filter(n => n.textContent === label);
    if (choice.length !== 1) throw new Error(`no single choice "${label}" in ${list.children.map(n => n.textContent).join(" | ")}`);
    enter(list, choice[0]!.value);
  }

  it("ArrowRight and ArrowLeft open and focus the next and previous tab, and wrap around at the ends", () => {
    const { doc, host, written } = drawKind("none", () => {});
    const order = Object.keys(GROUPS);
    const tab = (group: string) => one(host, "data-look-tab-toggle", group);
    const go = (from: string, key: string, to: string) => {
      let kept = false;
      tab(from).fire("keydown", { key, preventDefault: () => { kept = true; } });
      expect({ from, key, open: openGroups(host), focus: (doc as { activeElement?: Node }).activeElement?.getAttribute("data-look-tab-toggle"), kept })
        .toEqual({ from, key, open: to === "motion" ? [] : [to], focus: to, kept: true });
      expect(order.filter(g => tab(g).getAttribute("aria-expanded") === "true")).toEqual([to]);
    };
    expect(openGroups(host)).toEqual([order[0]]);
    order.forEach((group, i) => go(group, "ArrowRight", order[(i + 1) % order.length]!)); // the last step goes Motion → Box
    [...order.keys()].map(i => (order.length - i) % order.length)
      .forEach(i => go(order[i]!, "ArrowLeft", order[(i + order.length - 1) % order.length]!)); // the first step goes Box → Motion
    let kept = false; // another key is left to the browser
    tab("box").fire("keydown", { key: "ArrowDown", preventDefault: () => { kept = true; } });
    expect([openGroups(host), kept]).toEqual([["box"], false]);
    expect(written).toEqual([]);
  });

  it("number box: writes the number with the unit its value is stored in, or the unit the kind asks for; empty = not set", () => {
    const boxes = (ctx: Ctx) => ctx.field.appendChild(ctx.helpers.numberInput(ctx));
    const own = drawKind("switch", boxes, { "size.width": "50%", "text.letter_spacing": "0.02em", "size.max_width": 640 }, { "text.line_height": "1.3x" });
    const box = (key: string) => only(own.row(key), "INPUT");
    expect([box("size.width").value, box("size.width").getAttribute("max"), box("text.letter_spacing").value]).toEqual(["50", "100", "0.02"]);
    enter(box("size.width"), "60");
    enter(box("text.letter_spacing"), "0.05");
    enter(box("size.max_width"), "320");
    enter(box("text.line_height"), "1.5"); // nothing set here: the unit of the theme's value
    enter(box("size.width"), "");
    expect(own.written).toEqual([["size.width", "60%"], ["text.letter_spacing", "0.05em"], ["size.max_width", 320], ["text.line_height", "1.5x"], ["size.width", null]]);

    const px = drawKind("switch", ctx => ctx.field.appendChild(ctx.helpers.numberInput(ctx, { unit: "px" })), { "size.width": "50%" });
    const width = () => only(px.row("size.width"), "INPUT");
    expect([width().value, width().getAttribute("max")]).toEqual(["", "2000"]); // 50% is not 50 px
    enter(width(), "320");
    expect(px.written).toEqual([["size.width", "320px"]]);
    expect(width().value).toBe("320");

    const plain = drawKind("number", boxes, { "box.corners.all": 8 });
    enter(only(plain.row("box.corners.all"), "INPUT"), "12");
    expect(plain.written).toEqual([["box.corners.all", 12]]);
  });

  it("list: writes the picked choice, true or false for a yes/no value, and null for the empty choice", () => {
    const list = (ctx: Ctx) => ctx.field.appendChild(ctx.helpers.select(ctx));
    const words = drawKind("select", list, { "text.case": "upper" }, { "text.align": "center" });
    const at = (key: string) => only(words.row(key), "SELECT");
    expect(at("text.case").children.map(n => n.textContent)).toEqual(["Not set", "none", "upper", "lower", "title"]);
    expect(picked(at("text.case"))).toBe("upper");
    expect(picked(at("text.align"))).toBe("Theme: center");
    choose(at("text.case"), "title");
    choose(at("text.case"), "Not set");
    expect(words.written).toEqual([["text.case", "title"], ["text.case", null]]);

    const yesNo = drawKind("toggle", list, { "text.italic": false });
    const italic = () => only(yesNo.row("text.italic"), "SELECT");
    expect(picked(italic())).toBe("No");
    choose(italic(), "Yes");
    choose(italic(), "No");
    expect(yesNo.written).toEqual([["text.italic", true], ["text.italic", false]]);
  });

  it("swatch: writes a theme colour by its name or a hex in capitals; a half-typed hex writes nothing; empty = not set", () => {
    const { row, written } = drawKind("colour", ctx => ctx.field.appendChild(ctx.helpers.swatch(ctx)), { "box.fill.colour": "accent" });
    const roles = () => only(row("box.fill.colour"), "SELECT");
    const hex = () => only(row("box.fill.colour"), "INPUT");
    expect([roles().value, hex().value]).toEqual(["accent", ""]);
    choose(roles(), "text muted");
    enter(hex(), "#12ab");
    enter(hex(), "#12abef");
    expect([roles().value, hex().value]).toEqual(["", "#12ABEF"]);
    enter(hex(), "");
    expect(written).toEqual([["box.fill.colour", "text_muted"], ["box.fill.colour", "#12ABEF"], ["box.fill.colour", null]]);
  });

  it("a theme value that is a colour code shows as \"Theme: own colour\" in the empty list, never as the code", () => {
    const grey = { "box.fill.colour": "#0F1F3D14" };
    for (const kind of ["none", "colour"]) { // the built-in control, and a kind that asks for the swatch
      const { row } = drawKind(kind, ctx => ctx.field.appendChild(ctx.helpers.swatch(ctx)), {}, grey);
      const list = only(row("box.fill.colour"), "SELECT");
      expect([kind, picked(list), list.children.map(n => n.textContent).filter(text => text.includes("#"))]).toEqual([kind, "Theme: own colour", []]);
    }
  });

  it("chips: one choice writes its value; several choices write a list that grows and shrinks, and null when it is empty", () => {
    const pressed = (row: Node) => having(row, "data-look-chip").filter(n => n.getAttribute("aria-pressed") === "true").map(n => n.textContent);
    const chip = (row: Node, label: string) => one(row, "data-look-chip", label).fire("click");
    const single = drawKind("select", ctx => ctx.field.appendChild(ctx.helpers.chips(ctx, {})), { "text.case": "upper" });
    expect(pressed(single.row("text.case"))).toEqual(["upper"]);
    chip(single.row("text.case"), "lower");
    expect(pressed(single.row("text.case"))).toEqual(["lower"]);
    expect(single.written).toEqual([["text.case", "lower"]]);

    const several = drawKind("select", ctx => ctx.field.appendChild(ctx.helpers.chips(ctx, { multi: true })));
    for (const label of ["lower", "upper", "lower", "upper"]) chip(several.row("text.case"), label);
    expect(several.written).toEqual([["text.case", ["lower"]], ["text.case", ["lower", "upper"]], ["text.case", ["upper"]], ["text.case", null]]);
    expect(pressed(several.row("text.case"))).toEqual([]);
  });

  it("desktop switch: a kind places the row's one switch in its own field; it turns the kind to the desktop value and back", () => {
    const widths: string[] = [];
    const { row, written } = drawKind("number", ctx => {
      if (ctx.control.key === "box.corners.all") widths.push(ctx.widthKey);
      ctx.field.appendChild(ctx.helpers.desktopToggle(ctx));
      ctx.field.appendChild(ctx.helpers.numberInput(ctx));
    }, { "box.corners.all": 8, "box.corners.all@desktop": 16 });
    const corners = row("box.corners.all");
    const toggle = () => one(corners, "data-look-desktop"); // `one` also says it is there once
    const shown = () => [only(corners, "INPUT").value, toggle().getAttribute("aria-pressed"), toggle().parentNode === one(corners, "data-look-input")];
    expect(shown()).toEqual(["8", "false", true]);
    toggle().fire("click");
    expect(shown()).toEqual(["16", "true", true]);
    enter(only(corners, "INPUT"), "20");
    toggle().fire("click");
    expect(shown()).toEqual(["8", "false", true]);
    enter(only(corners, "INPUT"), "9");
    expect(written).toEqual([["box.corners.all@desktop", 20], ["box.corners.all", 9]]);
    expect([widths[0], widths.includes("@desktop"), widths.at(-1)]).toEqual(["", true, ""]);
  });

  it("a kind that breaks: its value gets the built-in control and still writes, and every other row is drawn", () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const { host, row, written } = drawKind("number", ctx => {
        ctx.field.appendChild(ctx.helpers.el("b", {}, "half drawn"));
        throw new Error("planted");
      }, { "box.corners.all": 8 });
      const corners = row("box.corners.all");
      expect(errors).toHaveBeenCalled();
      expect(walk(corners).some(n => n.textContent === "half drawn")).toBe(false);
      expect([only(corners, "INPUT").value, having(corners, "data-look-desktop").length]).toEqual(["8", 1]);
      enter(only(corners, "INPUT"), "12");
      one(corners, "data-look-desktop").fire("click");
      enter(only(corners, "INPUT"), "14");
      choose(only(row("text.case"), "SELECT"), "upper");
      expect(written).toEqual([["box.corners.all", 12], ["box.corners.all@desktop", 14], ["text.case", "upper"]]);
      // The exact field of a value that also has chips stands beside them, first in its tab (S0, REQUESTS file lines 1991 and 2043).
      const besideChips = ["box.corners.all", "box.border.colour", "place.variant", "place.content_align"];
      const wanted = lookPanelRole("answer_card").tabs.flatMap(tab => {
        const keys = tab.keys.map(k => k.key);
        return [...besideChips.filter(key => keys.includes(key)), ...keys.filter(key => !besideChips.includes(key))];
      });
      const drawn = having(host, "data-look-key").filter(n => walk(n).some(c => c.tagName === "INPUT" || c.tagName === "SELECT"));
      expect(drawn.map(n => n.getAttribute("data-look-key"))).toEqual(wanted);
    } finally { errors.mockRestore(); }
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
const BODY_TEXT_SIZE = /^theme-fonts\/sizes\/body-text-size(?:-exact)?$/;
// The named table (spec-fix1d R-i, S2-D3 stop-contradiction 23:18Z): map files whose rows write a kind's values while
// their role field is empty (the role field never names page or header_row). Only empty-role rows are added; it is
// checked against the map files at run time: a missing file, or an entry that matches no empty-role row, fails.
// A role name that is no element kind (no ROLES entry) is linked the same way (lead, 23:30Z): to the kind whose values its
// rows write, or to null with the reason it draws on no offered kind. Every such row must be linked: an unlinked one fails.
const KIND_TABLE: { file?: string; role?: string; control?: RegExp; kind: string | null; why?: string }[] = [
  { file: "theme-header", kind: "header_row" },
  { file: "theme-fonts", kind: "headline" },
  // Both global sizes use scaleFontSizes (designs/theme.ts). Audit the tokens written by funnelChromeCss.
  { file: "theme-fonts", control: BODY_TEXT_SIZE, kind: "sub_line" }, // subheadline.fontSize before the 15px override
  { file: "theme-fonts", control: BODY_TEXT_SIZE, kind: "field_label" }, // subheadline.fontSize on both label selectors
  { file: "theme-fonts", control: BODY_TEXT_SIZE, kind: "helper_text" }, // validation.errorFontSize
  { file: "theme-fonts", control: BODY_TEXT_SIZE, kind: "highlight" },
  { file: "part-number", control: /^part-number\/style\/(selected-unit-background|switch-text-size|switch-text-weight)$/, kind: "unit_switch" },
  // primaryButton.fontSize on .lg-btn covers answer buttons and a pinned Continue button.
  { file: "theme-fonts", control: BODY_TEXT_SIZE, kind: "answer_card" },
  { file: "theme-fonts", control: BODY_TEXT_SIZE, kind: "answer_text" }, // also iconCard.titleFontSize on both title spans
  { file: "theme-fonts", control: BODY_TEXT_SIZE, kind: "pinned_bar" },
  { file: "part-text", kind: "headline" },
  // The page background group's own rows (not its content-area or back-button sub-groups).
  { file: "theme-frame", control: /^theme-frame\/background\/[^/]+$/, kind: "page" },
  { role: "frame_background", control: /^theme-frame\/background\/(colour|style)$/, kind: "page" },
  { role: "frame_background", control: /^screen-settings\/look\/background$/, kind: null, why: "a per-screen background is no offered kind's element until frame_background lands" },
  { role: "frame_background", control: /\/content-area\/width-on-desktop$/, kind: "column" },
  { role: "answer_tick", kind: "answer_card", why: "the tick is drawn on the answer card (its picked state)" },
  { role: "back_button", kind: null, why: "the back button is no offered kind's element" },
  { role: "answer_list", kind: null, why: "the answer list's layout (per row, width, gap, list height, entrance) is no offered kind's element" },
];
const tableRows = (e: (typeof KIND_TABLE)[number]) => MAP_READ.filter(r => (e.role !== undefined ? r.role === e.role : r.file === e.file
  && r.role === "") && (!e.control || e.control.test(r.control)));
/** A kind's rows: those whose role is the kind, plus the empty-role rows the table links to it. */
const rowsOf = (role: string) => [...MAP_READ.filter(r => r.role === role), ...KIND_TABLE.filter(e => e.kind === role).flatMap(tableRows)];

/** S0, REQUESTS file line 1933: an old control is hidden only when its row is a mapped look that draws it. These four rows are not mapped, so they stay. */
const NOT_MAPPED: Record<string, string[]> = {
  headline: ["part-text/style/more-placement/pull-up-over-the-part-above"],
  unit_switch: ["selected-unit-background", "switch-text-size", "switch-text-weight"].map(id => `part-number/style/${id}`),
};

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

function drawnKindValues(html: string) {
  const elements = parseDom(html);
  const rules: Rule[] = [];
  for (const sheet of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) {
    // Desktop canvas. The paint helper expects quoted attribute values in selectors.
    for (const rule of parse(sheet[1]!).nodes) {
      if (rule.type !== "rule") continue;
      const decls = new Map<string, string>();
      rule.walkDecls(d => { decls.set(d.prop, d.value + (d.important ? "!important" : "")); });
      rules.push({ selectors: rule.selectors.map(s => s.replace(/=([\w-]+)\]/g, '="$1"]')), decls });
    }
  }
  const styles = (selector: string) => {
    const matches = elements.filter(el => specIfMatches(selector, el, elements));
    expect(matches, selector).toHaveLength(1);
    return computedStyle(rules, matches[0]!, elements);
  };
  const word = styles("h1.lg-headline strong.lg-text-hl");
  const button = styles('[data-l2-units] > button[aria-pressed="true"]');
  const units = styles("[data-l2-units]");
  // A strong inherits size by default. A button needs the switch's explicit font inheritance.
  expect(button.get("font")?.value).toBe("inherit");
  return {
    highlight: word.get("font-size")?.value ?? styles("h1.lg-headline").get("font-size")?.value,
    background: button.get("background")?.value,
    size: button.get("font-size")?.value ?? units.get("font-size")?.value,
    weight: button.get("font-weight")?.value ?? units.get("font-weight")?.value,
  };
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
    // A kind whose rows wait for their proof run has none yet; their old controls stay in the editor (HO-109).
    const waiting = (role: string) => role === "link" ? MAP_READ.filter(r => r.kind === "" && /^part-legal\/style\/link/.test(r.control)) : [];
    for (const role of KINDS) expect(rowsOf(role).length + waiting(role).length, role).toBeGreaterThan(0);
  });

  it("the class: each kind using a scaled font-size token receives both global size rows", () => {
    const roles = ["headline", "sub_line", "helper_text", "field_label", "answer_card", "answer_text", "pinned_bar", "highlight"];
    for (const [control, path] of [
      ["theme-fonts/sizes/body-text-size", "typography.size"],
      ["theme-fonts/sizes/body-text-size-exact", "typography.base_px"],
    ] as const) {
      const row = MAP_READ.find(r => r.control === control);
      expect(row, control).toMatchObject({ file: "theme-fonts", role: "", binding: { path } });
      for (const role of roles) expect(rowsOf(role), `${role} ${control}`).toContain(row);
    }
  });

  it("the linked controls change the drawn highlight and picked unit_switch button", async () => {
    const h = await b3Setup();
    h.reset();
    const design = h.today.design();
    const defaults = { switch_active: "own_112233", switch_size: 13, switch_weight: 400 };
    const draw = (size: "s" | "l", appearance = defaults) => {
      h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?")
        .run(JSON.stringify({ typography: { size } }), h.a.id);
      const theme = resolveTokens(design, h.themeJson(h.a));
      return drawnKindValues(h.today.canvas({ components: [
        { type: "QuestionHeadline", question_id: "heading", props: { text: "Choose units", dyn: { highlight: { words: ["units"] } } } },
        { type: "NumberInputQuestion", question_id: "length", internal_field: "length", props: { min: 0, max: 100, dyn: {
          units: { pair: "cm_ftin", start: "a" }, field_appearance: appearance,
        } } },
      ] }, design, undefined, theme));
    };
    try {
      const before = draw("s");
      expect([before.highlight, draw("l").highlight], "body-text-size").toEqual(["27.9px", "34.1px"]);
      expect([before.background, draw("s", { ...defaults, switch_active: "own_445566" }).background],
        "selected-unit-background").toEqual(["#112233", "#445566"]);
      expect([before.size, draw("s", { ...defaults, switch_size: 19 }).size], "switch-text-size").toEqual(["13px", "19px"]);
      expect([before.weight, draw("s", { ...defaults, switch_weight: 700 }).weight], "switch-text-weight").toEqual(["400", "700"]);
    } finally {
      h.reset();
    }
  }, 120_000);

  for (const role of KINDS) {
    it(`${role}: every old control writing its values is a look row, an R-b behaviour row, or hidden while a look for it is stored`, async () => {
      const report = kindReport(role, rowsOf(role), await drawEditor());
      console.log(report.line);
      expect(report.failing, `${role}: old controls still shown while the funnel stores a look for ${role}`).toEqual(NOT_MAPPED[role] ?? []);
    }, 120_000);
  }
});

// ---------------------------------------------------------------------------------------------------------------------
// CR-S6-11: the plan route at part scope (targetId = section id, part = { partType, partIndex } in document order,
// funnelId = the funnel the section is edited in). Over the fixture database (b3Setup): a newer-engine funnel that places
// a section with a top-level headline part. The part keeps its own colour (node.look) and an old exact-size field at
// part level; the funnel keeps its own headline size. values = the part's own; grey = what the funnel draws (the funnel
// scope's values); sources name the part level for the part's own keys only; a change plans the section PATCH with the
// section revision as If-Match; an older-engine funnel refuses changes; bad parts answer 400/404; nothing is written.
type PartFx = {
  h: Awaited<ReturnType<typeof b3Setup>>; funnel: string; classic: string; sectionId: string; sectionRowId: number;
  partType: string; partIndex: number; nodePath: number[];
};
/** The node paths of every `type` node in the section's components, in document (pre-)order. */
function pathsOfType(list: unknown, type: string, at: number[] = [], out: number[][] = []): number[][] {
  if (!Array.isArray(list)) return out;
  list.forEach((n, i) => {
    if (n === null || typeof n !== "object") return;
    const node = n as Record<string, unknown>;
    if (node["type"] === type) out.push([...at, i]);
    pathsOfType(node["children"], type, [...at, i], out);
  });
  return out;
}
let partFx: Promise<PartFx> | undefined;
function partSetup(): Promise<PartFx> {
  return partFx ??= (async () => {
    const h = await b3Setup();
    h.reset();
    const dynOf = async (id: string) =>
      (JSON.parse((await adminCall(h.env, "GET", `/funnels/${encodeURIComponent(id)}/engine`)).text) as { dyn_engine?: boolean }).dyn_engine;
    const funnels = h.db.prepare("SELECT id, public_id FROM leadgen_funnels ORDER BY id").all() as { id: number; public_id: string }[];
    let found: Omit<PartFx, "h" | "classic"> | undefined;
    let classic: string | undefined;
    for (const f of funnels) {
      const dyn = await dynOf(f.public_id);
      if (dyn === false) { classic ??= f.public_id; continue; }
      if (found || dyn !== true) continue;
      const rows = h.db.prepare(`SELECT DISTINCT s.id, s.public_id, s.content_json FROM leadgen_sections s
        JOIN leadgen_funnel_variant_sections vs ON vs.section_id = s.id JOIN leadgen_funnel_variants v ON v.id = vs.variant_id
        WHERE v.funnel_id = ? ORDER BY s.id`).all(f.id) as { id: number; public_id: string; content_json: string }[];
      for (const row of rows) {
        const comps = (JSON.parse(row.content_json) as { components?: Record<string, unknown>[] }).components ?? [];
        const i = comps.findIndex(n => lookEntryOf(PART_LOOK_TYPES, n) === "part-headline");
        if (i < 0) continue;
        const partType = String(comps[i]!["type"]);
        const partIndex = pathsOfType(comps, partType).findIndex(p => p.length === 1 && p[0] === i);
        found = { funnel: f.public_id, sectionId: row.public_id, sectionRowId: row.id, partType, partIndex, nodePath: [i] };
        break;
      }
    }
    if (!found || classic === undefined) throw new Error("fixture: a newer-engine funnel with a headline part, and an older-engine funnel");
    // The part's own values: a new key (colour) and an old field at part level (exact size 20, mapped to text.size).
    const row = h.db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(found.sectionRowId) as { content_json: string };
    const content = JSON.parse(row.content_json) as { components: Record<string, unknown>[] };
    const node = content.components[found.nodePath[0]!]!;
    const props = node["props"] !== null && typeof node["props"] === "object" ? node["props"] as Record<string, unknown> : {};
    node["props"] = { ...props, dyn: { title_appearance: { size_px: 20 } } };
    node["look"] = { headline: { "text.colour": "#112233" } };
    h.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(JSON.stringify(content), found.sectionRowId);
    // The funnel's own headline size (the grey value).
    const put = await adminCall(h.env, "PUT", `/funnels/${encodeURIComponent(found.funnel)}/theme`, { looks: { headline: { "text.size": 30 } } });
    if (put.status !== 200) throw new Error(`storing the funnel looks: HTTP ${put.status} ${put.text}`);
    return { h, classic, ...found };
  })();
}
/** Every stored row of every table and the KV store, as one text (row counts and bytes). */
function storedState(h: PartFx["h"]): { counts: Record<string, number>; bytes: string } {
  const tables = (h.db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all() as { name: string }[]).map(t => t.name);
  const rows = Object.fromEntries(tables.map(t => [t, h.db.prepare(`SELECT * FROM "${t}"`).all()]));
  return {
    counts: Object.fromEntries(tables.map(t => [t, (rows[t] as unknown[]).length])),
    bytes: JSON.stringify({ rows, kv: [...h.store.entries()].sort() }),
  };
}
const partBody = (fx: PartFx, extra: Record<string, unknown> = {}) =>
  ({ scope: "part", targetId: fx.sectionId, part: { partType: fx.partType, partIndex: fx.partIndex }, funnelId: fx.funnel, ...extra });
const planIn = async (fx: PartFx, body: unknown) => {
  const res = await adminCall(fx.h.env, "POST", "/looks/plan", body);
  return { status: res.status, body: JSON.parse(res.text) as Record<string, unknown> };
};
/** Run `body` with a new section holding one plain (older-engine) part, placed in both the older- and the newer-engine
 *  funnel (one placement row on each funnel's first variant), then remove the rows and the section. */
async function withSharedOlderSection(fx: PartFx, body: (shared: { sectionId: string; part: { partType: string; partIndex: number } }) => Promise<void>): Promise<void> {
  const db = fx.h.db;
  const cols = (db.prepare("PRAGMA table_info(leadgen_sections)").all() as { name: string }[]).map(c => c.name).filter(c => c !== "id");
  const src = db.prepare("SELECT * FROM leadgen_sections WHERE id = ?").get(fx.sectionRowId) as Record<string, unknown>;
  const publicId = `${String(src["public_id"]).slice(0, -1)}${String(src["public_id"]).endsWith("z") ? "y" : "z"}`;
  const partType = "DropdownQuestion";
  const values: Record<string, unknown> = { ...src, public_id: publicId, content_json: JSON.stringify({ components: [{ type: partType, question_id: "q_shared", props: {} }] }) };
  const made = db.prepare(`INSERT INTO leadgen_sections (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`).run(...cols.map(c => values[c]));
  const variantOf = (funnel: string) => (db.prepare(`SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id
    WHERE f.public_id = ? ORDER BY v.id LIMIT 1`).get(funnel) as { id: number }).id;
  const place = db.prepare("INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) VALUES (?, ?, 999)");
  const rows = [place.run(variantOf(fx.classic), made.lastInsertRowid), place.run(variantOf(fx.funnel), made.lastInsertRowid)];
  // The section is named by its row id (the route takes a row id or a public id).
  try { await body({ sectionId: String(made.lastInsertRowid), part: { partType, partIndex: 0 } }); } finally {
    for (const r of rows) db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE id = ?").run(r.lastInsertRowid);
    db.prepare("DELETE FROM leadgen_sections WHERE id = ?").run(made.lastInsertRowid);
  }
}
/** Run `body` with no placement of the section (every placement row taken out), then put them back as they were. */
async function withoutPlacements(fx: PartFx, body: () => Promise<void>): Promise<void> {
  const rows = fx.h.db.prepare("SELECT * FROM leadgen_funnel_variant_sections WHERE section_id = ?").all(fx.sectionRowId) as Record<string, unknown>[];
  fx.h.db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id = ?").run(fx.sectionRowId);
  try { await body(); } finally {
    for (const r of rows) {
      const cols = Object.keys(r);
      fx.h.db.prepare(`INSERT INTO leadgen_funnel_variant_sections (${cols.join(", ")}) VALUES (${cols.map(() => "?").join(", ")})`)
        .run(...cols.map(c => r[c]));
    }
  }
}
/** The grey rule: grey is what the funnel draws for the role (the funnel scope's values), never the part's own. */
function greyProblems(grey: unknown, funnelValues: unknown): string[] {
  const problems: string[] = [];
  if (!isDeepStrictEqual(grey, funnelValues)) problems.push(`grey ${JSON.stringify(grey)} is not what the funnel draws ${JSON.stringify(funnelValues)}`);
  const g = (grey ?? {}) as Record<string, unknown>;
  if (g["text.size"] !== 30) problems.push(`grey text.size is ${JSON.stringify(g["text.size"])}, not the funnel's own 30`);
  if (g["text.colour"] === "#112233") problems.push("grey shows the part's own colour");
  return problems;
}

describe.skipIf(!hasSqlite)("plan route: part scope (CR-S6-11)", () => {
  it("theme and funnel scopes answer as before (no grey, no part)", async () => {
    const fx = await partSetup();
    const funnel = await planIn(fx, { scope: "funnel", targetId: fx.funnel, role: "headline" });
    expect(funnel.status).toBe(200);
    expect(Object.keys(funnel.body).sort()).toEqual(["engine", "model", "role", "scope", "sources", "targetId", "values"]);
    expect((funnel.body["values"] as Record<string, unknown>)["text.size"]).toBe(30);
    const theme = await planIn(fx, { scope: "theme", targetId: fx.h.themeId, role: "headline" });
    expect(theme.status).toBe(200);
    expect(Object.keys(theme.body).sort()).toEqual(["engine", "model", "role", "scope", "sources", "targetId", "values"]);
  }, 120_000);

  it("values = the part's own keys and old fields; grey = what the funnel draws; sources name the part level for its own keys", async () => {
    const fx = await partSetup();
    const funnelValues = (await planIn(fx, { scope: "funnel", targetId: fx.funnel, role: "headline" })).body["values"];
    const reply = await planIn(fx, partBody(fx, { role: "headline" }));
    expect(reply.status).toBe(200);
    expect(Object.keys(reply.body).sort()).toEqual(
      ["engine", "funnelId", "grey", "model", "part", "role", "scope", "sources", "targetId", "values"]);
    expect(reply.body).toMatchObject({ scope: "part", targetId: fx.sectionId, engine: "dyn", funnelId: fx.funnel, role: "headline",
      part: { partType: fx.partType, partIndex: fx.partIndex }, model: lookPanelRole("headline") });
    expect(reply.body["values"]).toEqual({ "text.colour": "#112233", "text.size": 20 });
    expect(greyProblems(reply.body["grey"], funnelValues)).toEqual([]);
    const sources = reply.body["sources"] as Record<string, { from: string; level?: string; control?: string }>;
    expect(sources["text.colour"]).toEqual({ from: "part" });
    expect(sources["text.size"]).toEqual({ from: "old", level: "part", control: "part-headline/style/exact-size" });
    const values = reply.body["values"] as Record<string, unknown>;
    const grey = reply.body["grey"] as Record<string, unknown>;
    expect(Object.keys(sources).sort()).toEqual([...new Set([...Object.keys(values), ...Object.keys(grey)])].sort());
    for (const [key, source] of Object.entries(sources)) {
      expect(source.from === "part" || source.level === "part", key).toBe(Object.hasOwn(values, key));
    }
  }, 120_000);

  it("changes plan the section PATCH with the section revision as If-Match; nothing is written", async () => {
    const fx = await partSetup();
    const before = storedState(fx.h);
    const etag = (await admin.request(`${API}/sections/${fx.sectionId}`, {}, fx.h.env)).headers.get("ETag");
    expect(etag).toBeTruthy();
    const reply = await planIn(fx, partBody(fx, { role: "headline", changes: { "text.size": 24 } }));
    expect(reply.status).toBe(200);
    const requests = reply.body["requests"] as { method: string; url: string; body: Record<string, unknown>; headers?: Record<string, string> }[];
    expect(requests.length).toBe(1);
    expect(requests[0]).toMatchObject({ method: "PATCH", url: `${API}/sections/${fx.sectionId}`, headers: { "If-Match": etag } });
    let node: unknown = requests[0]!.body["content_json"];
    for (const i of fx.nodePath) node = ((node as Record<string, unknown>)[node === requests[0]!.body["content_json"] ? "components" : "children"] as unknown[])[i];
    expect((node as Record<string, unknown>)["look"]).toEqual({ headline: { "text.colour": "#112233", "text.size": 24 } });
    expect(((node as { props: { dyn: Record<string, unknown> } }).props.dyn)["title_appearance"] ?? {}).not.toHaveProperty("size_px");
    const after = storedState(fx.h);
    expect(after.counts).toEqual(before.counts);
    expect(after.bytes === before.bytes).toBe(true);
  }, 120_000);

  it("changes follow the section save's rule: refused (409) unless at least one funnel uses the section and every one runs the newer engine", async () => {
    const fx = await partSetup();
    const before = storedState(fx.h);
    const change = { role: "headline", changes: { "text.size": 24 } };
    // A section of the older-engine funnel, also placed in the newer one: read from either funnel, changes refused from
    // both (the section save writes no part look while any funnel using it runs the older engine).
    await withSharedOlderSection(fx, async shared => {
      const body = (extra: Record<string, unknown>) => ({ scope: "part", targetId: shared.sectionId, part: shared.part, ...extra });
      const read = await planIn(fx, body({ role: "headline", funnelId: fx.classic }));
      expect(read.status).toBe(200);
      expect(read.body["engine"]).toBe("classic");
      for (const funnelId of [fx.classic, fx.funnel]) {
        const refused = await planIn(fx, body({ ...change, funnelId }));
        expect(refused.status, funnelId).toBe(409);
        expect(refused.body, funnelId).toEqual({ error: OLDER_ENGINE_REFUSAL });
      }
    });
    // No funnel uses the section: read, changes refused (the save writes no part look there).
    await withoutPlacements(fx, async () => {
      const { funnelId: _f, ...unnamed } = partBody(fx, change);
      const refused = await planIn(fx, unnamed);
      expect(refused.status).toBe(409);
      expect(refused.body).toEqual({ error: NO_FUNNEL_REFUSAL });
    });
    expect(storedState(fx.h).bytes === before.bytes).toBe(true);
  }, 120_000);

  it("a funnelId that does not use the section answers 400 (grey and engine come only from a funnel that places it)", async () => {
    const fx = await partSetup();
    const r = await planIn(fx, partBody(fx, { role: "headline", funnelId: fx.classic }));
    expect(r.status).toBe(400);
    expect(r.body["fields"]).toHaveProperty("funnelId");
    expect(String(r.body["error"])).toMatch(/^[A-Z].*\.$/);
  }, 120_000);

  it("a bad part answers 400 or 404 in plain English; a funnel is named or found from the section; nothing is written", async () => {
    const fx = await partSetup();
    const before = storedState(fx.h);
    const part = (p: unknown) => ({ ...partBody(fx, { role: "headline" }), part: p });
    for (const p of [undefined, null, "Headline", { partType: fx.partType }, { partType: "", partIndex: 0 },
      { partType: fx.partType, partIndex: -1 }, { partType: fx.partType, partIndex: 1.5 }, { partType: fx.partType, partIndex: "0" }]) {
      const r = await planIn(fx, part(p));
      expect(r.status, JSON.stringify(p)).toBe(400);
      expect(r.body["fields"], JSON.stringify(p)).toHaveProperty("part");
      expect(String(r.body["error"])).toMatch(/^[A-Z].*[.)]$/);
    }
    for (const p of [{ partType: fx.partType, partIndex: 999 }, { partType: "NoSuchPartType", partIndex: 0 }]) {
      const r = await planIn(fx, part(p));
      expect(r.status, JSON.stringify(p)).toBe(404);
      expect(String(r.body["error"])).toMatch(/^This section has .* part/);
    }
    const noSection = await planIn(fx, { ...part({ partType: fx.partType, partIndex: 0 }), targetId: "lgs_00000000000000000000000000" });
    expect(noSection.status).toBe(404);
    const noFunnel = await planIn(fx, { ...partBody(fx, { role: "headline" }), funnelId: "lgf_00000000000000000000000000" });
    expect(noFunnel.status).toBe(404);
    expect((await planIn(fx, partBody(fx, { funnelId: 7 }))).status).toBe(400);
    // No funnelId: the one funnel that places the section, else the editor must say which.
    const placing = await affectedFunnels(fx.h.env.DB, { sections: [{ id: fx.sectionRowId } as LeadgenSectionRow] });
    const { funnelId: _named, ...unnamed } = partBody(fx, { role: "headline" });
    const found = await planIn(fx, unnamed);
    if (placing.length === 1) {
      expect(found.status).toBe(200);
      expect(found.body["funnelId"]).toBe(fx.funnel);
    } else {
      expect(found.status).toBe(400);
      expect(found.body["fields"]).toHaveProperty("funnelId");
    }
    expect(storedState(fx.h).bytes === before.bytes).toBe(true);
  }, 120_000);

  it("planted: a grey computed with the part's own level on top fails the grey rule", async () => {
    const fx = await partSetup();
    const funnelValues = (await planIn(fx, { scope: "funnel", targetId: fx.funnel, role: "headline" })).body["values"];
    const reply = await planIn(fx, partBody(fx, { role: "headline" }));
    // A copy of the grey computation that keeps the part level (part > funnel > theme per key = values over grey).
    const plantedGrey = { ...(reply.body["grey"] as Record<string, unknown>), ...(reply.body["values"] as Record<string, unknown>) };
    expect(greyProblems(plantedGrey, funnelValues).length).toBeGreaterThan(0);
  }, 120_000);
});
