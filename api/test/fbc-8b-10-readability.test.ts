import { readFileSync } from "node:fs";
import { setImmediate as nextTurn } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/font";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import type { Env } from "../src/env";
import { mintPublicId } from "../src/leadgen/ids";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import {
  contrastRatioAA, resolveTokens, THEME_FONT_STACKS, THEME_RECORD_FONT_NAMES, THEME_RECORD_FONT_STACKS,
  type ThemeRecord, type ThemeRecordFontName,
} from "../src/public/leadgen/designs/theme";
import { getThemeRecord } from "../src/public/leadgen/designs/theme-store";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, hasSqlite } from "./helpers/x06-a2-sqlite";

const dark: Omit<ThemeRecord, "id"> = {
  name: "Dark readability",
  roles: {
    brand_primary: "#660000", accent: "#FFA522", page_bg: "#000", card: "#242424",
    text: "#3c3c3c", success: "#207344", error: "#cc2244",
  },
  extra_roles: { button_primary_bg: "#660000", button_primary_text: "#666666", text_muted: "#888888" },
  typography: { headline_font: "Poppins", body_font: "Inter", base_px: 16.5 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};

const light: Omit<ThemeRecord, "id"> = {
  name: "Light readability",
  roles: { ...dark.roles, brand_primary: "#0B5FFF", page_bg: "#F4F6F9", card: "#fff", text: "#101828" },
  typography: { headline_font: "Newsreader", body_font: "Work Sans", base_px: 17 },
  controls: dark.controls,
};

function storage() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value); },
    removeItem: (key: string) => { values.delete(key); },
  };
}

function needed(node: MiniNode | null | undefined, description: string) {
  if (!node) throw new Error("Missing " + description);
  return node;
}

function change(node: MiniNode, value: string) {
  node.value = value;
  node.fire("change");
}

async function openTheme(seed = dark, funnels: string[] = []) {
  const db = createDb();
  onTestFinished(() => db.close());
  const { kv } = makeKvStub();
  const bindings = { ...env(db), CACHE: kv };
  const created = await admin.request("/api/admin/leadgen/themes", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(seed),
  }, bindings);
  const { item: record } = await created.json() as { item: ThemeRecord };
  expect(created.status).toBe(201);
  for (const funnelId of funnels) {
    const quote = db.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, 'Readability', 'quote_funnel', '[]')")
      .run(mintPublicId("quote")).lastInsertRowid;
    const funnel = db.prepare("INSERT INTO leadgen_funnels (public_id, quote_id, funnel_name, status, theme_json) VALUES (?, ?, 'Readability', 'active', ?)")
      .run(funnelId, quote, JSON.stringify({ theme_id: record.id })).lastInsertRowid;
    db.prepare("INSERT INTO leadgen_funnel_variants (public_id, funnel_id) VALUES (?, ?)").run(mintPublicId("funnel_variant"), funnel);
  }
  const preferences = storage();
  const reopen = () => mountTheme(record, bindings, preferences);
  return { ...await reopen(), db, reopen };
}

