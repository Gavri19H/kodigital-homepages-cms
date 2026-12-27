// T226.3: the four choices of Starts, their order and kind, and the picked row of the timeline beside the fold Parts.
import { describe, it } from "vitest";
import { animation, CHOICES, choose, frames, js, N, openEditor, PAGE, quiet, readLine, readRow, reload, rowReady, save, timing, toPanel, type, vis, words, visit, world, picsDir, type Ed, type One, type World } from "./helpers/dyn-t226-page";
import { noteBreak } from "./helpers/cms-design";
import { TABLE, wrongLine, wrongStarts, wrongVisit, wrongWait } from "./helpers/dyn-t226-table";

type Errors = string[];
/** What stands wrong in Starts itself: kind, one row, whole words, nothing sideways, the picked one navy, like Parts appear. */
const lookJS = (kind: "bar" | "list") => `(()=>{${PAGE}
  const out=[],s=starts(),edge=rect(root);if(!s)return ["no Starts: "+clean(root).slice(0,300)];
  if(s.kind!==${N(kind)})out.push("Starts is a "+s.kind+", not a ${kind}");
  if(s.names.join("|")!==${N(CHOICES.join("|"))})out.push("Starts offers "+s.names.join(", "));
  if(document.documentElement.scrollWidth>innerWidth+1||root.scrollWidth>root.clientWidth+1)out.push("something stands sideways: page "+document.documentElement.scrollWidth+", panel "+root.scrollWidth+" in "+root.clientWidth);
  for(const e of s.parts){const r=rect(e),c=getComputedStyle(e);
    if(r.left<edge.left-1||r.right>edge.right+1||r.right>innerWidth+1)out.push(clean(e).slice(0,40)+" past the edge "+Math.round(r.right)+" of "+Math.round(edge.right));
    if(e.matches("select")){const x=document.createElement("canvas").getContext("2d");x.font=c.fontWeight+" "+c.fontSize+" "+c.fontFamily;const need=x.measureText(s.picked).width,room=e.clientWidth-parseFloat(c.paddingLeft)-parseFloat(c.paddingRight);if(need>room+1)out.push(s.picked+" cut in its box: "+need+" in "+room)}
    else if(e.scrollWidth>e.clientWidth+1||ink(e).some(b=>b.left<r.left-1||b.right>r.right+1))out.push(clean(e)+" is cut")}
  if(s.kind==="bar"){
    if(new Set(s.parts.map(e=>Math.round(rect(e).top))).size>1)out.push("the bar stands in several rows");
    if(s.on.length!==1||ground(s.on[0])!=="#1b3a5c"||hex(getComputedStyle(s.on[0]).color)!=="#ffffff")out.push("the picked one is not navy with white words: "+s.on.map(e=>clean(e)+" "+ground(e)).join(", "));
    const twin=all("button,[role=radio]").find(e=>/^All at once$/.test(clean(e))),like=e=>{const c=getComputedStyle(e),b=getComputedStyle(e.parentElement);return [c.fontSize,c.fontWeight,Math.round(rect(e).height),b.borderTopWidth,hex(b.borderTopColor),b.borderTopLeftRadius].join(" ")};
    if(!twin)out.push("no bar Parts appear above it");else if(like(twin)!==like(s.parts[0]))out.push("not like Parts appear: "+like(s.parts[0])+" beside "+like(twin))}
  return out})()`;
const look = (p: Ed, kind: "bar" | "list") => js<Errors>(p, lookJS(kind));
interface Names { timeline: string[]; parts: string[]; line: string }
const namesJS = `(()=>{${PAGE}
  const full=e=>{const t=clean(e);return /…$/.test(t)&&e.title?e.title.replace(/\\s+/g," ").trim():t};
  const sum=all("summary").find(e=>/^Parts$/i.test(clean(e))),fold=sum?.closest("details");
  const rows=all("[data-timing-part] > [role=button]").map(full);
  const moves=fold?all("button",fold).filter(e=>/↓/.test(clean(e))):[];
  const parts=moves.map(b=>{let a=b.parentElement;while(a!==fold&&!/[a-z]/i.test(clean(a)))a=a.parentElement;
    const names=all("*",a).filter(e=>/[a-z]/i.test(own(e))&&!e.closest("button"));const c=names.length?names[0]:a;let top=c;while(top.parentElement!==a&&top!==a&&!all("button",top.parentElement).length)top=top.parentElement;return full(top).replace(/[↑↓]/g,"").replace(/\\s+/g," ").trim()});
  const layer=document.querySelector('[data-outline-qid="q_allparts_55_too"] [data-outline-row]');
  return {timeline:rows,parts,line:layer?clean(layer).replace(/^[^A-Za-z]+/,"").replace(/[^A-Za-z]+$/,""):""}})()`;
