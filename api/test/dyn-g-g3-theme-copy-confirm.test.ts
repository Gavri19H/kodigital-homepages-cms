// Gap-fix task G-G3 (follow-up to G2 item 1; ruling R9 + R12): the quote's
// Themes-tab rail save turns an applied saved theme into this quote's own
// inline copy, and that copy cannot carry the theme's Motion, Pop-ups,
// Visuals and Checkout settings. Before that copy is made, the operator is
// asked in plain words, with Continue / Cancel. Cancel = no save, nothing
// changes. The question names every setting that the inline copy will lose.
//
// Driven by EXECUTING the real served island script (renderThemesTabPanel) in
// a node:vm context whose fetch is wired into the REAL admin router over a
// real node:sqlite D1 + in-memory KV: the theme record, its dyn groups and the
// funnel's stored theme are produced and read back by the real handlers.

import { describe, expect, it } from "vitest";
import { runInNewContext } from "node:vm";

import admin from "../src/admin/router";
import { renderThemesTabPanel } from "../src/admin/leadgen/quotes-tabs/themes";
import { mintPublicId } from "../src/leadgen/ids";
import type { Env } from "../src/env";
import { createDb, env as sqliteEnv, hasSqlite } from "./helpers/x06-a2-sqlite";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

const API = "/api/admin/leadgen";
// contract C28, L10-02
// contract KEYS.md §9, L8b-41
const CONFIRM_TEXT =
  "Create a copy of this theme for this funnel without Base text size and Motion?";

function memoryKv(): KVNamespace {
  const store = new Map<string, string>();
  return {
    async get(k: string, type?: string) {
      const v = store.get(k) ?? null;
      return v !== null && type === "json" ? JSON.parse(v) : v;
    },
    async getWithMetadata(k: string) {
      return { value: store.get(k) ?? null, metadata: null };
    },
    async put(k: string, v: string) { store.set(k, v); },
    async delete(k: string) { store.delete(k); },
    async list() { return { keys: [...store.keys()].map((name) => ({ name })), list_complete: true, cursor: "" }; },
  } as unknown as KVNamespace;
}

