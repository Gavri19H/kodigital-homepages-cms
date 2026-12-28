import type { Locator, Page } from "playwright";
import { judge, picture, type Region } from "./cms-design";
import { key } from "./dyn-t299d";
import { isDeepStrictEqual } from "node:util";

export const widths = [390, 1280] as const;
export const lost = "Save not confirmed. Try again.";
export const refused = "Not saved. Try again.";
export const conflict = "Changed in another window. Copy your change, reload, then save again.";
export const clean = (s: string) => s.replace(/\s+/g, " ").trim();
export const words = async (at: Locator | Page) =>
  clean(await ("locator" in at && "context" in at ? at.locator("body") : at).innerText());
export const paint = (page: Page) => page.evaluate("new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r(true))))");
export function check(press: string, saw: unknown, expected: unknown) {
  if (!isDeepStrictEqual(saw, expected))
    throw new Error(clean(press + " saw " + JSON.stringify(saw) + " expected " + JSON.stringify(expected)));
}

export async function design(page: Page, screen: string, ...regions: Region[]) {
  await paint(page);
  await picture(page, screen);
  const findings = (await Promise.all(regions.map(region => judge(page, region)))).flat();
  check("Opened " + screen + " with long values", findings.map(key), []);
}

// Let the real router commit. Lose only the reply, once, in the browser.
export async function cut(p: Page, path: RegExp, mode: "lost" | "empty" | "hang" = "lost") {
  await p.evaluate(`(() => {
    const original = window.fetch;
    window.__cut328 = null;
    window.fetch = async function(input, init) {
      const url = new URL(input.url || input, location.href);
      const method = init?.method || input.method || "GET";
      if (method === "GET" || !${path}.test(url.pathname)) return original.apply(this, arguments);
      window.fetch = original;
      const r = await original.apply(this, arguments);
      await r.clone().text();
      window.__cut328 = {method, path:url.pathname, status:r.status};
      if (!r.ok) return r;
      if ("${mode}" === "empty") return new Response("{}", {status:200,headers:{"content-type":"application/json"}});
      if ("${mode}" === "hang") return new Promise((_,reject)=>{
        const signal = init?.signal || input.signal;
        signal?.addEventListener("abort",()=>reject(new DOMException("Aborted","AbortError")));
      });
      throw new TypeError("Failed to fetch");
    };
  })()`);
}
export async function wasStored(p: Page, press: string) {
  await p.waitForFunction("window.__cut328", undefined, { timeout: 3000 });
  const reply = await p.evaluate("window.__cut328") as {status:number};
  if (reply.status < 200 || reply.status >= 300) check(press, reply, "successful write before lost reply");
  await paint(p);
}
