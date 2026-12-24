// P01-SAVE-FOUR. Saves lose nothing: what a queued save writes is the copy taken at the press.
// Run the scripts of the served pages over mini-dom against the real admin routes.
import { createContext, runInContext, runInNewContext } from "node:vm";
import { setImmediate } from "node:timers/promises";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { PUBLISH_EDITOR_SCRIPT_V2, QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { useDocument, type Inspector } from "./helpers/dyn-look-b3";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub, settle as settleTasks } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";
import { servedWidgetChunk } from "./helpers/studio-widget-chunk";
import { env } from "./helpers/x06-a2-sqlite";

const API = "/api/admin/leadgen", QUOTE = "lgq_" + "61".padStart(26, "0");
const LOST = "Connection lost.", deadline = 20_000;
const corners = "box.corners.all";
const theme = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
};
const frame = { version: 1, template: "header-footer", header: { enabled: true, row_height_px: 50, background_role: "own_315478" } };
Object.assign(MiniNode.prototype, {
  contains(this: MiniNode, node: MiniNode) { return this === node || this.all().includes(node); },
});

function change(input: MiniNode, value: string) {
  input.value = value;
  input.fire("input");
  input.fire("change");
  input.fire("blur");
}
function press(button: MiniNode) {
  expect(button.disabled, button.textContent).toBe(false);
  button.click();
}

const VERSION = "lgn_" + "B".repeat(26);
interface Opts { assigned?: boolean; funnels?: number; own?: object; path?: string; progress?: object; version?: boolean }
/** A served page: the quote editor with its board, rail, panels and main Save, or the Themes page. */
async function page(which: "Quote" | "Themes", opts: Opts = {}) {
  const db = seed();
  onTestFinished(() => db.close());
  const { kv, store } = makeKvStub();
  const bindings = { ...env(db), CACHE: kv };
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme, second: { ...theme, id: "second", name: "Second" } }));
  db.prepare("UPDATE leadgen_funnels SET display_order=1, theme_json=?, frame_config_json=? WHERE public_id=?")
    .run(JSON.stringify({ engine: "dyn", ...(opts.assigned && { theme_id: "sample" }), ...opts.own }), JSON.stringify(frame), FUNNEL);
  for (let n = 2; n <= (opts.funnels ?? 1); n++) {
    db.prepare("INSERT INTO leadgen_funnels (id,public_id,quote_id,funnel_name,status,display_order) VALUES (?,?,61,?,'active',?)")
      .run(90 + n, "lgf_" + String(n).repeat(26), "Funnel " + n, n);
    db.prepare("INSERT INTO leadgen_funnel_variants (id,public_id,funnel_id,variant_label,traffic_allocation_bp) VALUES (?,?,?,'A',10000)")
      .run(90 + n, "lgn_" + String(n).repeat(26), 90 + n);
  }
  db.prepare("INSERT INTO leadgen_frame_templates (id,public_id,name,frame_json) VALUES (81,?,?,?)")
    .run("lgt_" + "8".repeat(26), "Alternate", JSON.stringify({ version: 1, template: "centered" }));
  if (opts.version) db.prepare("INSERT INTO leadgen_funnel_variants (id,public_id,funnel_id,variant_label,traffic_allocation_bp) VALUES (62,?,61,'B',0)").run(VERSION);
  if (opts.progress) {
    const put = await admin.request(API + "/dyn/l6/progress?quote=" + QUOTE, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(opts.progress) }, bindings, ctxCapture().ctx);
    expect(put.status, await put.clone().text()).toBe(200);
  }
  const path = opts.path ?? (which === "Themes" ? "/admin/leadgen/themes?theme=sample&funnel=" + FUNNEL : "/admin/leadgen/quotes/61/edit?screen=part-defaults" + (opts.version ? "&variant=" + VERSION : ""));
  const res = await admin.request(path, {}, bindings, ctxCapture().ctx);
  expect(res.status).toBe(200);
  const html = await res.text();
  const document = miniDocument(html.replace(/<script\b(?![^>]*application\/json)[^>]*>[\s\S]*?<\/script>/gi, ""));
  useDocument(document);
  Object.assign(document, {
    createEvent: () => ({ initCustomEvent(type: string, bubbles: boolean, cancelable: boolean, detail: unknown) {
      Object.assign(this, { type, bubbles, cancelable, detail });
    } }),
    dispatchEvent: (event: { type: string }) => !document.root.fire(event.type, event).defaultPrevented,
  });
  const get = (selector: string) => {
    const el = document.querySelector(selector);
    if (!el) throw new Error("Missing control " + selector);
    return el;
  };
  const control = (id: string) => '[data-insp-control="' + id + '"]';
  const url = new URL("https://editor.invalid" + path);
  const location = {
    pathname: url.pathname, search: url.search, hash: url.hash, reload() {},
    get href() { return url.href; }, set href(value: string) { url.href = new URL(value, url).href; },
  };
  const calls: string[] = [], bodies: Record<string, any>[] = [];
  let active = 0, waiting = 0;
  let release!: () => void, gate!: Promise<void>;
  function newGate() { gate = new Promise<void>(resolve => { release = resolve; }); }
  newGate();
  async function hold(until: Promise<unknown> = gate) { waiting++; await until; waiting--; }
  const on = { before: async (_call: string, _init: RequestInit) => {}, after: async (_call: string, _init: RequestInit) => {} };
  async function request(address: string, init: RequestInit) {
    const call = (init.method || "GET") + " " + address.replace(API + "/", "");
    calls.push(call);
    if (init.body) bodies.push({ call, ...JSON.parse(String(init.body)) });
    await on.before(call, init);
    init.signal?.throwIfAborted();
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request(address, init, bindings, ctx);
    await settleTasks(promises);
    await on.after(call, init);
    init.signal?.throwIfAborted();
    return response;
  }
  function fetch(address: string, init: RequestInit = {}) {
    active++;
    return request(address, init).finally(() => { active--; });
  }
  async function settle() { do { await setImmediate(); } while (active > waiting); }
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  onTestFinished(() => { vi.clearAllTimers(); vi.useRealTimers(); useDocument(miniDocument("")); });
  const elements = new Map<string, unknown>(), session = new Map<string, string>(), leaving: ((e: object) => unknown)[] = [], watching: [unknown, () => void][] = [];
  const window = {
    document, location, MutationObserver: class { constructor(private seen: () => void) {} observe(el: unknown) { watching.push([el, this.seen]); } disconnect() {} }, HTMLElement: MiniNode,
    sessionStorage: { getItem: (key: string) => session.get(key) ?? null, setItem: (key: string, value: string) => session.set(key, value), removeItem: (key: string) => session.delete(key) },
    customElements: { get: (tag: string) => elements.get(tag), define: (tag: string, cls: unknown) => elements.set(tag, cls) },
    innerWidth: 1280, addEventListener(type: string, fn: (e: object) => unknown) { if (type === "beforeunload") leaving.push(fn); }, fetch, setTimeout, clearTimeout,
    confirm: () => true, prompt: () => "Another", console, URL, URLSearchParams, Event, FormData, AbortController,
    CustomEvent: class { constructor(type: string, init?: object) { Object.assign(this, { type }, init); } },
  };
  const context = createContext({ ...window, window });
  const run = (script: string) => { expect(html.indexOf(script)).toBeGreaterThanOrEqual(0); runInContext(script, context); };
  if (which === "Quote") {
    const inline = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/gi)].map(m => m[1]!);
    for (const name of ["function wireApplyDialog", "function flushThemeEdits"]) run(inline.find(s => s.includes(name))!);
    run(html.includes(PUBLISH_EDITOR_SCRIPT_V2) ? PUBLISH_EDITOR_SCRIPT_V2 : QUOTE_EDITOR_SCRIPT_V2);
  }
  const start = html.indexOf(themeScreenClientScript(which === "Themes" || opts.assigned ? "theme" : "funnel-theme"));
  const last = screenHostScript(false), end = html.indexOf(last, start);
  expect(start).toBeGreaterThanOrEqual(0);
  run(html.slice(start, end + last.length));
  await settle();
  const inspector = (window as unknown as { __LG_INSPECTOR__: Inspector & Record<string, any> }).__LG_INSPECTOR__;
  const open = async (id: string) => { inspector.screens.open(id); await settle(); };
  await open("part-defaults");
  if (opts.progress) { // "Named steps" picked on Templates: its block is drawn and reads the steps
    const block = get('[data-dyn-progress-controls="dyn_sections"]');
    block.hidden = false;
    watching.filter(([el]) => el === block).forEach(([, seen]) => seen());
    await settle();
  }
  /** The look of an element: a save of the same page that takes its turn first. */
  async function element(role = "answer_card") {
    const root = get('[data-look-kind="' + role + '"]');
    press(root.querySelector("[data-look-kind-toggle]")!);
    await settle();
    const input = () => root.querySelector('[data-look-key="' + corners + '"]')!.querySelector("input")!;
    const button = root.querySelector("[data-look-save]")!;
    return { input, button, press: () => press(button), type: (value: string) => change(input(), value),
      status: () => root.querySelector("[data-look-status]")!.textContent };
  }
  const row = () => db.prepare("SELECT * FROM leadgen_funnels WHERE public_id=?").get(FUNNEL) as Record<string, any>;
  const stored = () => ({ library: JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!), row: row(), funnel: JSON.parse(row().theme_json ?? "{}"), frame: JSON.parse(row().frame_config_json ?? "{}") });
  return {
    db, get, open, element, calls, bodies, on, hold, settle, stored, inspector, location, window, document, control,
    held: () => waiting,
    /** Lets what is held go on; the next hold waits again. */
    async release() { const go = release; newGate(); go(); await settle(); },
    async advance(ms: number) { await vi.advanceTimersByTimeAsync(ms); await settle(); },
    asksBeforeLeaving() { const e = { prevented: false, preventDefault() { this.prevented = true; } }; leaving.forEach(fn => fn(e)); return e.prevented; },
    writes: () => calls.filter(call => /^(PUT|PATCH|POST|DELETE) /.test(call) && !/looks\/plan|preview|double-count/.test(call)),
    padding: () => get(control("part-defaults/buttons/exact-sizes/padding") + " input"),
    header: () => get("[data-insp-host-save]"), said: () => get("[data-insp-host-status]").textContent,
    save: () => press(get("#lg-variant-save")),
    main: () => ["#lg-quote-ok", "#lg-quote-error"].map(id => get(id)).filter(el => !/lg-hidden/.test(el.className) && !el.hidden).map(el => el.textContent.trim()).join(" "),
    tagline: () => get('[data-frame-key="header.tagline"]'), spacing: () => get('#lg-theme-rail [data-theme-key="scales.spacing"]'),
    left: () => JSON.parse(JSON.stringify(inspector.collectOwners())).map((c: any) => c.owner + ": " + c.paths.join(", ")) as string[],
  };
}
type Page = Awaited<ReturnType<typeof page>>;

