// T323, the browser cases W1 to W4 (order S0-0925): two windows of one browser on the same funnel, and an ordinary Save in one window.
// Every window is loaded, Look open, BEFORE anybody saves. What a window says is watched from its first press on, also between two checks.
// RUN (from api): npx vitest run --silent=false test/dyn-t323-19-press.test.ts -t "T323P-W1 "
import type { Page } from "playwright";
import { errorSays, leaveBySections, markSays, pressed, saveSays, type Case, type Said } from "./helpers/dyn-t323-press";
import { BESIDE, drawn, setting, type Funnel } from "./helpers/dyn-t323-screens";
import { leaving, watched } from "./helpers/dyn-t323-asked";
import type { Obj } from "./helpers/t02-nothing-lost";

const OTHER = "Changed in another window", HIDE = setting("header").choices[0]!, [ARROW, BACK_HIDE] = setting("back-button").choices as [any, any];
const NEXT_ROW = { counter_number: 7, keep_on_top: "none" };

/** Runs in every document of the window before the page's own script: each error in sight and each "Changed in another window" anywhere is told once per document. */
const WATCH = `(()=>{ if(window!==top) return; const told=new Set(); let due=0; setTimeout(()=>window.t323Told("@"),0);
  const scan=()=>{ due=0; if(!document.body) return; const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT); let n;
    while(n=w.nextNode()){ const e=n.parentElement, t=n.data.replace(/\\s+/g," ").trim(); if(!t||!e||/^(SCRIPT|STYLE|TEMPLATE|NOSCRIPT)$/.test(e.tagName)) continue;
      const other=/changed in another window/i.test(t); if(!other&&!e.closest('[role=alert],.alert-error')&&!/not saved|not confirmed|try again|could ?n.t |could not |failed|unavailable/i.test(t)) continue;
      const shown=e.checkVisibility({visibilityProperty:true})&&e.getBoundingClientRect().height>1; if(!shown&&!other) continue;
      const row=e.closest("[data-insp-control]"), s='"'+t+'" at '+(row?row.dataset.inspControl:e.id?"#"+e.id:e.tagName.toLowerCase()+"."+e.className)+(shown?"":" (not shown)");
      if(!told.has(s)){ told.add(s); window.t323Told(s); } } };
  const soon=()=>{ due||=setTimeout(scan,15); };
  new MutationObserver(soon).observe(document,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:["hidden","class","style","open"]});
  setInterval(scan,250); })()`;

