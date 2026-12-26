// By hand: one walk per task at 390 and 1280, with pictures. Never part of the final tests.
import { mkdirSync } from "node:fs";
import { it } from "vitest";
import { EDITOR, SECTIONS, button, editSection, field, go, next, openStage, press, put, seen, unfold, until, words, yesNo, type Obj, type Page, type Stage, type Tab } from "./helpers/t39-stage";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
const DIR = process.env.HAND_PICTURES ?? "/tmp/hand-pictures";
mkdirSync(DIR, { recursive: true });
const shot = (p: Page, name: string, full = false) => p.screenshot({ path: `${DIR}/t39-${name}.png`, fullPage: full });
async function step(p: Page, name: string, body: () => Promise<unknown>) {
  try { await body(); } catch (e) { console.log(`T39 hand | ${name} | stopped: ${String((e as Error).message).split("\n")[0]!.slice(0, 200)}`); }
  await p.waitForTimeout(500); await shot(p, name).catch(() => {});
  const wide = await p.evaluate(() => { const d = (globalThis as any).document.documentElement; return d.scrollWidth - d.clientWidth; }).catch(() => 0);
  if (wide > 1) console.log(`T39 hand | ${name} | the page is ${wide} px wider than the window`);
}
const eyes = async (p: Page, l: string) => p.locator(l).filter({ visible: true }).first().scrollIntoViewIfNeeded({ timeout: 2000 });
for (const w of [390, 1280]) {
  const at = (s: Stage) => s.open(w, w === 390 ? 844 : 900) as Promise<Tab>;
  it(`task 1 at ${w}`, async () => {
    const s = await openStage(), q = await s.funnel("Walk", await s.section("Welcome", [words("Good to see you."), next(1)]), [await s.section("Second", [words("The second page."), next(2)])]);
    s.link("one", q.id, "walk"); s.link("two", q.id, null); s.link("three", q.id, "walk", false);
    const p = await at(s), classic = `${q.edit}&inspector=1`;
    await step(p, `1-${w}-flow-new`, async () => { await go(p, q.edit); await until(p, button(p, "Make a test link"), () => press(p, "Flow")); await press(p, "Make a test link"); await p.waitForTimeout(900); await button(p, "Copy link").click(); await eyes(p, '[data-fo-sites]'); });
    await step(p, `1-${w}-classic-links`, async () => { await go(p, classic); await until(p, button(p, "Make a test link"), () => press(p, "Flow")); await put(p, "Remember progress", true); await put(p, "Keep progress for", "45"); await press(p, "Add a link"); await put(p, "Screen", "Welcome"); await put(p, "Who can open it", "Anyone"); await press(p, "Save flow settings"); await p.waitForTimeout(1200); await button(p, "Copy link").click(); await button(p, "Copy link").scrollIntoViewIfNeeded(); });
    await step(p, `1-${w}-classic-test`, async () => { await press(p, "Make a test link"); await p.waitForTimeout(900); await button(p, "Make a test link").scrollIntoViewIfNeeded(); });
    await step(p, `1-${w}-classic-unread`, async () => { s.hook.gate = x => { if (/l12\/flow/.test(x.path) && /leadgen_dyn_quote_settings/.test(x.sql)) throw new Error("D1_ERROR"); }; await go(p, classic); await until(p, button(p, "Save flow settings"), () => press(p, "Flow")); await p.getByText(/couldn't be read/).first().scrollIntoViewIfNeeded(); });
    await s.close();
  }, 240_000);
  it(`task 2 at ${w}`, async () => {
    const s = await openStage(); 
    await s.send("POST", "/offers", { offer_name: "Cover", provider: "Cover", activity: "Buyers", vertical: "finance", conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["pl-39"], calls_provider_api: true, bid_source: "response", cap_enabled: false });
    const R = { activity: "Readers" }, a = await s.section("Welcome", [words("Good to see you."), next(1)], R), b = await s.section("Second", [next(2)], R), wait = await s.section("Wait", [words("One moment, please."), next(3)], { ...R, display_mode: "popup" });
    const q = await s.funnel("Spring", a, [b], "Readers"); s.link("spring", q.id, null);
    await s.send("PUT", `/dyn/l7/settings?quote=${q.id}`, { rules: [{ id: "r1", popup: wait, trigger: { kind: "time_on_screen", seconds: 2 }, once: true }] });
    await s.send("POST", "/quotes", { quote_name: "Long ago", funnel_name: "Long ago", activity: "Old", verticals: ["finance"], status: "active" });
    const p = await at(s);
    await step(p, `2-${w}-usage`, async () => { await go(p, SECTIONS); const r = p.locator("tr").filter({ has: p.getByText("Wait", { exact: true }) }).last(); await until(p, button(p, "Usage"), () => button(r, "More actions for Wait").click()); await press(p, "Usage"); await p.waitForTimeout(700); await p.getByText("Pop-up of quote Spring").scrollIntoViewIfNeeded(); });
    await step(p, `2-${w}-new-funnel`, async () => { await go(p, `${EDITOR}/admin/leadgen/quotes/new`); await field(p, "Funnel name").fill("Summer"); await field(p, "Activity").selectOption("Buyers"); await p.getByLabel(/^Verticals \*/).selectOption("finance"); });
    await step(p, `2-${w}-settings`, async () => { await press(p, "Create funnel"); await p.waitForURL(/quotes\/[^/]+\/edit/); await p.waitForTimeout(900); const chip = p.locator("[data-quote-activity]:visible").first(); await until(p, chip, () => button(p, "Settings").click()); await until(p, p.locator("details[open] select:visible"), () => chip.click()); });
    await step(p, `2-${w}-board-activity`, async () => { await go(p, p.url()); await until(p, field(p, "Activity"), () => press(p, "Name and activity"), 8); await field(p, "Activity").focus(); console.log(`T39 hand | the Board's own Activity (Name and activity) offers ${JSON.stringify(await field(p, "Activity").evaluate((e: any) => [e.tagName, ...[...(e.options ?? e.list?.options ?? [])].map((o: any) => o.textContent.trim() || o.value)]))}`); });
    const v = await at(s);
    await step(v, `2-${w}-visitor`, async () => { await v.goto("https://spring.test/lg"); await v.getByText("One moment, please.").waitFor({ timeout: 6000 }); });
    await s.close();
  }, 240_000);
  it(`task 3 at ${w}`, async () => {
    const s = await openStage(); s.site("films"); s.library("films");
    const rule = (value: boolean) => ({ conditional: { when: "ready", op: "eq", value } }), bars = { ...defaultVisualProps("bars"), bars: { direction: "across", shares: false, items: [{ label: "Miles", value: { num: 10 } }] } } as Obj;
    const a = await s.section("Film", [{ type: "ImageBlock", question_id: "i_film", props: {} } as Obj, next(1)]);
    const b = await s.section("Ready", [yesNo("Ready?", "ready"), ...[1, 2].map(n => ({ type: "Visual", question_id: `c_bars${n}`, props: bars, ...rule(n === 1) })), ...[1, 2].map(n => ({ type: "Rating", question_id: `r_stars${n}`, props: { stars: 5, show: "stars" }, ...rule(n === 1) })), next(2)]);
    const q = await s.funnel("Films", a, [b]); s.link("films", q.id, null);
    const p = await at(s), pick = (row: string) => p.locator(`[data-outline-qid="${row}"] [data-outline-row]`).first().evaluate((e: any) => e.click());
    const video = '[data-insp-control="part-picture/content/video-and-moving-picture/video-file"]', show = p.locator('[data-insp-control="part-picture/content/show"]:visible');
    await step(p, `3-${w}-panel`, async () => { await go(p, editSection(a, q.id)); await until(p, show, () => pick("i_film"), 8); await put(p, "Show", "Video"); });
    await step(p, `3-${w}-library`, async () => { await unfold(p, video.slice(20, -2)); await press(p, "Choose video"); await press(p, "Upload and library"); await p.waitForTimeout(1200); await p.locator("[data-media-pick]").filter({ hasText: "blue" }).hover(); });
    await step(p, `3-${w}-picked`, async () => { await p.locator("[data-media-pick]").filter({ hasText: "blue" }).click(); await p.waitForTimeout(1500); });
    await step(p, `3-${w}-layers`, async () => { await go(p, editSection(b, q.id)); await pick("r_stars2"); await p.waitForTimeout(500); await p.locator('[data-insp-tab-btn="Show when"]:visible').first().click(); });
    await s.send("PATCH", `/sections/${a}`, { content_json: { components: [{ type: "ImageBlock", question_id: "i_film", props: { dyn: { media: { kind: "video", video: "blue-ball.webm" } } } }, next(1)] } });
    const v = await at(s);
    await step(v, `3-${w}-visitor`, async () => { await v.goto("https://films.test/lg"); await v.locator("video").first().waitFor(); await v.waitForTimeout(900); });
    await s.close();
  }, 240_000);
  it(`task 4 at ${w}`, async () => {
    const s = await openStage(), I = { activity: "Insurance" }, make = (n: string) => s.section(n, [yesNo(n, n.toLowerCase()), next(1)], I), door = await make("Door"), red = await make("Red"), blue = await make("Blue");
    const q = await s.funnel("Car & home", door, [red], "Insurance"); s.link("cars", q.id, null);
    const p = await at(s);
    await step(p, `4-${w}-settings`, async () => { await go(p, q.edit); await until(p, p.getByText("Rename funnel", { exact: true }).filter({ visible: true }), () => button(p, "Settings").click()); });
    await step(p, `4-${w}-rename`, async () => { await p.getByText("Rename funnel", { exact: true }).click(); await field(p, "Funnel name").fill("Boat"); await press(p, "Save name"); await p.waitForTimeout(900); });
    const test = await s.send("POST", `/funnels/${q.funnel}/experiments`, { name: "t" });
    await s.send("POST", `/experiments/${test.public_id}/start`);
    const b = String((await s.send("POST", `/variants/${q.variant}/fork`)).public_id);
    await s.pages(b, [blue]);
    await step(p, `4-${w}-ab-running`, async () => { await go(p, q.edit); await press(p, "A/B"); });
    await step(p, `4-${w}-ab-stopped`, async () => { await press(p, "Stop A/B test"); await p.waitForTimeout(1500); await press(p, "A/B").catch(() => {}); });
    for (const [n, id] of [["red", red], ["blue", blue]] as const) await step(p, `4-${w}-lock-${n}`, async () => { await go(p, editSection(id)); await until(p, p.locator('[data-insp-control$="/save-the-answer-as"] input:visible'), () => p.locator(`[data-outline-qid="q_${n}"] [data-outline-row]`).first().evaluate((e: any) => e.click()), 8); });
    if (w === 1280) { // not asked by the page: the shares of a stopped test are not equal
      const all = s.db.prepare("SELECT public_id FROM leadgen_funnel_variants WHERE funnel_id = ? ORDER BY id").all(s.rowId("leadgen_funnels", q.funnel)) as Obj[];
      const cols = (s.db.prepare("PRAGMA table_info(leadgen_funnel_variants)").all() as Obj[]).map(c => c.name as string).filter(c => /alloc|share|bp/.test(c));
      for (const [i, x] of all.entries()) s.db.prepare(`UPDATE leadgen_funnel_variants SET ${cols[0]} = ? WHERE public_id = ?`).run(i ? 7000 : 3000, x.public_id);
      const v = await at(s); await v.goto("https://cars.test/lg"); await v.getByText("Yes", { exact: true }).first().click(); await press(v, "Continue"); await v.waitForTimeout(1200);
      const use = async (id: string) => (await s.send("GET", `/sections/${id}/usage`)).live_funnels;
      console.log(`T39 hand | stopped at A 30 %, B 70 % (${cols}): the visitor sees ${JSON.stringify((await seen(v)).split("\n").filter(x => /^(Red|Blue)$/.test(x)))}, live funnels counted: Red ${await use(red)}, Blue ${await use(blue)}`);
    }
    await s.close();
  }, 240_000);
}