/** An element's save that stays in the air until release(). */
async function earlier(p: Page) {
  const card = await p.element();
  card.type("8");
  let first = true;
  p.on.before = async call => { if (first && /^(PUT|PATCH) /.test(call)) { first = false; await p.hold(); } };
  card.press();
  await p.settle();
  expect(p.held()).toBe(1);
  p.calls.length = p.bodies.length = 0;
  return () => { expect.soft((p.stored().funnel.looks ?? p.stored().library.sample.looks)?.answer_card?.[corners], "the earlier save's own change").toBe(8); };
}

describe("1 · Funnel settings", () => {
  function box(p: Page) {
    press(p.get('[data-funnel-col][data-funnel-public-id="' + FUNNEL + '"] [data-funnel-kebab]'));
    press(p.get('[data-board-menu="funnel"] [data-menu-action="funnel-settings"]'));
    const headline = p.get("#lg-lander-headline"), bot = p.get("#lg-funnel-bot-check"), save = p.get("[data-funnel-settings-save]");
    return { headline, bot, save, body: p.get("[data-funnel-settings] .lg-fsettings-body"), dialog: p.get("[data-funnel-settings]"), close: () => press(p.get("[data-funnel-settings-close]")) };
  }
  const now = (p: Page) => {
    const v = p.db.prepare("SELECT lander_headline FROM leadgen_funnel_variants WHERE id=61").get() as { lander_headline: string | null };
    return { headline: v.lander_headline, bot: p.stored().row.bot_check };
  };
  it("a box closed while the save waits: it is sent all the same", async () => {
    const p = await page("Quote"), neighbour = await earlier(p), b = box(p);
    change(b.headline, "PRESSED");
    b.bot.checked = true;
    press(b.save);
    await p.settle();
    b.close();
    await p.release();
    expect(now(p), p.calls.join("\n")).toEqual({ headline: "PRESSED", bot: 1 });
    neighbour();
  });
  it("what is typed after the press is not sent with it, and can't be lost: the form is locked from the press on", async () => {
    const p = await page("Quote"), neighbour = await earlier(p), b = box(p);
    change(b.headline, "PRESSED");
    press(b.save);
    await p.settle();
    expect.soft(b.body.hasAttribute("inert"), "locked at the press").toBe(true);
    b.headline.value = "LATER";
    b.bot.checked = true;
    await p.release();
    expect(now(p), p.calls.join("\n")).toEqual({ headline: "PRESSED", bot: 0 });
    neighbour();
  });
  it.each(["open", "closed"] as const)("a lost connection with the box %s: it is said, the edits stand, the next Save sends them", async state => {
    const p = await page("Quote"), neighbour = await earlier(p), b = box(p);
    const first = p.on.before;
    let lose = true;
    p.on.before = async (call, init) => { await first(call, init); if (lose && call.startsWith("PUT variants/")) throw new Error(LOST); };
    change(b.headline, "PRESSED");
    b.bot.checked = true;
    press(b.save);
    await p.settle();
    if (state === "closed") b.close();
    await p.release();
    neighbour();
    expect.soft(p.document.root.textContent).toContain(LOST);
    expect.soft([b.dialog.hidden, b.headline.value, b.bot.checked, b.save.disabled, b.body.hasAttribute("inert")], "box, headline, bot check, Save, lock").toEqual([false, "PRESSED", true, false, false]);
    lose = false;
    press(b.save);
    await p.settle();
    expect(now(p)).toEqual({ headline: "PRESSED", bot: 1 });
  });
  it("closed and opened again for another funnel: neither box takes the other's values", async () => {
    const p = await page("Quote", { funnels: 2 });
    await earlier(p);
    const b = box(p);
    change(b.headline, "PRESSED");
    press(b.save);
    await p.settle();
    b.close();
    press(p.get('[data-funnel-col][data-funnel-public-id="lgf_' + "2".repeat(26) + '"] [data-funnel-kebab]'));
    press(p.get('[data-board-menu="funnel"] [data-menu-action="funnel-settings"]'));
    expect.soft([b.headline.value, b.body.hasAttribute("inert"), b.save.disabled]).toEqual(["", false, false]);
    change(b.headline, "SECOND");
    await p.release();
    expect.soft([b.dialog.hidden, b.headline.value]).toEqual([false, "SECOND"]);
    expect(p.db.prepare("SELECT lander_headline FROM leadgen_funnel_variants WHERE id IN (61,92) ORDER BY id").all().map((r: any) => r.lander_headline)).toEqual(["PRESSED", null]);
  });
});

