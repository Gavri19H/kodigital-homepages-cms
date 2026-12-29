import { createHash } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import {
  registerDynFrameProgressStyle, registerDynOfferKind, registerDynThemeShapesOption,
  registerDynThemeTab, type DynThemeTab,
} from "../src/admin/leadgen/dynamic/slots";
import { renderTemplatesTabPanel } from "../src/admin/leadgen/quotes-tabs/templates";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import * as l8 from "../src/public/leadgen/dynamic/l8";
import {
  __resetDynamicRegistryForTests, registerDynamicLanes, registerDynThemeGroup,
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
// UTC date. templates re-pinned for gap-fix G/G2: the old digest is exactly
// the new render minus the four added controls (H tile, Show header, H card,
// Stick progress row). templates re-pinned again for R4F (B1): the old digest
// f2612583... is exactly the new render minus the one added footer font option
// <option value="Roboto">Roboto</option>. The auction captures used 1e0c8da1.
// contract C28, L10-02f. Changing the Funnels tab label back to Quotes on
// Offers and both auction pages reproduces their prior digests. On Templates,
// reversing the wording of the default badge, menu item and error does the same.
// Each digest covers the entire render, including scripts.
// T343 (f76c33e56): removing the single lgSaveRunning focus guard reproduces
// all three prior digests (a07330f0, a64d8138, d620dd34). Templates is unchanged.
// Substituting only templates.ts from 0297ed66 at the same fixed date
// reproduces 11027804… (the pre-A12 digest). The canvas now omits an untouched frame draft.
// contract A12, L8b-22
// contract theme-frame#N5/#A6, L8b-11. Removing the Back toggle and restoring
// its previous help reproduces the prior Templates digest (305fe225…).
// contract theme-frame#N3/#N7/#N10/#N11/#A2/#A5/#A7 + theme-header#A1, L8b-12. The frame controls added to the
// Templates tab change this digest; removing them reproduces the prior one (0597b1ba…).
// contract theme-header#A4/#A5/#A6, L8b-13. The Logo box now exposes header extras and phone sizing.
// Rendering templates.ts from the lane base reproduces the previous digest (8303f3ea…).
// contract theme-progress#N2/#A2, theme-templates#N1/#A2, L8b-15. The Templates tab now renders phone position and apply scope.
// contract theme-templates#A1, L8b-16. Restoring the prior caption and removing its usage style reproduces the old digest (d1474fc1…).
describe("empty admin registries", () => {
  it.each([
    // Window rule (725b5c98): offers and both auction pages gain LG_WINDOW_FOCUS_SCRIPT once; removing it reproduces 775c403d…, 44bff37f…, b5d96125….
    // CMS helper loader (PR #270): offers and both auction pages gain one <script src="/agent/widget.js" defer> before </body>; removing it reproduces b131eda8…, dab1614d…, fdd9dbd9….
    // contract scr-offers-list#A1, L9b-18
    // With empty registries the unified list includes the seeded traffic split.
    // The earlier 6cd20e09 change to this digest was solely the editor's link-picker CSS.
    // Order in '+ Lead offer' goes to the server as typed (typedNumber, ui-offers.ts); with the ui-offers.ts of bd06efc68 the page is d17040c1… again.
    ["offers", "c12cda63028b2fa9bc1f8ca29472999d6388d5822c4d173a2f64dc390c9e8bfe"],
    // #11 (C7): both auction pages share LG_AUCTIONS_STYLES, whose price-column rule changed
    // (shown for every offer) and whose manual-card rules went (156f2461…, 2f56ca1c… before).
    // The editor also lost the moved Settings fields, Type and the manual card mode, gained
    // "When a card is clicked", "Who goes where", the share summary, the share page and the new rule form.
    // #11 review: the shared styles keep unit words on one line (.lg-inline .form-help: white-space:nowrap);
    // The rule form says "Order" and "On", and rule rows "order N", as the mock does. 2bba678a… and f2f7f7b5… before.
    // Merged with ticket-13 B1/B3 (the Bucket conditions list gains the Bot score field; de615ed2… on the base; removing that one entry reproduces 32bb0f77…).
    ["auction", "60392c67221cb4548d3039acea463e4ddd906cae6c270410a696c1223a30453d"],
    // #11 re-review 5: this page's Buckets fail to load (empty registries), so it draws no rule list or rule form;
    // 093ab98f… before. Then the card look's save tells the settings panel whether the server said yes
    // (ui-auctions.ts saveBanner, that script only); e36fb48f… before. Then a refused offer list says why
    // (saveParticipating, that script only); 6bc6893d… before.
    // R6B-29: the rule builder in this page leaves out answers with hidden typing and, where only listed fields work, a typed
    // field name; with the ui-rules-builder.ts of 2f3f04d0e the page is 48307398… again, nothing else differs.
    // Orders and priorities as typed: the rule form sends the number that stands in the box (typedPriority, seven lines with the blank one;
    // "priority: typedPriority()"); with the ui-rules-builder.ts of b756fbf1b the page is 70293ac2… again, nothing else differs.
    // Order in a split too, by the same typedNumber (ui-auctions.ts, ui-offers.ts); with both files of bd06efc68 the page is 6a121409… again.
    [auctionPath, "2839546fa632e0b73d7f7f94f816090da993c5a3f414f90b72df2211d0927fd0"],
    // B5: the page's script names the settings a new A/B arm changes, parks the way back before Apply goes out and sends the
    // revision its question was about. Compared line by line with the page before (0899fa08…): nothing else differs.
    // d02173c1… before: the arm preview sends null for "Same", and the names list has the header's number settings.
    // Release 2: "A/B templates" says that the test starts at once and does it in one request; nothing else on the page changed.
    // Release 3: the questions before a template is deleted (three script lines), the preview's first screen with the page's own
    // margin (four script lines); c6b8a441… before.
    ["templates", "e89a4aa57636b6c5bdda033af001d045cd5c30c2623db5d4bcaaf373124a360b"],
  ])("preserves the full page bytes for %s with empty registries", async (path, digest) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.UTC(2026, 11, 1));
    const html = path === "templates" ? renderTemplatesTabPanel(true, [], false) : await page(path + "?inspector=1");
    expect(createHash("sha256").update(html).digest("hex")).toBe(digest);
  });
});

