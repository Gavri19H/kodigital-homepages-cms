import { it } from "vitest";
import { animation, N, openEditor, timing, world, type One, type World } from "./helpers/dyn-t226-page";
async function probe(w: World, one: One, width: number, q2?: string) {
  const p = await w.s.open(width, 844) as any, sel = `[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]`;
  await p.context().addInitScript(`(()=>{window.__l=[];let old="";const f=()=>{const es=[...document.querySelectorAll(${N(sel)})];
    const line=es.map(e=>{const s=getComputedStyle(e);return [e.tagName+"."+String(e.className).slice(0,50),e.getAttribute("data-lg-motion"),e.getAttribute("data-lg-motion-armed"),"op"+(+s.opacity).toFixed(1),"disp:"+s.display,"start:"+s.getPropertyValue("--lg-look-motion-in-start"),"delay:"+s.getPropertyValue("--lg-look-motion-in-delay_ms"),"kids:"+[...e.children].map(c=>c.tagName+"/"+c.getAttribute("data-lg-motion")+"/"+(+getComputedStyle(c).opacity).toFixed(1)+"/"+getComputedStyle(c).visibility).join(","),"up:"+(e.parentElement?.className||"").toString().slice(0,40)+"/"+e.parentElement?.getAttribute("data-lg-motion")].join(" ")}).join(" || ");
    const key=line.replace(/op0\\.\\d|op1\\.0/g,m=>m==="op0.0"?"op0":m==="op1.0"?"op1":"op~").replace(/\\/0\\.[1-9]\\//g,"/~/");if(key!==old){old=key;window.__l.push(Math.round(performance.now())+" ready="+(document.querySelector("#lg-funnel-root")?.getAttribute("data-lg-ready")??"-")+" "+line)}requestAnimationFrame(f)};requestAnimationFrame(f)})()`);
  await p.goto(`https://one.test/lg/${one.slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await p.waitForTimeout(3500);
  console.log("PROBE", one.entry, width, "\n" + (await p.evaluate("window.__l")).join("\n")); await p.context().close();
}
it("probe the click on the group", async () => { const w = await world(["part-group", "part-question-group", "part-card"]);
  try { for (const o of w.parts.values()) { const p = await openEditor(w.s, o, 1280) as any;
    const say = (n: string) => p.evaluate(`(()=>{const v=e=>e.checkVisibility();return ${N(n)}+" selected="+window.__studio?.selected?.()?.question_id+" open="+[...document.querySelectorAll("[data-part-start]")].filter(v).map(e=>e.getAttribute("data-part-start"))+" link="+[...document.querySelectorAll("[data-part-timing]")].filter(v).map(e=>e.innerText+"@"+(e.closest("[data-insp-entry]")?.getAttribute("data-insp-entry")))+" tabs="+[...document.querySelectorAll("[data-insp-tab-btn]")].filter(v).map(e=>e.innerText)})()`).then((t: string) => console.log("CLICK", o.entry, t));
    console.log("ROWS", await p.evaluate(`[...document.querySelectorAll("[data-outline-qid]")].map(e=>e.getAttribute("data-outline-qid")+":"+e.querySelectorAll("[data-outline-row]").length+":"+e.innerText.replace(/\\s+/g," ").slice(0,40)).join(" | ")`));
    const row = p.locator(`[data-outline-qid="${o.q}"] [data-outline-row]`).first();
    await row.evaluate((e: any) => e.click()); await p.waitForTimeout(1500); await say("one click");
    await p.locator('[data-insp-tab-btn="Animation"]').filter({ visible: true }).first().click().catch(() => {}); await p.waitForTimeout(500); await say("Animation");
    await p.locator("[data-part-timing]").filter({ visible: true }).first().click().catch(() => {}); await p.waitForTimeout(1500); await say("link");
    await p.context().close(); const p2 = await openEditor(w.s, o, 1280) as any; await animation(p2, o.q); console.log("HELPER", o.entry, await p2.evaluate("window.__studio?.selected?.()?.question_id")); await timing(p2); console.log("HELPER timing", o.entry, await p2.evaluate(`[...document.querySelectorAll("[data-part-start]")].filter(e=>e.checkVisibility()).map(e=>e.getAttribute("data-part-start")).join()`)); await p2.context().close(); } } finally { await w.close(); } }, 400_000);