describe("2 · Theme and template screens", () => {
  const named = (p: Page, entry: string, name: string) => p.get('[data-insp-entry="' + entry + '"]').querySelectorAll("button").find(b => b.textContent.trim() === name)!;
  const line = (p: Page, entry: string) => p.document.querySelector('[data-insp-entry="' + entry + '"] [data-theme-screen-status]')?.textContent ?? "";
  const doors = {
    async "a theme"(p: Page) { await p.open("theme-library"); return () => change(p.get(p.control("theme-library/this-funnel/theme") + " select"), "second"); },
    async "a theme for one version"(p: Page) {
      await p.open("theme-library");
      press(named(p, "theme-library", "This version only"));
      return () => change(p.get(p.control("theme-library/this-funnel/theme") + " select"), "second");
    },
    async "a page template"(p: Page) {
      await p.open("theme-templates");
      press(named(p, "theme-templates", "All versions of this funnel"));
      return () => change(p.get(p.control("theme-templates/templates/this-funnel-uses") + " select"), "81");
    },
    async "the quiz's default template"(p: Page) { await p.open("theme-templates"); return () => change(p.get(p.control("theme-templates/templates/default-for-new-funnels-in-this-quiz") + " select"), "81"); },
    async "a new name"(p: Page) { await library(p); change(p.get(p.control("theme-library/library/theme-name") + " input"), "Renamed"); return () => press(named(p, "theme-library", "Rename")); },
    async "a copy"(p: Page) { await library(p); return () => press(named(p, "theme-library", "Copy")); },
    async "a delete"(p: Page) { await library(p); return () => press(named(p, "theme-library", "Delete")); },
  };
  async function library(p: Page) {
    await p.open("theme-library");
    press(named(p, "theme-library", "Library"));
    press(named(p, "theme-library", "Second"));
    await p.settle();
  }
  function result(p: Page, door: keyof typeof doors) {
    const { row, funnel, library } = p.stored();
    switch (door) {
      case "a theme": return funnel.theme_id === "second";
      case "a theme for one version": return JSON.parse((p.db.prepare("SELECT frame_overrides_json f FROM leadgen_funnel_variants WHERE id=61").get() as any).f ?? "{}").theme_id === "second";
      case "a page template": return row.frame_template_id === 81;
      case "the quiz's default template": return (p.db.prepare("SELECT frame_template_id d FROM leadgen_quote_default_template WHERE quote_public_id=?").get(QUOTE) as any)?.d === 81;
      case "a new name": return library.second?.name === "Renamed";
      case "a copy": return Object.values(library).some((t: any) => t.name === "Second (copy)");
      case "a delete": return !library.second;
    }
  }
  it.each(Object.keys(doors) as (keyof typeof doors)[])("%s, then another screen before its turn: it is stored", async door => {
    const p = await page("Quote"), neighbour = await earlier(p), go = await doors[door](p);
    expect(p.held()).toBe(1);
    go();
    await p.settle();
    await p.open("part-defaults");
    await p.release();
    expect(result(p, door), p.calls.join("\n")).toBe(true);
    neighbour();
  });
  it("twice and back: the last pick is the one that is stored", async () => {
    const p = await page("Quote", { assigned: true });
    await p.open("part-defaults");
    await earlier(p);
    await p.open("theme-library");
    const select = p.get(p.control("theme-library/this-funnel/theme") + " select");
    change(select, "second");
    await p.settle();
    change(select, "sample");
    await p.release();
    expect(p.stored().funnel.theme_id, p.writes().join("\n")).toBe("sample");
  });
  it("refused or lost: the screen the person comes back to says so, and shows what is stored", async () => {
    const p = await page("Quote", { assigned: true });
    await p.open("part-defaults");
    await earlier(p);
    await p.open("theme-library");
    const first = p.on.before;
    p.on.before = async (call, init) => { await first(call, init); if (/^PUT .*\/theme/.test(call) && String(init.body).includes("second")) throw new Error(LOST); };
    change(p.get(p.control("theme-library/this-funnel/theme") + " select"), "second");
    await p.settle();
    await p.open("part-defaults");
    await p.release();
    await p.open("theme-library");
    expect.soft(line(p, "theme-library")).toContain(LOST);
    expect(p.get(p.control("theme-library/this-funnel/theme") + " select").value).toBe("sample");
  });
});

