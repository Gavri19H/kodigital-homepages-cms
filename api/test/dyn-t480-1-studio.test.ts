import "../src/admin/leadgen/inspector/binder";
import { row as proof } from "./helpers/dyn-t480-rows";
import { layerCases } from "./helpers/dyn-t480-layers";
import { moveCases } from "./helpers/dyn-t480-move";
import { describe, beforeAll, afterAll, expect } from "vitest";
import { part } from "./helpers/dyn-look-p05-draw";
import { startBoth, next as advance, text as words, type Both } from "./helpers/dyn-look-editor-page";
import { startMedia } from "./helpers/media-browser";
import { LEADGEN_FONT_FILES } from "../src/public/leadgen/designs/fonts.generated";
import admin from "../src/admin/router";

import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const URL_A = "/api/admin/leadgen/sections/" + SEC.a;
let db: SqliteDb;
const chart = (qid: string): Obj => ({ type: "Visual", question_id: qid, props: { kind: "bars", fill: { mode: "value", seconds: 1, show: "none", curve: "slows_end" },
  bars: { direction: "up", shares: false, items: [{ label: "First bar", value: { num: 50 }, colour: "own_cc0000" }, { label: "Second bar", value: { num: 30 }, colour: "own_00aa00" }], look: "segments",
    segments: { count: 9, gap_px: 12, corner_px: 10 }, value_position: "inside_bar", icon: "plain", tick: true },
  dyn: { chart: { bar_colour: "per_bar" } } } });
const next = { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } };
const save = async (content: Obj) => {
  const res = await admin.request(URL_A, { method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" },
    body: JSON.stringify({ content_json: content }) }, env(db));
  return { status: res.status, text: await res.text() };
};
/** Stores the parts and gives the section back as the editor is given it. */
const opened = async (parts?: Obj[]): Promise<Obj> => {
  if (parts) {
    const saved = await call(db, "PATCH", URL_A, { content_json: { components: [...parts, next] } });
    expect(saved.status, JSON.stringify(saved.json).slice(0, 600)).toBe(200);
  }
  const { content_json: content } = (await call(db, "GET", URL_A + "?look_view=1")).json as Obj;
  return typeof content === "string" ? JSON.parse(content) : content;
};
const draw = async (content: Obj, more: Obj = {}): Promise<Obj> => {
  const res = await call(db, "POST", "/api/admin/leadgen/sections/preview", {
    content_json: JSON.stringify(content), viewport: "mobile", picture_editor: true, section_public_id: SEC.a, look_read_back: true, ...more });
  expect(res.status, JSON.stringify(res.json).slice(0, 400)).toBe(200);
  return (res.json as Obj).preview;
};

const ONE = "First words", TWO = "Second words";
const text = (serial: number, words: string): Obj => { const node = part("part-text", serial) as Obj; return { ...node, props: { ...node.props, text: words } }; };
const card = (serial: number, words: string): Obj => ({ ...part("part-card", serial) as Obj, children: [text(serial + 10, words)] });
const group = (serial: number, children: Obj[]): Obj => ({ ...part("part-group", serial) as Obj, children });
const row = (node: Obj): Obj => ({ ...node, layout: { ...node.layout, row: "row_b5" } });
const space = (node: Obj, step?: string): Obj => step ? { ...node, props: { ...node.props, dyn: { ...node.props?.dyn, spacing: { space_above_below: step } } } } : node;

/** The part that carries the setting first, or second; what stands beside it; where both stand. */
const shapes: [string, (step?: string) => Obj[]][] = [
  ["Text, then a Card", step => [space(text(1, ONE), step), card(2, TWO)]],
  ["Text, then a Text", step => [space(text(1, ONE), step), text(2, TWO)]],
  ["Text without it, then a Card with it", step => [text(1, ONE), space(card(2, TWO), step)]],
  ["Text, then a Group", step => [space(text(1, ONE), step), group(4, [card(2, TWO), text(3, "Last words")])]],
  ["Text, then a Card in a row", step => [space(text(1, ONE), step), row(card(2, TWO)), row(text(3, "Last words"))]],
  ["inside a Group: Text, then a Card", step => [group(4, [space(text(1, ONE), step), card(2, TWO)])]],
];
const steps: [string, string | undefined][] = [["None", "none"], ["Medium", "m"], ["not set", undefined]];

/** The gap between the two parts in px, and the theme's Medium in the same document. */
const readGap = ([one, two]: readonly [string, string]) => {
  const w = globalThis as any, d = w.document;
  const leaf = (words: string) => [...d.querySelectorAll("p,div,span")].filter((el: any) => el.textContent.trim() === words && el.getClientRects().length).at(-1) as any;
  const a = leaf(one), b = leaf(two);
  if (!a || !b) return null;
  const probe = d.createElement("div");
  probe.style.cssText = "position:absolute;visibility:hidden;height:var(--lg-space-md)";
  a.parentElement.appendChild(probe);
  const medium = probe.getBoundingClientRect().height;
  probe.remove();
  return { gap: Math.round((b.closest(".lg-card-panel") ?? b).getBoundingClientRect().top - a.getBoundingClientRect().bottom), medium: Math.round(medium) };
};

