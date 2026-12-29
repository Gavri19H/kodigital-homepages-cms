// T355: tpl-header and tpl-look as they open and in their longest state against the approved design, and the planted faults of the T355.2 checks.
import { describe, expect, it } from "vitest";
import { judge, type Region } from "./helpers/cms-design";
import { plantText } from "./helpers/dyn-t125-page";
import { enter, go, inWorld, js, openFolds, openTab, pick, press, put, reads, save, scan, stored, type World } from "./helpers/dyn-t127-page";
import { LAWS, SETTINGS, control, drawnAs, frameOf, look, measure, once, same, visit, type Seen } from "./helpers/dyn-t355-2";
import { lines } from "./helpers/dyn-t355-3";
import { DRAWN } from "./helpers/dyn-t355-1";
const LONG = "Which of these many and very different plans would suit your household best", PICS = process.env.T355_PICS;
/** The longest beginning of it that the header still draws whole at both widths, measured in the longest state: 30 characters at 390 (the 31st is cut), 60 at 1280. The whole of LONG as a brand name stands in dyn-t355-9-open (BRAND-NAME-LONG). */
const BRAND = LONG.slice(0, 30);
const SCREENS = { "tpl-header": async (w: World) => { await go(w, "Layout Logo"); }, "tpl-look": async (w: World) => { await go(w, "Layout Progress"); await openTab(w.page, "Look"); await w.page.waitForTimeout(300); } };
/** Every switch on, the longest text in every box (a phone number and an address where only those are taken), the biggest usual number. */
async function longest(w: World) { const { page } = w; await openFolds(page); for (let i = 0; i < 12; i++) { const c = (await scan(page)).find(c => c.kind === "switch" && !c.on); if (!c) break; await press(w, c); await page.waitForTimeout(200); await openFolds(page); } for (const c of await scan(page)) if (c.kind === "text") await put(w, c, /^Phone number$/.test(c.name) ? "+44 (0) 20 7946 0018 0018" : /^Link$/.test(c.name) ? "https://pictures.example/" + "a-very-long-address/".repeat(6) : c.name === "Own brand name" ? BRAND : LONG).catch(() => {}); else if (c.name === "Brand name") await pick(w, c, /^Show$/); else if (c.kind === "number") await put(w, c, "120").catch(() => {}); await page.waitForTimeout(400); }
async function design(w: World, width: number): Promise<string[]> {
  const { page } = w; await page.mouse.move(2, 2); await js(page, "T127.place()"); const region: Region = { root: "[data-t127=place]", content: "[data-t125=canvas], [data-insp-drawing]" };
  const spots = await js<string[]>(page, `T125.q("select, summary, button", T127.place()).filter(e => T127.tint(e) || e.matches("select") && [...e.options].some(o => /muted text/i.test(o.text))).map(e => (T125.own(e) || e.getAttribute("aria-label") || e.value || "").slice(0, 40)).filter(Boolean)`);
  return (await judge(page, region)).map(f => f.rule + ": " + f.says).filter(s => !(/: ends \d+ px under the window/.test(s)) && !(/box inside 6px x \d/.test(s) && spots.some(n => s.endsWith(": " + n)))); }
