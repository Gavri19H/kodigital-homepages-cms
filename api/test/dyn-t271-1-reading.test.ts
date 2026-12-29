// T271.1: Save on top sends everything typed on a lead offer, the reading of the reply too, and stores it once.
// Written blind, from the order. TOP = Save on top, SAVE = Save a new version, READ = Save the reading.
import type { Page } from "playwright";
import { afterEach, describe, it, vi } from "vitest";
import { noteBreak, picture, type Finding } from "./helpers/cms-design";
import { click, run, typeOver } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inWorld, look, notTheirs, notWhole, settle, T, WIDTHS, type Here, type Width } from "./helpers/dyn-t253";
import { pressAt, READ, reloadStay } from "./helpers/dyn-t267";
import { sentences, sentenceSays } from "./helpers/s0-t271-sentence";
import { AT_TOP, boxes, cityBox, KEY, lastOf, newer, openReply, questions, reloadAccept, SENTENCE, top, typed, wait, wire, type Wire } from "./helpers/dyn-t271";
import { fresh, old, PLANT, read, readTop, REMEMBER, RULES, toMiddle, UNDO } from "./helpers/dyn-t271-design";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
type Case = Parameters<Parameters<typeof run>[1]>[0];
const N = JSON.stringify, LOST = "[S0:LEAD-READING-LOST-ON-SAVE]", TWICE = "[S0:LEAD-SAVE-TOP-WHILE-VERSION]", ONE = (zip: string, key: string) => [{ zip, key, used: true }];
const PLACEMENT = '[aria-label="Placement label"]', STAYED = { asked: ["beforeunload"], gone: false }, ZIP = '[data-pb-field="label"]';
const sent = (wr: Wire) => wr.of("version").map(e => ({ zip: e.zip, status: e.status }));

// A POST may leave the reading out, the store then keeps the one it has: which reading was stored is read from the store alone.

/* ---------- the design: row 3 after its first press ---------- */
/** Old and booked in the rulings: the sentence's words and look, and at 390 the button it squeezes ("Sav / e", as at every refusal). */
const BOOKED = (width: Width) => (says: string) => /Map at least one|Could not save|canonical Carrier/.test(says) || width === 390 && /^(Look|Controls|Phone and computer) \|.*\bSav/.test(says) && !/ground in/.test(says);
/** One screen read twice: as it is scrolled, and from the top of the page. Each is compared with its own reading before the first press. */
interface Both { mid: Finding[]; head: Finding[] }
const both = async (p: Page): Promise<Both> => ({ mid: await read(p), head: await head(p) });
/** The page from its top. How far it reaches under the window is read without the sentence: a refusal line takes room and goes again (RULES, TESTER 15b). */
async function head(p: Page): Promise<Finding[]> {
  const all = await readTop(p), said = await sentences(p); if (!said.top.length && !said.reply.length) return all;
  await p.evaluate(`window.__t271hid = [...document.querySelectorAll("[data-t271]")].map(e => { const t = e.innerText.trim(); while (e.parentElement.innerText.trim() === t) e = e.parentElement; const was = e.getAttribute("style"); e.style.setProperty("display", "none", "important"); return [e, was]; })`);
  try { return [...all.filter(f => f.rule !== "Minimal"), ...(await readTop(p)).filter(f => f.rule === "Minimal")]; }
  finally { await p.evaluate(`window.__t271hid.forEach(([e, was]) => was === null ? e.removeAttribute("style") : e.setAttribute("style", was))`); await settle(p); }
}
/** The page's message in the corner goes by itself: noted, waited for, then the page is measured. */
async function quiet(c: Case, p: Page) { const all = p.locator("#toast-container > *").filter({ visible: true }); if (!await all.count()) return;
  c.note(`message in the corner: ${N(await all.allInnerTexts())}`); c.ok("the message in the corner still stands after 10 seconds", await wait(async () => !await all.count(), 10_000)); await settle(p); }