function req(method: string, body?: unknown): RequestInit {
  return {
    method,
    headers: { "content-type": "application/json", Accept: "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
}

async function json<T>(res: Response, label: string): Promise<T> {
  const text = await res.text();
  if (!res.ok) throw new Error(`${label}: HTTP ${res.status} ${text}`);
  return JSON.parse(text) as T;
}

// ---------------------------------------------------------------------------
// Minimal DOM: enough for the island to boot, autosave, and build a dialog.
// ---------------------------------------------------------------------------
type Node = {
  tagName: string;
  className: string;
  textContent: string;
  style: Record<string, string>;
  attrs: Record<string, string>;
  children: Node[];
  listeners: Record<string, Array<(ev: unknown) => void>>;
  firstChild: Node | null;
  value: string;
  focused: boolean;
  appendChild(c: Node): Node;
  removeChild(c: Node): void;
  setAttribute(n: string, v: string): void;
  getAttribute(n: string): string | null;
  removeAttribute(n: string): void;
  addEventListener(k: string, fn: (ev: unknown) => void): void;
  querySelectorAll(): unknown[];
  focus(): void;
};

function makeNode(tagName = "div"): Node {
  const n: Node = {
    tagName: tagName.toUpperCase(),
    className: "",
    textContent: "",
    style: {},
    attrs: {},
    children: [],
    listeners: {},
    firstChild: null,
    value: "",
    focused: false,
    appendChild(c) { n.children.push(c); n.firstChild = n.children[0] ?? null; return c; },
    removeChild(c) { n.children = n.children.filter((x) => x !== c); n.firstChild = n.children[0] ?? null; },
    setAttribute(k, v) { n.attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(n.attrs, k) ? n.attrs[k]! : null; },
    removeAttribute(k) { delete n.attrs[k]; },
    addEventListener(k, fn) { (n.listeners[k] ??= []).push(fn); },
    querySelectorAll: () => [],
    focus() { n.focused = true; },
  };
  return n;
}

function walk(n: Node, out: Node[] = []): Node[] {
  out.push(n);
  for (const c of n.children) walk(c, out);
  return out;
}

type Island = {
  edit(path: string, value: string): void;
  flushTimer(): void;
  settle(): Promise<void>;
  calls: Array<{ url: string; method: string; body: unknown }>;
  dialog(): Node | null;
  click(attr: string): void;
  keydown(key: string): void;
  createdElements(): number;
  noticeText(): string;
};

function bootIsland(env: Env, funnel: string, variant: string, seen?: object, refuse?: () => boolean): Island {
  const html = renderThemesTabPanel(true, [], seen !== undefined);
  const script = html.slice(html.lastIndexOf("<script>") + "<script>".length, html.lastIndexOf("</script>"));
  const calls: Array<{ url: string; method: string; body: unknown }> = [];
  const pending: Array<Promise<unknown>> = [];
  let timerFn: (() => void) | null = null;
  let created = 0;
  const rail = makeNode();
  const body = makeNode("body");
  const byId: Record<string, Node> = {};
  const docListeners: Record<string, Array<(ev: unknown) => void>> = {};
  const editorRoot = {
    getAttribute(n: string) {
      if (n === "data-funnel-public-id") return funnel;
      if (n === "data-variant-public-id") return variant;
      return null;
    },
  };
  const root = { getAttribute: (n: string) => (n === "data-is-control" ? "true" : null), querySelectorAll: () => [] };
  const document = {
    body,
    querySelector(sel: string) {
      if (sel === "[data-lg-themes-tab]") return root;
      if (sel === "#lg-quote-editor") return editorRoot;
      return null;
    },
    getElementById(id: string) {
      if (id === "lg-theme-rail") return rail;
      return (byId[id] ??= makeNode());
    },
    createElement(tag: string) { created += 1; return makeNode(tag); },
    createTextNode: (t: string) => ({ textContent: t }),
    addEventListener(kind: string, fn: (ev: unknown) => void) { (docListeners[kind] ??= []).push(fn); },
  };
  const win = {
    setTimeout(fn: () => void) { timerFn = fn; return 1; },
    clearTimeout() { timerFn = null; },
    __lgThemeSeen: seen && { [funnel]: structuredClone(seen) }, // the funnel tab's script notes it on opening
  };
  const fetchShim = (url: string, init?: RequestInit): Promise<Response> => {
    const method = (init?.method ?? "GET").toUpperCase();
    calls.push({ url, method, body: typeof init?.body === "string" ? JSON.parse(init.body) : null });
    const p = method === "PUT" && refuse?.() ? Promise.resolve(Response.json({ error: "Not saved" }, { status: 400 }))
      : (method === "PUT" && seen ? new Promise(r => setTimeout(r, 5)) : Promise.resolve()).then(() => admin.request(`http://localhost${url}`, init as RequestInit, env));
    pending.push(p);
    return p;
  };
  runInNewContext(script, { document, window: win, fetch: fetchShim, JSON, Object, String, Boolean, Number, Promise, encodeURIComponent });
  const dialog = (): Node | null => {
    for (const n of walk(body)) if (n.getAttribute("data-theme-copy-confirm") !== null) return n;
    return null;
  };
  return {
    edit(path, value) {
      for (const fn of rail.listeners["change"] ?? []) {
        fn({ target: { getAttribute: (n: string) => (n === "data-theme-key" ? path : null), value } });
      }
    },
    flushTimer() { const fn = timerFn; timerFn = null; if (fn !== null) fn(); },
    async settle() {
      for (let i = 0; i < 25; i += 1) {
        await Promise.allSettled(pending.slice());
        await new Promise((r) => setTimeout(r, 0));
      }
    },
    calls,
    dialog,
    click(attr) {
      const d = dialog();
      const btn = d ? walk(d).find((n) => n.getAttribute(attr) !== null) : undefined;
      if (!btn) throw new Error(`no button ${attr}`);
      for (const fn of btn.listeners["click"] ?? []) fn({ target: btn });
    },
    keydown(key) {
      const d = dialog();
      if (!d) throw new Error("no dialog");
      for (const fn of d.listeners["keydown"] ?? []) fn({ key, keyCode: key === "Escape" ? 27 : 0, preventDefault() {} });
    },
    createdElements: () => created,
    noticeText: () => String(byId["lg-theme-canvas-status"]?.textContent ?? ""),
  };
}

async function setup(dyn: Record<string, Record<string, unknown>> | null): Promise<{ env: Env; funnel: string; variant: string; themeId: string }> {
  const sdb = createDb();
  const env = { ...sqliteEnv(sdb), CACHE: memoryKv() } as Env;
  const created = await json<{ funnels: Array<{ public_id: string; variants: Array<{ public_id: string }> }> }>(
    await admin.request(`${API}/quotes`, req("POST", { quote_name: `G3 ${mintPublicId("quote")}`, activity: "quote_funnel", verticals: ["auto"], funnel_name: "Auto" }), env),
    "create quote",
  );
  const funnel = created.funnels[0]!.public_id;
  if (dyn !== null) await markNewerEngine(sdb, funnel); // CR-S2-6: a saved theme with these groups draws on the newer engine
  const variant = created.funnels[0]!.variants[0]!.public_id;
  const theme = await json<{ item: { id: string } }>(
    await admin.request(`${API}/themes`, req("POST", {
      name: "Walk",
      roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
      typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
      controls: { field_height: "large", button_size: "l", corners: "rounded" },
    }), env),
    "create theme",
  );
  if (dyn !== null) {
    await json(await admin.request(`${API}/themes/${theme.item.id}`, req("PATCH", { dyn }), env), "patch dyn");
    const rec = await json<{ item: { dyn?: unknown } }>(await admin.request(`${API}/themes/${theme.item.id}`, req("GET"), env), "read theme");
    expect(rec.item.dyn).toEqual(dyn);
  }
  await json(await admin.request(`${API}/funnels/${funnel}/theme`, req("PUT", { theme_json: { theme_id: theme.item.id } }), env), "apply theme");
  return { env, funnel, variant, themeId: theme.item.id };
}

async function storedTheme(env: Env, funnel: string): Promise<Record<string, unknown>> {
  return (await json<{ theme: Record<string, unknown> }>(await admin.request(`${API}/funnels/${funnel}/theme`, req("GET"), env), "read funnel theme")).theme;
}

const puts = (island: Island) => island.calls.filter((c) => c.method === "PUT");

describe.skipIf(!hasSqlite)("G-G3 - confirm before the rail save copies a saved theme that has Motion / Pop-ups / Visuals / Checkout", () => {
  it("motion set: the plain-words dialog opens BEFORE any save; Cancel saves nothing and the funnel keeps the theme", async () => {
    const { env, funnel, variant, themeId } = await setup({ motion: { speed: "quick" } });
    const island = bootIsland(env, funnel, variant);
    await island.settle();
    island.edit("scales.radius", "round");
    island.flushTimer();
    await island.settle();

    const d = island.dialog();
    expect(d, "dialog shown").not.toBeNull();
    expect(d!.getAttribute("role")).toBe("dialog");
    expect(d!.getAttribute("aria-modal")).toBe("true");
    expect(d!.className).not.toMatch(/lg-hidden/);
    const texts = walk(d!).map((n) => n.textContent);
    expect(texts).toContain(CONFIRM_TEXT);
    expect(walk(d!).find((n) => n.getAttribute("data-theme-copy-continue") !== null)?.textContent).toBe("Continue");
    expect(walk(d!).find((n) => n.getAttribute("data-theme-copy-cancel") !== null)?.textContent).toBe("Cancel");
    expect(puts(island)).toHaveLength(0);

    island.click("data-theme-copy-cancel");
    await island.settle();
    expect(puts(island)).toHaveLength(0);
    expect(island.dialog()!.className).toMatch(/lg-hidden/);
    expect(await storedTheme(env, funnel)).toEqual({ theme_id: themeId });
    expect(island.noticeText()).toBe("");
  });

  it("Continue makes the copy exactly as released (palette carried + the edit)", async () => {
    const { env, funnel, variant } = await setup({ motion: { speed: "quick" } });
    const island = bootIsland(env, funnel, variant);
    await island.settle();
    island.edit("scales.radius", "round");
    island.flushTimer();
    await island.settle();
    expect(puts(island)).toHaveLength(0);
    island.click("data-theme-copy-continue");
    await island.settle();
    expect(puts(island)).toHaveLength(1);
    expect(island.dialog()!.className).toMatch(/lg-hidden/);
    const after = await storedTheme(env, funnel);
    expect(after).not.toHaveProperty("theme_id");
    expect(after).toMatchObject({ palette: { brand_primary: "#0F1F3D" }, scales: { radius: "round" } });
  });

  it("Escape is Cancel", async () => {
    const { env, funnel, variant, themeId } = await setup({ popups: { shape: "sheet" } });
    const island = bootIsland(env, funnel, variant);
    await island.settle();
    island.edit("scales.radius", "round");
    island.flushTimer();
    await island.settle();
    island.keydown("Escape");
    await island.settle();
    expect(puts(island)).toHaveLength(0);
    expect(await storedTheme(env, funnel)).toEqual({ theme_id: themeId });
  });

  const triggers: Array<[string, Record<string, Record<string, unknown>>]> = [
    ["Pop-ups", { popups: { shape: "sheet" } }],
    ["Pop-ups (short messages)", { toast: { place: "inline" } }],
    ["Visuals", { visuals: { line: "#123456" } }],
    ["Checkout", { checkout: { plans: "list" } }],
  ];
  for (const [label, dyn] of triggers) {
    it(`${label} set: the dialog opens and nothing is saved until the operator answers`, async () => {
      const { env, funnel, variant, themeId } = await setup(dyn);
      const island = bootIsland(env, funnel, variant);
      await island.settle();
      island.edit("scales.radius", "round");
      island.flushTimer();
      await island.settle();
      expect(island.dialog()).not.toBeNull();
      expect(puts(island)).toHaveLength(0);
      expect(await storedTheme(env, funnel)).toEqual({ theme_id: themeId });
    });
  }

  // contract KEYS.md §9, L8b-41
  it("asks about Base text size on its own and alongside Card look before saving", async () => {
    for (const dyn of [null, { card_look: { picture: "round" } }]) {
      const { env, funnel, variant } = await setup(dyn);
      const island = bootIsland(env, funnel, variant);
      await island.settle();
      island.edit("scales.radius", "round");
      island.flushTimer();
      await island.settle();
      const names = dyn ? "Base text size and Card look" : "Base text size";
      expect(walk(island.dialog()!).map(n => n.textContent))
        .toContain(`Create a copy of this theme for this funnel without ${names}?`);
      expect(puts(island)).toHaveLength(0);
      island.click("data-theme-copy-continue");
      await island.settle();
      expect(puts(island)).toHaveLength(1);
      expect(await storedTheme(env, funnel)).toMatchObject({ palette: { brand_primary: "#0F1F3D" }, scales: { radius: "round" } });
    }
  });

  it("an edit made while the question is open waits: one dialog, no racing save; after Continue it lands on the copy", async () => {
    const { env, funnel, variant } = await setup({ visuals: { line: "#123456" } });
    const island = bootIsland(env, funnel, variant);
    await island.settle();
    island.edit("scales.radius", "round");
    island.flushTimer();
    await island.settle();
    expect(island.dialog()).not.toBeNull();
    const built = island.createdElements();
    island.edit("scales.shadow", "high");
    island.flushTimer();
    await island.settle();
    expect(island.createdElements()).toBe(built);
    expect(puts(island)).toHaveLength(0);
    island.click("data-theme-copy-continue");
    await island.settle();
    expect(puts(island)).toHaveLength(1);
    island.flushTimer();
    await island.settle();
    expect(puts(island)).toHaveLength(2);
    expect(island.createdElements()).toBe(built);
    expect(await storedTheme(env, funnel)).toMatchObject({ palette: { brand_primary: "#0F1F3D" }, scales: { radius: "round", shadow: "high" } });
  });

  it("an already-inline theme never asks", async () => {
    const { env, funnel, variant } = await setup({ motion: { speed: "quick" } });
    await json(await admin.request(`${API}/funnels/${funnel}/theme`, req("PUT", { theme_json: { palette: { brand_primary: "#112233" } } }), env), "inline theme");
    const island = bootIsland(env, funnel, variant);
    await island.settle();
    island.edit("scales.radius", "round");
    island.flushTimer();
    await island.settle();
    expect(island.dialog()).toBeNull();
    expect(puts(island)).toHaveLength(1);
  });
});

// T-TWO: the rail saves by itself a moment after each edit.
describe("theme rail in two windows", () => {
  const CLASH = "Someone else changed this setting. Save again to use yours.", KEY = "palette.brand_primary", OPENED = { version: 1, palette: { brand_primary: "#101010" } };
  const inline = async () => {
    const at = await setup(null);
    await json(await admin.request(`${API}/funnels/${at.funnel}/theme`, req("PUT", { theme_json: OPENED }), at.env), "inline theme");
    const colour = async () => ((await storedTheme(at.env, at.funnel)).palette as Record<string, string>).brand_primary;
    const save = async (w: Island, value: string) => { w.edit(KEY, value); w.flushTimer(); await w.settle(); return w.noticeText(); };
    return { ...at, colour, save };
  };
  it("one person alone, edits quicker than the saves: never told that someone else changed it", async () => {
    const { env, funnel, variant, colour } = await inline();
    const w = bootIsland(env, funnel, variant, OPENED);
    await w.settle();
    for (const value of ["#111111", "#222222", "#333333"]) {
      const writes = w.calls.filter(c => c.method === "PUT").length;
      w.edit(KEY, value); w.flushTimer();
      // The next edit comes while this save is on its way.
      for (let n = 0; n < 500 && w.calls.filter(c => c.method === "PUT").length === writes; n++) await new Promise(r => setTimeout(r, 1));
    }
    await w.settle();
    expect(w.noticeText()).not.toContain(CLASH);
    expect(await colour()).toBe("#333333");
  });
  it.each([true, false])("two windows, first %s: the later one is told once, then its save counts", async first => {
    const { env, funnel, variant, colour, save } = await inline();
    const one = bootIsland(env, funnel, variant, OPENED), two = bootIsland(env, funnel, variant, OPENED);
    await one.settle(); await two.settle();
    const [a, b] = first ? [one, two] : [two, one];
    expect(await save(a, "#111111")).not.toContain(CLASH);
    expect(await save(b, "#222222")).toContain(CLASH);
    expect(await colour()).toBe("#111111");
    expect(await save(b, "#222222")).not.toContain(CLASH);
    expect(await save(a, "#333333")).toContain(CLASH);
    expect(await colour()).toBe("#222222");
  });
  it("a refused save is not taken for a stored one", async () => {
    const { env, funnel, variant, colour, save } = await inline();
    let no = true;
    const w = bootIsland(env, funnel, variant, OPENED, () => no);
    await w.settle();
    w.edit(KEY, "#111111"); w.flushTimer(); w.edit(KEY, "#222222"); w.flushTimer(); // the second while the first is being refused
    await w.settle();
    expect(w.noticeText()).not.toContain(CLASH);
    expect(await colour()).toBe("#101010");
    no = false;
    expect(await save(w, "#333333")).not.toContain(CLASH);
    expect(await colour()).toBe("#333333");
  });
});
