// A preview draws a theme or layout that its save would refuse. It keeps drawing, and when the caller says that it saves this draft
// (save_check), the answer carries the save's own sentence, so a person reads it before pressing Save. A theme only tried on (Templates,
// Play, "Preview this funnel in") is never asked about. Nothing is written.
import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { looksMoveCompareScript } from "../src/admin/leadgen/looks-move/compare-view";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { renderThemesTabPanel } from "../src/admin/leadgen/quotes-tabs/themes";
import { DYN_THEME, PLAIN_THEME, storedInputs, world, type Row, type World } from "./helpers/dyn-look-i2-writers";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

let w: World;
let funnel: Row, version: Row, frame: Row;

const pick = (row: Row) => w.db.prepare("SELECT * FROM leadgen_funnels WHERE id = ?").get(row.id) as Row;
beforeEach(async () => {
  w = world();
  const rows = w.db.prepare(`SELECT DISTINCT f.* FROM leadgen_funnels f JOIN leadgen_quotes q ON q.default_funnel_id = f.id
    JOIN leadgen_funnel_variants v ON v.funnel_id = f.id AND v.status = 'active' ORDER BY f.id`).all() as Row[];
  for (const row of rows) {
    if ((await w.call("GET", "/funnels/" + row.public_id + "/engine")).json.dyn_engine === false) { funnel = row; break; }
  }
  expect(funnel, "a funnel on the older engine").toBeTruthy();
  version = w.db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ? AND status = 'active' ORDER BY id").get(funnel.id) as Row;
  frame = JSON.parse(funnel.frame_config_json ?? '{"version":1,"template":"centered"}');
}, 120_000);

const byVersion = (body: Row) => w.call("POST", "/variants/" + version.public_id + "/preview", { mode: "section", save_check: true, ...body });
const byScreen = (draft_theme: unknown, save_check = true) => w.call("POST", "/sections/preview", { save_check,
  content_json: { components: [{ type: "ContinueButton", question_id: "go", props: { label: "Continue" } }] }, viewport: "desktop",
  frame_context: { funnel_public_id: funnel.public_id, variant_public_id: version.public_id, draft_theme } });
const newerFrame = () => ({ ...frame, progress: { style: "dyn_sections" } });

describe("the preview's answer carries the save's sentence", () => {
  it.each([
    ["a theme, screen preview", () => byScreen({ theme_id: DYN_THEME }), () => ["theme", { theme_json: { theme_id: DYN_THEME } }]],
    ["a layout, version preview", () => byVersion({ draft_frame_config: newerFrame() }), () => ["frame", { frame_config_json: newerFrame() }]],
  ] as [string, () => ReturnType<World["call"]>, () => [string, Row]][])("%s", async (_, preview, save) => {
    const before = storedInputs(w);
    const drawn = await preview(), again = await preview();
    expect(storedInputs(w), "a preview writes nothing").toBe(before);
    const [path, body] = save();
    const refused = await w.call("PUT", "/funnels/" + funnel.public_id + "/" + path, body);
    expect(refused.status).toBe(409);
    expect(drawn.status).toBe(200);
    expect(drawn.json.preview.html).toContain("lg-");
    expect(drawn.json.save_refusal).toBe(refused.json.error);
    expect(again.json.save_refusal).toBe(refused.json.error);
  }, 120_000);

  it("a theme the save takes, the stored theme and no draft carry no sentence", async () => {
    const stored = JSON.parse(pick(funnel).theme_json ?? "null");
    const before = storedInputs(w);
    for (const reply of [await byVersion({ draft_theme: { theme_id: PLAIN_THEME } }), await byScreen({ theme_id: PLAIN_THEME }),
      await byVersion({}), await byVersion({ draft_frame_config: frame }), ...(stored ? [await byScreen(stored)] : [])]) {
      expect(reply.status).toBe(200);
      expect(reply.json).not.toHaveProperty("save_refusal");
    }
    expect(storedInputs(w)).toBe(before);
    expect((await w.call("PUT", "/funnels/" + funnel.public_id + "/theme", { theme_json: { theme_id: PLAIN_THEME } })).status).toBe(200);
  }, 120_000);

  it("no sentence for a theme only tried on, a theme that no longer exists, or a caller that did not ask: drawn all the same", async () => {
    for (const reply of [await byVersion({ draft_theme: { theme_id: DYN_THEME } }), await byScreen({ theme_id: "thm_gone" }),
      await byScreen({ theme_id: DYN_THEME }, false), await byVersion({ draft_frame_config: newerFrame(), save_check: false })]) {
      expect(reply.status).toBe(200);
      expect(reply.json.preview.html).toContain("lg-");
      expect(reply.json).not.toHaveProperty("save_refusal");
    }
  }, 120_000);

  it("a check that fails never stops the drawing", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const guard = vi.spyOn(await import("../src/public/leadgen/look/engine-guard"), "engineSwitchRefusal").mockRejectedValue(new Error("planted"));
    try {
      const reply = await byVersion({ draft_frame_config: newerFrame() });
      expect(reply.status).toBe(200);
      expect(reply.json.preview.html).toContain("lg-");
      expect(reply.json).not.toHaveProperty("save_refusal");
      expect(guard).toHaveBeenCalled();
    } finally { guard.mockRestore(); said.mockRestore(); }
  }, 120_000);

  it("a layout with a theme tried on: only the layout is asked about, over the stored theme", async () => {
    const plain = await byVersion({ draft_theme: { theme_id: DYN_THEME }, draft_frame_config: { ...frame, progress: { style: "bar" } } });
    expect(plain.json).not.toHaveProperty("save_refusal");
    const refused = await w.call("PUT", "/funnels/" + funnel.public_id + "/frame", { frame_config_json: newerFrame() });
    const reply = await byVersion({ draft_theme: { theme_id: DYN_THEME }, draft_frame_config: newerFrame() });
    expect(reply.json.save_refusal).toBe(refused.json.error);
  }, 120_000);
});