describe("3 and 9 · The quote page's Save", () => {
  // The Templates layout, the Templates theme and a setting of the panels, each with its record.
  const doors = {
    layout: { field: (p: Page) => p.tagline(), values: ["PRESSED", "LATER"], stored: (p: Page) => p.stored().frame.header?.tagline ?? p.stored().funnel.looks?.header_row?.tagline },
    theme: { field: (p: Page) => p.spacing(), values: ["roomy", "compact"], stored: (p: Page) => p.stored().funnel.scales?.spacing },
    panel: { field: (p: Page) => p.padding(), values: ["19", "25"], stored: (p: Page) => String(p.stored().funnel.button_defaults?.padding_px) },
  } as const;
  const names = Object.keys(doors) as (keyof typeof doors)[];
  describe.each(names)("%s", name => {
    const { field, values: [pressed, later], stored } = doors[name];
    it("changed between the press and its turn: the press is stored, the later value stays unsaved and goes with the next Save", async () => {
      const p = await page("Quote"), neighbour = await earlier(p);
      change(field(p), pressed);
      p.save();
      await p.settle();
      change(field(p), later);
      await p.release();
      neighbour();
      expect.soft(stored(p), JSON.stringify(p.bodies)).toBe(pressed);
      expect.soft(field(p).value).toBe(later);
      expect.soft(p.asksBeforeLeaving() || p.left().length > 0, "marked unsaved").toBe(true);
      p.save();
      await p.settle();
      expect.soft(p.main()).toContain("Saved.");
      expect.soft(stored(p)).toBe(later);
      expect(p.left()).toEqual([]);
      if (name === "layout") expect(p.asksBeforeLeaving()).toBe(false);
    });
    it("changed while its request is in the air: the same", async () => {
      const p = await page("Quote");
      let first = true;
      p.on.before = async call => { if (first && /^PUT funnels\//.test(call)) { first = false; await p.hold(); } };
      change(field(p), pressed);
      p.save();
      await p.settle();
      expect(p.held()).toBe(1);
      change(field(p), later);
      await p.release();
      expect.soft(stored(p)).toBe(pressed);
      expect.soft(p.asksBeforeLeaving() || p.left().length > 0, "marked unsaved").toBe(true);
      p.save();
      await p.settle();
      expect(stored(p), JSON.stringify(p.bodies)).toBe(later);
    });
    it.each(["lost", "refused"] as const)("%s: it is said, the later value stands and the next Save sends it", async how => {
      const p = await page("Quote"), neighbour = await earlier(p);
      const first = p.on.before;
      let fail = true;
      p.on.before = async (call, init) => {
        await first(call, init);
        if (!fail || !/^PUT funnels\//.test(call)) return;
        if (how === "lost") throw new Error(LOST);
        init.body = "{";
      };
      change(field(p), pressed);
      p.save();
      await p.settle();
      change(field(p), later);
      await p.release();
      // The earlier save was let through, so only this one failed.
      neighbour();
      expect.soft(p.main()).toMatch(/Unsaved changes in /);
      expect.soft(p.get("#lg-variant-save").disabled).toBe(false);
      expect.soft(field(p).value).toBe(later);
      fail = false;
      p.save();
      await p.settle();
      expect(stored(p), JSON.stringify(p.bodies)).toBe(later);
    });
  });
  it("twice and back: put back after the press, the old value is stored again with the next Save", async () => {
    const p = await page("Quote");
    change(p.tagline(), "FIRST");
    p.save();
    await p.settle();
    await earlier(p);
    change(p.tagline(), "PRESSED");
    p.save();
    await p.settle();
    change(p.tagline(), "FIRST");
    await p.release();
    expect.soft(p.stored().frame.header.tagline).toBe("PRESSED");
    p.save();
    await p.settle();
    expect(p.stored().frame.header.tagline).toBe("FIRST");
  });
  it("emptied after the press: the press is stored, then the empty field", async () => {
    const p = await page("Quote");
    await earlier(p);
    change(p.tagline(), "PRESSED");
    p.save();
    await p.settle();
    change(p.tagline(), "");
    await p.release();
    expect.soft(p.stored().frame.header.tagline).toBe("PRESSED");
    p.save();
    await p.settle();
    expect(p.stored().frame.header.tagline ?? "").toBe("");
  });
  it("the Templates layout and the Page frame together, both changed again before their turn: the press first, the rest with the next Save", async () => {
    const p = await page("Quote");
    await p.open("theme-header");
    const height = () => p.get(p.control("theme-header/header/header-row-height") + " input");
    const stored = () => [p.stored().frame.header.tagline, p.stored().funnel.looks?.header_row?.["size.row_height"] ?? p.stored().frame.header.row_height_px];
    await earlier(p);
    await p.open("theme-header");
    change(p.tagline(), "PRESSED");
    change(height(), "33");
    p.save();
    await p.settle();
    change(p.tagline(), "LATER");
    change(height(), "44");
    await p.release();
    expect.soft(stored(), p.main() + JSON.stringify(p.bodies)).toEqual(["PRESSED", 33]);
    expect.soft([p.tagline().value, height().value]).toEqual(["LATER", "44"]);
    expect.soft(p.left().length > 0 && p.asksBeforeLeaving(), "marked unsaved").toBe(true);
    p.save();
    await p.settle();
    expect.soft(p.left()).toEqual([]);
    expect(stored(), p.main()).toEqual(["LATER", 44]);
  });
  it("another funnel chosen before its turn: the press still goes to the funnel it was made for", async () => {
    const p = await page("Quote", { funnels: 2 });
    await earlier(p);
    change(p.tagline(), "PRESSED");
    p.save();
    await p.settle();
    p.location.hash = "#funnel=lgf_" + "2".repeat(26);
    await p.release();
    expect(p.stored().frame.header.tagline, p.calls.join("\n")).toBe("PRESSED");
    expect(p.db.prepare("SELECT frame_config_json f FROM leadgen_funnels WHERE id=92").get()).toEqual({ f: null });
    expect(p.get("#lg-variant-save").disabled).toBe(false);
  });
});

describe("4 · Two overlapping saves of one record", () => {
  const height = (p: Page) => p.get(p.control("part-defaults/buttons/exact-sizes/height") + " input");
  const sizes = (p: Page) => p.stored().funnel.button_defaults ?? {};
  async function two(outcome: [boolean, boolean], second: (p: Page) => void = p => change(height(p), "50")) {
    const p = await page("Quote");
    let n = 0;
    p.on.before = async call => { if (/^PUT funnels\/[^/]+\/theme/.test(call) && n < 2) { const ok = outcome[n++]; await p.hold(); if (!ok) throw new Error(LOST); } };
    change(p.padding(), "19");
    p.save();
    await p.settle();
    second(p);
    press(p.header());
    await p.settle();
    await p.release();
    await p.release();
    return p;
  }
  it.each([[false, false], [false, true], [true, false], [true, true]] as const)("first stored: %s, second stored: %s. Nothing is lost", async (a, b) => {
    const p = await two([a, b]);
    const said = p.main() + " | " + p.said();
    expect.soft(said).not.toContain("Cannot read");
    if (!b) expect.soft(p.said()).toContain(LOST);
    expect.soft([p.padding().value, height(p).value]).toEqual(["19", "50"]);
    expect.soft(p.left().length > 0, "unsaved: " + p.left()).toBe(!b);
    if (!b) { press(p.header()); await p.settle(); }
    expect(sizes(p), said + JSON.stringify(p.bodies)).toMatchObject({ padding_px: 19, min_height_px: 50 });
    expect(p.left()).toEqual([]);
  });
  it.each([true, false])("twice and back: 19, then empty again, first stored: %s", async first => {
    const p = await two([first, true], p => { change(p.padding(), ""); change(height(p), "50"); });
    if (p.left().length) { press(p.header()); await p.settle(); }
    expect(sizes(p), JSON.stringify(p.bodies)).toEqual({ min_height_px: 50 });
  });
});

describe("4 · A refused half of a save that others overlap", () => {
  const field = (p: Page, id: string) => p.get(p.control(id));
  const CORNERS = "theme-popups/pop-up-frame/corners", NAME = "theme-library/library/theme-name", WEIGHT = "theme-fonts/fonts/heading-weight";
  async function pick(p: Page, id: string, option: string) {
    await p.open(id.split("/")[0]!);
    press(field(p, id).querySelector('[data-insp-option="' + option + '"]')!);
  }
  async function rename(p: Page, to: string) { await p.open("theme-library"); change(field(p, NAME).querySelector("input")!, to); }
  const name = (p: Page) => p.stored().library.sample.name;
  it("the shared half stored, the name put back and saved again without luck: it is still a change, and the next Save stores it", async () => {
    const p = await page("Quote", { assigned: true });
    await rename(p, "Renamed");
    await pick(p, CORNERS, "Square");
    let ownHalf = true, all = true;
    p.on.before = async call => {
      if (ownHalf && /^PUT funnels\/[^/]+\/theme/.test(call)) { ownHalf = false; await p.hold(); throw new Error(LOST); }
      if (!ownHalf && all && /^(PUT|PATCH) /.test(call)) throw new Error(LOST);
    };
    press(p.header());
    await p.settle();
    expect(p.held(), p.writes().join("\n")).toBe(1);
    expect(name(p)).toBe("Renamed");
    await rename(p, "Sample");
    p.save();
    await p.settle();
    await p.release();
    expect.soft(p.said()).toContain("The shared theme is saved. The settings of this funnel only are not saved: ");
    expect.soft(name(p)).toBe("Renamed");
    expect.soft(p.left()).toEqual(["theme: dyn.popups.corner, name"]);
    all = false;
    press(p.header());
    await p.settle();
    expect.soft(name(p), p.said()).toBe("Sample");
    expect.soft(p.stored().funnel.dyn?.popups?.corner).toBe("none");
    expect(p.left()).toEqual([]);
  });
  it("two half-stored saves: each says what it stored itself, and a value put back is stored", async () => {
    const p = await page("Quote", { own: { dyn: { popups: { corner: "none" } } } });
    const corner = () => p.stored().funnel.dyn?.popups?.corner;
    await p.open("theme-fonts");
    const weights = field(p, WEIGHT).querySelectorAll("[data-insp-option]");
    press(weights.find(b => b.getAttribute("aria-pressed") !== "true")!);
    await pick(p, CORNERS, "Large");
    let first = true;
    p.on.before = async call => { if (first && /^PUT funnels\/[^/]+\/theme/.test(call)) { first = false; await p.hold(); } };
    press(p.header());
    await p.settle();
    expect(p.held(), p.writes().join("\n")).toBe(1);
    await pick(p, CORNERS, "Square");
    p.save();
    await p.settle();
    await p.release();
    expect.soft(p.said()).toContain("Saved: Corners. Not saved: Heading weight. ");
    expect.soft(p.main()).toContain("Saved: Corners. Not saved: Heading weight. ");
    expect.soft(corner(), JSON.stringify(p.bodies)).toBe("none");
    expect(p.left()).toEqual(["theme: typography.headline_weight"]);
  });
  it("the first half-stored, the second lost: the second doesn't claim the first one's half", async () => {
    const p = await page("Quote", { own: { dyn: { popups: { corner: "none" } } } });
    await p.open("theme-fonts");
    press(field(p, WEIGHT).querySelectorAll("[data-insp-option]").find(b => b.getAttribute("aria-pressed") !== "true")!);
    await pick(p, CORNERS, "Large");
    let n = 0;
    p.on.before = async call => { if (/^PUT funnels\/[^/]+\/theme/.test(call)) { if (n++) throw new Error(LOST); await p.hold(); } };
    press(p.header());
    await p.settle();
    await pick(p, CORNERS, "Square");
    p.save();
    await p.settle();
    await p.release();
    expect.soft(p.said()).toContain("Saved: Corners. Not saved: Heading weight. ");
    expect.soft(p.main()).toContain(LOST);
    expect.soft(p.main()).not.toContain("Saved: Corners");
    expect(p.left()).toEqual(["theme: dyn.popups.corner, typography.headline_weight"]);
  });
});

describe("5 · After a timeout", () => {
  async function send(method: string, address: string, body: object, arrives = true) {
    const p = await page("Themes");
    const saves = p.inspector.lookSaves;
    p.on.before = async (call, init) => { if (init.method === method && !arrives) { await p.hold(); throw new Error(LOST); } };
    p.on.after = async (_call, init) => { if (init.method === method) await p.hold(); };
    const said = saves.enqueue(() => saves.fetch(API + "/" + address, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }))
      .then(() => "stored", (error: Error) => error.message);
    await p.settle();
    await p.advance(deadline);
    return said;
  }
  it.each([
    ["the quiz's template by its row number", "PATCH", "quotes/" + QUOTE, { default_template_id: 81 }],
    ["the same on the quiz's own row number", "PATCH", "quotes/61", { default_template_id: 81 }],
    ["a theme's name with outer spaces", "PATCH", "themes/sample", { name: " Summer " }],
    ["a funnel's name with outer spaces", "PATCH", "funnels/" + FUNNEL, { funnel_name: " Summer " }],
    ["a quiz's name with outer spaces", "PATCH", "quotes/" + QUOTE, { quote_name: " Summer " }],
    ["a new theme's name with outer spaces", "POST", "themes", { ...theme, id: undefined, name: " Summer " }],
  ] as const)("%s", async (_name, method, address, body) => {
    expect.soft(await send(method, address, body)).toBe("stored");
    expect(await send(method, address, body, false)).toBe("The request timed out. Your changes were not saved.");
  });
  it("layout and theme in one Save, the layout confirmed late: the page says which half is saved", async () => {
    const p = await page("Quote");
    change(p.tagline(), "PRESSED");
    change(p.spacing(), "roomy");
    p.on.after = async (_call, init) => { if (init.method === "PUT") await p.hold(); };
    p.save();
    await p.settle();
    await p.advance(deadline);
    expect.soft(p.stored().frame.header.tagline).toBe("PRESSED");
    expect.soft(p.main()).toBe("Unsaved changes in Templates theme. The funnel layout is saved. The funnel settings were not saved.");
    p.on.after = async () => {};
    p.save();
    await p.settle();
    expect(p.stored().funnel.scales).toEqual({ spacing: "roomy" });
  });
  it("two records of the panels in one Save, the first confirmed late: the same words", async () => {
    const p = await page("Quote");
    await p.open("theme-header");
    change(p.get(p.control("theme-header/header/header-row-height") + " input"), "33");
    await p.open("part-defaults");
    change(p.padding(), "19");
    p.on.after = async (_call, init) => { if (init.method === "PUT") await p.hold(); };
    press(p.header());
    await p.settle();
    await p.advance(deadline);
    expect.soft(p.said()).toBe("The funnel layout is saved. The funnel settings were not saved.");
    expect(p.left()).toEqual(["funnel-theme: button_defaults.padding_px"]);
  });
  it("an element whose look and layout are two requests: the same", async () => {
    const p = await page("Quote"), root = p.get('[data-look-kind="header_row"]');
    press(root.querySelector("[data-look-kind-toggle]")!);
    await p.settle();
    change(root.querySelector('[data-look-key="box.fill.colour"]')!.querySelector("select")!, "accent");
    p.on.after = async (_call, init) => { if (init.method === "PUT") await p.hold(); };
    press(root.querySelector("[data-look-save]")!);
    await p.settle();
    await p.advance(deadline);
    expect.soft(p.stored().funnel.looks.header_row["box.fill.colour"]).toBe("accent");
    expect(root.querySelector("[data-look-status]")!.textContent, p.writes().join(" ") + JSON.stringify(p.bodies)).toBe("The funnel settings are saved. The funnel layout was not saved.");
  });
});

describe("6 · A stuck request never blocks the next save", () => {
  it("the check preference", async () => {
    const p = await page("Quote");
    const card = await p.element();
    await p.inspector.collectOwners();
    // The provider as the served page registered it, written the way every Save writes it.
    p.on.before = async call => { if (call.endsWith("/check-preference") && call.startsWith("PATCH")) await p.hold(new Promise(() => {})); };
    await p.open("fn-check");
    const field = p.get('[data-insp-entry="fn-check"]').querySelectorAll("[data-insp-option]").find(b => !b.disabled && b.getAttribute("aria-pressed") !== "true")!;
    press(field);
    expect(p.left()).toHaveLength(1);
    press(p.header());
    await p.settle();
    expect(p.held()).toBe(1);
    await p.open("part-defaults");
    card.type("8");
    card.press();
    await p.settle();
    await p.advance(deadline);
    await p.advance(deadline);
    expect(p.stored().funnel.looks?.answer_card?.[corners], p.said() + p.calls.join("\n")).toBe(8);
  });
});

describe("8 · Funnels moved quickly", () => {
  const id = (n: number) => n === 1 ? FUNNEL : "lgf_" + String(n).repeat(26);
  function move(p: Page, n: number, way: "left" | "right") {
    press(p.get('[data-funnel-col][data-funnel-public-id="' + id(n) + '"] [data-funnel-kebab]'));
    press(p.get('[data-board-menu="funnel"] [data-menu-action="move-' + way + '"]'));
  }
  const order = (p: Page) => (p.db.prepare("SELECT public_id FROM leadgen_funnels ORDER BY display_order").all() as { public_id: string }[])
    .map(r => [1, 2, 3, 4].find(n => id(n) === r.public_id)).join("");
  it.each([
    ["two different", [[1, "right"], [4, "left"]], "2143"],
    ["the same twice", [[1, "right"], [1, "right"]], "2314"],
    ["there and back", [[1, "right"], [1, "left"]], "1234"],
  ] as const)("%s", async (_name, moves, wanted) => {
    const p = await page("Quote", { funnels: 4 });
    for (const [n, way] of moves) move(p, n, way);
    await p.settle();
    expect(order(p), JSON.stringify(p.bodies)).toBe(wanted);
  });
  it("one plain move sends one request, as before", async () => {
    const p = await page("Quote", { funnels: 4 });
    p.calls.length = 0;
    move(p, 1, "right");
    await p.settle();
    expect(p.calls.filter(call => call.includes("funnel"))).toEqual(["PUT quotes/" + QUOTE + "/funnel-order"]);
  });
  it("the first is lost: it is said, and the second still moves its own funnel only", async () => {
    const p = await page("Quote", { funnels: 4 });
    let n = 0;
    p.on.before = async call => { if (call.endsWith("/funnel-order") && !n++) throw new Error(LOST); };
    move(p, 1, "right");
    move(p, 4, "left");
    await p.settle();
    expect.soft(p.document.root.textContent).toContain(LOST);
    expect(order(p)).toBe("1243");
  });
  it("two new funnels: two names", async () => {
    const p = await page("Quote");
    press(p.get("[data-add-funnel]"));
    press(p.get("[data-add-funnel]"));
    await p.settle();
    expect(p.db.prepare("SELECT funnel_name FROM leadgen_funnels ORDER BY id").all().map((r: any) => r.funnel_name).slice(1)).toEqual(["New funnel 1", "New funnel 2"]);
  });
});

describe("11 · A look typed while its save runs", () => {
  it.each(["stored", "lost", "refused"] as const)("%s: it stays a change and goes with the next Save", async how => {
    const p = await page("Themes"), card = await p.element();
    let first = true;
    p.on.before = async (call, init) => {
      if (!first || !call.startsWith("PATCH")) return;
      first = false;
      await p.hold();
      if (how === "lost") throw new Error(LOST);
      if (how === "refused") init.body = "{";
    };
    card.type("8");
    card.press();
    await p.settle();
    card.type("12");
    await p.release();
    expect.soft(card.status()).not.toBe("Saved.");
    expect.soft(card.button.disabled).toBe(false);
    expect.soft(card.input().value).toBe("12");
    card.press();
    await p.settle();
    expect.soft(card.status()).toBe("Saved.");
    expect(p.stored().library.sample.looks.answer_card[corners]).toBe(12);
  });
  it("the page styling box", async () => {
    const p = await page("Themes"), box = p.get("[data-lg-custom-styling]");
    Object.assign(box, { open: true });
    box.fire("toggle");
    await p.settle();
    const text = p.get("[data-lg-custom-styling-text]"), save = p.get("[data-lg-custom-styling-save]");
    let first = true;
    p.on.before = async call => { if (first && call.startsWith("PATCH")) { first = false; await p.hold(); } };
    change(text, ".a{color:red}");
    press(save);
    await p.settle();
    change(text, ".b{color:red}");
    await p.release();
    expect.soft(text.value).toBe(".b{color:red}");
    expect.soft(save.disabled).toBe(false);
    expect.soft(p.get("[data-lg-custom-styling-status]").textContent).not.toBe("Saved.");
    press(save);
    await p.settle();
    expect(p.stored().library.sample.looks.custom_styling).toBe(".b{color:red}");
  });
});

/** The Section editor of the served page. */
async function studio(isNew = false, parts?: object[]) {
  const db = seed();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub(), bindings = { ...env(db), CACHE: kv };
  db.prepare("UPDATE leadgen_funnels SET theme_json=?, frame_config_json=? WHERE public_id=?").run('{"engine":"dyn"}', JSON.stringify(frame), FUNNEL);
  if (parts) db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({ components: parts }), SEC.a);
  const address = isNew ? "/admin/leadgen/sections/new" : "/admin/leadgen/sections/" + SEC.a + "/edit";
  const html = await (await admin.request(address, {}, bindings, ctxCapture().ctx)).text();
  const document = miniDocument(html), calls: string[] = [], bodies: Record<string, any>[] = [];
  const on = { before: async (_call: string, _init: RequestInit) => {}, after: async (_call: string, _init: RequestInit) => {} };
  let active = 0, waiting = 0;
  async function hold(until: Promise<unknown>) { waiting++; await until; waiting--; }
  const fetch = async (url: string, init: RequestInit = {}) => {
    active++;
    try {
      const call = (init.method ?? "GET") + " " + url.replace(API + "/", "");
      calls.push(call);
      if (init.body && init.method === "PATCH") bodies.push(JSON.parse(String(init.body)));
      await on.before(call, init);
      const { ctx, promises } = ctxCapture();
      Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
      const reply = await admin.request(url, init, bindings, ctx);
      await settleTasks(promises);
      await on.after(call, init);
      return reply;
    } finally { active--; }
  };
  const settle = async () => { let quiet = 0; while (quiet < 5) { await setImmediate(); quiet = active > waiting ? 0 : quiet + 1; } };
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const start = script.indexOf("(function () {\n  var dataEl ="), end = script.indexOf("  renderDirtyIndicator();\n  updatePendingUi();", start);
  expect(start).toBeGreaterThanOrEqual(0);
  const location = { search: "", href: "https://admin.test" + address, pathname: address, reload() {} };
  const chunk = await servedWidgetChunk(document, env(db));
  const window: Record<string, any> = { location, addEventListener() {}, confirm: () => true,
    setTimeout: (run: () => void, ms: number) => { if (ms === 1500) { active++; void setImmediate().then(() => { active--; run(); }); } return 0; } };
  const api = runInNewContext(chunk + "\n;" + script.slice(start, end)
    + "studioBooted = true; mountStudioModule('different-here'); return { dirty: function () { return dirty; }, move: doMoveToFrame, node: function () { return state.content.components; } }; }());", {
    document, fetch, URL, URLSearchParams, setTimeout: () => 0, clearTimeout() {}, window, console,
  }) as { dirty(): boolean; move(qid: string, funnel: { public_id: string; name: string }): void; node(): any[] };
  await settle();
  const row = () => db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(SEC.a) as Record<string, any>;
  return { db, document, calls, bodies, on, hold, settle, window, location, api, row,
    save: document.getElementById("lg-section-save")!, name: document.getElementById("lg-section-name")!,
    frame: () => JSON.parse((db.prepare("SELECT frame_config_json f FROM leadgen_funnels WHERE public_id=?").get(FUNNEL) as any).f) };
}

describe("7 · Move to funnel layout", { timeout: 30_000 }, () => {
  it("while a save of the same layout runs: both are kept", async () => {
    const s = await studio(), saves = s.window.__LG_LOOK_SAVES__;
    expect(saves).toBeTruthy();
    const url = API + "/funnels/" + FUNNEL + "/frame";
    s.api.node().push({ type: "BackButton", question_id: "foot", props: { label: "Go back" } });
    let go!: () => void;
    const gate = new Promise<void>(resolve => { go = resolve; });
    let first = true;
    s.on.before = async call => { if (first && call.startsWith("PUT ")) { first = false; await s.hold(gate); } };
    const logo = saves.enqueue(async () => {
      const { frame_config } = await (await saves.fetch(url, {})).json();
      return saves.fetch(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ frame_config_json: { ...frame_config, header: { ...frame_config.header, tagline: "NEW" } } }) });
    });
    await s.settle();
    s.api.move("foot", { public_id: FUNNEL, name: "Synthetic" });
    await s.settle();
    go();
    await logo;
    await s.settle();
    const why = s.calls.join("\n");
    expect.soft(s.frame().header.tagline, why).toBe("NEW");
    expect(s.frame().back, why).toEqual({ style: "text", label: "Go back" });
  });
});

