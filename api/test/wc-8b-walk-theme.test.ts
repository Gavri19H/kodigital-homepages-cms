import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import { spec, themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import type { ScalarBinding } from "../src/admin/leadgen/inspector/types";
import { validateThemeBody } from "../src/admin/leadgen/themes-handlers";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
beforeAll(() => {
  // mini-dom uses fire() for its bubbling events. The standalone inspector uses DOM dispatchEvent.
  Object.defineProperty(MiniNode.prototype, "dispatchEvent", {
    configurable: true, value(this: MiniNode, event: Event) { return !this.fire(event.type).defaultPrevented; },
  });
});
afterAll(() => Reflect.deleteProperty(MiniNode.prototype, "dispatchEvent"));

// The saved themes of walk (funnel 41, theme_json.theme_id thm_new-theme-2) and walk-fit
// (funnel 42, thm_new-theme-3), as stored in production snapshot 3 (KV lg-funnel-themes).
const WALK_THEMES: Record<string, string> = {
  "thm_new-theme-2": "{\"id\":\"thm_new-theme-2\",\"name\":\"Walk\",\"roles\":{\"brand_primary\":\"#0F1F3D\",\"accent\":\"#369FFF\",\"page_bg\":\"#FFFFFF\",\"card\":\"#FFFFFF\",\"text\":\"#0F1F3D\",\"success\":\"#2BAE8E\",\"error\":\"#E8604A\"},\"typography\":{\"headline_font\":\"Poppins\",\"body_font\":\"Poppins\",\"base_px\":16,\"display_size\":\"m\",\"headline_px\":26,\"headline_weight\":800},\"controls\":{\"field_height\":\"large\",\"button_size\":\"l\",\"corners\":\"rounded\"},\"extra_roles\":{\"brand_secondary\":\"#1A2F52\",\"surface_wash\":\"#EDF4FB\",\"border\":\"#ECEDEF\",\"text_muted\":\"#7A90AB\",\"button_primary_bg\":\"#0F1F3D\",\"button_primary_text\":\"#FFFFFF\"},\"button_style\":{\"fill\":\"fill\",\"layout\":\"list\"},\"dyn\":{\"card_look\":{\"picture\":\"rounded\",\"label\":\"plain\"},\"number_look\":{\"look\":\"big\"},\"motion\":{\"speed\":\"quick\",\"enter\":\"fade_up\",\"screen\":\"fade\",\"selected\":\"filled\",\"reduce\":true},\"toast\":{\"style\":\"solid\",\"corner\":\"rounded\",\"place\":\"bottom\"},\"popups\":{\"shape\":\"sheet\",\"corner\":\"large\",\"shadow\":\"soft\",\"backdrop\":60,\"toast_seconds\":4},\"visuals\":{\"line\":\"accent\",\"fill\":\"primary-wash\",\"good\":\"#4ade80\",\"mid\":\"#fbbf24\",\"bad\":\"#f87171\",\"labels\":\"#7a90ab\",\"track\":\"#dde9f5\",\"highlight\":\"accent\"},\"checkout\":{\"plans\":\"list\",\"selected\":\"outline\",\"badge\":\"success\",\"crossed\":\"strike_muted\",\"crossed_colour\":\"error\"}}}",
  "thm_new-theme-3": "{\"id\":\"thm_new-theme-3\",\"name\":\"Walk-fit dark\",\"roles\":{\"brand_primary\":\"#A00101\",\"accent\":\"#389150\",\"page_bg\":\"#1C1F2F\",\"card\":\"#383A4B\",\"text\":\"#FFFFFF\",\"success\":\"#389150\",\"error\":\"#BB2931\"},\"typography\":{\"headline_font\":\"Inter\",\"body_font\":\"Inter\",\"base_px\":16,\"headline_px\":32,\"headline_weight\":700},\"controls\":{\"field_height\":\"large\",\"button_size\":\"l\",\"corners\":\"rounded\"},\"extra_roles\":{\"brand_secondary\":\"#383A4B\",\"surface_wash\":\"#2E3644\",\"border\":\"#2E3644\",\"text_muted\":\"#8696A6\",\"button_primary_bg\":\"#A00101\",\"button_primary_text\":\"#FFFFFF\"},\"button_style\":{\"fill\":\"fill\",\"layout\":\"list\"},\"dyn\":{\"motion\":{\"speed\":\"quick\",\"enter\":\"fade_up\",\"screen\":\"fade\",\"selected\":\"filled\",\"reduce\":true},\"popups\":{\"shape\":\"sheet_card\",\"corner\":\"large\",\"shadow\":\"soft\",\"backdrop\":60,\"toast_seconds\":4},\"visuals\":{\"line\":\"success\",\"fill\":\"primary-wash\",\"good\":\"success\",\"mid\":\"accent\",\"bad\":\"error\",\"labels\":\"text\",\"track\":\"border\",\"highlight\":\"accent\"},\"checkout\":{\"plans\":\"list\",\"selected\":\"outline\",\"badge\":\"success\",\"crossed\":\"strike_muted\",\"crossed_colour\":\"error\"}}}",
};
const snapshot = new URL("../../../kodigital-homepages-cms-dynfunnel-evidence/F/prod-snapshot-3/kv/lg-funnel-themes.json", import.meta.url);
const themes = Object.entries(WALK_THEMES).map(([id, text]) => ({ id, text }));

// Walk-critical rows of lane 8b on the saved theme (gate-logs/INT-M17/walk-critical.json).
const ROWS: Record<string, string[]> = {
  "theme-popups": ["pop-up-frame/shape", "pop-up-frame/corners", "pop-up-frame/shadow", "pop-up-frame/backdrop-darkness"],
  "theme-charts": ["charts/line", "charts/fill-under-a-line", "charts/good", "charts/middle", "charts/bad", "charts/labels", "charts/highlight"],
  "part-defaults": [
    "checkout-plans/plans-shown-as", "checkout-plans/picked-plan", "checkout-plans/badge-colour", "checkout-plans/crossed-price",
    "checkout-plans/crossed-price-colour", "motion/speed", "motion/how-parts-appear", "motion/change-to-the-next-screen",
    "motion/respect-reduce-motion-on-phones", "motion/picked-answer-motion-stored-read-by-question-parts",
    "fields/field-height", "buttons/size", "buttons/default-look",
  ],
  "theme-library": ["library/theme-name"],
};
// Conductor ruling, L8b-42 round 44: the walk-critical Buttons › Corners row stays pending. Its old inline
// button_defaults.radius binding saved {"theme_id", button_defaults} on walk funnels, which validateTheme rejects.
const BUTTON_CORNERS = "part-defaults/buttons/corners";
const BUTTON_CORNERS_REASON = "NEEDS: a saved-theme button-radius field persisted by the theme save and read by the visitor renderer (independent of Shapes)";
const screens = Object.keys(ROWS);
const rowIds = Object.entries(ROWS).flatMap(([screen, rows]) => rows.map(row => ({ screen, id: screen + "/" + row })));
// Rows stored on the saved theme record. The others are widgets, or inline funnel theme_json defaults.
const scalarRows = rowIds.filter(({ id }) => {
  const binding = spec.bindings[id];
  return binding?.kind === "scalar" && binding.owner === "theme";
});

interface Client {
  populate(entry: string, record: object, target: { owner: "theme" }): void;
  collect<T>(record: T): { changed: boolean; record: T };
  collectOwners(): unknown[];
  changes(): { path: string }[];
}
function inspector() {
  const document = miniDocument(renderInspectorV2({ live: true, sectionPublicId: null, quoteId: null }, { entries: screens }));
  const window = {} as { __LG_INSPECTOR__: Client };
  new Script(themeScreenClientScript("theme")).runInNewContext({ document, window, Event, FormData });
  const client = window.__LG_INSPECTOR__;
  const field = (id: string) => document.querySelector('[data-insp-control="' + id + '"]')!;
  return {
    client, field,
    open: (screen: string, record: object) => client.populate(screen, record, { owner: "theme" }),
    pressed: (id: string) => field(id).querySelector('[data-insp-option][aria-pressed="true"]')?.getAttribute("data-insp-option"),
    paths: () => client.changes().map(row => row.path),
  };
}
const read = (record: object, path: string) => path.split(".").reduce<unknown>((parent, key) =>
  parent == null ? undefined : (parent as Record<string, unknown>)[key], record);
const write = (record: object, path: string, value: unknown) => {
  const copy = structuredClone(record) as Record<string, unknown>;
  const keys = path.split(".");
  let node = copy;
  for (const key of keys.slice(0, -1)) node = (node[key] ??= {}) as Record<string, unknown>;
  node[keys.at(-1)!] = value;
  return copy;
};

it("binds every walk-critical saved-theme row and none is pending", () => {
  for (const [screen, rows] of Object.entries(ROWS)) for (const row of rows) {
    const id = screen + "/" + row;
    expect(spec.bindings[id], id).toBeDefined();
    expect(spec.pending, id).not.toContain(id);
    expect(Object.keys(PENDING_CONTROLS), id).not.toContain(id);
  }
});

it("keeps Buttons › Corners pending with the ruled reason, never on an inline funnel-theme path", () => {
  expect(spec.bindings[BUTTON_CORNERS]).toBeUndefined();
  expect(spec.pending).toContain(BUTTON_CORNERS);
  expect(spec.pendingReasons?.[BUTTON_CORNERS]).toBe(BUTTON_CORNERS_REASON);
  expect(spec.bindings["part-defaults/shapes/corners"]).toMatchObject({ owner: "theme", key: "K8a-20" });
});

it("names the walk rows that are not scalars on the saved theme record", () => {
  expect(rowIds.filter(row => !scalarRows.includes(row)).map(({ id }) => {
    const binding = spec.bindings[id]!;
    return [id, binding.kind, binding.kind === "scalar" ? binding.owner + ":" + binding.path : ""];
  })).toEqual([
    // Final bindings at L8b-42: both are saved-theme widgets (dyn-group at dyn.motion.reduce, and the picked-answer pair).
    ["part-defaults/motion/respect-reduce-motion-on-phones", "widget", ""],
    ["part-defaults/motion/picked-answer-motion-stored-read-by-question-parts", "widget", ""],
  ]);
});

it("the inline walk themes equal production snapshot 3", () => {
  if (!existsSync(snapshot) && process.env.REQUIRE_LIVE_COPY !== "1") return;
  const stored: Record<string, unknown> = JSON.parse(readFileSync(snapshot, "utf8"));
  for (const { id, text } of themes) expect(JSON.stringify(stored[id]), id).toBe(text);
});

it.each(themes.flatMap(theme => screens.map(screen => ({ ...theme, screen }))))("$id: $screen shows each stored value and writes nothing when opened and saved untouched", ({ text, screen }) => {
  const record = JSON.parse(text);
  const ui = inspector();
  ui.open(screen, record);
  for (const { id } of scalarRows.filter(row => row.screen === screen)) {
    const binding = spec.bindings[id] as ScalarBinding;
    const stored = read(record, binding.path);
    expect(stored, id + " stored at " + binding.path).not.toBeUndefined();
    const mapped = binding.valueMap?.find(item => item.stored === stored);
    const toggle = ui.field(id).querySelector('[role="switch"]');
    if (toggle) expect(toggle.checked, id).toBe(stored === true);
    else if (mapped) expect(ui.pressed(id), id).toBe(mapped.option);
    else if (binding.colour) expect(ui.field(id).querySelector("[data-insp-input]")?.value ?? ui.field(id).textContent, id).toContain(String(stored));
    else if (typeof stored === "boolean") expect(ui.pressed(id) ?? String(ui.field(id).querySelector("[data-insp-input]")?.checked), id).toBeTruthy();
    else expect(ui.field(id).querySelector("[data-insp-input]")?.value, id).toBe(String(stored));
  }
  const result = ui.client.collect(record);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(text);
  expect(JSON.stringify(record)).toBe(text);
  expect(ui.client.changes()).toEqual([]);
  expect(ui.client.collectOwners()).toEqual([]);
});

it.each(themes.flatMap(theme => scalarRows.map(row => ({ ...theme, ...row }))))("$id: one edit to $id writes only its path", ({ text, id, screen }) => {
  const record = JSON.parse(text);
  const binding = spec.bindings[id] as ScalarBinding;
  const stored = read(record, binding.path);
  const ui = inspector();
  ui.open(screen, record);
  let next: unknown;
  const other = binding.valueMap?.find(item => item.stored !== stored && item.stored !== undefined);
  const toggle = ui.field(id).querySelector('[role="switch"]');
  if (toggle) {
    toggle.checked = stored !== true;
    toggle.fire("change");
    next = stored !== true;
  } else if (other) {
    const button = ui.field(id).querySelectorAll("[data-insp-option]").find(node => node.getAttribute("data-insp-option") === other.option)!;
    expect(button, id + " / " + other.option).toBeDefined();
    button.click();
    next = other.stored;
  } else {
    const input = ui.field(id).querySelector("[data-insp-input]")!;
    expect(input, id).toBeDefined();
    if (binding.number) { input.value = "45"; next = 45; }
    else if (input.tagName === "SELECT") {
      const option = input.querySelectorAll("option").find(node => node.value && node.value !== String(stored))!;
      input.value = option.value; next = option.value;
    } else { input.value = "#123456"; next = "#123456"; }
    input.fire("input"); input.fire("change");
  }
  const result = ui.client.collect(record);
  expect(result.changed, id).toBe(true);
  expect(ui.paths(), id).toEqual([binding.path]);
  expect(JSON.stringify(result.record), id).toBe(JSON.stringify(write(record, binding.path, next)));
  expect(JSON.stringify(record)).toBe(text);
  const { id: _id, ...body } = result.record as Record<string, unknown>;
  expect(validateThemeBody(body).errors, id).toEqual({});
});

it.each(themes)("$id: picked answer motion opens on the stored motion and a pick writes only the picked-answer paths", ({ text }) => {
  const id = "part-defaults/motion/picked-answer-motion-stored-read-by-question-parts";
  const record = JSON.parse(text);
  const ui = inspector();
  ui.open("part-defaults", record);
  expect(ui.pressed(id)).toBe("Filled");
  const tick = ui.field(id).querySelectorAll("[data-insp-option]").find(node => node.getAttribute("data-insp-option") === "Tick")!;
  expect(tick).toBeDefined();
  tick.click();
  const result = ui.client.collect(record);
  expect(result.changed).toBe(true);
  // Today's Motion tab (dynamic/l5/theme-tab.ts) stores Tick as button_style.selected "mark" beside dyn.motion.selected.
  expect(ui.paths()).toEqual(["button_style.selected", "dyn.motion.selected"]);
  const expected = write(write(record, "button_style.selected", "mark"), "dyn.motion.selected", "tick");
  expect(JSON.stringify(result.record)).toBe(JSON.stringify(expected));
  expect(JSON.stringify(record)).toBe(text);
  const { id: _id, ...body } = result.record as Record<string, unknown>;
  expect(validateThemeBody(body).errors).toEqual({});
});
