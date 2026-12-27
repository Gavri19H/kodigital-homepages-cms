import { it } from "vitest";
import { N, world, type One, type World } from "./helpers/dyn-t226-page";
async function probe(w: World, one: One, width: number, q2?: string) {
  const p = await w.s.open(width, 844) as any, sel = `[data-question-id="${one.q}"],[data-lg-dyn-id="${one.q}"]`;
  await p.context().addInitScript(`(()=>{window.__l=[];let old="";const f=()=>{const es=[...document.querySelectorAll(${N(sel)})];
    const line=es.map(e=>{const s=getComputedStyle(e);return [e.tagName+"."+String(e.className).slice(0,50),e.getAttribute("data-lg-motion"),e.getAttribute("data-lg-motion-armed"),"op"+(+s.opacity).toFixed(1),"disp:"+s.display,"start:"+s.getPropertyValue("--lg-look-motion-in-start"),"delay:"+s.getPropertyValue("--lg-look-motion-in-delay_ms"),"kids:"+[...e.children].map(c=>c.tagName+"/"+c.getAttribute("data-lg-motion")+"/"+(+getComputedStyle(c).opacity).toFixed(1)+"/"+getComputedStyle(c).visibility).join(","),"up:"+(e.parentElement?.className||"").toString().slice(0,40)+"/"+e.parentElement?.getAttribute("data-lg-motion")].join(" ")}).join(" || ");
    const key=line.replace(/op0\\.\\d|op1\\.0/g,m=>m==="op0.0"?"op0":m==="op1.0"?"op1":"op~").replace(/\\/0\\.[1-9]\\//g,"/~/");if(key!==old){old=key;window.__l.push(Math.round(performance.now())+" ready="+(document.querySelector("#lg-funnel-root")?.getAttribute("data-lg-ready")??"-")+" "+line)}requestAnimationFrame(f)};requestAnimationFrame(f)})()`);
  await p.goto(`https://one.test/lg/${one.slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await p.waitForTimeout(3500);
  console.log("PROBE", one.entry, width, "\n" + (await p.evaluate("window.__l")).join("\n")); await p.context().close();
}
it("probe groups", async () => { const w = await world(["part-group", "part-question-group"], false, [], { group_box: { "motion.in.start": "after_prev", "motion.in.delay_ms": 1500 } });
  try { for (const o of w.parts.values()) await probe(w, o, 390); } finally { await w.close(); } }, 300_000);
it("probe date and card", async () => { const w = await world(["part-date"], false, [], { input: { "motion.in.start": "after_prev", "motion.in.delay_ms": 1500 } });
  try { for (const o of w.parts.values()) await probe(w, o, 390); } finally { await w.close(); } }, 300_000);
