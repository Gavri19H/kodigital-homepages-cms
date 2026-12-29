// T225.3: the words of the window "Insert a value" while its list is on the way, and when it fails. Written from the batch page alone.
import { exactWait } from "./helpers/page-ready";
import { afterAll, beforeAll, describe, it } from "vitest";
import { openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { FAILED, NONE, SERVER_WORDS, T, WAIT, WIDTHS, answers, besideOwn, boxText, canvasText, checked, close, design, letterAndBack, lineLook, lineSeen, openLegal, openPlan, openWindow, pictured, planted, pressLegalPlus, pressPlus, read, seen, stored, styled, type, walk, type Answer, type Gate } from "./dyn-t225-page";

let stage: Stage;
const gates: Gate[] = [];
beforeAll(async () => { stage = await openStage({ runtimeAssets: true }); }, T);
afterAll(async () => { for (const g of gates) g.shut(); await stage?.close(); });
const gate = async (p: Tab, how: Answer) => { const g = await answers(stage, p, how); gates.push(g); return g; };
/** What the window says once the list has failed: a line that isn't Loading…, or nothing after 6 s. */
const failed = (p: Tab) => seen(p, w => w.found && w.others.some(o => o.t !== WAIT), "a line about the failed list", 6_000);

describe.each(WIDTHS)("%ipx", width => {
  it("T225.3 row 1 held for 3 seconds: Loading… alone, then the list", () => {
    let p: Tab | undefined;
    return checked("T225.3 row 1 held", () => p, async c => {
      p = await openPlan(stage, await walk(stage), width);
      const q = p, g = await gate(q, "held");
      await pressPlus(q);
      await c.step("while it is held", async () => {
        const w = await seen(q, x => x.found && g.asked() > 0 && x.others.length > 0, "a line while the list is held", 6_000);
        const began = Date.now();
        c.all(lineLook(w, WAIT));
        await pictured(q, c, "values-wait");
        await planted(q, c, "Look", `T225.3 row 1, ${width}: Loading… twice`, `const e = text.find(t => t.t === 'Loading…' || /loading/i.test(t.t)).el, n = e.cloneNode(true); n.setAttribute('data-t225-more', ''); e.after(n);`, "document.querySelector('[data-t225-more]')?.remove();", async () => lineLook(await read(q), WAIT));
        await exactWait(q, Math.max(0, 3_000 - (Date.now() - began)));
        c.all(lineLook(await read(q), WAIT));
      });
      await g.free();
      await c.step("let through", async () => { const w = await seen(q, x => x.rows.length > 0, "the list after the wait"); c.is("beside the list", w.others.map(o => o.t), []); });
      await q.context().close();
    });
  }, T);

  it.each(["refused", "unreadable", "lost"] as const)("T225.3 row 1 the list is %s: one red line; opened again, the list", how => {
    let p: Tab | undefined;
    return checked(`T225.3 row 1 ${how}`, () => p, async c => {
      const w0 = await walk(stage);
      p = await openPlan(stage, w0, width);
      const q = p, before = { box: await boxText(q), phone: await canvasText(q), stored: stored(stage, w0.plan) };
      c.is("the box Text before", before.box, "Own words");
      const g = await gate(q, how);
      await pressPlus(q);
      await c.step("the failed list", async () => {
        const w = await failed(q);
        c.ok("the window asked for its list", g.asked() > 0);
        if (how === "lost") c.ok("half an answer went out and was cut", await g.cut() > 0, await g.cut());
        c.all(lineLook(w, FAILED, true));
        const all = await q.evaluate("document.body.innerText") as string;
        c.ok("a word of the server is shown", !all.includes(SERVER_WORDS) && !/D1_ERROR|JSON|Unexpected|Failed to fetch|<html/i.test(w.others.map(o => o.t).join(" ")), w.others.map(o => o.t));
        if (how === "refused") {
          await pictured(q, c, "values-failed");
          if (w.others.length === 1) await planted(q, c, "Look", `T225.3 row 1, ${width}: the red line in black on a ground`, `{ const e = text.find(t => t.t === ${JSON.stringify(w.others[0]!.t)}).el; e.setAttribute('data-t225-line', ''); } ${styled("[data-t225-line]", { color: "#111111", "background-color": "#ffeeee" })[0]}`, styled("", {})[1], async () => lineLook(await read(q), w.others[0]!.t, true));
        }
      });
      await c.step("Close, then open again", async () => {
        await close(q); await g.free();
        const w = await openWindow(q);
        c.is("beside the list", w.others.map(o => o.t), []);
        c.ok("the list is whole again", w.rows.some(r => r.name === "Motivation") && w.rows.length > 20, w.rows.length);
        await close(q);
        c.is("the box Text", await boxText(q), before.box); c.is("the phone", await canvasText(q), before.phone); c.is("what is stored", stored(stage, w0.plan), before.stored);
      });
      await q.context().close();
    });
  }, T);

  it("T225.3 row 1 a box with its own value, held: Loading… stands through a letter typed and cleared, then the list", () => {
    let p: Tab | undefined;
    return checked("T225.3 row 1 own value held", () => p, async c => {
      p = await openLegal(stage, width);
      const q = p, g = await gate(q, "held");
      await pressLegalPlus(q);
      await c.step("while it is held", async () => {
        c.all(lineLook(besideOwn(await lineSeen(q, WAIT)), WAIT));
        c.ok("the window asked for its list", g.asked() > 0);
        c.all(lineLook(besideOwn(await letterAndBack(q)), WAIT).map(f => `a letter typed and cleared, list held: ${f}`));
      });
      await g.free();
      await c.step("let through", async () => {
        const w = besideOwn(await seen(q, x => besideOwn(x).rows.length > 0, "the list after the wait"));
        c.is("beside the list", w.others.map(o => o.t), []);
      });
      await c.step("zzz", async () => { await type(q, "zzz"); c.all(lineLook(await seen(q, w => w.boxValue === "zzz" && !w.rows.length, "no value for zzz"), NONE)); });
      await q.context().close();
    });
  }, T);

  it("T225.3 row 1 a box with its own value, refused: the red line stands through a letter typed and cleared", () => {
    let p: Tab | undefined;
    return checked("T225.3 row 1 own value refused", () => p, async c => {
      p = await openLegal(stage, width);
      const q = p, g = await gate(q, "refused");
      await pressLegalPlus(q);
      await c.step("the refused list", async () => {
        await seen(q, w => w.found && g.asked() > 0, "the window, its list asked for");
        await lineSeen(q, FAILED).catch(() => {}); // what stands there instead is judged now
        c.all(lineLook(besideOwn(await read(q)), FAILED, true));
      });
      await c.step("a letter, then cleared", async () => { c.all(lineLook(besideOwn(await letterAndBack(q)), FAILED, true).map(f => `a letter typed and cleared, list refused: ${f}`)); });
      await q.context().close();
    });
  }, T);

  describe("values-failed", () => {
    design("values-failed", width, async () => {
      const page = await openPlan(stage, await walk(stage), width), phone = await canvasText(page);
      await gate(page, "refused"); await pressPlus(page); await failed(page);
      return { page, phone };
    });
  });
  describe("values-wait", () => {
    design("values-wait", width, async () => {
      const page = await openPlan(stage, await walk(stage), width), phone = await canvasText(page);
      const g = await gate(page, "held"); await pressPlus(page);
      await seen(page, w => w.found && g.asked() > 0 && w.others.length > 0, "a line while the list is held", 6_000);
      return { page, phone };
    });
  });
});
