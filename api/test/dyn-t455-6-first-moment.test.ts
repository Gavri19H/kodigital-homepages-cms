// T455.2-10 and -11, the conditions of the two inline pieces that no other case asks: what Back does in the first paint for
// each kind of saved visit, and each way the ring of an early Continue ends.
import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import type { Page } from "playwright";
import { box, go, Lines, MAIN, openGround, pick, title, type Ground, type Obj, type Visitor } from "./helpers/dyn-t455-d";

const LIMIT = 220_000, WIDTH = 390;
let ground: Ground;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
beforeAll(async () => { ground = await openGround(); }, 180_000);
afterEach(async () => { await ground?.closeVisits(); });
afterAll(async () => { await ground?.stop(); }, 60_000);

const must: Obj = { ...pick("pick_one", ["Harbor view", "Meadow view"], false), required: true };
const three = [[title("J1"), must, go], [title("J2"), { ...must, question_id: "q_second", question_key: "second", internal_field: "second" }, go], [title("J3"), box("FreeTextQuestion", "note"), go]];
const mainScript = (page: Page, held: () => Promise<unknown>) => page.route("**/lg/runtime/**", async (route) => {
  if (MAIN.newer.test(new URL(route.request().url()).pathname)) await held();
  await route.fallback().catch(() => undefined);
});

/* ---------- Back's first moment ---------- */
const backSeen = (page: Page) => page.evaluate(`(() => { const b = document.querySelector("[data-lg-back]"); return !!b && b.checkVisibility(); })()`) as Promise<boolean>;
const storages = (page: Page) => page.evaluate("({ S: { ...sessionStorage }, L: { ...localStorage } })") as Promise<{ S: Record<string, string>; L: Record<string, string> }>;
type Kept = Record<string, string>;
const each = (kept: Kept, from: RegExp, to: string) => {
  const out = Object.fromEntries(Object.entries(kept).map(([k, x]) => [k, x.replace(from, to)]));
  if (JSON.stringify(out) === JSON.stringify(kept)) throw new Error("SET-UP: nothing to change for " + from);
  return out;
};
const onFirst = (kept: Kept) => each(each(kept, /"back_stack":\[[^\]]*\]/g, '"back_stack":[]'), /"section_index":\d+/g, '"section_index":0');

/** A new tab with these storages, the page's script held: Back in the first paint, then as the script leaves it. */
async function opens(v: Visitor, url: string, S: Kept, L: Kept, denied = false): Promise<[boolean, boolean]> {
  const page = await v.page.context().newPage(); page.setDefaultTimeout(8000);
  await page.addInitScript(`(() => { if (window !== top || !/^http/.test(location.href)) return;
    localStorage.clear(); sessionStorage.clear(); Object.assign(localStorage, ${JSON.stringify(L)}); Object.assign(sessionStorage, ${JSON.stringify(S)});
    ${denied ? 'for (const k of ["sessionStorage", "localStorage"]) Object.defineProperty(window, k, { get() { throw new DOMException("denied", "SecurityError"); } });' : ""} })()`);
  let letGo = () => {}; const gate = new Promise<void>((r) => { letGo = r; });
  await mainScript(page, () => gate);
  try {
    await page.goto(url, { waitUntil: "commit" });
    await page.locator("[data-lg-back]").first().waitFor({ state: "attached" }); await sleep(500);
    const early = await backSeen(page); letGo();
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await sleep(600);
    return [early, await backSeen(page)];
  } finally { letGo(); await page.close(); }
}
/** A visit that answered the first screen and stands on the second. */
async function onSecond(slug: string) {
  const v = await ground.visit(slug, "newer", WIDTH);
  await v.press("Meadow view"); await v.press("Continue"); await v.comes("J2"); await v.quiet();
  return { v, url: v.page.url(), ...(await storages(v.page)) };
}

/* ---------- the early Continue ---------- */
const ring = (page: Page) => page.evaluate(`document.querySelector("[data-lg-continue]").dataset.loading === "true"`) as Promise<boolean>;
const plain = () => ground.funnel({ engine: "newer", screens: three });

