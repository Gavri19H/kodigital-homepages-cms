import { FOUR_PLAN } from "./dyn-t74-shop";
import type { Stage, Tab } from "./t39-stage";
import { expect } from "vitest";

export async function offer(s: Stage, name: string) {
    const { id } = await s.send("POST", "/dyn/l8/offers", { name, provider: "stripe", mode: "test", status: "active", products: [FOUR_PLAN], price_lists: [], codes: { from_link: false, items: [] },
      settings: { wallets: { apple_pay: false, google_pay: false, paypal: false,  }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
      label_settings: { static: { origin: "fixture" } }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },  });
  return String(id);
}

// Intercept at the Stage boundary. A dropped reply must follow an actual
// commit. Allow the editor's reconciliation GET through on the retry.
export async function save(p: Tab, path: string, selector: string, way: string, kept: () => Promise<boolean>, stage: Stage) {
  const button = p.locator(selector).filter({visible:true}).first();
  let attempts = 0, commits = 0, blocked = false, reads = 0;
  const match = (u: URL) => u.pathname.endsWith(path) && u.pathname.includes("/api/");
  await p.route(match, async r => {
    if (r.request().method() === "GET") {
      reads++;
      return blocked ? r.abort() : r.fallback();
    }
    if (!["PATCH","PUT","POST"].includes(r.request().method())) return r.fallback();
    attempts++;
    if (attempts === 1 && way === "lost") {
      const req=r.request(), u=new URL(req.url());
      const result=await stage.ask(u.pathname+u.search,{method:req.method(),headers:req.headers(),body:req.postData()});
      if(result.ok) commits++;
      return r.abort();
    }
    if (attempts === 1 && way === "refused") return r.fulfill({status:422,json:{error:"private backend detail"}});
    if (attempts === 1 && way === "offline") { blocked = true; return r.abort(); }
    return r.fallback();
  });
  p.on("response", r => {
    if (match(new URL(r.url())) && ["PATCH","PUT","POST"].includes(r.request().method()) && r.ok()) commits++;
  });
  const press = () => button.evaluate((e:any)=>{ e.click(); e.click(); });
  await press();
  await expect.poll(()=>attempts).toBe(1);
  if (way === "refused" || way === "offline") {
    const words = way === "offline" ? "Save not confirmed. Try again." : "Not saved. Try again.";
    await expect.poll(()=>p.locator("body").innerText(), {message:"Save " + way + " expected " + words}).toContain(words);
    expect(await p.locator("body").innerText()).not.toContain("private backend detail");
    expect(await kept(),"Save " + way + " lost the draft").toBe(true);
    const last = reads;
    blocked = false;
    await press();
    await expect.poll(()=>commits).toBe(1);
    if (way === "offline") expect(reads,"Save again must read first").toBeGreaterThan(last);
  } else {
    await expect.poll(()=>commits).toBe(1);
    if (way==="lost") {
      await expect.poll(async()=>reads>0 || (await p.locator("body").innerText()).includes("Save not confirmed. Try again.")).toBe(true);
      if (!await button.isDisabled() && (await p.locator("body").innerText()).includes("Save not confirmed. Try again.")) await press();
      await expect.poll(()=>reads).toBeGreaterThan(0);
    }
  }
  await expect.poll(()=>button.isDisabled()).toBe(true);
  expect(attempts,"two Save presses must make only one write per attempt").toBe(way === "twice" || way === "lost" ? 1 : 2);
  expect(await kept()).toBe(true);
  await p.unroute(match);
}