/** How far the page reaches under the window is judged from its top alone, without the sentence (head). */
function news(width: Width, before: Both, now: Partial<Both>, say?: string[]): string[] {
  const all = [...new Set([...fresh(before.mid, (now.mid ?? []).filter(f => !f.says.endsWith("under the window"))), ...fresh(before.head, now.head ?? [])])], booked = BOOKED(width); if (say) for (const s of all.filter(booked)) say.push(`BOOKED ${s.slice(0, 170)}`);
  return all.filter(s => !booked(s));
}
const rest = async (p: Page) => { await p.evaluate("document.activeElement?.blur?.()"); await p.mouse.move(2, 2); await settle(p); };
interface Before { sends: Both; reply: Both }
/** Here typed, the reading emptied, both screens measured, nothing pressed. */
async function ready(h: Here): Promise<Before> {
  await typed(h, "Here", ""); await openReply(h.p); await toMiddle(h.p, KEY); await rest(h.p); const reply = await both(h.p);
  await h.zip(); await toMiddle(h.p, ZIP); await rest(h.p); return { reply, sends: await both(h.p) };
}
const markOf = (p: Page, place: "top" | "reply") => p.locator(`[data-t271="${place}"]`).filter({ visible: true }).first();
/** The sentence at one place: how often, its words, its place, whole and uncovered as the page is scrolled now. */
async function hear(p: Page, place: "top" | "reply"): Promise<string[]> {
  const bad = await sentenceSays(p, place), it = markOf(p, place); if (!await it.count()) return bad;
  const cut = await notWhole(it); return cut ? [...bad, `the sentence isn't whole: ${cut}`] : bad;
}
/** Each rule broken in the loaded page; red is, as in the design row, only what is new after the first press. */
async function plants(c: Case, p: Page, width: Width, what: string, before: Both, say: string[]) {
  const clean = news(width, before, { head: await head(p) }, say); if (clean.length) c.note(`${what}: beside the plants, today's other words at a 400: ${N(clean)}`); await p.evaluate(REMEMBER);
  for (const rule of RULES) { let red: string | undefined; await p.evaluate(PLANT[rule]);
    try { red = news(width, before, { head: await head(p) }).find(s => s.startsWith(`${rule} | `) && !clean.includes(s)); } finally { await p.evaluate(UNDO); }
    say.push(`PLANT ${rule} | ${what} | ${(red ?? "NOT HEARD").slice(0, 170)}`); c.ok(`${what}: ${rule} broken isn't heard`, !!red); if (red) noteBreak(rule, `PLANTED on ${what}`, red.slice(rule.length + 3));
  }
  c.is(`${what}: all plants taken out`, news(width, before, { head: await head(p) }), clean);
}
/** The sentence itself spoiled three ways, at its place in the loaded page. */
async function spoil(c: Case, p: Page, place: "top" | "reply", what: string, say: string[]) {
  c.is(`${what}: the sentence, nothing planted`, await hear(p, place), []); if (!await markOf(p, place).count()) return;
  const ways: [string, string, string, RegExp][] = [
    ["One place", "the sentence twice", `{ const two = e.cloneNode(true); two.dataset.t267d = "x"; e.after(two); }`, /stands 2 times/],
    ["Clear", "the sentence covered", `{ const r = e.getBoundingClientRect(); document.body.insertAdjacentHTML("beforeend", '<div data-t267d="x" style="position:fixed;z-index:99999;background:#fff;left:' + r.left + 'px;top:' + r.top + 'px;width:' + r.width + 'px;height:' + r.height + 'px"></div>'); }`, /covered by/],
    ["Words", "one word more", `{ const s = document.createElement("span"); s.dataset.t267d = "x"; s.textContent = " planted"; e.append(s); }`, /its words|stands 0/]];
  for (const [rule, name, put, want] of ways) {
    const on = await markOf(p, place).elementHandle(); await on!.evaluate((e: any, code: string) => { new Function("e", code)(e); }, put);
    const red = (await hear(p, place)).find(s => want.test(s)); await p.evaluate(`document.querySelectorAll('[data-t267d="x"]').forEach(e => e.remove())`);
    say.push(`PLANT ${name} | ${what} | ${(red ?? "NOT HEARD").slice(0, 150)}`); c.ok(`${what}: ${name} isn't heard`, !!red); if (red) noteBreak(rule, `PLANTED on ${what}, ${name}`, red.slice(0, 200));
    c.is(`${what}: ${name} taken out`, await hear(p, place), []);
  }
}

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });
  const row = (name: string, body: (c: Case, say: string[]) => Promise<void>) => it(`T271.1 ${name} ${width}`, async () => {
    const say: string[] = []; try { await run(`T271.1 ${name} ${width}`, c => body(c, say)); } finally { if (say.length) console.log(say.map(s => `T271 ${s}`).join("\n")); } }, T);

  for (const way of ["a", "b"] as const) row(`row 1 (${way}) ${way === "a" ? "Here, result.b, TOP" : "result.b and a Placement label, TOP"} ${LOST}`, c => inWorld(width, async (w, h) => {
    const p = h.p, ask = questions(p), wr = await wire(p), last = lastOf(w), zip = way === "a" ? "Here" : "";
    await typed(h, way === "a" ? "Here" : null, "result.b");
    if (way === "b") { await click(p, '[data-insp-tab-btn="Partner"]'); const box = p.locator(PLACEMENT).filter({ visible: true }).first(); await typeOver(p, box, "x"); await box.blur(); c.is("set-up: the Placement label", await box.inputValue(), "x"); }
    c.note(await top(h, wr)); c.is("POSTs of a version", sent(wr), [{ zip, status: 201 }]); c.is("new versions", newer(w, last), ONE(zip, "result.b"));
    c.is("page loads", wr.loads(), 1); c.is("QUESTION", ask.seen, []); c.is("zip's Field label, Partner key", await boxes(h), [zip, "result.b"]);
    if (way === "b") { c.ok("the offer's request carries the Placement label", wr.of("offer").some(e => /"x"/.test(e.body)), wr.of("offer").length); await click(p, '[data-insp-tab-btn="Partner"]'); c.is("Placement label after the load", await p.locator(PLACEMENT).filter({ visible: true }).first().inputValue(), "x"); }
  }));

  row(`row 2 (c) TOP refused with 400, reload, STAY, TOP ${LOST}`, c => inWorld(width, async (w, h) => {
    const ask = questions(h.p), wr = await wire(h.p, { refuse: { status: 400, error: "Validation failed" } }), last = lastOf(w); await typed(h, "Here", "result.b");
    c.note(await top(h, wr)); c.is("first POST", sent(wr).map(e => e.status), [400]); c.is("new versions after the 400", newer(w, last), []);
    c.is("QUESTION at the refusal", ask.seen, []); c.is("boxes after the 400", await boxes(h), ["Here", "result.b"]);
    c.is("reload, STAY", await reloadStay(h.p, ask.seen), STAYED); c.is("boxes after STAY", await boxes(h), ["Here", "result.b"]);
    const asked = ask.seen.length; c.note(await top(h, wr)); c.is("second POST", sent(wr).slice(1), [{ zip: "Here", status: 201 }]);
    c.is("new versions", newer(w, last), ONE("Here", "result.b")); c.is("QUESTION at the second TOP", ask.seen.slice(asked), []);
  }));

  row(`row 2 (d) There stores first, 412, reload, STAY, reload, accept ${LOST}`, c => inWorld(width, async (w, h) => {
    const ask = questions(h.p), wr = await wire(h.p); await typed(h, "Here", "result.b"); const theirs = await w.there(), last = lastOf(w);
    c.note(await top(h, wr)); c.is("POSTs of a version", sent(wr).map(e => e.status), [412]); c.is("LINE", (await look(h.p)).count, 1); c.is("QUESTION at the refusal", ask.seen, []);
    c.is("boxes after the 412", await boxes(h), ["Here", "result.b"]); c.is("reload, STAY", await reloadStay(h.p, ask.seen), STAYED);
    c.is("boxes after STAY", await boxes(h), ["Here", "result.b"]); c.is("LINE after STAY", (await look(h.p)).count, 1);
    c.is("reload, accept", await reloadAccept(h.p, ask), { asked: ["beforeunload"], gone: true });
    c.is("boxes of the new page", await boxes(h), ["", "result.a"]); c.is("city's Field label", await cityBox(h, "There"), "There");
    c.is("the store is There's", [notTheirs(w.stored(), theirs), newer(w, last), newer(w, last - 1)], ["", [], ONE("", "result.a")]);
  }));

  row(`row 3 the reading emptied, TOP, then result.c, TOP ${LOST}`, c => inWorld(width, async (w, h) => {
    const p = h.p, ask = questions(p), wr = await wire(p), last = lastOf(w); await typed(h, "Here", "");
    c.note(await top(h, wr)); c.is("POSTs of a version, first press", sent(wr), []); c.is("new versions, first press", newer(w, last), []);
    c.is("at TOP", await sentenceSays(p, "top"), []); c.is("boxes after the first press", await boxes(h), ["Here", ""]);
    await openReply(p); c.is("in Reading the reply", await sentenceSays(p, "reply"), []); c.is("at TOP, seen from there", await sentenceSays(p, "top"), []);
    const posts = wr.of("version").length, from = lastOf(w); await typed(h, null, "result.c"); c.note(`second press: ${await top(h, wr)}`);
    c.is("POSTs, second press", sent(wr).slice(posts), [{ zip: "Here", status: 201 }]); c.is("new versions, second press", newer(w, from), ONE("Here", "result.c")); c.is("QUESTION", ask.seen, []);
  }));

  for (const way of ["e", "f"] as const) row(`row 4 (${way}) ${way === "e" ? "TOP held, SAVE" : "SAVE held, TOP"} ${TWICE}`, c => inWorld(width, async (w, h) => {
    const p = h.p, ask = questions(p), wr = await wire(p, { hold: way === "e" ? ["offer", "version"] : ["version"] }), last = lastOf(w); await typed(h, "Here", null);
    const pressTop = async () => { const it = p.locator("[data-insp-host-save]").filter({ visible: true }).first(); if (await it.isEnabled()) await it.click({ timeout: 5000 }); else c.note("TOP is off"); wr.story.push("TOP pressed"); };
    try {
      if (way === "e") {
        await pressTop(); c.ok("set-up: the offer's request came and waits", await wait(() => wr.held("offer") > 0, 6000));
        await pressAt(p, wr.story); if (!await wait(() => wr.held("version") > 0, 2500)) c.note("SAVE sent nothing while the offer waited");
        wr.letGo("offer"); c.ok("the offer is answered", await wait(() => !!wr.of("offer")[0]?.status, 6000)); await p.waitForTimeout(700);
      } else {
        await pressAt(p, wr.story); c.ok("set-up: SAVE's POST came and waits", await wait(() => wr.held("version") > 0, 6000));
        await pressTop(); if (!await wait(() => !!wr.of("offer")[0]?.status, 6000)) c.note("TOP's offer request never came or had no answer while SAVE's POST waited");
      }
      wr.letGo(); await wait(() => wr.loads() > 0 && wr.reqs.every(e => e.status > 0), 8000); await p.waitForTimeout(700); await wait(() => wr.reqs.every(e => e.status > 0), 6000);
    } finally { wr.letGo(); }
    c.note(wr.story.join(", ")); c.ok("held for too long", !wr.late()); c.is("POSTs of a version", sent(wr), [{ zip: "Here", status: 201 }]);
    c.is("new versions", newer(w, last), ONE("Here", "result.a")); c.is("QUESTION", ask.seen, []);
  }));

  row("row 3 design lead-offer-sends, lead-offer-reply [31.8]", (c, say) => inWorld(width, async (_w, h) => {
    const p = h.p, wr = await wire(p); questions(p); const before = await ready(h); for (const [name, b] of Object.entries(before) as [string, Both][]) old(say, `${name} ${width}`, [...b.mid, ...b.head]);
    c.note(await top(h, wr)); await h.zip(); await toMiddle(p, ZIP); await rest(p); await quiet(c, p); const mid = await read(p); let seen = await hear(p, "top");
    const away = seen.some(s => s.includes("whole")); if (away) { await readTop(p); seen = await hear(p, "top"); c.note("seen from the top of the page"); }
    c.is("the sentence at Save on top", seen, []); await picture(p, "lead-offer-sends");
    if (away) await toMiddle(p, ZIP); c.is("zip's Field label", [await h.kept(), await notWhole(h.label)], ["Here", ""]); if (away) await picture(p, "lead-offer-sends-here");
    c.is("lead-offer-sends: new after the press", news(width, before.sends, { mid, head: await head(p) }, say), []);
    const key = await openReply(p); await toMiddle(p, KEY); await rest(p); const reply = await both(p); await toMiddle(p, KEY); c.is("Partner key", [await key.inputValue(), await notWhole(key)], ["", ""]); await sentences(p); const it = markOf(p, "reply"); await toMiddle(p, await it.count() ? '[data-t271="reply"]' : KEY); await rest(p);
    c.is("the sentence in Reading the reply", await hear(p, "reply"), []); await picture(p, "lead-offer-reply");
    c.is("lead-offer-reply: new after the press", news(width, before.reply, reply, say), []);
  }));

  row("row 1 design lead-offer-sends-saved [31.8]", (c, say) => inWorld(width, async (_w, h) => {
    const p = h.p, wr = await wire(p); questions(p); await typed(h, "Here", "result.b"); await toMiddle(p, ZIP); await rest(p); const before = await both(p);
    c.note(await top(h, wr)); c.is("page loads", wr.loads(), 1); await h.zip(); await toMiddle(p, ZIP); await rest(p); c.is("zip's Field label", [await h.kept(), await notWhole(h.label)], ["Here", ""]); await picture(p, "lead-offer-sends-saved");
    c.is("new after the press", news(width, before, await both(p), say), []);
  }));

  // Where the page doesn't say the sentence yet, a refusal of today stands in: a 400 at Save on top, its words made the sentence; Save the reading's own: the readings above hear it, and hear each fault.
  for (const place of ["top", "reply"] as const) row(`row 3 planted faults, ${place === "top" ? "lead-offer-sends" : "lead-offer-reply"} [31.8]`, (c, say) => inWorld(width, async (_w, h) => {
    const p = h.p, wr = await wire(p, { refuse: { status: 400, error: "Validation failed" } }), what = `${place === "top" ? "lead-offer-sends" : "lead-offer-reply"} ${width}`; questions(p); const before = await ready(h); c.note(await top(h, wr));
    if (place === "reply") { await openReply(p); if (!(await sentences(p)).reply.length) { await p.locator(READ).filter({ visible: true }).first().click(); await wait(async () => (await sentences(p)).reply.length > 0, 5000); } await sentences(p); if (await markOf(p, "reply").count()) await toMiddle(p, '[data-t271="reply"]'); }
    else { await readTop(p); if ((await sentenceSays(p, "top")).length) c.note(`stand-in for ${await p.evaluate(`(() => { const e = [...document.querySelectorAll("body *")].find(e => e.checkVisibility() && !e.closest("#toast-container") && /^Could not save/.test(e.innerText?.trim() ?? "") && ![...e.children].some(k => /^Could not save/.test(k.innerText?.trim() ?? "")));
      if (!e) return "nothing: no refusal at Save on top"; const was = e.innerText; e.textContent = ${N(AT_TOP)}; return was; })()`)}`); }
    await rest(p); await quiet(c, p); await spoil(c, p, place, what, say); await plants(c, p, width, what, place === "top" ? before.sends : before.reply, say);
  }));
});
