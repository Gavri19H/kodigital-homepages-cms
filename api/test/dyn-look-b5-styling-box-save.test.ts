// B5, P01-REG-CSSBOX-SAVE: text typed while the custom styling box saves. The late answer said "Saved." over text that isn't stored.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { customStylingPanelMount } from "../src/admin/leadgen/looks-css/box";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

async function open(scope: "funnel" | "theme" = "funnel") {
  const document = miniDocument('<div id="box"></div>');
  const box = document.getElementById("box")!;
  let stored: string | null = "a{color:red}", release: () => void = () => {}, fail = false, cut: "" | "lost" | "half" | "half a plan" | "empty plan" | "server error" = "", saves = 0, leaving: (event: object) => void = () => {};
  const fetch = vi.fn(async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    if ("customStyling" in body) {
      saves++;
      await new Promise<void>(done => { release = done; });
      if (fail) return new Response(JSON.stringify({ error: "Refused by this test" }), { status: 400 });
      stored = body.customStyling;
      const half = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"requ')); c.error(new TypeError("network error")); } }));
      if (cut === "lost") throw new TypeError("Failed to fetch");
      if (cut === "half") return half();
      if (cut === "empty plan") return new Response("");
      if (cut === "half a plan") return new Response('{"requ');
      if (cut === "server error") return new Response(JSON.stringify({ error: "The server had a problem" }), { status: 500 });
      return new Response(JSON.stringify({ requests: [] }));
    }
    return new Response(JSON.stringify({ customStyling: stored }));
  });
  runInNewContext(`(function (box, ctx) {${customStylingPanelMount.script}\n})(box, ctx)`,
    { document, fetch, box, window: { addEventListener: (name: string, run: typeof leaving) => { if (name === "beforeunload") leaving = run; } }, ctx: { scope, targetId: "one", engine: "newer" } });
  const details = box.querySelector("details")! as any, area = box.querySelector("textarea")!, save = box.querySelector("button")!;
  const status = box.querySelector('[role="status"]')!;
  details.open = true;
  details.fire("toggle");
  await vi.waitFor(() => expect(area.value).toBe("a{color:red}"));
  return { area, save, status, stored: () => stored, refuse: () => { fail = true; }, cutAnswer: (how: typeof cut = "lost") => { cut = how; }, saves: () => saves,
    /** Does leaving the page ask first? */
    asks() { let asked = false; leaving({ preventDefault() { asked = true; } }); return asked; }, answer: () => release(),
    type(text: string) { area.value = text; area.fire("input"); } };
}
const NEWER = "Saved, but not what you typed since. Save again to keep it.";

it("text typed during the save is still marked unsaved after the late answer, and a second Save stores it", async () => {
  const box = await open();
  box.type("a{color:blue}");
  box.save.click();
  box.type("a{color:green}");
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe(NEWER));
  expect([box.stored(), box.area.value]).toEqual(["a{color:blue}", "a{color:green}"]);
  box.save.click();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saving…"));
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saved."));
  expect(box.stored()).toBe("a{color:green}");
});

it("typing after a finished save takes the word Saved away", async () => {
  const box = await open();
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saved."));
  box.type("a{color:green}");
  expect(box.status.textContent).toBe("Not saved yet.");
});

it("a refused save keeps the text and says why", async () => {
  const box = await open();
  box.refuse();
  box.type("a{color:blue}");
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Refused by this test"));
  expect([box.stored(), box.area.value]).toEqual(["a{color:red}", "a{color:blue}"]);
});

it("leaving the page asks while the box holds text that isn't stored, and only then", async () => {
  const box = await open("theme");
  expect(box.asks()).toBe(false);
  box.type("a{color:blue}");
  expect(box.asks()).toBe(true);
  box.save.click();
  expect(box.asks(), "the answer never came").toBe(true);
  box.type("a{color:green}");
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe(NEWER));
  expect(box.asks()).toBe(true);
  box.type("a{color:blue}");
  expect([box.asks(), box.status.textContent], "typed back to what is stored").toEqual([false, ""]);
});

it("a second press while the save runs sends nothing", async () => {
  const box = await open();
  box.type("a{color:blue}");
  box.save.click();
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saved."));
  expect(box.saves()).toBe(1);
});

it("an emptied box is stored as no styling, and typing during that save stays marked too", async () => {
  const box = await open();
  box.type("  ");
  box.save.click();
  box.type("a{color:green}");
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe(NEWER));
  expect(box.stored()).toBe(null);
});

