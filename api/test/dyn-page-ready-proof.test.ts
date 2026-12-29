import { setTimeout as delay } from "node:timers/promises";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { exactWait, HELD, ready } from "./helpers/page-ready";

let browser: Browser, page: Page;
const url = "https://rest.test/";
beforeAll(async () => {
  browser = await chromium.launch();
  const context = await browser.newContext();
  await context.route(url + "**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/refused") return route.abort("connectionrefused");
    if (path === "/held") return;
    if (path === "/late") await delay(900);
    await route.fulfill({ contentType: "text/html", body: path === "/late" ? "answered" :
      '<span style="display:inline-block;font:24px missing, sans-serif">The quick brown fox jumps over the lazy dog</span>' });
  });
  page = await context.newPage();
});
afterAll(async () => { await browser?.close(); });

for (const width of [390, 1280]) {
  function proof(name: string, check: (tab: Page, errors: string[]) => Promise<void>) {
    it(`${name} at ${width}`, async () => {
      const tab = await page.context().newPage();
      const errors: string[] = [];
      tab.on("pageerror", error => errors.push(error.message));
      try {
        await tab.setViewportSize({ width, height: 844 });
        await tab.goto(url);
        await check(tab, errors);
      } finally { await tab.close(); }
    });
  }

  proof("only unhandled refusals reach pageerror", async (tab, errors) => {
    const caught = await tab.evaluate(`fetch("/refused").catch(error => error.message)`);
    expect(caught).toMatch(/failed to fetch/i);
    expect(await ready(tab)).toBe(true);
    expect(errors).toEqual([]);

    await tab.evaluate(`{
      const refused = fetch("/refused");
      addEventListener("unhandledrejection", e => {
        document.title = e.promise === refused ? "original" : "different";
      }, { once: true });
    }`);
    await expect.poll(() => errors).toEqual([caught]);
    expect(await ready(tab)).toBe(true);
    expect(await tab.title()).toBe("original");
    expect(errors).toEqual([caught]);
  });

  proof("keeps rejection order", async (tab, errors) => {
    await tab.evaluate(`{
      void Promise.reject(new Error("first"));
      void fetch("/", { signal: AbortSignal.abort(new Error("middle")) });
      void Promise.reject(new Error("last"));
    }`);
    await expect.poll(() => errors).toEqual(["first", "middle", "last"]);
  });

  proof("preserves timer IDs and callback stacks", async (tab, errors) => {
    const result = await tab.evaluate(`new Promise(resolve => {
      const cancelled = setTimeout(() => { throw Error("cancelled timer ran"); });
      const active = setTimeout(function callback() {
        const caller = {};
        Error.captureStackTrace(caller, callback);
        resolve([Number.isInteger(active), active !== cancelled, caller.stack]);
      });
      clearInterval(cancelled);
    })`);
    expect(result).toEqual([true, true, "Error"]);
    expect(errors).toEqual([]);
  });

  proof("follows a replacement fetch into a worker", async (tab, errors) => {
    const started = tab.waitForRequest(url + "late");
    await tab.evaluate(`{
      const frame = document.body.appendChild(document.createElement("iframe"));
      const source = w => [String(w.fetch), String(w.XMLHttpRequest.prototype.send)];
      const originals = [source(window), source(frame.contentWindow)];
      const script = 'onmessage = async e => postMessage([String(fetch), String(XMLHttpRequest.prototype.send), await (await fetch(e.data)).text()])';
      const worker = new Worker(URL.createObjectURL(new Blob([script], { type: "text/javascript" })));
      const replacement = path => new Promise(resolve => {
        worker.onmessage = ({ data }) => {
          const body = data.pop();
          if (!originals.every(pair => String(pair) === String(data))) throw Error("wrapped request functions");
          resolve(new Response(body));
        };
        worker.postMessage(new URL(path, location).href);
      });
      window.fetch = replacement;
      void fetch("/late").then(r => r.text()).then(text => {
        document.title = fetch === replacement ? text : "replaced";
      });
    }`);
    await started;
    expect(await ready(tab)).toBe(true);
    expect(errors).toEqual([]);
    expect(await tab.title()).toBe("answered");
  });
}

it("the old wait misses a 900 ms response and the wrapped wait sees it", async () => {
  await page.goto(url);
  await page.evaluate(`void fetch('/late').then(r => r.text()).then(t => document.title = t)`);
  await exactWait(page, 50);
  expect(await page.title()).toBe("");
  const start = Date.now();
  await page.waitForTimeout(50);
  expect(await page.title()).toBe("answered");
  expect(Date.now() - start).toBeGreaterThanOrEqual(50);
});

it("follows short timers through a chain, including callback arguments", async () => {
  await page.goto(url);
  await page.evaluate(`void setTimeout(function (n) {
    setTimeout(() => document.title = this === window ? n : "wrong receiver", 150)
  }, 120, "chain")`);
  expect(await ready(page)).toBe(true);
  expect(await page.title()).toBe("chain");
});

