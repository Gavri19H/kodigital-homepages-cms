import { setImmediate as tick } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { afterAll, expect, it, onTestFinished, vi } from "vitest";
import { renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { studioRecordsScript } from "../src/admin/leadgen/inspector/studio-records";
import admin from "../src/admin/router";
import { dynamicControlCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import funnels from "./fixtures/prod-config-fixture/leadgen_funnels.json";
import sections from "./fixtures/prod-config-fixture/leadgen_sections.json";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { miniDocument } from "./helpers/mini-dom";
import { loadSellSnapshot } from "./helpers/sell-snapshot";
import { createDb, env } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());
ensureDynamicRegistered();

function funnel(quote: number) {
  return funnels.find(row => row.quote_id === quote)!;
}

function fixture(quote: number) {
  const db = createDb();
  onTestFinished(() => db.close());
  loadSellSnapshot(db);
  const environment = env(db);
  const row = funnel(quote);
  const writes: string[] = [];
  return async function open(entry: "theme-progress" | "theme-header") {
    const document = miniDocument("<html><head></head><body>" + renderInspectorV2(
      { live: true, quoteId: quote, sectionPublicId: null }, { entries: [entry] },
    ) + "</body></html>");
    const location = { search: "?inspector=2&funnel=" + row.public_id, hash: "" };
    const window = { location, addEventListener() {}, setTimeout, clearTimeout };
    let pending = 0;
    async function fetch(url: string, init?: RequestInit) {
      pending++;
      if (init?.method && init.method !== "GET") writes.push(url);
      try { return await admin.request(url, init, environment); }
      finally { pending--; }
    }
    const context = createContext({ document, window, fetch, location, URLSearchParams, Event, setTimeout, clearTimeout });
    const ui = runInContext(themeScreenClientScript("theme") + "\nwindow.__LG_INSPECTOR__", context);
    runInContext(studioRecordsScript(), context);
    ui.populate(entry, { id: JSON.parse(row.theme_json!).theme_id }, { owner: "theme" });
    do { await tick(); } while (pending);
    const before = writes.length;
    expect(await ui.saveOwners()).toEqual({ saved: [], failed: [] });
    expect(writes).toHaveLength(before);
    const field = (id: string) => document.querySelector('[data-insp-control="' + entry + '/' + id + '"]')!;
    return { field, ui, writes };
  };
}

it("X2 A42 Walk-fit shows the minimum in a refused frame save, saves 32 and reloads it", async () => {
  const open = fixture(17);
  const { field, ui } = await open("theme-header");
  const id = "header/header-row-height";
  const input = field(id).querySelector("input")!;
  expect(input.disabled).toBe(false);
  input.value = "31";
  input.fire("change");
  const report = await ui.saveOwners();
  expect(report.failed[0]?.message).toMatch(/Header row height.*32/);
  input.value = "32";
  input.fire("change");
  expect(await ui.saveOwners()).toEqual({ saved: ["frame"], failed: [] });
  const again = await open("theme-header");
  expect(again.field(id).querySelector("input")?.value).toBe("32");
});

it("X2 Walk named steps tick real screens, move a screen between steps, save and reload", async () => {
  const open = fixture(16);
  const { field, ui } = await open("theme-progress");
  const id = "style/step-names-named-steps";
  const list = field(id);
  const first = sections.find(row => row.id === 84)!;
  const fourth = sections.find(row => row.id === 85)!;
  const box = (screen: string) => '[data-progress-screen="' + screen + '"]';
  const add = () => list.querySelectorAll("button").find(button => button.textContent === "+ Add step")!.click();
  function name(index: number, value: string) {
    const input = list.querySelectorAll('input[type="text"]')[index]!;
    input.value = value;
    input.fire("input");
  }
  function check(index: number, screen: string) {
    const input = list.querySelectorAll(box(screen))[index]!;
    expect(input?.disabled, screen).toBe(false);
    input.checked = true;
    input.fire("change");
  }
  add();
  name(0, "About You");
  expect(list.textContent).toContain(first.section_name);
  check(0, first.public_id);
  check(0, fourth.public_id);
  add();
  name(1, "Body");
  check(1, fourth.public_id);
  expect(list.querySelectorAll(box(fourth.public_id))[0]!.checked).toBe(false);
  expect(await ui.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
  // Editing again in this panel must recognise the hide defaults added by the first PUT.
  check(1, first.public_id);
  expect(await ui.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
  check(0, first.public_id);
  expect(await ui.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
  const reloaded = await open("theme-progress");
  const again = reloaded.field(id);
  expect(again.querySelectorAll(box(first.public_id)).map(i => i.checked)).toEqual([true, false]);
  expect(again.querySelectorAll(box(fourth.public_id)).map(i => i.checked)).toEqual([false, true]);
  expect(again.querySelectorAll('input[type="text"]').map(i => i.value)).toEqual(["About You", "Body"]);
  const fourthBox = again.querySelectorAll(box(fourth.public_id))[1]!;
  fourthBox.checked = false;
  fourthBox.fire("change");
  expect(await reloaded.ui.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
  const last = (await open("theme-progress")).field(id);
  expect(last.querySelectorAll(box(fourth.public_id)).map(i => i.checked)).toEqual([false, false]);
  expect(last.querySelectorAll(box(first.public_id)).map(i => i.checked)).toEqual([true, false]);
  // The earlier panel must not overwrite this second editor's membership change.
  check(1, first.public_id);
  expect((await ui.saveOwners()).failed[0]?.message).toMatch(/changed in another tab or by someone else/);
  const afterConflict = (await open("theme-progress")).field(id);
  expect(afterConflict.querySelectorAll(box(first.public_id)).map(i => i.checked)).toEqual([true, false]);
  expect(afterConflict.querySelectorAll(box(fourth.public_id)).map(i => i.checked)).toEqual([false, false]);
});

it("R7 Z Walk saves removing the only named progress step and reopens with an empty list", async () => {
  const open = fixture(16);
  const id = "style/step-names-named-steps";
  const first = sections.find(row => row.id === 84)!;
  const box = '[data-progress-screen="' + first.public_id + '"]';
  const initial = await open("theme-progress");
  const list = initial.field(id);
  list.querySelectorAll("button").find(button => button.textContent === "+ Add step")!.click();
  const name = list.querySelector('input[type="text"]')!;
  name.value = "About you";
  name.fire("input");
  const screen = list.querySelector(box)!;
  screen.checked = true;
  screen.fire("change");
  expect(await initial.ui.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });

  const reloaded = await open("theme-progress");
  expect(reloaded.field(id).querySelector(box)?.checked).toBe(true);
  reloaded.field(id).querySelectorAll("button").find(button => button.textContent === "Remove")!.click();
  expect(reloaded.ui.canSave()).toBe(true);
  expect(reloaded.ui.changes()).toMatchObject([{ path: "sections.segments" }]);
  expect(await reloaded.ui.saveOwners()).toEqual({ saved: ["quote-area:progress"], failed: [] });
  expect(reloaded.ui.canSave()).toBe(false);
  const empty = await open("theme-progress");
  expect(empty.field(id).querySelectorAll('input[type="text"]')).toHaveLength(0);
  expect(empty.writes).toHaveLength(2);
});

it("X2 A2 Walk-fit Thin bar paints the selected Track, including palette colours, only when authored", () => {
  const fit = funnel(17);
  const stored = JSON.parse(fit.frame_config_json!);
  const theme = themes["thm_new-theme-3"];
  stored.progress.style = "bar";
  const draw = (visuals: object) => {
    const effectiveTokens = resolveTokens(getFunnelDesign(), JSON.parse(fit.theme_json!), null,
      { ...theme, dyn: { ...theme.dyn, visuals } } as Parameters<typeof resolveTokens>[3]);
    return renderQuoteFrame({
      root: { quoteId: "q", funnelId: "f", funnelVariantId: "v", contentVersion: 1 },
      frame: effectiveFrame(stored).frame, effectiveTokens, sectionsHtml: "", sectionCount: 12, bannersMountHtml: "",
    });
  };
  expect(draw({})).not.toContain(".lg-progress-track{background-color:");
  expect(draw({ track: "#e5e8e9" })).toContain(".lg-progress-track{background-color:#e5e8e9");
  expect(draw({ track: "primary-wash" })).toContain(".lg-progress-track{background-color:var(--lg-primary-wash)");
  expect(draw({ track: "red;display:none" })).toBe(draw({}));
});

it("X2 Walk-fit 01 legal links suppress the phone tap highlight", () => {
  const parts = JSON.parse(sections.find(row => row.id === 119)!.content_json!).components;
  const legal = parts.find((part: { props?: { role?: string } }) => part.props?.role === "legal");
  expect(legal.props.dyn.linked_words.links).toHaveLength(3);
  expect(dynamicControlCss).toMatch(/\[data-l2-link\][^{}]*\{-webkit-tap-highlight-color:transparent/);
});