describe("7 · Move to funnel layout, an answer gets lost", { timeout: 30_000 }, () => {
  const heading = { type: "QuestionHeadline", question_id: "head", props: { text: "Stay" }, look: { headline: { "text.size": 20 } } };
  const part = { type: "BackButton", question_id: "foot", props: { label: "Go back" } };
  const PATCH = "PATCH sections/" + SEC.a, PUT = "PUT funnels/" + FUNNEL + "/frame", LAYOUT = { style: "text", label: "Go back" };
  const STAYS = "The element stays in this Section.", UNKNOWN = "No connection, so the move may or may not be saved. Reload to see what is stored.";
  async function editor() {
    const s = await studio(false, [heading, part]);
    // The heading's look is shown in its older control, so the text on the page never equals the stored text.
    expect(s.api.node()[0].props.dyn?.title_appearance?.size_px).toBe(20);
    const record = () => s.db.prepare("SELECT frame_config_json f, theme_json t FROM leadgen_funnels WHERE public_id=?").get(FUNNEL);
    const before = JSON.stringify(record());
    return { ...s, stored: () => JSON.parse(s.row().content_json).components.map((c: any) => c.question_id), ids: () => s.api.node().map((n: any) => n.question_id),
      untouched: () => JSON.stringify(record()) === before,
      said: () => s.document.querySelector("[data-studio-drop-refusal]")?.textContent ?? "", note: () => s.document.querySelector("[data-studio-pending-note]")?.textContent ?? "",
      /** The nth request of this kind gets no answer: before it reaches the server, or after it was stored. */
      lose(call: string, when: "before" | "after", n = 1) {
        const was = s.on[when];
        let seen = 0;
        s.on[when] = async (now, init) => { await was(now, init); if (now === call && ++seen === n) throw new Error(LOST); };
      },
      async move() { s.api.move("foot", { public_id: FUNNEL, name: "Synthetic" }); await s.settle(); },
      async rename(name: string) { change(s.name, name); press(s.save); await s.settle(); return s.row().section_name; } };
  }
  it("the section's, after it was stored: the move counts, and the next Save too", async () => {
    const s = await editor();
    s.lose(PATCH, "after");
    await s.move();
    expect.soft(s.stored(), s.calls.join("\n")).toEqual(["head"]);
    expect.soft(s.frame().back, s.said()).toEqual(LAYOUT);
    expect.soft(s.note()).toContain("was saved without the element");
    expect.soft(s.ids()).toEqual(["head"]);
    expect.soft(s.api.dirty()).toBe(false);
    expect(await s.rename("Renamed")).toBe("Renamed");
    expect(JSON.parse(s.row().content_json).components[0]).toEqual(heading);
  });
  it("the section's, and the first read after it too: the same", async () => {
    const s = await editor();
    s.lose(PATCH, "after");
    s.lose("GET sections/" + SEC.a, "before", 2);
    await s.move();
    expect.soft([s.stored(), s.frame().back], s.said()).toEqual([["head"], LAYOUT]);
    expect(s.note()).toContain("was saved without the element");
  });
  it("the section's, before it was stored: both are as before; pressed again, it counts", async () => {
    const s = await editor();
    s.lose(PATCH, "before");
    await s.move();
    expect.soft(s.said()).toContain(STAYS);
    expect.soft([s.stored(), s.ids(), s.untouched()], s.calls.join("\n")).toEqual([["head", "foot"], ["head", "foot"], true]);
    await s.move();
    expect([s.stored(), s.ids(), s.frame().back]).toEqual([["head"], ["head"], LAYOUT]);
  });
  it("the section's, while somebody else stored other content: theirs stays, the layout goes back", async () => {
    const s = await editor(), theirs = JSON.stringify({ components: [{ ...heading, props: { text: "Theirs" } }, part] });
    s.on.before = async call => {
      if (call !== PATCH) return;
      s.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(theirs, SEC.a);
      throw new Error(LOST);
    };
    await s.move();
    expect.soft(s.said()).toContain(STAYS);
    expect([s.row().content_json, s.untouched()]).toEqual([theirs, true]);
  });
  it("the section refuses: both are as before", async () => {
    const s = await editor();
    s.on.before = async (call, init) => { if (call === PATCH) init.body = "{"; };
    await s.move();
    expect.soft(s.said()).toContain(STAYS);
    expect([s.stored(), s.ids(), s.untouched()]).toEqual([["head", "foot"], ["head", "foot"], true]);
  });
  it("the layout's, after it was stored: the move goes on and stands in one place", async () => {
    const s = await editor();
    s.lose(PUT, "after");
    await s.move();
    expect.soft([s.stored(), s.ids(), s.frame().back], s.said()).toEqual([["head"], ["head"], LAYOUT]);
    expect(s.note()).toContain("was saved without the element");
  });
  it("the layout's, before it was stored: nothing moved; pressed again, it counts", async () => {
    const s = await editor();
    s.lose(PUT, "before");
    await s.move();
    expect.soft(s.said()).toContain("the element stays in this Section.");
    expect.soft([s.stored(), s.ids(), s.untouched()]).toEqual([["head", "foot"], ["head", "foot"], true]);
    await s.move();
    expect([s.stored(), s.frame().back]).toEqual([["head"], LAYOUT]);
  });
  it("the layout's, after it was stored, and then the section refuses: both are as before", async () => {
    const s = await editor();
    s.on.before = async (call, init) => { if (call === PATCH) init.body = "{"; };
    s.lose(PUT, "after");
    await s.move();
    expect.soft(s.said()).toContain(STAYS);
    expect([s.stored(), s.ids(), s.untouched()]).toEqual([["head", "foot"], ["head", "foot"], true]);
  });
  it("the layout's, somebody else changed the layout right after, and the section refuses: theirs stays, and it says the part stands twice", async () => {
    const s = await editor();
    s.on.before = async (call, init) => { if (call === PATCH) init.body = "{"; };
    let first = true;
    s.on.after = async call => {
      if (call !== PUT || !first) return;
      first = false;
      s.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE public_id=?").run(JSON.stringify({ ...s.frame(), mobile: { side_margin_px: 23 } }), FUNNEL);
      throw new Error(LOST);
    };
    await s.move();
    expect.soft(s.said()).toContain("The element now stands in both places. Remove one of them.");
    expect([s.stored(), s.frame().back, s.frame().mobile]).toEqual([["head", "foot"], LAYOUT, { side_margin_px: 23 }]);
  });
  it("the answer to putting the layout back: it is read, and said as it is", async () => {
    const s = await editor();
    s.on.before = async (call, init) => { if (call === PATCH) init.body = "{"; };
    s.lose(PUT, "after", 2);
    await s.move();
    expect.soft(s.said()).toContain(STAYS);
    expect([s.stored(), s.untouched()]).toEqual([["head", "foot"], true]);
  });
  it.each([PATCH, PUT])("%s, and nothing answers any more: it says that it is not known", async call => {
    const s = await editor();
    let down = false;
    s.on.before = async now => { if (down) throw new Error(LOST); if (now === call) down = true; };
    s.lose(call, "after");
    await s.move();
    expect(s.said()).toBe(UNKNOWN);
  });
});

