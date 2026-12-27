import { readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import { listScript } from "../src/admin/leadgen/builder-list";
import admin from "../src/admin/router";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const db = createDb() as ReturnType<typeof createDb> & Pick<DatabaseSync, "exec">;
const { kv, store } = makeKvStub();
const bindings = { ...env(db), CACHE: kv };
beforeAll(() => {
  db.exec(snapshotToSql(PROD_CONFIG_DIR));
  store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
});
afterAll(() => db.close());

async function get(path: string) {
  const response = await admin.request("/admin/leadgen/" + path, {}, bindings);
  expect(response.status, path).toBe(200);
  return response.text();
}

async function listPage(path: string) {
  const list = await get(path);
  for (const html of [list, await get(path + "?inspector=2")]) {
    expect(html.includes("inspector=2"), path).toBe(false);
    expect(html.includes('name="inspector"'), path).toBe(false);
    expect(html, path).toContain('<table data-builder-rows');
    expect(html, path).toMatch(/<div class="builder-head">\s*<h1>[^<]+<\/h1><span class="lg-chip">\d+ results?<\/span>/);
  }
  return list;
}

it("keeps dates and usage when filtering and opens reports independently within each row", async () => {
  const filtered = miniDocument(await get("sections?range=yesterday&used=live&page=2"));
  const link = filtered.querySelectorAll('[data-filter="status"] a').find(a => a.textContent === "Active")!;
  expect(link.getAttribute("href")).toBe("?range=yesterday&used=live&status=active");
  for (const path of ["sections", "auction", "quotes"]) {
    const document = miniDocument(await get(path));
    runInNewContext(listScript, { document });
    const [first, second] = document.querySelectorAll("[data-report-toggle]");
    expect(first!.closest("tr")?.querySelectorAll("td[data-metric][data-column]").length).toBeGreaterThan(0);
    first!.click();
    expect(first!.getAttribute("aria-expanded")).toBe("true");
    expect(second!.getAttribute("aria-expanded")).toBe("false");
    first!.click();
    expect(first!.getAttribute("aria-expanded")).toBe("false");
  }
});

async function checkEditor(path: string, ...markers: string[]) {
  for (const suffix of ["", "?inspector=2", "?inspector=1"]) {
    const url = path + suffix;
    const html = await get(url);
    const current = suffix !== "?inspector=1";
    for (const marker of ['<div class="lg-insp" data-insp-root', ...markers]) {
      expect(html.includes(marker), url + " " + marker).toBe(current);
    }
    expect(html.includes("<div data-builder>") || html.includes("data-builder-studio>"), url).toBe(current);
    if (current) {
      const markup = html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
      expect(markup.includes("lg-insp-note"), url).toBe(false);
      expect(markup.includes("Nothing has been changed, so Save is off"), url).toBe(false);
      expect(html.includes("inspector=2"), url).toBe(false);
      expect(html.includes('name="inspector"'), url).toBe(false);
    }
  }
}

it("opens the full Studio from the Sections list Edit and Create links", { timeout: 60_000 }, async () => {
  const list = await listPage("sections");
  expect(list.includes("inspector=")).toBe(false);
  const edit = list.match(/href="\/admin\/leadgen\/(sections\/lgs_\w+\/edit)"[^>]*>Edit<\/a>/)?.[1];
  expect(edit).toBeDefined();
  expect(list.includes('href="/admin/leadgen/sections/new"')).toBe(true);
  for (const path of [edit!, "sections/new"]) {
    const content = (await get(path)).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
    for (const marker of ['data-builder-studio>', 'class="studio-cell-canvas"', 'class="studio-preview-canvas"',
      'id="lg-section-save"', 'id="lg-section-headline"', 'data-studio-mapping-badge ']) {
      expect(content.split(marker).length - 1, marker).toBe(1);
    }
    for (const marker of ['id="lg-preview-frame"', 'data-studio-drawer-panel="preview"', 'class="studio-question-strip"',
      'data-studio-section-scope-note', 'class="studio-inspector"', 'data-studio-canvas-toolbar', "Play runs animations",
      "This part holds the answers", "Also shown on the canvas", "Changes reach all", "Nothing has been changed, so Save is off"]) {
      expect(content.includes(marker), marker).toBe(false);
    }
    const controls = miniDocument(content.slice(0, content.indexOf("data-insp-legacy")));
    // Design: approved prototype #v-studio, top bar (tools/p10/checklists/D-01-topbar.json): ‹ Sections · name · status · Used in N quote ·
    // Checks · ⋯ · ▶ Preview · Save, and nothing else: no "Preview in", no Phone / Desktop, no scope pills (PLAN-P07 WI-01 + WI-14a).
    const bar = controls.querySelector("[data-studio-topbar]")!;
    const order = [
      bar.all().find(n => n.textContent.trim() === "‹ Sections"), bar.querySelector("#lg-section-name"), bar.querySelector("[data-studio-status]"),
      ...(path === edit ? [bar.all().find(n => /^used in\b/i.test(n.textContent.trim()))] : []), // a new section is in no quote yet
      bar.querySelector("[data-studio-validation-chip]"), bar.all().find(n => n.textContent.trim() === "⋯"),
      bar.all().find(n => n.textContent.trim() === "▶ Preview"), bar.querySelector("#lg-section-save"),
    ].map(n => n ? bar.all().indexOf(n) : -1);
    expect(order, "‹ Sections, name, status, Used in, Checks, ⋯, ▶ Preview, Save").toEqual([...order].sort((a, b) => a - b));
    expect(order).not.toContain(-1);
    expect(bar.querySelector("[data-studio-validation-chip]")!.textContent.trim()).toMatch(/^Checks\b/);
    expect(bar.querySelector("#lg-section-save")!.textContent.trim()).toBe("Save");
    expect(bar.querySelectorAll("label, button").map(n => n.textContent.trim()).filter(text => /^(Preview in|Phone$|Desktop$|Edit on canvas$)/.test(text))).toEqual([]);
    expect(controls.querySelectorAll("[data-scope-pill]")).toEqual([]);
    // Design: approved prototype #v-studio, Layers (tools/p10/checklists/D-02-layers.json): plain names in every place that names a part (canvas tag,
    // breadcrumb, messages), not only in Layers (PLAN-P07 WI-05). The classic page (?inspector=1) stays as it is, byte for byte.
    const names = async (url: string) => {
      // Only that one script: the small DOM takes over 5 s to read this page whole.
      const html = await get(url), at = html.indexOf('id="lg-studio-meta"'), meta = html.slice(html.lastIndexOf("<", at), html.indexOf("</script>", at) + 9);
      const { types } = JSON.parse(miniDocument(meta).querySelector("#lg-studio-meta")!.textContent) as { types: Record<string, { label: string }> };
      return ["CardPanel", "Stack", "GridContainer", "Columns", "QuestionHeadline", "Subheadline", "ContinueButton", "ButtonAnswerGroup", "ImageBlock"]
        .map(type => types[type]!.label);
    };
    expect(await names(path)).toEqual(["Card", "Group", "Grid", "Columns", "Title", "Subtitle", "Button", "Choice", "Picture"]);
    expect(await names(path + "?inspector=1")).toEqual(["Question card", "Stack", "Answer grid", "Two columns", "Question headline", "Subheadline",
      "Continue button", "Simple answer buttons", "Image / Logo"]);
    // Design: checklist D-10, proto-1280-studio.png. Play and the timeline leave the space under the canvas.
    for (const tool of ["[data-play-screen]", "[data-screen-timeline]"]) {
      expect(controls.querySelector(".builder-desk " + tool), tool).toBeNull();
    }
    // Studio, made simple (checklist D-06): the pickers stand in Section › Content, once, in no form of their own.
    const page = miniDocument(content); // the Section panel stands below the part above
    for (const key of ["activity", "vertical"]) {
      expect(page.querySelectorAll('select[name="' + key + '"]').length, key).toBe(1);
      expect(page.querySelector('[data-insp-entry="section-settings"] [data-insp-tab="Content"] select[name="' + key + '"]'), key).toBeTruthy();
      expect(page.querySelector('details select[name="' + key + '"]'), key).toBeFalsy();
    }
    expect(content.includes("Section details"), "Section details").toBe(false);
    for (const marker of ["data-answer-status", "data-preview-design", "data-screen-timeline", "data-vehicle-headline-tip"]) {
      expect(content.split(marker).length - 1, marker).toBe(1);
    }
    await checkEditor(path, 'data-insp-entry="screen-settings"', 'data-studio-module="outline"', "inspector-widgets.");
  }
  // Play's new home, once: the developer page of the same section.
  const developer = await get("developer?section=" + edit!.split("/")[1]);
  expect(developer.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "").split("data-play-screen ").length - 1).toBe(1);
});

