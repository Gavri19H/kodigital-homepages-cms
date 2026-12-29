// T318.1 and T318.2: words, pictures, lists and lines, from the press in the side panel to the visitor's page.
// The set-ups (what an operator stored before the first press), the way to a setting, and what a person sees of it.
import { exactWait } from "./page-ready";
import { appendFileSync } from "node:fs";
import { animation, js, N, panel, phone, openEditor, picsDir, quiet, reload, save, toPanel, type Ed, type Obj, type One, type Tab, type World } from "./dyn-t226-page";
export const LOGO = (w: number, colour: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="48" viewBox="0 0 ${w} 48"><rect width="${w}" height="48" fill="${colour}"/></svg>`)}`;
const logos = [["First logo", 120, "#d02020"], ["Second logo", 140, "#1f4e79"], ["Third logo", 100, "#208040"]].map(([alt, w, c]) => ({ mediaId: `2026/08/18/fc0a5e52-3d12-4557-9113-19d69849f${w}.png`, alt }));
const review = (name: string, stars: number, text: string) => ({ name, stars, text });
const reviews = [review("Reviewer A", 5, "The steps were clear."), review("Reviewer B", 4, "The examples helped."), review("Reviewer C", 5, "It was quick."), review("Reviewer D", 4, "I would do it again.")];
/** What stands stored before the first press: the part with nothing chosen, and the words or pictures a setting needs. */
export const SETUPS: Record<string, { entry: string; props: Obj; record?: Obj }> = {
  text: { entry: "part-text", props: { role: "body", text: "Between 120 and 480 points." } },
  headline: { entry: "part-headline", props: {}, record: { headline_text: "Join 480 others" } },
  subheadline: { entry: "part-subheadline", props: {}, record: { subheadline_text: "Join 480 others" } },
  legal: { entry: "part-legal", props: { html: "Read our <a href=\"/terms\">terms</a> first.", dyn: {} } },
  highlight: { entry: "part-highlight", props: { number: { num: 150 }, number_mode: "range", number_to: { num: 300 }, label: "Points", look: "solid_panel", tiles_under_number: [["Age", "42"], ["Goal", "70"], ["Days", "28"], ["Steps", "9"]].map(([label, value]) => ({ label, value })) } },
  "picture-column": { entry: "part-picture", props: { logoMediaId: LOGO(160, "#1f4e79") } },
  "picture-wide": { entry: "part-picture", props: { logoMediaId: LOGO(900, "#1f4e79") } },
  picture: { entry: "part-picture", props: { logoMediaId: LOGO(160, "#1f4e79") } },
  trust: { entry: "part-trust", props: { items: [{ icon: "✓", text: "Details checked" }, { icon: "✓", text: "Kept private" }], layout: "horizontal", dyn: { trust_look: { show: "both", logos } } } },
  reviews: { entry: "part-reviews", props: { reviews, stars_shown: true, layout: "carousel", card: "outline" } },
  "reviews-grid": { entry: "part-reviews", props: { reviews, stars_shown: true, layout: "grid", card: "outline" } },
  iconlist: { entry: "part-iconlist", props: { role: "body", text: "First benefit\nSecond benefit\nThird benefit\nFourth benefit", dyn: { icon_list: { items: ["First", "Second", "Third", "Fourth"].map(t => ({ icon: { kind: "tick" }, title: t + " benefit", line: "A short line" })) } } } },
  table: { entry: "part-table", props: { columns: ["Item", "Count"], rows: [["Options", "3"], ["Steps", "5"], ["Days", "7"]].map(r => r.map(text => ({ text }))) } },
  divider: { entry: "part-divider", props: { variant: "line", size: "s" } },
};
export const content = (w: World, one: One): { id: string; json: Obj; part: Obj } => {
  const id = /sections\/([^/?#]+)/.exec(one.edit)![1]!, row = (w.s.db as any).prepare("SELECT content_json AS j FROM leadgen_sections WHERE public_id = ?").get(id);
  const json = JSON.parse(row.j); return { id, json, part: json.components.find((c: Obj) => c.question_id === one.q) };
};
/** Straight into the store, as an older Save left it. */
export function setUp(w: World, one: One, name: string) {
  const { id, json, part } = content(w, one), s = SETUPS[name]!, db = w.s.db as any;
  part.props = structuredClone(s.props); delete part.layout; delete part.design_overrides; delete part.look;
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(json), id);
  for (const [k, v] of Object.entries(s.record ?? {})) db.prepare(`UPDATE leadgen_sections SET ${k} = ? WHERE public_id = ?`).run(v, id);
}

/* ---------- what a person sees, frame by frame ---------- */
/** Every leaf with words, every picture: when it is first seen (half opaque) and each text it held, in seconds of the page's own clock. */
export const LOG = (q: string) => `(()=>{const W=window;if(W.__log||W===top&&/\\/admin/.test(location.pathname))return;const L=W.__log={leaves:[],began:null};const ids=new Map();
  const part=()=>[...document.querySelectorAll('[data-question-id="${q}"],[data-lg-dyn-id="${q}"]')].find((e,i,l)=>!l.some(x=>x!==e&&x.contains(e)));W.__part=part;
  const R=e=>e.getBoundingClientRect();const own=e=>[...e.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join("").replace(/\\s+/g," ").trim();
  const sight=e=>{let o=1;for(let a=e;a&&a.nodeType===1;a=a.parentElement){const s=getComputedStyle(a);if(s.display==="none"||s.visibility!=="visible")return 0;o*=+s.opacity}return o};W.__sight=sight;
  const drawn=e=>!e.matches("svg")||R(e).width>1&&![...e.querySelectorAll("*")].some(x=>{const c=getComputedStyle(x),d=parseFloat(c.strokeDasharray);return d>0&&parseFloat(c.strokeDashoffset)>d/2});W.__again=()=>{ids.clear();L.leaves.length=0};const step=()=>{const p=part(),t=performance.now()/1000;if(p){if(L.began===null&&sight(p)>.5)L.began=t;
    for(const e of [p,...p.querySelectorAll("*")]){if(e.matches("style,script"))continue;const w=e.matches("img")?"img "+(e.alt||""):e.matches("svg")?"svg":!e.children.length&&!own(e)&&parseFloat(getComputedStyle(e).borderTopWidth)>0?"line "+R(e).left.toFixed(1)+" "+R(e).width.toFixed(1):own(e);if(!w&&!ids.has(e))continue;let r=ids.get(e);if(!r){r={tag:e.tagName,first:null,texts:[]};ids.set(e,r);L.leaves.push(r)}
      if(r.first===null&&sight(e)>.5&&drawn(e))r.first=+t.toFixed(3);const l=r.texts[r.texts.length-1];if(!l||l[1]!==w)if(r.texts.length<400)r.texts.push([+t.toFixed(3),w])}}
    requestAnimationFrame(step)};step()})()`;
/** The logos are files of the store: the test itself serves them, each with its own colour and width. */
export const pictures = (p: Tab) => p.context().route(/fc0a5e52-3d12-4557-9113-19d69849f/, (r: any) => { const w = +/9849f(\d+)\.png/.exec(r.request().url())![1]!;
  return r.fulfill({ contentType: "image/svg+xml", body: decodeURIComponent(LOGO(w, w === 120 ? "#d02020" : w === 140 ? "#1f4e79" : "#208040").split(",")[1]!) }); });
export async function visitPage(w: World, one: One, width: number, seconds = 0, arm?: string): Promise<Tab> {
  const p = await w.s.open(width, 844) as Tab; await pictures(p);
  await p.context().addInitScript(LOG(one.q)); if (arm) await p.context().addInitScript(arm);
  await p.goto(`https://one.test/lg/${one.slug}`); await p.locator(`#lg-funnel-root[data-lg-ready="1"]`).waitFor({ state: "attached" });
  await p.waitForFunction("window.__log&&window.__log.began!==null", undefined, { timeout: 15_000 }).catch(() => {});
  await p.waitForTimeout(600 + seconds * 1000);
  return p;
}

/* ---------- the measures: what the eye gets, never a mark of the page's own ---------- */
const EYE = `const e=window.__part();if(!e)return null;const Q=s=>[...e.querySelectorAll(s)].filter(x=>x.checkVisibility()),cs=x=>getComputedStyle(x),R=x=>x.getBoundingClientRect(),all=()=>[e,...Q("*")];
  const px=c=>{const k=document.createElement("canvas");k.width=k.height=1;const g=k.getContext("2d",{willReadFrequently:true});g.fillStyle="#fff";g.fillRect(0,0,1,1);g.fillStyle=c;g.fillRect(0,0,1,1);return "#"+[...g.getImageData(0,0,1,1).data].slice(0,3).map(v=>v.toString(16).padStart(2,"0")).join("")};
  const own=x=>[...x.childNodes].filter(n=>n.nodeType===3).map(n=>n.data).join("").trim(),leaf=t=>all().find(x=>own(x).includes(t)),clear=c=>/^(transparent|rgba\\(0, 0, 0, 0\\))$/.test(c);
  const box=()=>all().find(x=>!clear(cs(x).backgroundColor)),L=window.__log.leaves,wait=n=>new Promise(r=>setTimeout(r,n)),perRow=l=>l.filter(x=>Math.abs(R(x).top-R(l[0]).top)<3).length;
  const first=w=>{const h=w.map(t=>L.filter(l=>l.first!==null&&l.texts.some(x=>x[1].includes(t))).map(l=>l.first)),from=h[0]?.at(-1)??0;return h.map(l=>l.find(x=>x>=from-.05)??l.at(-1)??null)},steps=a=>a.slice(1).map((t,i)=>+(t-a[i]).toFixed(2));
  const icons=()=>L.filter(l=>l.texts[0]?.[1]==="svg").map(l=>l.first);
  // Every number of the part: when it leaves its lowest value, when it stands on its last one, how far it is halfway.
  const counts=()=>{const out=[];for(const l of L){const rows=l.texts.map(([t,w])=>[t,(w.match(/\\d[\\d,]*/g)||[]).map(n=>+n.replace(/,/g,""))]).filter(r=>r[1].length);if(!rows.length)continue;
    for(let i=0;i<rows.at(-1)[1].length;i++){const s=rows.map(r=>[r[0],r[1][i]]).filter(r=>r[1]!==undefined),end=s.at(-1)[1],from=Math.min(...s.map(r=>r[1]));if(from===end)continue;
      const low=s.findIndex(r=>r[1]===from),a=s.findIndex((r,k)=>k>low&&r[1]>from),z=s.findIndex((r,k)=>k>low&&r[1]===end),mid=(s[a][0]+s[z][0])/2,half=s.filter(r=>r[0]<=mid).at(-1)[1];
      out.push({end,from,starts:s[a][0],stops:s[z][0],takes:+(s[z][0]-s[a][0]).toFixed(2),half:+((half-from)/(end-from)).toFixed(2)})}}return out.sort((a,b)=>a.end-b.end)};
  const typed=()=>{const at=[...new Set(L.flatMap(l=>[l.first??0,...l.texts.map(x=>x[0])]))].sort((a,b)=>a-b),n=t=>L.reduce((s,l)=>s+(l.first!==null&&l.first<=t?(l.texts.filter(x=>x[0]<=t).at(-1)?.[1].length??0):0),0),full=n(1e9);return new Set(at.map(n).filter(x=>x>0&&x<full)).size};
  const line=()=>{const l=L.find(l=>/^line /.test(l.texts[0]?.[1]));return l?l.texts.map(x=>x[1].split(" ").slice(1).map(Number)):[]};
  const star=()=>{const x=Q("[data-lg-rating-star]")[0]??Q("svg")[0],s=x?.querySelector("svg")??x;return x?{box:clear(cs(x).backgroundColor)?null:px(cs(x).backgroundColor),ink:px(cs(s).color)}:null};
  const turn=async()=>{const s=Q("[data-lg-slide]"),n=[...e.querySelectorAll("button")].filter(b=>b.checkVisibility()),b=n.find(x=>/next/i.test(x.getAttribute("aria-label")||own(x)))??n[1];if(!s.length||!b)return {none:"no way to the next card: "+n.map(x=>x.getAttribute("aria-label")||own(x)).join()};
    const now=()=>s.map(x=>[+cs(x).opacity,Math.round(R(x).left),Math.round(R(x).top)]).join("|"),t0=performance.now(),log=[[0,now()]];b.click();while(performance.now()-t0<2600){await new Promise(requestAnimationFrame);const v=now();if(v!==log.at(-1)[1])log.push([(performance.now()-t0)/1000,v])}
    const v=log.map(l=>l[1].split("|").map(x=>x.split(",").map(Number))),range=k=>Math.max(...s.map((_,i)=>new Set(v.map(r=>r[i][k])).size));return {frames:log.length,takes:+((log.at(-1)[0]-(log[1]?.[0]??0)).toFixed(2)),fades:range(0),across:range(1),up:range(2)}};`;
export const see = (f: { evaluate(s: string): Promise<unknown> }, m: string) => f.evaluate(`(async()=>{try{${EYE} return (${m})??null}catch(x){return "can't be measured: "+x.message}})()`);
/** Every painted piece of the part, for "as before the first press". */
export const DRAWN = `all().map(x=>[x.tagName,own(x),...["width","height"].map(k=>Math.round(R(x)[k])),Math.round(R(x).left),px(cs(x).color),px(cs(x).backgroundColor),cs(x).fontSize,cs(x).fontWeight,cs(x).borderTopWidth,cs(x).textDecorationLine].join(" "))`;

/* ---------- the side panel ---------- */
const FIND = `const root=document.querySelector("${panel}"),seen=e=>e.checkVisibility(),low=t=>(t||"").toLowerCase().replace(/[-\\s]+/g," ").trim();
  root.querySelectorAll("details:not([open])").forEach(d=>{d.open=true});
  const find=(id,name,choices)=>{const c=[...root.querySelectorAll('[data-insp-control="'+id+'"]')].find(seen);if(c&&(c.querySelector("[data-insp-option]")||!c.querySelector('[data-dyn-group]')||/when-shown$/.test(id)))return c;
    const l=[...root.querySelectorAll("label,.form-label")].filter(seen).find(e=>low(e.innerText).startsWith(low(name))||choices.some(x=>low(e.innerText)===low(x)));return l?.closest(".form-group")??null};
  const state=c=>{const b=[...c.querySelectorAll("[data-insp-option]")].filter(seen);if(b.length)return b.filter(x=>x.getAttribute("aria-pressed")==="true"||x.getAttribute("aria-checked")==="true").map(x=>x.dataset.inspOption).join("+");
    const s=[...c.querySelectorAll("select")].find(seen);if(s)return s.selectedOptions[0]?.text??"";const k=c.querySelector("input[type=checkbox]");if(k)return k.checked;return c.querySelector("input")?.value??""};`;
export interface Row { id: string; name: string; choices: unknown[]; path: string; stored?: unknown[]; m: string; ok: (v: any[], base: any, swatch: string[]) => boolean; only?: 390 | 1280; canvas?: false; tells: string; /** a count or typing: the canvas shows these end words */ words?: string[] }
export const here = (p: Ed, r: Row, more = "state(c)") => js<any>(p, `(()=>{${FIND} const c=find(${N(r.id)},${N(r.name)},${N(r.choices.filter(x => typeof x === "string"))});return c?${more}:null})()`);
export const tab = async (p: Ed, r: Row) => { const b = p.locator(`${panel} [data-insp-tab-btn="${r.id.includes("/animation/") ? "Animation" : "Style"}"]`).filter({ visible: true }).first(); if (await b.getAttribute("aria-selected") !== "true") { await b.click(); await p.waitForTimeout(150); } if (await js<number>(p, `(()=>{const l=[...document.querySelectorAll("${panel} details:not([open])")].filter(d=>d.checkVisibility());l.forEach(d=>{d.open=true});return l.length})()`)) await p.waitForTimeout(300); };
const hand = async (p: Ed, r: Row, what: string) => (await p.evaluateHandle(`(()=>{${FIND} const c=find(${N(r.id)},${N(r.name)},${N(r.choices.filter(x => typeof x === "string"))});return c&&(${what})||null})()`)).asElement() as any;
/** One press as a person makes it: a choice, a switch, a box, a colour from the list. Gives the colour the panel shows. */
export async function press(p: Ed, r: Row, v: unknown, key = false): Promise<string> {
  await tab(p, r);
  if (await here(p, r) === null) throw new Error(`not in the panel${await js(p, `!!document.querySelector(${N(`[data-insp-control="${r.id}"]`)})`) ? " (it lies there hidden)" : ""}; there stand ${await js<string>(p, `(()=>{${FIND} return [...root.querySelectorAll(".form-label")].filter(seen).map(e=>e.innerText.trim()).join(", ")})()`)}`);
  let h: any;
  if (typeof v === "number") { h = await hand(p, r, `[...c.querySelectorAll("input[type=number]")].find(seen)`); if (!h) throw new Error("no box for a number"); await h.fill(String(v)); await p.keyboard.press("Tab"); }
  else if (typeof v === "boolean") { h = await hand(p, r, `c.querySelector("input[type=checkbox]")`); if (!h) throw new Error("no switch"); if (await h.isChecked() !== v) await (key ? h.press("Space") : h.evaluate((e: any) => (e.closest("label") ?? e).click())); }
  else if ((h = await hand(p, r, `[...c.querySelectorAll("[data-insp-option]")].find(x=>seen(x)&&x.dataset.inspOption===${N(v)})`))) await (key ? h.press("Space") : h.click());
  else if ((h = await hand(p, r, `[...c.querySelectorAll("select")].find(s=>seen(s)&&[...s.options].some(o=>o.text.trim()===${N(v)}))`))) await h.selectOption({ label: v as string });
  else if ((h = await hand(p, r, `c.querySelector("input[type=checkbox]")`))) { if (await h.isChecked() !== (v === "Count one after another")) await h.click(); }
  else throw new Error(`the choice ${N(v)} isn't offered; there stands ${await here(p, r, "c.innerText.replace(/\\s+/g,' ').slice(0,160)")}`);
  await p.waitForTimeout(250); await quiet(p);
  return String(await here(p, r, `c.querySelector("input[type=color]")?.value??""`));
}
/** Manager's decision 2: a Reset in sight is pressed (then nothing may be left); where none stands, the first choice (then the page
 *  must draw as before, and what is left in the store goes to LEFT.md). Gives which of the two it was; "gone" = the setting left with another. */
export async function back(p: Ed, r: Row, first: unknown): Promise<"reset" | "first" | "gone"> {
  await tab(p, r); if (await here(p, r) === null) return "gone";
  const h = await hand(p, r, `(()=>{for(let a=c,n=0;a&&n<3&&a!==root;a=a.parentElement,n++){if(n&&a.querySelectorAll("[data-insp-control]").length>1)break;const b=[...a.querySelectorAll("[data-look-reset],button")].find(x=>seen(x)&&(x.matches("[data-look-reset]")||/^(\u21ba|reset)/i.test(x.innerText.trim()||x.getAttribute("aria-label")||"")));if(b)return b}return null})()`);
  if (h) { await h.click(); await p.waitForTimeout(250); await quiet(p); return "reset"; }
  if (typeof first === "string" && /^[\d.]*$/.test(first) && typeof r.choices.find(x => x !== undefined) === "number") { const b = await hand(p, r, `c.querySelector("input[type=number]")`); await b.fill(first); await p.keyboard.press("Tab"); await quiet(p); return "first"; }
  await press(p, r, first === "" || first === null ? await here(p, r, `[...c.querySelectorAll("[data-insp-option]")].find(seen)?.dataset.inspOption??c.querySelector("select")?.options[0]?.text??""`) : first); return "first";
}
export const canvasFrame = async (p: Ed) => (await (await p.locator(phone).elementHandle())!.contentFrame())!;
export const flat = (o: unknown, at = "", out: Record<string, unknown> = {}): Record<string, unknown> => { if (o && typeof o === "object" && (Object.keys(o).length || !at.endsWith("count_up"))) for (const [k, v] of Object.entries(o)) flat(v, at ? at + "." + k : k, out); else out[at] = o && typeof o === "object" ? "{}" : o; return out; };

/* ---------- the table : choices round by round (undefined = not touched), where stored ("*" = anything), the measure ---------- */
const no = undefined, any = "*", D = "props.dyn.", near = (a: number, b: number, d: number) => Math.abs(a - b) <= d, rgb = (c: string) => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
const far = (c: string) => rgb(c).reduce((s, v) => s + 255 - v, 0), same = (a: string, b: string) => !!a && !!b && rgb(a).every((v, i) => near(v, rgb(b)[i]!, 3));
const by = (v: any[] | null, end: number) => (v ?? []).find(x => x.end === end), row = (id: string, name: string, choices: unknown[], path: string, stored: unknown[] | undefined, tells: string, m: string, ok: Row["ok"], more: Partial<Row> = {}): Row => ({ id, name, choices, path, stored, tells, m, ok, ...more });
const twoColours: Row["ok"] = (v, _b, s) => same(v[0], s[0]!) && same(v[1], s[1]!) && v[0] !== v[1], spaced = (v: number[] | null, gap: number, d = .15) => !!v?.length && v.every(x => near(x, gap, d)), oneByOne = (v: number[] | null) => !!v?.length && v.every(x => x > .05);
const counting = (part: string, a: number, b: number, last: unknown[]): Row[] => { const c = `part-${part}/animation/`, d = D + "count_up"; return [
  row(c + "count-up-when-shown", "Count up", [true, no, ...last], d, no, "both numbers count and end on the right one", "counts()", v => !!by(v[0], a) && !!by(v[0], b)),
  row(c + "count-up-from", "Count up from", [20, 60], d + ".from", [20, 60], "the lowest number seen", "counts()", v => near(by(v[0], b)?.from ?? -9, 20, 2) && near(by(v[1], b)?.from ?? -9, 60, 2)),
  // Manager's decision 3: with numbers in turn the time is for all numbers together (round 3: first start to last stop).
  row(c + "count-up-time", "Count up time", [1, 2], d + ".seconds", [1, 2], "seconds a number counts; in turn all of them together", "counts()", v => near(by(v[0], b)?.takes ?? 0, 1, .4) && near(by(v[1], a)?.takes ?? 0, 2, .6) && near((by(v[2], b)?.stops ?? 0) - (by(v[2], a)?.starts ?? 0), 2, .6)),
  row(c + "several-numbers", "Several numbers", ["Count together", no, "Count one after another"], d + ".in_turn", [any, no, true], "together: both start at once; in turn: the second starts when the first has ended", "counts()", v => near(by(v[0], a)?.starts ?? -9, by(v[0], b)?.starts ?? 9, .2) && (by(v[2], b)?.starts ?? -9) >= (by(v[2], a)?.stops ?? 99) - .15),
  row(c + "speed", "Speed", ["Steady", "Slows at the end"], d + ".speed", [any, any], "how far at half time: half, then clearly more", "counts()", v => near(by(v[0], b)?.half ?? 0, .5, .08) && (by(v[1], b)?.half ?? 0) > .62)].map(r => ({ ...r, words: [String(a), String(b)] })); };
const boxed = (part: string): Row[] => { const c = `part-${part}/style/`, d = D + "text_look.", bg = "(x=>x&&px(cs(x).backgroundColor))(box())"; return [
  row(c + "background", "Background", ["Soft box in a theme colour"], d + "background", ["soft_box_theme_colour"], "a box is painted", bg, (v, b) => !!v[0] && !b),
  row(c + "box-strength", "Box strength", ["Light tint", "Solid"], d + "box_strength", [any, "solid"], "Solid stands out more", bg, v => far(v[1]) > far(v[0]) + 60),
  row(c + "box-colour", "Box colour", ["Accent", "Brand"], d + "box_colour", [any, any], "the solid box has the colour the panel shows", bg, (v, _b, s) => same(v[1], s[1]!) && v[0] !== v[1]),
  row(c + "box-width", "Box width", ["Part width", "Hug the words"], d + "box_width", [any, "fit_content"], "narrower than before", "(x=>x&&R(x).width)(box())", v => v[1] < v[0] - 8)]; };
const appear = (w: string[]) => `steps(first(${N(w)}))`, line = `all().find(x=>!x.children.length&&parseFloat(cs(x).borderTopWidth)>0)`, pic = `(Q("img")[0]??e)`, big = `cs(Q("strong")[0])`, link = (m: string) => `(x=>x&&${m})(Q("a")[0])`;
const H = "part-highlight/", P = "part-picture/style/", T = "part-trust/", V = "part-reviews/", I = "part-iconlist/", HS = D + "highlight_style.";
// Legal: ‘Links’ stands hidden in the panel and shares its path with ‘Link colour’, which proves it.
export const TABLE: Record<string, Row[]> = {
  text: [...boxed("text"), ...counting("text", 120, 480, [no, false]), row("part-text/animation/words-appear", "Words appear", [no, no, no, "Typed out"], D + "text_motion.words_appear", [no, no, no, "typed_out"], "part of the words stands before all do", "typed()", v => v[3] >= 3, { words: ["Between 120 and 480 points."] })],
  headline: [row("part-headline/animation/count-up-when-shown", "Count up", [true], D + "count_up", no, "counts, ends on 480", "counts()", v => !!by(v[0], 480))],
  subheadline: [row("part-subheadline/animation/count-up-when-shown", "Count up", [true], D + "count_up", no, "counts, ends on 480", "counts()", v => !!by(v[0], 480)), row("part-subheadline/animation/count-up-time", "Count up time", [1, 2], D + "count_up.seconds", [1, 2], "seconds it counts", "counts()", v => near(by(v[0], 480)?.takes ?? 0, 1, .4) && near(by(v[1], 480)?.takes ?? 0, 2, .6))],
  legal: [row("part-legal/style/link-decoration", "Link decoration", ["None", "Underlined"], D + "legal.decoration", ["none", any], "the line under the link", link("cs(x).textDecorationLine"), v => v[0] === "none" && v[1] === "underline"),
    row("part-legal/style/link-colour", "Link colour", ["Accent", "Brand"], D + "legal.link_colour", [any, any], "the colour the panel shows", link("px(cs(x).color)"), twoColours)],
  highlight: [...counting("highlight", 150, 300, []),
    row(H + "style/number-size", "Number size", ["Large", "Huge"], HS + "number_size", [any, any], "Huge larger", `parseFloat(${big}.fontSize)`, v => v[1] > v[0] + 4),
    row(H + "style/exact-number-size", "Exact number size", [no, no, 70], HS + "number_size_px", [no, no, 70], "70 px", `parseFloat(${big}.fontSize)`, v => near(v[2], 70, 1)),
    row(H + "style/number-weight", "Number weight", ["Regular", "Black"], HS + "number_weight", [any, any], "Black heavier", `+${big}.fontWeight`, v => v[1] > v[0] + 300),
    row(H + "style/label-position", "Label position", ["Above the number", "Beside it"], HS + "label_position", [any, any], "above, then beside", `(()=>{const l=R(leaf("Points")),n=R(Q("strong")[0]);return l.bottom<=n.top+3?"above":l.top>=n.bottom-3?"under":"beside"})()`, (v, b) => b === "under" && v[0] === "above" && v[1] === "beside"),
    row(H + "style/tiles-per-row", "Tiles per row", ["2", "4", "1 (stacked rows)"], "props.tiles_per_row", [2, 4, 1], "tiles in the first row", `perRow(Q("[data-hl-tile]"))`, v => N(v) === "[2,4,1]"),
    row(H + "style/inside-a-tile", "Inside a tile", ["Label above, value with icon", "Value over label"], "props.inside_tile", ["label_above_value_icon", any], "label above the value, then under it", `R(leaf("Age")).top<R(leaf("42")).top`, v => v[0] === true && v[1] === false),
    row(H + "style/tile-labels", "Tile labels", ["Aa", "CAPITALS, spaced"], HS + "tile_labels", [any, any], "small letters, then capitals", `cs(leaf("Age")).textTransform`, v => v[0] !== "uppercase" && v[1] === "uppercase"),
    row(H + "style/panel-colour", "Panel colour", ["Accent", "Second brand"], "props.panel_colour", [any, any], "the colour the panel shows", "(x=>x&&px(cs(x).backgroundColor))(box())", twoColours),
    row(H + "animation/tiles-appear", "Tiles appear", ["One by one", no, "All at once"], HS + "tiles_appear", ["one_by_one", no, any], "seconds from tile to tile", appear(["Age", "Goal", "Days", "Steps"]), v => oneByOne(v[0]) && spaced(v[2], 0, .06)),
    row(H + "animation/gap-between-tiles", "Gap between tiles", [.3, .7], HS + "tile_gap_s", [.3, .7], "seconds from tile to tile", appear(["Age", "Goal", "Days", "Steps"]), v => spaced(v[0], .3) && spaced(v[1], .7))],
  picture: [row(P + "exact-height", "Exact height", [120, 200], "design_overrides", no, "height", `R(${pic}).height`, v => near(v[0], 120, 1) && near(v[1], 200, 1)), row(P + "exact-width", "Exact width", [160, 240, 900], "design_overrides", no, "width", `R(${pic}).width`, v => near(v[0], 160, 1) && near(v[1], 240, 1)),
    row(P + "allow-picture-past-padding", "Extend past padding", [no, no, no, true], D + "picture.extend_to_frame", [no, no, no, true], "the 900 px picture reaches further out", `R(${pic}).width`, v => v[3] > v[2] + 4),
    row(P + "fit", "Fit", ["Whole picture", "Fill the box"], "props.image_fit", ["contain", "cover"], "whole, then filling", `cs(${pic}).objectFit`, v => v[0] === "contain" && v[1] === "cover"),
    row(P + "border", "Border", ["Brand", "Accent"], "design_overrides.border_color", ["brand", "accent"], "a line, another colour each", `(x=>x&&px(cs(x).borderTopColor))(all().find(x=>parseFloat(cs(x).borderTopWidth)>0))`, (v, b) => !b && !!v[0] && !!v[1] && v[0] !== v[1]),
    row(P + "shadow", "Shadow", ["Soft", "None"], D + "picture.shadow", ["soft", any], "a shadow, then none", `all().map(x=>cs(x).boxShadow).find(s=>s!=="none")??""`, v => !!v[0] && !v[1]),
    row("part-picture/animation/picture-motion", "Picture motion", ["Slow zoom", "None"], D + "motion.picture_motion", ["slow_zoom", any], "the picture grows while one looks", `await (async()=>{const x=${pic},a=R(x).width;await wait(1500);return Math.abs(R(x).width-a)})()`, v => v[0] > .1 && v[1] < .05)],
  // Judged with the visitor at 900 px, where the padding is widest; the 900 px picture is part of the set-up.
  "picture-wide": [row(P + "exact-width", "Exact width", [900], "design_overrides", no, "set-up only", `R(${pic}).width`, () => true),
    row(P + "allow-picture-past-padding", "Extend past padding", [no, true], D + "picture.extend_to_frame", [no, true], "the 900 px picture reaches further out", `R(${pic}).width`, v => v[1] > v[0] + 4)],
  "picture-column": [row(P + "column-width", "Column width", ["Edge to edge", no, "Inside padding"], D + "picture.column_width", ["edge", no, "content"], "edge to edge is wider", "R(e).width", v => v[0] > v[2] + 4),
    row(P + "column-side-space", "Column side space", [8, 32], D + "picture.column_inset", [8, 32], "24 px more at the side", "R(e).left", v => near(v[1] - v[0], 24, 2)),
    row(P + "height-on-desktop", "Height on desktop", [150, 260], D + "picture.desktop_height_px", [150, 260], "height at 1280, nothing at 390", `R(${pic}).height`, v => near(v[0], 150, 1) && near(v[1], 260, 1), { only: 1280 })],
  trust: [...boxed("trust"), row(T + "style/box-shape", "Box shape", ["Pill", "Box"], D + "text_look.box_shape", ["pill", any], "round ends, then not", "(x=>x&&parseFloat(cs(x).borderTopLeftRadius)>=R(x).height/2-1)(box())", v => v[0] === true && v[1] === false),
    row(T + "style/font", "Font", ["System sans", "Theme"], D + "text_look.font", ["system_sans", any], "another font, then the first", `cs(leaf("Details checked")).fontFamily`, (v, b) => v[0] !== b && v[1] === b),
    row(T + "style/logo-height", "Logo height", ["Small", "Medium", "Large"], D + "trust_look.logo_height", [any, any, any], "each higher than the one before", `Q("img").map(x=>R(x).height)`, v => [0, 1, 2].every(i => v[0][i] > 5 && v[1][i] > v[0][i] && v[2][i] > v[1][i])),
    row(T + "style/logos", "Logos", ["Greyed out", "Original colours"], D + "trust_look.logo_colour", ["greyed_out", any], "grey, then in colour", `Q("img").map(x=>/grayscale/.test(cs(x).filter)?"grey":"colour").join()`, v => /^grey/.test(v[0]) && /^colour/.test(v[1])),
    row(T + "style/badges-look", "Badges look", ["One per line", "Pills", "Side by side"], "props.layout", ["stacked", any, any], "under one another, then beside", `Math.abs(R(leaf("Details checked")).top-R(leaf("Kept private")).top)<3`, v => v[0] === false && v[2] === true),
    row(T + "animation/logos", "Logos", ["Scroll slowly in a loop", "Still"], D + "trust_look.logos_motion", ["scroll_loop", any], "px the first logo moves in a second", `await (async()=>{const x=Q("img")[0];if(!x)return null;const a=R(x).left;await wait(1000);return Math.abs(R(x).left-a)})()`, v => v[0] >= 3 && v[1] === 0)],
  reviews: [row(V + "style/more-style/star-colour", "Star colour", ["Accent", "Brand"], "props.star_colour", [any, any], "the colour the panel shows", "star()", (v, _b, s) => [0, 1].every(i => same(v[i].box, s[i]!) || same(v[i].ink, s[i]!))), row(V + "style/more-style/star-style", "Star style", ["Unboxed", "Boxed"], "props.star_style", ["unboxed", any], "no box, then a box", "star()", v => !v[0].box && !!v[1].box),
    row(V + "style/more-style/star-position", "Star position", ["Beside name", "Separate row"], "props.star_place", ["inline", any], "in one line with the name, then not", `(()=>{const a=R(Q("[data-lg-rating-star]")[0]),b=R(leaf("Reviewer A"));return Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>4})()`, v => v[0] === true && v[1] === false),
    row(V + "style/more-style/name", "Name", ["Above, with photo", "Under the text"], "props.name_place", ["above_photo", any], "above the text, then under", `R(leaf("Reviewer A")).top<R(leaf("The steps were")).top`, v => v[0] === true && v[1] === false),
    row(V + "animation/more-motion/next-card-peeks-in", "Peek next card", [false, no, true], "", no, "px of the next card in sight", `(()=>{const s=Q("[data-lg-slide]"),b=s[1]&&R(s[1]),c=R(e);return b?Math.max(0,Math.min(b.right,c.right)-Math.max(b.left,c.left)):0})()`, v => v[0] < 1 && v[2] > 4),
    row(V + "animation/more-motion/slide-change", "Slide change", ["Fade", "Slide across"], "", no, "fades, then comes from the side", "await turn()", v => v[0].fades > 3 && v[1].across > 3, { canvas: false }), row(V + "animation/more-motion/slide-change-takes", "Slide change takes", [.4, 1.2], "", no, "seconds of the change", "await turn()", v => near(v[0].takes, .4, .2) && near(v[1].takes, 1.2, .35), { canvas: false })],
  "reviews-grid": [row(V + "style/more-style/columns-on-desktop", "Columns on desktop", ["1", "3"], "props.columns_desktop", [1, 3], "cards in the first row at 1280, nothing at 390", `perRow(Q("[data-lg-review-card]"))`, v => v[0] === 1 && v[1] === 3, { only: 1280 })],
  iconlist: [row(I + "style/columns-on-phones", "Columns on phones", ["2", "1"], D + "icon_list.columns_phones", [2, 1], "items in the first row at 390, nothing at 1280", `perRow(Q("[role=listitem]"))`, v => v[0] === 2 && v[1] === 1, { only: 390 }), row(I + "style/icon-size", "Icon size", ["Small", "Large"], D + "icon_list.icon_size", ["small", "large"], "Large larger", `R(Q("svg")[0]).width`, v => v[1] > v[0] + 2),
    row(I + "animation/items-appear", "Items appear", ["One by one", no, "All at once"], D + "icon_list_style.items_appear", ["one_by_one", no, any], "seconds from item to item", appear(["First benefit", "Second benefit", "Third benefit"]), v => oneByOne(v[0]) && spaced(v[2], 0, .06)), row(I + "animation/gap-between-items", "Gap between items", [.3, .7], D + "icon_list_style.gap_s", [.3, .7], "seconds from item to item", appear(["First benefit", "Second benefit", "Third benefit"]), v => spaced(v[0], .3) && spaced(v[1], .7)),
    row(I + "animation/ticks", "Ticks", [no, no, "Tick in one by one"], D + "icon_list.ticks", [no, no, "tick_one_one"], "seconds from tick to tick", "steps(icons())", v => oneByOne(v[2]))],
  table: [row("part-table/style/last-column", "Last column", ["Bold", "Bold, coloured"], "props.last_column", [any, any], "bolder, then in another colour too", `["Options","3"].map(t=>[+cs(leaf(t)).fontWeight,px(cs(leaf(t)).color)])`, v => v[0][1][0] > v[0][0][0] && v[1][1][0] > v[1][0][0] && v[1][1][1] !== v[0][1][1]), row("part-table/animation/rows-appear", "Rows appear", ["One by one", "All at once"], "props.rows_appear", ["one_by_one", any], "seconds from row to row", appear(["Options", "Steps", "Days"]), v => oneByOne(v[0]) && spaced(v[1], 0, .06))],
  divider: [row("part-divider/style/line", "Line", ["Thin", "Dashed", "Thick"], D + "divider_look.line", ["thin", "dashed", "thick"], "thin, dashes, thicker", `(x=>[parseFloat(cs(x).borderTopWidth),cs(x).borderTopStyle])(${line})`, v => v[0][1] === "solid" && v[1][1] === "dashed" && v[2][0] > v[0][0]),
    row("part-divider/style/line-width", "Line width", ["Short, centred", "Full"], D + "divider_look.line_width", ["short_centred", "full"], "share of the part's width; middle off by", `(x=>[R(x).width/R(e).width,R(x).left+R(x).width/2-R(e).left-R(e).width/2])(${line})`, v => v[0][0] < .8 && near(v[0][1], 0, 2) && v[1][0] > .97),
    row("part-divider/animation/line-draws-in", "Line draws in", ["From the left", "From the centre", "No"], D + "motion.line_draws", ["left", any, any], "grows with its left end, then its middle, standing still; then doesn't grow", "line()", v => { const g = (l: number[][], f: (x: number[]) => number) => { const low = l.reduce((k, x, i) => x[1]! < l[k]![1]! ? i : k, 0), way = l.slice(low), end = l.at(-1)!; return way.length > 3 && way[0]![1]! < end[1]! * .6 && way.every(x => near(f(x), f(end), end[1]! * .1)); };
      return g(v[0], x => x[0]!) && g(v[1], x => x[0]! + x[1]! / 2) && v[2].every((x: number[]) => x[1]! > v[2].at(-1)[1] * .9); })],
};

/* ---------- the walk: from the press to the store, the reloaded panel, the canvas and the visitor's page, and back ---------- */
const ENTRY_SECONDS: Record<string, number> = { text: 5, headline: 2.5, subheadline: 3, highlight: 5, iconlist: 4, table: 3.5, divider: 2.5 };
export interface Shot { name: string; round: number; of: "visitor" | "panel" }
export interface Way { rows?: string[]; without?: string[]; fault?: "no effect" | "leftover"; shots?: Shot[]; look?: (p: Ed, w: World, one: One, again: () => Promise<unknown>) => Promise<string[]>; /** the visitor's width, where it is another than the editor's */ at?: number; play?: boolean }
const drawnName = (r: Row) => `${r.id.includes("/animation/") ? "Animation" : "Style"} ‘${r.name}’`;
const brief = (v: unknown) => (N(v) ?? "nothing").slice(0, 330);
export async function walk(w: World, scene: string, width: number, way: Way = {}): Promise<string[]> {
  const one = w.parts.get(SETUPS[scene]!.entry)!, seconds = ENTRY_SECONDS[scene] ?? 1, dir = picsDir();
  const rows = TABLE[scene]!.filter(r => (!way.rows || way.rows.some(x => r.id.endsWith("/" + x))) && !way.without?.some(x => r.id.endsWith("/" + x)));
  const rounds = Math.max(...rows.map(r => r.choices.length)), miss = new Map<Row, string[]>(rows.map(r => [r, []])), all: string[] = [];
  const say = (r: Row, t: string) => { miss.get(r)!.push(t); }, order = [...rows].sort((a, b) => +(a.canvas === false) - +(b.canvas === false));
  const measure = async (f: { evaluate(s: string): Promise<unknown> }, list: Row[]) => { const seen = new Map<string, unknown>(); for (const r of list) if (!seen.has(r.m)) seen.set(r.m, await see(f, r.m)); return seen; };
  const arm = way.fault === "no effect" ? `(()=>{const go=()=>{const e=window.__part?.();for(const x of e?[e,...e.querySelectorAll("*")]:[])if(parseFloat(getComputedStyle(x).borderTopWidth)>0){x.style.setProperty("border-top-style","solid","important");x.style.setProperty("border-top-width","1px","important")}requestAnimationFrame(go)};go()})()` : undefined;
  // Manager's decision 1: the canvas runs no scripts by design (script-src 'none'): nothing counts or types there by itself, it shows the right END words.
  const ends = async (r: Row, wait: number) => { for (let t = 0; ; t += 250) { const now = String(await see(await canvasFrame(p) as never, `e.innerText.replace(/\\s+/g," ").trim()`)); if (r.words!.every(x => now.includes(x))) return ""; if (t >= wait) return `the canvas shows ${brief(now)}, not the end words ${brief(r.words)}`; await p.waitForTimeout(250); } };
  const visitor = async (shot?: string) => { const p = await visitPage(w, one, way.at ?? width, seconds, arm); try { const drawn = await see(p, DRAWN) as string[]; if (shot && dir) await p.screenshot({ path: `${dir}/${shot}-${width}.png` }); return { drawn, m: await measure(p, order) }; } finally { await p.context().close().catch(() => {}); } };
  setUp(w, one, scene);
  const before = content(w, one), start = flat(before.part), rest = (c: { json: Obj; part: Obj }) => N(c.json.components.filter((x: Obj) => x !== c.part));
  const [base, p] = await Promise.all([visitor(), openEditor(w.s, one, width)]);
  const canvas = (list = order.filter(r => r.canvas !== false && r.only !== 1280 && !r.words)) => canvasFrame(p).then(f => measure(f as never, list));
  const again = async () => { await Promise.all([reload(p), p.waitForTimeout(seconds * 1000 + 1500)]); await animation(p, one.q); };
  try {
    await p.context().addInitScript(LOG(one.q)); await pictures(p); await again();
    all.push(...await way.look?.(p, w, one, again) ?? []);
    const canvasBase = await canvas(), first = new Map<Row, unknown>(), shown = new Map<Row, unknown>();
    const atFirst = new Map<Row, unknown>(); for (const r of rows) { await tab(p, r); const s = await here(p, r); if (s !== null) atFirst.set(r, s); }
    const V = new Map<Row, any[]>(rows.map(r => [r, []])), C = new Map<Row, any[]>(rows.map(r => [r, []])), L = new Map<Row, any[]>(rows.map(r => [r, []])), S = new Map<Row, string[]>(rows.map(r => [r, []]));
    for (let i = 0; i < rounds; i++) {
      for (const r of rows) {
        const v = r.choices[i]; if (v === undefined) continue;
        try {
          await tab(p, r); if (!first.has(r)) first.set(r, await here(p, r));
          S.get(r)![i] = await press(p, r, v); const now = await here(p, r); shown.set(r, now);
          if (typeof v === "number" ? Number(now) !== v : typeof v === "boolean" ? now !== v : typeof now === "boolean" ? now !== (v === "Count one after another") : now !== v) say(r, `after the press of ${brief(v)} the panel shows ${brief(now)}`);
        } catch (e) { say(r, `press ${brief(v)}: ${String((e as Error).message).split("\n")[0]!.slice(0, 260)}`); }
      }
      for (const r of shown.keys()) { await tab(p, r); shown.set(r, await here(p, r)); }
      const live = await canvas(order.filter(r => r.id.includes("/style/") && !r.only)); for (const r of rows) { L.get(r)![i] = live.get(r.m); if (r.words && r.choices[i] !== undefined) { const t = await ends(r, 5000); if (t) say(r, `straight after the press of ${brief(r.choices[i])} ${t}`); } }
      // The first choice of a row may be the one that stands already: then the editor has nothing to save.
      if (await p.locator("#lg-section-save").isEnabled()) try { await save(p); } catch (e) { all.push(`round ${i + 1}: ${String((e as Error).message).slice(0, 300)}`); }
      const kept = content(w, one), now = flat(kept.part);
      if (rest(kept) !== rest(before)) all.push(`round ${i + 1}: Save changed another part of the screen`);
      const changed = [...new Set([...Object.keys(now), ...Object.keys(start)])].filter(k => now[k] !== start[k]);
      for (const r of rows) {
        const v = r.choices[i]; if (v === undefined || miss.get(r)!.some(t => t.startsWith("press " + brief(v)))) continue;
        const at = r.path ? Object.keys(now).filter(k => k === r.path || k.startsWith(r.path + ".")) : changed, want = r.stored?.[i];
        if (want !== undefined && want !== any) { if (!at.some(k => now[k] === want)) say(r, `${brief(v)} saved: the store holds ${brief(at.map(k => [k, now[k]]))} instead of ${brief(want)} at ${r.path}`); }
        else if (!at.length && v !== first.get(r) && v !== false) say(r, `${brief(v)} saved: the store holds nothing at ${r.path || "any place of the part"}`);
      }
      if (!rows.some(r => !r.path)) { const odd = changed.filter(k => !rows.some(r => k === r.path || k.startsWith(r.path + "."))); if (odd.length) all.push(`round ${i + 1}: also changed in the store: ${brief(odd.map(k => [k, start[k], now[k]]))}`); }
      const shot = way.shots?.find(x => x.round === i + 1);
      const [seen] = await Promise.all([visitor(shot?.of === "visitor" ? shot.name : undefined), again()]), cv = await canvas();
      if (shot?.of === "panel" && dir) { await tab(p, rows[0]!); await toPanel(p); await p.screenshot({ path: `${dir}/${shot.name}-${width}.png` }); }
      for (const r of rows) {
        V.get(r)![i] = seen.m.get(r.m); C.get(r)![i] = cv.get(r.m); if (r.words) { const t = await ends(r, 1000); if (t) say(r, `round ${i + 1} after the reload ${t}`); } if (!shown.has(r)) continue;
        await tab(p, r); const s = await here(p, r); if (s !== shown.get(r)) say(r, `after save and reload the panel shows ${brief(s)} instead of ${brief(shown.get(r))}`);
      }
      if (way.play && i === 1) { await play(p, one, scene, width, rows.at(-1)!).catch(e => tell("PLAY.md", `${scene} ${width}: ${String(e).split("\n")[0]}`)); await again(); }
    }
    for (const r of rows) {
      const good = (v: any[], b: unknown) => { try { return r.ok(v, b, S.get(r)!); } catch { return false; } }, b = base.m.get(r.m), v = V.get(r)!;
      if (r.only && r.only !== width) { if (v.some(x => N(x) !== N(b))) say(r, `visitor at ${width}: must change nothing there; before ${brief(b)}, then ${brief(v)}`); }
      else if (!good(v, b)) say(r, `visitor: wanted ${r.tells}; before ${brief(b)}, then ${brief(v)}${S.get(r)!.some(Boolean) ? ", panel's colours " + brief(S.get(r)) : ""}`);
      if (r.canvas === false || r.only === 1280 || r.words) continue;
      const cb = canvasBase.get(r.m); if (!good(C.get(r)!, cb)) say(r, `canvas after reload: wanted ${r.tells}; before ${brief(cb)}, then ${brief(C.get(r))}`);
      else if (r.id.includes("/style/") && !r.only && !good(L.get(r)!, cb)) say(r, `canvas straight after the press: wanted ${r.tells}; before ${brief(cb)}, then ${brief(L.get(r))}`);
    }
    const without = new Set<Row>(), held = flat(content(w, one).part), how = new Map<Row, string>();
    for (const r of [...rows].reverse()) if (first.has(r)) try { const t = await back(p, r, first.get(r)); how.set(r, t); if (t !== "reset") without.add(r); } catch (e) { say(r, `back: ${String((e as Error).message).split("\n")[0]!.slice(0, 200)}`); }
    tell("BACK.md", `${scene} ${width}: ${[...how].map(([r, t]) => `${r.name} = ${t}`).join(", ")}`);
    if (await p.locator("#lg-section-save").isEnabled()) try { await save(p); } catch (e) { all.push(`Reset: ${String((e as Error).message).slice(0, 300)}`); }
    if (way.fault === "leftover") { // on a row with a Reset: its last stored value is put back
      const k = Object.keys(held).find(k => held[k] !== start[k] && [...how].some(([r, t]) => t === "reset" && r.path && (k === r.path || k.startsWith(r.path + ".")))); if (!k) throw new Error("test: no row with a Reset for the planted leftover");
      const c = content(w, one), steps = k.split("."), end = steps.pop()!; let o: Obj = c.part; for (const x of steps) o = o[x] ??= {}; o[end] = held[k]; (w.s.db as any).prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(N(c.json), c.id); }
    const end = content(w, one), left = flat(end.part), [last] = await Promise.all([visitor(), again()]);
    for (const k of new Set([...Object.keys(left), ...Object.keys(start)])) if (left[k] !== start[k]) { const t = `after Reset and save the store holds ${k} = ${brief(left[k])}, at first ${brief(start[k])}`, r = rows.find(r => r.path && (k === r.path || k.startsWith(r.path + "."))); if (r && without.has(r)) tell("LEFT.md", `${scene} ${width} | ${drawnName(r)} | ${k} | ${brief(left[k])}, at first ${brief(start[k])}`); else if (r) say(r, t); else all.push(t); }
    if (rest(end) !== rest(before)) all.push("after Reset another part of the screen is changed");
    const off = base.drawn.map((x, i) => [x, last.drawn[i]]).filter(([a, b]) => a !== b); if (off.length || last.drawn.length !== base.drawn.length) all.push(`after the way back the visitor's part draws otherwise than at first: ${brief(off.slice(0, 2))} (${base.drawn.length} pieces, now ${last.drawn.length})`);
    for (const [r, s] of atFirst) { if (s === "" && how.get(r) === "first") continue; await tab(p, r); const n = await here(p, r); if (n !== s) say(r, `after Reset the panel shows ${brief(n)}, at first ${brief(s)}`); }
  } catch (e) {
    all.push(`stopped: ${String((e as Error).message).split("\n")[0]!.slice(0, 300)}`); if (dir) await p.screenshot({ path: `${dir}/stopped-${scene}-${width}.png` }).catch(() => {});
  } finally { await p.context().close().catch(() => {}); }
  const lines = rows.map(r => `${miss.get(r)!.length ? "RED  " : "green"} ${scene} ${width} ${drawnName(r)}${miss.get(r)!.map(t => "\n      " + t).join("")}`);
  if (dir && !way.fault) appendFileSync(`${dir}/WALK-${width}.md`, [...lines, ...all.map(t => `RED   ${scene} ${width} the part: ${t}`)].join("\n") + "\n");
  return [...rows.filter(r => miss.get(r)!.length).map(r => `${scene} ${width} ${drawnName(r)}: ${miss.get(r)!.join(" | ")}`), ...all.map(t => `${scene} ${width} the part: ${t}`)];
}
const tell = (file: string, t: string) => { console.log(`${file}: ${t}`.slice(0, 900)); const d = picsDir(); if (d) appendFileSync(`${d}/${file}`, t + "\n"); };
/** The editor's own Play: which buttons the tab offers, and what the part's words do for 5 s after the press. Told in PLAY.md, fails no row. */
async function play(p: Ed, one: One, scene: string, width: number, r: Row) {
  await tab(p, r); const find = `[...document.querySelectorAll("${panel} button,${panel} [role=button]")].filter(e=>e.checkVisibility()&&/play|preview|replay|\u25b6/i.test((e.innerText||"")+" "+(e.getAttribute("aria-label")||"")+" "+(e.title||"")))`;
  const names = await js<string[]>(p, `${find}.map(e=>(e.innerText.trim()||e.getAttribute("aria-label")||e.title).replace(/\\s+/g," "))`); if (!names.length) return tell("PLAY.md", `${scene} ${width}: the tab Animation offers no Play or Preview`);
  const read = async () => (await Promise.all(p.frames().map((f: any) => f.evaluate(`[...document.querySelectorAll('[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]')].map(e=>e.innerText.replace(/\\s+/g," ").trim().slice(0,60)).find(Boolean)??""`).catch(() => "")))).filter(Boolean).join(" || ");
  const seen = [await read()]; await js(p, `${find}[0].click()`); for (const t = Date.now(); Date.now() - t < 5000;) { const x = await read(); if (x !== seen.at(-1)) seen.push(x); await exactWait(p, 40); }
  tell("PLAY.md", `${scene} ${width}: offered ${brief(names)}; ${brief(names[0])} pressed, ${seen.length} different texts in 5 s: ${brief([...seen.slice(0, 5), seen.at(-1)])}`);
}
/** A Divider saved without ‘Line width’: the panel names no choice the page doesn't draw, not pressed, not in a list, not in words. */
export async function namedWidth(p: Ed, w: World, one: One, again: () => Promise<unknown>): Promise<string[]> {
  const out = (await named(p)).map(t => "nothing chosen at all: " + t), db = w.s.db as any, { id, json, part } = content(w, one), was = N(json), put = (j: string) => db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(j, id);
  (part.props.dyn ??= {}).divider_look = { line: "thin" }; put(N(json)); await again(); out.push(...await named(p)); put(was); await again(); return out;
}
async function named(p: Ed): Promise<string[]> {
  const r = TABLE.divider!.find(x => x.id.endsWith("/line-width"))!; await tab(p, r);
  const named = await here(p, r), says = String(await here(p, r, `(()=>{const k=c.cloneNode(true);k.querySelectorAll("[data-insp-option],option,select").forEach(e=>e.remove());return k.textContent.replace(/\\s+/g," ")})()`));
  const v = await see(await canvasFrame(p) as never, r.m) as number[], drawn = v?.[0]! > .97 ? "Full" : v?.[0]! < .8 && Math.abs(v[1]!) < 2 ? "Short, centred" : "neither";
  if (named === null) return ["line saved without ‘Line width’: the setting isn't in the panel"];
  return [...new Set([named, ...r.choices.filter(c => says.includes(c as string))])].filter(c => c && c !== drawn).map(c => `line saved without ‘Line width’: the panel names ${N(c)}, the page draws ${drawn} (${brief(v)}); the row's words: ${brief(says)}`);
}