async function mountTheme(record: ThemeRecord, bindings: Env, preferences: ReturnType<typeof storage>) {
  const path = "/admin/leadgen/themes?theme=" + encodeURIComponent(record.id) + "&inspector=1";
  const page = await admin.request(path, {}, bindings);
  expect(page.status).toBe(200);
  const document = miniDocument(await page.text());
  const find = (selector: string) => needed(document.querySelector(selector), selector);
  const apiPath = "/api/admin/leadgen/themes/" + record.id;
  const writes: unknown[] = [];
  const request = async (url: string, init: RequestInit = {}) => {
    const response = await admin.request(url, init, bindings);
    expect(response.status, url).toBe(200);
    if (init.method === "PATCH") {
      expect(url).toBe(apiPath);
      writes.push(JSON.parse(String(init.body)));
    }
    return response;
  };
  const fetch = vi.fn(request);
  const reads = () => fetch.mock.calls.filter(([url, init]) => url === path && (init?.method ?? "GET") === "GET");
  const reload = vi.fn();
  const sessionStorage = preferences, localStorage = preferences;
  class DOMParser {
    parseFromString(html: string, type: string) {
      expect(type).toBe("text/html");
      return miniDocument(html);
    }
  }
  for (const field of document.querySelectorAll("select,input")) {
    Object.assign(field, { dispatchEvent: (event: Event) => !field.fire(event.type).defaultPrevented });
  }
  const script = needed(document.querySelectorAll("script").find(node => node.textContent.includes(THEME_MGR_SCRIPT)), "theme island").textContent;
  const start = script.indexOf(THEME_MGR_SCRIPT);
  runInNewContext(script.slice(start, start + THEME_MGR_SCRIPT.length), {
    document, fetch, Event, URL, DOMParser, sessionStorage, localStorage, setTimeout, clearTimeout,
    window: { DOMParser, sessionStorage, localStorage, setTimeout, clearTimeout,
      location: { search: path.slice(path.indexOf("?")), hash: "", reload } },
  });
  const pair = (fg: string, bg: string) => find(`tr[data-tm-fg="${fg}"][data-tm-bg="${bg}"]`);
  const suggestion = (row: MiniNode) => find(`tr[data-tm-suggestion-for="${row.getAttribute("data-tm-read-pair")}"]`);
  const button = (label: string) => needed(document.querySelectorAll("button").find(node => node.textContent.trim() === label), label);
  return { record, path, document, find, fetch, request, reads, reload, writes, pair, suggestion, button,
    stored: () => getThemeRecord(bindings.CACHE, record.id) };
}

const heading = ["text_primary", "page_background"] as const;
const requiredPairs = [
  heading, ["text_primary", "card_background"], ["text_muted", "page_background"], ["text_muted", "card_background"],
  ["button_primary_text", "button_primary_bg"], ["brand_primary", "page_background"], ["error", "card_background"],
  ["success", "reassurance_badge"], ["card_background", "tooltip"], ["card_background", "range_label"],
  ["button_primary_text", "button_hover"], ["accent", "header"],
  ["card_background", "brand_primary"], ["card_background", "border"],
] as const;