const names = (p: Ed) => js<Names>(p, namesJS);
/** Every name of the timeline that stands in Parts too is there letter for letter; the words behind a ·, no dash. */
function wrongNames(n: Names): Errors {
  const out: Errors = [], kind = (t: string) => t.split(/\s[·–—-]\s/)[0]!.trim(), said = (t: string) => t.slice(kind(t).length).replace(/^\s*[·–—-]\s*/, "");
  if (!n.line) out.push("test: Layers has no row for the part without words");
  if (n.timeline.length < 5 || n.parts.length < 5) out.push("test: too few rows read");
  for (const t of n.timeline) { // compared is a part that stands in both lists
    const twin = n.parts.filter(x => kind(x) === kind(t) || !!said(t) && said(x) === said(t));
    if (twin.length && !twin.includes(t)) out.push(`"${t}" in the timeline, in Parts "${twin.join('" "')}"`);
  }
  for (const t of [...n.timeline, ...n.parts]) if (/\s[-–—]\s|[·–—-]\s*$/.test(t)) out.push(`a dash or an empty end in "${t}"`);
  for (const want of ["Card · Overview", n.line]) if (!n.timeline.includes(want)) out.push(`no row "${want}" in the timeline`);
  return out;
}
/** The pale track in the picked row against its blue ground, beside the tracks of the other rows. */
const trackJS = (q: string) => `(()=>{${PAGE}
  const out=[],rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),far=(a,b)=>Math.round(Math.hypot(...rgb(a).map((v,i)=>v-rgb(b)[i])));
  const lines=all("[data-timing-part]").map(r=>{const t=all("[data-timing-track]",r)[0];if(!t)return {r,far:-1};
    const c=getComputedStyle(t),paint=hex(c.backgroundColor)||hex(c.borderTopColor),under=ground(t.parentElement);return {r,paint,under,far:far(paint||under,under),w:rect(t).width}});
  const at=lines.find(l=>l.r.querySelector('[data-part-start="${q}"]')),others=lines.filter(l=>l!==at&&l.far>=0).map(l=>l.far);
  if(!at)return ["the picked row is not found: "+clean(root).slice(0,200)];
  if(at.under!=="#eaf0f6")out.push("the ground of the picked row is "+at.under);
  if(at.far<0||!(at.w>20))out.push("no track in the picked row");
  else if(!others.length)out.push("no track in the other rows");
  else if(at.far<8||at.far<Math.min(...others)*.6)out.push("the track "+at.paint+" is hardly seen on "+at.under+": "+at.far+", in the other rows "+Math.min(...others));
  return out})()`;
const track = (p: Ed, q: string) => js<Errors>(p, trackJS(q));

