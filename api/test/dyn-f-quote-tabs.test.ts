import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerDynQuoteTab, type DynQuoteTab } from "../src/admin/leadgen/dynamic/slots";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const quoteId = "lgq_00000000000000000000000041";
const editorPath = "/admin/leadgen/quotes/" + quoteId + "/edit";
const builtInTabs = ["builder", "templates", "themes", "ab", "activation", "analytics"];
let sql: SqliteDb;

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  sql = createDb("0084");
  sql.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (41, ?, 'Foundation quote', 'quote_funnel', '[]')").run(quoteId);
  sql.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (51, ?, 41, 'Funnel A')").run("lgf_00000000000000000000000051");
  sql.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (61, ?, 51)").run("lgn_00000000000000000000000061");
});

afterEach(() => {
  sql.close();
  __resetDynamicRegistryForTests();
  vi.useRealTimers();
});

it("renders the pre-slot quote editor byte-for-byte with an empty registry", async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(Date.UTC(2026, 11, 1, 12));
  // contract C1/C28, L10-01f: this capture includes L10-01's "+ New section" action and L10-02's Funnel wording.
  const golden = readFileSync(new URL("./fixtures/dyn-f-quote-golden.html", import.meta.url), "utf8");
  // contract fn-ab/fn-analytics/fn-board/A12/fn-publish, L10-10/L10-11/L10-12/L10-36/L8b-22/L10-16/L10-17 (refreshed by L10-INT2-1)
  // L10-17 wording (refreshed by L10-INT3-1). Includes the L9b-10/L10-30/L10-39 build checklist.
  expect(await page(sql, editorPath + "?inspector=1")).toBe(golden);
});

it("appends the registered buttons, async panels and scripts in quote-tab order", async () => {
  const labels = { variables: "Variables", popups: "Pop-ups", connectors: "Connectors", flow: "Flow", extra: "More <tools>" };
  const rendered: string[] = [];
  for (const key of ["extra", "flow", "connectors", "popups", "variables"] as const) {
    registerDynQuoteTab({
      lane: "f",
      // Exercise the specified fallback for a key introduced after the four foundation keys.
      key: key as DynQuoteTab["key"],
      label: labels[key],
      async render({ db, quoteId }) {
        rendered.push(key);
        const row = await db.prepare("SELECT quote_name FROM leadgen_quotes WHERE id = ?").bind(quoteId).first<{ quote_name: string }>();
        return `<p>${key} for ${row?.quote_name}</p>`;
      },
      script: `window.quoteTabReady("${key === "extra" ? "flow" : key}");`,
    });
  }
  const html = await page(sql, editorPath + "?inspector=1");
  const doc = miniDocument(html);
  const ordered = ["variables", "popups", "connectors", "flow", "extra"] as const;
  const allKeys = [...builtInTabs, ...ordered.map(key => "dyn-" + key)];
  const buttons = doc.querySelectorAll(".lg-qtabs .lg-qtab");
  const panels = doc.querySelectorAll("#lg-quote-editor .lg-qpanel");
  expect(buttons.map(button => button.getAttribute("data-tab"))).toEqual(allKeys);
  expect(panels.map(panel => panel.getAttribute("data-panel"))).toEqual(allKeys);
  expect(rendered).toEqual(ordered);
  for (const [index, key] of ordered.entries()) {
    const button = buttons[builtInTabs.length + index]!;
    const panel = panels[builtInTabs.length + index]!;
    expect(button.className).toBe("lg-qtab");
    expect(button.textContent).toBe(labels[key]);
    expect(panel.className).toBe("lg-qpanel");
    expect(panel.querySelector("p")?.textContent).toBe(`${key} for Foundation quote`);
  }
  expect(html).toContain("More &lt;tools&gt;");
  const scripts = doc.querySelectorAll("script").map(script => script.textContent).join("\n");
  expect([...scripts.matchAll(/window\.quoteTabReady\("(\w+)"\);/g)].map(match => match[1]))
    .toEqual(["variables", "popups", "connectors", "flow"]);
});

it("renders a single registered tab without requiring a script or filling absent slots", async () => {
  registerDynQuoteTab({ lane: "f", key: "flow", label: "Flow", render: async () => "<p>Flow settings</p>" });
  const doc = miniDocument(await page(sql, editorPath + "?inspector=1"));
  expect(doc.querySelectorAll(".lg-qtab").map(button => button.getAttribute("data-tab"))).toEqual([...builtInTabs, "dyn-flow"]);
  expect(doc.querySelectorAll(".lg-qpanel").map(panel => panel.getAttribute("data-panel"))).toEqual([...builtInTabs, "dyn-flow"]);
  expect(doc.querySelector('[data-panel="dyn-flow"] p')?.textContent).toBe("Flow settings");
});

