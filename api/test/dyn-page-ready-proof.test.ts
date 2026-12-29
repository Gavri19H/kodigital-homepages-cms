import { setTimeout as delay } from "node:timers/promises";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { exactWait, ready } from "./helpers/page-ready";

let browser: Browser, page: Page;
const url = "https://rest.test/";
beforeAll(async () => {
  browser = await chromium.launch();
  const context = await browser.newContext();
  await context.route(url + "**", async route => {
    const path = new URL(route.request().url()).pathname;
    if (path === "/held") return;
    if (path === "/late") await delay(900);
    await route.fulfill({ contentType: "text/html", body: path === "/late" ? "answered" :
      '<span style="display:inline-block;font:24px missing, sans-serif">The quick brown fox jumps over the lazy dog</span>' });
  });
  page = await context.newPage();
});
afterAll(async () => { await browser?.close(); });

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

it("ignores endless animation, long timers, intervals and a held route after 1.5 s", async () => {
  await page.goto(url);
  const start = Date.now();
  await page.evaluate(`{
    document.body.animate({opacity:[.5,1]}, {duration:500, iterations:Infinity});
    setInterval(() => {}, 50); setTimeout(() => {}, 10000); void fetch("/held");
  }`);
  expect(await ready(page, { most: 3500 })).toBe(true);
  expect(Date.now() - start).toBeGreaterThanOrEqual(1500);
});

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
