// T267.1: however often Save a new version is pressed, a lead offer's fields are stored once, and typed text never goes in silence.
// Written blind, from the order. (a), (b), (d) = the ways into a version being stored; (e) = leaving after a refused Save on top.
import { afterEach, describe, it, vi } from "vitest";
import { run } from "./helpers/dyn-t03-rows";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { inWorld, LINE, look, PRESS, T, told, WIDTHS } from "./helpers/dyn-t253";
import { afterwards, ALWAYS, intoHeld, letGo, pressAt, questions, reloadStay, SWALLOW, turn, versions, WAY, WAYS, whileHeld } from "./helpers/dyn-t267";

const N = JSON.stringify;

for (const width of WIDTHS) describe.skipIf(!hasSqlite)(`T267.1 at ${width}px`, () => {
  afterEach(() => { vi.restoreAllMocks(); });

  for (const way of WAYS) it(`T267.1 row 1 ${width} (${way}) ${WAY[way]}`, () => run(`T267.1 row 1 ${width} (${way})`, async c => {
    await inWorld(width, async (w, h) => {
      const { state: s, presses } = await intoHeld(w, h, way);
      try {
        c.note(`${presses} presses left when held; SAVE before ${N(s.box)}`);
        c.is("HELD, before the next press", await whileHeld(h, s), []);
        for (let i = 1; i <= presses; i++) { await pressAt(h.p, s.hold.story); c.is(`HELD, after press ${i} at SAVE's place`, await whileHeld(h, s), []); }
        await letGo(h, s); const l = await look(h.p);
        c.note(s.hold.story.join(", ")); c.note(`POSTs ${N(s.hold.posts.map(e => [e.zip, e.key, e.status]))}`); c.note(`versions ${N(versions(w))}`); c.note(told(l));
        c.ok("held for too long", !s.hold.late());
        c.is("after", await afterwards(w, h, s), []);
        if (way === "d") c.note(`not judged, a reload afterwards: ${N(await reloadStay(h.p, s.asked))}`);
      } finally { s.hold.release(); }
    });
  }), T);

  it(`T267.1 row 2 ${width} (e) a refused Save on top, then reload, STAY`, () => run(`T267.1 row 2 ${width} (e)`, async c => {
    await inWorld(width, async (w, h) => {
      const asked = questions(h.p); await h.type("Here"); await w.there();
      const got = await h.press(PRESS.a), before = await look(h.p); c.note(`${got.says}; ${told(before)}`);
      // T327.1 retries the unchanged offer once after There's version moved its revision.
      c.is("Save on top: sent", got.sent, ["offer 412", "offer 200", "version 412"]); c.is("Save on top: LINE, Here, QUESTION", [before.count, await h.kept(), asked.length], [1, "Here", 0]);
      const left = await reloadStay(h.p, asked); c.note(`reload: ${N(left)}`);
      c.is("QUESTION", left.asked, ["beforeunload"]); c.is("the page has gone", left.gone, false);
      c.is("after STAY: Here, LINE", [await h.kept(), (await look(h.p)).count], ["Here", 1]);
    });
  }), T);

  if (width !== 1280) return;
  // The faults put there by the test itself: the readings above must hear each of them, and read as before once it is taken out.
  it("T267.1 planted 1280, HELD: SAVE on, the address, a second POST", () => run("T267.1 planted HELD", async c => {
    await inWorld(1280, async (w, h) => {
      const { state: s } = await intoHeld(w, h, "a");
      try {
        let mine = false; if ((await whileHeld(h, s)).includes("SAVE is on")) { mine = true; await turn(h.p, "off"); c.note("SAVE was on: put off by the test"); }
        c.is("HELD, nothing planted", await whileHeld(h, s), []);
        const on = h.p.locator(PRESS.b).filter({ visible: true }), was = await on.evaluate((e: any) => [e.disabled, e.getAttribute("aria-disabled")]);
        await turn(h.p, "on"); let red = await whileHeld(h, s); c.note(`SAVE on: ${red[0] ?? "not heard"}`); c.ok("SAVE on isn't heard", red.includes("SAVE is on"), red);
        await turn(h.p, "back"); c.is("SAVE as it was", [await on.evaluate((e: any) => [e.disabled, e.getAttribute("aria-disabled")]), await whileHeld(h, s)], [was, []]);
        await h.p.evaluate("history.replaceState(history.state, '', location.href + '#__t267')"); red = await whileHeld(h, s); c.note(`address: ${red[0] ?? "not heard"}`); c.ok("the address changed isn't heard", red.some(t => t.startsWith("the address")), red);
        await h.p.evaluate(`history.replaceState(history.state, '', ${N(s.url)})`); c.is("the address as it was", await whileHeld(h, s), []);
        if (mine) await turn(h.p, "on");
        await letGo(h, s); c.is("let go, nothing planted", await afterwards(w, h, s), []);
        const sent = s.hold.posts.at(-1)!, used = w.stored().inUse;
        await h.p.evaluate(`fetch(${N(sent.url)}, { method: "POST", headers: { "content-type": "application/json" }, body: ${N(sent.body)} }).then(r => r.text())`); await h.p.waitForTimeout(200);
        red = await afterwards(w, h, s); c.note(`second POST: ${N(red)}`);
        c.ok("a second POST with Here isn't heard", red.some(t => t.startsWith("2 POSTs with Here")), red); c.ok("a second version isn't heard", red.some(t => t.startsWith("new versions")), red);
        const extra = w.stored().newest; w.kit.database.prepare("UPDATE leadgen_offers SET active_payload_schema_id = ? WHERE public_id = ?").run(used, w.id);
        if (extra !== used) w.kit.database.prepare("DELETE FROM leadgen_offer_payload_schemas WHERE id = ?").run(extra); s.hold.posts.pop();
        c.is("the second POST taken out again", await afterwards(w, h, s), []);
      } finally { s.hold.release(); }
    });
  }), T);

  it("T267.1 planted 1280, refused: LINE twice, the QUESTION swallowed", () => run("T267.1 planted refused", async c => {
    await inWorld(1280, async (w, h) => {
      const { state: s } = await intoHeld(w, h, "d");
      try {
        await letGo(h, s); c.is("let go, nothing planted", await afterwards(w, h, s), []);
        const text = h.p.getByText(LINE, { exact: true }).filter({ visible: true }).first();
        await text.evaluate((e: any) => { const two = e.cloneNode(true); two.id = "__t267line"; e.after(two); });
        const red = await afterwards(w, h, s); c.note(`LINE twice: ${red[0] ?? "not heard"}`); c.ok("LINE twice isn't heard", red.includes("LINE stands 2 times"), red);
        await h.p.evaluate("document.getElementById('__t267line').remove()"); c.is("LINE once again", await afterwards(w, h, s), []);
        let left = await reloadStay(h.p, s.asked); c.note(`QUESTION before the plant: ${N(left)}`);
        if (left.gone) { await h.type("Here"); await h.p.evaluate(ALWAYS); left = await reloadStay(h.p, s.asked); c.note(`asked by the test's own listener: ${N(left)}`); }
        c.is("QUESTION, nothing swallowed", left, { asked: ["beforeunload"], gone: false });
        await h.p.evaluate(SWALLOW); left = await reloadStay(h.p, s.asked); c.note(`swallowed: ${N(left)}`); c.is("QUESTION swallowed isn't heard", left, { asked: [], gone: true });
        await h.zip(); await h.type("Here"); await h.p.evaluate(ALWAYS); left = await reloadStay(h.p, s.asked);
        c.is("a fresh page asks again", left, { asked: ["beforeunload"], gone: false });
      } finally { s.hold.release(); }
    });
  }), T);
});
