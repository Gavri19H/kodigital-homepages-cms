import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import {
  registerDynFrameProgressStyle, registerDynOfferKind, registerDynThemeShapesOption,
  registerDynThemeTab, registerDynWinnerLogicOption, type DynThemeTab,
} from "../src/admin/leadgen/dynamic/slots";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynThemeGroup, registerDynWinnerLogic,
} from "../src/public/leadgen/dynamic/registry";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import type { ThemeRecordDyn } from "../src/public/leadgen/designs/theme-dyn";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const theme: ThemeRecord = {
  id: "thm_slots", name: "Slots",
  roles: { brand_primary: "#112233", accent: "#224466", page_bg: "#ffffff", card: "#eeeeee",
    text: "#111111", success: "#336633", error: "#993333" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const auctionId = "lga_00000000000000000000000001";
const auctionPath = "auction/" + auctionId + "/edit";
let db: SqliteDb;
let bindings: ReturnType<typeof env>;

beforeEach(async () => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  db = createDb("0084");
  bindings = { ...env(db), CACHE: makeKvStub().kv };
  await bindings.CACHE.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, ?, ?)")
    .run(1, "lgq_00000000000000000000000001", "Slot quote", "quote_funnel", "[]");
  db.prepare("INSERT INTO leadgen_auctions (id, public_id, auction_name, quote_id, auction_type, winner_logic) VALUES (?, ?, ?, ?, ?, ?)")
    .run(1, auctionId, "Slot auction", 1, "static", "average_bid");
});

afterEach(() => {
  db.close();
  vi.useRealTimers();
  __resetDynamicRegistryForTests();
});

async function page(path: string): Promise<string> {
  const res = await admin.request("/admin/leadgen/" + path, {}, bindings);
  expect(res.status).toBe(200);
  return res.text();
}

// Captured from the unmodified renderers with the fixtures above and a fixed
// UTC date. The auction digests use 1e0c8da1. Each digest covers the entire HTML response, including scripts.
describe("empty admin registries", () => {
  it.each([
    ["offers", "f74061c934a00d79321d9c79f5d26b1153d3dca60392aae6254cff391fe0aaaf"],
    ["auction", "c91368dbd9369aa05db4520cdf5cda39d2c0b768a53d55fc8f278b0c50355828"],
    [auctionPath, "c8cca23c8c268352c9333363db4e29b361747e6f5a7ff663265c627a20dea342"],
    ["templates", "96f9f1fc8a2d1595cfa579c8f788806d40062880f3ee849d571992e969ad649d"],
  ])("preserves the pre-slot bytes for %s", async (path, digest) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 1));
    const html = path === "templates" ? renderTemplatesTabPanel(true, []) : await page(path);
    expect(createHash("sha256").update(html).digest("hex")).toBe(digest);
  });
});

// DOM order in .tm-shell at 0b92e92a, before the theme strip. The hex inputs
// and segmented controls have no IDs, so their groups are checked separately.
const originalIds = [
  "tm-new-theme", "tm-error", "tm-theme-name", "tm-headline-font", "tm-body-font",
  "tm-adv-toggle", "tm-adv-chevron", "tm-adv-body", "tm-delete-theme",
];
const tabLabels = { motion: "Motion", popups: "Pop-ups", visuals: "Visuals", checkout: "Checkout" } as const;

function registerThemeSlots(): void {
  for (const key of ["checkout", "visuals", "popups", "motion"] as const) {
    registerDynThemeGroup({ lane: "f", key, defaults: {}, validate: () => [], cssVars: () => ({}) });
    registerDynThemeTab({
      lane: "f", key, label: tabLabels[key],
      render(record: ThemeRecord & ThemeRecordDyn) {
        expect(record.id).toBe(theme.id);
        return key === "motion" ? `<input name="duration" type="number" value="${Number(record.dyn?.motion?.duration ?? 10)}">` : "";
      },
      script: `document.getElementById('tm-panel-${key}').setAttribute('data-ready','yes');`,
    } satisfies DynThemeTab);
  }
  registerDynThemeGroup({ lane: "f", key: "card_look", defaults: {}, validate: () => [], cssVars: () => ({}) });
  registerDynThemeShapesOption({ lane: "f", key: "card_look", render: () => '<input name="round" type="checkbox">',
    script: "document.getElementById('tm-panel-shapes').setAttribute('data-ready','yes');" });
}

