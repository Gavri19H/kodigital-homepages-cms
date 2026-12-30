// T323, a refused Save and the field the person is in, written from the order alone: 9E = the server refuses ONE field of the section, 9F = the person types on while the funnel's settings are refused.
// RUN (from api): npx vitest run --silent=false test/dyn-t323-21-press.test.ts -t "T323P-9E "; other names: 9F, 9PLANT (the ruler sees a field moved out of sight by hand).
import type { Page } from "playwright";
import { errorSays, markSays, pressed, refuseSaves, sectionRow, type Case, type Said } from "./helpers/dyn-t323-press";
import { OWN_SECTION } from "./helpers/dyn-t323-asked";
import { setting, type Funnel } from "./helpers/dyn-t323-screens";
import { until, vis } from "./helpers/dyn-t323-sheet";

const TITLE = "#lg-section-headline", NAME = "#lg-section-name", nap = (ms: number) => new Promise(r => setTimeout(r, ms));

/** The page's own eyes: is the element drawn, in the window, with nothing over it? */
const EYES = `const sight=e=>{ if(!e||!e.checkVisibility({visibilityProperty:true})) return "not there"; const r=[...e.getClientRects()].find(r=>r.width>0&&r.height>0); if(!r) return "not there";
  const x=r.left+Math.min(r.width/2,20), through=getComputedStyle(e).pointerEvents==="none", d=Math.min(3,r.height/4);
  return [r.top+d,r.top+r.height/2,r.bottom-d].every(y=>{ const at=document.elementFromPoint(x,y); return !!at&&(e.contains(at)||through&&at.contains(e)); })?"in sight":"out of sight"; };`;
const sightOf = (p: Page, css: string) => p.evaluate(`(()=>{ ${EYES} return sight([...document.querySelectorAll(${JSON.stringify(css)})].find(e=>e.checkVisibility())); })()`) as Promise<string>;
/** What scrolls around an element (at 390 the page scrolls in a box of its own, not in the document), and how far all of it is scrolled. */
const UP = `const up=e=>{ const a=[document.scrollingElement]; for(let x=e&&e.parentElement;x;x=x.parentElement) if(!a.includes(x)&&x.scrollHeight-x.clientHeight>1&&/auto|scroll|hidden/.test(getComputedStyle(x).overflowY)) a.push(x); return a; }, far=e=>Math.round(up(e).reduce((n,x)=>n+x.scrollTop,0));`;
/** How far the page is scrolled at this element, and at the refusal's line. */
const farAt = (p: Page, css: string) => p.evaluate(`(()=>{ ${UP} return { y:far(document.querySelector(${JSON.stringify(css)})), line:far(document.querySelector("#lg-section-error")) }; })()`) as Promise<{ y: number; line: number }>;
/** Where the refusal's line stands now, and whether it was out of the window when the page was scrolled to `y` (at the answer): an unrepaired page may have gone up to it since. null = it isn't shown. */
const LINE_AT = `(()=>{ ${EYES} ${UP} const e=[...document.querySelectorAll("#lg-section-error")].find(e=>e.checkVisibility()&&e.innerText.trim()); if(!e) return null; let stuck=false; for(let a=e;a;a=a.parentElement) if(/fixed|sticky/.test(getComputedStyle(a).position)) stuck=true;
  const r=e.getBoundingClientRect(); return { sight:sight(e), stuck, top:Math.round(r.top), bottom:Math.round(r.bottom), y:far(e), high:innerHeight }; })()`;
interface Line { sight: string; stuck: boolean; top: number; bottom: number; y: number; high: number }
const lineAt = (p: Page) => p.evaluate(LINE_AT) as Promise<Line | null>;
const wasOut = (l: Line | null, y: number) => !!l && (Math.abs(l.y - y) <= 60 ? l.sight === "out of sight" : !l.stuck && (l.bottom + l.y - y <= 0 || l.top + l.y - y >= l.high));
/** At 390 the case says something only where the page is scrolled and the refusal's line is out of sight at the answer: else no scroll is due. */
function room(say: Said, width: number, { y, line }: { y: number; line: number }, l: Line | null) {
  const saw = `scrolled ${y} at the answer; the line ${l ? `${wasOut(l, line) ? "out of sight" : "in sight"} then (now ${l.top} to ${l.bottom} at scroll ${l.y})` : "never shown"}`;
  if (width !== 390) return say.note("the scroll place and the refusal's line at the answer", saw);
  say.is("at the answer the page is scrolled: else no room", "over 0", String(y), y > 0); say.is("at the answer the refusal's line is out of sight", "out of sight", saw, wasOut(l, line));
}
/** Frame by frame, only what changed: how far everything is scrolled, where the field stands, the field and its red words in sight or not, the focus. */
const ruler = (css: string) => `(()=>{ if(window.__R) return; ${EYES} const R=window.__R={L:[]}, S=new Set([document.scrollingElement]); let last="";
  document.addEventListener("scroll",e=>S.add(e.target===document?document.scrollingElement:e.target),true);
  const loop=()=>{ const f=document.querySelector(${JSON.stringify(css)}), id=f&&f.getAttribute("aria-errormessage"), red=id&&document.getElementById(id), a=document.activeElement;
    const s={ y:Math.round([...S].reduce((n,e)=>n+e.scrollTop,0)), top:f&&f.checkVisibility()?Math.round(f.getBoundingClientRect().top):null, field:sight(f), red:red&&red.innerText.trim()?sight(red):"no words", words:red?red.innerText.trim():"", focus:!a||a===document.body?"nothing":a.id?"#"+a.id:a.tagName.toLowerCase() };
    const j=JSON.stringify(s); if(j!==last){ last=j; R.L.push({ t:Math.round(performance.now()), ...s }); } /* after the paint: what a person sees */ requestAnimationFrame(()=>setTimeout(loop)); }; loop(); })()`;
