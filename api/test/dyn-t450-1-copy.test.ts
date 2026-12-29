import { piece, demand, design, type Width, type RecordRow } from "./helpers/dyn-t450-cases";
import { fresh, openCopy, pickFunnel, matchAll, button, closed, frame, win, shown, showGrid, grid, plan, reload } from "./helpers/dyn-t450-summer";
import { until } from "./helpers/dyn-t227-page";
import type { Page, Route } from "playwright";

const dialog = "dialog[data-l11-copy]";
const line = (p: Page) => p.locator("[data-l11-copy-status]").innerText();
async function pick(p: Page) { await openCopy(p); await pickFunnel(p); }
async function dismiss(p: Page) { await button(p.locator(dialog), "Cancel").click(); await closed(p); }

piece(2, [1,2,3,9,10], async (width, record) => {
  const s = await fresh(width), p = s.p;
  try {
    await p.clock.install();
    await openCopy(p);
    await record(10,"Open Copy plan", () => design(p,"copy-open",dialog));
    await pickFunnel(p);
    await record(10,"Choose Summer", () => design(p,"copy-matches",dialog));
    const preview = /\/preview$/;
    const copy = button(p.locator(dialog), "Copy");
    const foreign = "zebra".repeat(40);
    for (const mode of ["refused","letters","empty","offline","deadline","late"] as const) {
      if (mode !== "refused") {
        if (await p.locator(dialog).isVisible()) await dismiss(p);
        await pick(p);
      }
      let release = () => {}, held = false;
      const gate = new Promise<void>(resolve => { release = resolve; });
      const trap = async (route: Route) => {
        held = true;
        if (mode === "deadline" || mode === "late") { await gate; return route.fallback().catch(() => {}); }
        if (mode === "offline") return route.abort();
        await route.fulfill({status: mode === "refused" ? 400 : 200, contentType:"application/json",
          body:mode === "empty" ? "" : mode === "refused" ? JSON.stringify({message:foreign}) : foreign});
      };
      await p.route(preview,trap);
      try {
        await record(1,"Match Summer · " + mode,async () => {
          await matchAll(p,false);
          await until(p,()=>held,Boolean);
          demand("Match Details",held,"a preview request",held);
          if (mode === "late") {
            await dismiss(p); await pick(p);
            const before = await line(p);
            release(); await frame(p); await frame(p);
            const after = await line(p);
            demand("Cancel, reopen and release old success",after,"unchanged matches and Copy off",before === after && await copy.isDisabled());
            return;
          }
          if (mode === "deadline") await p.clock.fastForward(15_001);
          const message = await until(p,()=>line(p),x=>!/^Checking/.test(x),1000);
          const choices = (await win(p)).lists.map(x=>x.picked);
          demand("Preview " + mode,[message,choices],"short local retry line, matches kept and Copy off",
            /try again|retry/i.test(message) && !/zebra|fetch|json|error|failed|unexpected/i.test(message) &&
            message.split(/\s+/).length <= 12 && await copy.isDisabled() && ["Pine","Shop","Details"].every(n=>choices.some(x=>x.includes(n))));
        });
        if (mode === "refused") {
          await record(10,"Refuse preview",async () => {
            const message = await line(p);
            demand("Check matches",message,"at most 12 house words",message.length && message.trim().split(/\s+/).length <= 12 && !message.includes("zebra"));
          });
          await record(10,"Refusal styling",()=>design(p,"copy-refused",dialog));
        }
      } finally { release(); await p.unroute(preview,trap); }
    }
    await dismiss(p);
    await record(3,"Add Amplitude without saving",async () => {
      await shown(p,'[data-insp-screen="scr-connections"]').first().click();
      await shown(p,"[data-l11-add]").click();
      await button(shown(p,"[data-l11-picker]"),"Amplitude").click();
      const editor = shown(p,"[data-l11-editor]");
      await editor.locator("input[name=name]").fill("Unsaved Cedar");
      await button(editor,"Done").click();
      await editor.waitFor({state:"hidden"});
      await showGrid(p); await pick(p);
      const w = await win(p), items = w.lists.flatMap(l=>l.options);
      demand("Choose Summer with Cedar in draft",items,"only saved targets or Save first",
        items.some(x=>x.includes("Pine")) && (!items.some(x=>x.includes("Unsaved Cedar")) || /save first/i.test(await p.locator(dialog).innerText())));
    });
    if (await p.locator(dialog).isVisible()) await dismiss(p);
    await pick(p); await matchAll(p);
    const promise = await line(p);
    await copy.click(); await closed(p);
    await record(2,"Match and Copy",async () => {
      const result = await plan(p).innerText();
      const unit = promise.match(/3 (events|cells)\b/i)?.[1];
      demand("Copy 3",[promise,result.match(/Added [^\n]*/i)?.[0]],"the same count and noun before and after",unit && new RegExp("Added 3 "+unit,"i").test(result));
    });
    await record(9,"Copy conditional Start",async () => {
      const badges = await shown(grid(p),".plan-when").evaluateAll(es=>es.map((e:any)=>{
        const s=e.ownerDocument.defaultView.getComputedStyle(e);
        return [s.fontSize,s.fontWeight,s.padding,s.borderRadius,s.color,s.backgroundColor].join("/");
      }));
      demand("Read when",badges,"10.5/600, 2 × 8 purple pill",badges.length && badges.every(x=>x==="10.5px/600/2px 8px/999px/rgb(91, 63, 214)/rgb(239, 234, 255)"));
    });
    await record(2,"Save copied events and reload",async()=>{
      const before=await s.read();
      const action=shown(p,"[data-l11-save]").or(button(p,/^Save (?:plan|event plan|data|connections)$/i)).first();
      const [response]=await Promise.all([p.waitForResponse(r=>r.request().method()==="PUT" && /\/connectors$/.test(r.url())),action.click()]);
      const after=await s.read();
      const events=(rows:typeof after)=>rows.flatMap(r=>r.cells.map(c=>c.event)).sort();
      demand("Save copied plan",[response.status(),events(after)],"original three and three copied events",response.ok() && events(before).length===3 && events(after).length===6);
      await reload(p);
      demand("Reopen Spring",await grid(p).innerText(),"both Start events",await button(grid(p),/^Start(?:\s*when)?$/).count()===2);
    });
  } finally { await s.close(); }
}, "Copy plan");

piece(3,[12],async (width: Width, record: RecordRow) => {
  const s = await fresh(width,true);
  try {
    await pick(s.p);
    await record(12,"Remove both source screens, pick Summer",async () => {
      const w = await win(s.p);
      const names = w.texts.filter(t=>!t.inTable && !t.inButton && /removed screen/i.test(t.t)).map(t=>t.t);
      demand("Read the two matches",names,"two distinct visible names without IDs",new Set(names).size===2 && names.every(n=>!/[0-9a-f]{8}-|\d{6,}/i.test(n)));
    });
    await record(12,"Read removed names",()=>design(s.p,"removed",dialog));
  } finally { await s.close(); }
},"Removed screens");