function browser(doc: MiniDocument) {
  const reload = vi.fn();
  const fetch = vi.fn(async (url: string, init: RequestInit) => admin.request(url, init, bindings));
  const location = { hash: "", reload };
  const window = { location, setTimeout: vi.fn(), clearTimeout: vi.fn(), addEventListener: vi.fn(),
    history: { replaceState(_state: unknown, _title: string, hash: string) { location.hash = hash; } } };
  return { document: doc, window, fetch };
}

describe("theme editor tabs", () => {
  it.each([false, true])("preserves the pre-strip editor order and visibility with registered slots = %s", async populated => {
    if (populated) registerThemeSlots();
    const doc = miniDocument(await page("themes?embed=1"));
    const [strip, row] = doc.querySelector('[data-pin="8.4-center-pane"]')!.children;
    expect(strip!.className).toBe("tm-tabs");
    expect(row!.children.map(column => column.getAttribute("data-pin"))).toEqual(["8.4-editor-controls", "8.4-live-canvas"]);
    expect(doc.querySelectorAll(".tm-shell [id]")
      .filter(el => !el.closest(".tm-tabs") && !el.id.startsWith("tm-panel-"))
      .map(el => el.id)).toEqual(originalIds);
    const editor = doc.getElementById("tm-panel-editor")!;
    expect(editor.closest("[hidden]")).toBeNull();
    // Advanced starts collapsed. The font selects also hide unoffered legacy options.
    expect(editor.querySelectorAll("[hidden]").filter(el => el.tagName !== "OPTION").map(el => el.id)).toEqual(["tm-adv-body"]);

    const tabs = doc.querySelectorAll('[role="tab"]');
    expect(tabs.map(tab => tab.textContent)).toEqual(["Colours", "Type", "Shapes", ...(populated ? Object.values(tabLabels) : [])]);
    expect(tabs.map(tab => tab.getAttribute("aria-selected"))).toEqual(tabs.map((_, index) => String(index === 0)));
    expect(strip!.querySelectorAll("a").map(link => link.getAttribute("href"))).toEqual(["#tm-panel-colours", "#tm-panel-type", "#tm-panel-shapes"]);
    for (const tab of tabs) {
      const panel = doc.getElementById(tab.getAttribute("aria-controls")!)!;
      if (tab.tagName === "A") {
        expect(panel.id).toBe(editor.id);
        expect(editor.querySelector(tab.getAttribute("href")!)!.closest("[hidden]")).toBeNull();
      } else {
        expect(tab.tagName).toBe("BUTTON");
        expect(panel.hidden).toBe(true);
      }
    }
    expect(doc.getElementById("tm-adv-body")!.querySelectorAll("[data-tm-hex]").map(el => el.getAttribute("data-role"))).toEqual([
      "brand_primary", "accent", "page_bg", "card", "text", "success", "error", "brand_secondary", "surface_wash",
      "border", "text_muted", "button_primary_bg", "button_primary_text", "button_secondary_bg",
    ]);
    expect(doc.querySelectorAll("[data-tm-hex]")).toHaveLength(14);
    expect(doc.querySelectorAll("#tm-panel-type select").map(el => el.id)).toEqual(["tm-headline-font", "tm-body-font"]);
    const groups = {
      type: { display_size: ["m", "l", "xl", "xxl"] },
      shapes: { field_height: ["small", "medium", "large"], button_size: ["s", "m", "l"], corners: ["sharp", "rounded", "pill"],
        fill: ["fill", "outline", "soft"], layout: ["grid", "list", "card"], selected: ["wash", "mark"] },
    };
    for (const [panel, controls] of Object.entries(groups)) {
      for (const [group, choices] of Object.entries(controls)) {
        expect(doc.querySelectorAll(`#tm-panel-${panel} [data-group="${group}"]`).map(el => el.getAttribute("data-value"))).toEqual(choices);
      }
    }
    expect(doc.querySelectorAll("[data-tm-seg]")).toHaveLength(21);
    const orderedControls = editor.querySelectorAll("[data-tm-seg], #tm-adv-toggle").map(el => el.getAttribute("data-group") ?? el.id);
    expect([...new Set(orderedControls)]).toEqual(["display_size", "field_height", "button_size", "corners", "fill", "layout", "selected", "tm-adv-toggle"]);
    const shapeControls = doc.getElementById("tm-panel-shapes")!.children;
    expect(shapeControls.at(-1)!.getAttribute("data-tm-dyn")).toBe(populated ? "card_look" : null);
  });

  it("swaps dynamic panels and jumps back to each group in the full editor", async () => {
    registerThemeSlots();
    const doc = miniDocument(await page("themes?embed=1"));
    const ctx = browser(doc);
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    runInNewContext(THEME_MGR_SCRIPT, { ...ctx, window: { ...ctx.window, setTimeout, clearTimeout } });
    const visiblePanels = () => doc.querySelectorAll('[role="tabpanel"]').filter(panel => !panel.closest("[hidden]")).map(panel => panel.id);
    const jumps = doc.querySelectorAll(".tm-tabs a");
    const canvas = doc.querySelector('[data-pin="8.4-live-canvas"]')!;
    doc.getElementById("tm-adv-toggle")!.click();
    for (const tab of doc.querySelectorAll(".tm-tabs button")) {
      tab.click();
      expect(visiblePanels()).toEqual([tab.getAttribute("aria-controls")]);
      expect(canvas.closest("[hidden]")).toBeNull();
    }
    for (const link of jumps) {
      doc.getElementById("tm-tab-motion")!.click();
      link.click();
      expect(visiblePanels()).toEqual(["tm-panel-editor"]);
      expect(doc.getElementById("tm-adv-body")!.closest("[hidden]")).toBeNull();
      const target = doc.querySelector(link.getAttribute("href")!)!;
      expect(target.scrolled).toBe(true);
      expect(doc.querySelectorAll(".tm-jump-highlight").map(group => group.id)).toEqual([target.id]);
      for (const jump of jumps) expect(doc.querySelector(jump.getAttribute("href")!)!.closest("[hidden]")).toBeNull();
    }
    vi.advanceTimersByTime(1500);
    expect(doc.querySelectorAll(".tm-jump-highlight")).toHaveLength(0);
    expect(ctx.fetch).not.toHaveBeenCalled();
    expect(ctx.window.location.reload).not.toHaveBeenCalled();
  });

  it("switches tabs locally and saves each group through the theme PATCH", async () => {
    registerThemeSlots();
    const prior = { motion: { duration: 25, easing: "linear" }, visuals: { enabled: true } };
    await bindings.CACHE.put(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: { ...theme, dyn: prior } }));
    const doc = miniDocument(await page("themes?embed=1"));
    const ctx = browser(doc);
    const script = doc.querySelectorAll("script").find(el => el.textContent.includes(THEME_MGR_SCRIPT))!.textContent;
    runInNewContext(script.slice(script.indexOf(THEME_MGR_SCRIPT)), ctx);
    const motion = doc.getElementById("tm-tab-motion")!;
    motion.click();
    const panel = doc.getElementById("tm-panel-motion")!;
    expect(panel).toHaveProperty("hidden", false);
    expect(panel.getAttribute("data-ready")).toBe("yes");
    expect(doc.getElementById("tm-panel-editor")).toHaveProperty("hidden", true);
    motion.fire("keydown", { key: "ArrowLeft" });
    expect(doc.getElementById("tm-tab-shapes")!.getAttribute("aria-selected")).toBe("true");
    expect(ctx.window.location.hash).toBe("#tm-tab-shapes");
    expect(ctx.window.location.reload).not.toHaveBeenCalled();
    expect(ctx.fetch).not.toHaveBeenCalled();
    motion.click();
    const duration = panel.querySelector('[name="duration"]')!;
    expect(duration.value).toBe("25");
    duration.value = "0";
    panel.querySelector("form")!.fire("submit");
    await vi.waitFor(() => expect(ctx.window.location.reload).toHaveBeenCalledTimes(1));
    const [url, init] = ctx.fetch.mock.calls[0]!;
    expect([url, init.method, JSON.parse(String(init.body))]).toEqual([
      "/api/admin/leadgen/themes/" + theme.id, "PATCH", { dyn: { motion: { duration: 0, easing: "linear" } } },
    ]);
    doc.getElementById("tm-tab-shapes")!.click();
    const shape = doc.querySelector('#tm-panel-shapes [data-tm-dyn="card_look"]')!;
    expect(doc.getElementById("tm-panel-shapes")!.getAttribute("data-ready")).toBe("yes");
    shape.querySelector("input")!.checked = true;
    shape.fire("submit");
    await vi.waitFor(() => expect(ctx.window.location.reload).toHaveBeenCalledTimes(2));
    const records = JSON.parse((await bindings.CACHE.get(LEADGEN_THEMES_KV_KEY))!);
    expect(records[theme.id].dyn).toEqual({ ...prior, motion: { duration: 0, easing: "linear" }, card_look: { round: true } });
  });
});

