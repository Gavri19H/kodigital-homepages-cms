import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { Cell, CellRules, Connector, ConnectorsArea, PlanRow } from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/project";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { DYN_MOMENT_LABELS } from "../src/public/leadgen/dynamic/shared/moments";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const target = mintPublicId("quote"), source = mintPublicId("quote");
const screen = mintPublicId("section"), oldScreen = mintPublicId("section"), sharedScreen = mintPublicId("section");
const placed = mintPublicId("section"), offer = mintPublicId("section"), foreign = mintPublicId("section");
const metrics: Connector = { id: crypto.randomUUID(), name: "Member analytics", kind: "web",
  web: { url: "https://metrics.invalid/events", method: "POST", headers: [], body: "json" } };
const moments = ["popup_shown", "popup_answered", "popup_closed", "popup_converted"] as const;
const path = (id: string) => "/api/admin/leadgen/dyn/l11/quotes/" + id + "/connectors";
const copyPath = path(target) + "/copy-from/" + source;
const cell = (event: string, rules: CellRules = {}): Cell => ({ key: crypto.randomUUID(), event, connector_id: metrics.id, fields: [], rules });
const area = (...plan: PlanRow[]): ConnectorsArea => ({ v: 1, connectors: [metrics], plan });
let db: SqliteDb, bindings: ReturnType<typeof env>, context: ReturnType<typeof ctxCapture>;