// DOM order in .tm-shell at 0b92e92a, before the theme strip. The hex inputs
// and segmented controls have no IDs, so their groups are checked separately.
// contract theme-colours#N2, theme-fonts#A2, L8b-10: the editor includes colour and type subtabs.
const editorIds = [
  "tm-new-theme", "tm-error", "tm-theme-name",
  "tm-colours-main-tab", "tm-colours-readable-tab", "tm-colours-links-tab", "tm-colours-main",
  "tm-read-warning", "tm-read-quick-fix", "tm-readability", "tm-read-results", "tm-warn-readability", "tm-read-error", "tm-read-retry",
  "tm-colours-links", "tm-type-fonts-tab", "tm-type-sizes-tab", "tm-type-fonts",
  "tm-headline-font", "tm-body-font", "tm-headline-weight",
  "tm-type-sizes", "tm-body-px", "tm-body-px-range", "tm-body-px-error", "tm-headline-px",
  // contract theme-fonts#A3, L8b-11
  "tm-size-scale", "tm-size-scale-error", "tm-size-scale-retry",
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
  it.each([false, true])("preserves the editor order and initial subtab visibility with registered slots = %s", async populated => {
    if (populated) registerThemeSlots();
    const doc = miniDocument(await page("themes?embed=1&inspector=1"));
    const [strip, row] = doc.querySelector('[data-pin="8.4-center-pane"]')!.children;
    expect(strip!.className).toBe("tm-tabs");
    expect(row!.children.map(column => column.getAttribute("data-pin"))).toEqual(["8.4-editor-controls", "8.4-live-canvas"]);
    expect(doc.querySelectorAll(".tm-shell [id]")
      .filter(el => !el.closest(".tm-tabs") && !el.id.startsWith("tm-panel-"))
      .map(el => el.id)).toEqual(editorIds);
    const editor = doc.getElementById("tm-panel-editor")!;
    expect(editor.closest("[hidden]")).toBeNull();
    // Advanced starts collapsed. The font selects also hide unoffered legacy options.
    expect(editor.querySelectorAll("[hidden]").filter(el => el.tagName !== "OPTION").map(el => el.id)).toEqual([
      "tm-read-warning", "tm-read-quick-fix", "tm-readability", "tm-read-error", "tm-colours-links",
      "tm-type-sizes", "tm-body-px-error", "tm-size-scale-error", "tm-adv-body",
    ]);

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
    expect(doc.querySelectorAll("#tm-panel-type select").map(el => el.id)).toEqual(["tm-headline-font", "tm-body-font", "tm-headline-weight", "tm-headline-px"]);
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
    const doc = miniDocument(await page("themes?embed=1&inspector=1"));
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
    const doc = miniDocument(await page("themes?embed=1&inspector=1"));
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
    const motionForm = panel.querySelector("form")!;
    motionForm.fire("submit");
    await vi.waitFor(() => expect(JSON.parse(motionForm.getAttribute("data-dyn-values")!).duration).toBe(0));
    expect(ctx.window.location.reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
    const [url, init] = ctx.fetch.mock.calls[0]!;
    expect([url, init.method, JSON.parse(String(init.body))]).toEqual([
      "/api/admin/leadgen/themes/" + theme.id, "PATCH", { dyn: { motion: { duration: 0, easing: "linear" } } },
    ]);
    doc.getElementById("tm-tab-shapes")!.click();
    const shape = doc.querySelector('#tm-panel-shapes [data-tm-dyn="card_look"]')!;
    expect(doc.getElementById("tm-panel-shapes")!.getAttribute("data-ready")).toBe("yes");
    shape.querySelector("input")!.checked = true;
    shape.fire("submit");
    await vi.waitFor(() => expect(JSON.parse(shape.getAttribute("data-dyn-values")!).round).toBe(true));
    expect(ctx.window.location.reload).not.toHaveBeenCalled(); // L8b-01: no reload after theme save (contract C6, L8b-23)
    const records = JSON.parse((await bindings.CACHE.get(LEADGEN_THEMES_KV_KEY))!);
    expect(records[theme.id].dyn).toEqual({ ...prior, motion: { duration: 0, easing: "linear" }, card_look: { round: true } });
  });
});

