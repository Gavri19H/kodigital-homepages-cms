import { afterEach, describe, expect, it, vi } from "vitest";
import type { PixelCall } from "../src/public/leadgen/dynamic/l11/shared/model";
import type { ProjectedCell, PublicConnectorsPlan } from "../src/public/leadgen/dynamic/l11/shared/project";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
type Field = NonNullable<ProjectedCell["f"]>[number];
type Context = { plan: PublicConnectorsPlan; eventId: string; values(ref: string): unknown; props: Fields; test: boolean };
type Host = Record<string, any> & { location: URL };

// Fixture addresses and ids only; the shapes follow the spec's three call styles.
const fnCall: PixelCall = { global: "snaptr", style: "fn", init: "init", track: "track", dispatch: "handleRequest", version: "1.0" };
const methodCall: PixelCall = { global: "ttq", style: "method", init: "load", track: "track", name_var: "TiktokAnalyticsObject" };
const pushCall: PixelCall = { global: "uetq", style: "push", init: "UET", track: "event", id_key: "ti" };
const entry = (c: string, call: PixelCall, id: string) => ({ c, u: "https://" + c + ".example/px.js?id=" + id, id, call });
const fixed = (n: string, value: string | number): Field => ({ n, s: { const: value } });
const pxCell = (x: string, e: string, f: Field[] = []): ProjectedCell => ({ k: x + "-" + e, c: "px", x, e, f });

