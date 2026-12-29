import { afterAll, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import { world, openEditor, panel, style, type Ed, type World, type One } from "./dyn-t308-page";
import { answers, settle } from "./dyn-t308-pieces";
import { EDITOR, editor, eyes, funnelRow, go, stored, type Obj, type Tab } from "./t41-stage";
import { openPlace } from "./quote-tabs";
import { need } from "./dyn-t368-cases";

export const screens = ["theme-page","part-defaults","popup-frame","popup-rule","panel-style","checkout-style","themes-colour"] as const;
export type Screen = typeof screens[number];
export const studio = (k: Screen) => k === "panel-style" || k === "checkout-style";
export const entry = (k: Screen) => k === "popup-rule" ? "part-popup" : k === "checkout-style" ? "part-checkout" : "part-number";
const sample = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url),"utf8"));
export const roles = sample.theme.roles as Record<string,string>;
export function stageFor(entries: string[]) {
  let w: World;
  beforeAll(async () => {
    w = await world([...new Set(entries)]);
    for (const key of ["part-number","part-checkout"]) {
      const one = w.parts.get(key);
      if (!one) continue;
      const data = stored(w.s, one.id), props = data.components[1].props;
      if (key === "part-number") {
        const original = sample.screens.find((x:Obj) => x.entry === key).section.content_json.components[1];
        props.dyn = { units: original.props.dyn.units, field_appearance: {unit_position:"beside"} };
      } else {
        // The regular offer has no discount row (l9/model.ts, summaryRows).
        w.s.db.prepare("UPDATE leadgen_dyn_price_lists SET kind='sale' WHERE key='exit_offer'").run();
        props.picked_first = "plan_a";
        props.show_save_line = true;
        props.show.summary = true;
        delete props.summary_look.discount_save_colour;
      }
      w.s.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(data),one.id);
    }
  },60000);
  afterAll(async () => { await w?.close(); },30000);
  return () => w;
}
export function part(w:World, name:string) {
  const one = w.parts.get(name);
  need(one,w.failed.get(name),name + " fixture");
  return one;
}
export const quote = (one:One) => new URL(one.edit).searchParams.get("quote_id")!;
export const themeId = (w:World, one:One) => funnelRow(w.s,one.funnel).theme.theme_id as string;
export const rootFor = (k:Screen) => studio(k) ? panel :
  k === "themes-colour" ? "#lg-themes-panel-mount" :
  k === "popup-rule" ? "[data-l7-quote]" :
  '[data-insp-entry="'+(k==="theme-page"?"theme-colours":k==="popup-frame"?"theme-popups":"part-defaults")+'"]';
export const fieldFor = (k:Screen) => ({
  "theme-page": '[data-colour-role="accent"]',
  "part-defaults": '[data-insp-control="part-defaults/buttons/background"]',
  "popup-frame": '[data-insp-control$="/pop-up-frame/panel-colour"]',
  "popup-rule": '[data-l7-rule] label:has([name=panel])',
  "panel-style": '[data-insp-control$="/unit-label-colour"]',
  "checkout-style": '[data-insp-control$="/discount-and-save-colour"]',
  "themes-colour": '[data-theme-role="accent"]'
})[k];
export const saveFor = (k:Screen) => studio(k) ? "#lg-section-save" : k==="theme-page" ? "[data-insp-host-save]" :
  k==="popup-rule" ? "[data-l7-save]" : "#lg-variant-save";
const mine = (method:string,path:string) => /^(PUT|POST|PATCH)$/.test(method) && /\/admin\/leadgen\//.test(path)
  && !/preview|check-save|compare|\/plan\b|double-count|validate/.test(path);

export async function open(w:World,k:Screen,width:number,key:string=entry(k),variant="") {
  const one = part(w,key);
  let wire!: Awaited<ReturnType<typeof answers>>;
  const prepare = async (p:Tab) => {
    wire = await answers(w.s,p,mine,() => Response.json({error:"private-368"},{status:422}));
    await p.setViewportSize({width,height:width===390?844:900});
    p.setDefaultTimeout(4000);
  };
  const p = studio(k) ? await openEditor(w.s,one,width,prepare) : await editor(w.s,width);
  try {
    if (studio(k)) await style(p as Ed,one.q,false);
    else {
      await prepare(p);
      if (k==="theme-page") await go(p,EDITOR+"/admin/leadgen/themes?theme="+themeId(w,one));
      else {
        await go(p,EDITOR+"/admin/leadgen/quotes/"+quote(one)+"/edit?funnel="+one.funnel+(variant?"&variant="+variant:""));
        await openPlace(p,k==="popup-rule"?"dyn-popups":k==="themes-colour"?"themes":"templates");
        if (k==="part-defaults" || k==="popup-frame") await eyes(p,"[data-template-view=settings]").click();
      }
      if (["theme-page","part-defaults","popup-frame"].includes(k)) {
        const id=k==="theme-page"?"theme-colours":k==="popup-frame"?"theme-popups":"part-defaults";
        if(!await eyes(p,rootFor(k)).isVisible())await eyes(p,'[data-insp-screen="'+id+'"]').click();
      }
    }
    const root=eyes(p,rootFor(k));
    await root.waitFor();
    if(k==="part-defaults"){
      const button=eyes(root,'[data-insp-tab-btn="Buttons"]');
      if(await button.isVisible())await button.click();
    }
    if (k==="popup-rule") { // T354.1.1–2 Panel colour belongs to an open rule under Opens.
      await eyes(p, '[data-insp-tab-btn="Opens"]').click();
      const summary = eyes(p, "[data-l7-summary]").first();
      if (await summary.getAttribute("aria-expanded") !== "true") await summary.click();
    }
    if (k==="themes-colour") await eyes(p,"[data-theme-role]").waitFor();
    await settle(p);
    wire.asked.length=0;
    return {w,p,k,width,one,root,wire,close:()=>p.context().close()};
  } catch(e) { await p.context().close(); throw e; }
}
export type View=Awaited<ReturnType<typeof open>>;
export async function field(v:View, selector=fieldFor(v.k)) {
  const row=v.root.locator(selector).first();
  await row.evaluate((e:any)=>{ for(let a=e.parentElement;a;a=a.parentElement) if(a.tagName==="DETAILS") a.open=true; });
  await settle(v.p);
  await row.waitFor({state:"visible"});
  return row;
}
export async function expand(v:View) {
  await v.root.locator("details:not(.lg-pick):not([data-insp-own]):not(.builder-context)").evaluateAll((ds:any[])=>{
    for(const d of ds) if(!d.closest("dialog,[role=menu]")) d.open=true;
  });
  await settle(v.p);
}
