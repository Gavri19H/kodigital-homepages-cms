import { panel, type Ed, type Obj } from "./dyn-t226-page";
import { put, shows, type Own } from "./dyn-t318-boxes";
import { settle } from "./dyn-t437-pieces";
import { SaveRow, REFUSED, UNSURE, ELSEWHERE, bodyOf } from "./dyn-t337-save";
import { judge, picture, twice, labels } from "./cms-design";

export function need(ok: unknown, action: string, saw: unknown, want: string) {
  if (!ok) throw Error(action + " → saw " + JSON.stringify(saw)?.slice(0,450) + ", expected " + want);
}
export const clean = (e: unknown) => String(e).replace(/\s+/g," ").slice(0,650);

export class Part extends SaveRow {
  misses: string[] = [];
  async probe(step: string, test: () => Promise<unknown>) {
    try { await test(); } catch(e) { this.misses.push(step + " → " + clean(e)); }
  }
  override async open() {
    await this.p.locator("[data-outline-current-section]").first().waitFor({state:"attached"});
    await settle(this.p);
    const row = this.p.locator('[data-outline-qid="'+this.f.q+'"] [data-outline-row]').first();
    const view = this.p.locator('[data-outline-view="'+this.f.entry+'"]').first();
    await (await view.count() ? view : row).evaluate((e:any)=>e.click());
    await settle(this.p);
    await this.tab(this.tabName);
  }
  tabName = "Style";
  async tab(name: string) {
    this.tabName = name;
    const button = this.p.locator(panel+' [data-insp-tab-btn="'+name+'"]:visible').first();
    if (await button.getAttribute("aria-selected") !== "true") await button.click();
    await settle(this.p);
  }
  set(value: string|number|boolean, id = this.controlId) {
    return put(this.p as Ed, this.f as unknown as Own, id, value);
  }
  value(id = this.controlId) { return shows(this.p as Ed, this.f as unknown as Own, id); }
  async data() { return bodyOf(await this.f.read()); }
  async design() {
    const p = this.p, findings = await judge(p, {root:panel,panelSpacing:true,
      tabs:["Content","Style","Animation","Show when"],tabsAt:panel+" [data-insp-tab-btn]"});
    for(const says of await layout(this)) findings.push({rule:"Layout",says});
    for(const says of await canvas(this)) findings.push({rule:"Canvas",says});
    const names:string[] = [], old = this.tabName;
    for (const tab of await p.locator(panel+" [data-insp-tab-btn]:visible").allInnerTexts()) {
      await this.tab(tab.trim());
      await p.locator(panel+" [data-insp-tab]:visible details").evaluateAll((ds:any[])=>ds.forEach(d=>d.open=true));
      await settle(p);
      names.push(...await p.locator(panel+" [data-insp-control]:visible").evaluateAll((es:any[])=>es.map(e=>String(e.dataset.inspControl))));
      findings.push(...twice(await labels(p,panel)));
    }
    findings.push(...twice(names));
    await this.tab(old);
    await picture(p,"T437-"+this.part+"-"+this.size);
    need(!findings.length,"Inspect "+this.part,findings,"approved panel, each setting once");
  }
  // Use the same real section, reply loss and Save-for-all dialog as T337.
  async saveMatrix(change:()=>Promise<void>, matches:(n:Obj)=>boolean, shown:()=>Promise<boolean>, want:string, after?:()=>Promise<void>) {
    const before = await this.data();
    await change();
    for (const [fault, message] of [["400",REFUSED],["500",UNSURE],["no connection",UNSURE]] as const) {
      await this.probe("Save "+fault,async()=>{
        this.fault=fault;
        const from=this.log.length, trace=await this.hit();
        const says = await this.said();
        need(this.patches(from).length===1 && await this.has(message) && !says.join().includes("words of the server")
          && JSON.stringify(await this.data())===JSON.stringify(before) && await shown(),
          trace,says,message+" with draft "+want+" retained and old value stored");
      });
    }
    this.fault="lost";
    const at=this.log.length;
    const sent=await this.hit(b=>b.evaluate((el:any)=>{el.click();el.click();}));
    this.fault="";
    await this.probe("lost answer and double Save",async()=>{
      const order=this.order(at);
      need(this.before.read && this.patches(at).length===1 && matches(await this.data()),
        sent,[order,this.before,await this.data()],"read before retry, one write of "+want);
      if (await this.has(UNSURE)) await this.hit();
      need(this.patches(at).length===1 && /PATCH > GET/.test(this.order(at)) && !await this.has(UNSURE)
        && !await this.has("Unsaved changes"),"reconcile",this.order(at),"read stored change without resending");
    });
    await this.reload();
    const saved = await this.data();
    need(matches(saved) && await shown(),"Reload",saved,want);
    if(after) await this.probe("after Save",after);
    await this.probe("A/B and Duplicate",async()=>{
      const {s}=this.w;
      const main=s.db.prepare("SELECT v.public_id id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=? ORDER BY v.id LIMIT 1").get(this.f.funnel) as Obj;
      const fork=await s.send("POST","/variants/"+main.id+"/fork",{arm:{start:true,share_bp:0}});
      const slots=s.db.prepare("SELECT s.content_json FROM leadgen_funnel_page_slots x JOIN leadgen_sections s ON s.id=x.section_id JOIN leadgen_funnel_pages p ON p.id=x.page_id JOIN leadgen_funnel_variants v ON v.id=p.variant_id WHERE v.public_id=? AND s.public_id=?").get(fork.public_id,this.f.id) as Obj;
      need(fork.public_id!==main.id && slots && matches(JSON.parse(slots.content_json).components[1]),"Fork",fork.public_id,want);
      await this.p.locator("[data-outline-act=duplicate]:visible").first().click();
      await settle(this.p);
      await this.hit();
      const copies=(await this.f.read()).content_json.components.filter((n:Obj)=>n.type===saved.type);
      need(copies.length>=2 && copies.filter(matches).length>=2,"Duplicate and Save",copies.length,"two parts with "+want);
    });
    await this.probe("another window", async()=>{
      await this.reload();
      // Restore the initial part in this window, then let another editor win.
      const body=await this.f.read();
      body.content_json.components[1]=before;
      await this.seed(body);
      await this.reload();
      await change();
      const other=await this.f.read();
      (other.content_json.components[0].props??={}).text="Saved elsewhere";
      await this.seed(other);
      const trace=await this.hit();
      need(await this.has(ELSEWHERE) && await shown() && (await this.f.read()).content_json.components[0].props.text==="Saved elsewhere",
        trace,await this.said(),ELSEWHERE+" and both edits preserved");
    });
    await this.seed(structuredClone(this.f.clean));
    await this.reload();
  }
}

import { layout as positions, canvasWords, wide } from "./dyn-t343d";
async function layout(r:Part){
  const boxes=await positions(r.p), overflow=await wide(r.p);
  return [...(overflow?[overflow]:[]),...(r.size===1280 && !(boxes.layers[0]!<boxes.canvas[0]! && boxes.canvas[0]!<boxes.panel[0]!)?[JSON.stringify(boxes)]:[])];
}
async function canvas(r:Part){return await canvasWords(r.p) as string[];}
