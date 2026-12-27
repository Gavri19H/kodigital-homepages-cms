// @ts-nocheck
// T215.2: a page of Preview that can't be drawn says one plain red line. Written from the order page; the seed and the way
// to Used screen are those of dyn-look-p07-topbar-preview.
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import { close, LINE, lines, overlay, shot, shown, stands, tell, THEMES, verdict, wall } from "./helpers/dyn-t215-rig";
import { EDITOR, openStage } from "./helpers/t39-stage";

const T = 90_000, LETTERS = "Lorem gateway words ".repeat(10), READ = q => q.method === "POST" && /\/(variants|versions)\/[^/]+\/(.*\/)?preview$/.test(q.only);
const LIST = q => q.method === "GET" && q.only.endsWith("/leadgen/themes");
let s, used, p, w;
beforeAll(async () => {
  s = await openStage({ seedOffers: false, runtimeAssets: true });
  const section = async (name) => String((await s.send("POST", "/sections", { section_name: name, activity: "Sample", vertical: "Sample", headline_text: name, subheadline_text: null, status: "active", continue_mode: "button",
    content_json: { components: [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } })).public_id);
  used = await section("Used screen"); await section("Lonely screen"); const other = await section("Blocked screen");
  const quote = await s.send("POST", "/quotes", { quote_name: "Harbour quote", funnel_name: "Harbour funnel", activity: "Sample", verticals: ["Sample"], status: "active" });
  await s.send("PUT", `/variants/${quote.funnels[0].variants[0].public_id}`, { pages: [used, other].map((section_id, i) => ({ name: ["One", "Two"][i], slots: [{ kind: "fixed", section_id }] })) });
}, 120_000);
afterEach(async () => { for (const r of w?.held ?? []) await r.abort().catch(() => {}); await p?.close(); }, 30_000);
afterAll(async () => { await s?.close(); }, 60_000);

const open = async (width) => {
  p = await s.open(width, 900); p.setDefaultTimeout(10_000); w = await wall(p);
  await p.goto(`${EDITOR}/admin/leadgen/sections/${used}/edit`);
  await p.locator("[data-studio-topbar]").getByText(/^used in 1 funnel$/i).first().waitFor({ state: "attached" }); await p.waitForTimeout(1200);
};
const press = async () => { w.log.length = 0; w.all.length = 0; w.refused.length = 0; await shown(p.locator("[data-studio-topbar] [data-preview-show]").or(p.locator("[data-studio-topbar]").getByRole("button", { name: /Preview$/ }))).first().click(); await overlay(p).waitFor(); };
const theme = () => shown(overlay(p).locator("select")).first().evaluate(e => e.selectedOptions[0]?.textContent.trim() ?? "");
/** One red line of these words, no page, nothing of the answer. */
const refused = async (bad, words, answer, name) => {
  for (let i = 0; i < 24 && !(await lines(p)).includes(words); i++) await p.waitForTimeout(250);
  await p.waitForTimeout(500); await shot(p, name); await tell(p, w, name);
  const said = await lines(p), n = said.filter(x => x === words).length, pages = await shown(overlay(p).locator("iframe")).count();
  if (n !== 1) bad.push(`"${words}" stands ${n} times; the overlay says ${JSON.stringify(said)}; asked ${JSON.stringify(w.log)}`);
  else { const c = await shown(overlay(p).getByText(words, { exact: true })).first().evaluate(e => getComputedStyle(e).color); if (c !== "rgb(192, 57, 43)") bad.push(`the line is ${c}, not the red #C0392B`); }
  if (said.filter(x => /could not|couldn.t|can.t|cannot|not loaded|failed/i.test(x)).length > 1) bad.push(`more than one line: ${JSON.stringify(said)}`);
  if (pages) bad.push(`${pages} pages still stand`);
  const leak = said.filter(x => /\b(404|503)\b|Lorem|planted|[{}]|JSON|Unexpected|error/i.test(x)); if (leak.length) bad.push(`words of the answer: ${JSON.stringify(leak)}`);
  if (!w.refused.length) bad.push(`nothing was refused; asked ${JSON.stringify(w.log)}`);
};
const fine = async (bad) => { await stands(p, "Used screen"); const said = await lines(p); if (said.some(x => /could not|couldn.t|can.t|cannot/i.test(x))) bad.push(`a line stands over good pages: ${JSON.stringify(said)}`); if (!/Harbour quote/.test(await theme())) bad.push(`Theme says ${await theme()}`); };

for (const width of [390, 1280]) describe(`${width}px`, () => {
  const planted = '{"error":"planted answer"}';
  const answers = { "404": () => ({ status: 404, body: planted }), "503": () => ({ status: 503, body: planted }), "200 letters": () => ({ status: 200, type: "text/plain", body: LETTERS }),
    "half its JSON": async q => { const res = await s.ask(q.path, { method: q.method, headers: q.headers, body: q.body }), t = await res.text(); if (!res.ok) throw new Error(`set-up: READ gave ${res.status}`); return { status: 200, body: t.slice(0, t.length >> 1) }; },
    "an empty 200": () => ({ status: 200, body: "" }) };
  for (const [name, answer] of Object.entries(answers)) it(`T215.2 row 1 READ answered with ${name}`, async () => {
    await open(width); const bad = [];
    w.rule = q => READ(q) ? answer(q) : null;
    await press(); await refused(bad, LINE, name, `refused-${name.replace(/ /g, "-")}-${width}`); await close(p);
    w.rule = null; await press(); await fine(bad); verdict(bad);
  }, T);

  it("T215.2 row 2 READ held, closed, opened again", async () => {
    await open(width); const bad = [];
    w.rule = q => READ(q) ? "hold" : null;
    await press(); for (let i = 0; i < 40 && !w.held.length; i++) await p.waitForTimeout(200);
    if (!w.held.length) throw new Error(`set-up: no READ came; asked ${JSON.stringify(w.log)}`);
    await close(p); w.rule = null; await press(); await fine(bad);
    for (const r of w.held.splice(0)) await r.fulfill({ status: 503, contentType: "application/json", body: planted }).catch(() => {});
    await p.waitForTimeout(1500); await fine(bad); await shot(p, `held-read-${width}`); verdict(bad);
  }, T);

  it("T215.2 row 2 the theme list of an earlier opening held, answered late", async () => {
    await open(width); const bad = [];
    w.rule = q => LIST(q) ? "hold" : null;
    await press(); await p.waitForTimeout(1200);
    if (!w.held.length) throw new Error(`set-up: no list was asked for; asked ${JSON.stringify(w.log)}`);
    await tell(p, w, `themes held ${width}`);
    await close(p); w.rule = null; await press(); await fine(bad);
    for (const r of w.held.splice(0)) await r.fulfill({ status: 503, contentType: "application/json", body: planted }).catch(() => {});
    await p.waitForTimeout(1500); await fine(bad); await shot(p, `held-themes-${width}`); verdict(bad);
  }, T);

  for (const [name, answer] of [["503", { status: 503, body: planted }], ["an empty 200", { status: 200, body: "" }]]) it(`T215.2 row 3 the theme list answered with ${name}`, async () => {
    await open(width); const bad = [];
    w.rule = q => LIST(q) ? answer : null;
    await press(); await refused(bad, THEMES, name, `themes-${name.replace(/ /g, "-")}-${width}`);
    if (await theme() !== "Unavailable") bad.push(`Theme says ${JSON.stringify(await theme())}, not Unavailable`);
    console.log(`T215 list refused: ${w.refused.join(" | ")}`);
    await close(p); verdict(bad);
  }, T);
});