async function browser(px: PublicConnectorsPlan["px"]) {
  vi.resetModules();
  const win: Host = { location: new URL("https://quote.example/visit") };
  const doc = miniDocument("<html><head></head><body></body></html>");
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  const path = "../src/public/leadgen/dynamic/l11/client/pixels";
  const { runPixelCell }: { runPixelCell(cell: ProjectedCell, ctx: Context): string[] } = await import(path);
  const values = vi.fn(() => undefined);
  const ctx: Context = { plan: { m: {}, px }, eventId: "tx-1", values, props: {}, test: false };
  const scripts = () => doc.querySelectorAll("script") as MiniNode[];
  return { win, ctx, values, run: (cell: ProjectedCell) => runPixelCell(cell, ctx), scripts, srcs: () => scripts().map(s => s.getAttribute("src")) };
}

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe("S7 custom pixel runner", () => {
  it("never fires on a test visit", async () => {
    const b = await browser([entry("snap", fnCall, "p1"), entry("tt", methodCall, "p2"), entry("bing", pushCall, "p3")]);
    b.ctx.test = true;
    for (const x of ["snap", "tt", "bing"]) expect(b.run(pxCell(x, "Lead", [fixed("value", 1)]))).toEqual([]);
    expect(b.srcs()).toEqual([]);
    expect(Object.keys(b.win)).toEqual(["location"]);
    expect(b.values).not.toHaveBeenCalled();
  });

  it("loads the script once, only when a cell fires", async () => {
    const snap = entry("snap", fnCall, "p1");
    const b = await browser([snap]);
    expect(b.srcs()).toEqual([]);
    expect(b.win.snaptr).toBeUndefined();
    expect(b.run(pxCell("snap", "PAGE_VIEW"))).toEqual([]);
    expect(b.srcs()).toEqual([snap.u]);
    b.run(pxCell("snap", "PURCHASE", [fixed("price", 9), fixed("currency", "USD"), fixed("user_data.em", "a@example.com")]));
    expect(b.srcs()).toEqual([snap.u]);
    expect(b.win.snaptr.queue).toEqual([
      ["init", "p1"], ["track", "PAGE_VIEW", {}], ["track", "PURCHASE", { price: 9, currency: "USD" }],
    ]);
    // A cell of an unknown connection, or with no event, does nothing.
    b.run(pxCell("other", "Lead"));
    b.run({ ...pxCell("snap", ""), e: undefined });
    expect(b.win.snaptr.queue).toHaveLength(3);
    expect(b.srcs()).toEqual([snap.u]);
  });

  it("two pixel connections of different platforms coexist", async () => {
    const snap = entry("snap", fnCall, "p1");
    const bing = entry("bing", pushCall, "p2");
    const b = await browser([snap, bing]);
    b.run(pxCell("snap", "SIGN_UP"));
    b.run(pxCell("bing", "signup", [fixed("revenue_value", 3)]));
    expect(b.srcs()).toEqual([snap.u, bing.u]);
    expect(b.win.snaptr.queue).toEqual([["init", "p1"], ["track", "SIGN_UP", {}]]);
    expect(b.win.uetq).toEqual(["event", "signup", { revenue_value: 3 }]);
  });

  it("each call style queues until the script answers", async () => {
    const snap = entry("snap", fnCall, "p1");
    const tt = entry("tt", methodCall, "p2");
    const bing = entry("bing", pushCall, "p3");
    const plain = entry("plain", { global: "plain", style: "fn", init: "init", track: "track", queue: "q" }, "p4");
    const taken = entry("taken", { global: "taken", style: "fn", init: "init", track: "track" }, "p5");
    const b = await browser([snap, tt, bing, plain, taken]);

    // fn: arguments queue until the script installs the dispatch method; version is set.
    b.run(pxCell("snap", "A"));
    const snaptr = b.win.snaptr;
    expect(typeof snaptr).toBe("function");
    expect(snaptr.version).toBe("1.0");
    snaptr.handleRequest = vi.fn();
    b.run(pxCell("snap", "B", [fixed("x", 1)]));
    expect(snaptr.handleRequest).toHaveBeenCalledWith("track", "B", { x: 1 });
    expect(snaptr.queue).toHaveLength(2);
    // fn without dispatch: the queue property is named by the call.
    b.run(pxCell("plain", "C"));
    expect(b.win.plain.q).toEqual([["init", "p4"], ["track", "C", {}]]);
    expect(b.win.plain.version).toBeUndefined();
    // The queue holds real arrays, not arguments objects.
    expect(snaptr.queue.every(Array.isArray)).toBe(true);
    expect(b.win.plain.q.every(Array.isArray)).toBe(true);

    // method: an array whose verbs push [verb, ...args]; name_var names the global first; the id is recorded.
    const now = vi.spyOn(Date, "now").mockReturnValue(1234);
    b.run(pxCell("tt", "CompleteRegistration", [fixed("value", 5)]));
    now.mockRestore();
    const ttq = b.win.ttq;
    expect(Array.isArray(ttq)).toBe(true);
    expect(b.win.TiktokAnalyticsObject).toBe("ttq");
    expect(Array.isArray(ttq._i.p2) && ttq._i.p2.length === 0).toBe(true);
    expect(ttq._i.p2._u).toBe("https://tt.example/px.js");
    expect(ttq._t).toEqual({ p2: 1234 });
    expect(ttq._o).toEqual({ p2: {} });
    expect([...ttq]).toEqual([["load", "p2"], ["track", "CompleteRegistration", { value: 5 }]]);
    ttq.track = vi.fn();
    b.run(pxCell("tt", "Purchase"));
    expect(ttq.track).toHaveBeenCalledWith("Purchase", {});
    expect(ttq).toHaveLength(2);
    // Without an init verb the id is still recorded, and nothing is pushed for it.
    const bare = entry("bare", { global: "bare", style: "method", track: "track" }, "p7");
    b.ctx.plan.px!.push(bare);
    b.run(pxCell("bare", "View"));
    expect([...b.win.bare]).toEqual([["track", "View", {}]]);
    expect(Object.keys(b.win.bare._i)).toEqual(["p7"]);
    expect(b.win.TiktokAnalyticsObject).toBe("ttq");

    // push: an array until the script's load event builds the vendor object.
    b.run(pxCell("bing", "first"));
    expect(b.win.uetq).toEqual(["event", "first", {}]);
    const UET = vi.fn(function (this: Fields, options: Fields) { Object.assign(this, options); this.push = vi.fn(); });
    b.win.UET = UET;
    b.scripts().find(s => s.getAttribute("src") === bing.u)!.fire("load");
    expect(UET).toHaveBeenCalledTimes(1);
    expect(UET.mock.calls[0]![0]).toEqual({ ti: "p3", q: ["event", "first", {}] });
    const uet = b.win.uetq;
    expect(uet).toBeInstanceOf(UET);
    b.run(pxCell("bing", "second", [fixed("revenue_value", 2)]));
    expect(uet.push).toHaveBeenCalledWith("event", "second", { revenue_value: 2 });

    // A global that already exists and is not ours is left alone.
    const foreign = vi.fn();
    b.win.taken = foreign;
    b.run(pxCell("taken", "Lead"));
    expect(foreign).not.toHaveBeenCalled();
    expect(b.win.taken).toBe(foreign);
    expect(b.srcs()).not.toContain(taken.u);
    for (const global of ["constructor", "__proto__"]) {
      b.ctx.plan.px!.push(entry(global, { global, style: "fn", track: "track" }, "p6"));
      b.run(pxCell(global, "Lead"));
    }
    expect(b.srcs()).toEqual([snap.u, plain.u, tt.u, bare.u, bing.u]);
  });

  // Review finding (CONTRACT §8 F4 closed patterns): no call setting that names a page global may overwrite a name
  // the page already has (the funnel's own runtime, a handler set to null) or the pixel's own global.
  it("never overwrites a page name through any setting that names a global", async () => {
    const runtime = { mark: 1 };
    const named = (c: string, name_var: string) => entry(c, { global: c + "q", style: "method", track: "track", name_var }, "p1");
    const own = named("own", "ownq");
    const pixels = [named("rt", "__LG_DYN__"), named("handler", "onerror"), own,
      entry("glob", { global: "__LG_DYN__", style: "fn", track: "track" }, "p2"), entry("nul", { global: "onerror", style: "fn", track: "track" }, "p3")];
    const b = await browser(pixels);
    b.win.__LG_DYN__ = runtime;
    b.win.onerror = null;
    for (const px of pixels) expect(b.run(pxCell(px.c, "Lead"))).toEqual([]);
    expect(b.win.__LG_DYN__).toBe(runtime);
    expect(runtime).toEqual({ mark: 1 });
    expect(b.win.onerror).toBeNull();
    expect(b.win.ownq).toBeUndefined();
    expect(b.win.rtq).toBeUndefined();
    expect(b.win.handlerq).toBeUndefined();
    expect(b.srcs()).toEqual([]);
  });
});