interface Step { t: number; y: number; top: number | null; field: string; red: string; words: string; focus: string }
const steps = (p: Page) => p.evaluate("window.__R.L") as Promise<Step[]>;
const now = (p: Page) => p.evaluate("performance.now()") as Promise<number>;
/** Nothing of all this changed for 1 s. */
const atRest = async (p: Page) => await until(() => p.evaluate("performance.now()-window.__R.L.at(-1).t") as Promise<number>, ms => ms > 1000, 9000) > 1000;
/** What held from a moment on: the state standing then counts too. */
const since = (L: Step[], t: number) => L.filter((s, i) => s.t >= t || (L[i + 1]?.t ?? Infinity) > t);
const path = (L: Step[], t: number) => L.map(s => `${Math.round(s.t - t)}:y${s.y} field ${s.top} ${s.field}, red ${s.red}, focus ${s.focus}`).slice(-7).join(" > ");

/** Field and red words from the moment the words are first in sight. */
function held(L: Step[]) {
  const i = L.findIndex(s => s.red === "in sight"), after = i < 0 ? [] : L.slice(i), end = L.at(-1)!;
  return { field: end.field, words: end.red, "left sight again": after.some(s => s.red !== "in sight" || s.field !== "in sight") };
}
const HELD = { field: "in sight", words: "in sight", "left sight again": false };

/** The section's own title box, opened from its OWN row in Layers where it isn't in sight yet (with the screen settings open the other rows are links to other pages: "Leave site?"); the section's name in the bar where that way is closed. */
async function textField(f: Funnel, say: Said): Promise<string> {
  const p = f.editor!, row = vis(p, OWN_SECTION).first(); let css = TITLE;
  if (!await vis(p, TITLE).count()) { await (f.width === 390 ? row.tap({ timeout: 4000 }) : row.click({ timeout: 4000 })).catch(() => {}); if (!await until(() => vis(p, TITLE).count(), n => n > 0, 5000)) css = NAME; }
  say.note("the text field", css === TITLE ? "the section's title" : "the section's name (the title could not be opened)"); return css;
}
/** Save as a person does, 'Save for all' when asked; back as soon as `done`. */
async function pressSave(f: Funnel, done: () => boolean | Promise<boolean>) {
  const p = f.editor!; await f.press(vis(p, "#lg-section-save").first());
  const all = vis(p, "button").filter({ hasText: /^\s*Save for all\s*$/ }).first(); let answered = false;
  await until(async () => { if (!answered && !await done() && await all.count().catch(() => 0)) answered = await f.press(all).then(() => true, () => false); return await done(); }, v => v, 14_000);
}

pressed("9E", "the server refuses one field of the section", async ({ kit, say, funnel }: Case) => {
  const f = await funnel(); await f.open(); const p = f.editor!, css = await textField(f, say); say.is("the title can be reached", TITLE, css); if (css !== TITLE) return;
  const stored = sectionRow(kit, f.middle), from = kit.sent.length;
  const mine = () => kit.sent.slice(from).filter(s => s.method !== "GET" && s.path.split("?")[0]!.endsWith(`/sections/${f.middle}`)).map(s => s.status);
  await f.press(p.locator(TITLE)); await p.keyboard.press("Control+A"); await p.keyboard.press("Backspace"); say.is("the title is empty", "", await p.locator(TITLE).inputValue());
  await p.evaluate(ruler(TITLE)); const t = await now(p);
  await pressSave(f, () => mine().length > 0);
  say.is("the server refused it, asked once", "one 4xx", mine().join(", ") || "no answer", mine().length === 1 && mine()[0]! >= 400 && mine()[0]! < 500);
  say.is("nothing is stored", stored, sectionRow(kit, f.middle));
  await until(() => steps(p), L => L.at(-1)!.red !== "no words", 5000); say.is("the page comes to rest", true, await atRest(p));
  const L = since(await steps(p), t), end = L.at(-1)!; say.note("how it went, ms after the press", path(L, t)); say.note("the red words", end.words || "none"); say.note("the line at the top", `${await errorSays(p) || "none"}, ${await sightOf(p, "#lg-section-error")}`);
  say.is("at rest: field and red words", HELD, held(L)); say.is("at rest: the cursor", TITLE, end.focus);
  await nap(2000); const all = since(await steps(p), t), later = all.at(-1)!;
  say.is("2 s later: field and red words", HELD, held(all)); say.is("2 s later: the cursor", TITLE, later.focus);
  say.is("2 s later: the page and the field stand where they stood", { scrolled: end.y, field: end.top }, { scrolled: later.y, field: later.top });
  await f.close();
});

