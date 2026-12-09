import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { CONNECTORS_SCRIPT, L11_AREA_GLOBAL } from "../src/admin/leadgen/dynamic/l11/connectors-ui";
import { PLAN_SCRIPT } from "../src/admin/leadgen/dynamic/l11/plan-script";
import { renderPlanMount } from "../src/admin/leadgen/dynamic/l11/plan-ui";
import { renderConnectorsPanel } from "../src/admin/leadgen/dynamic/l11/tab";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { DYN_MOMENTS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const quote = "lgq_00000000000000000000000012";
const savePath = "/api/admin/leadgen/dyn/l11/quotes/" + quote + "/connectors";
const metrics: Connector = { id: crypto.randomUUID(), name: "Metrics", kind: "web", preset: "amplitude",
  web: { url: "https://metrics.invalid/events", method: "POST", headers: [], body: "json" } };
const records: Connector = { id: crypto.randomUUID(), name: "Records", kind: "web",
  web: { url: "https://records.invalid/events", method: "POST", headers: [], body: "json" } };
const unused: Connector = { ...metrics, id: crypto.randomUUID(), name: "Unused preset" };
const cell = (key: string, connector: Connector): Cell => ({ key, connector_id: connector.id, event: key, fields: [], rules: {} });
const area: ConnectorsArea = {
  v: 1, connectors: [metrics, records, unused],
  plan: [
    { moment: "answer", cells: [cell("answered", records)] },
    { moment: "screen_seen", cells: [
      { ...cell("seen", metrics), event: "Opened <screen>", fields: [{ name: "time", source: { event: "ts_ms" } }],
        rules: { how_often: "session", require: ["time"] } },
      cell("audit", records), cell("visited", metrics),
    ] },
    { moment: "email_given", cells: [cell("contact", metrics)] },
    { moment: "screen_seen", cells: [cell("view", records)] },
    { moment: "purchase", cells: [] },
  ],
};

async function mount() {
  const db = createDb();
  let html: string;
  try {
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Grid', 'quote_funnel', '[]')").run(quote);
    db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (1, 'connectors', ?)").run(JSON.stringify(area));
    html = await renderConnectorsPanel({ db: env(db).DB, quoteId: 1 }, { planHtml: renderPlanMount() });
  } finally {
    db.close();
  }
  const document = miniDocument(html);
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 204 }));
  const confirm = vi.fn((_message: string) => true);
  const window = { confirm } as { confirm: typeof confirm; [L11_AREA_GLOBAL]: { get(): ConnectorsArea } };
  // The mini-DOM delivers the Save status mutation when the test has observed the response.
  let notify: () => void;
  class MutationObserver {
    constructor(callback: () => void) { notify = callback; }
    observe() {}
  }
  runInNewContext(CONNECTORS_SCRIPT + "\n" + PLAN_SCRIPT, { document, window, crypto, fetch, MutationObserver });
  const get = (selector: string) => document.querySelector(selector)!;
  const grid = get("[data-l11-grid]");
  const draft = () => window[L11_AREA_GLOBAL].get();
  const toggle = (label: string) => {
    const control = grid.querySelectorAll('th input[type="button"]').find(input => input.getAttribute("aria-label") === label);
    if (!control) throw new Error("Missing grid toggle " + label);
    control.click();
  };
  const square = (moment: DynMoment, connector: Connector) =>
    get(`[data-l11-moment="${moment}"] [data-l11-connector="${connector.id}"]`);
  const visible = () => grid.querySelectorAll("[data-l11-moment]").filter(row => !row.hidden).map(row => row.getAttribute("data-l11-moment"));
  const saveButton = get("[data-l11-save]");
  async function save(status = "Saved") {
    expect(saveButton.disabled).toBe(false);
    saveButton.click();
    await vi.waitFor(() => expect(get("[data-l11-status]").textContent).toBe(status));
    notify();
  }
  return { get, grid, draft, toggle, square, visible, saveButton, save, fetch, confirm };
}

it("confirms the row count once and restores every cell, rule and repeated moment in its saved order", async () => {
  const ui = await mount();
  const bytes = JSON.stringify(area);
  expect(ui.get("#l11-grid-legend").textContent).toBe("● sends · ○ off · – not used by this connection · ▣ turns the whole row or column on or off");
  for (const header of ui.grid.querySelectorAll("th").slice(1)) {
    expect(header.querySelector('input[type="button"]')?.value).toMatch(/^▣ (Row|Column) (on|off)$/);
  }
  expect(ui.grid.querySelectorAll("[data-l11-cell-key]")).toHaveLength(6);
  const square = () => ui.square("screen_seen", metrics);
  expect(square().querySelectorAll('[aria-label="Sends"]').map(mark => mark.textContent.trim())).toEqual(["●", "●"]);
  ui.confirm.mockReturnValueOnce(false);
  ui.toggle("Row off · Screen seen");
  expect(JSON.stringify(ui.draft())).toBe(bytes);
  ui.toggle("Row off · Screen seen");
  expect(ui.confirm.mock.calls).toEqual([["Turn off 4 cells for Screen seen?"], ["Turn off 4 cells for Screen seen?"]]);
  expect(ui.draft().plan.map(row => row.cells.map(c => c.key))).toEqual([["answered"], [], ["contact"], [], []]);
  expect(square().querySelectorAll("div").map(line => line.textContent)).toEqual(["○ Opened <screen>", "○ visited"]);
  expect(square().querySelectorAll("button").map(button => button.textContent)).toEqual(["+"]);
  ui.toggle("Row on · Screen seen");
  expect(JSON.stringify(ui.draft())).toBe(bytes);
  expect(square().querySelectorAll("[data-l11-cell-key]").map(button => button.textContent)).toEqual(["Opened <screen>", "visited"]);
  expect(ui.saveButton.disabled).toBe(true);
  ui.saveButton.click();
  await Promise.resolve();
  expect(ui.fetch).not.toHaveBeenCalled();
  expect(ui.confirm).toHaveBeenCalledTimes(2);
});

