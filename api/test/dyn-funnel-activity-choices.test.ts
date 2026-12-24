// R8-179: a funnel's activity is picked from the activities its sections and offers can have. Names that only funnels carry are not
// offered on; the funnel's own one and "+ New activity" stay. The filter of the Funnels page and the older editor keep the full list.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QUOTE_EDITOR_SCRIPT, QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
let db: SqliteDb;
beforeEach(async () => {
  db = createDb();
  for (const activity of ["Old slip", "Lone funnel"]) {
    expect((await call(db, "POST", api + "/quotes", { quote_name: activity, activity, verticals: ["Health"] })).status).toBe(201);
  }
  expect((await call(db, "POST", api + "/sections", { section_name: "Used", activity: "Insurance", vertical: "Health", headline_text: "Q",
    content_json: { components: [{ type: "ContinueButton", question_id: "go" }] } })).status).toBe(201);
});
afterEach(() => { db.close(); });
const values = (html: string, select: string) => miniDocument(html).querySelector(select)!.querySelectorAll("option").map(option => option.getAttribute("value"));

it("the list for a picker leaves out what only funnels carry; the full list stays for everybody else", async () => {
  expect((await call(db, "GET", api + "/activities?without=funnels")).json).toEqual({ items: ["Insurance"] });
  expect((await call(db, "GET", api + "/activities")).json).toEqual({ items: ["Insurance", "Lone funnel", "Old slip"] });
});

it("New funnel offers the short list and a new one; the Funnels page still filters by every activity", async () => {
  expect(values(await page(db, "/admin/leadgen/quotes/new"), "#lg-q-activity")).toEqual(["", "Insurance", "__new__"]);
  expect(values(await page(db, "/admin/leadgen/quotes/new?inspector=1"), "#lg-q-activity"), "the older editor").toEqual(["", "Insurance", "Lone funnel", "Old slip", "__new__"]);
  const list = await page(db, "/admin/leadgen/quotes");
  for (const activity of ["Insurance", "Lone funnel", "Old slip"]) expect(list).toContain(activity);
});

it.each([["the full editor", QUOTE_EDITOR_SCRIPT_V2, "?without=funnels", ["Lone funnel", "Insurance", "+ New activity"]],
  ["the older editor", QUOTE_EDITOR_SCRIPT, "", ["Insurance", "Lone funnel", "Old slip", "+ New activity"]]] as const)(
  "the funnel's own chip in %s: its current activity by name, chosen, and nothing written", async (_, script, query, shown) => {
    const row = db.prepare("SELECT public_id FROM leadgen_quotes WHERE activity = 'Lone funnel'").get() as { public_id: string };
    const document = miniDocument(await page(db, `/admin/leadgen/quotes/${row.public_id}/edit?inspector=1`));
    const chip = document.querySelector("[data-quote-activity]")!, header = chip.parentNode!;
    Object.assign(header, { insertBefore(node: typeof chip) { return header.appendChild(node); } });
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      const reply = await call(db, init.method ?? "GET", url);
      return Response.json(reply.json, { status: reply.status });
    });
    const window = { location: { href: "", hash: "", search: "" }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame() {}, confirm: () => true };
    runInNewContext(script, { document, window, fetch, Event, DOMParser: class {}, setTimeout: () => 1 });
    chip.click();
    const select = document.getElementById("lg-quote-activity-select")!;
    await vi.waitFor(() => expect(select.querySelectorAll("option").map(option => option.textContent)).toEqual(shown));
    expect(select.value).toBe("Lone funnel");
    expect(fetch.mock.calls.map(([url]) => url)).toContain(api + "/activities" + query);
    expect(fetch.mock.calls.filter(([, init]) => (init?.method ?? "GET") !== "GET")).toEqual([]);
  });
