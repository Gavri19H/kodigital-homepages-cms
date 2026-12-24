// R7-294: the Usage panel of the sections list says what each row is. A section named in a funnel's settings (a pop-up rule, Flow,
// Connectors) was called "shared first page". Deleting stays blocked by the same rows as before.
import { setImmediate as tick } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { sectionListScript } from "../src/admin/leadgen/sections-list-shared";
import admin from "../src/admin/router";
import { mintPublicId } from "../src/leadgen/ids";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen/sections/";
const section = mintPublicId("section");
let db: SqliteDb;
beforeEach(() => {
  db = createDb();
  db.prepare(`INSERT INTO leadgen_sections (id, public_id, section_name, activity, vertical, headline_text, content_json)
    VALUES (1, ?, 'Screen', 'quote_funnel', 'life', 'Q', '{"components":[]}')`).run(section);
  for (const [id, name] of [[1, "Alpha"], [2, "Beta"]] as const) {
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (?, ?, ?, 'quote_funnel', '[]')").run(id, mintPublicId("quote"), name);
    db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (?, ?, ?, 'Main', 'active')").run(id, mintPublicId("funnel"), id);
    db.prepare("INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id, variant_label) VALUES (?, ?, ?, 'A')").run(id, mintPublicId("funnel_variant"), id);
  }
});
afterEach(() => { db.close(); });

const settings = (quote: number, area: string, json: unknown) => db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
  .run(quote, area, typeof json === "string" ? json : JSON.stringify(json));
const place = (quote: number, shared = false) => db.prepare(
  `INSERT INTO leadgen_funnel_variant_sections (${shared ? "quote_id" : "variant_id"}, section_id, position) VALUES (?, 1, 0)`).run(quote);

async function panel() {
  const document = miniDocument(`<html><body><table><tr><td><button data-section-usage="${section}">Usage</button></td></tr>
    <tr data-section-usage-row="${section}" hidden><td><div data-section-usage-panel></div></td></tr></table></body></html>`);
  const window = { alert: vi.fn(), confirm: vi.fn(), location: { search: "", reload() {} } };
  const fetch = async (url: string, init?: RequestInit) => admin.request(url, init, env(db));
  runInNewContext(sectionListScript(), { document, window, fetch, URLSearchParams, setTimeout });
  document.querySelector("[data-section-usage]")!.click();
  const box = document.querySelector("[data-section-usage-panel]")!;
  await vi.waitFor(() => expect(box.textContent).not.toMatch(/^(Loading usage…)?$/));
  await tick();
  return box.textContent.replace(/\s+/g, " ").trim();
}
const blocked = async () => (await admin.request(api + section, { method: "DELETE" }, env(db))).status === 409;

it("a pop-up rule: Pop-up of the funnel, and never a shared first page", async () => {
  settings(1, "popups", { rules: ["odd", { popup: section, trigger: { kind: "manual" } }] });
  expect(await panel()).toBe("Pop-up of Alpha");
  expect(await blocked()).toBe(true);
});

it("a screen named in the settings of the funnel it stands in: only its place is said", async () => {
  place(1);
  settings(1, "flow", { screens: [{ section, address: "start" }] });
  expect(await panel()).toBe("Used by 1 funnel variant(s):Alpha › Main › Variant A");
  expect(await blocked()).toBe(true);
});

it("named in another funnel's settings, or in a pop-up rule's list of screens: that funnel is said by name", async () => {
  place(1);
  settings(1, "flow", { screens: [{ section }] });
  settings(2, "popups", { rules: [{ popup: "lgs_other", where: [section] }] });
  expect(await panel()).toBe("Used by 1 funnel variant(s):Alpha › Main › Variant ANamed in the settings of Beta");
});

it("a real shared first page is said as before, with no second row for the same funnel's settings", async () => {
  place(1, true);
  settings(1, "flow", { screens: [{ section }] });
  expect(await panel()).toBe("Used by 1 shared first page(s):Alpha › shared first page");
  expect(await blocked()).toBe(true);
});

it("settings that cannot be read still block deleting, and the panel still opens", async () => {
  settings(1, "popups", `{"rules":[{"popup":"${section}"}`);
  expect(await panel()).toBe("Named in the settings of Alpha");
  expect(await blocked()).toBe(true);
});