async function call(method: string, url: string, body?: unknown) {
  return admin.request(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }, bindings, context.ctx);
}
async function put(url: string, body: unknown) {
  const response = await call("PUT", url, body);
  expect(response.status, await response.text()).toBe(200);
}
function stored(id = 1) {
  return db.prepare("SELECT json, updated_at FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'")
    .get(id) as { json: string; updated_at: string };
}

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  db = createDb();
  bindings = env(db);
  context = ctxCapture();
  const quote = db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, 'quote_funnel', '[]')");
  quote.run(1, target, "Feature proof");
  quote.run(2, source, "Saved membership");
  const section = db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json, display_mode)
    VALUES (?, ?, ?, 'quote_funnel', 'life', '', '{"components":[]}', ?)`);
  section.run(1, screen, "Member details", null);
  section.run(2, oldScreen, "Member details", null);
  section.run(3, sharedScreen, "Welcome", null);
  section.run(4, placed, "Seasonal notice", "popup");
  section.run(5, offer, "Member <offer>", "popup");
  section.run(6, foreign, "Other offer", "popup");
  const placement = db.prepare("INSERT INTO leadgen_funnel_variant_sections (quote_id, section_id, position) VALUES (?, ?, ?)");
  for (const id of [1, 3, 4]) placement.run(1, id, id);
  for (const id of [2, 3, 4]) placement.run(2, id, id);
  const rule = (popup: string, id: string) => ({ id, popup, trigger: { kind: "manual" } });
  const settings = "/api/admin/leadgen/dyn/l7/settings?quote=";
  await put(settings + target, { rules: [rule(offer, "on-exit")] });
  await put(settings + source, { rules: [rule(foreign, "other"), rule(offer, "on-exit")] });
});
afterEach(async () => {
  await Promise.all(context.promises);
  db.close();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

async function openPlan(initial: ConnectorsArea) {
  await put(path(target), initial);
  const document = miniDocument(await renderConnectorsPanel({ db: bindings.DB, quoteId: 1 }, { planHtml: renderPlanMount() }));
  const window = {} as Record<typeof L11_AREA_GLOBAL, { get(): ConnectorsArea }>;
  const fetch = vi.fn((url: string, init?: RequestInit) => {
    if (!url.startsWith("/api/admin/leadgen/")) throw new Error("Expected a local admin route");
    return admin.request(url, init, bindings, context.ctx);
  });
  runInNewContext(CONNECTORS_SCRIPT + "\n" + PLAN_SCRIPT, { document, window, crypto, fetch });
  const get = (selector: string, root: MiniNode = document.root) => {
    const node = root.querySelector(selector);
    if (!node) throw new Error("Missing " + selector);
    return node;
  };
  const open = (key: string) => get(`[data-l11-cell-key="${key}"]`).click();
  const draft = () => window[L11_AREA_GLOBAL].get();
  const save = async () => {
    get("[data-l11-save]").click();
    await vi.waitFor(() => expect(get("[data-l11-status]").textContent).toBe("Saved"));
  };
  const puts = () => fetch.mock.calls.filter(([, init]) => init?.method === "PUT");
  return { document, get, open, draft, save, puts, fetch };
}

it("projects the funnel's pop-ups by name and preserves the section blob bytes when none are available", async () => {
  const sectionsBlob = async () => {
    const html = await renderConnectorsPanel({ db: bindings.DB, quoteId: 1 });
    return miniDocument(html).querySelector("script[data-l11-sections]")!.textContent;
  };
  const screens = [
    { public_id: screen, name: "Member details", parts: [] },
    { public_id: sharedScreen, name: "Welcome", parts: [] },
  ];
  // A placement still counts when archived. A rule alone only counts while its section is active.
  db.prepare("UPDATE leadgen_sections SET status = 'archived' WHERE public_id = ?").run(placed);
  expect(JSON.parse(await sectionsBlob())).toEqual({
    sections: [...screens, { public_id: placed, name: "Seasonal notice", popup: true, parts: [] }],
    popups: [{ id: placed, name: "Seasonal notice" }, { id: offer, name: "Member <offer>" }],
  });
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE quote_id = 1 AND section_id = 4").run();
  db.prepare("UPDATE leadgen_sections SET status = 'archived' WHERE public_id = ?").run(offer);
  expect(await sectionsBlob()).toBe(JSON.stringify({ sections: screens }));
});

it("groups the four registered pop-up moments after screen events and keeps pop-ups out of screen choices and badges", async () => {
  // Old screen filters can still contain pop-up section IDs.
  const seen = cell("Page visit", { screens: [placed, offer, screen] });
  const ui = await openPlan(area({ moment: "screen_seen", cells: [seen] }));
  const grid = ui.get("[data-l11-grid]"), group = ui.get("[data-l11-popup-moments]");
  const rows = (root: MiniNode) => root.querySelectorAll("[data-l11-moment]").map(row => row.getAttribute("data-l11-moment"));
  expect(rows(group)).toEqual(moments);
  expect(group.textContent).toContain("Pop-up moments");
  expect(rows(grid).indexOf("popup_shown")).toBeGreaterThan(rows(grid).indexOf("time_on_screen"));
  ui.get('[data-l11-show="sending"]').click();
  expect(group.hidden).toBe(true);
  ui.get('[data-l11-show="all"]').click();
  expect(group.hidden).toBe(false);
  ui.open(seen.key);
  const picker = ui.get('[name="screens"]');
  expect(picker.querySelectorAll("option").map(o => o.value)).toEqual([screen, sharedScreen]);
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(ui.document.querySelector("[data-l11-cell] [data-l11-popups]")).toBeNull();
  expect(ui.get('[data-l11-moment="screen_seen"] .badge').textContent).toBe("Member details");
  ui.get("[data-l11-apply-cell]").click();
  expect(ui.draft().plan[0]!.cells[0]).toEqual(seen);
});

it("saves placed and rule-only pop-up IDs from the chips, and clears the filter with Any pop-up", async () => {
  const answered = cell("Membership answer");
  const ui = await openPlan(area({ moment: "popup_answered", cells: [answered] }));
  ui.open(answered.key);
  expect(ui.get("[data-l11-popups] legend").textContent).toBe("Only for these pop-ups");
  const chip = (id: string) => ui.get(`[data-l11-popup="${id}"]`);
  expect(ui.get("[data-l11-popup-choices]").querySelectorAll("button").map(b => b.textContent))
    .toEqual(["Any pop-up", "Seasonal notice", "Member <offer>"]);
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(chip("").getAttribute("aria-pressed")).toBe("true");
  expect(ui.document.querySelector("offer")).toBeNull();
  chip(offer).click();
  chip(placed).click();
  expect(chip("").getAttribute("aria-pressed")).toBe("false");
  ui.get("[data-l11-apply-cell]").click();
  await ui.save();
  expect(ui.puts()).toHaveLength(1);
  const saved = JSON.parse(stored().json) as ConnectorsArea;
  expect(saved.plan[0]!.cells[0]!.rules).toEqual({ popups: [offer, placed] });
  expect(projectConnectorsArea(saved)?.m.popup_answered?.[0]?.r?.popups).toEqual([offer, placed]);
  ui.open(answered.key);
  expect(chip(offer).getAttribute("aria-pressed")).toBe("true");
  chip("").click();
  ui.get("[data-l11-apply-cell]").click();
  await ui.save();
  expect(JSON.parse(stored().json).plan[0].cells[0].rules).toEqual({});
});

it("checks rule-only pop-ups against the destination on PUT and copy preview", async () => {
  const own = cell("Member offer shown", { popups: [offer] });
  const other = cell("Other offer shown", { popups: [foreign] });
  await put(path(source), area({ moment: "popup_shown", cells: [own, other] }));
  await put(path(target), area({ moment: "popup_shown", cells: [own] }));
  const before = stored();
  const refused = await call("PUT", path(target), area({ moment: "popup_shown", cells: [other] }));
  expect(refused.status).toBe(400);
  expect(await refused.json()).toMatchObject({ issues: [{ code: "invalid_popup", path: "plan[0].cells[0].rules.popups[0]" }] });
  const preview = await call("POST", copyPath + "/preview", { matches: { connection: { [metrics.id]: metrics.id } } });
  expect(preview.status).toBe(200);
  expect(await preview.json()).toMatchObject({
    plan: [{ moment: "popup_shown", cells: [{ event: own.event, rules: own.rules }] }],
    unmatched: [{ cell: { key: other.key }, issues: [{ code: "invalid_popup" }] }],
  });
  expect(stored()).toEqual(before);
});

it("previews every source cell, keeps an unmatched screen visible and applies the complete plan only after an explicit match", async () => {
  const sourceArea = area(
    { moment: "screen_seen", cells: [cell("Viewed details", { screens: [oldScreen] }), cell("Started enrolment"),
      cell("Legacy notice", { screens: [placed] })] },
    { moment: "popup_closed", cells: [cell("Dismissed", { screens: [oldScreen, sharedScreen], popups: [offer] })] },
  );
  await put(path(source), sourceArea);
  const existing = area({ moment: "answer", cells: [cell("Already here")] });
  const ui = await openPlan(existing);
  const before = stored(), sourceBefore = stored(2);
  ui.get("[data-l11-open-copy]").click();
  const sourceSelect = ui.get('[name="source_quote"]');
  await vi.waitFor(() => expect(sourceSelect.disabled).toBe(false));
  sourceSelect.value = source;
  sourceSelect.fire("change");
  const rows = () => ui.get("[data-l11-copy-cells]").querySelectorAll("tr");
  await vi.waitFor(() => expect(rows().map(r => r.querySelectorAll("td").slice(0, 3).map(td => td.textContent)))
    .toEqual(sourceArea.plan.flatMap(r => r.cells.map(c => [DYN_MOMENT_LABELS[r.moment], metrics.name, c.event]))));
  expect(ui.fetch.mock.calls.some(([url]) => url === copyPath)).toBe(true);
  expect(ui.fetch.mock.calls.filter(([url]) => url.includes("/dyn/screens?")).map(([url]) => url))
    .toEqual(["/api/admin/leadgen/dyn/screens?quote_id=" + source]);
  const match = ui.get(`[data-l11-source-ref="${oldScreen}"]`);
  expect(match.value).toBe("");
  expect(match.querySelectorAll("option").map(o => o.textContent)).toEqual(["Choose a screen", "Member details", "Welcome"]);
  expect(rows()[3]!.textContent).toContain("Choose a screen");
  const legacy = ui.get(`[data-l11-source-ref="${placed}"]`);
  expect(legacy.value).toBe("");
  expect(legacy.querySelectorAll("option").map(o => o.textContent)).toEqual(["Choose a screen", "Member details", "Welcome"]);
  const apply = ui.get("[data-l11-apply-copy]");
  expect(apply.disabled).toBe(true);
  apply.click();
  expect(ui.draft()).toEqual(existing);
  match.value = screen;
  match.fire("change");
  expect(apply.disabled).toBe(true);
  legacy.value = sharedScreen;
  legacy.fire("change");
  await vi.waitFor(() => expect(apply.disabled).toBe(false));
  expect(rows()[3]!.textContent).toContain("Member details");
  expect(stored()).toEqual(before);
  expect(ui.draft()).toEqual(existing);
  apply.click();
  await vi.waitFor(() => expect(ui.draft().plan).toHaveLength(3));
  expect(ui.puts()).toHaveLength(0);
  expect(stored()).toEqual(before);
  await ui.save();
  const copied = (JSON.parse(stored().json) as ConnectorsArea).plan.slice(1);
  expect(copied.map(row => row.cells.map(c => [c.event, c.rules]))).toEqual([
    [["Viewed details", { screens: [screen] }], ["Started enrolment", {}], ["Legacy notice", { screens: [sharedScreen] }]],
    [["Dismissed", { screens: [screen, sharedScreen], popups: [offer] }]],
  ]);
  expect(stored(2)).toEqual(sourceBefore);
});

it("keeps the untouched editable body and stored bytes, including when an old pop-up cell has no filter", async () => {
  const shown = cell("Shown", { how_often: "session" });
  const ui = await openPlan(area({ moment: "popup_shown", cells: [shown] }));
  const before = stored(), editable = await (await call("GET", path(target))).text();
  ui.open(shown.key);
  expect(ui.get('[data-l11-popup=""]').getAttribute("aria-pressed")).toBe("true");
  ui.get("[data-l11-apply-cell]").click();
  ui.get("[data-l11-save]").click();
  expect(ui.puts()).toHaveLength(0);
  expect(stored()).toEqual(before);
  expect(JSON.stringify(ui.draft())).toBe(editable);
  for (const event of ["Renamed", shown.event]) {
    ui.open(shown.key);
    ui.get('[name="event"]').value = event;
    ui.get("[data-l11-apply-cell]").click();
    await ui.save();
  }
  expect(ui.puts()).toHaveLength(2);
  expect(ui.puts()[1]![1]?.body).toBe(editable);
  expect(stored().json).toBe(before.json);
});

it("keeps a refused cell beside its eligible neighbour and cancels without applying a partial copy", async () => {
  const eligible = cell("Shared offer", { popups: [offer] }), refused = cell("Source-only offer", { popups: [foreign] });
  await put(path(source), area({ moment: "popup_shown", cells: [eligible, refused] }));
  const existing = area();
  const ui = await openPlan(existing);
  ui.get("[data-l11-open-copy]").click();
  const select = ui.get('[name="source_quote"]');
  await vi.waitFor(() => expect(select.disabled).toBe(false));
  select.value = source;
  select.fire("change");
  await vi.waitFor(() => expect(ui.get("[data-l11-copy-cells]").textContent).toContain("Choose a pop-up of this funnel."));
  const rows = ui.get("[data-l11-copy-cells]").querySelectorAll("tr");
  expect(rows.map(r => r.querySelectorAll("td")[2]!.textContent)).toEqual([eligible.event, refused.event]);
  expect(ui.get("[data-l11-apply-copy]").disabled).toBe(true);
  ui.get("[data-l11-cancel-copy]").click();
  expect(ui.draft()).toEqual(existing);
  expect(ui.puts()).toHaveLength(0);
});