it("the answer is lost: the text stays, the box doesn't say saved, and Save works again", async () => {
  const box = await open();
  box.cutAnswer();
  box.type("a{color:blue}");
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.save.disabled).toBe(false));
  expect([box.area.value, box.asks()]).toEqual(["a{color:blue}", true]);
  expect(box.status.textContent).toBe("No answer from the server, so it isn't sure that this is stored. Save again.");
});

it.each(["lost", "half", "half a plan", "empty plan", "server error"] as const)("a save without a good answer (%s): what is stored is unknown, so every text counts as unsaved, the old one too", async how => {
  const box = await open();
  box.cutAnswer(how);
  box.type("a{color:blue}");
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.save.disabled).toBe(false));
  expect(box.status.textContent).toBe(how === "server error" ? "The server had a problem" : "No answer from the server, so it isn't sure that this is stored. Save again.");
  box.type("a{color:red}");
  expect([box.stored(), box.asks(), box.status.textContent]).toEqual(["a{color:blue}", true, "Not saved yet."]);
  box.cutAnswer("");
  box.save.click();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saving…"));
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saved."));
  expect([box.stored(), box.asks()]).toEqual(["a{color:red}", false]);
});

it("lost, then refused: what is stored stays unknown", async () => {
  const box = await open();
  box.cutAnswer();
  box.type("a{color:blue}");
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.save.disabled).toBe(false));
  box.cutAnswer("");
  box.refuse();
  box.save.click();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saving…"));
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Refused by this test"));
  box.type("a{color:red}");
  expect(box.asks()).toBe(true);
});

