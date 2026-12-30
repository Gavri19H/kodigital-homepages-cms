// T323, a refused Save and the text the person is writing IN THE CANVAS, written from the order alone: 9G = the Save is answered with a 500, 1.5 s late, while a text of the canvas is open for writing.
// RUN (from api): npx vitest run --silent=false test/dyn-t323-22-press.test.ts -t "T323P-9G "; other name: 9GPLANT (the ruler sees the page scrolled by hand under the open text).
import type { Page } from "playwright";
import { errorSays, markSays, pressed, saveSays, type Case, type Said } from "./helpers/dyn-t323-press";
import { setting, type Funnel } from "./helpers/dyn-t323-screens";
import { until, vis } from "./helpers/dyn-t323-sheet";

const CANVAS = "iframe#lg-studio-canvas-frame,iframe[name=lg-studio-canvas-frame]", LINE = "#lg-section-error", nap = (ms: number) => new Promise(r => setTimeout(r, ms));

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
/** Frame by frame, only what changed: how far the outer page is scrolled, where the canvas stands in the window, the text, whether it is open for writing with the cursor in it. */
const ruler = (id: string) => `(()=>{ if(window.__R) return; ${UP} const R=window.__R={L:[]}; let last="";
  const loop=()=>{ const c=document.querySelector(${JSON.stringify(CANVAS)}), D=c&&c.contentDocument, e=D&&D.querySelector('[data-question-id="${id}"]'), o=e&&(e.matches('[contenteditable="true"]')?e:e.querySelector('[contenteditable="true"]'));
    const s={ y:far(c), top:c?Math.round(c.getBoundingClientRect().top*10)/10:null, inside:e?Math.round(e.getBoundingClientRect().top):null, text:e?e.textContent.replace(/\\s+/g," ").trim():"no text",
      writing:!o?"closed":document.activeElement===c&&D.activeElement===o?"open, cursor in it":"open, cursor elsewhere" };
    const j=JSON.stringify(s); if(j!==last){ last=j; R.L.push({ t:performance.now(), ...s }); } /* after the paint: what a person sees */ requestAnimationFrame(()=>setTimeout(loop)); }; loop(); })()`;
interface Step { t: number; y: number; top: number | null; inside: number | null; text: string; writing: string }
const steps = (p: Page) => p.evaluate("window.__R.L") as Promise<Step[]>;
const now = (p: Page) => p.evaluate("performance.now()") as Promise<number>;
/** What held between two moments: the state standing at the first one counts too. */
const between = (L: Step[], from: number, to = Infinity) => L.filter((s, i) => s.t <= to && (s.t >= from || (L[i + 1]?.t ?? Infinity) > from));
const path = (L: Step[], t: number) => L.map(s => `${Math.round(s.t - t)}:y${s.y} canvas ${s.top} text ${s.inside} '${s.text.slice(-6)}' ${s.writing}`).slice(-7).join(" > ");
const spread = (n: number[]) => n.length ? Math.round((Math.max(...n) - Math.min(...n)) * 10) / 10 : NaN;
/** How far the outer page moved in sight: the canvas' place in the window. The scroll is told: a line that comes in above makes the browser scroll by its height, and nothing moves in sight. */
function moved(L: Step[]) { const page = spread(L.map(s => s.y)), canvas = spread(L.map(s => s.top ?? NaN)); return { says: `canvas ${canvas} (scroll ${page})`, still: canvas <= 1 }; }