describe("T455 the first moment, condition by condition", { timeout: LIMIT }, () => {
  it("T455.2-10 first moment, a visit in this tab", async () => {
    const c = new Lines("T455.2-10 first moment", WIDTH), slug = await ground.funnel({ engine: "newer", back: "in_card", screens: three });
    const mine = await onSecond(slug), other = await onSecond(await ground.funnel({ engine: "newer", back: "in_card", screens: three }));
    for (const [what, S, want] of [["this funnel's visit on its second screen", mine.S, true], ["this funnel's visit on its first screen", onFirst(mine.S), false], ["only another funnel's visit", other.S, false], ["no visit", {}, false]] as [string, Kept, boolean][])
      await c.part(what, async () => c.is(what + ": Back in the first paint, and after the script", [want, want], await opens(mine.v, mine.url, S, {})));
    await c.part("storage denied", async () => c.is("storage denied: no Back in the first paint", false, (await opens(mine.v, mine.url, {}, {}, true))[0]));
    c.end();
  });
  it("T455.2-10 first moment, a remembered visit", async () => {
    const c = new Lines("T455.2-10 first moment", WIDTH), it = await onSecond(await ground.funnel({ engine: "newer", back: "in_card", remember: true, screens: three }));
    const rows: [string, Kept, Kept, boolean][] = [
      ["remembered", {}, it.L, true],
      ["remembered with another order of screens", {}, each(it.L, /"section_order_hash":"[^"]*"/g, `"section_order_hash":"${"0".repeat(64)}"`), false],
      ["remembered, its days over", {}, each(it.L, /"exp":\d+/g, '"exp":1000'), false],
      ["remembered from an older content of the funnel", {}, each(it.L, /"content_version":("?)[^",}]*\1/g, '"content_version":$1999999$1'), false],
      ["a visit on the first screen in this tab goes before", onFirst(it.S), it.L, false],
    ];
    for (const [what, S, L, want] of rows) await c.part(what, async () => c.is(what + ": Back in the first paint, and after the script", [want, want], await opens(it.v, it.url, S, L)));
    c.end();
  });
  it("T455.2-10 first moment, a link to a screen", async () => {
    const c = new Lines("T455.2-10 first moment", WIDTH), it = await onSecond(await ground.funnel({ engine: "newer", back: "in_card", remember: true, links: [{ on: 1, who: "anyone" }, { on: 2, who: "returning" }], screens: three }));
    const html = await it.v.page.evaluate("fetch(location.href).then((r) => r.text())") as string;
    const by = JSON.parse(/data-links="([^"]*)"/.exec(html)![1]!.replaceAll("&quot;", '"')) as Record<string, number>, to = (who: number) => it.url.split("?")[0] + "?lg_screen=" + Object.keys(by).find((k) => by[k] === who);
    for (const [what, url, L, want] of [["a link for anyone, a new visitor", to(1), {}, true], ["a link for returning visitors, a new visitor", to(0), {}, false], ["a link for returning visitors, one who left on the first screen", to(0), onFirst(it.L), true]] as [string, string, Kept, boolean][])
      await c.part(what, async () => c.is(what + ": Back in the first paint, and after the script", [want, want], await opens(it.v, url, {}, L)));
    c.end();
  });

  it("T455.2-11 ring without a script", async () => {
    const c = new Lines("T455.2-11 ring without a script", WIDTH), v = await ground.visit(await plain(), "newer", WIDTH, true), page = await v.page.context().newPage();
    await page.route("**/lg/runtime/**", (route) => route.abort());
    await page.goto(v.page.url(), { waitUntil: "load" });
    await page.locator("[data-lg-continue]:visible").first().tap(); await sleep(1000);
    c.is("1 s after the press the ring stands", true, await ring(page)); await sleep(4500);
    c.is("5.5 s after the press it is gone", false, await ring(page));
    c.end();
  });
  it("T455.2-11 ring after 30 s", async () => {
    const c = new Lines("T455.2-11 ring after 30 s", WIDTH), v = await ground.visit(await plain(), "newer", WIDTH, true);
    await v.press("Continue"); await sleep(27_000);
    c.is("27 s after the press the ring stands", true, await ring(v.page)); await sleep(5500);
    c.is("32.5 s after the press it is gone, the script still on its way", false, await ring(v.page));
    c.end();
  });
  it("T455.2-11 ring while the first request is on its way", async () => {
    const c = new Lines("T455.2-11 ring, first request", WIDTH), slug = await plain();
    /** A page whose script and whose first request are held, each let go by its own. The page's head sends that request, so it is held from the start.
     *  With fails it and every later try break off once it is let go, as without a network. */
    const held = async (fails = false) => {
      const v = await ground.visit(slug, "newer", WIDTH, true), page = await v.page.context().newPage(), told: string[] = []; page.setDefaultTimeout(8000);
      let letGo = () => {}, answer = () => {}, asked = 0; const script = new Promise<void>((r) => { letGo = r; }), first = new Promise<void>((r) => { answer = r; });
      page.on("request", (r) => { if (new URL(r.url()).pathname === "/lg/track") for (const e of (JSON.parse(r.postData() ?? "{}") as { events?: Obj[] }).events ?? []) told.push(e.event_type); });
      await mainScript(page, () => script);
      await page.route((url) => url.pathname === "/lg/attempt", async (route) => { asked++; await first; await (fails ? route.abort() : route.fallback()).catch(() => undefined); });
      await page.goto(v.page.url(), { waitUntil: "commit" });
      const go = page.locator("[data-lg-continue]:visible").first(); await go.waitFor(); await sleep(400);
      const id = () => page.evaluate("window.__LG_ENGINE__.getState().funnel_attempt_id || ''") as Promise<string>;
      const on = async (screen: string) => page.getByText("SCREEN " + screen, { exact: true }).filter({ visible: true }).count().then((n) => n > 0);
      const comes = async (what: string, done: () => boolean | Promise<boolean>) => { for (const end = Date.now() + 8000; !await done();) { if (Date.now() > end) throw new Error(what + " did not come"); await sleep(20); } };
      return { page, told, id, on, comes, answer: () => answer(), press: () => go.tap(), back: () => page.locator("[data-lg-back]").filter({ visible: true }).first().tap(), picks: () => page.getByText("Meadow view", { exact: true }).filter({ visible: true }).first().tap(),
        runs: async () => { letGo(); await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await sleep(400); if (!asked) throw new Error("SET-UP: the first request was not held"); },
        close: async () => { letGo(); answer(); await v.close(); } };
    };
    await c.part("an answer is missing", async () => {
      const h = await held(); await h.press(); await sleep(1000); await h.press(); await sleep(200);
      c.is("missing answer: the ring stands before the script", true, await ring(h.page));
      await h.runs();
      c.is("missing answer: the ring is gone though the first request has no answer", [false, ""], [await ring(h.page), await h.id()]);
      h.answer(); await h.comes("the refusal's event", () => h.told.some((e) => /^validation/.test(e))); await sleep(2000);
      c.is("missing answer: two early presses are told once", 1, h.told.filter((e) => /^validation/.test(e)).length);
      await h.close();
    });
    // A valid Continue waits for the first request, by design. Its screen goes without the attempt's id once every try of that
    // request has failed; Back then shows the same button again, long before the 30 s are over.
    await c.part("the screen went", async () => {
      const h = await held(true); await h.picks(); await h.press(); await sleep(200);
      c.is("screen went: the ring stands before the script", true, await ring(h.page));
      await h.runs();
      c.is("screen went: the press waits for the first request and the ring stands", [true, true, ""], [await h.on("J1"), await ring(h.page), await h.id()]);
      h.answer(); await h.comes("screen J2", () => h.on("J2")); await sleep(400);
      c.is("screen went: the ring is gone though the first request failed", [false, ""], [await ring(h.page), await h.id()]);
      await h.back(); await h.comes("screen J1 after Back", () => h.on("J1")); await sleep(600);
      c.is("screen went: after Back its Continue shows no ring", false, await ring(h.page));
      await h.press(); await sleep(800);
      c.is("screen went: after Back its Continue moves on", true, await h.on("J2"));
      await h.close();
    });
    // Only the early Continue is taken out of the queue, the answer stays: it stands for a press that neither moves the screen nor shows an error.
    await c.part("a press that moves nothing", async () => {
      const h = await held(); await h.picks(); await h.press(); await sleep(200);
      c.is("moves nothing: one Continue waits in the queue", 1, await h.page.evaluate(`(() => { const q = window.__LG_PREHYDRATE_QUEUE__, i = q.findIndex((x) => x.el.matches("[data-lg-continue]")); return i < 0 ? 0 : q.splice(i, 1).length; })()`));
      await h.runs();
      c.is("moves nothing: the ring stands until the first request is in", [true, ""], [await ring(h.page), await h.id()]);
      await h.press(); await sleep(500);
      c.is("moves nothing: a second press while it waits is not let through", [true, false, ""], [await h.on("J1"), await h.on("J2"), await h.id()]);
      h.answer(); await h.comes("the first request's answer", async () => !!await h.id()); await sleep(400);
      c.is("moves nothing: the ring is gone once the first request is in", [false, true], [await ring(h.page), await h.on("J1")]);
      await h.press(); await sleep(800);
      c.is("moves nothing: the next press moves on (control)", true, await h.on("J2"));
      await h.close();
    });
    c.end();
  });
  it("T455.2-11 one paint after the script", async () => {
    const c = new Lines("T455.2-11 one paint", WIDTH);
    const slugs = { answers: await plain(), typing: await ground.funnel({ engine: "newer", screens: [three[0]!, three[2]!, three[1]!] }) };
    for (const [what, slug, apple, want] of [["next screen with answers", slugs.answers, false, true], ["next screen with a typing box", slugs.typing, false, false], ["Apple, next screen with answers", slugs.answers, true, false]] as const) await c.part(what, async () => {
      const v = await ground.visit(slug, "newer", WIDTH), page = apple ? await v.page.context().newPage() : v.page;
      if (apple) {
        await page.addInitScript(`(() => { const ask = CSS.supports.bind(CSS); CSS.supports = (...a) => /-webkit-touch-callout|-apple-system/.test(a.join(" ")) || ask(...a); })()`);
        await page.goto(v.page.url()); await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await sleep(500);
      }
      await page.getByText("Meadow view", { exact: true }).filter({ visible: true }).first().tap(); await sleep(300);
      await page.evaluate(`(() => { const b = document.querySelector("[data-lg-continue]"); window.t455rings = 0;
        new MutationObserver(() => { if (b.dataset.loading === "true") window.t455rings++; }).observe(b, { attributes: true, attributeFilter: ["data-loading"] }); })()`);
      await page.locator("[data-lg-continue]:visible").first().tap(); await sleep(1000);
      c.is(what + ": Continue shows its ring for a paint", want, await page.evaluate("window.t455rings > 0"));
      await v.close();
    });
    c.end();
  });
});