/** One window: the Funnel's own hands on its own page, and what this page said since its first press. */
interface Win { f: Funnel; p: Page; name: string; first(): void; said(): string[]; /** Documents of this window the watch ran in. */ docs(): number }
async function windows(c: Case, f: Funnel, sections: string[]): Promise<Win[]> {
  const heard: { page: Page; s: string }[] = [], one = await c.kit.open(c.width, c.width === 390 ? 844 : 900), context = one.context(), all: Win[] = [], docs = new Map<Page, number>();
  await context.exposeBinding("t323Told", ({ page }, s: string) => { if (s === "@") docs.set(page, (docs.get(page) ?? 0) + 1); else heard.push({ page, s }); }); await context.addInitScript(WATCH);
  for (const [i, section] of sections.entries()) {
    const p = watched(i ? await context.newPage() : one), hands: Funnel = Object.assign(Object.create(Object.getPrototypeOf(f)), f, { editor: p }); let from = 0;
    await p.bringToFront(); await hands.open(section); await hands.settings();
    const mine = () => heard.filter(h => h.page === p).map(h => h.s);
    // What stands on the page before anybody pressed anything is no answer to a press.
    all.push({ f: hands, p, name: "AB"[i]!, docs: () => docs.get(p) ?? 0, first: () => { from = heard.length; }, said: () => { const still = new Set(heard.slice(0, from).filter(h => h.page === p).map(h => h.s)); return [...new Set(mine())].filter(s => !still.has(s)); } });
  }
  for (const w of all) { w.first(); const before = [...new Set(heard.filter(h => h.page === w.p).map(h => h.s))]; if (before.length) c.say.note(`window ${w.name}: errors in sight before the first press`, before.join(" + ")); }
  return all;
}
const rowOf = (f: Funnel, section: string): Obj => { const { section: _, ...rest } = f.screens().find(s => s.section === section) ?? {}; return rest; };
const lastOf = (f: Funnel) => f.q.sections[2]!;
const panel = async (w: Win) => ({ header: await w.f.says("header"), back: await w.f.says("back-button") });
/** Both the middle and the next screen hold something of their own that nobody here touches. */
async function own(c: Case): Promise<Funnel> {
  const f = await c.funnel({});
  await c.kit.send("PUT", `/dyn/l12/flow?quote_id=${f.q.id}`, { v: 1, screens: [{ section: f.middle, ...BESIDE }, { section: lastOf(f), ...NEXT_ROW }] });
  c.say.is("the store before", [BESIDE, NEXT_ROW], [rowOf(f, f.middle), rowOf(f, lastOf(f))]);
  return f;
}
/** Until Save has come to an end: grey again, or an error stands. */
async function ended(w: Win) { for (const end = Date.now() + 8000; Date.now() < end && (await saveSays(w.p)).on && !await errorSays(w.p);) await w.p.waitForTimeout(100); await w.p.waitForTimeout(500); }
async function save(w: Win): Promise<number[]> { await w.p.bringToFront(); const from = w.f.kit.sent.length; await w.f.save(); await ended(w); return flows(w.f, from); }
const flows = (f: Funnel, from: number) => f.kit.sent.slice(from).filter(s => /\/dyn\/l12\/flow/.test(s.path)).map(s => s.status);
/** The page as a stored Save leaves it: loaded again by itself, the panel closed. Opens Look again. */
async function shown(w: Win) { await w.p.bringToFront(); if (await w.f.row("header").count()) return; await w.p.locator("[data-outline-row=part]").filter({ visible: true }).first().waitFor(); await w.p.waitForTimeout(1200); await w.f.settings(); }
/** From before the press: resolves once the page has loaded itself again, false when it doesn't. */
const again = (w: Win) => w.p.waitForEvent("load", { timeout: 15_000 }).then(() => true, () => false);
/** Save, 'Save for all' where the page asks, and on: Look is open again as soon as the page has loaded itself. */
async function saveAndOn(w: Win): Promise<number[]> {
  const from = w.f.kit.sent.length, loaded = again(w); await w.f.save(); const got = flows(w.f, from);
  if (got.includes(200)) await loaded; await shown(w); return got;
}
/** Two presses on the spot where Save stands, 120 ms apart, whatever lies there by then; then 'Save for all' where the page asks. */
async function saveTwice(w: Win, say: Said): Promise<number[]> {
  const from = w.f.kit.sent.length, loaded = again(w), button = w.p.locator("#lg-section-save").filter({ visible: true }).first();
  // The choice before may have scrolled the page away from Save: a person goes back up to it first.
  await button.scrollIntoViewIfNeeded(); await w.p.waitForTimeout(400);
  const b = (await button.boundingBox())!, x = b.x + b.width / 2, y = b.y + b.height / 2;
  const lies = await button.evaluate((e: any, [x, y]: number[]) => { const D = e.ownerDocument, W = D.defaultView, top = D.elementFromPoint(x, y);
    return { inWindow: x! >= 0 && y! >= 0 && x! < W.innerWidth && y! < W.innerHeight, free: !!top && (top === e || e.contains(top)), top: top ? `${top.tagName.toLowerCase()}#${top.id}` : "nothing", window: `${W.innerWidth} x ${W.innerHeight}` }; }, [x, y]);
  say.note("the place of the two presses on Save", `x ${Math.round(x)}, y ${Math.round(y)} in a window of ${lies.window}, on top there: ${lies.top}`);
  say.is("Save is in the window and nothing lies over it", { inWindow: true, free: true }, { inWindow: lies.inWindow, free: lies.free });
  const hit = () => w.f.width === 390 ? w.p.touchscreen.tap(x, y) : w.p.mouse.click(x, y), all = w.p.locator("button").filter({ visible: true }).filter({ hasText: /^\s*Save for all\s*$/ }).first();
  await hit(); await w.p.waitForTimeout(120); await hit(); await w.p.waitForTimeout(400);
  const asks = await all.count().catch(() => 0); say.note("after two presses on Save the page asks 'Save for every funnel?'", asks ? "yes" : "no"); if (asks) await w.f.press(all);
  for (const end = Date.now() + 12_000; Date.now() < end && !flows(w.f, from).length;) await new Promise(r => setTimeout(r, 50));
  if (flows(w.f, from).includes(200)) await loaded; await shown(w); await ended(w); return flows(w.f, from);
}
async function reload(w: Win) { await w.p.bringToFront(); await leaving(w.p, () => w.p.reload()); await w.p.locator("[data-outline-row=part]").filter({ visible: true }).first().waitFor(); await w.p.waitForTimeout(1200); await w.f.settings(); }
/** Every place where the words stand: which row or element, and whether a person sees it without scrolling. */
const places = (p: Page): Promise<string[]> => p.evaluate(`(()=>{ const out=[], w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT); let n; while(n=w.nextNode()){ const e=n.parentElement; if(!/changed in another window/i.test(n.data)||/^(SCRIPT|STYLE|TEMPLATE)$/.test(e.tagName)) continue;
  const r=e.getBoundingClientRect(), row=e.closest("[data-insp-control]"), shown=e.checkVisibility({visibilityProperty:true})&&r.height>1, x=r.x+Math.min(r.width/2,40), y=r.y+Math.min(r.height/2,8), top=shown&&document.elementFromPoint(x,y);
  out.push((row?"the row "+row.dataset.inspControl:e.id?"#"+e.id:e.tagName)+": \\""+n.data.trim()+"\\" "+(!shown?"not shown":top&&(e.contains(top)||top.contains(e))?"in sight":"out of sight")+" (y "+Math.round(r.y)+" of "+innerHeight+")"); } return out; })()`);
