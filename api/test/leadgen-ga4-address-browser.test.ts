// S0-0189 in Chromium, against a fake Google. Real Google is never called: every request is answered here.
import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { ga4HeadSnippet } from "../src/public/leadgen/serve";
import { browserArgs } from "./helpers/browser-args";

declare const window: any, location: any, history: any, document: any;
const id = "G-QUOTE123", site = "https://quotes.example/lg/home";

/** Google's script as documented (an event's value, then config's, then the page's own; ga-disable stops a send). Where the
 *  documentation is silent it does the worst: after a history change it reports the address bar and the address before, raw. */
function fakeGoogle(measurementId: string) {
  const w = window as any, config: Record<string, unknown> = {}, page: Record<string, unknown> = {};
  let before = location.href;
  function send(event: string, values: Record<string, unknown>) {
    if (w["ga-disable-" + measurementId] === true) return;
    const all: Record<string, unknown> = { page_location: location.href.split("#")[0], page_referrer: document.referrer, ...page, ...config, ...values };
    void fetch("https://www.google-analytics.com/g/collect?" + new URLSearchParams({ en: event, dl: String(all.page_location), dr: String(all.page_referrer) }));
  }
  function run([command, name, values = {}]: any[]) {
    if (command === "event") send(name, values);
    if (command === "set") Object.assign(page, name);
    if (command !== "config" || name !== measurementId) return;
    Object.assign(config, values);
    send("page_view", {});
  }
  function moved() {
    send("page_view", { page_location: location.href, page_referrer: before });
    before = location.href;
  }
  for (const call of w.dataLayer) run(Array.from(call));
  w.dataLayer.push = (call: ArrayLike<unknown>) => run(Array.from(call));
  for (const name of ["pushState", "replaceState"] as const) {
    const original = history[name];
    history[name] = function (this: unknown, ...args: unknown[]) { original.apply(this, args); moved(); };
  }
  addEventListener("popstate" as any, moved);
  w.googleRuns = true;
}

describe.skipIf(!existsSync(chromium.executablePath()))("S0-0189 what Google receives", { timeout: 60_000 }, () => {
  let browser: Browser, page: Page, sent: string[], early = "", filled: string[] = [];
  beforeAll(async () => {
    browser = await chromium.launch({ args: browserArgs });
    page = await browser.newPage();
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.hostname === "quotes.example") {
        return route.fulfill({ contentType: "text/html", body: `<!doctype html><head>${early}${ga4HeadSnippet(id, filled)}</head><body><script>history.pushState({ guard: 1 }, "")</script></body>` });
      }
      if (url.hostname === "www.googletagmanager.com") return route.fulfill({ contentType: "text/javascript", body: `var __name=f=>f;(${fakeGoogle})(${JSON.stringify(id)})` });
      if (url.pathname !== "/g/collect") return route.abort();
      sent.push([url.searchParams.get("en"), url.searchParams.get("dl"), url.searchParams.get("dr")].join(" | "));
      return route.fulfill({ status: 204, headers: { "access-control-allow-origin": "*" } });
    });
  });
  afterAll(() => browser?.close());
  beforeEach(() => { sent = []; early = ""; filled = []; });
  const visit = async (rest: string, referer?: string) => {
    await page.goto("about:blank");
    await page.goto(site + rest, { referer });
    await page.waitForFunction("window.googleRuns");
  };
  const go = (rest: string) => page.evaluate(url => { history.pushState({}, "", url); }, site + rest);
  const off = () => page.evaluate(key => (window as any)[key], "ga-disable-" + id);
  const received = async (count: number) => {
    await expect.poll(() => sent.length).toBeGreaterThanOrEqual(count);
    await page.evaluate(() => new Promise(done => setTimeout(done, 100)));
    return sent;
  };

  it("the first page view and every event of a visit with ?email= carry the cleaned address", async () => {
    await visit("?utm_source=x&email=pat%40example.com&step=1#top");
    await page.evaluate(() => { (window as any).gtag("event", "quote_start", {}); });
    expect(await received(2)).toEqual([`page_view | ${site}?utm_source=x&step=1 | `, `quote_start | ${site}?utm_source=x&step=1 | `]);
    expect(new URL(page.url()).searchParams.get("email")).toBe("pat@example.com");
  });
  it("a referrer with personal data is cleaned", async () => {
    await visit("", "https://quotes.example/before?phone=555&a=1");
    expect(await received(1)).toEqual([`page_view | ${site} | https://quotes.example/before?a=1`]);
  });
  it("a parameter this funnel fills an answer from is left out", async () => {
    filled = ["who"];
    await visit("?Who=pat&a=1");
    expect(await received(1)).toEqual([`page_view | ${site}?a=1 | `]);
  });
  it("history.pushState with ?email= is never silenced (X96 (23)): it and the next address, which names it as referrer, report clean", async () => {
    await visit("?a=1");
    await go("?email=pat%40example.com");
    expect(await off()).toBeUndefined();
    await go("?a=2");
    expect(await off()).toBeUndefined();
    await go("?a=3");
    expect(await off()).toBeUndefined();
    await page.evaluate(() => { (window as any).gtag("event", "quote_start", {}); });
    expect(await received(5)).toEqual([`page_view | ${site}?a=1 | `, `page_view | ${site} | ${site}?a=1`, `page_view | ${site}?a=2 | ${site}`, `page_view | ${site}?a=3 | ${site}?a=2`, `quote_start | ${site}?a=3 | `]);
  });
  it("Back to the address with ?email= and a # part with one are never silenced (X96 (23)) and report no personal data", async () => {
    await visit("?email=pat%40example.com");
    await go("?a=2");
    await go("?a=3");
    await page.goBack();
    await page.goBack();
    expect(await off()).toBeUndefined();
    expect(await received(5)).toHaveLength(5);
    await visit("?a=1");
    await page.evaluate(() => { location.hash = "email=pat@example.com"; });
    await received(6);
    expect(await off()).toBeUndefined();
    expect(sent.join("\n")).not.toMatch(/email|pat/);
  });
  it("a visit without personal data loses no page view and never meets the switch", async () => {
    await visit("?utm_source=News%20Letter#top", "https://search.example/?q=a");
    await go("?a=2");
    await go("?a=3");
    expect(await received(3)).toEqual([`page_view | ${site}?utm_source=News%20Letter | https://search.example/?q=a`,
      `page_view | ${site}?a=2 | ${site}?utm_source=News%20Letter#top`, `page_view | ${site}?a=3 | ${site}?a=2`]);
    expect(await off()).toBeUndefined();
  });
  it("a second push of the landing address with ?email= is never silenced (X96 (23)): its page view and the event report clean", async () => {
    await visit("?email=pat%40example.com");
    await page.evaluate(() => { history.pushState({}, ""); (window as any).gtag("event", "quote_start", {}); });
    expect(await received(3)).toEqual([`page_view | ${site} | `, `page_view | ${site} | ${site}`, `quote_start | ${site} | `]);
  });
  it("a visitor's own switch stays as it was set", async () => {
    early = `<script>window["ga-disable-${id}"]=true</script>`;
    await visit("?a=1");
    for (const rest of ["?email=pat%40example.com", "?a=2", "?a=3"]) await go(rest);
    expect(await off()).toBe(true);
    expect(sent).toEqual([]);
  });
});
