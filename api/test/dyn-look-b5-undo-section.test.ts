// B5, P01-REG-SAVE1-UNDO-FORM and -UNDO-REPLY: a refused save puts an earlier section back. The section came back in another form (its old
// size setting as a look of its own), and with the undo's reply lost the result still named it as changed. Red on 70f2bc50.
import { afterEach, beforeEach, expect, it } from "vitest";
import type { LookChange } from "../src/public/leadgen/look/foundation";
import { saveLooks } from "../src/public/leadgen/look/save";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ADMIN, FUNNEL, routerFetch, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

let db: SqliteDb, send: typeof fetch;
beforeEach(() => { db = seed(); send = routerFetch(db); });
afterEach(() => { db.close(); });

const stored = (id: string) => (db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id) as { content_json: string }).content_json;
const url = (id: string) => "/api/admin/leadgen/sections/" + id;
const size = (targetId: string): LookChange => ({ scope: "part", targetId, part: { partType: "QuestionHeadline", partIndex: 0 },
  role: "headline", changes: { "text.size": 24 } } as LookChange);
async function page() {
  const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL) as { id: number; quote_id: number };
  const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?").get(funnel.id), visitor = await todayRenderer();
  return visitor.page(await visitor.resolve(env(db).DB, { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id },
    funnel as never, variant as never), null);
}
/** Save section a, have section b refused, and let `during` see or lose the undo of a. */
function save(during: (reply: Response) => Response = reply => reply, beforeUndo = () => {}) {
  let writes = 0;
  return saveLooks([size(SEC.a), size(SEC.b)], { scope: "part", admin: ADMIN, async fetch(input, init) {
    if (init?.method === "GET") return send(input, init);
    if (++writes === 2) { beforeUndo(); return new Response("{}", { status: 409 }); }
    const reply = await send(input, init);
    return writes === 3 ? during(reply) : reply;
  } });
}

it("the section comes back letter for letter, and the page as before", async () => {
  const was = stored(SEC.a), before = await page();
  expect(was).toContain('"title_appearance":{"size_px":30}');
  const result = await save();
  expect(result).toMatchObject({ ok: false, written: [], conflict: { url: url(SEC.b), status: 409, restored: 1 } });
  expect(stored(SEC.a)).toBe(was);
  // Every save counts the version up, and section_order_hash is made from it. Every other byte is the same.
  const version = /((?:content|mapping)[-_]version\W+|section_order_hash":")[0-9a-f]+/g;
  expect(before).toMatch(version);
  expect((await page()).replace(version, "$1")).toBe(before.replace(version, "$1"));
});

it("with the undo's reply lost, a section that is back isn't named as changed", async () => {
  const was = stored(SEC.a);
  const result = await save(() => { throw new TypeError("Connection lost after commit"); });
  expect(stored(SEC.a)).toBe(was);
  expect(result).toMatchObject({ written: [], conflict: { restored: 1 } });
});

it("with the undo's reply lost and the undo not stored, the section is named as changed", async () => {
  let writes = 0;
  const result = await saveLooks([size(SEC.a), size(SEC.b)], { scope: "part", admin: ADMIN, async fetch(input, init) {
    if (init?.method === "GET" || ++writes === 1) return send(input, init);
    if (writes === 2) return new Response("{}", { status: 409 });
    throw new TypeError("Connection lost before the undo arrived");
  } });
  expect(JSON.parse(stored(SEC.a)).components[0].look).toEqual({ headline: { "text.size": 24 } });
  expect(result).toMatchObject({ written: [{ url: url(SEC.a) }], conflict: { restored: 0 } });
});

it("an undo never writes over somebody else's newer save", async () => {
  const other = JSON.stringify({ components: [{ id: "sa1", question_id: "sa1", type: "QuestionHeadline", props: { text: "Typed by a colleague" } }] });
  const result = await save(undefined, () => { db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(other, SEC.a); });
  expect(stored(SEC.a)).toBe(other);
  expect(result.written.map(w => w.url)).toEqual([url(SEC.a)]);
});

it("the undo header alone, without the version it goes back from, saves as any other save", async () => {
  const content = JSON.parse(stored(SEC.c));
  content.components[0].props.dyn = { title_appearance: { size_px: 31 } };
  const reply = await send(ADMIN + url(SEC.c), { method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Undo": "1" },
    body: JSON.stringify({ content_json: content }) });
  expect(reply.status).toBe(200);
  expect(JSON.parse(stored(SEC.c)).components[0].look).toEqual({ headline: { "text.size": 31 } });
});

// Every old size of a part: each has a look of the same name, and the undo used to store that instead.
const OLD = { size: { height: "large", width: "l" }, corners: "rounded" };
it.each([
  ["a button's height and corners", { type: "ContinueButton", props: { label: "Continue" }, design_overrides: { size: { height: "large" }, corners: "rounded" } }, "button", { "size.min_height": 48, "box.corners.all": 3 }],
  ["an e-mail box's height, width and corners", { type: "EmailInputQuestion", internal_field: "mail", answer_type: "string", design_overrides: OLD }, "input", { "size.min_height": 48, "box.corners.all": 3 }],
  ["an answer list's height, width and corners", { type: "ButtonAnswerGroup", internal_field: "kind", answer_type: "enum", choices: [{ label: "One", value: "one", analytics_id: "one" }, { label: "Two", value: "two", analytics_id: "two" }], design_overrides: OLD }, "answer_card", { "size.min_height": 48, "box.corners.all": 3 }],
] as [string, Record<string, any>, string, Record<string, unknown>][])("%s come back in their own form, each beside a look stored before", async (_, part, role, changes) => {
  for (const look of [undefined, { [role]: { "text.weight": 700 } }]) {
    const node = { ...part, id: "sa1", question_id: "sa1", ...(look && { look }) };
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [node] }), SEC.a);
    const was = stored(SEC.a);
    let writes = 0, between = was;
    const change = { scope: "part", targetId: SEC.a, part: { partType: part.type, partIndex: 0 }, role, changes } as LookChange;
    const result = await saveLooks([change, size(SEC.b)], { scope: "part", admin: ADMIN, async fetch(input, init) {
      if (init?.method === "GET") return send(input, init);
      if (++writes === 2) { between = stored(SEC.a); return new Response("{}", { status: 409 }); }
      return send(input, init);
    } });
    expect(between, "the first save was stored: " + JSON.stringify(result)).not.toBe(was);
    expect(stored(SEC.a)).toBe(was);
    expect(result).toMatchObject({ written: [], conflict: { restored: 1 } });
  }
});

it("a second save of the same change after the undo stores it once", async () => {
  await save();
  const result = await saveLooks([size(SEC.a), size(SEC.b)], { scope: "part", admin: ADMIN, fetch: send });
  expect(result.ok, JSON.stringify(result)).toBe(true);
  expect([SEC.a, SEC.b].map(id => JSON.parse(stored(id)).components[0].look)).toEqual([{ headline: { "text.size": 24 } }, { headline: { "text.size": 24 } }]);
});