/** The preview's frame stands shrunk by CSS zoom (builder-design.ts, fit), and there the browser rounds each line's height and border to whole screen pixels: in the longest state the header is 3.5 px higher at 390 (309.5 for 306) and at 1280 (278.5 for 275), and at zoom 1 it is the visitor's to the pixel. So the exact comparison is made at zoom 1; the shrunk preview keeps it too, without that rounding of the header's height (never more than 4 px, only when shrunk) and what it pushes down. */
const ROUNDING = 4;
async function atOne(w: World, width: number): Promise<{ one: Seen; zoom: number }> {
  const e = await (await frameOf(w)).frameElement(), zoom = async () => Number(await e.evaluate(e => (globalThis as any).getComputedStyle(e).zoom)), was = await zoom();
  const tag = await w.page.addStyleTag({ content: "#lg-tpl-canvas-iframe, .builder-theme .tm-canvas-frame { zoom: 1 !important; }" });
  try { await w.page.waitForTimeout(300); if (await zoom() !== 1) throw new Error("the preview isn't at zoom 1"); return { one: await look(w, width), zoom: was }; } finally { await tag.evaluate(t => (t as any).remove()); await w.page.waitForTimeout(300); }
}
function alike(P: Seen, { one, zoom }: { one: Seen; zoom: number }, V: Seen): string[] {
  const more = P.header && one.header ? P.header[3] - one.header[3] : 0, by = zoom < 1 && Math.abs(more) <= ROUNDING ? more : 0, up = (b: Seen["slot"]) => b && [b[0], b[1] - by, b[2], b[3]] as typeof b;
  return [...same(one, V, "preview at zoom 1, visitor"), ...same({ ...P, header: P.header && [P.header[0], P.header[1], P.header[2], P.header[3] - by] as typeof P.header, slot: up(P.slot), bar: up(P.bar) }, V)];
}
describe("piece 6",()=>{
for (const width of [390, 1280]) describe(width + "px", () => {
  for (const [name, open] of Object.entries(SCREENS)) it(`T424-design-${name} ${width}: as it opens and with everything on and the longest texts: the approved design, nothing cut or overlapping`, { timeout: 150_000 }, () => inWorld(width, {}, async (w, page) => {
    const out: string[] = [], shoot = async (what: string) => { if (PICS) { await js(page, "innerWidth > 900 || T127.place()?.scrollIntoView({ block: 'start' })"); await page.screenshot({ path: `${PICS}/${name}-${what}-${width}.png`, fullPage: true }); } };
    await open(w); out.push(...(await design(w, width)).map(x => "at rest: " + x)); await shoot("panel"); await longest(w); const l = await design(w, width); out.push(...l.map(x => "longest: " + x)); await shoot("longest");
    await js(page, `T127.place().insertAdjacentHTML("beforeend", "<button id=planted style='width:30px;height:9px;font-size:7px;overflow:hidden;white-space:nowrap'>PLANTED BUTTON TOO LONG</button>")`); if ((await design(w, width)).length <= l.length) out.push("the planted cut button isn't seen"); await js(page, `document.getElementById("planted")?.remove()`);
    // The same longest state, stored, in the preview and on the visitor's page: nothing cut, past the edge or over another part, the logo whole, both alike.
    const before = JSON.stringify(stored(w)); await save(w); const no = await lines(w); if (no.length) out.push("the longest state isn't stored: " + no); if (JSON.stringify(stored(w)) === before) out.push("the Save of the longest state stored nothing");
    const WIDE = `{ const e = document.querySelector("[data-frame-region=section_slot]"); e.style.cssText += ";position:relative;margin-left:900px;min-width:1200px"; }`, eye = async (who: string, f: { evaluate(x: string): Promise<unknown> }) => { const seen = await f.evaluate(DRAWN) as string[]; out.push(...seen.map(x => `longest, ${who}: ${x}`)); return seen; };
    const blind = async (who: string, f: { evaluate(x: string): Promise<unknown> }, seen: string[]) => { await f.evaluate(WIDE); if (!(await f.evaluate(DRAWN) as string[]).some(x => !seen.includes(x) && /sideways|past the edge/.test(x))) out.push(who + ": a part planted past the edge isn't seen"); };
    const P = await look(w, width), Z = await atOne(w, width), f = await frameOf(w), inPreview = await eye("preview", f); await shoot("longest-saved"); if (PICS) await (await f.frameElement()).screenshot({ path: `${PICS}/${name}-longest-preview-${width}.png` });
    const V = await visit(w, width, async p => { if (PICS) await p.screenshot({ path: `${PICS}/${name}-longest-visitor-${width}.png`, fullPage: true }); await blind("visitor", p, await eye("visitor", p)); }); await blind("preview", f, inPreview);
    for (const [who, x] of [["preview", P], ["visitor", V]] as const) if (!x.logo || !x.whole) out.push(`longest, ${who}: the logo isn't whole`); const apart = alike(P, Z, V), parts = (s: typeof P) => s.all.map(l => /^(\S+) \S+,(\d+) /.exec(l)).filter(Boolean).map(m => [m![1]!, Number(m![2])] as const), theirs = parts(V); out.push(...apart.map(x => "longest: " + x)); if (apart.length) console.log(`design ${name} ${width} higher or lower: ` + parts(P).flatMap(([n, h], i, l) => { const v = theirs.filter(x => x[0] === n)[l.slice(0, i).filter(x => x[0] === n).length]; return v && Math.abs(v[1] - h) > 1 ? [`${n} preview ${h}, visitor ${v[1]}`] : []; }).join("; ").slice(0, 900)); if (out.length) console.log(`design ${name} ${width} WRONG ${[...new Set(out)].join("\n")}`); expect(out).toEqual([]);
  }));
  it(`T424 design self test ${width}: each check sees its planted fault`, { timeout: 120_000 }, () => inWorld(width, {}, async (w, page) => {
    const blind: string[] = [], V = await visit(w, width), base = stored(w), f = await (await look(w, width), frameOf(w)), H = V.header![3], seen = (n: string, x: string[]) => { if (!x.length) blind.push(n); };
    const plant = async (css: string) => { await f.evaluate(`{ document.getElementById("planted")?.remove(); const s = document.createElement("style"); s.id = "planted"; s.textContent = ${JSON.stringify(css)}; document.head.append(s); }`); await page.waitForTimeout(250); return measure(f); };
    const small = await plant(".lg-frame-header img { height: 10px !important; width: 40px !important; }"); seen("logo smaller than the visitor's", same(small, V)); seen("sizes alike", LAWS.size!({ Small: small, Medium: small, Large: small }, V, width)); seen("drawn otherwise", drawnAs(small, V));
    const moved = await plant(".lg-frame-header img { transform: translateX(30px) !important; }"); seen("logo moved", same(moved, V)); seen("Centre not in the middle", LAWS.align!({ Left: V, Centre: moved, Right: V }, V, width));
    const cut = await plant(".lg-frame-header, .lg-frame-header * { min-height: 0 !important; } .lg-frame-header { height: 20px !important; overflow: hidden !important; padding: 0 !important; }"); seen("header too low", LAWS.row!({ [H]: cut }, V, width));
    const slim = await plant(".lg-frame-slot { width: 200px !important; min-width: 0 !important; max-width: 200px !important; } .lg-frame-progress { width: 90px !important; }"); seen("questions narrower", same(slim, V).filter(x => /^slot/.test(x))); seen("bar not across", LAWS.width!({ "Full width": slim, "Content width": V }, V, width)); if (width > 800) seen("content width not drawn", LAWS.content!({ 500: slim }, V, width));
    const high = await plant(`.lg-frame-header { box-sizing: border-box !important; height: ${H + 6}px !important; min-height: 0 !important; max-height: none !important; }`), Z = await atOne(w, width); seen("header 6 px higher", alike(high, Z, V).filter(x => /^header \(preview at zoom 1/.test(x)));
    seen("header 6 px higher in the shrunk preview only", alike({ ...V, header: [V.header![0], V.header![1], V.header![2], H + 6] }, { one: V, zoom: 0.5 }, V)); seen("header 3 px higher in a preview that isn't shrunk", alike({ ...V, header: [V.header![0], V.header![1], V.header![2], H + 3] }, { one: V, zoom: 1 }, V));
    seen("stored twice", once(base, { ...base, a: "1", b: "1" }, new Set())); await plantText(page, "Not saved. Try again."); seen("a line on the page", await lines(w));
    await enter(w); const c = await control(w, SETTINGS.size), was = reads(c); await js(page, `(T127.scan(), T127.at(${JSON.stringify(c.sig)}, 0), document.querySelector("[data-t125-hit]").parentElement.querySelectorAll("[aria-pressed], [aria-checked]").forEach((e, i) => { for (const a of ["aria-pressed", "aria-checked"]) if (e.hasAttribute(a)) e.setAttribute(a, i === 0 ? "true" : "false"); }), document.querySelector("[data-t125-hit]").parentElement.querySelectorAll("input[type=radio]").forEach((e, i) => { e.checked = i === 0; }))`); const now = (await scan(page)).find(x => x.sig === c.sig); if (!now || reads(now) === was) blind.push("the panel names another choice"); expect(blind).toEqual([]);
  }));
});

});
import { keys as k,widths,Findings } from "./helpers/dyn-t424-check";
import { settings, eyes } from "./helpers/t41-stage";
import { recovery } from "./helpers/dyn-t424-retry";
import { pressSave } from "./helpers/dyn-t355-3";
import { dot } from "./helpers/dyn-t127-page";
import { visit as seePage } from "./helpers/dyn-t355-2";

async function configure(w:World,extra:Record<string,unknown>){
  await w.kit.send("PUT","/funnels/"+w.funnel+"/frame",{frame_config_json:{...w.row().frame,...extra}});
}
describe("piece 7",()=>{
  for(const width of widths){
    const f=new Findings();
    f.cases([k[1],k[2],k[4]],width,()=>inWorld(width,{},async w=>{
      const {page}=w;
      await configure(w,{header:{enabled:true,tagline:"Earlier words",secure_badge:{enabled:true,text:"Protected"}},
        section_slot:{max_width_px:560},progress:{style:"dyn_counter",show_label:false}});
      const db=w.kit.database;
      db.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE area='progress'").run(JSON.stringify({
        counter:{place:"header",format:"step_words",side:"right",total:12,start_offset:0,hide_on:[]}
      }));
      await enter(w);
      const inventory=async()=>{
        const fields:string[]=[];
        for(const place of ["Layout Logo","Layout Background","Layout Progress"]){
          await go(w,place);
          if(place==="Layout Progress") await openTab(page,"Style");
          await openFolds(page);
          const visible=await page.locator("[data-frame-key],[data-insp-control]").evaluateAll((es:any[])=>es
            .filter(e=>(e.closest("[data-media-field]")||e).getClientRects().length && !e.disabled)
            .map(e=>e.dataset.frameKey||e.dataset.inspControl.split("/").pop()));
          fields.push(...visible);
          if(place==="Layout Logo"){
            const logo=page.locator('select[data-frame-key="header.logo_source"]:visible').first();
            const original=await logo.inputValue();
            await logo.selectOption("manual");
            const file=page.locator('[data-media-field]:visible:has([data-frame-key="header.logo_media_id"]) button:visible').first();
            await file.waitFor();
            if(await file.isEnabled())fields.push("Logo file");
            await logo.selectOption(original);
          }
        }
        return fields;
      };
      const before=await inventory();
      const theme=w.row().theme??{};
      db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?").run(JSON.stringify({...theme,looks:{
        ...theme.looks,header_row:{"box.visible":true,"box.fill.colour":"#21486e"},
        page:{"box.fill.colour":"#fafafa"},header_counter:{"text.colour":"#123456"}
      }}),w.funnel);
      await enter(w);
      await f.see(k[2],"store visible header and page colour, reopen Logo and Background","all original copy, counter and picture inputs",async()=>{
        const after=await inventory();
        const content=["header.logo_source","Logo file","header.logo_alt","header.brand_name_mode",
          "header.brand_name","counter-total","start-offset","header.tagline","header.secure_badge.text","background.image_media_id"];
        const gone=[...new Set([...content,...before.filter(x=>x.startsWith("header.")&&!x.endsWith("_role"))])]
          .filter(x=>!after.includes(x));
        return !gone.length||{gone,after};
      });
      await f.see(k[1],"open Header counter in part defaults","editable counter text colour",async()=>{
        await settings(page,w.quote,w.funnel,"part-defaults","Answers");
        await eyes(page,'[data-look-kind-toggle="header_counter"]').click();
        const box=page.locator('[data-look-kind="header_counter"]');
        const head=box.locator("[data-look-tab-toggle]").filter({hasText:/^\s*Text\s*$/}).first();
        if(await head.getAttribute("aria-expanded")!=="true")await head.click();
        const hex=box.locator('[data-look-key="text.colour"] input[aria-label="Hex colour"]').first();
        await hex.waitFor();
        return await hex.isEditable()&&(await hex.inputValue()).toLowerCase()==="#123456"||await hex.inputValue();
      });
      await seePage(w,width,async p=>{
        const data=await p.evaluate(()=>{
          const g=globalThis as any,d=g.document,el=d.querySelector(".lg-frame-header-counter");
          if(!el)return null;
          const band=el.closest(".lg-frame-header--counter-right");
          const a=band.getBoundingClientRect(),b=el.getBoundingClientRect();
          return {word:el.innerText,colour:g.getComputedStyle(el).color,left:a.left,right:a.right,
            background:g.getComputedStyle(band).backgroundColor,end:b.right,width:d.documentElement.clientWidth};
        });
        await f.see(k[1],"draw Step 1 of 12","visible ink #123456",()=>data?.colour==="rgb(18, 52, 86)"&&/Step 1 of 12/i.test(data.word)||data);
        await f.see(k[4],"set content width 560 with counter","coloured band edge to edge and label on right content edge",()=>{
          if(!data)return "no counter";
          const end=(data.width+Math.min(data.width,560))/2;
          return Math.abs(data.left)<=1&&Math.abs(data.right-data.width)<=1&&data.background!=="rgba(0, 0, 0, 0)"&&Math.abs(end-data.end)<=24||data;
        });
      });
    }),120000);
  }
});
describe("piece 8",()=>{
  recovery();
  for(const width of widths)for(const twice of [false,true]){
    it(k[3]+(twice?" double":" single")+" retry "+width,()=>inWorld(width,{},async w=>{
      const mine="A new tagline";
      await configure(w,{header:{enabled:true,tagline:"Old words"}});
      await enter(w);await go(w,"Layout Logo");await openFolds(w.page);
      const c=(await scan(w.page)).find(c=>c.kind==="text"&&(/tagline/i.test(c.name)||c.value==="Old words"));
      if(!c)throw Error("Open Layout Logo → no own tagline, expected editable words");
      await put(w,c,mine);
      await configure(w,{mobile:{...w.row().frame.mobile,side_margin_px:17}});
      await pressSave(w);
      const first=await lines(w);
      const mark=w.writes.length;
      const frame=/\/frame(?:\?|$)/;
      if(twice)w.hold=frame;
      const pending=pressSave(w,twice);
      let held=0;
      if(twice){
        try{
          for(let i=0;i<40&&!w.held.length;i++)await w.page.waitForTimeout(50);
          await w.page.waitForTimeout(250);held=w.held.length;
        }finally{w.hold=null;for(const h of w.held.splice(0))h.go();}
      }
      await pending;
      const sent=w.writes.slice(mark).filter(x=>frame.test(x.path)).length,last=await lines(w),saved=w.row().frame;
      const dirty=await dot(w);
      await enter(w);
      if(!first.length||sent!==1||twice&&held!==1||last.length||dirty||saved.mobile?.side_margin_px!==17||
        saved.header?.tagline!==mine||w.row().frame.header?.tagline!==mine)
        throw Error("Save after other margin, retry → saw "+JSON.stringify({first,sent,held,last,dirty,tagline:saved.header?.tagline,margin:saved.mobile})+", expected conflict then one frame, Saved and both edits");
    }),90000);
  }
});
