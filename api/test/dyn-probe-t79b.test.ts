import { afterAll, describe, expect, it } from "vitest";
import { closeBrowser, openCheckout } from "./helpers/t43-checkout";
/* eslint-disable @typescript-eslint/no-explicit-any */
afterAll(closeBrowser);
type Seen = { top: boolean; id: string; name: string };
const wait = (ms: number) => new Promise(r => setTimeout(r, ms));

async function open(run: (x: any) => Promise<void>) {
  const shop = await openCheckout({ look: "dim", fault: "paypro" });
  const { page } = shop;
  const reqs: string[] = [];
  page.on("requestfinished", async r => { const u = new URL(r.url()); if (/\/lg\/(track|attempt|plans)/.test(u.pathname)) reqs.push(r.method() + u.pathname + u.search.slice(0, 60) + " " + (await r.response())?.status() + " " + (r.postData() ?? "").slice(0, 160)); });
  const seen: Seen[] = [], errors: string[] = [];
  page.on("pageerror", e => errors.push(String(e)));
  await page.exposeFunction("t79Seen", (top: boolean, body: string) => {
    const walk = (v: any): void => {
      if (Array.isArray(v)) return v.forEach(walk);
      if (!v || typeof v !== "object") return;
      const name = v.event_name ?? v.event ?? v.name ?? v.type;
      if (v.event_id && typeof name === "string" && !seen.some(s => s.id === v.event_id && s.top === top)) seen.push({ top, id: v.event_id, name });
      Object.values(v).forEach(walk);
    };
    try { walk(JSON.parse(body)); } catch { /* not JSON */ }
  });
  await page.addInitScript(() => {
    const w = globalThis as any, top = w.top === w;
    const tell = async (url: any, body: any) => { if (String(url?.url ?? url).includes("/lg/track")) w.t79Seen(top, typeof body === "string" ? body : await new w.Response(body).text()); };
    const beacon = w.navigator.sendBeacon.bind(w.navigator), get = w.fetch.bind(w);
    w.navigator.sendBeacon = (u: any, b: any) => { void tell(u, b); return beacon(u, b); };
    w.fetch = (u: any, o: any) => { if (o?.body) void tell(u, o.body); return get(u, o); };
    if (!top) return;
    w.held = [];
    w.addEventListener("message", (e: any) => {
      if (e.data?.type !== "returned" || e.again) return;
      e.stopImmediatePropagation(); w.held.push(e);
    }, true);
    w.deliver = () => { for (const h of w.held) { const e: any = new w.MessageEvent("message", { data: h.data, origin: h.origin, source: h.source }); e.again = true; w.dispatchEvent(e); } };
  });
  const home = page.url();
  await page.goto(home);
  const back = (outcome: string, more = "") => { const u = new URL(home); u.searchParams.set("lg_pp_return", "1"); u.searchParams.set("outcome", outcome); return u.href + more; };
  const views = (top: boolean) => seen.filter(s => s.top === top && s.name === "quote_view").length;
  const roots = async () => Promise.all(page.frames().slice(1).map(f => f.locator("#lg-funnel-root,[data-lg-mount]").count()));
  // A page of our own, or of another site, with only a frame in it.
  const framed = async (src: string, at = new URL(home).origin + "/t79-blank") => {
    await page.route(at, r => r.fulfill({ contentType: "text/html", body: "<!doctype html><p>Blank</p>" }));
    await page.goto(at);
    await page.evaluate(s => { const d = (globalThis as any).document, f = d.createElement("iframe"); f.src = s; d.body.append(f); }, src);
    await wait(4000);
  };
  try { await run({ shop, page, seen, errors, home, back, views, roots, framed }); }
  catch (e) { throw new Error(String(e) + "\n" + JSON.stringify({ seen, errors, reqs, urls: page.frames().map((f: any) => f.url()), text: await Promise.all(page.frames().map((f: any) => f.evaluate(() => (globalThis as any).document.documentElement.outerHTML.slice(0, 300)).catch(String))) }), { cause: e }); }
  finally { await shop.close(); }
}