it("duplicates in one click and sends copy_sections only for the adjacent own-screens action", async () => {
  const otherId = "lgq_00000000000000000000000042";
  sql.prepare("INSERT INTO leadgen_quotes (public_id, quote_name, activity, verticals_json) VALUES (?, 'Other quote', 'quote_funnel', '[]')").run(otherId);
  const doc = miniDocument(await page(sql, "/admin/leadgen/quotes"));
  const menuItems = doc.querySelectorAll(`tr[data-entity-id="${quoteId}"] [role="menu"] [role="menuitem"]`);
  expect(menuItems.slice(0, 3).map(item => item.textContent)).toEqual(["Duplicate", "Duplicate including screens", "Usage"]);
  const withScreens = menuItems[1]!;
  // contract C28, L10-02
  expect(withScreens.getAttribute("title")).toBe("Independent screens");
  expect(doc.querySelector("#lg-quote-duplicate-dialog")).toBeNull();

  const script = doc.querySelector("script")!.textContent;
  expect(script).toContain("copy_sections: true");
  // Capture the route's actual 201 bodies, including each new quote and its source.
  async function copy(id: string, body: Record<string, boolean>) {
    const result = await call(sql, "POST", `/api/admin/leadgen/quotes/${id}/duplicate`, body);
    expect(result.status, JSON.stringify(result.json)).toBe(201);
    expect(result.json).toMatchObject({ public_id: expect.any(String), duplicated_from: { public_id: id } });
    expect(result.json.public_id).not.toBe(id);
    return Response.json(result.json, { status: result.status });
  }
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}));
  const window = { location: { reload: vi.fn() }, alert: vi.fn() };
  runInNewContext(script, { document: doc, window, fetch });
  fetch.mockClear(); // The list starts its analytics reads on load.
  fetch.mockResolvedValueOnce(await copy(otherId, {}));
  fetch.mockResolvedValueOnce(await copy(quoteId, { copy_sections: true }));

  doc.querySelector(`[data-quote-duplicate="${otherId}"]`)!.click();
  withScreens.click();
  const request = { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", Accept: "application/json" } };
  expect(fetch.mock.calls).toEqual([
    [`/api/admin/leadgen/quotes/${otherId}/duplicate`, { ...request, body: "{}" }],
    [`/api/admin/leadgen/quotes/${quoteId}/duplicate`, { ...request, body: '{"copy_sections":true}' }],
  ]);
  await vi.waitFor(() => expect(window.location.reload).toHaveBeenCalledTimes(2));

  // A successful copy keeps its row busy until the list reloads.
  const reloaded = miniDocument(await page(sql, "/admin/leadgen/quotes"));
  runInNewContext(reloaded.querySelector("script")!.textContent, { document: reloaded, window, fetch });
  const row = reloaded.querySelector(`tr[data-entity-id="${quoteId}"]`)!;
  fetch.mockClear();
  fetch.mockResolvedValueOnce(Response.json({ error: "Funnel not found" }, { status: 404 }));
  row.querySelector("[data-quote-duplicate-screens]")!.click();
  await vi.waitFor(() => expect(row.querySelector('[data-quote-action-error][role="alert"]')!.textContent).toBe("Not duplicated. Try again."));
  expect(fetch.mock.calls).toEqual([
    [`/api/admin/leadgen/quotes/${quoteId}/duplicate`, { ...request, body: '{"copy_sections":true}' }],
  ]);
  expect(window.alert).not.toHaveBeenCalled();
  expect(reloaded.body!.textContent).not.toContain("Funnel not found");
  expect(window.location.reload).toHaveBeenCalledTimes(2);
});

for (const body of ["{}", ""]) {
  it(`does not reload for a Duplicate answer with ${body ? "an empty object" : "an empty body"}`, async () => {
    const doc = miniDocument(await page(sql, "/admin/leadgen/quotes"));
    const window = { location: { reload: vi.fn() }, alert: vi.fn() };
    const fetch = vi.fn(async (_url: string, _init: RequestInit) => Response.json({}));
    runInNewContext(doc.querySelector("script")!.textContent, { document: doc, window, fetch });
    fetch.mockClear();
    fetch.mockResolvedValueOnce(new Response(body, { status: 201, headers: { "Content-Type": "application/json" } }));
    const row = doc.querySelector(`tr[data-entity-id="${quoteId}"]`)!;
    row.querySelector("[data-quote-duplicate]")!.click();
    const error = row.querySelector('[data-quote-action-error][role="alert"]')!;
    await vi.waitFor(() => expect(error.textContent || window.location.reload.mock.calls.length).toBeTruthy());
    expect(fetch.mock.calls).toEqual([[`/api/admin/leadgen/quotes/${quoteId}/duplicate`, expect.objectContaining({ method: "POST", body: "{}" })]]);
    expect(window.location.reload).not.toHaveBeenCalled();
    expect(window.alert).not.toHaveBeenCalled();
    expect(error.textContent).toBe("Save not confirmed. Try again.");
  });
}