it("places one link per offer kind beside Create on both list entry points", async () => {
  const kinds = [
    { lane: "l8", key: "product", label: "New product offer", href: "/admin/leadgen/dyn/products" },
    { lane: "f", key: "other", label: "Other & more", href: "/admin/leadgen/dyn/other?a=1&b=2" },
  ] as const;
  kinds.forEach(registerDynOfferKind);
  for (const path of ["offers", "offers/new"]) {
    const toolbar = miniDocument(await page(path)).querySelector(".toolbar")!;
    const actions = toolbar.childNodes.filter(el => el.nodeType === 1).slice(0, 3);
    expect(actions[0]!.hasAttribute("data-open-offer-modal")).toBe(true);
    expect(actions.slice(1).map(el => [el.textContent, el.getAttribute("href")])).toEqual(kinds.map(kind => [kind.label, kind.href]));
  }
});

async function auctionEditor() {
  const doc = miniDocument(await page(auctionPath));
  const ctx = browser(doc);
  const marker = "var root = document.getElementById('lg-auction-editor')";
  const script = doc.querySelectorAll("script").find(el => el.textContent.includes(marker))!.textContent;
  const start = script.lastIndexOf("(function () {", script.indexOf(marker));
  const end = script.indexOf("\n}());", start) + "\n}());".length;
  runInNewContext(script.slice(start, end), ctx);
  return { ...ctx, winner: doc.getElementById("lg-a-winner")!, save: doc.getElementById("lg-a-save")! };
}