it("serves the funnel editor and Templates settings from the Funnels list", async () => {
  const list = await listPage("quotes");
  const edit = list.match(/href="\/admin\/leadgen\/(quotes\/lgq_\w+\/edit)"/)?.[1];
  expect(edit).toBeDefined();
  const content = (await get(edit!)).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  expect(content).not.toContain('class="admin-sidebar"');
  const nav = miniDocument(content).querySelector(".builder-navigation")!;
  for (const group of ["Admin sections", "LeadGen sections"]) {
    expect(nav.querySelectorAll('nav[aria-label="' + group + '"] a[href]').length).toBeGreaterThan(3);
  }
  expect(content).toContain('data-frame-key="redirect.show_seconds"'); // T127: Redirect's settings stand in Layout
  expect(content).toMatch(/class="lg-editor-head"[\s\S]*class="lg-board-left"[\s\S]*class="lg-board-center"[\s\S]*class="lg-board-right"/);
  expect(content.split('data-panel="templates"')).toHaveLength(2);
  expect(content.includes("data-checklist-body hidden")).toBe(true);
  expect(content.includes("To publish, fix")).toBe(false);
  expect(content.includes("affects every section of this funnel")).toBe(false);
  expect(content.includes('data-template-view="layout"')).toBe(true);
  expect(content.includes('data-template-view="settings"')).toBe(true);
  await checkEditor(edit!, 'data-panel="templates" data-insp-templates-host', 'data-insp-entry="theme-templates"',
    'data-insp-entry="scr-build-path"', 'data-insp-entry="scr-connections"');
});

