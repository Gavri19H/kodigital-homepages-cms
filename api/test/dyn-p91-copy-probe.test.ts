// Throwaway probe (builder): the states of T91.1 at the admin's own routes, and once in the editor.
import { afterAll, beforeAll, expect, it } from "vitest";
import { API, EDITOR, openKit, type Obj } from "./helpers/t02-nothing-lost";
type Kit = Awaited<ReturnType<typeof openKit>>;
let kit: Kit, n = 0;
beforeAll(async () => { kit = await openKit({ seedOffers: false }); }, 60_000);
afterAll(async () => { await kit?.close(); }, 60_000);
const parts = (id: string) => ({ components: [{ type: "TextBlock", question_id: "t_" + id, props: { role: "body", text: id } }, { type: "ContinueButton", question_id: "c_" + id, props: { label: "Continue" } }] });
async function make({ twice = false, onlyA = false, k = kit } = {}) {
  n++;
  const section = async (name: string) => String((await k.send("POST", "/sections", { section_name: name + n, headline_text: name, activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button", content_json: parts(name.toLowerCase() + n) })).public_id);
  const roof = await section("Roof"), quote = await k.send("POST", "/quotes", { quote_name: "Q" + n, funnel_name: "A" + n, activity: "quote_funnel", verticals: ["life"], status: "active" });
  const funnels = [quote.funnels[0], await k.send("POST", `/quotes/${quote.public_id}/funnels`, { funnel_name: "B" + n })] as Obj[];
  const start: string[] = [], end: string[] = [];
  for (const [i, f] of funnels.entries()) {
    start.push(await section("Start" + i)); end.push(await section("End" + i));
    const list = [start[i]!, ...(i && onlyA ? [] : [roof]), ...(!i && twice ? [end[i]!, roof] : [end[i]!])];
    await k.send("PUT", `/variants/${f.variants[0].public_id}`, { pages: list.map((section_id, at) => ({ name: "P" + at, slots: [{ kind: "fixed", section_id }] })) });
    const { token } = await k.send("GET", `/dyn/looks-move/${f.public_id}/compare`);
    await k.send("POST", `/dyn/looks-move/${f.public_id}`, { token });
  }
  const id = Number((k.database.prepare("SELECT id FROM leadgen_quotes WHERE public_id=?").get(quote.public_id) as Obj).id);
  const flow = (v: unknown) => k.send("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, v);
  const progress = (v: unknown) => k.send("PUT", `/dyn/l6/progress?quote=${quote.public_id}`, v);
  const raw = (area: string) => (k.database.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=? AND area=?").get(id, area) as Obj | undefined)?.json as string | undefined;
  const write = (area: string, json: string) => k.database.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?,?,?) ON CONFLICT(quote_id, area) DO UPDATE SET json=excluded.json").run(id, area, json);
  const variant = String(funnels[0]!.variants[0].public_id);
  const copy = async (body: Obj = { for_variant: variant }) => { const r = await k.ask(`${API}/sections/${roof}/duplicate`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() as Obj }; };
  const placed = (v = 0) => (k.database.prepare("SELECT s.public_id FROM leadgen_funnel_variant_sections p JOIN leadgen_sections s ON s.id=p.section_id JOIN leadgen_funnel_variants v ON v.id=p.variant_id WHERE v.public_id=? ORDER BY p.position").all(funnels[v]!.variants[0].public_id) as Obj[]).map(r => r.public_id);
  const preset = async () => {
    await flow({ v: 1, screens: [{ section: roof, counter_number: 7, logo_align: "left", report_name: "Roof survey" }] });
    await progress({ counter: { place: "header", format: "step_words", total: 9, hide_on: [end[0]], bar_hide_on: [start[0], roof, end[0]] },
      sections: { hide_unmapped: false, hide_on: [roof], segments: [{ label: "One", screens: [start[0], roof] }, { label: "Two", screens: [end[0]] }] } });
  };
  return { id, quote, funnels, variant, roof, start, end, flow, progress, raw, write, copy, placed, preset };
}
const all = (o: unknown) => JSON.stringify(o);
it("basic: both, in lists beside the original, later saves still pass", async () => {
  const q = await make(); await q.preset(); const r = await q.copy(), to = r.body.public_id;
  expect(r.status, all(r.body)).toBe(201);
  expect(r.body.swapped).toEqual({ variant_public_id: q.variant, placements: 1, rules: 0 });
  expect([q.placed(0), q.placed(1)]).toEqual([[q.start[0], to, q.end[0]], [q.start[1], q.roof, q.end[1]]]);
  const own = { counter_number: 7, logo_align: "left", report_name: "Roof survey" };
  expect(JSON.parse(q.raw("flow")!).screens).toEqual([{ section: q.roof, ...own }, { section: to, ...own }]);
  const p = JSON.parse(q.raw("progress")!);
  expect([p.counter.hide_on, p.counter.bar_hide_on, p.sections.hide_on, p.sections.segments[0].screens]).toEqual([[q.end[0]], [q.start[0], q.roof, to, q.end[0]], [q.roof, to], [q.start[0], q.roof, to]]);
  expect(r.body.screen_settings_inherited).toBe(true);
  await q.flow({ ...JSON.parse(q.raw("flow")!), test_all: true }); await q.progress({ ...p, fill: { fills: "steps_passed" } });
});
it("no Flow or Progress yet: nothing made", async () => {
  const q = await make(), r = await q.copy();
  expect([r.status, q.raw("flow"), q.raw("progress"), "screen_settings_inherited" in r.body]).toEqual([201, undefined, undefined, false]);
});
it("several places in the version", async () => {
  const q = await make({ twice: true }); await q.preset(); const r = await q.copy(), to = r.body.public_id;
  expect([r.status, r.body.swapped?.placements, q.placed(0).filter(x => x === to).length]).toEqual([201, 2, 2]);
  expect(JSON.parse(q.raw("progress")!).counter.bar_hide_on).toEqual([q.start[0], q.roof, to, q.end[0]]);
});
it("the original leaves the quote: out of the lists, its row stays", async () => {
  const q = await make({ onlyA: true }); await q.preset(); const r = await q.copy(), to = r.body.public_id;
  expect(JSON.parse(q.raw("progress")!).counter.bar_hide_on).toEqual([q.start[0], to, q.end[0]]);
  expect(JSON.parse(q.raw("flow")!).screens.map((s: Obj) => s.section)).toEqual([q.roof, to]);
});
it("not in the lists: both rows keep their bytes", async () => {
  const q = await make(); await q.flow({ v: 1, screens: [{ section: q.end[1], report_name: "End" }] }); await q.progress({ counter: { hide_on: [q.end[1]] } });
  const before = [q.raw("flow"), q.raw("progress")], r = await q.copy();
  expect([r.status, q.raw("flow"), q.raw("progress"), "screen_settings_inherited" in r.body]).toEqual([201, ...before, false]);
});
it("another window saves between reading and replacing (Flow changed, Progress new)", async () => {
  const q = await make(); await q.flow({ v: 1, screens: [{ section: q.roof, counter_number: 7 }] });
  const db = kit.env.DB, batch = db.batch.bind(db); let calls = 0;
  db.batch = async (list: unknown[]) => {
    if (calls++ === 0) { q.write("flow", all({ v: 1, screens: [{ section: q.roof, counter_number: 8 }] })); q.write("progress", all({ counter: { hide_on: [q.roof] } })); }
    return batch(list);
  };
  try {
    const r = await q.copy(), to = r.body.public_id;
    expect([r.status, calls]).toEqual([201, 2]);
    expect(JSON.parse(q.raw("flow")!).screens).toEqual([{ section: q.roof, counter_number: 8 }, { section: to, counter_number: 8 }]);
    expect(JSON.parse(q.raw("progress")!).counter.hide_on).toEqual([q.roof, to]);
  } finally { db.batch = batch; }
});
it("two copies at once: one wins, settings once", async () => {
  // The test database takes one batch at a time, as D1 does.
  const q = await make(); await q.preset(); const db = kit.env.DB, batch = db.batch.bind(db); let line: Promise<unknown> = Promise.resolve();
  db.batch = (list: unknown[]) => { const run = line.then(() => batch(list)); line = run.catch(() => {}); return run; };
  const r = await Promise.all([q.copy(), q.copy()]); db.batch = batch;
  expect(r.map(x => x.status).sort()).toEqual([201, 409]);
  expect(JSON.parse(q.raw("flow")!).screens).toHaveLength(2);
});
it.each(["broken", "address", "quiz end", "stale screen", "too big"])("refused by a check (%s): the copy is made, the rows stay, the editor is not told they are stored", async kind => {
  const q = await make(); await q.preset();
  const row: Obj = { section: q.roof, counter_number: 7 };
  if (kind === "broken") q.write("progress", all({ counter: { hide_on: "x" } }));
  if (kind === "address") await q.flow({ v: 1, screens: [{ ...row, address: "roof" }] });
  if (kind === "quiz end") await q.flow({ v: 1, screens: [{ ...row, quiz_end: true }] });
  if (kind === "stale screen") q.write("progress", all({ counter: { hide_on: [], bar_hide_on: [q.roof, "lgs_gone"] } }));
  if (kind === "too big") q.write("flow", all({ v: 1, screens: [{ ...row, show_when: { match: "all", conditions: [{ when: "answer:x", op: "in", values: Array(50).fill("é".repeat(400)) }] } }] }));
  const before = [q.raw("flow"), q.raw("progress")], r = await q.copy();
  expect([r.status, "screen_settings_inherited" in r.body, q.raw("flow"), q.raw("progress")]).toEqual([201, false, ...before]);
});
it("an ordinary duplicate changes nothing", async () => {
  const q = await make(); await q.preset(); const before = [q.raw("flow"), q.raw("progress"), all(q.placed(0))], r = await q.copy({});
  expect([r.status, "swapped" in r.body, "screen_settings_inherited" in r.body, q.raw("flow"), q.raw("progress"), all(q.placed(0))]).toEqual([201, false, false, ...before]);
});
it("an older schema without the settings table", async () => {
  const q = await make(); const sql = (kit.database.prepare("SELECT sql FROM sqlite_master WHERE name='leadgen_dyn_quote_settings'").get() as Obj).sql;
  kit.database.exec("ALTER TABLE leadgen_dyn_quote_settings RENAME TO aside");
  try { const r = await q.copy(); expect(r.status, all(r.body)).toBe(201); expect(q.placed(0)[1]).toBe(r.body.public_id); }
  finally { kit.database.exec("DROP TABLE IF EXISTS leadgen_dyn_quote_settings; ALTER TABLE aside RENAME TO leadgen_dyn_quote_settings"); void sql; }
});
it.each(["held, pressed twice", "cut"])("editor: %s", async how => {
  const q = await make(); await q.preset(); kit.live({ id: q.quote.public_id });
  const page = await kit.open(1280, 1000), from = kit.sent.length; let release!: () => void, arrived!: () => void, posts = 0;
  const open = new Promise<void>(r => { release = r; }), came = new Promise<void>(r => { arrived = r; });
  await page.route("**/duplicate", async route => {
    posts++; const r = route.request(), res = await kit.ask(new URL(r.url()).pathname, { method: "POST", headers: r.headers(), body: r.postData() }), body = await res.text();
    arrived(); await open;
    return how === "cut" ? route.abort("connectionreset") : route.fulfill({ status: res.status, contentType: "application/json", body });
  });
  await page.goto(`${EDITOR}/admin/leadgen/sections/${q.roof}/edit?quote_id=${q.quote.public_id}&funnel=${q.funnels[0]!.public_id}`);
  await page.getByRole("button", { name: "Edit a copy" }).filter({ visible: true }).first().click();
  const choice = page.getByRole("button", { name: new RegExp("A" + n + " ·") }).filter({ visible: true }).first();
  if (await choice.waitFor({ timeout: 3000 }).then(() => true, () => false)) await choice.dblclick({ delay: 20 }).catch(() => {});
  await came; const to = q.placed(0)[1]!;
  const check = () => { const f = JSON.parse(q.raw("flow")!).screens, p = JSON.parse(q.raw("progress")!).counter.bar_hide_on; return [f.map((s: Obj) => [s.section, s.counter_number, s.logo_align, s.report_name]), p.includes(q.roof), p.includes(to)]; };
  const want = [[[q.roof, 7, "left", "Roof survey"], [to, 7, "left", "Roof survey"]], true, true];
  expect(to).not.toBe(q.roof); expect.soft(check(), "during the hold").toEqual(want);
  release();
  if (how !== "cut") await page.waitForURL("**/" + to + "/edit?**"); else await page.waitForTimeout(1500);
  expect(check(), "after").toEqual(want);
  expect([posts, kit.sent.slice(from).filter(s => /l12\/flow|l6\/progress/.test(s.path)).map(s => s.path)]).toEqual([1, []]);
  await page.context().close();
}, 60_000);