// Two windows, over the real routes: the box holds ONE text, so the later save used to replace the other's whole text without a word.
describe.each(["funnel", "theme"] as const)("two windows on the styling of a %s", scope => {
  const TOLD = "Someone else changed this setting. Save again to use yours.";
  let db: SqliteDb, bindings: Record<string, any>, targetId = "";
  /** Runs once, just before a request that writes (PUT or PATCH) leaves. */
  let between: (() => Promise<unknown>) | null = null, lose = false;
  const request = async (url: string, init: RequestInit = {}) => admin.request(url, init, bindings as never,
    { waitUntil() {}, passThroughOnException() {}, props: {}, exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
  const send = async (method: string, path: string, body: unknown) => {
    const reply = await request("/api/admin/leadgen" + path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), json = await reply.json() as Record<string, any>;
    if (!reply.ok) throw new Error(`SETUP (not a red): ${method} ${path} ${reply.status} ${JSON.stringify(json).slice(0, 300)}`);
    return json;
  };
  beforeEach(async () => {
    between = null; lose = false;
    db = createDb();
    const { kv } = makeKvStub();
    kv.list = async () => ({ keys: [], list_complete: true, cacheStatus: null });
    bindings = { ...env(db), CACHE: kv };
    const funnel = (await send("POST", "/quotes", { quote_name: "Styling", activity: "quote_funnel", verticals: ["life"] })).funnels[0].public_id;
    await markNewerEngine(db, funnel);
    targetId = scope === "funnel" ? funnel : (await send("POST", "/themes", { name: "Styling", roles: { brand_primary: "#135678", accent: "#356782", page_bg: "#ffffff", card: "#eeeeee", text: "#222222", success: "#117755", error: "#990000" },
      typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } })).item.id;
  });
  afterEach(() => { db.close(); });
  const stored = async () => (await send("POST", "/looks/plan", { scope, targetId })).customStyling;
  async function box() {
    const document = miniDocument('<div id="box"></div>'), host = document.getElementById("box")!;
    let leaving: (event: object) => void = () => {};
    const fetch = async (url: string, init: RequestInit) => {
      const writes = init.method !== "POST";
      if (writes && between) { const act = between; between = null; await act(); }
      const reply = await request(url, init);
      if (writes && lose) { lose = false; throw new TypeError("Failed to fetch"); }
      return reply;
    };
    runInNewContext(`(function (box, ctx) {${customStylingPanelMount.script}\n})(box, ctx)`,
      { document, fetch, box: host, window: { addEventListener: (_: string, run: typeof leaving) => { leaving = run; } }, ctx: { scope, targetId, engine: "dyn" } });
    const details = host.querySelector("details")! as any, area = host.querySelector("textarea")!, save = host.querySelector("button")!, status = host.querySelector('[role="status"]')!;
    details.open = true;
    details.fire("toggle");
    await vi.waitFor(() => expect(save.disabled).toBe(false));
    return { area, async save(text?: string) {
      if (text !== undefined) { area.value = text; area.fire("input"); }
      save.click();
      await vi.waitFor(() => expect(save.disabled).toBe(false));
      return status.textContent;
    } };
  }

  it("the second one is told, both texts stay, and its next Save is a decision", async () => {
    const a = await box(), b = await box();
    expect(await a.save("a{color:red}")).toBe("Saved.");
    expect(await b.save("a{color:blue}")).toBe(TOLD);
    expect([await stored(), b.area.value]).toEqual(["a{color:red}", "a{color:blue}"]);
    expect(await b.save()).toBe("Saved.");
    expect(await stored()).toBe("a{color:blue}");
    expect(await a.save("a{color:green}")).toBe(TOLD);
    expect(await stored()).toBe("a{color:blue}");
  });
  it("told, and the other saves yet another text before the next Save: told again", async () => {
    const a = await box(), b = await box();
    await a.save("a{color:red}");
    expect(await b.save("a{color:blue}")).toBe(TOLD);
    await a.save("a{color:green}");
    expect(await b.save()).toBe(TOLD);
    expect(await stored()).toBe("a{color:green}");
  });
  it("the other's save lands between this one's plan and its write: told, nothing replaced", async () => {
    const a = await box(), b = await box();
    between = async () => { await a.save("a{color:red}"); };
    expect(await b.save("a{color:blue}")).toBe(TOLD);
    expect(await stored()).toBe("a{color:red}");
  });
  it("another setting saved in between: this text is stored without a word, the other setting stays", async () => {
    const b = await box();
    const looks = { headline: { "text.size": 33 } };
    between = () => scope === "funnel" ? send("PUT", `/funnels/${targetId}/theme`, { looks }) : send("PATCH", `/themes/${targetId}`, { looks });
    expect(await b.save("a{color:blue}")).toBe("Saved.");
    const now = (await send("POST", "/looks/plan", { scope, targetId, role: "headline" })).values;
    expect([await stored(), now["text.size"]]).toEqual(["a{color:blue}", 33]);
  });
  it("spaces only, then a text: one person alone is never told about somebody else", async () => {
    const a = await box();
    expect(await a.save("   ")).toBe("Saved.");
    expect(await stored()).toBe(null);
    expect(await a.save("a{color:red}")).toBe("Saved.");
    expect(await a.save("  \n ")).toBe("Saved.");
    lose = true;
    expect(await a.save(" ")).toMatch(/^No answer from the server/);
    expect(await a.save("a{color:blue}")).toBe("Saved.");
  });
  it("other settings are saved at every single try: the words don't send the person to a reload, which would lose the text", async () => {
    const a = await box();
    let size = 20;
    const looks = async () => { const body = { looks: { headline: { "text.size": size++ } } }; await (scope === "funnel" ? send("PUT", `/funnels/${targetId}/theme`, body) : send("PATCH", `/themes/${targetId}`, body)); between = looks; };
    between = looks;
    expect(await a.save("a{color:red}")).toBe("Something else was saved here at the same moment, so nothing was stored. Save again.");
    between = null;
    expect(await a.save()).toBe("Saved.");
  });
  it("the same text in both, or nothing changed: no word", async () => {
    const a = await box(), b = await box();
    await a.save("a{color:red}");
    expect(await b.save("a{color:red}")).toBe("Saved.");
    expect(await b.save()).toBe("Saved.");
  });
  it("the own save was stored but its answer lost: not taken for somebody else's", async () => {
    const b = await box();
    lose = true;
    expect(await b.save("a{color:blue}")).toMatch(/^No answer from the server/);
    expect(await stored()).toBe("a{color:blue}");
    expect(await b.save("a{color:green}")).toBe("Saved.");
    expect(await stored()).toBe("a{color:green}");
  });
  it("the answer lost, and somebody else saved since: told", async () => {
    const b = await box();
    lose = true;
    await b.save("a{color:blue}");
    const a = await box();
    await a.save("a{color:red}");
    expect(await b.save("a{color:green}")).toBe(TOLD);
    expect(await stored()).toBe("a{color:red}");
  });
});
