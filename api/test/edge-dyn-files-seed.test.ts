// F4: the minutes of a release. A page of the new server names files that the server before it doesn't know. The page of
// the older engine survives that: its file is in the shared cache before the page goes out (edge-runtime-seed.test.ts).
// Here the same for a page on the newer engine: its engine and packs, in the page and named by the payment replies.
import { chromium, type Browser } from "playwright";
import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import { LEADGEN_TEMPLATE_VERSION } from "../src/cache/cache-keys";
import { gatewayFetch } from "../src/edge/gateway";
import type { LeadgenSnapshotEntry } from "../src/edge/leadgen-select";
import type { PublicPageProps, SiteSnapshot } from "../src/edge/types";
import { honoFetch } from "../src/index";
import { PUBLIC_FONT_FILES } from "../src/public/assets/public-fonts.generated";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_FILE } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { LEADGEN_FONT_FILES } from "../src/public/leadgen/designs/fonts.generated";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { part } from "./helpers/dyn-look-p05-draw";

const BASE = "/lg/runtime/dyn/", MARKERS = "/__edge/page-files/", VARIANT = "lgn_00000000000000000000000001";
/** The list for every page today: runtime, public style and script, fonts. */
const EVERY_PAGE = 3 + PUBLIC_FONT_FILES.size + LEADGEN_FONT_FILES.size;
/** The payment replies name these (l10/index.ts, l10/server/intent.ts); no page does. */
const PAYMENT = ["l10-checkout", "l10-form", "l10-stripe", "l10-paypro", "l10-addons", "l10-paypro-addons"];
const pack = (name: string) => BASE + LG_DYN_PACKS[name]!.file, ENGINE = BASE + LG_DYN_ENGINE_FILE;
const tags = (...files: string[]) => files.map(f => `<script src="${f}" defer></script>`).join("");
const html = (head: string, body = "") => `<html><head>${head}</head><body>${body}<!--LG_ASSIGN--></body></html>`;
const quote: LeadgenSnapshotEntry = {
  quoteId: "lgq_00000000000000000000000001", defaultFunnelId: 1, rules: [], offerLocations: {},
  funnels: [{ id: 1, abTest: null, variants: [{ public_id: VARIANT, variant_label: "A", traffic_allocation_bp: 10000 }] }],
};
const { db } = makeFakeDb([{ match: "FROM domains d INNER JOIN sites", row: { site_id: "site-a", hostname: "split.example", status: "active" } }]);
const env = { ...buildEnv(db), EDGE_HEDGE_MS: "0" };

function harness(shell: string, etag = '"shell"') {
  const entries = new Map<string, Response>();
  const match = vi.fn<Cache["match"]>(async key => entries.get(new Request(key).url)?.clone());
  const put = vi.fn<Cache["put"]>(async (key, response) => { entries.set(new Request(key).url, response); });
  vi.stubGlobal("caches", { default: { match, put } });
  vi.spyOn(Math, "random").mockReturnValue(0.5); // Skip sampled cache statistics.
  const ctx = {
    props: {}, passThroughOnException() {}, waitUntil: vi.fn<(task: Promise<unknown>) => void>(),
    get tracing(): never { throw new Error("unexpected tracing access"); },
    exports: { PublicPage: ({ props }: { props: PublicPageProps }) => ({
      async fetch(request: Request) {
        if (props.variantKey === "snap") return Response.json({
          v: 1, siteId: "site-a", hostname: new URL(request.url).hostname, status: "active",
          contentVersion: 1, settingsVersion: 1, writeBookmark: null, timeZone: null, language: null,
          builtAt: 1, listicles: {}, leadgen: { "/lg": quote, home: quote },
        } satisfies SiteSnapshot);
        return new Response(shell, { headers: { "Content-Type": "text/html; charset=utf-8", ETag: etag, "cf-cache-status": "HIT" } });
      },
    }) },
  } satisfies ExecutionContext;
  /** The new server: its page, and what it puts into the shared cache on the way. */
  const visit = (origin: string, path = "/lg/home", app = honoFetch) => gatewayFetch(new Request(origin + path), env, ctx, app);
  /** The server before the release: it reads the shared cache like today's, and knows none of the new files. */
  const unknown = vi.fn(() => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } }));
  const oldServer = (url: string) => gatewayFetch(new Request(url), env, ctx, unknown);
  const puts = () => put.mock.calls.map(([key]) => new URL(new Request(key).url).pathname);
  return { entries, match, put, puts, visit, oldServer, unknown };
}
let browser: Browser | undefined;
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
afterAll(async () => { await browser?.close(); });

