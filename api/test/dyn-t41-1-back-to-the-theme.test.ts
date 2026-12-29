// T41.1 Back to the theme: a message's own look, the way back, the sentence after Reset, a pop-up rule without its editor.
// Written from the page tasks/T41-tester.md and from the screen alone, before any product code was opened.
// Readings: 'Message after an answer' of A is stored for the funnel (A has a funnel look of its own from the set-up);
// 'match B' = the same background, border, corners, place and movement; a write = a request that stores something.
import { afterAll, beforeAll, describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { button, option, useForFunnel } from "./helpers/t41-controls";
import { EDITOR, THEME, WIDTHS, chosen, editor, eyes, go, go_on, openPart, openStage, pick, run, save, stores, tab, tapNext, text, unfold, visitor, type Obj, type Page, type Stage } from "./helpers/t41-stage";
import { openPlace } from "./helpers/quote-tabs";

// T115 shortened two buttons: 'Use for whole funnel' reads 'Use for funnel', 'Reset to theme' reads 'Use theme'.
const T = 150_000, BOX = "part-choice/action/message-after-an-answer", GROUP = `[data-insp-group="${BOX}"]`;
const choice = { type: "ButtonAnswerGroup", question_id: "q_c", question_key: "c", internal_field: "c", answer_type: "enum", required: true,
  props: { label: "Choice", auto_advance: false, dyn: { after_answer: { then: "message_stay", messages: { Red: { text: "Thanks" }, Blue: { text: "Thanks" } } } } },
  choices: ["Red", "Blue"].map(l => ({ label: l, value: l, analytics_id: `c_${l.toLowerCase()}` })) } as Obj;
let s: Stage;
interface Place { id: string; funnel: string; sec: string; slug: string }

async function place(slug: string, theme: string): Promise<Place> {
  const first = await s.section(`Welcome ${slug}`, [text("w", "Welcome"), go_on("w_go")]);
  const sec = await s.section(`Choice ${slug}`, [choice, text("t_one", "Line one"), text("t_two", "Line two"), go_on()]);
  const f = await s.funnel(slug, first, [sec]);
  await s.send("PUT", `/funnels/${f.funnel}/theme`, { theme_json: { theme_id: theme } });
  s.link("one", f.id, slug);
  return { id: f.id, funnel: f.funnel, sec, slug };
}
/** What the message looks like once it stands, and how it came. */
interface Message { words: string; back: string; border: string; corners: number; place: string; pops: boolean; moves: string }
async function message(at: Place, width: number, answer = "Red"): Promise<Message> {
  const p = await visitor(s, at.slug, width);
  await tapNext(p);
  const red = p.getByRole("button", { name: answer }).or(p.getByRole("radio", { name: answer })).filter({ visible: true }).first();
  await red.waitFor(); await p.waitForTimeout(900);
  const seen = p.evaluate(() => new Promise<any>(done => {
    const g = globalThis as any, t0 = g.performance.now(), frames = new Set<string>(); let least = 9;
    const look = () => {
      const el = [...g.document.querySelectorAll("[data-l2-toast]")].find((e: any) => e.checkVisibility() && /\S/.test(e.innerText)) as any;
      if (el) { for (const a of el.getAnimations({ subtree: true })) frames.add(JSON.stringify([a.effect.getKeyframes().map((k: any) => [k.offset, k.transform, k.scale, k.opacity]), a.effect.getTiming().duration]));
        const r = el.getBoundingClientRect(); if (el.offsetWidth) least = Math.min(least, r.width / el.offsetWidth); }
      if (g.performance.now() - t0 < 2200) return g.requestAnimationFrame(look);
      if (!el) return done(null);
      const deep = [el, ...el.querySelectorAll("*")].find((e: any) => { const c = g.getComputedStyle(e); return c.backgroundColor !== "rgba(0, 0, 0, 0)" || c.borderTopWidth !== "0px"; }) ?? el;
      const c = g.getComputedStyle(deep), r = deep.getBoundingClientRect(), answers = [...g.document.querySelectorAll("button,[role=radio],label")].filter((e: any) => /^\s*(Red|Blue)\s*$/.test(e.innerText) && e.checkVisibility()).map((e: any) => e.getBoundingClientRect());
      const under = Math.max(...answers.map((b: any) => b.bottom));
      done({ words: el.innerText.replace(/\s+/g, " ").trim(), back: c.backgroundColor, border: `${c.borderTopStyle} ${c.borderTopWidth}`, corners: Math.min(parseFloat(c.borderTopLeftRadius) || 0, r.height / 2),
        place: r.top >= under - 1 && r.top - under < 60 ? "under the answers" : r.top < 120 ? "top" : g.innerHeight - r.bottom < 120 ? "bottom" : `at ${Math.round(r.top)}`, pops: least < 0.99, moves: [...frames].sort().join() });
    };
    look();
  }));
  await red.click();
  const m = await seen as Message | null;
  await p.context().close();
  if (!m) throw new Error("no message came");
  return m;
}
const light = (rgb: string) => { const [r, g, b, a = 1] = rgb.match(/[\d.]+/g)!.map(Number); return a > 0 && (r! + g! + b!) / 3 > 170; };
const words = (p: Page, sel = "body") => eyes(p, sel).innerText().then(t => t.replace(/\s+/g, " "));
/** The three settings as the Content box shows them. */
const three = async (p: Page) => { const out = []; for (const c of ["message-look", "corners", "where-it-shows"]) out.push(await chosen(p, `${BOX}/${c}`)); return out.join(" / "); };
const funnelToast = (at: Place) => JSON.parse(String((s.db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id=?").get(at.funnel) as Obj).theme_json)).dyn?.toast ?? null;
const themeToast = async (id: string) => (await s.send("GET", "/themes")).items.find((t: Obj) => t.id === id).dyn?.toast ?? null;

describe.skipIf(!hasSqlite)("T41.1", () => {
  beforeAll(async () => { s = await openStage(); }, 120_000);
  afterAll(async () => { await s?.close(); }, 60_000);

  describe.each(WIDTHS)("at %i", width => {
    let A: Place, B: Place, theme = "", ed: Awaited<ReturnType<typeof editor>>, own: Obj, asB: Message;
    const ROW1 = "Soft / Rounded / Under the answers", box = async () => { await pick(ed, "q_c"); await tab(ed, "Content"); await unfold(ed, `${BOX}/message-look`); };
    const follow = () => ed.locator(GROUP).getByRole("button", { name: "Follow the theme" }).filter({ visible: true }).first();
    beforeAll(async () => {
      theme = String((await s.send("POST", "/themes", { name: `Shared ${width}`, ...THEME, dyn: { toast: { corner: "pill", place: "top", style: "solid" } } })).item.id);
      A = await place(`a${width}`, theme); B = await place(`b${width}`, theme);
      ed = await editor(s, width);
      await openPart(ed, A.sec, A.id, "q_c", "part-answer-toast");
      await tab(ed, "Style");
      await option(ed, "part-answer-toast/style/look", "Outline"); await option(ed, "part-answer-toast/style/corners", "Square"); await option(ed, "part-answer-toast/style/position", "Bottom of the screen");
      await tab(ed, "Animation"); await option(ed, "part-answer-toast/animation/how-it-appears", "Pop");
      // T334 refuses picks that aren't saved, and asks before it stores: Save first, press, answer 'Use'.
      await save(ed); await openPart(ed, A.sec, A.id, "q_c", "part-answer-toast"); await tab(ed, "Style");
      await useForFunnel(ed);
      // The part saved its picks to get there; it gives them up again, so that A's message follows the funnel's look.
      await openPart(ed, A.sec, A.id, "q_c", "part-answer-toast"); await tab(ed, "Style"); await (await button(ed, "Use theme")).click(); await ed.waitForTimeout(700); await save(ed);
      console.log(`T41.1 set-up ${width}: ${JSON.stringify([ed.asked, funnelToast(A), stores(ed).map(x => [x.method, x.path, x.status])])}`);
      await openPart(ed, A.sec, A.id, "q_c"); // the edits of the toast that were not saved are gone with the load
      asB = await message(B, width);
    }, T);

    it("row 1", () => run(`1 row 1 at ${width}`, async c => {
      c.look(ed); await box();
      c.note(`before: ${await three(ed)}`);
      await option(ed, `${BOX}/message-look`, "Soft"); await option(ed, `${BOX}/corners`, "Rounded"); await option(ed, `${BOX}/where-it-shows`, "Under the answers");
      const sent = await save(ed); c.note(`saved by ${sent.map(x => `${x.method} ${x.path.replace(/lg\w_\w+/, "…")}`).join(", ")}`);
      await openPart(ed, A.sec, A.id, "q_c"); await box();
      c.is("after the reload", await three(ed), ROW1);
      own = funnelToast(A); c.note(`stored in A ${JSON.stringify(own)}`);
      c.is("the saved theme", await themeToast(theme), { corner: "pill", place: "top", style: "solid" });
      const other = await editor(s, width); await openPart(other, B.sec, B.id, "q_c"); await tab(other, "Content"); await unfold(other, `${BOX}/message-look`);
      c.is("B's box", await three(other), "Solid / Pill / Top of the screen"); await other.context().close();
      c.is("B's page", await message(B, width), asB); c.note(`B draws ${JSON.stringify({ ...asB, moves: undefined })}`);
    }), T);
    const drawsRow2 = async (c: Parameters<Parameters<typeof run>[1]>[0]) => {
      const m = await message(A, width); c.note(JSON.stringify({ ...m, moves: m.moves.slice(0, 160) }));
      c.is("words", m.words, "Thanks"); c.is("place", m.place, "under the answers"); c.ok("it pops in", m.pops, m.moves);
      c.ok("Soft: a light fill, not the solid one", light(m.back) && m.back !== asB.back, m.back); c.ok("rounded corners", m.corners >= 4 && m.corners < asB.corners, [m.corners, asB.corners]);
    };
    it("row 2", () => run(`1 row 2 at ${width}`, drawsRow2), T);
    it("row 3", () => run(`1 row 3 at ${width}`, async c => {
      c.look(ed); await box(); ed.sent.length = 0; ed.asked.length = 0; ed.cancel.next = true;
      await follow().click(); await ed.waitForTimeout(1200);
      const asked = ed.asked.join(" "); c.note(`asked: ${asked}`);
      for (const [what, re] of [["look", /look|style/i], ["corners", /corner/i], ["place", /place|position|where/i], ["motion", /motion|movement|appear|moves/i]] as const) c.ok(`names ${what}`, re.test(asked), asked);
      c.is("writes", stores(ed).map(x => x.path), []); c.is("A's store", funnelToast(A), own);
    }), T);
    it("row 4", () => run(`1 row 4 at ${width}`, async c => {
      c.look(ed); let reached = 0, free!: () => void; const gate = new Promise<void>(r => { free = r; });
      const at = (u: URL) => u.pathname.endsWith(`/funnels/${A.funnel}/theme`);
      await ed.route(at, async route => { if (route.request().method() !== "PUT") return route.fallback(); reached++; await gate; await route.fulfill({ status: 412, json: { error: "Changed elsewhere." } }); });
      await follow().click();
      for (let i = 0; i < 40 && !reached; i++) await ed.waitForTimeout(50);
      c.is("requests that wait", reached, 1); c.ok("the button is disabled while waiting", await follow().isDisabled());
      free(); await ed.waitForTimeout(1200); await ed.unroute(at);
      c.ok("'Changed elsewhere.' stands there", (await words(ed)).includes("Changed elsewhere."), await words(ed, GROUP));
      c.is("A's store", funnelToast(A), own); c.is("the box", await three(ed), ROW1); c.ok("the button can be pressed again", await follow().isEnabled());
      const m = await message(A, width); c.is("A's page", m.place, "under the answers");
    }), T);
    it("row 5", () => run(`1 row 5 at ${width}`, async c => {
      c.look(ed); ed.sent.length = 0; await follow().click(); await ed.waitForTimeout(1500);
      c.is("writes", stores(ed).map(x => [x.method, x.path.replace(A.funnel, "A"), x.status]), [["PUT", "/api/admin/leadgen/funnels/A/theme", 200]]);
      c.is("A's own settings", funnelToast(A), null); c.is("the saved theme", await themeToast(theme), { corner: "pill", place: "top", style: "solid" }); c.is("B's own settings", funnelToast(B), null);
      c.is("the choices", await three(ed), "Solid / Pill / Top of the screen");
      c.ok("Undo stands in the box", await ed.locator(GROUP).getByRole("button", { name: "Undo" }).filter({ visible: true }).count() === 1); c.note(`box says: ${(await words(ed, GROUP)).slice(-160)}`);
      c.is("A's message is B's", await message(A, width), asB); c.is("B's message", await message(B, width), asB);
    }), T);
    it("row 6, Undo", () => run(`1 row 6 Undo at ${width}`, async c => {
      c.look(ed); await ed.locator(GROUP).getByRole("button", { name: "Undo" }).filter({ visible: true }).first().click(); await ed.waitForTimeout(1500);
      c.is("A's store", funnelToast(A), own); c.is("the box", await three(ed), ROW1);
      await openPart(ed, A.sec, A.id, "q_c"); await box(); c.is("after the reload", await three(ed), ROW1);
      await drawsRow2(c);
    }), T);
    it("row 7, funnel look", () => run(`1 row 7 with the funnel's look at ${width}`, async c => {
      c.look(ed); const colour = eyes(ed, '[data-look-key="text.colour"] select[aria-label="Theme colour"]');
      await openPart(ed, A.sec, A.id, "t_two"); await tab(ed, "Style"); await (await button(ed, "Use for funnel")).scrollIntoViewIfNeeded(); await ed.waitForTimeout(1500); // it reads the funnel when a person gets to see it
      await colour.selectOption({ label: "Accent" }); await save(ed); await useForFunnel(ed); // T334: saved first, then asked c.note(`stored ${s.db.prepare("SELECT theme_json AS j FROM leadgen_funnels WHERE public_id=?").get(A.funnel)!.j}`.slice(0, 260));
      await openPart(ed, A.sec, A.id, "t_one"); await resets(ed, c, "Follows the whole funnel look now. Save to keep it.", "funnel");
    }), T);
    it("row 7, theme", () => run(`1 row 7 without at ${width}`, async c => {
      const p = await editor(s, width); c.look(p); await openPart(p, B.sec, B.id, "t_one"); await resets(p, c, "Follows the theme now. Save to keep it.", "theme"); await p.context().close();
    }), T);
    it("row 9", () => run(`1 row 9 at ${width}`, async c => {
      for (const [at, want] of [[A, "Follows the whole funnel look now. Save to keep it."], [B, "Follows the theme now. Save to keep it."]] as const) {
        const p = await editor(s, width); c.look(p); await openPart(p, at.sec, at.id, "q_c", "part-answer-toast"); await tab(p, "Style"); await option(p, "part-answer-toast/style/look", "Outline");
        await (await button(p, "Use theme")).click(); await p.waitForTimeout(700);
        const said = (await words(p)).match(/(Follows the|This part already)[^.]*\.( Save to keep it\.)?/)?.[0] ?? ""; c.is(at === A ? "in A" : "in B", said, want); await p.context().close();
      }
    }), T);
    it("row 6, the theme's corners", () => run(`1 row 6 theme square at ${width}`, async c => {
      await openPart(ed, A.sec, A.id, "q_c"); await box(); await follow().click(); await ed.waitForTimeout(1500); c.is("A's own settings", funnelToast(A), null);
      const p = await editor(s, width); c.look(p); await go(p, `${EDITOR}/admin/leadgen/themes?theme=${theme}`);
      await eyes(p, '[data-insp-screen="part-defaults"]').click(); await tab(p, "Short messages"); await option(p, "part-defaults/short-messages/corners", "Square"); const keep = eyes(p, "[data-insp-host-save]");
      // the press itself has a case of its own (at 390 the button lies under the page's own links); here only what is stored counts
      await keep.click({ timeout: 2000 }).catch(async () => { c.note("the theme's Save takes no press; pressed by key"); await keep.focus(); await p.keyboard.press("Enter"); }); await p.waitForTimeout(1500);
      c.is("the saved theme", (await themeToast(theme)).corner, "square"); await p.context().close();
      for (const at of [A, B]) { const m = await message(at, width); c.ok(`${at.slug} draws square corners`, m.corners <= 4, m.corners); c.note(`${at.slug}: ${m.corners} px`); await openPart(ed, at.sec, at.id, "q_c"); await box(); c.is(`${at.slug}'s box`, await chosen(ed, `${BOX}/corners`), "Square"); }
    }), T);
    // Open fault (390): the page's own links lie over the theme's Save.
    it("row 6, a thumb on the theme's Save", () => run(`1 row 6 the theme's Save under a thumb at ${width}`, async c => {
      const p = await editor(s, width); c.look(p); await p.setViewportSize({ width, height: 844 }); await go(p, `${EDITOR}/admin/leadgen/themes?theme=${theme}`);
      await eyes(p, '[data-insp-screen="part-defaults"]').click(); await tab(p, "Short messages"); await option(p, "part-defaults/short-messages/corners", "Rounded");
      await eyes(p, "[data-insp-host-save]").filter({ hasText: "1 change" }).waitFor(); await p.waitForTimeout(1500); // the bar is laid out anew when the button grows
      const free = await eyes(p, "[data-insp-host-save]").evaluate((e: any) => { // the best share of the button that can be reached, however the page is scrolled
        const g = e.ownerDocument.defaultView, d = e.ownerDocument; let best = 0, over = "";
        for (let y = 0; y <= Math.max(d.documentElement.scrollHeight, d.body.scrollHeight); y += 40) { g.scrollTo(0, y); d.body.scrollTop = y; const r = e.getBoundingClientRect(); let n = 0;
          for (let i = 1; i < 10; i++) for (let k = 1; k < 10; k++) { const t = d.elementFromPoint(r.x + r.width * i / 10, r.y + r.height * k / 10); if (t && e.contains(t)) n++; else over = t?.closest("a,nav,aside")?.textContent.trim().replace(/\s+/g, " ").slice(0, 30) ?? over; }
          best = Math.max(best, n / 81); if (Math.max(g.scrollY, d.body.scrollTop) < y) break; }
        return { best: Math.round(best * 100), over }; });
      c.note(JSON.stringify(free)); c.ok("Save can be pressed (per cent of it that is free, and what lies over it)", free.best >= 90, free); await p.context().close();
    }), T);
    it("row 10", () => run(`1 row 10 at ${width}`, async c => {
      await s.section(`Pop-up ${width}`, [text("x", "Wait"), go_on("x_go")], { display_mode: "popup" });
      const p = await editor(s, width); c.look(p);
      await p.addInitScript(() => { Object.defineProperty(globalThis, "lgRulesBuilder", { get: () => undefined, set() {}, configurable: false }); });
      await go(p, `${EDITOR}/admin/leadgen/quotes/${A.id}/edit?funnel=${A.funnel}`); await openPlace(p, "dyn-popups"); await p.waitForTimeout(700);
      await eyes(p, "[data-l7-add]").click(); await p.waitForTimeout(500);
      const kind = eyes(p, "select[name=kind]"); await tab(p, "When").catch(() => {});
      for (const [when, name] of [["A timer ends", "Set timer"], ["A condition becomes true", "Set condition"]] as const) {
        await kind.selectOption({ label: when }); await p.waitForTimeout(400);
        const b = p.getByRole("button", { name: new RegExp(`^${name}`) }).filter({ visible: true }).first(), all = await words(p);
        c.ok(`${name} stands there`, await b.count() === 1); c.ok(`${name} is disabled`, await b.isDisabled({ timeout: 2000 }).catch(() => false));
        c.ok(`${when}: says it could not load`, all.includes("This setting could not load. Reload the page to change it."), all.match(/[^.]*(could not load|vailable)[^.]*\.[^.]*\./)?.[0] ?? "nothing");
        c.ok("no update is promised", !/next update|Available after/i.test(all + await p.locator("[data-tab-panel],body").first().evaluate((e: any) => [...e.querySelectorAll("[title]")].filter((x: any) => x.checkVisibility()).map((x: any) => x.title).join(" "))));
      }
      await p.context().close();
    }), T);
  });
});

/** Rows 7 and 8: Muted text, Reset, what it says; Reset once more. */
async function resets(p: Page, c: Parameters<Parameters<typeof run>[1]>[0], want: string, source: "funnel" | "theme") {
  await tab(p, "Style"); await eyes(p, '[data-look-key="text.colour"] select[aria-label="Theme colour"]').selectOption({ label: "Muted text" }); await p.waitForTimeout(300);
  const reset = await button(p, "Use theme"), says = async () => (await words(p)).match(/(Follows the|This part already)[^.]*\.( Save to keep it\.)?/)?.[0] ?? "";
  // Pressed before the page has read its funnels it says "Reset. Save to keep it." first and names what it follows once they are there (m02.ts).
  await reset.click(); let said = ""; for (let i = 0; i < 50 && !said; i++) { await p.waitForTimeout(i ? 200 : 800); said = await says(); } c.is("row 7 says", said, want);
  await reset.click(); await p.waitForTimeout(800); const again = await says(); c.note(`again: ${again}`);
  c.ok("row 8: 'This part already follows'", again.startsWith("This part already follows"), again); c.ok("row 8: the same source", source === "funnel" ? /whole funnel/.test(again) : /theme/.test(again) && !/funnel/.test(again), again);
}