it("persists and reopens a winner's own settings, then clears the dynamic logic for a built-in", async () => {
  registerDynWinnerLogic({ lane: "f", key: "rotation", label: "Rotation", pick: offers => offers[0] ?? null });
  registerDynWinnerLogicOption({ lane: "f", key: "rotation", label: "Rotation",
    settingsHtml: '<input type="number" name="weight" value="6"><input type="checkbox" name="enabled" checked>' });
  registerDynWinnerLogicOption({ lane: "f", key: "other", label: "Other", settingsHtml: '<input name="private" value="other">' });
  const editor = await auctionEditor();
  expect(editor.winner.querySelectorAll("option").map(el => el.value)).toEqual(["highest_bid", "average_bid", "sum_bids", "rotation", "other"]);
  expect(editor.winner.value).toBe("average_bid");
  editor.winner.value = "rotation";
  editor.winner.fire("change");
  const block = editor.document.querySelector('[data-dyn-winner="rotation"]')!;
  expect(block).toHaveProperty("hidden", false);
  expect(editor.document.querySelector('[data-dyn-winner="other"]')).toHaveProperty("hidden", true);
  block.querySelector('[name="weight"]')!.value = "0";
  block.querySelector('[name="enabled"]')!.checked = false;
  editor.save.click();
  await vi.waitFor(() => expect(editor.document.getElementById("lg-auction-ok")!.textContent).toBe("Settings saved."));
  const [url, init] = editor.fetch.mock.calls[0]!;
  expect([url, init.method]).toEqual(["/api/admin/leadgen/auctions/" + auctionId, "PATCH"]);
  const payload = JSON.parse(String(init.body));
  expect(payload).not.toHaveProperty("winner_logic");
  expect(payload.dyn_settings_json).toEqual({ weight: 0, enabled: false });
  expect(payload.dyn_winner_logic).toBe("rotation");
  const row = () => db.prepare("SELECT winner_logic, dyn_winner_logic, dyn_settings_json FROM leadgen_auctions WHERE public_id = ?").get(auctionId);
  expect(row()).toMatchObject({ winner_logic: "average_bid", dyn_winner_logic: "rotation", dyn_settings_json: JSON.stringify(payload.dyn_settings_json) });
  expect(await page("auction")).toContain("<td>Rotation</td>");
  const reopened = await auctionEditor();
  expect(reopened.winner.value).toBe("rotation");
  expect(reopened.document.querySelector('[name="weight"]')!.value).toBe("0");
  expect(reopened.document.querySelector('[name="enabled"]')!.checked).toBe(false);
  reopened.winner.value = "sum_bids";
  reopened.winner.fire("change");
  reopened.save.click();
  await vi.waitFor(() => expect(reopened.document.getElementById("lg-auction-ok")!.textContent).toBe("Settings saved."));
  expect(JSON.parse(String(reopened.fetch.mock.calls[0]![1].body))).toMatchObject({ winner_logic: "sum_bids", dyn_winner_logic: null });
  expect(row()).toMatchObject({ winner_logic: "sum_bids", dyn_winner_logic: null });
});