/** Save as a person does, 'Save for all' when asked; back as soon as `done`. */
async function pressSave(f: Funnel, done: () => boolean) {
  const p = f.editor!; await f.press(vis(p, "#lg-section-save").first());
  const all = vis(p, "button").filter({ hasText: /^\s*Save for all\s*$/ }).first(); let answered = false;
  await until(async () => { if (!answered && !done() && await all.count().catch(() => 0)) answered = await f.press(all).then(() => true, () => false); return done(); }, v => v, 14_000);
}
/** The section's own words in the canvas (its title where it has none). */
async function canvasText(p: Page) {
  const at = (id: string) => p.frameLocator(CANVAS).first().locator(`[data-question-id="${id}"]`).first(), id = await at("words").count() ? "words" : "title";
  return { id, text: at(id), was: ((await at(id).textContent()) ?? "").replace(/\s+/g, " ").trim() };
}
/** Double-clicks the text with a real mouse, as a person does: the question of the Save is gone, the text is scrolled high up in the window (so the page's top is out of it at 390), nothing lies over it. Says where. */
async function doubleClick(p: Page, text: ReturnType<Page["locator"]>): Promise<string> {
  let said = "the text has no place";
  for (const end = Date.now() + 1100; Date.now() < end; await nap(40)) for (const want of [120, 200, 280]) {
    const b = await text.boundingBox(); if (!b) break;
    // Up and down with whatever scrolls around the canvas; at 1280 a text in sight stays where it is.
    if (p.viewportSize()!.width === 390 || b.y < 60 || b.y + b.height > p.viewportSize()!.height - 20) await p.evaluate(`(()=>{ ${UP} let by=${b.y - want}; for(const x of up(document.querySelector(${JSON.stringify(CANVAS)}))){ if(x!==document.scrollingElement&&getComputedStyle(x).overflowY==="hidden") continue; const y=x.scrollTop; x.scrollBy({top:by,behavior:"instant"}); by-=x.scrollTop-y; if(Math.abs(by)<1) break; } })()`);
    const n = await text.boundingBox(); if (!n) break;
    const x = n.x + n.width / 2, y = n.y + n.height / 2;
    const over = await p.evaluate(`(()=>{ const e=document.elementFromPoint(${x},${y}); return !e?"outside the window":e.matches(${JSON.stringify(CANVAS)})?"":"under "+e.tagName.toLowerCase()+(e.id?"#"+e.id:"")+" "+String(e.className).slice(0,60); })()`) as string;
    said = `${Math.round(x)},${Math.round(y)}${over && `, ${over}`}`; if (!over) { await p.mouse.dblclick(x, y, { delay: 20 }); return said; }
  }
  return `not pressed: ${said}`;
}
async function told(p: Page, say: Said, when: string) {
  const s = await saveSays(p); say.note(when, `the refusal's words: ${await errorSays(p) || "none"}, ${await sightOf(p, LINE)} | the mark: ${await markSays(p) || "none"}, ${await sightOf(p, "[data-studio-dirty-indicator]")} | Save: ${s.words}, ${s.on ? "on" : "off"}`);
}
const OPEN = "open, cursor in it";

