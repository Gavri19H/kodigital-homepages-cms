// The one list of what opens a pop-up, and Delete asks before a pop-up goes.
import { afterEach, beforeEach, expect, it } from "vitest";
import { popupsOpenedBy } from "../src/admin/leadgen/dynamic/l7/settings-handlers";
import admin from "../src/admin/router";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const popup = "lgs_00000000000000000000000P0P", quote = "lgq_00000000000000000000000001";
type Part = { type: string; props?: object; children?: Part[] };
type Section = { parts?: Part[]; dyn?: object };

const button = (action: object): Section => ({ parts: [{ type: "ContinueButton", props: { dyn: { button_action: action } } }] });
const legal = (link: object): Section => ({ parts: [{ type: "LegalNote", props: { html: "See our terms", dyn: { legal: { links: [{ label: "terms", ...link }] } } } }] });
const opens: Record<string, Section> = {
  "A button": button({ do: "popup_open", popup }),
  "After a button applies a price list": button({ do: "price_list", list: "sale", then_popup: popup }),
  "Linked words": { parts: [{ type: "TextBlock", props: { text: "See our terms", dyn: { linked_words: { links: [{ words: "terms", popup }] } } } }] },
  "After an answer": { parts: [{ type: "TwoButtonYesNo", props: { dyn: { after_answer: { then: "popup", popup } } } }] },
  "A scratch card is revealed": { parts: [{ type: "Stack", props: { dyn: { scratch: { cover: "accent", popup } } }, children: [] }] },
  "Legal links": legal({ to: "popup", popup }),
  "At the end of the section": { dyn: { finish_then: { part: "ring", then: "popup", popup } } },
};
const stored = ({ parts = [], dyn }: Section) => ({ content_json: JSON.stringify({ components: parts }), dyn_json: dyn ? JSON.stringify(dyn) : null });

let db: SqliteDb;
beforeEach(() => {
  ensureDynamicRegistered();
  db = createDb();
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Harbour', 'quote_funnel', '[]')").run(quote);
  add(popup, "Scratch card", {}, "popup");
});
afterEach(() => { db.close(); });

function add(id: string, name: string, section: Section, mode: string | null = null) {
  const { content_json, dyn_json } = stored(section);
  db.prepare(`INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, dyn_json, display_mode)
    VALUES (?, ?, 'quote_funnel', 'life', '', ?, ?, ?)`).run(id, name, content_json, dyn_json, mode);
}
async function send(method: string, path: string, body?: object) {
  const { ctx, promises } = ctxCapture();
  const res = await admin.request("/api/admin/leadgen" + path, { method, headers: { "content-type": "application/json" }, body: body && JSON.stringify(body) }, env(db), ctx);
  await Promise.allSettled(promises);
  const row = db.prepare("SELECT status FROM leadgen_sections WHERE public_id = ?").get(popup) as { status: string } | undefined;
  return { status: res.status, error: (await res.json() as { error?: string }).error, popup: row?.status ?? "gone" };
}

for (const [opened_by, section] of Object.entries(opens)) {
  it(`${opened_by}: the list names it, and Delete keeps the pop-up in the words Remove uses`, async () => {
    expect.soft(popupsOpenedBy(stored(section))).toEqual([{ popup, opened_by }]);
    add("lgs_00000000000000000000000SCR", "Your day", section);
    const kept = { status: 409, error: '“Scratch card” stays. The section "Your day" opens it.', popup: "active" };
    expect.soft(await send("DELETE", "/sections/" + popup)).toEqual(kept);
    expect.soft(await send("POST", "/dyn/l7/new-popup/remove", { quote, popup })).toEqual(kept);
  });
}
it("finds an opener deep inside other parts", () => {
  const deep = { parts: [{ type: "Stack", children: [{ type: "CardPanel", children: opens["Legal links"]!.parts! }] }] };
  expect(popupsOpenedBy(stored(deep))).toEqual([{ popup, opened_by: "Legal links" }]);
});
it("leaves out what opens no stored pop-up", () => {
  for (const section of [button({ do: "continue" }), legal({ to: "text_popup", text: "Our terms" }), { dyn: { finish_then: { part: "ring", then: "next" } } }]) {
    expect(popupsOpenedBy(stored(section))).toEqual([]);
  }
  expect(popupsOpenedBy({ content_json: null, dyn_json: "broken" })).toEqual([]);
});
it("the funnel's pop-up page shows the end of a placed section", async () => {
  add("lgs_00000000000000000000000SCR", "Your day", opens["At the end of the section"]!);
  db.exec(`INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name) VALUES (1, 'lgf_00000000000000000000000001', 1, 'Main');
    INSERT INTO leadgen_funnel_variants (id, public_id, funnel_id) VALUES (1, 'lgv_00000000000000000000000001', 1);
    INSERT INTO leadgen_funnel_variant_sections (variant_id, section_id, position) SELECT 1, id, 0 FROM leadgen_sections WHERE section_name = 'Your day'`);
  const res = await admin.request("/api/admin/leadgen/dyn/l7/settings?quote=1", {}, env(db), ctxCapture().ctx);
  expect((await res.json() as { part_popups: object[] }).part_popups).toMatchObject([{ popup, opened_by: "At the end of the section", screen_name: "Your day", name: "Scratch card" }]);
});
it("Delete removes a pop-up nothing opens", async () => {
  expect(await send("DELETE", "/sections/" + popup)).toEqual({ status: 200, error: undefined, popup: "gone" });
});
