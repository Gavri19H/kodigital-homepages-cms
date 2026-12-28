// T39.1: a test link for each site and a read that fails. Written from the page alone (tasks/T39-tester.md), before product
// code was read. Readings: "the same test mark" = the same, not empty, words after the address; "a test visit" = the
// page's own field "Test visit" says yes and the mark goes to the server with it, an ordinary visit has neither; "beside" = in the smallest box that holds one address only;
// "a gap" = at least 4 pixels between the field's lower edge and the button's upper edge.
import { afterAll, beforeAll, describe, it } from "vitest";
import { EDITOR, button, field, go, next, openStage, press, put, run, seen, until, words, type Case, type Page, type Stage } from "./helpers/t39-stage";
import { openPlace } from "./helpers/quote-tabs";

let s: Stage, q: Awaited<ReturnType<Stage["funnel"]>>, start: string;
const T = 120_000, ONE = "https://one.test/lg/walk", TWO = "https://two.test/lg";
const classic = () => `${EDITOR}/admin/leadgen/quotes/${q.id}/edit?funnel=${q.funnel}&inspector=1`;
const SAVE = "Save flow settings", FAILED = /(could ?n.t|could not|can.t|cannot) (be )?(read|load)/i;
/** What the store holds of the Flow settings, as text. */
const flow = () => JSON.stringify(s.db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area LIKE '%flow%' ORDER BY area").all(s.rowId("leadgen_quotes", q.id)));

/** Every visible place that shows an address of one of the sites: the address, once per place. */
const links = (p: Page): Promise<string[]> => p.evaluate(() => {
  const out: string[] = [], d = (globalThis as any).document;
  for (const e of d.querySelectorAll("body *")) {
    if (/^(SCRIPT|STYLE|TEMPLATE|OPTION)$/.test(e.tagName) || !e.checkVisibility({ checkVisibilityCSS: true })) continue;
    const own = [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(""), text = `${own} ${/^(INPUT|TEXTAREA)$/.test(e.tagName) ? e.value : ""}`;
    out.push(...(text.match(/https?:\/\/(one|two|three)\.test[^\s"'<>]*/g) ?? []));
  }
  return out;
});
/** The box of one address: the largest that holds no other address of the page. */
async function boxOf(p: Page, url: string) {
  const mark = `m${Math.random().toString(36).slice(2)}`;
  await p.evaluate(([u, m]) => {
    const d = (globalThis as any).document, text = (e: any) => `${e.textContent} ${[e, ...e.querySelectorAll("input,textarea")].map((x: any) => x.value ?? "").join(" ")}`;
    const own = (e: any) => [...e.childNodes].some((n: any) => n.nodeType === 3 && n.data.includes(u)) || (e.value ?? "").includes?.(u);
    let e = [...d.querySelectorAll("body *")].find((x: any) => !/^(SCRIPT|STYLE|TEMPLATE)$/.test(x.tagName) && own(x) && x.checkVisibility());
    const all = (x: any) => new Set(text(x).match(/https?:\/\/(one|two|three)\.test[^\s"'<>]*/g) ?? []).size;
    while (e?.parentElement && all(e.parentElement) <= 1) e = e.parentElement;
    e?.setAttribute("data-t39", m);
  }, [url, mark] as const);
  return p.locator(`[data-t39="${mark}"]`);
}
/** The addresses that have a visible "Copied" beside them, and how many "Copied" stand beside none. */
async function copiedBeside(p: Page, urls: string[]) {
  const beside: string[] = [];
  for (const u of urls) if (/\bcopied\b/i.test(await seen(await boxOf(p, u)))) beside.push(new URL(u).hostname);
  return beside;
}
async function openFlow(p: Page, url: string, screenLinks = false) {
  await go(p, url);
  if (url.includes("inspector=1")) {
    await until(p, button(p, "Make a test link"), () => press(p, "Flow"));
    return;
  }
  // T120 opens Flow on Visits and links. Test links has its own toggle.
  const testLinks = p.locator('button[data-insp-screen="scr-test-links"]:visible');
  await until(p, testLinks, () => openPlace(p, "dyn-flow"));
  if (screenLinks) {
    const tab = p.locator('[data-insp-tab-btn="Links to a screen"]:visible');
    if (!await tab.isVisible()) await p.locator('[data-insp-screen="fn-visits"]:visible').click();
    await tab.click();
    await p.locator('[data-l12-part="links"]:visible').waitFor();
  } else {
    if (await testLinks.getAttribute("aria-pressed") !== "true") await testLinks.click();
    await button(p, "Make a test link").waitFor();
  }
}
async function makeLinks(p: Page) {
  await press(p, "Make a test link");
  for (let i = 0; i < 40 && !(await links(p)).some(l => l.includes("?")); i++) await p.waitForTimeout(150);
  await p.waitForTimeout(400);
  return links(p);
}
const copied = (p: Page) => p.evaluate(() => (globalThis as any).__copied as string[]);
const parts = (l: string) => { const u = new URL(l); return { where: u.origin + u.pathname, mark: u.search + u.hash }; };

function twoLinks(c: Case, got: string[]) {
  c.is("the addresses", got.map(l => parts(l).where).sort(), [ONE, TWO].sort());
  const marks = [...new Set(got.map(l => parts(l).mark))];
  c.ok("not one and the same test mark", marks.length === 1 && marks[0]!.length > 1, marks);
}

describe("T39.1: a test link for each site and a read that fails", () => {
  beforeAll(async () => {
    s = await openStage();
    q = await s.funnel("Walk", await s.section("Welcome", [words("Good to see you."), next(1)]), [await s.section("Second", [words("The second page."), next(2)])]);
    s.link("one", q.id, "walk"); s.link("two", q.id, null); s.link("three", q.id, "walk", false);
    const p = await s.open();
    await openFlow(p, classic());
    await put(p, "Remember progress", true);
    await put(p, "Keep progress for", "45");
    await press(p, "Add a link");
    await put(p, "Screen", "Welcome");
    await put(p, "Who can open it", "Anyone");
    await press(p, SAVE);
    await p.waitForTimeout(1500);
    start = flow();
    await p.context().close();
    if (!/45/.test(start)) throw new Error("set-up: the Flow settings were not stored: " + start);
  }, 180_000);
  afterAll(async () => { await s?.close(); });

  it("row 1: one link for each site that is on, none for the one that is off", () => run("1.1", async c => {
    const p = await s.open(); c.look(p);
    await openFlow(p, q.edit);
    const before = await links(p), got = (await makeLinks(p)).filter(l => !before.includes(l));
    c.note(`links ${got.join(" , ")}`);
    twoLinks(c, got);
    await p.context().close();
  }), T);

  for (const [n, where] of [[0, ONE], [1, TWO]] as const) it(`row 2: the link of ${where} opened`, () => run(`1.2 ${where}`, async c => {
    const p = await s.open(); c.look(p);
    await openFlow(p, q.edit);
    const l = (await makeLinks(p)).find(x => parts(x).where === where && parts(x).mark);
    c.ok("no link for it", !!l);
    const visit = async (url: string) => {
      const v = await s.open(390, 800); c.look(v);
      await v.goto(url);
      await v.getByText("Good to see you.").waitFor();
      c.is("the site", new URL(v.url()).origin + new URL(v.url()).pathname, where);
      await press(v, "Continue");
      await v.getByText("The second page.").waitFor();
      await v.waitForTimeout(1200);
      const token = v.sent.some(x => /"test":\s*"[\w-]+\.[\w-]+"/.test(x.body)), known = await v.evaluate(g => (globalThis as any)[g]?.["ready:test_visit"] ?? null, "__LG_DYN_READY__");
      await v.context().close();
      return { known, token };
    };
    const test = await visit(l!), plain = await visit(where);
    c.note(`site ${n}: the page's own "Test visit" and the mark sent to the server: ${JSON.stringify(test)}, ordinary visit ${JSON.stringify(plain)}`);
    c.is("the test link's visit", test, { known: true, token: true });
    c.ok("an ordinary visit counts as a test", plain.known !== true && !plain.token, plain);
    await p.context().close();
  }), T);

  for (const [i, where] of [ONE, TWO].entries()) it(`row 3: the copy button of ${where}`, () => run(`1.3 ${where}`, async c => {
    const p = await s.open(); c.look(p);
    await openFlow(p, q.edit);
    const got = (await makeLinks(p)).filter(l => parts(l).mark), mine = got.find(l => parts(l).where === where)!;
    const said = async () => (await seen(p)).split("\n").filter(w => /^copied( (one|two)\.test)?\W*$/i.test(w)); // T120: the word names its site
    c.is("'Copied' before the press", await said(), []);
    const controls = i ? await boxOf(p, mine) : p.locator('.lg-test-links [data-insp-control]:has([data-insp-action="test-link"])');
    await button(controls, "Copy link").click();
    await p.waitForTimeout(400);
    c.is("on the clipboard", await copied(p), [mine]);
    c.is("'Copied', times", (await said()).length, 1);
    c.is("'Copied' names this link's site", await said(), [`Copied ${new URL(mine).hostname}`]);
    c.note(`copied ${mine}`);
    await p.context().close();
  }), T);

  it("row 4: Classic Flow, the button pressed twice", () => run("1.4", async c => {
    const p = await s.open(); c.look(p);
    await openFlow(p, classic());
    const offer = await field(p, "Force a product offer").boundingBox(), make = await button(p, "Make a test link").boundingBox();
    const gap = Math.round(make!.y - (offer!.y + offer!.height));
    c.note(`gap ${gap} px`);
    c.ok("no gap between the offer choice and the button", gap >= 4, gap);
    const before = await links(p);
    await makeLinks(p);
    const got = (await makeLinks(p)).filter(l => !before.includes(l));
    c.note(`links ${got.join(" , ")}`);
    twoLinks(c, got);
    await p.context().close();
  }), T);

  for (const which of ["inspector", "classic"] as const) for (const refused of [0, 1]) it(`row 5: Links to a screen, ${which}, copy ${refused + 1} refused`, () => run(`1.5 ${which}, ${refused + 1} refused`, async c => {
    const p = await s.open(); c.look(p);
    await openFlow(p, which === "classic" ? classic() : q.edit, true);
    const urls = [...new Set(await links(p))];
    c.note(`links ${urls.join(" , ")}`);
    c.is("the addresses", urls.map(l => parts(l).where).sort(), [ONE, TWO].sort());
    const other = urls[1 - refused]!, no = urls[refused]!;
    for (const u of refused ? [other, no] : [no, other]) {
      if (u === no) await p.evaluate(() => { (globalThis as any).__refuse = 1; });
      await button(await boxOf(p, u), /^copy link$/i).click();
      await p.waitForTimeout(350);
      c.ok("'Copied' beside the refused one", !(await copiedBeside(p, [no])).length);
      if (u === other) c.is("'Copied' beside the successful one", await copiedBeside(p, [other]), [new URL(other).hostname]);
    }
    c.is("on the clipboard", await copied(p), [other]);
    await p.context().close();
  }), T);

  it("row 6: Classic Flow, Remember progress off and on", () => run("1.6", async c => {
    const p = await s.open(); c.look(p);
    await openFlow(p, classic());
    const days = field(p, "Keep progress for"), can = async () => await days.isVisible() && await days.isEditable();
    c.is("the days at first", [await days.inputValue(), await can()], ["45", true]);
    await put(p, "Remember progress", false);
    await p.waitForTimeout(300);
    c.is("editable when off", await can(), false);
    await put(p, "Remember progress", true);
    await p.waitForTimeout(300);
    c.is("switched on again", [await days.inputValue(), await can()], ["45", true]);
    await p.context().close();
  }), T);

  it("row 7: Classic Flow, the read held, then failed", () => run("1.7", async c => {
    const p = await s.open(); c.look(p);
    let fail!: () => void, held = 0;
    const gate = new Promise<void>((_, no) => { fail = () => no(new Error("D1_ERROR: storage is not reachable")); });
    gate.catch(() => {});
    s.hook.gate = x => { if (/^\s*select/i.test(x.sql) && /leadgen_dyn_quote_settings/.test(x.sql) && /flow/.test(x.sql + x.binds.join()) && /l12\/flow/.test(x.path)) { held++; return gate; } };
    try {
      await go(p, classic());
      const save = button(p, SAVE);
      await until(p, save, () => press(p, "Flow"));
      await p.waitForTimeout(800);
      c.ok("set-up: no read was held", held > 0);
      c.is("Save while the read is held: off", await save.isDisabled(), true);
      fail();
      await p.waitForTimeout(1500);
      const said = (await seen(p)).split("\n").filter(w => FAILED.test(w));
      c.note(`says ${JSON.stringify(said)}`);
      c.ok("no sentence that the settings couldn't be read and to reload", said.some(w => /reload/i.test(w) && /settings/i.test(w)), said);
      const days = field(p, "Keep progress for"); // Save is off anyway until something changes, so something is changed if that is possible
      if (await days.isEnabled()) { await days.fill("12"); await p.waitForTimeout(200); }
      c.is("Save after the failed read: off", await save.isDisabled(), true);
      await save.click({ force: true, timeout: 1500 }).catch(() => {});
      await p.waitForTimeout(600);
      c.is("writes", p.sent.filter(x => !/preview$/.test(x.path)).map(x => `${x.method} ${x.path}`), []); // drawing the preview stores nothing
      c.is("the store", flow(), start);
    } finally { s.hook.gate = null; fail(); }
    await p.context().close();
  }), T);

  it("row 8: the read inside the write fails", () => run("1.8", async c => {
    const p = await s.open(); c.look(p);
    await openFlow(p, classic());
    await put(p, "Keep progress for", "12");
    let failed = 0;
    s.hook.gate = x => { if (!failed && x.method !== "GET" && /l12\/flow/.test(x.path) && /^\s*select/i.test(x.sql) && /leadgen_dyn_quote_settings/.test(x.sql) && /flow/.test(x.sql + x.binds.join())) { failed++; throw new Error("D1_ERROR: storage is not reachable"); } };
    try {
      await press(p, SAVE);
      await p.waitForTimeout(2000);
      const said = (await seen(p)).split("\n").filter(w => FAILED.test(w));
      c.note(`failed reads ${failed}; sent ${p.sent.map(x => `${x.method} ${x.status}`)}; says ${JSON.stringify(said)}`);
      c.is("set-up: reads failed inside the write", failed, 1);
      c.ok("not the same sentence", said.some(w => /reload/i.test(w) && /settings/i.test(w)), said);
      c.is("the store", flow(), start);
    } finally { s.hook.gate = null; }
    await openFlow(p, classic());
    c.is("the days after a good reload", await field(p, "Keep progress for").inputValue(), "45");
    c.is("the Welcome links after a good reload", [...new Set((await links(p)).map(l => parts(l).where))].sort(), [ONE, TWO].sort());
    await p.context().close();
  }), T);
});
