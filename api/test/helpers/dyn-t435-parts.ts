import { describe, it } from "vitest";
import { editor, type Page, type Frame } from "./t41-stage";
import { world, phone, panel, type Ed, type Obj } from "./dyn-t226-page";
import { setup } from "./dyn-t309-table";
import { put, shows, type Own } from "./dyn-t318-boxes";
import { settle } from "./dyn-t247-pieces";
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
    return put(this.p as unknown as Ed, this.f as unknown as Own, id, value);
  }
  value(id = this.controlId) { return shows(this.p as unknown as Ed, this.f as unknown as Own, id); }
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
    await picture(p,"T435-"+this.part+"-"+this.size);
    need(!findings.length,"Inspect "+this.part,findings,"approved panel, each setting once");
  }
  inspect!: (page:Page|Frame, root:string, where:string)=>Promise<void>;
  override async measure(page:Page|Frame, where:string) {
    const q = this.f.q;
    await this.inspect(page, ':is([data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"])',where);
    return super.measure(page,where);
  }
  async surfaces(read: Part["inspect"]) {
    this.inspect = read;
    await this.probe("canvas",()=>this.canvas(this.size));
    await this.probe("visitor",()=>this.visit(this.size));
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
      other.content_json.components[0].design_overrides={corners:"rounded"};
      await this.seed(other);
      const trace=await this.hit();
      need(await this.has(ELSEWHERE) && await shown() && (await this.f.read()).content_json.components[0].design_overrides?.corners==="rounded",
        trace,await this.said(),ELSEWHERE+" and both edits preserved");
    });
  }
}

export function partCase(piece:number,id:string,part:string,control:string,run:(r:Part)=>Promise<void>,
  prepare?:(n:Obj)=>void, tab="Style") {
  for (const [i,width] of [390,1280].entries()) describe("piece "+(piece+i),()=>{
    it(id+" "+width,{timeout:190_000},async()=>{
      const w=await world(["part-"+part]);
      try {
        const f=await setup(w,part), p=await editor(w.s,width);
        prepare?.(bodyOf(f.clean));
        const r=new Part(w,{part,name:id,control:"part-"+part+"/"+control,kind:"words"},f,p);
        r.tabName=tab;
        await r.start(); await r.wire();
        await r.probe("design",()=>r.design());
        await r.probe(id,()=>run(r));
        if(r.misses.length) throw Error(r.misses.join(" | "));
      } catch(e) { throw Error(id+" "+width+" "+String(e).replace(/\s+/g," ")); }
      finally {await w.close();}
    });
  });
}

// T336.5 panel layout and canvas overlap, scoped to this part.
// Measure the actual top bar and all three cells, including the stacked phone layout.
async function layout(r: Part): Promise<string[]> {
  return r.p.evaluate(() => {
    const w = globalThis as any, d = w.document, bad: string[] = [];
    const rect = (s: string) => [...d.querySelectorAll(s)].find(e => e.checkVisibility() && e.offsetHeight)?.getBoundingClientRect();
    const left = rect(".studio-cell-library"), mid = rect(".studio-cell-canvas"), right = rect(".studio-cell-inspector");
    if (!left || !mid || !right || (w.innerWidth === 1280
      ? left.width !== 230 || right.width !== 270 || left.right > mid.left + 1 || mid.right > right.left + 1
      : left.bottom > mid.top + 1 || mid.bottom > right.top + 1))
      bad.push("Layers, canvas, settings " + JSON.stringify([left, mid, right]));
    const bar = [".studio-back", "#lg-section-name", "[data-studio-status]", "[data-studio-validation-chip]",
      ".builder-menu > summary", "[data-preview-show]", "#lg-section-save"].map(s => rect("[data-studio-topbar] " + s));
    if (bar.some(b => !b || b.left < -1 || b.right > w.innerWidth + 1) ||
        Math.max(...bar.map(b => b.top)) >= Math.min(...bar.map(b => b.bottom))) bad.push("top bar " + JSON.stringify(bar));
    return bad;
  });
}
async function canvas(r: Part): Promise<string[]> {
  return r.p.locator(phone).evaluate((f: any, target) => {
    const d = f.contentDocument, bad: string[] = [];
    const seen = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height;
    if (!d || ![...d.querySelectorAll(target)].some(seen)) return ["part missing from phone"];
    const names = [...d.querySelectorAll("[data-canvas-name],[data-container-chip],.studio-container-chip,[data-lg-editor-only],[data-admin-preview-hint],[role=tooltip]")]
      .filter(e => seen(e) && e.innerText.trim());
    const walk = d.createTreeWalker(d.body, 4), range = d.createRange();
    for (let n; (n = walk.nextNode());) {
      if (!n.data.trim() || !seen(n.parentElement) || names.some(tag => tag.contains(n))) continue;
      range.selectNodeContents(n);
      for (const tag of names) {
        const a = tag.getBoundingClientRect();
        for (const b of range.getClientRects()) if (Math.min(a.right, b.right) - Math.max(a.left, b.left) >= 1 &&
          Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) >= 1) bad.push(tag.innerText.trim() + " covers " + n.data.trim());
      }
    }
    return bad;
  }, '[data-question-id="'+r.f.q+'"],[data-lg-dyn-id="'+r.f.q+'"]');
}
