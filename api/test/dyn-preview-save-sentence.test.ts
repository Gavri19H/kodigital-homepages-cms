// The preview draws an unsaved theme or layout that the save would refuse. It keeps drawing, and its answer carries the
// sentence of the save itself, on both preview routes, so a person reads it before pressing Save. Nothing is written.
import { setImmediate as settle } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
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

const byVersion = (body: Row) => w.call("POST", "/variants/" + version.public_id + "/preview", { mode: "section", ...body });
const byScreen = (draft_theme: unknown) => w.call("POST", "/sections/preview", {
  content_json: { components: [{ type: "ContinueButton", question_id: "go", props: { label: "Continue" } }] }, viewport: "desktop",
  frame_context: { funnel_public_id: funnel.public_id, variant_public_id: version.public_id, draft_theme } });
const newerFrame = () => ({ ...frame, progress: { style: "dyn_sections" } });

describe("the preview's answer carries the save's sentence", () => {
  it.each([
    ["a theme, version preview", () => byVersion({ draft_theme: { theme_id: DYN_THEME } }), () => ["theme", { theme_json: { theme_id: DYN_THEME } }]],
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

  it("no sentence for a theme that no longer exists, or for another funnel's theme tried on: drawn as before", async () => {
    const gone = await byVersion({ draft_theme: { theme_id: "thm_gone" } });
    const triedOn = await byVersion({ draft_theme: { theme_id: DYN_THEME }, draft_frame_overrides: {} });
    for (const reply of [gone, triedOn]) {
      expect(reply.status).toBe(200);
      expect(reply.json.preview.html).toContain("lg-");
      expect(reply.json).not.toHaveProperty("save_refusal");
    }
  }, 120_000);

  it("a check that fails never stops the drawing", async () => {
    const said = vi.spyOn(console, "error").mockImplementation(() => {});
    const guard = vi.spyOn(await import("../src/public/leadgen/look/engine-guard"), "engineSwitchRefusal").mockRejectedValue(new Error("planted"));
    try {
      const reply = await byVersion({ draft_theme: { theme_id: DYN_THEME } });
      expect(reply.status).toBe(200);
      expect(reply.json.preview.html).toContain("lg-");
      expect(reply.json).not.toHaveProperty("save_refusal");
      expect(guard).toHaveBeenCalled();
    } finally { guard.mockRestore(); said.mockRestore(); }
  }, 120_000);

  it("both drafts at once: the layout is drawn and the theme's refusal is said", async () => {
    const reply = await byVersion({ draft_theme: { theme_id: DYN_THEME }, draft_frame_config: newerFrame() });
    expect(reply.status).toBe(200);
    expect(reply.json.save_refusal).toMatch(/^This save would switch the funnel's engine/);
  }, 120_000);
});

describe("the Templates canvas", () => {
  const extra: PropertyDescriptorMap = {
    firstElementChild: { get(this: MiniNode) { return this.children[0] ?? null; } },
    options: { get(this: MiniNode) { return this.querySelectorAll("option"); } },
  };
  beforeAll(() => { for (const [name, d] of Object.entries(extra)) Object.defineProperty(MiniNode.prototype, name, { configurable: true, ...d }); });
  afterAll(() => { for (const name of Object.keys(extra)) Reflect.deleteProperty(MiniNode.prototype, name); });

  it("says it under the drawing, and takes it away when a theme the save accepts is picked", async () => {
    const boot = { funnel_public_id: funnel.public_id, selected_variant: version.public_id, selected_variant_is_control: true,
      frame: (await w.call("GET", "/funnels/" + funnel.public_id + "/frame")).json, sections: [] };
    const document = miniDocument(`<html><head></head><body><div id="lg-quote-editor" data-funnel-public-id="${funnel.public_id}"
      data-variant-public-id="${version.public_id}">${renderTemplatesTabPanel(true, [], true)}
      <script id="lg-quote-data" type="application/json">${JSON.stringify(boot)}</script></div></body></html>`);
    let draw = () => {};
    const window = { Event, confirm: vi.fn(), addEventListener() {}, clearTimeout() {},
      setTimeout(fn: () => void, ms: number) { if (ms === 300) draw = fn; return 1; }, location: { hash: "#tab=templates", search: "" } };
    const fetch = async (url: string, init?: { method?: string; body?: string }) => {
      const reply = await w.call(init?.method ?? "GET", url.replace("/api/admin/leadgen", ""), init?.body ? JSON.parse(init.body) : undefined);
      return new Response(JSON.stringify(reply.json), { status: reply.status });
    };
    runInNewContext(document.querySelector('[data-panel="templates"] script')!.textContent,
      { window, document, Event, FormData, URLSearchParams, setTimeout: window.setTimeout, fetch });
    await settle();
    const choose = async (theme: string) => {
      const select = document.querySelector("#lg-tpl-theme-select")!;
      select.value = theme;
      select.fire("change");
      const frameBefore = document.querySelector("#lg-tpl-canvas-iframe")!.getAttribute("srcdoc");
      draw();
      await vi.waitFor(() => expect(document.querySelector("#lg-tpl-canvas-iframe")!.getAttribute("srcdoc")).not.toBe(frameBefore), 20_000);
      await settle();
      return document.querySelector("#lg-tpl-canvas-status")!.textContent;
    };
    expect(await choose(DYN_THEME)).toContain("This save would switch the funnel's engine");
    expect(await choose(PLAIN_THEME)).not.toContain("This save would");
  }, 120_000);
});
