// T318.1 and T318.2: words, pictures, lists and lines, from the press in the side panel to the visitor's page.
// The set-ups (what an operator stored before the first press), the way to a setting, and what a person sees of it.
import { animation, js, N, panel, phone, openEditor, quiet, reload, save, toPanel, type Ed, type Obj, type One, type Tab, type World } from "./dyn-t226-page";
export const LOGO = (w: number, colour: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="48" viewBox="0 0 ${w} 48"><rect width="${w}" height="48" fill="${colour}"/></svg>`)}`;
const logos = [["First logo", 120, "#d02020"], ["Second logo", 140, "#1f4e79"], ["Third logo", 100, "#208040"]].map(([alt, w, c]) => ({ mediaId: `2026/08/18/fc0a5e52-3d12-4557-9113-19d69849f${w}.png`, alt }));
const review = (name: string, stars: number, text: string) => ({ name, stars, text });
const reviews = [review("Reviewer A", 5, "The steps were clear."), review("Reviewer B", 4, "The examples helped."), review("Reviewer C", 5, "It was quick."), review("Reviewer D", 4, "I would do it again.")];
/** What stands stored before the first press: the part with nothing chosen, and the words or pictures a setting needs. */
export const SETUPS: Record<string, { entry: string; props: Obj; record?: Obj }> = {
  text: { entry: "part-text", props: { role: "body", text: "Between 120 and 480 points." } },
  headline: { entry: "part-headline", props: {}, record: { headline_text: "Join 480 others" } },
  subheadline: { entry: "part-subheadline", props: {}, record: { subheadline_text: "Join 480 others" } },
  legal: { entry: "part-legal", props: { html: "Read our <a href=\"/terms\">terms</a> first." } },
  highlight: { entry: "part-highlight", props: { number: { num: 150 }, number_mode: "range", number_to: { num: 300 }, label: "Points", look: "solid_panel", tiles_under_number: [["Age", "42"], ["Goal", "70"], ["Days", "28"], ["Steps", "9"]].map(([label, value]) => ({ label, value })) } },
  "picture-column": { entry: "part-picture", props: { logoMediaId: LOGO(160, "#1f4e79") } },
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
  const first=w=>w.map(t=>L.filter(l=>l.texts.some(x=>x[1].includes(t))).map(l=>l.first).at(-1)??null),steps=a=>a.slice(1).map((t,i)=>+(t-a[i]).toFixed(2));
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
export interface Row { id: string; name: string; choices: unknown[]; path: string; stored?: unknown[]; m: string; ok: (v: any[], base: any, swatch: string[]) => boolean; only?: 390 | 1280; canvas?: false; tells: string }
export const here = (p: Ed, r: Row, more = "state(c)") => js<any>(p, `(()=>{${FIND} const c=find(${N(r.id)},${N(r.name)},${N(r.choices.filter(x => typeof x === "string"))});return c?${more}:null})()`);
export const tab = async (p: Ed, r: Row) => { const b = p.locator(`${panel} [data-insp-tab-btn="${r.id.includes("/animation/") ? "Animation" : "Style"}"]`).filter({ visible: true }).first(); if (await b.getAttribute("aria-selected") !== "true") { await b.click(); await p.waitForTimeout(150); } };
const hand = async (p: Ed, r: Row, what: string) => (await p.evaluateHandle(`(()=>{${FIND} const c=find(${N(r.id)},${N(r.name)},${N(r.choices.filter(x => typeof x === "string"))});return c&&(${what})||null})()`)).asElement() as any;
/** One press as a person makes it: a choice, a switch, a box, a colour from the list. Gives the colour the panel shows. */
export async function press(p: Ed, r: Row, v: unknown, key = false): Promise<string> {
  await tab(p, r);
  if (await here(p, r) === null) throw new Error(`not in the panel; there stand ${await js<string>(p, `(()=>{${FIND} return [...root.querySelectorAll(".form-label")].filter(seen).map(e=>e.innerText.trim()).join(", ")})()`)}`);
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
/** Reset beside the name; else back to what stood there at first. */
export async function back(p: Ed, r: Row, first: unknown): Promise<string> {
  await tab(p, r); if (await here(p, r) === null) return "";
  const h = await hand(p, r, `[...c.querySelectorAll("[data-look-reset],button")].find(x=>seen(x)&&(x.matches("[data-look-reset]")||/^(↺|reset)/i.test(x.innerText.trim()||x.getAttribute("aria-label")||"")))`);
  if (h) { await h.click(); await p.waitForTimeout(250); await quiet(p); return ""; }
  if (typeof first === "string" && /^[\d.]*$/.test(first) && typeof r.choices.find(x => x !== undefined) === "number") { const b = await hand(p, r, `c.querySelector("input[type=number]")`); await b.fill(first); await p.keyboard.press("Tab"); await quiet(p); return ""; }
  if (first === "" || first === null) return "no Reset, and at first no choice stood there";
  await press(p, r, first); return "";
}
export const canvasFrame = async (p: Ed) => (await (await p.locator(phone).elementHandle())!.contentFrame())!;
export const flat = (o: unknown, at = "", out: Record<string, unknown> = {}): Record<string, unknown> => { if (o && typeof o === "object") for (const [k, v] of Object.entries(o)) flat(v, at ? at + "." + k : k, out); else out[at] = o; return out; };
