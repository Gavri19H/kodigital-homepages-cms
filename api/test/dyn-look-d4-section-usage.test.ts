// R7-294 "List says pop-up of quote X": the Sections list called a pop-up that only a rule opens a "shared first page".
// The list page's own script runs against its own HTML; the usage it reads comes from the real admin routes.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it } from "vitest";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const API = "/api/admin/leadgen";
let db: SqliteDb, quote: Obj;

beforeEach(async () => {
  db = createDb();
  addSite(db, "popup-site", "Pop-ups", "health");
  quote = await made("/quotes", { quote_name: "Spring quiz", activity: "quote_funnel", verticals: ["life"] });
});
afterEach(() => db.close());

async function made(path: string, body: Obj): Promise<Obj> {
  const res = await call(db, "POST", API + path, body);
  expect(res.status, JSON.stringify(res.json).slice(0, 400)).toBe(201);
  return res.json as Obj;
}
const section = (name: string, display_mode?: "popup") => made("/sections", { section_name: name, headline_text: name,
  activity: "quote_funnel", vertical: "life", display_mode, content_json: { components: [{ type: "TwoButtonYesNo",
    question_id: "insured", question_key: "insured", internal_field: "insured", answer_type: "boolean" }] } });
const settings = (area: string, value: Obj) => db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, ?, ?)")
  .run(quote.id, area, JSON.stringify(value));
const place = (owner: "quote_id" | "variant_id", id: number, sectionId: number) =>
  db.prepare(`INSERT INTO leadgen_funnel_variant_sections (${owner}, section_id, position) VALUES (?, ?, 0)`).run(id, sectionId);

/** What a person reads after pressing Usage on that row. */
async function usage(row: Obj): Promise<string[]> {
  const html = await page(db, "/admin/leadgen/sections");
  const document = miniDocument(html);
  const script = [...html.matchAll(/<script\b[^>]*>([^]*?)<\/script>/g)].map(m => m[1]!).find(s => s.includes("data-section-usage-panel"))!;
  const fetch = async (url: string) => {
    const res = await call(db, "GET", url);
    return Response.json(res.json, { status: res.status });
  };
  runInNewContext(script, { document, window: { confirm: () => true, alert() {}, location: {} }, fetch, encodeURIComponent });
  document.querySelector(`[data-section-usage="${row.public_id}"]`)!.click();
  const panel = document.querySelector(`[data-section-usage-row="${row.public_id}"] [data-section-usage-panel]`)!;
  await expect.poll(() => panel.getAttribute("data-loaded")).toBe("true");
  return panel.querySelectorAll("p, li").map(el => el.textContent);
}

it("names a rule-only pop-up as the pop-up of its quote, and still refuses to delete it", async () => {
  const popup = await section("Wait a moment", "popup");
  settings("popups", { rules: [{ popup: popup.public_id }] });
  expect(await usage(popup)).toEqual(["Used by 1 quote(s) as a pop-up:", "Pop-up of quote Spring quiz"]);
  expect((await call(db, "DELETE", `${API}/sections/${popup.public_id}`)).status).toBe(409);
});

it("keeps a real shared first page and a funnel's own screen as they were", async () => {
  const shared = await section("Welcome"), own = await section("First question");
  place("quote_id", quote.id, shared.id);
  place("variant_id", quote.funnels[0].variants[0].id, own.id);
  expect(await usage(shared)).toEqual(["Used by 1 shared first page(s):", "Spring quiz › shared first page"]);
  expect((await usage(own))[0]).toBe("Used by 1 funnel variant(s):");
});

it("does not call a screen a pop-up because the quote's settings name it", async () => {
  const screen = await section("Your plan");
  settings("flow", { screens: [{ section: screen.public_id }] });
  expect(await usage(screen)).toEqual(["Used by 1 quote(s) in their settings:", "Settings of quote Spring quiz"]);
});