it("shows the kind chips and create links on both Offers list entry points", async () => {
  const kinds = [
    { lane: "l8", key: "product", label: "New product offer", href: "/admin/leadgen/dyn/products" },
    { lane: "f", key: "other", label: "Other & more", href: "/admin/leadgen/dyn/other?a=1&b=2" },
  ] as const;
  kinds.forEach(registerDynOfferKind);
  for (const path of ["offers", "offers/new"]) {
    // CMS helper loader (PR #270): offers and both auction pages gain one <script src="/agent/widget.js" defer> before </body>; removing it reproduces b131eda8…, dab1614d…, fdd9dbd9….
    // contract scr-offers-list#A1, L9b-18
    const toolbar = miniDocument(await page(path)).querySelector(".lg-offers-toolbar")!;
    const list = "/admin/leadgen/offers";
    const show = toolbar.querySelector('[aria-label="Show"]')!.querySelectorAll("a");
    expect(show.map(link => [link.textContent, link.getAttribute("href")])).toEqual([
      ["All offers", list], ["Product offers", list + "?show=product"], ["Lead offers", list + "?show=lead"],
      ["Traffic splits", list + "?show=split"], ["Archived", list + "?status=archived"],
    ]);
    const create = toolbar.querySelector(".lg-offer-create")!.querySelectorAll("a");
    expect(create.map(link => [link.textContent, link.getAttribute("href")])).toEqual([
      ["+ Product offer", kinds[0].href + "/new"], ["+ Lead offer", list + "/new"],
      ["+ Traffic split", "/admin/leadgen/auction/new"], [kinds[1].label, kinds[1].href],
    ]);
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
  return { ...ctx, winner: doc.getElementById("lg-a-winner"), save: doc.getElementById("lg-a-save")! };
}

// #11 (C3/C7): who wins moved to each Bucket share; Settings no longer has a
// winner field and its save sends no winner_logic.
it("Settings has no winner field (#11) and its save leaves winner logic and old Split settings as stored", async () => {
  l8.register();
  const oldSettings = JSON.stringify({ oldOffer: 100 });
  db.prepare("UPDATE leadgen_auctions SET dyn_winner_logic = ?, dyn_settings_json = ? WHERE public_id = ?")
    .run("split_pct", oldSettings, auctionId);
  const editor = await auctionEditor();
  expect(editor.winner).toBeNull();
  expect(editor.document.querySelector("[data-dyn-winner]")).toBeNull();
  expect(await page("auction")).not.toContain('data-column="Winner"'); // #11 (review 12): who wins is per share
  editor.save.click();
  await vi.waitFor(() => expect(editor.document.getElementById("lg-auction-ok")!.textContent).toBe("Settings saved."));
  const [url, init] = editor.fetch.mock.calls[0]!;
  expect([url, init.method]).toEqual(["/api/admin/leadgen/auctions/" + auctionId, "PATCH"]);
  const payload = JSON.parse(String(init.body));
  expect(payload).not.toHaveProperty("winner_logic");
  expect(payload).not.toHaveProperty("dyn_winner_logic");
  expect(payload).not.toHaveProperty("dyn_settings_json");
  expect(db.prepare("SELECT winner_logic, dyn_winner_logic, dyn_settings_json FROM leadgen_auctions WHERE public_id = ?").get(auctionId))
    .toEqual({ winner_logic: "average_bid", dyn_winner_logic: "split_pct", dyn_settings_json: oldSettings });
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