pressed("9F", "typing on while the funnel's settings are refused", async ({ kit, say, funnel }: Case) => {
  const f = await funnel(); await f.open(); await f.settings(); await f.pick(say, "header", setting("header").choices[0]!); const p = f.editor!;
  const css = await textField(f, say); say.is("the title can be reached", TITLE, css); if (css !== TITLE) { await f.close(); return; }
  const box = p.locator(css), was = await box.inputValue(), from = kit.sent.length; refuseSaves(kit);
  let asked = false, stood = { y: NaN, line: NaN }; const flow = () => kit.sent.slice(from).filter(s => s.method !== "GET" && /\/dyn\/l12\/flow/.test(s.path)).map(s => s.status);
  await p.route(u => /\/dyn\/l12\/flow/.test(u.pathname), async r => { if (r.request().method() !== "GET") { asked = true; await nap(1500); stood = await farAt(p, css); } await r.fallback(); });
  await p.evaluate(ruler(css)); await pressSave(f, () => asked);
  await f.press(box); await p.keyboard.press("End"); const t = await now(p); await p.keyboard.type("ab", { delay: 60 });
  say.is("two letters are typed before the answer", "asked, no answer yet", `${asked ? "asked" : "not asked"}, ${flow().length ? "answered" : "no answer yet"}`);
  await until(async () => flow().length, n => n > 0, 6000); await until(() => errorSays(p), s => !!s, 3000); await nap(150); let line = await lineAt(p); await p.keyboard.type("c");
  const told = async (when: string) => say.note(when, `the refusal's words: ${await errorSays(p) || "none"}, ${await sightOf(p, "#lg-section-error")} | the mark: ${await markSays(p) || "none"}, ${await sightOf(p, "[data-studio-dirty-indicator]")}`);
  await told("while the cursor is in the field"); say.is("the page comes to rest", true, await atRest(p)); await nap(1000);
  const L = since(await steps(p), t), tops = L.map(s => s.top ?? NaN), ys = L.map(s => s.y); say.note("how it went, ms after the first letter", path(L, t));
  say.is("the funnel's settings: refused, written once", [400], flow());
  say.is("all three letters are in the field", `${was}abc`, await box.inputValue());
  say.is("the focus never leaves the field", [css], [...new Set(L.map(s => s.focus))]);
  // The field's place in the window is what a person sees. The scroll is told: a line that comes in above makes the browser scroll by its height, and nothing moves in sight.
  say.is("the page doesn't move under the typing: the field in the window, px", "at most 1", `field ${Math.max(...tops) - Math.min(...tops)} (scroll ${Math.max(...ys) - Math.min(...ys)})`, Math.max(...tops) - Math.min(...tops) <= 1);
  await p.keyboard.press("Tab"); await nap(300); await atRest(p); await told("after leaving the field"); line ??= await lineAt(p); room(say, f.width, stood, line); await f.close();
});

pressed("9PLANT", "the ruler sees a field moved out of sight by hand", async ({ say, funnel }: Case) => {
  const f = await funnel(); await f.open(); const p = f.editor!, css = await textField(f, say); await f.press(p.locator(css));
  // Red words by hand, tied to the field as the page ties its own.
  await p.evaluate(`(()=>{ const b=document.querySelector("${css}"), s=document.createElement("span"); s.id="words-by-hand"; s.textContent="Words by hand"; s.style.display="block"; b.insertAdjacentElement("afterend",s); b.setAttribute("aria-errormessage",s.id); s.scrollIntoView({block:"nearest"}); })()`);
  await p.evaluate(ruler(css)); await atRest(p); const before = (await steps(p)).at(-1)!; say.is("nothing planted", HELD, held([before]));
  await p.evaluate(`document.querySelector("${css}").parentElement.style.transform="translateY(-3000px)"`); await nap(300);
  const L = since(await steps(p), before.t), end = L.at(-1)!; say.is("planted: the field out of sight is caught", { field: "out of sight", words: "out of sight", "left sight again": true }, held(L));
  say.is("planted: its place has changed", true, Math.abs((end.top ?? 0) - (before.top ?? 0)) > 1000); await f.close();
});
