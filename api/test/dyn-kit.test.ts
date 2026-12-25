// The test kit (test/helpers/kit) sees what it must see. Row 3: a mistake planted on purpose stands in the log, with its
// time. Row 4: each fault happens as named, seen from the sender's and from the receiver's side. Row 5: an address the kit
// doesn't know is answered by nobody, and closing names it.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { startFunnels, type Funnel, type FunnelPlan, type Funnels } from "./helpers/kit/funnel";
import { startPartners, type Does, type Line, type Partners } from "./helpers/kit/partners";
import { startVisitors, type Visit, type Visitors } from "./helpers/kit/visitor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const VALUE = "Quillmarrow", B64 = Buffer.from(VALUE).toString("base64");
const PLAN: FunnelPlan = { first: { name: "1", key: "word", asks: "text" }, funnels: { A: [{ name: "2", key: "more", asks: "text" }] } };
const FROM = ["page", "server"] as const;
type Ask = { method?: string; headers?: Record<string, string>; body?: string };

interface Kit { partners: Partners; funnels: Funnels; visitors: Visitors; funnel: Funnel }
async function startKit(): Promise<Kit> {
  const partners = await startPartners({ hears: { kind: "moments" }, buyer: { kind: "lead" }, third: { kind: "other" } });
  const funnels = await startFunnels(partners), visitors = await startVisitors(partners);
  return { partners, funnels, visitors, funnel: await funnels.make(PLAN) };
}
const address = (p: Partners, name: string) => p.list.find((x) => x.name === name)!.url;
/** What one side wrote down, in order: "arrived", "answered 500". */
const SENDER = ["sent", "got", "got nothing"];
const sender = (lines: Line[]) => lines.filter((l) => SENDER.includes(l.what)).map((l) => (l.what === "got" ? `got ${l.note}` : l.what));
const receiver = (lines: Line[]) => lines.filter((l) => !SENDER.includes(l.what)).map((l) => `${l.what} ${l.note}`.trim());
const when = (lines: Line[], what: Line["what"]) => lines.find((l) => l.what === what)!.at;

/** One call out of the page, or out of the server's process; what the caller got. `gives up`: after so many ms. */
function send(from: "page" | "server", visit: Visit, url: string, ask: Ask = {}, givesUp = 5000): Promise<string> {
  const go = ([to, init, ms]: [string, Ask, number]) => fetch(to, { ...init, signal: AbortSignal.timeout(ms) }).then(async (r) => `${r.status} ${await r.text()}`, () => "nothing");
  return from === "page" ? visit.page.evaluate(go, [url, ask, givesUp] as [string, Ask, number]) : go([url, ask, givesUp]);
}