// Each canvas as its own script runs it: what it sends, and what it says under the drawing.
describe("the canvases of the full editor", () => {
  const extra: PropertyDescriptorMap = {
    firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
    options: { get(this: MiniNode) { return this.querySelectorAll("option"); } },
  };
  beforeAll(() => { for (const [name, d] of Object.entries(extra)) Object.defineProperty(MiniNode.prototype, name, { configurable: true, ...d }); });
  afterAll(() => { for (const name of Object.keys(extra)) Reflect.deleteProperty(MiniNode.prototype, name); });
  const said = "This save would switch the funnel's engine";

  async function canvas(tab: "templates" | "themes", stored: Row, answer?: (url: string, body: Row | undefined, method: string) => Promise<Row> | undefined) {
    const boot = { funnel_public_id: funnel.public_id, selected_variant: version.public_id, selected_variant_is_control: true, sections: [],
      frame: { ...(await w.call("GET", "/funnels/" + funnel.public_id + "/frame")).json, frame_config: stored } };
    const panel = tab === "templates" ? renderTemplatesTabPanel(true, [], true) : renderThemesTabPanel(true, [], true);
    const document = miniDocument(`<html><head></head><body><div id="lg-quote-editor" data-funnel-public-id="${funnel.public_id}"
      data-variant-public-id="${version.public_id}">${panel}
      <script id="lg-quote-data" type="application/json">${JSON.stringify(boot)}</script></div></body></html>`);
    let timers: (() => void)[] = [];
    const window = { Event, confirm: vi.fn(() => true), addEventListener() {}, clearTimeout() { timers = []; },
      setTimeout(fn: () => void) { timers.push(fn); return timers.length; }, location: { hash: "#tab=" + tab, search: "" } };
    const asked: boolean[] = [];
    let running = 0;
    const fetch = async (url: string, init?: { method?: string; body?: string }) => {
      const body = init?.body ? JSON.parse(init.body) : undefined;
      if (url.endsWith("/preview")) asked.push(body.save_check === true);
      const planted = answer?.(url, body, init?.method ?? "GET");
      if (planted) return Response.json(await planted);
      running++;
      try {
        const reply = await w.call(init?.method ?? "GET", url.replace("/api/admin/leadgen", ""), body);
        return new Response(JSON.stringify(reply.json), { status: reply.status });
      } finally { running--; }
    };
    const scripts = document.querySelectorAll(`[data-panel="${tab}"] script`);
    runInNewContext(scripts.at(-1)!.textContent, { window, document, Event, FormData, URLSearchParams, setTimeout: window.setTimeout, fetch });
    const rest = async () => { do { await settle(); } while (running); await settle(); };
    await rest();
    const draw = async () => { const run = timers; timers = []; run.forEach(fn => fn()); await rest(); };
    return { document, asked, draw, rest, status: () => document.querySelector(tab === "templates" ? "#lg-tpl-canvas-status" : "#lg-theme-canvas-status")!.textContent };
  }

  it("Templates: a theme tried on says nothing", async () => {
    const ui = await canvas("templates", frame);
    const select = ui.document.querySelector("#lg-tpl-theme-select")!;
    select.value = DYN_THEME;
    select.fire("change");
    await ui.draw();
    expect(ui.asked.length).toBeGreaterThan(0);
    expect(ui.asked).not.toContain(true);
    expect(ui.status()).not.toContain(said);
  }, 120_000);

  it("Templates: a layout the save refuses is said, asked about once per layout, and gone when the layout is put back", async () => {
    const ui = await canvas("templates", frame);
    const pick = (style: string) => {
      const radios = ui.document.querySelectorAll('[data-frame-key="progress.style"]');
      for (const radio of radios) radio.checked = radio.value === style;
      radios.find(radio => radio.value === style)!.fire("change");
    };
    pick("dyn_sections");
    await ui.draw();
    expect(ui.asked.at(-1)).toBe(true);
    expect(ui.status()).toContain(said);
    // Drawn again for another reason: the sentence stays, without a second question.
    const select = ui.document.querySelector("#lg-tpl-theme-select")!;
    select.value = PLAIN_THEME;
    select.fire("change");
    await ui.draw();
    expect(ui.asked.at(-1)).toBe(false);
    expect(ui.status()).toContain(said);
    pick("bar");
    await ui.draw();
    expect(ui.status()).not.toContain(said);
  }, 120_000);

  it("Themes: the theme being saved is asked about, and what the save would say is shown beside its drawing", async () => {
    let release = (_: Row) => {};
    const ui = await canvas("themes", frame, (url, body, method) => {
      if (method === "PUT") return new Promise(resolve => { release = resolve; });
      if (url.endsWith("/sections/preview")) return Promise.resolve({ preview: { css: "", html: "<p>drawn</p>" }, ...(body?.save_check && { save_refusal: said }) });
      return undefined;
    });
    expect(ui.asked).toEqual([false]);
    expect(ui.status()).toBe("");
    const control = ui.document.querySelector('[data-theme-key="scales.radius"]')!;
    control.value = "round";
    control.fire("change");
    await ui.draw();
    await vi.waitFor(() => expect(ui.asked).toEqual([false, true]));
    await settle();
    expect(ui.status()).toBe(said);
    // The funnel is moved to the new engine: the same theme is asked about again.
    ui.document.root.fire("lg:engine-moved");
    await vi.waitFor(() => expect(ui.asked).toEqual([false, true, true]));
    release({ theme: {} });
  }, 120_000);

  it("Templates: after the move to the new engine the sentence goes, without a reload", async () => {
    const ui = await canvas("templates", frame);
    const radios = ui.document.querySelectorAll('[data-frame-key="progress.style"]');
    for (const radio of radios) radio.checked = radio.value === "dyn_sections";
    radios.find(radio => radio.checked)!.fire("change");
    await ui.draw();
    expect(ui.status()).toContain(said);
    // The real move: the comparison screen's own two requests, then what its button announces.
    const path = "/dyn/looks-move/" + funnel.public_id;
    const shown = await w.call("GET", path + "/compare");
    expect(shown.status, JSON.stringify(shown.json).slice(0, 300)).toBe(200);
    const moved = await w.call("POST", path, { token: shown.json.token });
    expect(moved.status, JSON.stringify(moved.json).slice(0, 300)).toBe(200);
    expect(looksMoveCompareScript).toContain("new CustomEvent('lg:engine-moved'");
    ui.document.root.fire("lg:engine-moved");
    await ui.draw();
    expect(ui.asked.at(-1)).toBe(true);
    expect(ui.status()).not.toContain(said);
  }, 120_000);
});