/** Plants a fault, reads and takes it out in one instant: the page has no time to repair it. The same check must name it. */
async function broken<T>(p: Ed, what: string, put: string, read: string, judge: (found: T) => Errors, errors: Errors, word: RegExp) {
  let red: string | undefined, all: Errors = [];
  for (let i = 0; i < 3 && !red; i++) {
    all = judge(await js<T>(p, `(()=>{${PAGE}window.f226=[];try{${put};return ${read}}finally{for(const u of window.f226.reverse())u();window.f226=[]}})()`));
    red = all.find(t => word.test(t)); await frames(p);
  }
  if (red) noteBreak("T226.3", what, red); else errors.push(`the planted fault stayed unnoticed: ${what}; the check said: ${all.join(" / ") || "nothing"}`);
}
const same = (e: Errors) => e;
/** Leaves the field as a person does and waits: what was chosen must still stand there. */
async function stays(p: Ed, c: string): Promise<Errors> {
  await js(p, "document.activeElement?.blur()"); await p.waitForTimeout(600); await rowReady(p);
  const r = await readRow(p); return r.picked === c ? [] : [`${c} chosen, after leaving the field Starts says ${r.picked}: ${r.says}`];
}
const STYLE = `const css=(e,k,v)=>{const o=e.style.getPropertyValue(k),i=e.style.getPropertyPriority(k);(window.f226??=[]).push(()=>e.style.setProperty(k,o,i));e.style.setProperty("transition","none","important");e.style.setProperty(k,v,"important")};`;

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  const kind = width === 390 ? "bar" : "list";
  const row = (title: string, entry: string, more: string[], body: (p: Ed, q: string, errors: Errors, w: World, one: One) => Promise<void>, look?: any) => it(title, async () => {
    const errors: Errors = []; let w: World | undefined, p: Ed | undefined;
    try {
      w = await world([entry], width === 390, more, look); const one = w.parts.get(entry)!;
      p = await openEditor(w.s, one, width); await animation(p, one.q); await timing(p);
      await body(p, one.q, errors, w, one);
    } catch (e) { errors.push(String(e).split("\n")[0]! + (p ? " | the panel: " + await words(p) : "")); }
    finally { const dir = picsDir(); if (errors.length && p && dir) await p.screenshot({ path: `${dir}/red-${title.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}.png` }).catch(() => {}); await w?.close(); }
    if (errors.length) throw new Error(errors.join("\n"));
  }, 180_000);

  row(`T226.3 row 1 Starts at ${width}: a ${kind} of four in order, each chosen by mouse`, "part-button", [], async (p, _q, errors) => {
    errors.push(...await look(p, kind));
    for (const c of ["After previous", "At time", "On scroll", "With screen"] as const) {
      try { await choose(p, c); errors.push(...(await look(p, kind)).map(t => `${c}: ${t}`), ...await stays(p, c)); } catch (e) { errors.push(String(e).split("\n")[0]!); }
    }
    if (errors.length) return;
    await broken(p, `${width} two choices change places`, kind === "bar" ? `const s=starts(),[a,b]=s.parts;b.after(a);(window.f226??=[]).push(()=>b.before(a))` : `const o=starts().box.options,t=o[1].text;o[1].text=o[2].text;(window.f226??=[]).push(()=>{const n=o[1].text;o[1].text=t;o[2].text=n});o[2].text=t`, lookJS(kind), same, errors, /offers/);
    await broken(p, `${width} a word cut off`, STYLE + `const s=starts(),e=s.parts[0];css(e,"min-width","0");css(e,"max-width","24px");css(e,"overflow","hidden");css(e,"white-space","nowrap")`, lookJS(kind), same, errors, /cut/);
    await broken(p, `${width} something sideways`, STYLE + `css(starts().box,"position","relative");css(starts().box,"left","120px")`, lookJS(kind), same, errors, /past the edge|sideways/);
    if (kind === "bar") await broken(p, "the picked one not navy", STYLE + `css(starts().on[0],"background","#eaf0f6")`, lookJS(kind), same, errors, /not navy/);
  });
  row(`T226.3 row 1 Starts at ${width}: one choice by the keyboard`, "part-button", [], async (p, _q, errors) => {
    await choose(p, "After previous", true); errors.push(...await stays(p, "After previous"));
  });
  row(`T226.3 row 2 names at ${width}: the timeline and Parts say the same, after a ·`, "part-card", ["part-divider", "part-text"], async (p, _q, errors) => {
    await vis(p, "summary").filter({ hasText: /^\s*Parts\s*$/i }).first().evaluate((e: any) => { e.closest("details").open = true; });
    await quiet(p);
    const n = await names(p); console.log("NAMES", N(n)); errors.push(...wrongNames(n));
    const put = (what: string, script: string, word: RegExp) => broken(p, `${width} ${what}`, `const h=all("[data-timing-part] > [role=button]").find(e=>/^Card/.test(clean(e))),t=document.createTreeWalker(h,4);for(let n;n=t.nextNode();)if(n.data.trim()){const d=n.data;(window.f226??=[]).push(()=>{n.data=d})}${script}`, namesJS, wrongNames, errors, word);
    if (errors.length) return;
    await put("another name in the timeline", `const w=document.createTreeWalker(h,4);for(let n;n=w.nextNode();)n.data=n.data.replace("Card","Box")`, /"Box/);
    await put("a dash instead of the ·", `const w=document.createTreeWalker(h,4);for(let n;n=w.nextNode();)n.data=n.data.replace("·","-")`, /a dash/);
  });
  row(`T226.3 row 2 track at ${width}: Card picked, At time 2, its track is seen`, "part-card", ["part-divider"], async (p, q, errors) => {
    errors.push(...await track(p, q));
    try { await choose(p, "At time"); await type(p, "2"); await toPanel(p); errors.push(...(await track(p, q)).map(t => "At time 2: " + t)); } catch (e) { errors.push(String(e).split("\n")[0]!); }
    if (!errors.length) await broken(p, `${width} the track in the colour of its row`, STYLE + `const t=all('[data-part-start="${q}"]')[0].closest("[data-timing-part]").querySelector("[data-timing-track]");css(t,"background","#eaf0f6");css(t,"border-color","#eaf0f6")`, trackJS(q), same, errors, /hardly seen/);
  });
  /** S0-0677: Reset beside Starts goes back to the funnel's own start and takes the wait with it. */
  const back = (from: "After previous" | "On scroll", wait: string) => row(`T226.3 Reset beside Starts at ${width}: from ${from}, ${wait} back to With screen, 0`, "part-button", [], async (p, q, errors, w, one) => {
    const home = TABLE.find(s => s.starts === "With screen")!, before = width === 1280 ? await visit(w, one, 1280) : undefined;
    const wrong = async (when: string) => { const r = await readRow(p); return [...wrongStarts(r, home), ...wrongWait(r, home)].map(t => `${when}: ${t}`); };
    await choose(p, from); await type(p, wait); await save(p); await reload(p); await animation(p, q); await timing(p);
    const reset = (await p.evaluateHandle(`(()=>{${PAGE}const r=row(),w=wait();return all("button",r).find(e=>/^Reset$/.test(clean(e))&&!e.closest("[data-timing-wait]")&&!(w&&Math.min(rect(e).bottom,rect(w).bottom)-Math.max(rect(e).top,rect(w).top)>2))})()`)).asElement() as any;
    if (!reset) throw new Error("no Reset beside Starts: " + (await readRow(p)).says);
    await reset.click();
    const seen = new Set<string>(); for (let i = 0; i < 15; i++) { seen.add((await readRow(p)).picked); await p.waitForTimeout(100); }
    if (seen.has("At time")) errors.push(`after Reset Starts landed on At time (${[...seen].join(", ")})`);
    await rowReady(p); errors.push(...await wrong("after Reset"));
    await save(p); await reload(p); await animation(p, q); errors.push(...wrongLine(await readLine(p), home).map(t => "after Save and reload: " + t));
    await timing(p); errors.push(...await wrong("after Save and reload"));
    if (before) errors.push(...wrongVisit(one.entry, await visit(w, one, 1280), home, before).map(t => "visitor 1280: " + t));
    if (errors.length) return;
    const now = await readRow(p);
    await broken<[string, number]>(p, `${width} Reset from ${from} leaves 1.5 and a mark behind`, `const i=wait(),o=i.value;i.value="1.5";i.insertAdjacentHTML("afterend",'<span data-here-dot class="f226r">●</span>');window.f226.push(()=>{i.value=o;document.querySelector(".f226r")?.remove()})`, `[wait().value,all("[data-here-dot]",row()).length]`,
      ([value, dots]) => { const bad = wrongWait({ ...now, value, dotWait: dots }, home); return bad.length === 2 ? [bad.join("; ")] : []; }, errors, /holds 1\.5.*mark or Reset/);
  });
  back("After previous", "1.5");
  if (width === 390) back("On scroll", "0");

  row(`T226.3 Checks at ${width}: a refused value is named as its row names it`, "part-button", [], async (p, q, errors) => {
    let block = false, refused = 0;
    await p.route("**/looks/plan*", async route => { // the server says no to every change of this part's timing
      const r = route.request(), d = r.method() === "POST" ? r.postDataJSON() : null;
      if (block && d?.part?.questionId === q && Object.keys(d.changes ?? {}).some(k => /^motion\.in\.(start|delay_ms)/.test(k))) { refused++; return route.fulfill({ status: 422, json: { code: "unknown", error: "zebra" } }); }
      await route.fallback();
    });
    const at = `[...document.querySelectorAll("[data-check-rows] *")].filter(e=>e.checkVisibility()&&/Button · /.test(e.innerText??"")&&![...e.children].some(c=>/Button · /.test(c.innerText??"")))`, listJS = at + `.map(e=>e.innerText.replace(/\\s+/g," ").trim())`;
    const named = (word: string) => (L: string[]): Errors => L.some(t => new RegExp(`Button · ${word}(?![a-z])`).test(t)) ? [] : [`Checks doesn't name ${word}: ${L.join(" / ") || "no line for Button"}`];
    const drawer = async (open: boolean) => { const rows = p.locator("[data-check-rows]").first();
      for (let i = 0; i < 3 && await rows.isVisible() !== open; i++) { await p.locator("[data-studio-validation-chip]").filter({ visible: true }).first().click(); await p.waitForTimeout(600); if (!open && await rows.isVisible()) { await p.keyboard.press("Escape"); await p.waitForTimeout(300); } } };
    const cases: [string, () => Promise<unknown>, () => Promise<unknown>][] = [
      ["Wait", () => choose(p, "After previous"), () => type(p, "1.5")], ["At", () => choose(p, "At time"), () => type(p, "2")], ["Starts", async () => {}, () => choose(p, "On scroll")]];
    for (const [word, first, then] of cases) try {
      await first(); await js(p, "document.activeElement?.blur()"); await p.waitForTimeout(400); await rowReady(p);
      block = true; refused = 0; let said = ""; await then().catch(e => { said = String(e).split("\n")[0]!; });
      await js(p, "document.activeElement?.blur()");
      for (let i = 0; i < 40 && !refused; i++) await p.waitForTimeout(100);
      if (!refused) { errors.push(`test: ${word}: no change was sent, so none was refused ${said}`); block = false; continue; }
      await p.waitForTimeout(800); await drawer(true);
      const list = await js<string[]>(p, listJS), bad = named(word)(list); console.log("CHECKS", word, N(list)); errors.push(...bad);
      if (!bad.length) await broken<string[]>(p, `${width} Checks says Start, not ${word}`, `for(const e of ${at}){const kids=[...e.childNodes];e.textContent=e.innerText.replace(/Button · \\w+/,"Button · Start");window.f226.push(()=>e.replaceChildren(...kids))}`, listJS, named(word), errors, /doesn't name/);
      await drawer(false); block = false;
      const again = vis(p, "button").filter({ hasText: /^\s*Retry\s*$/ }).first(); if (await again.isVisible()) await again.click();
      await p.waitForTimeout(600); await rowReady(p);
    } catch (e) { errors.push(`${word}: ${String(e).split("\n")[0]!}`); block = false; await drawer(false).catch(() => {}); }
  });

  // A section stored before: a Wait alone. It reads At 1.5; its Reset is refused: Checks and the row say the same name.
  row(`T226.3 Checks at ${width}: a refused Reset beside a stored Wait is named as its row names it`, "part-button", [], async (p, q, errors) => {
    const before = await readRow(p); if (before.picked !== "At time") { errors.push(`the stored Wait doesn't read At time but ${before.picked}: ${before.says}`); return; }
    let refused = 0;
    await p.route("**/looks/plan*", async route => {
      const r = route.request(), d = r.method() === "POST" ? r.postDataJSON() : null;
      if (d?.part?.questionId === q && Object.keys(d.changes ?? {}).some(k => /^motion\.in\.(start|delay_ms)/.test(k))) { refused++; return route.fulfill({ status: 422, json: { code: "unknown", error: "zebra" } }); }
      await route.fallback();
    });
    await vis(p, "[data-timing-wait]").first().locator("xpath=ancestor-or-self::*[.//button[normalize-space()='Reset']][1]").locator("button", { hasText: /^\s*Reset\s*$/ }).last().click();
    for (let i = 0; i < 40 && !refused; i++) await p.waitForTimeout(100);
    if (!refused) { errors.push("test: no Reset was sent, so none was refused"); return; }
    await p.waitForTimeout(800); const name = await js<string>(p, `(()=>{${PAGE}return clean(document.querySelector("[data-timing-wait] label"))})()`);
    for (let i = 0; i < 3 && !await p.locator("[data-check-rows]").first().isVisible(); i++) { await p.locator("[data-studio-validation-chip]").filter({ visible: true }).first().click(); await p.waitForTimeout(600); }
    const listJS = `(document.querySelector("[data-check-rows]")?.innerText??"").replace(/\\s+/g," ")`, judge = (t: string): Errors => new RegExp(`Button · ${name}(?![a-z])`).test(t) ? [] : [`the row says ${name}, Checks doesn't name it: ${t}`];
    console.log("RESET", name, await js<string>(p, listJS)); errors.push(...judge(await js<string>(p, listJS)));
    if (!errors.length) await broken<string>(p, `${width} Checks names another box than the row after a refused Reset`, `const r=document.querySelector("[data-check-rows]"),kids=[...r.childNodes];r.textContent=r.innerText.replace(/Button · \\w+/,"Button · Begin");window.f226.push(()=>r.replaceChildren(...kids))`, listJS, judge, errors, /doesn't name/);
  }, { button: { "motion.in.delay_ms": 1500 } });
});
