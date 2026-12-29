// T343.3, After 3 and 4: New section, written from the page of the order, blind to the build.
import { afterAll, beforeAll, describe, it } from "vitest";
import { API, SECTIONS, button, editSection, go, next, openStage, put, run, seen, words, type Obj, type Page, type Stage, type Tab } from "./helpers/t39-stage";
import { picture } from "./helpers/cms-design";
import { answers, byName, deadLine, dot, line, log, look, notWhole, planted, reached, settle, stands, toTop, unlike, type Look } from "./helpers/dyn-t343b";
let s: Stage, old = "", now = () => Response.json({ error: "no" }, { status: 422 }); const T = 170_000;
const mine = (m: string, path: string) => m === "POST" && path === API + "/sections", NOT_SAVED = "Not saved. Try again.", UNSURE = "Save not confirmed. Try again.";
const name = (p: Page) => p.getByRole("textbox", { name: "Section name", exact: true }), title = (p: Page) => p.getByRole("textbox", { name: /^Title(?: Enter a title\.)?$/ }).filter({ visible: true }).first();
const save = (p: Page) => button(p, "Save"), rail = (p: Page) => p.getByRole("complementary").filter({ has: p.getByRole("tab", { name: "Layers", exact: true }) }).first();
const rows = (n: string) => s.db.prepare("SELECT * FROM leadgen_sections WHERE section_name = ? ORDER BY id").all(n) as Obj[];
const both = (what: string, body: (width: number, c: any) => Promise<void>) => { for (const width of [390, 1280]) it(`${what}, ${width}px`, () => run(`343.3 ${what} ${width}`, c => body(width, c)), T); };
const ready = async (p: Page) => { await save(p).waitFor(); await p.waitForTimeout(900); await settle(p); };
async function addButton(p: Page) { await button(p, "Add").click(); await settle(p); const part = rail(p).getByText("Button", { exact: true }).filter({ visible: true }).first();
  if (!await part.count()) { await rail(p).locator("summary").filter({ hasText: /^\s*Actions/, visible: true }).first().click(); await settle(p); } // at 390 this fold is closed
  await part.click(); await p.waitForTimeout(500); await button(p, "Layers").click(); await settle(p); }
const layers = async (p: Page) => (await rail(p).getByRole("listitem").allInnerTexts()).at(0)?.replace(/\s+/g, " ") ?? "";
const pickSection = async (p: Page) => { await rail(p).getByRole("button", { name: /^Section/ }).first().click(); await settle(p); };
/** All that New section asks for, and a Button. */
async function fill(p: Page, n: string) { await name(p).fill(n); await title(p).fill("Walk off the weight"); await put(p, "Activity", "Quote funnel"); await put(p, "Vertical", "finance"); await addButton(p); }
async function open(width: number, c: { look(p: Page): void }) { const p = await s.open(width, width === 390 ? 844 : 900); p.setDefaultTimeout(6000); c.look(p); const a = await answers(s, p, mine, () => now()), d = await deadLine(p, mine); await go(p, SECTIONS + "/new"); await ready(p); return { p, a, d }; }
const saved = async (p: Page, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end && !/lgs_/.test(p.url());) await p.waitForTimeout(50); return /lgs_\w+/.exec(p.url())?.[0] ?? ""; };