describe.skipIf(!hasSqlite)("C6 · readability on the theme screen", () => {
  it.each([dark, light])("checks the painted colours, including base-design fallbacks, for $name", async seed => {
    const ui = await openTheme(seed);
    ui.button("Readable").click();
    const panel = ui.find("#tm-readability");
    expect(panel.closest("[hidden]")).toBeNull();
    expect(panel.textContent).toContain("Readability check (every text on its background)");
    for (const [fg, bg] of requiredPairs) expect(ui.pair(fg, bg)).toBeDefined();
    const effective = resolveTokens(getFunnelDesign(), { theme_id: ui.record.id }, null, ui.record);
    const colours: Record<string, string> = {
      ...effective.roles, reassurance_badge: effective.design.reassuranceBadge.background,
      tooltip: effective.design.color.primaryDark, range_label: effective.design.rangeQuestion.filledTrackColor,
      button_hover: effective.design.primaryButton.hoverBackground, header: effective.design.header.backgroundColor,
    };
    for (const row of panel.querySelectorAll("tr[data-tm-read-pair]")) {
      const fg = row.getAttribute("data-fg-colour")!, bg = row.getAttribute("data-bg-colour")!;
      const fgRole = row.getAttribute("data-tm-fg")!, bgRole = row.getAttribute("data-tm-bg")!;
      expect(fg.toLowerCase()).toBe(colours[fgRole]?.toLowerCase());
      expect(bg.toLowerCase()).toBe(colours[bgRole]?.toLowerCase());
      const verdict = contrastRatioAA(fg, bg)!;
      const cell = row.children[2]!.textContent.trim();
      expect(cell).toMatch(/^[\d.]+\s*:\s*1$/);
      expect(Number.parseFloat(cell)).toBe(verdict.ratio);
      const action = panel.querySelector(`tr[data-tm-suggestion-for="${row.getAttribute("data-tm-read-pair")}"]`);
      if (verdict.passes) {
        expect(action).toBeNull();
      } else {
        expect(row.textContent).toContain("Hard to read");
        const fix = needed(action?.querySelector("[data-tm-use-colour]"), "Use it for " + fgRole + " on " + bgRole);
        expect(fix.textContent.trim()).toBe("Use it");
        expect(fix.getAttribute("data-role")).toBe(fgRole);
        const hex = fix.getAttribute("data-tm-use-colour")!;
        const suggested = contrastRatioAA(hex, bg)!;
        expect(suggested.passes).toBe(true);
        expect(action?.textContent).toContain(hex);
        expect(action?.textContent.match(/\(([\d.]+)\s*:\s*1\)/)?.[1]).toBe(String(suggested.ratio));
        expect(action?.querySelector("[data-tm-ignore-pair]")?.textContent.trim()).toBe("Ignore for this funnel");
      }
    }
    expect(panel.textContent).not.toContain("Use it for links only");
    expect(ui.writes).toEqual([]);
    expect(await ui.stored()).toEqual(ui.record);
  });

  it("checks the stored checkout badge, filled plan and crossed-price roles on their respective backgrounds", async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    onTestFinished(() => { vi.unstubAllGlobals(); });
    const checkout = { selected: "filled", badge: "border", crossed: "strike_colour", crossed_colour: "brand_secondary" };
    const seed = { ...dark, extra_roles: { ...dark.extra_roles, border: "#292929", brand_secondary: "#562755", button_secondary_bg: "#303030" },
      dyn: { checkout } };
    const ui = await openTheme(seed);
    expect(await ui.stored()).toMatchObject({ dyn: { checkout } });
    const { roles } = resolveTokens(getFunnelDesign(), { theme_id: ui.record.id }, null, ui.record);
    for (const [ink, surface] of [
      ["button_primary_text", "border"], ["button_primary_text", "accent"], ["success", "card_background"],
      ["success", "button_secondary_bg"], ["brand_secondary", "card_background"], ["brand_secondary", "button_secondary_bg"],
    ] as const) {
      const row = ui.pair(ink, surface);
      expect(row.getAttribute("data-fg-colour")).toBe(roles[ink]);
      expect(row.getAttribute("data-bg-colour")).toBe(roles[surface]);
      expect(Number.parseFloat(row.children[2]!.textContent)).toBe(contrastRatioAA(roles[ink], roles[surface])!.ratio);
    }
    expect(ui.writes).toEqual([]);
  });

  it("flags the 1.9:1 heading, re-reads the real page after a pick, and fixes just that ink in one click", async () => {
    const ui = await openTheme();
    const initial = ui.pair(...heading);
    expect(Number(initial.getAttribute("data-ratio"))).toBeCloseTo(1.9, 1);
    expect(initial.textContent).toContain("Hard to read");
    const originalSuggested = ui.suggestion(initial).querySelector("[data-tm-use-colour]")!.getAttribute("data-tm-use-colour");
    // On this black surface the nearest passing grey is the first passing swatch, lightening from black.
    const greys = Array.from({ length: 256 }, (_, byte) => "#" + byte.toString(16).padStart(2, "0").repeat(3));
    expect(originalSuggested?.toLowerCase()).toBe(greys.find(colour => contrastRatioAA(colour, dark.roles.page_bg)?.passes));
    // Exact red hues have R > G = B. Check the nearest passing 8-bit swatch across saturation and lightness.
    const hexByte = (byte: number) => byte.toString(16).padStart(2, "0");
    let nearestRed = "", smallestDistance = Infinity;
    for (let red = 1; red <= 255; red++) {
      for (let other = 0; other < red; other++) {
        const distance = (red - 0x66) ** 2 + 2 * other ** 2;
        if (distance >= smallestDistance) continue;
        const candidate = "#" + hexByte(red) + hexByte(other).repeat(2);
        if (contrastRatioAA(candidate, dark.roles.page_bg)?.passes) {
          nearestRed = candidate;
          smallestDistance = distance;
        }
      }
    }
    const brandFix = ui.suggestion(ui.pair("brand_primary", "page_background")).querySelector("[data-tm-use-colour]")!;
    expect(nearestRed).toBe("#e90707");
    expect(brandFix.getAttribute("data-tm-use-colour")?.toLowerCase()).toBe(nearestRed);
    expect(ui.find("#tm-warn-readability").checked).toBe(true);
    const input = ui.find('[data-tm-colour][data-role="text"]');
    change(input, "#494949");
    const picked = contrastRatioAA("#494949", ui.record.roles.page_bg)!;
    await vi.waitFor(() => expect(Number(ui.pair(...heading).getAttribute("data-ratio"))).toBe(picked.ratio));
    expect(ui.reads()).toHaveLength(1);
    expect(ui.pair(...heading)).not.toBe(initial);
    expect(ui.find('[data-tm-colour][data-role="text"]')).toBe(input);
    expect(ui.writes).toEqual([{ roles: { text: "#494949" } }]);
    const warning = ui.find("#tm-read-warning");
    expect(warning.closest("[hidden]")).toBeNull();
    warning.click();
    expect(ui.find("#tm-readability").closest("[hidden]")).toBeNull();
    const fix = ui.suggestion(ui.pair(...heading)).querySelector("[data-tm-use-colour]")!;
    const colour = fix.getAttribute("data-tm-use-colour")!;
    fix.click();
    await vi.waitFor(() => expect(ui.pair(...heading).textContent).not.toContain("Hard to read"));
    expect(ui.writes).toEqual([{ roles: { text: "#494949" } }, { roles: { text: colour } }]);
    expect(await ui.stored()).toEqual({ ...ui.record, roles: { ...ui.record.roles, text: colour } });
    expect(ui.reads()).toHaveLength(2);
    expect(ui.reload).not.toHaveBeenCalled();
  });

  it("changes only brand ink when the unreadable link uses the same stored colour as the button", async () => {
    const ui = await openTheme();
    expect(ui.find('[data-colour-pair="one"]').getAttribute("aria-pressed")).toBe("true");
    const manual = "#550011";
    change(ui.find('[data-tm-colour][data-role="brand_primary"]'), manual);
    const pair = () => ui.pair("brand_primary", "page_background");
    const linkedEdit = { roles: { brand_primary: manual }, extra_roles: { button_primary_bg: manual } };
    await vi.waitFor(() => expect(pair().getAttribute("data-fg-colour")).toBe(manual));
    expect(ui.writes).toEqual([linkedEdit]);
    ui.button("Readable").click();
    const fix = ui.suggestion(pair()).querySelector("[data-tm-use-colour]")!;
    const colour = fix.getAttribute("data-tm-use-colour")!;
    fix.click();
    await vi.waitFor(() => expect(pair().textContent).not.toContain("Hard to read"));
    expect(ui.writes).toEqual([linkedEdit, { roles: { brand_primary: colour } }]);
    expect(await ui.stored()).toEqual({ ...ui.record, roles: { ...ui.record.roles, brand_primary: colour },
      extra_roles: { ...ui.record.extra_roles, button_primary_bg: manual } });
    expect(ui.find('[data-colour-pair="separate"]').getAttribute("aria-pressed")).toBe("true");
    expect(ui.reload).not.toHaveBeenCalled();
  });

  it("adds only the chosen muted ink when the stored theme has no optional colours", async () => {
    const ui = await openTheme({ ...dark, extra_roles: undefined });
    ui.button("Readable").click();
    const row = () => ui.pair("text_muted", "page_background");
    const fix = ui.suggestion(row()).querySelector("[data-tm-use-colour]")!;
    const colour = fix.getAttribute("data-tm-use-colour")!;
    fix.click();
    await vi.waitFor(() => expect(row().textContent).not.toContain("Hard to read"));
    expect(ui.writes).toEqual([{ extra_roles: { text_muted: colour } }]);
    expect(await ui.stored()).toEqual({ ...ui.record, extra_roles: { text_muted: colour } });
  });

  it("fixes the warning for the colour just picked without leaving the picker", async () => {
    const ui = await openTheme();
    const field = ui.find('[data-tm-colour][data-role="button_primary_text"]');
    change(field, "#611111");
    const pair = () => ui.pair("button_primary_text", "button_primary_bg");
    await vi.waitFor(() => expect(pair().getAttribute("data-fg-colour")).toBe("#611111"));
    const colour = ui.suggestion(pair()).querySelector("[data-tm-use-colour]")!.getAttribute("data-tm-use-colour")!;
    const quickFix = ui.find("#tm-read-quick-fix");
    expect(quickFix.textContent.trim()).toBe("Use it");
    expect(quickFix.closest("[hidden]")).toBeNull();
    expect(ui.find("#tm-readability").hidden).toBe(true);
    quickFix.click();
    await vi.waitFor(() => expect(pair().textContent).not.toContain("Hard to read"));
    expect(ui.writes).toEqual([{ extra_roles: { button_primary_text: "#611111" } }, { extra_roles: { button_primary_text: colour } }]);
    expect(field.value.toLowerCase()).toBe(colour.toLowerCase());
    expect(ui.find("#tm-readability").hidden).toBe(true);
    expect(ui.reload).not.toHaveBeenCalled();
  });

  it("keeps the warning preference and an ignored warning out of theme writes", async () => {
    const ui = await openTheme();
    ui.button("Readable").click();
    const suggestion = ui.suggestion(ui.pair(...heading));
    suggestion.querySelector("[data-tm-ignore-pair]")!.click();
    expect(ui.pair(...heading).children[3]!.textContent).toContain("Ignored for this funnel");
    expect(suggestion.hidden).toBe(true);
    const toggle = ui.find("#tm-warn-readability");
    toggle.checked = false;
    toggle.fire("change");
    await nextTurn();
    expect(ui.writes).toEqual([]);
    expect(await ui.stored()).toEqual(ui.record);
    const before = ui.reads().length;
    ui.button("Main").click();
    change(ui.find('[data-tm-colour][data-role="text_muted"]'), "#aaaaaa");
    await vi.waitFor(() => expect(ui.writes).toEqual([{ extra_roles: { text_muted: "#aaaaaa" } }]));
    await nextTurn();
    expect(ui.reads()).toHaveLength(before);
    toggle.checked = true;
    toggle.fire("change");
    const expected = contrastRatioAA("#aaaaaa", ui.record.roles.page_bg)!.ratio;
    await vi.waitFor(() => expect(Number(ui.pair("text_muted", "page_background").getAttribute("data-ratio"))).toBe(expected));
    expect(ui.pair(...heading).textContent).toContain("Ignored for this funnel");
    expect(ui.writes).toHaveLength(1);
    expect(ui.reload).not.toHaveBeenCalled();
  });

  it("keeps an ignored pair scoped to the previewed funnel when its theme is shared", async () => {
    const firstFunnel = mintPublicId("funnel");
    const first = await openTheme(dark, [firstFunnel, mintPublicId("funnel")]);
    first.button("Readable").click();
    first.suggestion(first.pair(...heading)).querySelector("[data-tm-ignore-pair]")!.click();
    expect(first.writes).toEqual([]);
    expect(first.pair(...heading).textContent).toContain("Ignored for this funnel");
    // The manager previews the first active funnel using this theme. Archive it to select the other.
    const status = first.db.prepare("UPDATE leadgen_funnels SET status = ? WHERE public_id = ?");
    status.run("archived", firstFunnel);
    const second = await first.reopen();
    second.button("Readable").click();
    expect(second.pair(...heading).textContent).toContain("Hard to read");
    expect(second.suggestion(second.pair(...heading)).closest("[hidden]")).toBeNull();
    expect(second.writes).toEqual([]);
    status.run("active", firstFunnel);
    const reopened = await first.reopen();
    expect(reopened.pair(...heading).textContent).toContain("Ignored for this funnel");
    expect(reopened.writes).toEqual([]);
  });

  it("keeps the newest pair and suggestion when an earlier page GET finishes last", async () => {
    const ui = await openTheme();
    let release!: () => void;
    const paused = new Promise<void>(resume => { release = resume; });
    let holding = false;
    ui.fetch.mockImplementation(async (url, init) => {
      const response = await ui.request(url, init);
      if (url === ui.path && !holding) {
        holding = true;
        await paused;
      }
      return response;
    });
    const input = ui.find('[data-tm-colour][data-role="text"]');
    change(input, "#fefefe");
    await vi.waitFor(() => expect(holding).toBe(true));
    change(input, "#555555");
    const expected = contrastRatioAA("#555555", ui.record.roles.page_bg)!;
    try {
      await vi.waitFor(() => expect(Number(ui.pair(...heading).getAttribute("data-ratio"))).toBe(expected.ratio));
    } finally {
      release();
    }
    await nextTurn();
    const row = ui.pair(...heading);
    expect(Number(row.getAttribute("data-ratio"))).toBe(expected.ratio);
    expect(row.textContent).toContain("Hard to read");
    expect(ui.suggestion(row).querySelector("[data-tm-use-colour]")).not.toBeNull();
    expect(ui.reads()).toHaveLength(2);
    expect(ui.reload).not.toHaveBeenCalled();
  });

  it("rechecks on opening Readable with live warnings off and retries a failed GET without applying a stale fix", async () => {
    const ui = await openTheme();
    ui.button("Readable").click();
    const toggle = ui.find("#tm-warn-readability");
    toggle.checked = false;
    toggle.fire("change");
    ui.button("Main").click();
    const colour = "#494949";
    change(ui.find('[data-tm-colour][data-role="text"]'), colour);
    const changeMade = { roles: { text: colour } };
    await vi.waitFor(() => expect(ui.writes).toEqual([changeMade]));
    expect(ui.reads()).toHaveLength(0);
    let failed = false;
    ui.fetch.mockImplementation(async (url, init) => {
      if (url === ui.path && !failed) {
        failed = true;
        return new Response("", { status: 503 });
      }
      return ui.request(url, init);
    });
    ui.button("Readable").click();
    const error = ui.find("#tm-read-error");
    await vi.waitFor(() => expect(error.hidden).toBe(false));
    const oldFix = ui.suggestion(ui.pair(...heading)).querySelector("[data-tm-use-colour]")!;
    expect(oldFix.disabled).toBe(true);
    oldFix.click();
    await nextTurn();
    expect(ui.writes).toEqual([changeMade]);
    ui.find("#tm-read-retry").click();
    await vi.waitFor(() => expect(Number(ui.pair(...heading).getAttribute("data-ratio"))).toBe(contrastRatioAA(colour, dark.roles.page_bg)!.ratio));
    expect(ui.suggestion(ui.pair(...heading)).querySelector("[data-tm-use-colour]")?.disabled).toBe(false);
    expect(error.hidden).toBe(true);
    expect(toggle.checked).toBe(false);
    expect(ui.reads()).toHaveLength(2);
    expect(ui.writes).toEqual([changeMade]);
    expect(ui.reload).not.toHaveBeenCalled();
  });

  it("saves only the exact body size, respects its limits, and skips an untouched value", async () => {
    const ui = await openTheme();
    ui.find("#tm-tab-type").click();
    ui.button("Sizes").click();
    const size = ui.find("#tm-body-px");
    expect(size.closest("[hidden]")).toBeNull();
    expect(size.value).toBe("16.5");
    expect([size.getAttribute("min"), size.getAttribute("max")]).toEqual(["10", "24"]);
    size.fire("change");
    for (const invalid of ["9", "25", ""]) change(size, invalid);
    await nextTurn();
    expect(ui.writes).toEqual([]);
    for (const value of [17, 10, 24, 15.5]) {
      change(size, String(value));
      await vi.waitFor(() => expect(ui.writes.at(-1)).toEqual({ typography: { base_px: value } }));
      expect(await ui.stored()).toEqual({ ...ui.record, typography: { ...ui.record.typography, base_px: value } });
    }
    size.fire("change");
    await nextTurn();
    expect(ui.writes).toHaveLength(4);
    expect(ui.reload).not.toHaveBeenCalled();
  });

  it("shows each heading sample and both lists in the named family and applies a picture once", async () => {
    const ui = await openTheme();
    ui.find("#tm-tab-type").click();
    const fonts = ["Roboto", "Poppins", "Inter", "Space Grotesk"];
    const pictures = ui.document.querySelectorAll("[data-tm-font-picture]");
    expect(pictures.map(button => button.getAttribute("data-tm-font-picture"))).toEqual(fonts);
    for (const picture of pictures) {
      const name = picture.getAttribute("data-tm-font-picture") as ThemeRecordFontName;
      expect(picture.textContent).toContain("Aa");
      expect(nodeFontStack(picture)).toEqual(normalizeStack(THEME_RECORD_FONT_STACKS[name]));
      expect(picture.getAttribute("aria-pressed")).toBe(String(name === ui.record.typography.headline_font));
    }
    for (const field of ["#tm-headline-font", "#tm-body-font"]) {
      const select = ui.find(field);
      expect(nodeFontStack(select)).toEqual(normalizeStack(THEME_RECORD_FONT_STACKS[select.value as ThemeRecordFontName]));
      const options = select.querySelectorAll("option");
      expect(options.map(option => option.value).sort()).toEqual([...THEME_RECORD_FONT_NAMES].sort());
      for (const option of options) {
        expect(nodeFontStack(option)).toEqual(normalizeStack(THEME_RECORD_FONT_STACKS[option.value as ThemeRecordFontName]));
      }
    }
    const roboto = ui.find('[data-tm-font-picture="Roboto"]');
    roboto.click();
    await vi.waitFor(() => expect(ui.writes).toEqual([{ typography: { headline_font: "Roboto" } }]));
    expect(ui.find("#tm-headline-font").value).toBe("Roboto");
    expect(ui.find("#tm-body-font").value).toBe("Inter");
    expect(roboto.getAttribute("aria-pressed")).toBe("true");
    roboto.click();
    await nextTurn();
    expect(ui.writes).toHaveLength(1);
  });
});

