// A visitor: a real browser that opens a funnel at a width and does what a person does there.
import { spawn, type ChildProcess } from "node:child_process";
import { chromium, type BrowserContext, type Page, type Request as Sent } from "playwright";
import type { Funnel } from "./funnel";
import { bodyText, type Call, type Line, type Partners } from "./partners";

export interface Visit {
  /** The name of the screen that shows, "" when none does. */
  screen(): Promise<string>;
  untilScreen(name: string): Promise<void>; untilWords(words: string): Promise<void>;
  type(value: string): Promise<void>; leaveField(how: "Tab" | "a tap beside it"): Promise<void>;
  /** Each gives the time just before the finger goes down. */
  tap(words: string): Promise<number>; tapTwice(words: string): Promise<{ first: number; second: number }>; back(): Promise<number>;
  reload(): Promise<void>; quiet(): Promise<void>; picture(file: string): Promise<void>;
  /** Goes to another page, or closes the tab; then waits until quiet. */
  leave(how?: "to another page" | "closes the tab"): Promise<void>;
  /** The kit's log since this visit began, all sides; `arrived`: only what reached a partner. */
  lines(): Line[]; arrived(partner?: string): Line[];
  /** What the person did, and errors of the page, each with its time. */
  story(): { at: number; what: string }[];
  began: number; page: Page;
  close(): Promise<void>;
}
export interface Visitors { open(funnel: Funnel, o?: { width?: number; testVisit?: boolean }): Promise<Visit>; close(): Promise<void> }

const pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

/** A screen of its own that nobody sees, so that an ordinary browser window can open on it. */
async function ownScreen(): Promise<{ name: string; process: ChildProcess }> {
  const process = spawn("Xvfb", ["-displayfd", "3", "-screen", "0", "1600x1200x24", "-nolisten", "tcp", "-nolisten", "unix", "-listen", "local"], { stdio: ["ignore", "ignore", "ignore", "pipe"] });
  const name = await new Promise<string>((done, fail) => {
    let said = "";
    process.on("error", (e) => fail(new Error("the kit needs Xvfb: " + e.message)));
    process.on("exit", (code) => fail(new Error("Xvfb ended with " + code)));
    process.stdio[3]!.on("data", (d) => { said += d; if (said.includes("\n")) done(":" + said.trim()); });
  });
  return { name, process };
}