pressed("9G", "writing in the canvas while the Save is refused", async ({ kit, say, funnel }: Case) => {
  const f = await funnel(); await f.open(); await f.settings(); say.is("something is changed", true, await f.pick(say, "header", setting("header").choices[0]!));
  const p = f.editor!, { id, text, was } = await canvasText(p), from = kit.sent.length; say.note("the text in the canvas", `${id}: ${was}`);
  kit.rule.refuse = r => r.method !== "GET" && /\/dyn\/l12\/flow/.test(r.path) ? Response.json({ error: "words of the server" }, { status: 500 }) : null;
  const flow = () => kit.sent.slice(from).filter(s => s.method !== "GET" && /\/dyn\/l12\/flow/.test(s.path)).map(s => s.status);
  // The page's clock just before each answer is let go: nothing the answer does can come earlier.
  let asked = 0, stood = { y: NaN, line: NaN }; const answers: number[] = [];
  await p.route(u => /\/dyn\/l12\/flow/.test(u.pathname), async r => { if (r.request().method() !== "GET") { asked++; await nap(1500); if (!answers.length) stood = await farAt(p, CANVAS); answers.push(await now(p)); } await r.fallback(); });
  await p.evaluate(ruler(id)); await pressSave(f, () => asked > 0); say.is("Save has asked the server", true, asked > 0);
  const where = await doubleClick(p, text), opened = await until(async () => (await steps(p)).at(-1)!.writing, w => w === OPEN, 1000);
  say.note("the double click", where); if (!say.is("the double click opens the text for writing", OPEN, opened)) { await f.close(); return; }
  const t = await now(p); await p.keyboard.type("ab", { delay: 60 }); const two = await now(p), before = await farAt(p, CANVAS), top = await sightOf(p, "#lg-section-save");
  await until(async () => flow().length, n => n > 0, 6000); await nap(700); let line = await lineAt(p); const third = await now(p); await p.keyboard.type("c");
  // Until 2 s after the last answer; a page that asks again by itself is waited for.
  await until(async () => asked === answers.length && await now(p) - (answers.at(-1) ?? Infinity) > 2200, v => v, 12_000);
  const L = await steps(p), first = answers[0] ?? NaN, last = answers.at(-1) ?? NaN, all = between(L, t), typing = between(L, first, last + 2000);
  await told(p, say, "2 s after the answer, the text still open");
  say.note("how it went, ms after the answer", path(all, first)); say.note("asked", `${asked} time(s)`);
  say.is("the refusal really came", "500", flow().join(", ") || "no answer", flow().length > 0 && flow().every(s => s === 500));
  say.is("it came after the first two letters, the third after it", `letters, answer, letter; '${was}ab' at the answer`, `letters ${Math.round(two - first)} ms, third ${Math.round(third - first)} ms from the answer; '${typing[0]?.text}' at the answer`, two < first && third > first && typing[0]?.text === `${was}ab`);
  const seen = `y ${before.y}; Save at the top ${top}; the refusal's line ${await sightOf(p, LINE)}`;
  say.note("the scroll place while typing", seen);
  say.is("all three letters are in the text", `${was}abc`, L.at(-1)!.text);
  say.is("the writing stays open, the cursor in it", [OPEN], [...new Set(all.map(s => s.writing))]);
  const m = moved(typing); say.is("the outer page doesn't move under the typing: the canvas in the window, px", "at most 1", m.says, m.still);
  await p.keyboard.press("Enter"); await nap(1500); const end = (await steps(p)).at(-1)!;
  await told(p, say, "after the writing was ended"); line ??= await lineAt(p); room(say, f.width, stood, line); say.note("the text after the writing was ended", `${end.text}, ${end.writing}`); await f.close();
});

pressed("9GPLANT", "the ruler sees the page scrolled by hand under the open text", async ({ say, funnel }: Case) => {
  const f = await funnel(); await f.open(); const p = f.editor!, { id, text, was } = await canvasText(p); await p.evaluate(ruler(id));
  const where = await doubleClick(p, text), opened = await until(async () => (await steps(p)).at(-1)!.writing, w => w === OPEN, 3000);
  say.note("the double click", where); if (!say.is("the double click opens the text for writing", OPEN, opened)) { await f.close(); return; }
  await p.keyboard.type("ab", { delay: 60 }); await nap(1500); const t = await now(p); await nap(500);
  const calm = moved(between(await steps(p), t)); say.is("nothing planted: the page stands still", "at most 1", calm.says, calm.still);
  // What scrolls around the canvas; where nothing has room (1280), room is made below the page first.
  const how = await p.evaluate(`(()=>{ ${UP} const go=()=>{ for(const s of up(document.querySelector(${JSON.stringify(CANVAS)}))){ const y=s.scrollTop; s.scrollBy({top:s.scrollHeight-s.clientHeight-y>=40?40:-40,behavior:"instant"}); if(Math.abs(s.scrollTop-y)>1) return Math.round(s.scrollTop-y); } return 0; };
    let by=go(); if(by) return "scrolled by "+by; const d=document.createElement("div"); d.style.cssText="height:3000px;flex:none"; document.body.append(d); document.body.style.height=document.documentElement.style.height="auto"; by=go(); return "room made, scrolled by "+by; })()`) as string;
  await nap(300); const L = between(await steps(p), t), m = moved(L); say.note("planted", how);
  say.is("planted: the scroll is caught", "more than 1", m.says, !m.still && spread(L.map(s => s.y)) > 1);
  say.is("the text is open all along, its two letters in it", [OPEN, `${was}ab`], [[...new Set(L.map(s => s.writing))].join(" / "), L.at(-1)!.text]); await f.close();
});
