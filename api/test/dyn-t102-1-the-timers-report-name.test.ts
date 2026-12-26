// T102.1: the partner hears the name given to the Timer. From the page tasks/T102-tester.md alone: the real editor and the
// real visitor page over one store, in Chromium at 390 and 1280; the only partner is a stand-in on this machine.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { closeBrowser, emailQuestion, go, hasBrowser, LOG, picture, startShop, text, wait, WIDTHS, type Obj, type Operator, type Shop, type Visit } from "./helpers/dyn-t74-shop";

const CONNECTION = "22222222-2222-4222-8222-222222222222", see = (value: unknown) => JSON.stringify(value);

describe.skipIf(!hasBrowser).each(WIDTHS)("T102.1 Sale reports as Sunrise, at %i", width => {
  let shop: Shop, op: Operator, quote: Awaited<ReturnType<Shop["quote"]>>, clock: Awaited<ReturnType<Shop["screen"]>>;
  // The server's side, counted here a second time: every address the worker called, whoever it was, and when Log's reply left.
  const called: { at: number; method: string; url: string }[] = [], replied: number[] = [];

  beforeAll(async () => {
    shop = await startShop();
    const answer = globalThis.fetch;
    vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = input instanceof Request ? input.url : String(input), method = init?.method ?? (input instanceof Request ? input.method : "GET");
      called.push({ at: Date.now(), method, url });
      const reply = await answer(input, init); // Log's stand-in has written the request down by now
      if (new URL(url).hostname === "partner.example") { await wait(2000); replied.push(Date.now()); }
      return reply;
    });
    quote = await shop.quote("Clocks" + width);
    const email = await shop.screen("Email", [text("e_words", "Your address."), emailQuestion, go("e_go")]);
    clock = await shop.screen("Clock", [text("c_words", "The sale runs."), go("c_go")]);
    await shop.lay(quote, email, [clock, await shop.screen("Thanks", [text("t_words", "Thank you."), go("t_go")])]);
    // Stored by the admin's own routes, not by clicks: the two timers, and the Timer part with Other picked.
    await shop.timers(quote, [{ id: "t1", label: "Sale", start: clock.ref, seconds: 600 }, { id: "t2", label: "Other", start: clock.ref, seconds: 900 }]);
    await shop.send("PATCH", "/sections/" + clock.id, { content_json: { components: [{ type: "Timer", question_id: "c_timer", props: { timer_id: "t2" } }, text("c_words", "The sale runs."), go("c_go")] } });
    op = await shop.editor(width, { regular: true, runtime: true });
  }, 180_000);
  afterAll(async () => { await op?.page.context().close(); await shop?.close(); await closeBrowser(); }, 60_000);

  const PICK = "Timer (from Funnel › Values)", NAME = "Name in reports";
  const reopen = async () => { await op.open(clock.ref, quote.ref); await op.layer(/Timer/); await op.tab("Content"); };
  const unlocks = () => op.control(NAME).getByRole("button", { name: /^\s*Unlock/ }).filter({ visible: true }).allInnerTexts() as Promise<string[]>;
  const nameBox = () => op.control(NAME).locator("input").first();
  /** What the Timer's Content says now: the timer picked, the words before it, its name, and whether the name can be changed. */
  async function content() {
    const timer = ((await op.control(PICK).locator("select").first().locator("option:checked").innerText()) as string).trim();
    const before = await op.control("Words before").locator("input, textarea").first().inputValue();
    await op.unfold(/^\s*After\s*$/);
    return { timer, before, name: await nameBox().inputValue(), editable: await nameBox().isEditable(), unlock: (await unlocks()).map(one => one.trim()) };
  }

  it("row 1: Clock saved with Sale, Hurry and Sunrise: reopened, all three stand there and the name can be changed", async () => {
    await reopen();
    await op.choose(PICK, "Sale"); await op.type("Words before", "Hurry");
    await op.unfold(/^\s*After\s*$/); await op.type(NAME, "Sunrise");
    expect(await op.save(), "the save's answer").toBe(200);
    await reopen();
    const seen = await content(); await op.control(NAME).scrollIntoViewIfNeeded(); await picture(op.page, "1-name-open");
    expect(seen, see(seen)).toEqual({ timer: "Sale", before: "Hurry", name: "Sunrise", editable: true, unlock: [] });
    // Can be changed: a person types into it. Nothing of this is saved.
    await nameBox().fill("Sunset"); expect(await nameBox().inputValue()).toBe("Sunset"); await nameBox().fill("Sunrise");
  }, 120_000);

  it("row 2: live, Clock reloaded: Content › After shows Sunrise locked, with Unlock…", async () => {
    const at = `/dyn/l11/quotes/${quote.ref}/connectors`, now = await shop.send("GET", at);
    await shop.send("PUT", at, { v: 1, connectors: [{ id: CONNECTION, name: "Log", kind: "web", web: { method: "POST", url: LOG, headers: [], body: "json" } }],
      plan: [{ moment: "part_seen", cells: [{ key: "seen", connector_id: CONNECTION, event: "Seen", rules: { how_often: "always", screens: [clock.ref], parts: ["c_timer"] },
        fields: [{ name: "clock", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_part_name" } } } }, { name: "number", source: { event: "event_id" } }] }] }], ...("revision" in now && { revision: now.revision }) });
    shop.live(quote);
    await reopen();
    const seen = await content(); await op.control(NAME).scrollIntoViewIfNeeded(); await picture(op.page, "1-name-locked");
    expect(seen, see(seen)).toEqual({ timer: "Sale", before: "Hurry", name: "Sunrise", editable: false, unlock: [expect.stringMatching(/^Unlock(…|\.\.\.)$/)] });
  }, 120_000);

  it("row 3: Continue on Email, the whole Timer in view: Log hears of it exactly once, from the server: Seen, Sunrise, a number", async () => {
    const wire: { at: number; method: string; url: string; body: string }[] = [], from = shop.log.length, fromCalled = called.length;
    const visit: Visit = await shop.visitor(quote, width, async page => {
      page.context().on("request", one => { wire.push({ at: Date.now(), method: one.method(), url: one.url(), body: one.postData() ?? "" }); });
    });
    try {
      await visit.typeInto("q_email", visit.email); await visit.press("Continue");
      const timer = visit.page.getByText(/^\s*\d{1,2}\s*:\s*\d{2}\s*$/).filter({ visible: true }).first(); await timer.waitFor();
      const box = (await timer.boundingBox())!, view = visit.page.viewportSize()!;
      expect(box.y >= 0 && box.x >= 0 && box.y + box.height <= view.height && box.x + box.width <= view.width, "SET-UP: fully visible " + see(box)).toBe(true);
      const words = await visit.reads();
      const atLog = () => called.slice(fromCalled).filter(one => new URL(one.url).hostname === "partner.example");
      const outside = () => wire.filter(one => /^https?:/.test(one.url) && new URL(one.url).origin !== shop.site);
      // Five quiet seconds: from the last sign of life at either side, Log's late reply included.
      const started = Date.now(), life = () => Math.max(started, ...wire.map(one => one.at), ...shop.log.slice(from).map(one => one.at), ...atLog().map(one => one.at), ...replied);
      while ((Date.now() - life() < 5000 || replied.length < atLog().length) && Date.now() - started < 45_000) await wait(200);
      expect(Date.now() - life(), "SET-UP: five quiet seconds came").toBeGreaterThanOrEqual(5000);
      await picture(visit.page, "1-clock-visitor");
      const arrived = shop.log.slice(from), numbers = arrived.map(one => { try { return String(JSON.parse(one.body).number ?? ""); } catch { return "no JSON"; } });
      const all = { words, server: atLog(), arrived, browser: outside(), repeated: numbers.length - new Set(numbers).size,
        toUs: wire.filter(one => one.method !== "GET").map(one => `${one.method} ${new URL(one.url).pathname}${/part_seen/.test(one.body) ? " part_seen" : ""}`), errors: shop.errors };
      process.stdout.write(`\n[T102.1 row 3 ${width}] ${see(all)}\n`);
      expect(words, see(all)).toContain("Hurry");
      expect({ browser: outside().length + arrived.filter(one => one.from === "browser").length, server: atLog().length, written: arrived.filter(one => one.from === "server").length, repeated: all.repeated }, see(all))
        .toEqual({ browser: 0, server: 1, written: 1, repeated: 0 });
      expect([arrived[0]!.method, arrived[0]!.url]).toEqual(["POST", LOG]);
      const body = JSON.parse(arrived[0]!.body) as Obj;
      expect(body, see(all)).toMatchObject({ event: "Seen", clock: "Sunrise" }); expect(String(body.number ?? "").trim(), see(all)).not.toBe("");
    } finally { await visit.close(); }
  }, 120_000);
});