it("tracks canvas XHR, redraws and finite motion across frames", async () => {
  await page.goto(url);
  await page.evaluate(`{
    const f = document.createElement("iframe");
    f.src = "/canvas"; document.body.append(f);
  }`);
  const canvas = page.frameLocator("iframe").locator("span");
  await canvas.evaluate((span: any) => {
    const w = span.ownerDocument.defaultView, xhr = new w.XMLHttpRequest();
    xhr.open("GET", "/late");
    xhr.onload = () => {
      let i = 0;
      function draw() {
        span.textContent = String(++i);
        if (i < 8) w.requestAnimationFrame(draw);
        else span.animate({ opacity: [0, 1] }, 240).finished.then(() => span.textContent = "done");
      }
      draw();
    };
    xhr.send();
  });
  await page.frames()[1]!.waitForTimeout(10);
  expect(await canvas.textContent()).toBe("done");
}, 10_000);

it("ignores endless animation, long timers, intervals and a held route after a while", async () => {
  await page.goto(url);
  const start = Date.now();
  await page.evaluate(`{
    document.body.animate({opacity:[.5,1]}, {duration:500, iterations:Infinity});
    setInterval(() => {}, 50); setTimeout(() => {}, 10000); void fetch("/held");
  }`);
  expect(await ready(page, { most: HELD + 3000 })).toBe(true);
  expect(Date.now() - start).toBeGreaterThanOrEqual(HELD);
});

it("does not wait for the fail-safe of a part, but for every other animation, late or soon", async () => {
  const css = (rule: string) => page.evaluate(r => { const st = (globalThis as any).document.createElement("style");
    st.textContent = `@keyframes lg-dyn-failsafe{to{opacity:1}} @keyframes other{to{opacity:.5}} body{animation:${r}}`; (globalThis as any).document.head.append(st); }, rule);
  await page.goto(url);
  let start = Date.now();
  await css("lg-dyn-failsafe 0s 60s forwards");
  expect(await ready(page)).toBe(true);
  expect(Date.now() - start).toBeLessThan(4000);
  await page.goto(url); start = Date.now();
  await css("other .4s 2s forwards");
  expect(await ready(page)).toBe(true);
  expect(Date.now() - start).toBeGreaterThanOrEqual(2300);
}, 20_000);

it("sees a change in a popup opened on an address", async () => {
  await page.goto(url);
  const opened = page.waitForEvent("popup");
  await page.evaluate(`void window.open("/")`);
  const popup = await opened;
  await popup.waitForURL(url);
  await popup.evaluate(`{ let n = 0; (function next() { document.title = String(++n); if (n < 40) requestAnimationFrame(next); })(); }`);
  expect(await ready(popup)).toBe(true);
  expect(await popup.title()).toBe("40");
}, 10_000);

it.runIf(process.env.LG_AS_GITHUB === "1")("measures wider type and slower CPU on a new page and popup", async () => {
  const next = await page.context().newPage();
  await next.goto(url);
  async function compare(tab: Page) {
    const ratio = await tab.locator("span").evaluate((el: any) => {
      const wide = el.getBoundingClientRect();
      el.style.setProperty("letter-spacing", "normal", "important");
      const normal = el.getBoundingClientRect();
      return [wide.width / normal.width, wide.height / normal.height] as const;
    });
    expect(ratio[1]).toBe(1);
    expect(Math.abs(ratio[0] - 1 - Number(process.env.LG_WIDER ?? 6) / 100)).toBeLessThan(.02);
    const measure = () => tab.evaluate(() => {
      const times = [];
      let x = 1;
      for (let j = 0; j < 5; j++) {
        const start = performance.now();
        for (let i = 0; i < 30_000_000; i++) x = Math.imul(x, 31) + i | 0;
        times.push(performance.now() - start);
      }
      return { ms: times.sort((a, b) => a - b)[2]!, x };
    });
    const slow = await measure();
    const session = await tab.context().newCDPSession(tab);
    await session.send("Emulation.setCPUThrottlingRate", { rate: 1 });
    const normal = await measure();
    console.info({ width: ratio[0], slowdown: slow.ms / normal.ms });
    expect(slow.x).toBe(normal.x);
    expect(slow.ms / normal.ms).toBeGreaterThan(Number(process.env.LG_SLOW ?? 3) * .6);
  }
  await compare(next);
  // An opener and popup can share a renderer. Reset the opener before creating the popup.
  const opened = next.waitForEvent("popup");
  await next.evaluate(`void window.open("/")`);
  const popup = await opened;
  await popup.waitForURL(url);
  expect(await ready(popup)).toBe(true);
  await compare(popup);
}, 30_000);
