import { chromium, type Request } from "playwright";
import { browserArgs } from "./browser-args";
import admin from "../../src/admin/router";
import { ctxCapture } from "./leadgen-analytics-harness";
import type { openCatalogue } from "./catalogue-store";

export type CatalogueDb = Awaited<ReturnType<typeof openCatalogue>>;

export async function adminBrowser(db: CatalogueDb, onRefused?: (request: Request) => void) {
  const browser = await chromium.launch({ args: browserArgs });
  const context = await browser.newContext({ serviceWorkers: "block" });
  const page = await context.newPage();
  // The cases check that a result comes, not how fast; a missing one stays red. Macs keep 2 s, so a slow editor shows there.
  page.setDefaultTimeout(process.env.GITHUB_ACTIONS === "true" ? 20_000 : 2000);
  const origin = "https://editor.invalid";
  const requests: Array<{ method: string; path: string; status: number; body: string | null; reply?: string }> = [];
  const failures: string[] = [];
  page.on("pageerror", error => failures.push(error.message));
  page.on("dialog", dialog => dialog.accept());
  await context.route("**/*", async route => {
    const r = route.request(), u = new URL(r.url()), path = u.pathname + u.search;
    if (u.origin !== origin || !/^\/(?:api\/)?admin\//.test(path)) {
      onRefused?.(r);
      return route.abort();
    }
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const method = r.method(), body = r.postData();
    // Conversions is a separate service. This pre-save request just
    // checks for possible duplicate pixels across the two products.
    const response = path === "/api/admin/conversions/double-count-check"
      ? Response.json({ warnings: [] }) : await admin.request(path, { method, body, headers: r.headers() }, db.environment, ctx);
    await Promise.all(promises);
    const content = await response.text();
    requests.push({ method, path, status: response.status, body, reply: method === "GET" ? undefined : content });
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: content });
  });
  async function visit(path: string) {
    // Under load the page's own move after a save can still be under way and take this one's place (aborted,
    // interrupted, or no response): then again, when that move has arrived. Any other error, and a page that isn't ok, stays an error.
    let res: Awaited<ReturnType<typeof page.goto>> = null;
    for (let i = 0; i < 3 && !res; i++) {
      if (i) await page.waitForLoadState("load");
      res = await page.goto(origin + "/admin/leadgen" + path, { waitUntil: "load", timeout: 12000 }).catch((error: Error) => {
        if (i < 2 && /net::ERR_ABORTED|interrupted by another navigation/.test(error.message)) return null;
        throw error;
      });
    }
    if (!res?.ok()) throw Error("Could not load editor " + path + " " + res?.status());
  }
  return { browser, page, requests, failures, visit, close: () => browser.close() };
}