it("serves the theme editor for the selected saved theme on the bare Themes URL", async () => {
  await checkEditor("themes", 'data-insp-entry="theme-colours"', 'data-insp-entry="part-defaults"');
});

it.each(["offers", "offers/new"])("serves the approved Offers list on %s", async path => {
  await checkEditor(path, 'data-insp-native="offers-list"', 'data-insp-entry="scr-offers-list"');
});

it("opens the lead offer editor from Offers", async () => {
  const list = await listPage("offers");
  const edit = list.match(/href="\/admin\/leadgen\/(offers\/lgo_\w+\/edit)"/)?.[1];
  expect(edit).toBeDefined();
  await checkEditor(edit!, 'data-insp-native="lead-offer"', 'data-insp-entry="scr-lead-offer"', 'data-insp-tab-btn="Test"');
  const doc = miniDocument((await get(edit!)).replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, ""));
  const pricing = doc.getElementById("lg-edit-mode-0")!.closest("fieldset")!;
  expect(pricing.querySelector("legend")?.textContent).toBe("How it gets a price");
  expect(pricing.querySelectorAll('[name="auction_mode"]').map(input => input.value))
    .toEqual(["static_no_request", "request_static_bid", "request_dynamic_bid"]);
  // The inspector moves that fieldset into this slot, keeping its legend as the only caption.
  const slot = doc.querySelector('[data-insp-control="scr-lead-offer/partner/how-it-gets-a-price"]')!;
  expect(slot.querySelector("[data-insp-widget-slot]")).toBeTruthy();
  expect(slot.querySelector(".form-label")).toBeNull();
});

it("opens the traffic split and funnel rules from Auctions", async () => {
  const list = await listPage("auction");
  const edit = list.match(/href="\/admin\/leadgen\/(auction\/lga_\w+\/edit)"[^>]*>Edit<\/a>/)?.[1];
  expect(edit).toBeDefined();
  await checkEditor(edit!, 'data-insp-native="traffic-split"', 'data-insp-entry="scr-traffic-split"',
    'data-insp-entry="scr-funnel-offer-rules"');
});

it("opens the product editor from Product offers and the product split editor from its auction", async () => {
  const list = await listPage("dyn/l8/offers");
  const edit = list.match(/href="\/admin\/leadgen\/(dyn\/l8\/offers\/lgpo_\w+)"/)?.[1];
  expect(edit).toBeDefined();
  await checkEditor(edit!, 'data-insp-native="product-offer"', 'data-insp-entry="scr-product-offer"');
  const split = db.prepare("SELECT public_id FROM leadgen_auctions WHERE id IN (SELECT auction_id FROM leadgen_dyn_auction_members) LIMIT 1").get() as { public_id: string };
  await checkEditor("dyn/l8/auctions/" + split.public_id, 'data-insp-native="product-split"', 'data-insp-entry="scr-product-offer-split"');
});