const quiet = (say: Said, w: Win) => { say.note(`window ${w.name}: watched, times the page was loaded`, String(w.docs())); say.is(`window ${w.name}: another window or an error, at any moment since the first press`, [], w.said()); };
async function settled(say: Said, w: Win) {
  say.is(`window ${w.name}: the mark at the top at the end`, "", await markSays(w.p)); const s = await saveSays(w.p); say.is(`window ${w.name}: Save at the end`, "off", s.on ? "on" : "off");
}

pressed("W1", "two windows, different settings", async c => {
  const { say } = c, f = await own(c), [a, b] = await windows(c, f, [f.middle, f.middle]) as [Win, Win];
  await a.p.bringToFront(); await a.f.pick(say, "header", HIDE); say.is("A's Save", [200], await save(a));
  say.is("stored after A", { ...BESIDE, header: "hide" }, rowOf(f, f.middle));
  await b.p.bringToFront(); await b.f.pick(say, "back-button", ARROW); say.note("B's writes, by status", (await save(b)).join(", ") || "none");
  say.is("stored after B: both", { ...BESIDE, header: "hide", back_button: "arrow_only" }, rowOf(f, f.middle));
  say.is("stored, the next screen", NEXT_ROW, rowOf(f, lastOf(f)));
  await shown(b); say.is("B's panel after Save", { header: HIDE.name, back: ARROW.name }, await panel(b));
  quiet(say, a); quiet(say, b); await settled(say, a); await settled(say, b);
  await reload(b); say.is("B's panel after a reload", { header: HIDE.name, back: ARROW.name }, await panel(b));
  const v = await f.visit(); drawn(say, "the visitor, this screen", v.middle, { header: false, logo: false, back: "arrow" }); drawn(say, "the visitor, the next screen", v.last, { header: true, logo: true });
});