export async function startVisitors(partners: Partners): Promise<Visitors> {
  // Every address but the site's own, this machine's too, leads to the partners of the kit (a proxy per visitor); nothing real can be reached.
  // The site turns a browser without a window away as a robot. The kit opens a real window and doesn't change the browser's name.
  const own = await ownScreen();
  const browser = await chromium.launch({ headless: false, env: { ...process.env, DISPLAY: own.name } as Record<string, string>, args: ["--host-resolver-rules=MAP *.localhost 127.0.0.1, MAP * ~NOTFOUND, EXCLUDE 127.0.0.1", "--ignore-certificate-errors"] }).catch((e) => { own.process.kill(); throw e; });

  async function open(funnel: Funnel, o: { width?: number; testVisit?: boolean } = {}): Promise<Visit> {
    const width = o.width ?? 390, phone = width < 768, height = phone ? 844 : 900;
    const url = o.testVisit ? await funnel.testUrl() : funnel.url, site = new URL(url).host;
    const from = partners.lines().length, fromArrived = partners.arrived().length, began = Date.now(), story: { at: number; what: string }[] = [];
    const did = (what: string) => { story.push({ at: Date.now(), what }); };
    const ctx: BrowserContext = await browser.newContext({ viewport: { width, height }, hasTouch: true, isMobile: phone, proxy: { server: `http://127.0.0.1:${partners.port}`, bypass: "<-loopback>," + site } });
    const page: Page = await ctx.newPage(); page.setDefaultTimeout(8000);
    let waiting = 0, last = Date.now();
    page.on("pageerror", (e) => did("PAGE ERROR " + e));
    const call = (r: Sent): Call => {
      const bytes = r.postDataBuffer(), headers = r.headers();
      return { from: "page", to: new URL(r.url()).host === site ? "server" : partners.whose(r.url()), method: r.method(), url: r.url(), headers, body: bytes ? bodyText(bytes, headers["content-type"]) : /^(GET|HEAD)$/.test(r.method()) ? "" : "[the browser shows no body here; see the line \"arrived\"]" };
    };
    const web = (r: Sent) => /^https?:/.test(r.url());
    page.on("request", (r) => { waiting++; last = Date.now(); if (web(r)) partners.write({ ...call(r), what: "sent", note: "" }); });
    page.on("response", (r) => { if (web(r.request())) partners.write({ ...call(r.request()), what: "got", note: String(r.status()) }); });
    page.on("requestfailed", (r) => { if (web(r)) partners.write({ ...call(r), what: "got nothing", note: r.failure()?.errorText ?? "" }); });
    for (const ends of ["requestfinished", "requestfailed"] as const) page.on(ends as "requestfinished", () => { waiting = Math.max(0, waiting - 1); last = Date.now(); });
    const response = await page.goto(url);
    if (response?.status() !== 200) throw new Error("visitor page: " + response?.status());

    const button = (words: string) => page.locator("button:visible, label:visible, [role=radio]:visible, a:visible").filter({ hasText: new RegExp(`^\\s*${words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`) }).first();
    const screen = (): Promise<string> => page.evaluate(() => {
      const g = globalThis as any, walk = g.document.createTreeWalker(g.document.body, 4);
      while (walk.nextNode()) {
        const el = walk.currentNode.parentElement, m = /SCREEN (\w+)/.exec(walk.currentNode.data);
        if (!m || /SCRIPT|STYLE|TEMPLATE/.test(el.tagName) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
        const b = el.getBoundingClientRect();
        if (b.width && b.right > 0 && b.left < g.innerWidth) return m[1] as string;
      }
      return "";
    }).catch(() => "");
    /** When the server last answered; a page that is still there may send something upon it. */
    const answer = () => page.isClosed() ? 0 : partners.lines().slice(from).filter((l) => l.to === "server" && /^answer/.test(l.what)).at(-1)?.at ?? 0;
    // A call that is open at a partner or at the site's server holds this up until it ends. Any other request holds it up for 2.5 seconds at most:
    // one sent while the page goes away never tells that it ended.
    const quiet = async () => {
      const start = Date.now();
      while (partners.open(from).length || Date.now() - Math.max(start, last, partners.lastMove()) < (waiting > 0 ? 2500 : 1200) || Date.now() - answer() < 1200) {
        if (Date.now() - start >= 20_000) {
          const open = partners.open(from).map((c) => `${c.method} ${c.url} (from the ${c.from})`);
          partners.write({ from: "kit", to: "", method: "", url: "", headers: {}, body: "", what: "still not quiet", note: "quiet() gave up after 20 s; " + (open.length ? "still open: " + open.join(", ") : "requests kept coming") });
          return;
        }
        await pause(100);
      }
    };
    /** The middle of a button that already stands still. */
    const spot = async (words: string) => { const b = button(words); await b.scrollIntoViewIfNeeded(); const r = (await b.boundingBox())!; return [r.x + r.width / 2, r.y + r.height / 2] as const; };
    return {
      page, began, screen, quiet, story: () => [...story],
      lines: () => partners.lines().slice(from),
      arrived: (name) => { const mine = new Set(partners.arrived().slice(fromArrived)); return partners.arrived(name).filter((l) => mine.has(l)); },
      async untilScreen(name) { const until = Date.now() + 8000; while (await screen() !== name) { if (Date.now() > until) throw new Error(`screen ${name} did not come; the page stands on "${await screen()}"`); await pause(25); } },
      async untilWords(words) { await page.getByText(words).first().waitFor(); },
      async type(value) { const b = page.locator("input:visible, textarea:visible").first(); await b.tap(); await b.press("Control+a"); await b.press("Delete"); did("types " + value); await b.pressSequentially(value, { delay: 15 }); },
      async leaveField(how) {
        if (how === "Tab") await page.keyboard.press("Tab"); else await page.touchscreen.tap(width / 2, height - 14);
        did("leaves the field by " + how);
        if (await page.evaluate(() => /INPUT|TEXTAREA/.test((globalThis as any).document.activeElement?.tagName ?? ""))) throw new Error("the field was not left by " + how);
      },
      async tap(words) { const [x, y] = await spot(words), at = Date.now(); did("taps " + words); await page.touchscreen.tap(x, y); return at; },
      async tapTwice(words) {
        const [x, y] = await spot(words), first = Date.now(); did("taps twice on " + words);
        await page.touchscreen.tap(x, y); await pause(80);
        const second = Date.now(); await page.touchscreen.tap(x, y);
        return { first, second };
      },
      async back() { const at = Date.now(); did("taps Back"); await page.locator("[data-lg-back]:visible").first().tap(); return at; },
      async reload() { did("reloads"); await page.reload(); },
      async picture(file) { await page.screenshot({ path: file, fullPage: true }); },
      async leave(how = "to another page") { await quiet(); did(how === "closes the tab" ? how : "goes " + how); if (how === "closes the tab") await page.close(); else await page.goto("about:blank"); await quiet(); },
      close: () => ctx.close()
    };
  }
  return { open, async close() { await browser.close(); own.process.kill(); } };
}