for(const width of [390,1280] as const){
  moveCases(width);
  layerCases(width);
  describe("piece 8",()=>{
    let both:Both;
    beforeAll(async()=>{both=await startBoth();},120000);
    afterAll(async()=>{await both?.stop();});
    proof(11,width,"measure inherited gap across all six shapes",async c=>{
      for(const [name,make] of shapes){
        try{
          await both.show([...make(),advance()]);
          const visitor=await both.measure("page",width,readGap,[ONE,TWO] as const);
          const canvas=await both.measure("canvas",width,readGap,[ONE,TWO] as const);
          c.is(name+" canvas gap in pixels",canvas.gap,visitor.gap);
        }catch(e){c.ok(name+" expected both gaps",false,String(e).split("\n")[0]);}
      }
    });
  });
  describe("piece 9",()=>{
    let both:Both;
    beforeAll(async()=>{
      both=await startBoth();
      await both.show([words("q_words","Some words"),advance("q_next",{stick:{to:"bottom"}})]);
      const footer={enabled:true,show_on:"all",blocks:Array.from({length:30},()=>({type:"about_paragraph",text:"Sample line"}))};
      const header={enabled:true,logo_source:"manual",logo_media_id:"harbour.svg",tagline:"Harbour studio",logo_size:"s"};
      both.db.prepare("INSERT INTO media(filename,storage_key,mime_type) VALUES (?,?,'image/svg+xml')").run("harbour.svg","harbour.svg");
      await both.page.context().route("**/*harbour.svg*",route=>route.fulfill({contentType:"image/svg+xml",body:'<svg xmlns="http://www.w3.org/2000/svg" width="90" height="25"><rect width="90" height="25" fill="blue"/></svg>'}));
      both.db.prepare("UPDATE leadgen_funnels SET frame_config_json=? WHERE public_id=?").run(JSON.stringify({version:1,template:"header-footer",header,footer}),FUNNEL);
    },120000);
    afterAll(async()=>{await both?.stop();});
    proof(15,width,"compare Preview logo, header and footer to the same visitor screen",async c=>{
      const read=()=>{
        const d=(globalThis as any).document;
        const h=d.querySelector(".lg-frame-header"),img=h?.querySelector("img"),f=d.querySelector('[data-frame-region="footer"]');
        if(!f)return null;
        const b=img?.getBoundingClientRect();
        return {header:h?.innerText.trim(),logo:img?.getAttribute("src")?.split("?")[0].split("/").pop(),visible:!!(img?.naturalWidth&&b.width&&b.height&&img.checkVisibility({checkOpacity:true,checkVisibilityCSS:true})),footer:f.innerText.trim()};
      };
      const page=await both.measure("page",width,read,undefined);
      const preview=await both.measure("preview",width,read,undefined);
      c.ok("visible visitor logo, tagline and footer",page.visible&&page.header.includes("Harbour studio")&&page.footer.includes("Sample line"),page);
      c.is("Preview frame",preview,page);
    });
    proof(16,width,"canvas pin wins hit test without altering visitor response bytes",async c=>{

const onTop = () => {
  const d = (globalThis as any).document, pin = d.querySelector('[data-question-id="q_next"]'), footer = d.querySelector('[data-frame-region="footer"]');
  if (!pin || !footer || !pin.getClientRects().length) return null;
  const b = pin.getBoundingClientRect(), f = footer.getBoundingClientRect(), from = Math.max(b.top, f.top), to = Math.min(b.bottom, f.bottom);
  if (to - from < 8) return `they do not meet: footer ${Math.round(f.top)} to ${Math.round(f.bottom)}, button ${Math.round(b.top)} to ${Math.round(b.bottom)}`;
  const top = d.elementFromPoint(b.x + b.width / 2, (from + to) / 2);
  return pin.contains(top) ? "button" : footer.contains(top) ? "footer" : `other: ${top?.tagName}.${top?.className}`;
};

      const capture=async()=>{
        const body=both.page.waitForResponse(r=>r.request().isNavigationRequest()&&new URL(r.url()).pathname==="/lg").then(r=>r.body());
        c.is("visitor hit",await both.measure("page",width,onTop,undefined),"button");
        return body;
      };
      const before=await capture();
      c.is("canvas hit",await both.measure("canvas",width,onTop,undefined),"button");
      c.is("unchanged visitor bytes",before.equals(await capture()),true);
    });
  });
  describe("piece 10",()=>{
    let both:Both;
    beforeAll(async()=>{both=await startBoth();db=both.db;},120000);
    afterAll(async()=>{await both?.stop();});
    proof(17,width,"submit the same incomplete bar colour to Preview and Save",async c=>{
      const draft=await opened([chart("q_half")]);
      const before=await opened();
      const read=()=> (globalThis as any).document.querySelector('[data-lg-dyn-id="q_half"]')?.outerHTML??null;
      const painted=await both.measure("canvas",width,read,undefined);
      draft.components[0].props.bars.items[0].colour="own_cc";
      const preview=await call(db,"POST","/api/admin/leadgen/sections/preview",{content_json:JSON.stringify(draft),viewport:width===390?"mobile":"desktop",picture_editor:true,section_public_id:SEC.a,look_read_back:true});
      const saved=await save(draft);
      c.is("save refused",saved.status,400);
      const sentence=Object.values(JSON.parse(saved.text).errors??{}).find(v=>typeof v==="string"&&v.trim()) as string;
      c.ok("preview includes save refusal",!!sentence&&JSON.stringify(preview.json).includes(JSON.stringify(sentence)),{sentence,status:preview.status});
      c.is("unchanged stored chart",await opened(),before);
      c.is("last good chart retained",await both.editor.frameLocator("#lg-studio-canvas-frame").locator('[data-lg-dyn-id="q_half"]').evaluate((n:any)=>n.outerHTML),painted);
    });
  });
}