describe("10 · The Section editor's Save", { timeout: 30_000 }, () => {
  async function saving(how: "stored" | "lost" = "stored") {
    const s = await studio();
    let go!: () => void;
    const gate = new Promise<void>(resolve => { go = resolve; });
    let first = true;
    s.on.before = async call => { if (first && call.startsWith("PATCH sections/")) { first = false; await s.hold(gate); if (how === "lost") throw new Error(LOST); } };
    change(s.name, "PRESSED");
    press(s.save);
    await s.settle();
    return { ...s, go: async () => { go(); await s.settle(); } };
  }
  const label = (s: { api: { node(): any[] } }) => s.api.node()[0];
  it("nothing typed after the press: saved, and the page opens again, as before", async () => {
    const s = await saving(), before = s.location.href;
    await s.go();
    expect(s.row().section_name).toBe("PRESSED");
    expect(s.api.dirty()).toBe(false);
    expect(s.location.href).not.toBe(before);
  });
  it("a name typed after the press stays unsaved, the page stays, the next Save sends it", async () => {
    const s = await saving(), before = s.location.href;
    change(s.name, "LATER");
    await s.go();
    expect.soft(s.row().section_name).toBe("PRESSED");
    expect.soft(s.api.dirty(), "unsaved mark").toBe(true);
    expect.soft(s.location.href).toBe(before);
    expect.soft(s.save.disabled).toBe(false);
    press(s.save);
    await s.settle();
    expect(s.row().section_name).toBe("LATER");
  });
  it("a part changed on the canvas after the press: the same", async () => {
    const s = await saving(), before = s.location.href, studio = s.window.__LG_INSPECTOR__.studio;
    const parts = label(s) && s.api.node().length;
    studio.insert("TextBlock", { where: "end" });
    expect(s.api.node()).toHaveLength(parts + 1);
    await s.go();
    expect.soft(s.api.dirty(), "unsaved mark").toBe(true);
    expect.soft(s.location.href).toBe(before);
    expect.soft(s.save.disabled).toBe(false);
    press(s.save);
    await s.settle();
    expect(JSON.parse(s.row().content_json).components, JSON.stringify(s.bodies)).toHaveLength(parts + 1);
  });
  it.each([false, true])("a new section, a name typed after the press: %s", async typed => {
    const s = await studio(true), before = s.location.href;
    let go!: () => void, said = "";
    const gate = new Promise<void>(resolve => { go = resolve; });
    let first = true;
    s.on.after = async (call, init) => { if (call === "POST sections") said = String(init.body).slice(0, 600); };
    s.on.before = async call => { if (first && call === "POST sections") { first = false; await s.hold(gate); } };
    change(s.name, "PRESSED");
    for (const [id, value] of [["lg-section-activity", "quiz_funnels"], ["lg-section-vertical", "home_insurance"], ["lg-section-headline", "Hello"]]) {
      const input = s.document.getElementById(id!);
      if (input?.tagName === "SELECT") {
        const option = s.document.createElement("option");
        option.setAttribute("value", value!);
        input.appendChild(option);
      }
      if (input) change(input, value!);
    }
    press(s.save);
    await s.settle();
    if (typed) change(s.name, "LATER");
    go();
    await s.settle();
    const made = s.db.prepare("SELECT section_name FROM leadgen_sections ORDER BY id DESC LIMIT 1").get() as any;
    expect(made.section_name, s.calls.join("\n") + s.document.root.querySelectorAll("[data-save-field-error], .form-error, #lg-section-error").map(e => e.textContent).join("|") + said).toBe("PRESSED");
    expect(s.location.href === before, "the page stays").toBe(typed);
    expect(s.api.dirty()).toBe(typed);
  });
  it("lost: the button comes back and both edits stand", async () => {
    const s = await saving("lost");
    change(s.name, "LATER");
    await s.go();
    expect.soft([s.save.disabled, s.api.dirty(), s.name.value]).toEqual([false, true, "LATER"]);
    press(s.save);
    await s.settle();
    expect(s.row().section_name).toBe("LATER");
  });
});