describe("T79.1 probe", () => {
  for (const outcome of ["completed", "declined", "waiting", "review"]) it("shop " + outcome, () => open(async ({ shop, page, seen, errors, back, views, roots }) => {
    await shop.enter();
    await expect.poll(() => views(true), { timeout: 5000 }).toBe(1);
    await page.locator(".lg-dyn-pay-submit:visible").tap();
    await page.frameLocator("iframe").getByText("The PayPro shop").waitFor();
    await page.frames().find((f: any) => f.url() === shop.openings[0]).goto(back(outcome), { waitUntil: "commit" });
    await wait(3000);
    expect(await page.evaluate(() => (globalThis as any).held.map((e: any) => e.data))).toEqual([{ type: "returned", outcome }]);
    expect.soft(seen.filter((s: Seen) => !s.top)).toEqual([]);
    expect.soft(await roots()).toEqual([0]);
    expect(page.frames()[1].url()).not.toContain("lg_pp_");
    await page.evaluate(() => (globalThis as any).deliver());
    if (outcome === "declined") await page.getByRole("button", { name: /^try again$/i }).waitFor();
    if (outcome === "completed") await page.getByText("Your PayPro order is awaiting payment confirmation.").waitFor();
    await wait(500);
    expect(views(true)).toBe(1); expect(shop.openings).toHaveLength(1); expect(errors).toEqual([]);
    await page.reload(); await wait(2000);
    expect(views(true)).toBe(2);
  }), 60_000);

  it("no payment in the tab: return counts nothing, plain link counts one", () => open(async ({ page, home, back, views, roots, framed, errors }) => {
    await framed(back("review"));
    expect.soft(views(false)).toBe(0); expect.soft(await roots()).toEqual([0]);
    expect(await page.evaluate(() => (globalThis as any).held.length)).toBe(0);
    const before = views(false);
    await framed(home);
    expect(views(false) - before).toBe(1); expect(errors).toEqual([]);
  }), 60_000);

  it("storage blocked in the frame: nothing counted, no error", () => open(async ({ page, back, views, framed, errors }) => {
    await page.addInitScript(() => { const w = globalThis as any; if (w.top !== w) for (const k of ["sessionStorage", "localStorage"]) Object.defineProperty(w, k, { get() { throw new Error("blocked"); } }); });
    await framed(back("review"));
    expect(views(false)).toBe(0); expect(errors).toEqual([]);
  }), 60_000);

  it("full-page return counts its visit", () => open(async ({ page, back, views }) => {
    await wait(1500); const n = views(true);
    await page.goto(back("declined")); await wait(2500);
    expect(views(true) - n).toBe(1); expect(await page.locator("#lg-funnel-root").count()).toBe(1);
  }), 60_000);

  it("another site around it: as before", () => open(async ({ back, views, roots, framed }) => {
    await framed(back("review"), "http://other-site.example/");
    expect(views(false)).toBe(1); expect((await roots())[0]).toBeGreaterThan(0);
  }), 60_000);

  for (const [name, attr] of [["preview", "preview"], ["no published root", "id"]] as const) it(name + ": as before", () => open(async ({ page, back, views, roots, framed }) => {
    await page.addInitScript((a: string) => { const d = (globalThis as any).document; d.addEventListener("readystatechange", () => {
      const r = d.getElementById("lg-funnel-root"); if (d.readyState !== "interactive" || !r) return;
      if (a === "id") r.removeAttribute("id"); else r.setAttribute("data-lg-preview", "1");
    }); }, attr);
    await framed(back("review"));
    expect((await roots())[0]).toBeGreaterThan(0); expect(views(false)).toBe(attr === "id" ? 1 : 0);
  }), 60_000);

  for (const [name, more, marker] of [["add-on's return", "&lg_pay_return=addon", true], ["bank's return", "&lg_pay_return=1", false]] as const) it(name + " in a frame: as before", () => open(async ({ page, home, back, views, roots, framed }) => {
    const key = "lg-dyn-addon-return:";
    await page.addInitScript(([k, on]: any) => { const w = globalThis as any; if (w.top === w || !on) return;
      new w.MutationObserver((_: any, o: any) => { const r = w.document.getElementById("lg-funnel-root"); if (!r) return; o.disconnect();
        w.sessionStorage.setItem(k + r.getAttribute("data-quote-id"), JSON.stringify({ mode: "one_tap", paymentMethod: "card", attemptId: "00000000-0000-4000-8000-000000000001", section: 1, offerId: "x", planId: "y", intentId: "pi_1", startedAt: Date.now() }));
      }).observe(w.document, { childList: true, subtree: true }); }, [key, marker]);
    const at = marker ? new URL(back("review")) : new URL(home);
    for (const [k, v] of new URLSearchParams(more)) at.searchParams.set(k, v);
    await framed(at.href);
    expect((await roots())[0]).toBeGreaterThan(0); expect(views(false)).toBe(1);
  }), 60_000);
});
