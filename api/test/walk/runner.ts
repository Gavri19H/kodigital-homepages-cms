import { chromium, type Page, type Browser } from "playwright";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { groups, plan } from "./actions";
import { pageWork } from "./cdp";
import { diagnostics, observe, photograph, target } from "./observe";
import { longTasks, timing } from "./timing";
import { server, type Walk } from "./server";

const reason = (error: unknown) => String(error).split("\n").slice(0, 2).join(" ").slice(0, 300);

async function attach(page: Page, app: Awaited<ReturnType<typeof server>>, beforeCommit: () => Promise<void>) {
  page.setDefaultTimeout(15000);
  page.on("dialog", dialog => { void dialog.accept().catch(() => {}); });
  await page.context().route("**/*", async route => {
    const req = route.request();
    try {
      const res = await app.request(req.url(), { method: req.method(), headers: req.headers(), body: req.postDataBuffer() ?? undefined });
      const headers = Object.fromEntries(res.headers);
      delete headers["content-length"];
      const body = Buffer.from(await res.arrayBuffer());
      if (req.isNavigationRequest() && req.frame() === page.mainFrame()) await beforeCommit();
      await route.fulfill({ status: res.status, headers, body });
    } catch {
      await route.abort("failed").catch(() => {});
    }
  });
}

async function run(browser: Browser, folder: string, walk: Walk, width: number) {
  const app = await server(walk);
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, serviceWorkers: "block" });
  try {
    const page = await context.newPage();
    const { mark, spans } = diagnostics(page, folder, walk, width);
    const readTasks = await longTasks(page);
    const work = await pageWork(page, width);
    await attach(page, app, work.beforeCommit);
    for (const [index, item] of plan(page, walk, work.begin).entries()) {
      const step = index + 1;
      mark(step);
      const id = [walk, width, String(step).padStart(2, "0")].join("-");
      const start = performance.now();
      const problems: string[] = [];
      try { await item.run(); } catch (error) { problems.push(reason(error)); }
      const end = item.painted ?? performance.now();
      const cdp = await work.finish();
      const tasks = await readTasks().catch(error => { problems.push(reason(error)); return []; });
      const stored = item.reloaded || item.action === "Reload section" ? app.stored() : undefined;
      try { await item.after?.(); } catch (error) { problems.push(reason(error)); }
      const images: string[] = [];
      const seen = await observe(page, walk, item.rows).catch(error => { problems.push(reason(error)); return null; });
      try {
        const subject = item.quick || !item.part ? undefined : target(page, item.part);
        await photograph(page, folder, id, images, subject);
      } catch (error) { problems.push(reason(error)); }
      const measured = timing(item.pressed ?? start, end, app.calls, spans, tasks, item.pauses);
      const record = { walk, width, step, action: item.action, seen, stored, reloaded: item.reloaded,
        ...measured, cdp, images, failed: problems.length > 0, problems };
      appendFileSync(join(folder, "steps.jsonl"), JSON.stringify(record) + "\n");
      const { ms, serverMs, page: tasksTime, rest, walkPause } = measured;
      console.log(id, item.action, `${ms} total | ${serverMs} server | ${tasksTime.sum} page | ${rest} rest (walkPause ${walkPause})`, ...cdp.notes, ...problems);
    }
  } finally {
    await context.close();
    app.close();
  }
}

export async function collect(group: string, folder: string) {
  if (!groups[group] || !folder) throw Error("Set WALK_GROUP and WALK_OUTPUT");
  mkdirSync(folder, { recursive: true });
  for (const name of ["steps", "console-errors", "page-errors", "failed-requests", "slow-requests"]) {
    writeFileSync(join(folder, name + ".jsonl"), "");
  }
  console.log("Times in ms. Server runs in the walk process. Server and page may overlap. Rest excludes open requests and long tasks.");
  console.log("CDP deltas, durations in ms. CPU profiling adds overhead on 1280 Save, Reload section and Open section only. 390 is unprofiled.");
  const browser = await chromium.launch();
  try {
    for (const walk of groups[group]) for (const width of [390, 1280]) await run(browser, folder, walk, width);
  } finally { await browser.close(); }
}