describe("The step list, changed on Templates and in the settings panel", () => {
  const STEPS = "theme-progress/style/step-names-named-steps", GAP = "theme-progress/style/segment-gap";
  const CLASH = "The steps were changed on Templates and here. Those on Templates are saved. Take the change here back, then make it again.";
  const step = (label: string, screens: string[]) => ({ label, screens });
  const FIRST = [step("One", [SEC.a]), step("Two", [SEC.b])];
  async function steps() {
    const p = await page("Quote", { path: "/admin/leadgen/quotes/" + QUOTE + "/edit?screen=part-defaults", progress: { sections: { segments: FIRST, hide_on: [], hide_unmapped: false } } });
    await p.open("theme-progress");
    const panel = () => p.get(p.control(STEPS)).querySelectorAll("input").filter(i => (i.getAttribute("type") ?? "text") === "text");
    const templates = () => p.document.querySelectorAll('[data-dyn-progress-controls="dyn_sections"] [data-l6-segment] [data-l6-label]');
    const stored = () => JSON.parse((p.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE area='progress'").get() as { json: string }).json).sections;
    expect([panel().map(i => i.value), templates().map(i => i.value)]).toEqual([["One", "Two"], ["One", "Two"]]);
    return { ...p, panel, templates, stored, names: () => stored().segments.map((s: any) => s.label),
      gap: () => p.get(p.control(GAP)).querySelector("input")! };
  }
  const shown = (p: Awaited<ReturnType<typeof steps>>) => [p.templates().map(i => i.value), p.panel().map(i => i.value)];

  it.each([["the same step", 0], ["another step", 1]] as const)("both changed, %s: Templates' list is stored, the panel's is refused aloud and stays marked; everything else is stored", async (_, at) => {
    const p = await steps();
    change(p.templates()[0]!, "On Templates");
    change(p.panel()[at]!, "In the panel");
    change(p.gap(), "7");
    change(p.tagline(), "NEW LINE");
    p.save();
    await p.settle();
    expect.soft([p.names(), p.stored().gap_px], p.writes().join("\n")).toEqual([["On Templates", "Two"], 7]);
    expect.soft(JSON.parse((p.db.prepare("SELECT frame_config_json f FROM leadgen_funnels WHERE id=61").get() as any).f).header.tagline).toBe("NEW LINE");
    expect.soft(p.main()).toContain(CLASH);
    expect.soft(shown(p)).toEqual([["On Templates", "Two"], at ? ["One", "In the panel"] : ["In the panel", "Two"]]);
    expect.soft(p.asksBeforeLeaving()).toBe(true);
    expect(p.left()).toEqual(["quote-area:progress: sections.segments"]);
  });
  it.each(["templates", "panel"] as const)("only %s changed: it is stored and both show it", async side => {
    const p = await steps();
    change(p[side]()[0]!, "Changed");
    p.save();
    await p.settle();
    expect.soft(p.main()).toBe("Saved.");
    expect.soft(p.stored().segments).toEqual([step("Changed", [SEC.a]), FIRST[1]]);
    expect.soft(p.left()).toEqual([]);
    expect(shown(p)).toEqual([["Changed", "Two"], ["Changed", "Two"]]);
  });
  it("twice, then put back in the panel: it shows the stored list, and a new change is stored; and back again", async () => {
    const p = await steps();
    change(p.templates()[1]!, "On Templates");
    change(p.panel()[0]!, "In the panel");
    for (let n = 0; n < 2; n++) {
      p.save();
      await p.settle();
      expect.soft(p.main(), "press " + n).toContain(CLASH);
      expect.soft(p.names()).toEqual(["One", "On Templates"]);
    }
    change(p.panel()[0]!, "One");
    await p.advance(0);
    expect.soft(shown(p)).toEqual([["One", "On Templates"], ["One", "On Templates"]]);
    for (const name of ["In the panel", "One"]) {
      change(p.panel()[0]!, name);
      p.save();
      await p.settle();
      expect.soft([p.main(), p.names()]).toEqual(["Saved.", [name, "On Templates"]]);
    }
    expect(p.asksBeforeLeaving()).toBe(false);
  });
  it("refused by the server: both lists and the rest stay; the next Save says the clash and stores the rest", async () => {
    const p = await steps();
    let lose = true;
    p.on.before = async call => { if (lose && call.startsWith("PUT dyn/l6/progress")) throw new Error(LOST); };
    change(p.templates()[0]!, "On Templates");
    change(p.panel()[0]!, "In the panel");
    change(p.gap(), "7");
    p.save();
    await p.settle();
    expect.soft([p.stored().segments, p.stored().gap_px]).toEqual([FIRST, undefined]);
    expect.soft(shown(p)).toEqual([["On Templates", "Two"], ["In the panel", "Two"]]);
    expect.soft(p.left()).toEqual(["quote-area:progress: sections.gap_px, sections.segments"]);
    lose = false;
    p.save();
    await p.settle();
    expect.soft([p.names(), p.stored().gap_px]).toEqual([["On Templates", "Two"], 7]);
    expect.soft(p.main()).toContain(CLASH);
    expect(p.left()).toEqual(["quote-area:progress: sections.segments"]);
  });
  it.each([["another step", 1], ["the same step", 0]] as const)("Templates' list is on its way, %s changed and saved in the panel: nothing is overwritten", async (_, at) => {
    const p = await steps();
    let first = true;
    p.on.before = async call => { if (first && call.startsWith("PUT dyn/l6/progress")) { first = false; await p.hold(); } };
    change(p.templates()[0]!, "On Templates");
    p.save();
    await p.settle();
    expect(p.held()).toBe(1);
    change(p.panel()[at]!, "In the panel");
    press(p.header());
    await p.settle();
    await p.release();
    expect.soft(p.names(), p.said()).toEqual(["On Templates", "Two"]);
    expect.soft(p.said()).toContain(CLASH);
    expect.soft(p.panel()[at]!.value).toBe("In the panel");
    expect(p.left()).toEqual(["quote-area:progress: sections.segments"]);
  });
  it("the panel's list is on its way, another one typed on Templates and saved: nothing is overwritten, both stay", async () => {
    const p = await steps();
    let first = true;
    p.on.before = async call => { if (first && call.startsWith("PUT dyn/l6/progress")) { first = false; await p.hold(); } };
    change(p.panel()[0]!, "In the panel");
    press(p.header());
    await p.settle();
    expect(p.held()).toBe(1);
    change(p.templates()[1]!, "On Templates");
    p.save();
    await p.settle();
    await p.release();
    expect.soft(p.names()).toEqual(["In the panel", "Two"]);
    expect.soft(p.main()).toContain("Unsaved changes in Progress.");
    expect.soft(p.templates()[1]!.value).toBe("On Templates");
    expect(p.asksBeforeLeaving()).toBe(true);
  });
});

describe("A version's own look", () => {
  const swatches = (p: Page) => p.document.querySelectorAll('[data-harmony-role="accent"][data-harmony-step]');
  const look = (p: Page) => JSON.parse((p.db.prepare("SELECT frame_overrides_json f FROM leadgen_funnel_variants WHERE id=62").get() as any).f ?? "null");
  const accent = (p: Page) => look(p)?.theme?.palette?.accent;
  async function version() {
    const p = await page("Quote", { version: true });
    const own = p.get('[data-override-group="theme"][value="override"]');
    own.checked = true;
    own.fire("change");
    return p;
  }
  /** Picks the nth shade of the version's accent colour. */
  function shade(p: Page, n: number) { swatches(p)[n]!.click(); }
  function lose(p: Page, when: "before" | "after") {
    let first = true;
    p.on[when] = async call => { if (first && call === "PUT variants/" + VERSION) { first = false; throw new Error(LOST); } };
  }
  async function save(p: Page) { p.save(); await p.settle(); return p.main(); }

  it("its answer got lost after it was stored: the next Save counts, nobody else is blamed", async () => {
    const p = await version();
    shade(p, 1);
    lose(p, "after");
    expect.soft(await save(p)).not.toContain("Saved.");
    const stored = accent(p);
    expect(stored).toBeTruthy();
    expect.soft(p.asksBeforeLeaving()).toBe(true);
    expect.soft(await save(p)).toBe("Saved.");
    expect.soft(accent(p)).toBe(stored);
    expect(p.asksBeforeLeaving()).toBe(false);
  });
  it("the same, with another colour picked before the next Save; and once more", async () => {
    const p = await version();
    shade(p, 1);
    lose(p, "after");
    await save(p);
    const seen = [accent(p)];
    for (const n of [2, 1]) {
      shade(p, n);
      expect.soft(await save(p)).toBe("Saved.");
      seen.push(accent(p));
    }
    expect(new Set(seen).size).toBe(2);
    expect(seen[2]).toBe(seen[0]);
  });
  it("lost before it was stored, and somebody else changed the version: it is said, theirs stays", async () => {
    const p = await version(), theirs = { progress: { thickness: "l" } };
    shade(p, 1);
    lose(p, "before");
    await save(p);
    p.db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json=? WHERE id=62").run(JSON.stringify(theirs));
    expect.soft(await save(p)).toContain("Someone else made changes");
    expect(look(p)).toEqual(theirs);
  });
  it("a theme for this version only, its answer lost after it was stored: applied, and the next Save keeps it", async () => {
    const p = await version();
    await p.open("theme-library");
    const entry = p.get('[data-insp-entry="theme-library"]');
    press(entry.querySelectorAll("button").find(b => b.textContent.trim() === "This version only")!);
    lose(p, "after");
    change(p.get(p.control("theme-library/this-funnel/theme") + " select"), "second");
    await p.settle();
    await p.advance(0);
    expect.soft(entry.querySelector("[data-theme-screen-status]")?.textContent).toContain("Theme applied.");
    expect(look(p)).toEqual({ theme_id: "second" });
    shade(p, 1);
    expect.soft(await save(p)).toBe("Saved.");
    expect.soft(look(p).theme_id).toBe("second");
    expect(accent(p)).toBeTruthy();
  });
  it("a theme picked for this version, a colour and Save right after: both are stored", async () => {
    const p = await version();
    await p.open("theme-library");
    press(p.get('[data-insp-entry="theme-library"]').querySelectorAll("button").find(b => b.textContent.trim() === "This version only")!);
    let first = true;
    p.on.before = async call => { if (first && call.startsWith("PUT ")) { first = false; await p.hold(); } };
    change(p.get(p.control("theme-library/this-funnel/theme") + " select"), "second");
    await p.settle();
    expect(p.held()).toBe(1);
    shade(p, 1);
    p.save();
    await p.settle();
    await p.release();
    expect.soft(p.main()).toBe("Saved.");
    expect.soft(look(p).theme_id).toBe("second");
    expect(accent(p)).toBeTruthy();
  });
  it("a colour changed while its Save runs stays unsaved and goes with the next one", async () => {
    const p = await version();
    shade(p, 1);
    let first = true;
    p.on.before = async call => { if (first && call.startsWith("PUT variants/")) { first = false; await p.hold(); } };
    p.save();
    await p.settle();
    expect(p.held()).toBe(1);
    shade(p, 2);
    await p.release();
    const pressed = accent(p);
    expect.soft(pressed).toBeTruthy();
    expect.soft(p.asksBeforeLeaving(), "marked unsaved").toBe(true);
    expect.soft(await save(p)).toBe("Saved.");
    expect.soft(accent(p)).not.toBe(pressed);
    expect(p.asksBeforeLeaving()).toBe(false);
  });
});