/** Every file of `names`, asked of the old server after the page went out: status and exact bytes of the new server's own route. */
async function expectServed(h: ReturnType<typeof harness>, origin: string, names: readonly string[]) {
  for (const name of names) {
    const got = await h.oldServer(origin + name), own = await honoFetch(new Request(origin + name), env);
    expect(own.status, `${name} is a file of the new server`).toBe(200);
    expect.soft(got.status, `${name} from the server before the release`).toBe(200);
    if (got.status !== 200) continue;
    expect(await got.text(), name).toBe(await own.text());
    for (const header of ["Content-Type", "Cache-Control", "X-Content-Type-Options"]) expect(got.headers.get(header), `${name} ${header}`).toBe(own.headers.get(header));
  }
}

describe("a page on the newer engine during a release", () => {
  it("control: before any page went out, the old server doesn't know the files", async () => {
    const h = harness(html(tags(ENGINE)));
    expect((await h.oldServer("https://cold.example" + ENGINE)).status).toBe(404);
    expect(h.unknown).toHaveBeenCalledTimes(1);
  });

  it("the engine and every pack the page loads are there for the old server", async () => {
    const origin = "https://engine.example", files = [ENGINE, pack("l1-inputs"), pack("l2-choice"), pack("l7")], h = harness(html(tags(...files)));
    const page = await h.visit(origin);
    expect(page.status).toBe(200);
    await expectServed(h, origin, files); // the page is out: whatever it needs must be there already, not "soon"
  });

  it("so are the packs a page only names, to load them later", async () => {
    const origin = "https://later.example", h = harness(html(tags(ENGINE), `<div data-lg-review-slides="${pack("l9")}"></div>`
      + `<script type="application/json" id="lg-config">${JSON.stringify({ dyn: { quote: { nav_pack: pack("l3-stick"), progress_pack: pack("l6-progress") } } })}</script>`));
    await h.visit(origin);
    await expectServed(h, origin, [ENGINE, pack("l9"), pack("l3-stick"), pack("l6-progress")]);
  });

  it("so are the packs the payment replies name, or a visitor can't pay", async () => {
    const origin = "https://pay.example", h = harness(html(tags(ENGINE, pack("l10"))));
    await h.visit(origin);
    await expectServed(h, origin, PAYMENT.map(pack));
  });

  it("also when the page comes from the live renderer, because the site's own list could not be read", async () => {
    const origin = "https://live.example", files = [ENGINE, pack("l7")], shell = html(tags(...files)), h = harness(shell);
    const ctx = { props: {}, exports: {}, passThroughOnException() {}, waitUntil() {}, get tracing(): never { throw new Error("unexpected tracing access"); } } satisfies ExecutionContext;
    const page = await gatewayFetch(new Request(origin + "/lg/home"), env, ctx, () => new Response(shell, { headers: { "Content-Type": "text/html; charset=utf-8" } }));
    expect(await page.text()).toBe(shell);
    await expectServed(h, origin, files);
  });

  it("a second page of the same site brings its own files, and none is written twice", async () => {
    const origin = "https://two.example", one = harness(html(tags(ENGINE, pack("l7"))));
    await one.visit(origin);
    const two = harness(html(tags(ENGINE, pack("l2-choice"))), '"other"');
    for (const [key, value] of one.entries) two.entries.set(key, value);
    await two.visit(origin);
    await expectServed(two, origin, [ENGINE, pack("l7"), pack("l2-choice")]);
    expect(two.puts()).not.toContain(ENGINE);
    const asked = two.match.mock.calls.length, written = two.put.mock.calls.length;
    await two.visit(origin);
    expect([two.match.mock.calls.length, two.put.mock.calls.length], "a page seen before asks nothing").toEqual([asked, written]);
  });

  it("only the page's own files are written: a page with three files doesn't pay for all packs", async () => {
    const origin = "https://cost.example", h = harness(html(tags(ENGINE, pack("l7"), pack("l2-choice"))));
    await h.visit(origin);
    const engineFiles = h.puts().filter(p => p.startsWith(BASE));
    expect(engineFiles.sort()).toEqual([ENGINE, pack("l7"), pack("l2-choice")].sort());
  });

  it("a file nobody knows, or a cache that refuses, never holds the page back; the next page tries again", async () => {
    const origin = "https://refuse.example", h = harness(html(tags(ENGINE, BASE + "gone.00000000.js")));
    let refuse = true;
    h.put.mockImplementation(async (key, file) => {
      if (refuse && new Request(key).url.endsWith(ENGINE)) throw new Error("cache unavailable");
      h.entries.set(new Request(key).url, file);
    });
    expect((await h.visit(origin)).status).toBe(200);
    expect((await h.oldServer(origin + ENGINE)).status).toBe(404);
    refuse = false;
    expect((await h.visit(origin)).status).toBe(200);
    await expectServed(h, origin, [ENGINE]);
    expect(h.puts()).not.toContain(BASE + "gone.00000000.js");
  });

  // Server processes start and end often. The next one asks the cache one question, not one per file.
  describe("a second server process on the same cache", () => {
    const files = [LG_DYN_ENGINE_FILE, ...Object.values(LG_DYN_PACKS).map(p => p.file)].slice(0, 43).map(file => BASE + file), page = html(tags(...files));
    const marked = (h: ReturnType<typeof harness>) => [...h.entries.keys()].filter(key => key.includes(MARKERS));
    /** A server process that has served nothing yet, on the cache `h` stands for: what its first page asks and writes. */
    async function nextProcess(h: ReturnType<typeof harness>, origin: string) {
      vi.resetModules();
      const { seedPageFiles } = await import("../src/edge/static-cache"), asked = h.match.mock.calls.length, written = h.put.mock.calls.length;
      await seedPageFiles(origin, page);
      return { asked: h.match.mock.calls.length - asked, written: h.put.mock.calls.slice(written).map(([key]) => new URL(new Request(key).url).pathname) };
    }

    it("does exactly 1 lookup for a page with 43 files, and writes nothing; the order of the names doesn't matter", async () => {
      const origin = "https://process.example", h = harness(page);
      await h.visit(origin);
      await expectServed(h, origin, files);
      expect(await nextProcess(h, origin)).toEqual({ asked: 1, written: [] });
      const { seedPageFiles } = await import("../src/edge/static-cache"), asked = h.match.mock.calls.length;
      await seedPageFiles(origin, html(tags(...[...files].reverse())));
      expect(h.match.mock.calls.length, "the same process asks nothing more").toBe(asked);
    });

    it("one failed write leaves no marker: the next process fills what is missing", async () => {
      const origin = "https://failed.example", h = harness(page), write = h.put.getMockImplementation()!;
      h.put.mockImplementation(async (key, file) => { if (new Request(key).url.endsWith(files[7]!)) throw new Error("cache unavailable"); return write(key, file); });
      await h.visit(origin);
      expect(marked(h)).toEqual([]);
      h.put.mockImplementation(write);
      const { written } = await nextProcess(h, origin);
      expect(written.filter(path => path.startsWith(BASE))).toEqual([files[7]]);
      expect(marked(h)).toHaveLength(1);
      await expectServed(h, origin, files);
    });

    it("the marker lives one hour; an expired one fills again", async () => {
      const origin = "https://hour.example", h = harness(page);
      await h.visit(origin);
      const [marker] = marked(h);
      expect(h.entries.get(marker!)!.headers.get("Cache-Control")).toBe("max-age=3600");
      h.entries.delete(marker!); // what the cache does after the hour
      h.entries.delete(origin + files[3]);
      expect((await nextProcess(h, origin)).written.filter(path => path.startsWith(BASE))).toEqual([files[3]]);
      expect(marked(h)).toEqual([marker]);
      await expectServed(h, origin, files);
    });

    it("KNOWN REMAINDER: a file the cache threw out while the marker stands is missing for an old server until the marker ends", async () => {
      const origin = "https://thrown.example", h = harness(page);
      await h.visit(origin);
      h.entries.delete(origin + files[3]);
      expect(await nextProcess(h, origin)).toEqual({ asked: 1, written: [] });
      expect((await h.oldServer(origin + files[3])).status).toBe(404);
      expect((await h.visit(origin)).status, "the new server's page still goes out").toBe(200);
      const own = await gatewayFetch(new Request(origin + files[3]), env, undefined, honoFetch);
      expect(own.status, "and the new server still serves the file itself").toBe(200);
    });

    it("the marker's address is no page and no file, for the new server and the old one", async () => {
      const origin = "https://address.example", h = harness(page);
      await h.visit(origin);
      const [marker] = marked(h), body = await h.entries.get(marker!)!.clone().text();
      expect((await h.oldServer(marker!)).status).toBe(404);
      expect(h.unknown, "asked of the server, never read from the cache").toHaveBeenCalledTimes(1);
      const app = vi.fn(async () => new Response("from the server", { status: 404 }));
      const got = await gatewayFetch(new Request(marker!), env, undefined, app);
      expect([got.status, app.mock.calls.length]).toEqual([404, 1]);
      expect(await got.text()).not.toBe(body);
    });
  });

  // Cloudflare may drop a request's open work when its visitor leaves. Nobody else may have been waiting for it.
  it.each(["match", "put"] as const)("the first visitor leaves halfway (cache %s never ends): visitors 2 and 3 get their page, and the files are there", async step => {
    const origin = `https://left-${step}.example`, files = [ENGINE, pack("l7")], h = harness(html(tags(...files)));
    h[step].mockImplementationOnce(() => new Promise<never>(() => {}));
    const first = vi.fn();
    void h.visit(origin).then(first);
    await vi.waitFor(() => expect(h[step]).toHaveBeenCalled());
    const others = Promise.all([h.visit(origin), h.visit(origin)]).then(pages => pages.map(p => p.status));
    expect(await Promise.race([others, new Promise(done => setTimeout(done, 2_000, "still waiting after 2 s"))])).toEqual([200, 200]);
    expect(first, "the first visitor's own work never ended").not.toHaveBeenCalled();
    await expectServed(h, origin, files);
  });

  it("a page whose names can't be read goes out at once, whole and only once", async () => {
    const files = [ENGINE, pack("l7")], shell = html(tags(...files)), h = harness(shell);
    // The shared cache itself is broken: the page still comes from the page cache, and nobody builds it a second time.
    vi.stubGlobal("caches", { get default(): never { throw new Error("no cache today"); } });
    const app = vi.fn(honoFetch), page = await h.visit("https://broken.example", "/lg/home", app);
    expect([page.status, (await page.text()).replace(/<script>window[^<]*<\/script>/, "<!--LG_ASSIGN-->")]).toEqual([200, shell]);
    expect(app).not.toHaveBeenCalled();
    // The live renderer's page can't be read a second time: it goes out as it came.
    const live = Object.assign(new Response(shell, { headers: { "Content-Type": "text/html; charset=utf-8" } }), { clone(): never { throw new Error("read already"); } });
    const ctx = { props: {}, exports: {}, passThroughOnException() {}, waitUntil() {}, get tracing(): never { throw new Error("unexpected tracing access"); } } satisfies ExecutionContext;
    const sent = await gatewayFetch(new Request("https://broken.example/lg/home"), env, ctx, () => live);
    expect([sent.status, await sent.text()]).toEqual([200, shell]);
  });

  it.each([390, 1280])("in the browser at %i: the page the old server's files come from is alive", async width => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false); // the test setup keeps the parts off; the server has them
    ensureDynamicRegistered();
    const origin = `https://alive-${width}.example`, node = part("part-choice", 1);
    const shell = (await drawFourPlaces(lookFixture({ parts: [node] }), width)).page, h = harness(shell);
    const sent = await (await h.visit(origin)).text();
    browser ??= await chromium.launch();
    const page = await browser.newPage({ viewport: { width, height: 900 } }), missing: string[] = [];
    try {
      await page.route("**/*", async route => {
        const url = route.request().url(), type = route.request().resourceType();
        if (new URL(url).pathname === "/lg/home") return route.fulfill({ contentType: "text/html; charset=utf-8", body: sent });
        if (type !== "script" || !url.startsWith(origin)) return route.fulfill({ status: 404, body: "" });
        const got = await h.oldServer(url);
        if (got.status !== 200) missing.push(new URL(url).pathname);
        return route.fulfill({ status: got.status, contentType: "text/javascript", body: await got.text() });
      });
      await page.goto(origin + "/lg/home");
      await page.waitForLoadState("load");
      expect.soft(missing, "scripts the visitor doesn't get").toEqual([]);
      expect(await page.evaluate(() => typeof (globalThis as any).__LG_DYN__), "the engine runs").toBe("object");
    } finally { await page.close(); }
  }, 120_000);
});

describe("a page on the older engine stays as it is", () => {
  const runtime = `/lg/runtime/${LEADGEN_TEMPLATE_VERSION}.js`;
  const old = html(`<link rel="preload" as="script" href="${runtime}"><script src="${runtime}" defer onerror="this.onerror=null"></script>`);
  it("the same bytes to the visitor, and the shared cache gets the same files as today, no more", async () => {
    const origin = "https://older.example", h = harness(old), page = await h.visit(origin);
    const sent = await page.text(), [head, tail] = old.split("<!--LG_ASSIGN-->") as [string, string];
    // Only the visitor's variant is put in, at its mark (injectAssignment); everything else is the page as built.
    expect([sent.slice(0, head.length), sent.slice(-tail.length)]).toEqual([head, tail]);
    expect(sent.slice(head.length, -tail.length)).toMatch(/^<script[^>]*>[^<]*<\/script>$/);
    expect(h.puts().filter(p => p.startsWith(BASE))).toEqual([]);
    expect([h.match.mock.calls.length, h.put.mock.calls.length]).toEqual([EVERY_PAGE, EVERY_PAGE]);
    await expectServed(h, origin, [runtime]);
  });
});
