// T226.3: the four choices of Starts, their order and kind, and the picked row of the timeline beside the fold Parts.
import { describe, it } from "vitest";
import { animation, CHOICES, choose, frames, js, N, openEditor, PAGE, quiet, readRow, timing, toPanel, type, vis, words, world, picsDir, type Ed, type World } from "./helpers/dyn-t226-page";
import { noteBreak } from "./helpers/cms-design";

type Errors = string[];
/** What stands wrong in Starts itself: kind, one row, whole words, nothing sideways, the picked one navy, like Parts appear. */
const look = (p: Ed, kind: "bar" | "list") => js<Errors>(p, `(()=>{${PAGE}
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
  return out})()`);
interface Names { timeline: string[]; parts: string[]; cut: string[] }
const names = (p: Ed) => js<Names>(p, `(()=>{${PAGE}
  const full=e=>{const t=clean(e);return /…$/.test(t)&&e.title?e.title.replace(/\\s+/g," ").trim():t};
  const sum=all("summary").find(e=>/^Parts$/i.test(clean(e))),fold=sum?.closest("details");
  const rows=all("[data-timing-part] > [role=button]").map(full);
  const moves=fold?all("button",fold).filter(e=>/↓/.test(clean(e))):[];
  const parts=moves.map(b=>{let a=b.parentElement;while(a!==fold&&!/[a-z]/i.test(clean(a)))a=a.parentElement;
    const names=all("*",a).filter(e=>/[a-z]/i.test(own(e))&&!e.closest("button"));const c=names.length?names[0]:a;let top=c;while(top.parentElement!==a&&top!==a&&!all("button",top.parentElement).length)top=top.parentElement;return full(top).replace(/[↑↓]/g,"").replace(/\\s+/g," ").trim()});
  return {timeline:rows,parts,cut:[]}})()`);
/** Every name of the timeline that stands in Parts too is there letter for letter; the words behind a ·, no dash. */
function wrongNames(n: Names): Errors {
  const out: Errors = [], kind = (t: string) => t.split(/\s[·–—-]\s/)[0]!.trim();
  if (n.timeline.length < 5 || n.parts.length < 5) out.push("test: too few rows read");
  for (const t of n.timeline) if (!n.parts.includes(t)) out.push(`"${t}" in the timeline, in Parts "${n.parts.filter(x => kind(x) === kind(t)).join('" "') || "nothing of its kind"}"`);
  for (const t of [...n.timeline, ...n.parts]) if (/\s[-–—]\s|[·–—-]\s*$/.test(t)) out.push(`a dash or an empty end in "${t}"`);
  for (const want of ["Card · Overview", "Divider"]) if (!n.timeline.includes(want)) out.push(`no row "${want}" in the timeline`);
  return out;
}
/** The pale track in the picked row against its blue ground, beside the tracks of the other rows. */
const track = (p: Ed, q: string) => js<Errors>(p, `(()=>{${PAGE}
  const out=[],rgb=h=>[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)),far=(a,b)=>Math.round(Math.hypot(...rgb(a).map((v,i)=>v-rgb(b)[i])));
  const lines=all("[data-timing-part]").map(r=>{const t=all("[data-timing-track]",r)[0];if(!t)return {r,far:-1};
    const c=getComputedStyle(t),paint=hex(c.backgroundColor)||hex(c.borderTopColor),under=ground(t.parentElement);return {r,paint,under,far:far(paint||under,under),w:rect(t).width}});
  const at=lines.find(l=>l.r.querySelector('[data-part-start="${q}"]')),others=lines.filter(l=>l!==at&&l.far>=0).map(l=>l.far);
  if(!at)return ["the picked row is not found: "+clean(root).slice(0,200)];
  if(at.under!=="#eaf0f6")out.push("the ground of the picked row is "+at.under);
  if(at.far<0||!(at.w>20))out.push("no track in the picked row");
  else if(!others.length)out.push("no track in the other rows");
  else if(at.far<8||at.far<Math.min(...others)*.6)out.push("the track "+at.paint+" is hardly seen on "+at.under+": "+at.far+", in the other rows "+Math.min(...others));
  return out})()`);