describe("T343.3 New section", () => {
  beforeAll(async () => { s = await openStage({ runtimeAssets: true, seedOffers: false, usVisitor: true, ordinaryBrowser: true });
    old = await s.section("Saved before", [words("Good to see you."), next(1)]); await s.section("Twin", [next(1)]); }, T);
  afterAll(async () => { await s.close(); });

  both("After 3, as a saved section", async (width, c) => {
    const p = await s.open(width, width === 390 ? 844 : 900); c.look(p); p.setDefaultTimeout(6000);
    const read = async (state: string) => { await pickSection(p); await toTop(name(p)); await p.mouse.move(0, 0); await settle(p); const out: Record<string, Look> = {}, put1 = async (n: string, l: any) => { if (await l.count() !== 1) throw new Error(`${n} stands ${await l.count()} times`); out[n] = await look(l); };
      await put1("‹", p.locator("a").filter({ hasText: /^\s*‹/, visible: true }).first()); await put1("the name", name(p)); await put1("the state", line(p, state).first());
      for (const n of ["Save", "Preview", "Layers", "Add", "Phone", "Desktop", "Content", "Timing", "Show when", "A screen"]) await put1(n, button(p, n)); await put1("Checks", button(p, /^Checks/));
      await put1("the Section row", rail(p).getByRole("button", { name: /^Section/ }).first()); await put1("the list of layers", rail(p)); await put1("the canvas", p.locator("iframe").filter({ visible: true }).first());
      await put1("the panel", p.getByRole("complementary", { name: "Component inspector" }).first()); await put1("the box of Activity", p.getByRole("combobox", { name: "Activity", exact: true }).filter({ visible: true }).first());
      for (const n of ["Content", "Timing", "Show when", "A screen"]) out[n]!.mid -= out["the panel"]!.y; return out; };
    await go(p, editSection(old)); await ready(p); const R = await read("Active"), usual = [...p.said];
    const compare = async () => { const N = await read("New"), bad: string[] = []; for (const [n, r] of Object.entries(R)) { const keys: (keyof Look)[] = n === "the state" ? ["mid", "high", "font", "family", "round"] : ["the canvas", "the list of layers", "the panel"].includes(n) ? ["x", "wide", "back", "edge", "round", "font"] : n === "the box of Activity" ? ["x", "wide", "high", "font", "color", "back", "edge", "round"] : n === "the name" || n === "Checks" ? ["mid", "high", "font", "family", "back", "round"] : ["x", "mid", "high", "font", "family", "color", "back", "edge", "round"]; bad.push(...unlike(n, N[n]!, r, keys)); }
      for (const n of ["Save", "Preview", "Layers", "Add", "Content"]) { await toTop(name(p)); await button(p, n).scrollIntoViewIfNeeded(); const w = await notWhole(button(p, n)); if (w) bad.push(`${n} isn't whole: ${w.slice(0, 140)}`); } return bad; };
    await go(p, SECTIONS); await (await byName(p, "+ New section")).click(); await ready(p); c.ok("the list's button opens the page of a new section", /\/sections\/new$/.test(new URL(p.url()).pathname), p.url());
    for (const b of await compare()) c.ok("by the list: " + b, false);
    await go(p, SECTIONS + "/new"); await ready(p); const bad = await compare(); for (const b of bad) c.ok("by its address: " + b, false);
    await toTop(name(p)); await picture(p, `t343-new-section-${width}`).catch(e => c.ok("picture: " + e.message, false));
    c.is("an error of the page that a saved section doesn't have", p.said.filter(x => !usual.includes(x)), []);
    await button(p, "Layers").evaluate((e: any) => { e.style.height = "44px"; }); c.is("plant", planted("343.3 After 3", "PLANTED a taller tab Layers", width, bad, await compare()), "");
  });

  both("After 4, saved and reloaded", async (width, c) => {
    const { p, a } = await open(width, c), n = `Meadow ${width}`;
    // what it asks for, one after the other
    await name(p).fill(n); c.is("the dot after a name", await dot(p, true), ""); await save(p).click({ timeout: 2500 }).catch(() => log("Save can't be pressed with a name alone")); await p.waitForTimeout(900);
    log(`ASKS ${width} sent ${JSON.stringify(a.asked.map(x => [x.status, x.body.slice(0, 200)]))} says ${(await seen(p)).split("\n").filter(w => /[.!]$|needs|Enter|Pick|Choose|missing/.test(w)).join(" | ").slice(0, 500)}`); c.is("a name alone: stored", rows(n).length, 0);
    await fill(p, n); const row = await layers(p); c.ok("Button stands in Layers", /Button/.test(row), row);
    a.asked.length = 0; await save(p).click(); const id = await saved(p); c.ok("Save opens the stored section at its own address", !!id && id === rows(n)[0]?.public_id, p.url()); const said = await stands(line(p, "Saved."), 2500); log(`SAVED. ${width}: ${said ? "not there" : "there"}`);
    c.is("no dot after Save", await dot(p, false), ""); c.is("sent", a.asked.length, 1);
    const check = async () => { await go(p, id ? editSection(id) : p.url()); await ready(p); const out: string[] = []; if (await name(p).inputValue() !== n) out.push("the name is " + await name(p).inputValue()); const l = await layers(p); if (!/Button/.test(l)) out.push("no Button in Layers"); await pickSection(p);
      const t = await title(p).evaluate((e: any) => e.value ?? e.textContent); if (t.trim() !== "Walk off the weight") out.push("the title is " + t); for (const [k, v] of [["Activity", "Quote funnel"], ["Vertical", "finance"]] as const) { const w = await p.getByRole("combobox", { name: k, exact: true }).filter({ visible: true }).first().evaluate((e: any) => e.selectedOptions[0]?.textContent.trim()); if (w !== v) out.push(`${k} is ${w}`); }
      if (await line(p, "New").count()) out.push("the state is still ‘New’"); const r = rows(n)[0]; if (r?.activity !== "quote_funnel") out.push("stored activity is " + r?.activity); if (!r || !/ContinueButton/.test(String(r.content_json))) out.push("no Button in the store"); return out; };
    await p.reload(); await ready(p); const bad = await check(); for (const b of bad) c.ok("after the reload: " + b, false);
    const r = rows(n)[0]; if (r) { const j = JSON.parse(r.content_json); j.components = j.components.filter((x: Obj) => x.type !== "ContinueButton"); s.db.prepare("UPDATE leadgen_sections SET content_json = ?, activity = 'other' WHERE id = ?").run(JSON.stringify(j), r.id); }
    c.is("plant", planted("343.3 After 4", "PLANTED the store loses the Button", width, bad, await check()), "");
  });

  for (const [part, ways] of [["Save refused", ["refused", "503", "dead"]], ["Save lost and twice", ["all", "lost", "twice"]]] as const) both("After 4, " + part, async (width, c) => {
    for (const way of ways as readonly string[]) {
      const n = `${way} ${width}`, say = (w: string) => `${way}: ${w}`, { p, a, d } = await open(width, c); await fill(p, n);
      const kept = async () => { const out: string[] = []; if (await name(p).inputValue() !== n) out.push("the name typed is gone"); if (!/Button/.test(await layers(p))) out.push("the Button is gone"); return out; };
      const count = () => rows(n).length === 1 ? [] : [`${rows(n).length} sections from one intention`];
      if (way === "twice") { a.way = "late"; await save(p).click(); await reached(p, a); await save(p).click({ force: true, timeout: 700 }).catch(() => {}); await p.waitForTimeout(200); a.release(); await saved(p); await p.waitForTimeout(400); const bad = count(); for (const b of bad) c.ok(say(b), false); c.is(say("sent"), a.asked.length, 1);
        await s.section(n, [next(1)]); c.is("plant", planted("343.3 second press", "PLANTED the second press stores too", width, bad, count()), ""); await p.context().close(); continue; }
      if (way === "refused" || way === "503") { a.way = "refused"; now = way === "503" ? () => new Response("upstream", { status: 503 }) : () => Response.json({ error: "sqlite says no" }, { status: 422 }); }
      if (way === "lost") a.way = "lost"; if (way === "dead") d.next = 1; if (way === "all") d.all = true;
      await save(p).click(); const want = way === "refused" ? NOT_SAVED : UNSURE, said = await stands(line(p, want), 4000); c.ok(say(`‘${want}’ doesn't stand there`), !said, (await seen(p)).split("\n").filter(w => /[.!]$/.test(w)).slice(0, 6));
      c.ok(say("a word of the server"), !/sqlite|upstream/.test(await seen(p))); const bad = await kept(); for (const b of bad) c.ok(say(b), false); c.is(say("the dot"), await dot(p, true), ""); c.is(say("stored after the first press"), rows(n).length, way === "lost" ? 1 : 0);
      if (way === "refused") { if (!said) await picture(p, `t343-new-section-refused-${width}`).catch(e => c.ok("picture: " + e.message, false)); await name(p).evaluate((e: any) => { e.value = ""; }); c.is("plant", planted("343.3 refused", "PLANTED the refusal empties the name", width, bad, await kept()), ""); await name(p).fill(n); }
      d.all = false; await save(p).click(); const id = await saved(p); await p.waitForTimeout(400); const c0 = count(); for (const b of c0) c.ok(say(b), false); c.ok(say("pressed again: the stored section isn't open"), !!id && rows(n).some(r => r.public_id === id), p.url()); c.is(say("pressed again: the dot"), await dot(p, false), "");
      if (way === "lost") { await s.section(n, [next(1)]); c.is("plant", planted("343.3 lost", "PLANTED the lost one is sent again", width, c0, count()), ""); }
      await p.context().close(); }
  });
});