import { type ThemeRecord,resolveTokens } from "../src/public/leadgen/designs/theme";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { DEFAULT_FUNNEL_SCOPE, funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
function record(headline: string, body: string, font_media?: string): ThemeRecord {
  return {
    id: "thm_s8", name: "S8",
    roles: { brand_primary: "#111111", accent: "#222222", page_bg: "#ffffff", card: "#ffffff", text: "#333333", success: "#117733", error: "#bb2222" },
    typography: { headline_font: headline, body_font: body, base_px: 16, ...(font_media && { font_media }) },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  } as unknown as ThemeRecord;
}

describe("piece 11",()=>{
  for(const width of [390,1280]) proof(18,width,"store a review set and upload a WOFF2 on the existing schema",async c=>{
    const m=await startMedia();
    try{
      const schema=()=>m.db.prepare("SELECT name,sql FROM sqlite_master WHERE type='table' ORDER BY name").all();
      const before=schema();
      const reviews=[{stars:5,name:"Jo",text:"A walk before breakfast."}];
      const part={type:"Reviews",question_id:"walk_fit",props:{reviews}};
      const title="Saved reviews · Morning";
      const created=await call(m.db,"POST","/api/admin/leadgen/sections",{section_name:title,headline_text:title,activity:"quote_funnel",vertical:"life",status:"active",content_json:{components:[part]}});
      c.ok("Save set succeeded",created.status===201||created.status===200,created.json);
      const got=await call(m.db,"GET","/api/admin/leadgen/sections?search=Saved%20reviews&status=active&page_size=100");
      c.ok("library finds saved set",JSON.stringify(got.json).includes(title),got.status);
      const stored=m.db.prepare("SELECT content_json FROM leadgen_sections WHERE section_name=?").get(title) as Obj;
      const review=JSON.parse(stored.content_json).components[0];
      c.is("reopened review",review.props.reviews,reviews);
      const form=new FormData();
      form.append("file",new Blob([Uint8Array.from(Buffer.from([...LEADGEN_FONT_FILES.values()][0]!,"base64"))],{type:"font/woff2"}),"morning.woff2");
      const uploaded=await m.request("/api/admin/media/upload",{method:"POST",body:form});
      c.ok("upload accepted",uploaded.ok,uploaded.status);
      const key=m.rows("morning.woff2")[0]?.storage_key;
      c.ok("media row for upload",!!key);
      const design=resolveTokens(defaultFunnelDesign,null,null,record("Inter","Inter",key)).design;
      const css=funnelChromeCss(design,DEFAULT_FUNNEL_SCOPE);
      c.ok("uploaded font selected",css.includes("lg-own-font")&&!!key&&css.includes(key));
      const saved=await call(m.db,"PATCH","/api/admin/leadgen/sections/"+SEC.a,{content_json:{components:[review,advance()]}});
      c.is("apply saved set",saved.status,200);
      await m.page.setViewportSize({width,height:900});
      const html=await m.visitor();
      await m.page.goto(m.origin);
      await m.page.setContent(html);
      await m.page.addStyleTag({content:css});
      const quote=m.page.getByText(reviews[0]!.text,{exact:true}).first();
      await quote.waitFor();
      const face=await quote.evaluate(async(el:any)=>{
        const doc=el.ownerDocument;
        const loaded=await doc.fonts.load('16px "lg-own-font"');
        return [loaded.length>0,doc.defaultView.getComputedStyle(el).fontFamily];
      });
      c.ok("review painted in uploaded font",face[0]&&String(face[1]).includes("lg-own-font"),face);
      c.is("no migration",schema(),before);
    }finally{await m.stop();}
  });
});