function normalizeStack(stack: string) {
  return stack.split(",").map(name => name.trim().replace(/^['"]|['"]$/g, ""));
}

function nodeFontStack(node: MiniNode) {
  const declarations = node.getAttribute("style") ?? "";
  const stack = node.style.fontFamily || /font-family:\s*([^;]+)/.exec(declarations)?.[1];
  return normalizeStack(stack ?? "");
}

it.each(["inline", "theme-record"] as const)("renders the %s widget samples and options with the stored font stacks", kind => {
  const source = inspectorWidgets().find(widget => widget.id === WIDGET_ID)!.source;
  if (source.kind !== "script") throw new Error("Font widget script missing");
  const document = miniDocument(`<div id="widget">${source.html()}</div>`);
  const slot = document.getElementById("widget")!;
  const config = { config: { record: kind } };
  const types = kind === "inline" ? THEME_FONT_STACKS : THEME_RECORD_FONT_STACKS;
  const stacks: Record<string, string> = types;
  const typography = kind === "inline" ? { display: "poppins", body: "space_grotesk" } : dark.typography;
  interface FontWidget {
    mount(node: MiniNode, config: unknown): void;
    populate(record: unknown, node: MiniNode, config: unknown): void;
  }
  let client!: FontWidget;
  runInNewContext(source.script, { document, Event, window: { __LG_INSPECTOR__: {
    widget(id: string, widget: FontWidget) { expect(id).toBe("font"); client = widget; },
  } } });
  client.mount(slot, config);
  client.populate({ typography }, slot, config);
  const pictures = slot.querySelectorAll("[data-font-picture]");
  expect(pictures).toHaveLength(4);
  for (const picture of pictures) {
    const name = picture.getAttribute("data-font-picture") as ThemeRecordFontName;
    expect(nodeFontStack(picture)).toEqual(normalizeStack(THEME_RECORD_FONT_STACKS[name]));
  }
  const fields = slot.querySelectorAll("select");
  expect(fields).toHaveLength(2);
  for (const select of fields) {
    expect(select.style.fontFamily).toBe(stacks[select.value]);
    const options = select.querySelectorAll("option");
    expect(options).toHaveLength(Object.keys(types).length);
    for (const option of options) expect(option.style.fontFamily).toBe(stacks[option.value]);
    const choice = kind === "inline" ? "roboto" : "Roboto";
    change(select, choice);
    expect(select.style.fontFamily).toBe(stacks[choice]);
  }
});

it("keeps the publish contrast arithmetic out of the three lane files", () => {
  const coefficients = /\b(?:0\.(?:2126|7152|0722|03928)|12\.92)\b/;
  const files = ["../src/admin/leadgen/ui-theme-manager.ts", "../src/admin/leadgen/inspector/widgets/font.ts", "./fbc-8b-10-readability.test.ts"];
  for (const path of files) expect(readFileSync(new URL(path, import.meta.url), "utf8"), path).not.toMatch(coefficients);
});

it("switches the readability estimate for large text without saving", async () => {
  const ui = await openTheme();
  const row = ui.pair(...heading);
  row.setAttribute("data-ratio", "3.6");
  const size = ui.find("#tm-read-size");
  change(size, "large");
  expect(row.querySelector("[data-tm-read-result]")!.textContent).toBe("Readable");
  change(size, "normal");
  expect(row.querySelector("[data-tm-read-result]")!.textContent).toBe("Hard to read");
  expect(ui.writes).toHaveLength(0);
});