it("filters the current draft as a whole column turns off and on, including cells restored in hidden rows", async () => {
  const ui = await mount();
  const all = ui.get('[data-l11-show="all"]'), sending = ui.get('[data-l11-show="sending"]');
  expect([ui.get("#l11-grid-show").textContent, all.textContent, sending.textContent]).toEqual(["Show", "All moments", "Only moments that send"]);
  expect(all.getAttribute("aria-pressed")).toBe("true");
  expect(ui.visible()).toEqual(DYN_MOMENTS);
  const initial = ui.draft();
  sending.click();
  expect(sending.getAttribute("aria-pressed")).toBe("true");
  expect(all.getAttribute("aria-pressed")).toBe("false");
  expect(ui.visible()).toEqual(["screen_seen", "answer", "email_given"]);
  expect(ui.draft()).toBe(initial);
  expect(ui.saveButton.disabled).toBe(true);
  ui.toggle("Column off · Metrics");
  expect(ui.confirm.mock.calls).toEqual([["Turn off 3 cells for Metrics?"]]);
  expect(ui.draft().plan).toEqual(area.plan.map(row => ({ ...row, cells: row.cells.filter(c => c.connector_id !== metrics.id) })));
  expect(ui.visible()).toEqual(["screen_seen", "answer"]);
  all.click();
  expect(ui.visible()).toEqual(DYN_MOMENTS);
  expect(ui.square("email_given", metrics).textContent).toContain("○ contact");
  sending.click();
  ui.toggle("Column on · Metrics");
  expect(ui.visible()).toEqual(["screen_seen", "answer", "email_given"]);
  expect(JSON.stringify(ui.draft())).toBe(JSON.stringify(area));
  expect(ui.fetch).not.toHaveBeenCalled();
});

it("keeps + available for unused and off cells and preserves a new cell when restoring its row", async () => {
  const ui = await mount();
  const original = ui.draft();
  for (const label of ["Row on · Purchase", "Column on · Unused preset"]) {
    ui.toggle(label);
    expect(ui.get("[data-l11-grid-status]").textContent).toContain("no cells to restore");
    expect(ui.draft()).toBe(original);
  }
  const empty = ui.square("purchase", unused);
  expect(empty.textContent).toContain("–");
  empty.querySelector("button")!.click();
  expect(ui.get('[name="event"]').value).toBe("");
  ui.get("[data-l11-cancel-cell]").click();
  expect(ui.confirm).not.toHaveBeenCalled();
  ui.toggle("Row off · Screen seen");
  ui.square("screen_seen", metrics).querySelector("button")!.click();
  ui.get('[name="event"]').value = "Operator added";
  ui.get("[data-l11-apply-cell]").click();
  const added = ui.draft().plan[1]!.cells[0]!;
  expect(added).toMatchObject({ event: "Operator added", connector_id: metrics.id, fields: [], rules: {} });
  ui.toggle("Row on · Screen seen");
  expect(ui.draft().plan).toEqual(area.plan.map((row, i) => i === 1 ? { ...row, cells: [...row.cells, added] } : row));
  expect(ui.square("screen_seen", metrics).querySelectorAll("[data-l11-cell-key]").map(b => b.textContent)).toEqual(["Opened <screen>", "visited", "Operator added"]);
});

it("retains off cells after a failed PUT and discards them after a successful retry", async () => {
  const ui = await mount();
  ui.toggle("Row off · Screen seen");
  const body = JSON.stringify({ ...area, plan: area.plan.map(row => row.moment === "screen_seen" ? { ...row, cells: [] } : row) });
  ui.fetch.mockResolvedValueOnce(Response.json({ error: "Try again" }, { status: 400 }));
  await ui.save("Try again");
  expect(ui.grid.querySelectorAll('[aria-label="Off"]')).toHaveLength(4);
  await ui.save();
  expect(ui.fetch.mock.calls).toEqual(Array(2).fill([savePath, expect.objectContaining({ method: "PUT", body })]));
  expect(ui.grid.querySelectorAll('[aria-label="Off"]')).toHaveLength(0);
  ui.toggle("Row on · Screen seen");
  expect(ui.get("[data-l11-grid-status]").textContent).toContain("no cells to restore");
  expect(JSON.stringify(ui.draft())).toBe(body);
  expect(ui.saveButton.disabled).toBe(true);
});

it("skips an untouched Save and sends the exact loaded bytes when returning to that plan from a saved edit", async () => {
  const ui = await mount();
  const loaded = JSON.stringify(ui.draft());
  expect(loaded).toBe(JSON.stringify(area));
  ui.get('[data-l11-show="sending"]').click();
  ui.saveButton.click();
  await Promise.resolve();
  expect(ui.fetch).not.toHaveBeenCalled();
  async function rename(event: string) {
    ui.get('[data-l11-cell-key="answered"]').click();
    ui.get('[name="event"]').value = event;
    ui.get("[data-l11-apply-cell]").click();
    await ui.save();
  }
  await rename("Revised answer");
  await rename("answered");
  expect(ui.fetch.mock.calls[0]![1].body).not.toBe(loaded);
  expect(ui.fetch.mock.calls[1]).toEqual([savePath, expect.objectContaining({ method: "PUT", body: loaded })]);
  expect(ui.saveButton.disabled).toBe(true);
  expect(ui.fetch).toHaveBeenCalledTimes(2);
});