/** Plants a fault up to three times (a redraw may wipe it), the same check must name it. */
async function broken(p: Ed, what: string, put: string, check: () => Promise<Errors>, errors: Errors, word: RegExp) {
  for (let i = 0; i < 3; i++) {
    await js(p, `(()=>{${PAGE}${put}})()`); await frames(p);
    const red = (await check()).find(t => word.test(t));
    await js(p, `(()=>{for(const u of window.f226??[])u();window.f226=[]})()`); await frames(p);
    if (red) { noteBreak("T226.3", what, red); return; }
  }
  errors.push(`the planted fault stayed unnoticed: ${what}`);
}
const STYLE = `const css=(e,k,v)=>{const o=e.style.getPropertyValue(k),i=e.style.getPropertyPriority(k);(window.f226??=[]).push(()=>e.style.setProperty(k,o,i));e.style.setProperty("transition","none","important");e.style.setProperty(k,v,"important")};`;

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  const kind = width === 390 ? "bar" : "list";
  const row = (title: string, entry: string, more: string[], body: (p: Ed, q: string, errors: Errors) => Promise<void>) => it(title, async () => {
    const errors: Errors = []; let w: World | undefined, p: Ed | undefined;
    try {
      w = await world([entry], width === 390, more); const one = w.parts.get(entry)!;
      p = await openEditor(w.s, one, width); await animation(p, one.q); await timing(p);
      await body(p, one.q, errors);
    } catch (e) { errors.push(String(e).split("\n")[0]! + (p ? " | the panel: " + await words(p) : "")); }
    finally { const dir = picsDir(); if (errors.length && p && dir) await p.screenshot({ path: `${dir}/red-${title.replace(/[^a-z0-9]+/gi, "-").slice(0, 60)}.png` }).catch(() => {}); await w?.close(); }
    if (errors.length) throw new Error(errors.join("\n"));
  }, 180_000);

  row(`T226.3 row 1 Starts at ${width}: a ${kind} of four in order, each chosen by mouse`, "part-button", [], async (p, _q, errors) => {
    errors.push(...await look(p, kind));
    for (const c of ["After previous", "At time", "On scroll", "With screen"] as const) {
      try { await choose(p, c); errors.push(...(await look(p, kind)).map(t => `${c}: ${t}`)); } catch (e) { errors.push(String(e).split("\n")[0]!); }
    }
    if (errors.length) return;
    await broken(p, `${width} two choices change places`, kind === "bar" ? `const s=starts(),[a,b]=s.parts;b.after(a);(window.f226??=[]).push(()=>b.before(a))` : `const o=starts().box.options,t=o[1].text;o[1].text=o[2].text;(window.f226??=[]).push(()=>{const n=o[1].text;o[1].text=t;o[2].text=n});o[2].text=t`, () => look(p, kind), errors, /offers/);
    await broken(p, `${width} a word cut off`, STYLE + `const s=starts(),e=s.parts[0];css(e,"min-width","0");css(e,"max-width","24px");css(e,"overflow","hidden");css(e,"white-space","nowrap")`, () => look(p, kind), errors, /cut/);
    await broken(p, `${width} something sideways`, STYLE + `css(starts().box,"position","relative");css(starts().box,"left","120px")`, () => look(p, kind), errors, /past the edge|sideways/);
    if (kind === "bar") await broken(p, "the picked one not navy", STYLE + `css(starts().on[0],"background","#eaf0f6")`, () => look(p, kind), errors, /not navy/);
  });
  row(`T226.3 row 1 Starts at ${width}: one choice by the keyboard`, "part-button", [], async (p, _q, errors) => {
    await choose(p, "After previous", true);
    const r = await readRow(p); if (r.picked !== "After previous") errors.push(`the keyboard chose ${r.picked}`);
  });
  row(`T226.3 row 2 names at ${width}: the timeline and Parts say the same, after a ·`, "part-card", ["part-divider", "part-text"], async (p, _q, errors) => {
    await vis(p, "summary").filter({ hasText: /^\s*Parts\s*$/i }).first().evaluate((e: any) => { e.closest("details").open = true; });
    await quiet(p);
    const n = await names(p); console.log("NAMES", N(n)); errors.push(...wrongNames(n));
    const put = (what: string, script: string, word: RegExp) => broken(p, `${width} ${what}`, `const h=all("[data-timing-part] > [role=button]").find(e=>/^Card/.test(clean(e))),t=document.createTreeWalker(h,4);for(let n;n=t.nextNode();)if(n.data.trim()){const d=n.data;(window.f226??=[]).push(()=>{n.data=d})}${script}`, async () => wrongNames(await names(p)), errors, word);
    if (errors.length) return;
    await put("another name in the timeline", `const w=document.createTreeWalker(h,4);for(let n;n=w.nextNode();)n.data=n.data.replace("Card","Box")`, /"Box/);
    await put("a dash instead of the ·", `const w=document.createTreeWalker(h,4);for(let n;n=w.nextNode();)n.data=n.data.replace("·","-")`, /a dash/);
  });
  row(`T226.3 row 2 track at ${width}: Card picked, At time 2, its track is seen`, "part-card", ["part-divider"], async (p, q, errors) => {
    errors.push(...await track(p, q));
    try { await choose(p, "At time"); await type(p, "2"); await toPanel(p); errors.push(...(await track(p, q)).map(t => "At time 2: " + t)); } catch (e) { errors.push(String(e).split("\n")[0]!); }
    if (!errors.length) await broken(p, `${width} the track in the colour of its row`, STYLE + `const t=all('[data-part-start="${q}"]')[0].closest("[data-timing-part]").querySelector("[data-timing-track]");css(t,"background","#eaf0f6");css(t,"border-color","#eaf0f6")`, () => track(p, q), errors, /hardly seen/);
  });
});