describe.skipIf(!hasSqlite)("the test kit", { timeout: 60_000 }, () => {
  let kit: Kit, visit: Visit, from = 0;
  /** The lines since the case began, for one address. */
  const lines = (to: string) => kit.partners.lines().slice(from).filter((l) => l.to === to);
  const begin = () => { from = kit.partners.lines().length; return Date.now(); };
  /** The lines come a moment after the answer: the browser tells of it in its own time. */
  const told = (to: string, what: string, times = 1) => vi.waitFor(() => { if (lines(to).filter((l) => l.what === what).length < times) throw new Error(`no line "${what}" for ${to}: ${lines(to).map((l) => l.what)}`); }, 5000);

  beforeAll(async () => { kit = await startKit(); visit = await kit.visitors.open(kit.funnel); await visit.quiet(); }, 120_000);
  afterEach(() => { kit.partners.tell("third", "answers"); kit.funnels.connection("works"); });
  afterAll(async () => { await kit?.visitors.close(); await kit?.funnels.close(); await kit?.partners.close(); }, 60_000);

  describe("row 3: a planted mistake stands in the log", () => {
    const places: [string, (url: string) => [string, Ask], (l: Line) => unknown, unknown][] = [
      ["the address", (u) => [`${u}?name=${VALUE}`, {}], (l) => new URL(l.url).searchParams.get("name"), VALUE],
      ["the body", (u) => [u, { method: "POST", body: `{"name":"${VALUE}"}` }], (l) => l.body, `{"name":"${VALUE}"}`],
      ["a header", (u) => [u, { headers: { "x-name": VALUE } }], (l) => l.headers["x-name"], VALUE],
      ["the body, in base64", (u) => [u, { method: "POST", body: B64 }], (l) => Buffer.from(l.body, "base64").toString(), VALUE]
    ];
    for (const who of FROM) for (const [place, make, read, want] of places) {
      it(`a value sent by the ${who} in ${place}`, async () => {
        const start = begin(), [url, ask] = make(address(kit.partners, "third"));
        await send(who, visit, url, ask);
        await told("third", "sent"); const end = Date.now();
        for (const what of ["sent", "arrived"] as const) {
          const found = lines("third").filter((l) => l.what === what);
          expect(found.map((l) => [l.from, read(l)]), what).toEqual([[who, want]]);
          expect(found[0]!.at).toBeGreaterThanOrEqual(start); expect(found[0]!.at).toBeLessThanOrEqual(end);
        }
        expect(kit.partners.arrived("third").at(-1)).toEqual(lines("third").find((l) => l.what === "arrived"));
      });
    }

    for (const how of ["closes the tab", "to another page"] as const) {
      it(`a value sent by a beacon while the page closes: the visitor leaves (${how})`, async () => {
        const own = await kit.visitors.open(kit.funnel);
        try {
          await own.page.evaluate(([to, value]) => {
            (globalThis as any).addEventListener("pagehide", () => { (navigator as any).sendBeacon(to!, new Blob([JSON.stringify({ name: value })], { type: "text/plain" })); });
          }, [address(kit.partners, "third"), VALUE]);
          await own.quiet();
          const start = begin();
          await own.leave(how);
          expect(own.arrived("third").map((l) => [l.from, l.method, l.body])).toEqual([["page", "POST", `{"name":"${VALUE}"}`]]);
          expect(own.arrived("third")[0]!.at).toBeGreaterThanOrEqual(start);
        } finally { await own.close(); }
      });
    }

    for (const who of FROM) {
      it(`a lead sent twice by the ${who}`, async () => {
        begin();
        const url = address(kit.partners, "buyer"), ask = { method: "POST", body: `{"lead":"${VALUE}"}` };
        await send(who, visit, url, ask); await new Promise((done) => setTimeout(done, 60)); await send(who, visit, url, ask);
        const came = lines("buyer").filter((l) => l.what === "arrived");
        expect(came.map((l) => l.body)).toEqual([ask.body, ask.body]);
        expect(came[1]!.at - came[0]!.at).toBeGreaterThanOrEqual(50);
      });
    }

    it("a body that is no text, from the server, is named", async () => {
      begin();
      await fetch(address(kit.partners, "third"), { method: "POST", headers: { "content-type": "image/png" }, body: new Uint8Array([255, 254, 1]) });
      expect(lines("third").filter((l) => l.what === "arrived").map((l) => l.body)).toEqual(["[no text: 3 bytes, image/png, in base64: //4B]"]);
    });
    it("a body that is no text, from the page, is named", async () => {
      begin();
      await visit.page.evaluate((to) => fetch(to, { method: "POST", body: new Uint8Array([255, 254, 1]) }), address(kit.partners, "third"));
      expect(lines("third").filter((l) => l.what === "arrived").map((l) => l.body)).toEqual(["[no text: 3 bytes, no type, in base64: //4B]"]);
    });
    it("a body that fails while it is read is named", async () => {
      begin();
      const body = new ReadableStream({ pull(c) { c.error(new Error("torn")); } });
      await fetch(address(kit.partners, "third"), { method: "POST", body, duplex: "half" } as RequestInit);
      expect(lines("third").filter((l) => l.what === "arrived").map((l) => l.body)).toEqual(["[body can't be read: Error: torn]"]);
    });
    it("a body the browser doesn't show is named where it is sent and stands in full where it arrives", async () => {
      begin();
      await visit.page.evaluate(([to, value]) => fetch(to!, { method: "POST", body: new Blob([value!]) }), [address(kit.partners, "third"), VALUE]);
      await told("third", "sent");
      expect(lines("third").filter((l) => l.what === "sent").map((l) => l.body)).toEqual([expect.stringContaining("the browser shows no body here")]);
      expect(lines("third").filter((l) => l.what === "arrived").map((l) => l.body)).toEqual([VALUE]);
    });
    it("an address of 20,000 letters arrives", async () => {
      begin();
      const url = `${address(kit.partners, "third")}?name=${"y".repeat(20_000)}`;
      await send("page", visit, url);
      expect(lines("third").filter((l) => l.what === "arrived").map((l) => l.url)).toEqual([url]);
    });
    it("an empty body stays empty", async () => {
      begin();
      await send("server", visit, address(kit.partners, "third"), { method: "POST" });
      expect(lines("third").filter((l) => l.what === "arrived").map((l) => l.body)).toEqual([""]);
    });
  });

  describe("row 4: each fault happens as named, from both sides", () => {
    const faults: { name: string; does: Does; gets: string; sent: string[]; came: string[] }[] = [
      { name: "partner fails", does: { status: 500, body: "sorry" }, gets: "500 sorry", sent: ["sent", "got 500"], came: ["arrived", "answered 500"] },
      { name: "partner answers late", does: { after: 700 }, gets: '200 {"status":"ok"}', sent: ["sent", "got 200"], came: ["arrived", "answered 200"] },
      { name: "partner breaks off", does: "breaks off", gets: "nothing", sent: ["sent", "got nothing"], came: ["arrived", "broke off"] },
      { name: "partner never answers", does: "never answers", gets: "nothing", sent: ["sent", "got nothing"], came: ["arrived", "stays silent"] }
    ];
    for (const who of FROM) for (const f of faults) {
      it(`${f.name}, called by the ${who}`, async () => {
        kit.partners.tell("third", f.does);
        const start = begin(), silent = f.does === "never answers";
        expect(await send(who, visit, address(kit.partners, "third"), { method: "POST", body: VALUE }, silent ? 900 : 5000)).toBe(f.gets);
        const took = Date.now() - start;
        await told("third", f.gets === "nothing" ? "got nothing" : "got");
        expect({ sent: sender(lines("third")), came: receiver(lines("third")) }).toEqual({ sent: f.sent, came: f.came });
        expect(lines("third").every((l) => l.from === who && l.body === VALUE)).toBe(true);
        if (silent) expect(took).toBeGreaterThanOrEqual(850);
        else if (typeof f.does === "object" && f.does.after) {
          expect(when(lines("third"), "answered") - when(lines("third"), "arrived")).toBeGreaterThanOrEqual(690);
          expect(when(lines("third"), "got")).toBeGreaterThanOrEqual(when(lines("third"), "answered"));
        }
        if (f.gets === "nothing") {
          const { note } = lines("third").find((l) => l.what === "got nothing")!;
          expect(note).not.toBe("");
          // Broken off by the partner, not given up by the caller.
          if (!silent) expect(note).not.toMatch(/abort/i);
        }
        kit.partners.tell("third", "answers");
        expect(await send(who, visit, address(kit.partners, "third"))).toBe('200 {"status":"ok"}');
      });
    }

    const at = (path: string) => lines("server").filter((l) => new URL(l.url).pathname === path);
    const PATH = "/lg/kit-asks", OTHER = "/lg/kit-asks-too", ASK = { method: "POST", body: VALUE };
    for (const path of [undefined, PATH]) {
      it(`the page loses the server's answer${path ? ", on one path only" : ""}`, async () => {
        const url = (p: string) => kit.funnels.origin + p;
        begin();
        const usual = await send("page", visit, url(PATH), ASK);
        await told("server", "got");
        const status = usual.slice(0, 3);
        expect({ sent: sender(at(PATH)), came: receiver(at(PATH)) }).toEqual({ sent: ["sent", `got ${status}`], came: ["arrived", `answered ${status}`] });
        kit.funnels.connection("loses the answer", path);
        begin();
        expect(await send("page", visit, url(PATH), ASK)).toBe("nothing");
        await told("server", "got nothing"); await told("server", "answer lost");
        expect({ sent: sender(at(PATH)), came: receiver(at(PATH)) }).toEqual({ sent: ["sent", "got nothing"], came: ["arrived", `answer lost ${status}`] });
        expect(at(PATH).every((l) => l.body === VALUE)).toBe(true);
        expect(await send("page", visit, url(OTHER), ASK)).toBe(path ? usual : "nothing");
        // Again, now right after another call was answered: it still arrives once, the browser doesn't send it a second time.
        begin();
        expect(await send("page", visit, url(PATH), ASK)).toBe("nothing");
        expect(receiver(at(PATH))).toEqual(["arrived", `answer lost ${status}`]);
        kit.funnels.connection("works");
        expect(await send("page", visit, url(PATH), ASK)).toBe(usual);
      });
    }
    it("the connection to the server is cut", async () => {
      const url = kit.funnels.origin + PATH;
      const usual = await send("page", visit, url, ASK);
      kit.funnels.connection("is cut");
      begin();
      expect(await send("page", visit, url, ASK)).toBe("nothing");
      await told("server", "got nothing");
      expect({ sent: sender(at(PATH)), came: receiver(at(PATH)) }).toEqual({ sent: ["sent", "got nothing"], came: [] });
      expect(at(PATH)[0]!.body).toBe(VALUE);
      expect(await send("page", visit, address(kit.partners, "third"))).toBe('200 {"status":"ok"}');
      kit.funnels.connection("works");
      expect(await send("page", visit, url, ASK)).toBe(usual);
    });
  });

  describe("quiet() waits for what is still to come", () => {
    const came = () => lines("third").filter((l) => l.what === "arrived").length;
    const gaveUp = () => kit.partners.lines().slice(from).filter((l) => l.what === "still not quiet");

    it("a call that the page sends a moment after an idle time", async () => {
      await visit.quiet(); begin();
      await visit.page.evaluate((to) => { setTimeout(() => void fetch(to), 300); }, address(kit.partners, "third"));
      await visit.quiet();
      expect(came()).toBe(1);
    });
    for (const who of FROM) for (const [name, does, givesUp] of [["late", { after: 3500 }, 15_000], ["silent", "never answers", 3500]] as [string, Does, number][]) {
      it(`a second call by the ${who} after a ${name} partner`, async () => {
        const url = address(kit.partners, "third");
        kit.partners.tell("third", does); begin();
        const both = send(who, visit, url, {}, givesUp).then(() => { kit.partners.tell("third", "answers"); return send(who, visit, url); });
        await told("third", "arrived"); await visit.quiet();
        const seen = came(); await both;
        expect([seen, gaveUp()]).toEqual([2, []]);
      });
    }
    it("gives up on a partner that stays silent, and the log says so", async () => {
      const url = address(kit.partners, "third"), stop = new AbortController();
      kit.partners.tell("third", "never answers"); begin();
      const call = fetch(url, { signal: stop.signal }).catch(() => undefined);
      try {
        await visit.quiet();
        expect(gaveUp().map((l) => [l.from, l.note])).toEqual([["kit", expect.stringContaining(`GET ${url} (from the server)`)]]);
      } finally { stop.abort(); await call; }
    });

    const BUSY = "/lg/kit-busy", wait = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
    /** The site's own server does `work` on the path BUSY; everything else goes on as usual. */
    const busy = (work: (ctx: ExecutionContext) => Promise<Response>) => {
      const usual = leadgenPublicRouter.fetch;
      return vi.spyOn(leadgenPublicRouter, "fetch").mockImplementation((ask, env, ctx) => new URL(ask.url).pathname === BUSY ? work(ctx as ExecutionContext) : usual(ask, env, ctx));
    };
    const lead = () => fetch(address(kit.partners, "buyer"), { method: "POST", body: VALUE });
    const works: [string, (ctx: ExecutionContext) => Promise<Response>][] = [
      ["before it answers", async () => { await lead(); await wait(3500); await lead(); return new Response("ok"); }],
      ["after its answer, in work that hands in more", async (ctx) => {
        await lead();
        ctx.waitUntil(Promise.reject(new Error("one that fails")));
        ctx.waitUntil(wait(1700).then(() => { ctx.waitUntil(wait(1800).then(lead)); }));
        return new Response("ok");
      }]
    ];
    for (const tab of ["the page open", "the tab closed"] as const) for (const [name, work] of works) {
      it(`a second lead 3.5 s after the first, the server busy ${name}, ${tab}`, async () => {
        const own = await kit.visitors.open(kit.funnel), spy = busy(work);
        try {
          await own.quiet(); begin();
          await own.page.evaluate((to) => { void fetch(to, { method: "POST" }).catch(() => undefined); }, kit.funnels.origin + BUSY);
          await told("buyer", "got");
          if (tab === "the tab closed") await own.page.close();
          await own.quiet();
          const leads = () => own.arrived("buyer").length, seen = leads();
          await vi.waitFor(() => { if (leads() < 2) throw new Error("no second lead"); }, 5000);
          expect([seen, gaveUp()]).toEqual([2, []]);
        } finally { spy.mockRestore(); await own.close(); }
      });
    }
    it("a call that the page sends upon a late answer of the server", async () => {
      const spy = busy(async () => { await wait(3500); return new Response("ok"); });
      try {
        await visit.quiet(); begin();
        await visit.page.evaluate(([to, then]) => { void fetch(to!).then(() => setTimeout(() => void fetch(then!), 300)); }, [kit.funnels.origin + BUSY, address(kit.partners, "third")]);
        await told("server", "arrived"); await visit.quiet();
        expect([came(), gaveUp()]).toEqual([1, []]);
      } finally { spy.mockRestore(); }
    });
    // The browser never tells the end of an unread answer with no-store. So when it comes, 3.5 s after the last event, nothing
    // but the answer itself can hold quiet(); the second lead comes 0.6 s later, half of the 1.2 s quiet() gives it.
    it("a second lead upon a late answer that the page never reads", async () => {
      const spy = busy(async () => { await wait(3500); return new Response("ok", { headers: { "cache-control": "no-store" } }); });
      const own = await kit.visitors.open(kit.funnel);
      try {
        await own.quiet(); begin();
        await own.page.evaluate(([to, buyer]) => {
          const lead = () => void fetch(buyer!, { method: "POST", body: "lead" });
          lead(); void fetch(to!).then((unread) => { (globalThis as any).unread = unread; setTimeout(lead, 600); });
        }, [kit.funnels.origin + BUSY, address(kit.partners, "buyer")]);
        await told("server", "arrived"); await own.quiet();
        expect([own.arrived("buyer").length, gaveUp()]).toEqual([2, []]);
      } finally { spy.mockRestore(); await own.close(); }
    });
    it("gives up on a server that never answers, and the log says so", async () => {
      const own = await kit.visitors.open(kit.funnel);
      let free = () => {};
      const spy = busy(() => new Promise((done) => { free = () => done(new Response("ok")); }));
      try {
        await own.quiet(); begin();
        const url = kit.funnels.origin + BUSY;
        await own.page.evaluate((to) => { void fetch(to).catch(() => undefined); }, url);
        await told("server", "arrived");
        const start = Date.now(); await own.quiet(); const took = Date.now() - start;
        expect(gaveUp().map((l) => [l.from, l.note])).toEqual([["kit", expect.stringContaining(`still open: GET ${url} (from the page)`)]]);
        expect(took).toBeGreaterThanOrEqual(20_000); expect(took).toBeLessThan(21_500);
      } finally { free(); spy.mockRestore(); await own.close(); }
    });
  });

  it("two partners on one host: starting throws and names both", async () => {
    const before = globalThis.fetch;
    const starting = startPartners({ one: { kind: "moments", url: "https://same.example/a" }, two: { kind: "lead", url: "https://same.example/b" } });
    const said = await starting.then(async (p) => { await p.close(); return "started"; }, (e: Error) => e.message);
    expect(said).toMatch(/"one".*"two".*same\.example/);
    expect(globalThis.fetch).toBe(before);
  });

  describe("row 5: an address the kit doesn't know", () => {
    // Each case has a kit of its own: closing is what it looks at.
    const strangers: [string, string, "page" | "server", (k: Kit, v: Visit, url: string) => Promise<unknown>][] = [
      ["called by the server", "https://stranger.example/a", "server", (_k, v, u) => send("server", v, u)],
      ["called by the page", "https://stranger.example/b", "page", (_k, v, u) => send("page", v, u)],
      ["called by the page without https", "http://stranger.example/c", "page", (_k, v, u) => send("page", v, u)],
      ["called by a beacon while the page closes", "https://stranger.example/d", "page", async (_k, v, u) => {
        await v.page.evaluate((to) => { (globalThis as any).addEventListener("pagehide", () => { (navigator as any).sendBeacon(to, "x"); }); }, u);
        await v.leave("closes the tab"); return "nothing";
      }],
      ["called by the page over ws", "ws://stranger.example/e", "page", (_k, v, u) => v.page.evaluate((to) => new Promise((done) => { const s = new (globalThis as any).WebSocket(to); s.onerror = () => done("nothing"); s.onopen = () => done("open"); }), u)],
      ["an address of 20,000 letters", "https://stranger.example/f?" + "y".repeat(20_000), "page", (_k, v, u) => send("page", v, u)],
      ["127.0.0.1, called by the page", "http://127.0.0.1:4999/g", "page", (_k, v, u) => send("page", v, u)],
      ["another *.localhost, called by the page", "http://other.localhost:4999/h", "page", (_k, v, u) => send("page", v, u)]
    ];
    for (const [name, url, who, call] of strangers) {
      it(`${name}: nobody answers, closing throws and names it`, async () => {
        const own = await startKit(), v = await own.visitors.open(own.funnel);
        let gets: unknown, closing: unknown;
        try { gets = await call(own, v, url); } finally {
          await own.visitors.close(); await own.funnels.close();
          closing = await own.partners.close().then(() => "closed in peace", (e: Error) => e.message);
        }
        expect(gets).toBe("nothing");
        expect(own.partners.lines().filter((l) => l.what === "answered by nobody" && l.from !== "browser").map((l) => [l.from, l.url])).toEqual([[who, url]]);
        expect(own.partners.arrived().filter((l) => l.url === url)).toEqual([]);
        expect(closing).toContain(`${url} (from the ${who})`);
      });
    }

    it("the event stream is the kit's own: answered, its records kept, and closing is quiet", async () => {
      const own = await startKit(), v = await own.visitors.open(own.funnel);
      await v.quiet(); await v.leave();
      const stream = own.partners.lines().filter((l) => l.to === "event stream");
      await own.visitors.close(); await own.funnels.close(); await own.partners.close();
      expect(own.partners.unknown()).toEqual([]);
      expect(own.partners.events().length).toBeGreaterThan(0);
      expect(JSON.stringify(own.partners.events())).toContain("section_view");
      const calls = stream.filter((l) => l.what === "sent").length;
      expect(calls).toBeGreaterThan(0);
      expect(["arrived", "answered", "got"].map((w) => stream.filter((l) => l.what === w).length)).toEqual([calls, calls, calls]);
    });

    it("closing the partners leaves the stand-ins of the test", async () => {
      vi.stubGlobal("KIT_STAND_IN", "stays");
      const before = globalThis.fetch, own = await startPartners({ alone: { kind: "other" } });
      expect(globalThis.fetch).not.toBe(before);
      await own.close();
      expect([globalThis.fetch === before, (globalThis as any).KIT_STAND_IN]).toEqual([true, "stays"]);
    });
  });
});