// Run the actual list hydrators on the same rows the user sees before opening Report.
const reports = [
  {
    page: "sections", end: "// row actions:", fields: ["activity", "vertical", "status"],
    columns: ["views", "continue_rate", "validation_error_rate"],
    analytics: { views: 25, continue_rate: .8, validation_error_rate: .12 },
    values: ["25", "80.00%", "12.00%"],
  },
  {
    page: "quotes", end: "// Round-4 A-2", fields: ["activity", "status"],
    columns: ["visits", "completion_rate", "avg_rps", "unfilled_rate", "revenue"],
    analytics: { funnels: [{ visits: 8, completions: 3, unfilled: 1, revenue: 0 }, { visits: 2, completions: 1, revenue: 0 }] },
    values: ["10", "40.00%", "0.00", "10.00%", "0.00"],
  },
  {
    page: "auction", end: "// X03 Delete window:", fields: ["type", "status"],
    columns: ["auctions", "fill_rate", "avg_imp_per_auction", "avg_bid", "avg_rpc", "revenue"],
    analytics: { auctions: 8, fill_rate: .75, avg_imp_per_auction: 1.5, avg_bid: 2.1, avg_rpc: null, revenue: 0 },
    values: ["8", "75.00%", "1.50", "2.10", "—", "0.00"],
  },
  {
    page: "offers", end: "// --- generic dialog", fields: [],
    columns: ["offer_impressions", "clicks", "redirect_clicks", "ctr", "conversions", "cvr", "revenue", "rpc", "rpm"],
    analytics: { offer_impressions: 50, clicks: 10, redirect_clicks: 3, ctr: .2, conversions: 1, cvr: .1, revenue: 2, rpc: .2, rpm: 40 },
    values: ["50", "10", "3", "20.00%", "1", "10.00%", "2.00", "0.20", "40.00"],
  },
];

it.each(reports)("shows every $page metric in the row and keeps custom dates across filter changes", async report => {
  const dates = "from=2026-02-03&to=2026-02-09";
  const html = await get(report.page + "?" + dates);
  const document = miniDocument(html);
  const rows = document.querySelectorAll("tbody tr[data-entity-id]");
  expect(rows.length).toBeGreaterThan(1);
  expect(document.querySelector(".lg-dw-toggle")).toBeTruthy();
  for (const field of report.fields) {
    const filter = document.querySelector('details[data-filter="' + field + '"][data-field="' + field + '"]')!;
    expect(filter.querySelector("summary")?.textContent.trim()).toBeTruthy();
    const link = filter.querySelectorAll("a")[1]!.getAttribute("href")!;
    expect(link).toContain(dates);
    expect(new URLSearchParams(link.slice(1)).get(field)).toBeTruthy();
  }
  if (report.page === "offers") {
    for (const label of ["Provider", "Vertical", "Activity", "Status", "Offer type"]) {
      expect(document.querySelector('.lg-offer-filters [aria-label="' + label + '"] a')).toBeTruthy();
    }
    expect(document.querySelectorAll("tr[data-offer-kind=lead]")).toHaveLength(rows.length);
    expect(document.querySelector("tr[data-offer-kind=product] [data-metric]")).toBeNull();
  }
  const end = html.indexOf(report.end);
  const start = html.lastIndexOf("\n(function () {", end);
  expect(start).toBeGreaterThan(0);
  const calls: string[] = [];
  const fetch = async (url: string) => {
    calls.push(url);
    return { ok: true, json: async () => ({ analytics: report.analytics }) };
  };
  runInNewContext(html.slice(start, end) + (report.page === "offers" ? "hydrateAll();" : "") + "}());", { document, fetch });
  await new Promise(resolve => setImmediate(resolve));
  expect(calls).toHaveLength(rows.length);
  for (const [i, row] of rows.entries()) {
    expect(calls[i]).toContain("/" + row.getAttribute("data-entity-id") + "/analytics?" + dates);
    const metrics = row.querySelectorAll("td[data-metric][data-column]");
    expect(metrics.map(cell => cell.getAttribute("data-metric"))).toEqual(report.columns);
    expect(metrics.every(cell => cell.parentNode === row && !cell.hidden)).toBe(true);
    expect(metrics.map(cell => cell.textContent)).toEqual(report.values);
  }
  expect(html).not.toMatch(/\[data-metric\][^{]*\{\s*display:\s*none/);
});

it("keeps product rows independent of lead reports and exposes provider, mode and status pickers", async () => {
  const document = miniDocument(await get("dyn/l8/offers"));
  expect(document.querySelector("[data-metric]")).toBeNull();
  for (const key of ["provider", "mode", "status"]) {
    expect(document.querySelector('details[data-field="' + key + '"] a')).toBeTruthy();
  }
});