it("preserves an unavailable winner on unrelated saves and clears it on an explicit built-in choice", async () => {
  db.prepare("UPDATE leadgen_auctions SET dyn_winner_logic = ? WHERE public_id = ?").run("retired", auctionId);
  const editor = await auctionEditor();
  editor.document.getElementById("lg-a-name")!.value = "Renamed";
  editor.save.click();
  await vi.waitFor(() => expect(editor.document.getElementById("lg-auction-ok")!.textContent).toBe("Settings saved."));
  expect(JSON.parse(String(editor.fetch.mock.calls[0]![1].body))).not.toHaveProperty("dyn_winner_logic");
  expect(db.prepare("SELECT dyn_winner_logic FROM leadgen_auctions WHERE public_id = ?").get(auctionId))
    .toMatchObject({ dyn_winner_logic: "retired" });
  editor.winner.value = "highest_bid";
  editor.winner.fire("change");
  editor.save.click();
  await vi.waitFor(() => expect(db.prepare("SELECT winner_logic, dyn_winner_logic FROM leadgen_auctions WHERE public_id = ?").get(auctionId))
    .toMatchObject({ winner_logic: "highest_bid", dyn_winner_logic: null }));
});

it("appends registered progress radios and runs their controls and script on the existing frame picker", () => {
  registerDynFrameProgressStyle({ lane: "f", key: "steps", label: "Steps & stops",
    controlsHtml: '<input type="checkbox" name="label" data-frame-key="progress.show_label">',
    script: "document.getElementById('lg-tpl-progress-types').setAttribute('data-ready','yes');" });
  const doc = miniDocument(renderTemplatesTabPanel(true, []));
  const picker = doc.getElementById("lg-tpl-progress-types")!;
  const radios = picker.querySelectorAll('[data-frame-key="progress.style"]');
  expect(radios.map(el => el.value)).toEqual(["bar", "dots", "numbered", "percent", "icon_on_track", "steps"]);
  expect(radios[5]!.parentNode!.textContent).toContain("Steps & stops");
  expect(doc.getElementById("lg-tpl-progress-hidden-radio")!.value).toBe("hidden");
  const ctx = browser(doc);
  runInNewContext(doc.querySelector("script")!.textContent, { ...ctx, fetch: async () => Response.json({ items: [] }) });
  expect(picker.getAttribute("data-ready")).toBe("yes");
  const controls = doc.querySelector('[data-dyn-progress-controls="steps"]')!;
  expect(controls.querySelector("input")!.getAttribute("data-frame-key")).toBe("progress.show_label");
  expect(controls).toHaveProperty("hidden", true);
  radios[5]!.checked = true;
  radios[5]!.fire("change");
  expect(controls).toHaveProperty("hidden", false);
  radios[5]!.checked = false;
  radios[0]!.checked = true;
  radios[0]!.fire("change");
  expect(controls).toHaveProperty("hidden", true);
});