// Header offers Theme and Hide on this screen, nothing else: from one stored value two windows can't change it to two different ones.
// So Header is pressed as far as it goes (B presses its Theme again), and the clash itself is on Back button, which has three.
pressed("W2", "two windows, the same setting", async c => {
  const { say, width } = c, f = await own(c), [a, b] = await windows(c, f, [f.middle, f.middle]) as [Win, Win];
  say.note("Header offers", (await b.f.row("header").getByRole("button").filter({ visible: true }).allInnerTexts()).join(", "));
  await a.p.bringToFront(); await a.f.pick(say, "header", HIDE); await a.f.pick(say, "back-button", BACK_HIDE); say.is("A's Save", [200], await save(a));
  const A = { ...BESIDE, header: "hide", back_button: "hide" }; say.is("stored after A", A, rowOf(f, f.middle));
  await b.p.bringToFront(); await b.f.pick(say, "header", "Theme"); say.note("B pressed Header's Theme, which it already showed: Save is", (await saveSays(b.p)).on ? "on" : "off");
  await b.f.pick(say, "back-button", ARROW); say.note("B's writes, by status", (await save(b)).join(", ") || "none");
  say.is("stored after B's Save: A's values are kept", A, rowOf(f, f.middle)); say.is("stored, the next screen", NEXT_ROW, rowOf(f, lastOf(f)));
  const at = await places(b.p); say.note("where the words stand in B", at.join(" + ") || "nowhere"); say.note("the message on top in B", await errorSays(b.p) || "none");
  say.is("B reads at the field that it was changed in another window", "in sight at the row Back button", at.join(" + ") || "nowhere", at.some(s => s.startsWith("the row screen-settings/look/back-button") && s.includes('" in sight')));
  say.note("everything B said since its first press", b.said().join(" + ") || "nothing"); quiet(say, a);
  say.is("B's panel: its own choice still stands", ARROW.name, await b.f.says("back-button")); say.note("B's panel, Header", await b.f.says("header"));
  say.is("the mark at the top in B", "Unsaved changes", await markSays(b.p));
  say.note("B presses Save again without a reload, writes by status", (await save(b)).join(", ") || "none"); say.is("stored after the second press: A's values are kept", A, rowOf(f, f.middle));
  const left = await leaveBySections(b.p, width); say.is("leaving B asks", "asks", `${left.asks ? "asks" : "doesn't ask"}, ${left.by}: ${left.words}`, left.asks);
  if (!left.stayed) await b.f.open();
  await reload(b); say.is("B after the reload the words ask for: A's values", { header: HIDE.name, back: BACK_HIDE.name }, await panel(b));
  await b.f.pick(say, "back-button", ARROW); say.is("B chooses again, Save", [200], await save(b));
  say.is("stored: B's choice, A's Header", { ...A, back_button: "arrow_only" }, rowOf(f, f.middle)); say.is("the words are gone in B", [], await places(b.p)); await settled(say, b);
});

/** W3 and W4: Save, a second choice at once, Save, then Theme and two presses on Save. `between` = what happens elsewhere between the two Saves. */
async function ordinary(c: Case, f: Funnel, a: Win, between?: () => Promise<void>) {
  const { say } = c;
  await a.p.bringToFront(); await a.f.pick(say, "header", HIDE); say.is("the first Save", [200], await saveAndOn(a));
  if (between) { await between(); await a.p.bringToFront(); }
  await a.f.pick(say, "back-button", ARROW); say.is("the second Save", [200], await saveAndOn(a));
  say.is("stored after the second Save", { ...BESIDE, header: "hide", back_button: "arrow_only" }, rowOf(f, f.middle));
  say.is("the panel after the second Save", { header: HIDE.name, back: ARROW.name }, await panel(a));
  await a.f.pick(say, "header", "Theme"); say.note("Save pressed twice, writes by status", (await saveTwice(a, say)).join(", ") || "none");
  say.is("stored at the end", { ...BESIDE, back_button: "arrow_only" }, rowOf(f, f.middle)); say.is("the panel at the end", { header: "Theme", back: ARROW.name }, await panel(a));
  quiet(say, a); await settled(say, a);
}

pressed("W3", "one window, an ordinary Save", async c => {
  const f = await own(c), [a] = await windows(c, f, [f.middle]) as [Win];
  await ordinary(c, f, a); c.say.is("stored, the next screen", NEXT_ROW, rowOf(f, lastOf(f)));
  await reload(a); c.say.is("the panel after a reload", { header: "Theme", back: ARROW.name }, await panel(a));
});

pressed("W4", "an ordinary Save, another screen saved in between", async c => {
  const { say } = c, f = await own(c), [a, b] = await windows(c, f, [f.middle, lastOf(f)]) as [Win, Win];
  await ordinary(c, f, a, async () => { await b.p.bringToFront(); await b.f.pick(say, "header", HIDE); say.note("B, the next screen: writes by status", (await save(b)).join(", ") || "none"); say.is("stored after B, the next screen", { ...NEXT_ROW, header: "hide" }, rowOf(f, lastOf(f))); });
  say.is("stored at the end, the next screen", { ...NEXT_ROW, header: "hide" }, rowOf(f, lastOf(f))); await shown(b); say.is("B's panel, Header", HIDE.name, await b.f.says("header")); quiet(say, b); await settled(say, b);
});
