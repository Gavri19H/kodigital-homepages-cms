// T225.1: the look of the window "Insert a value". Written from the batch page alone, before any product code was read.
import { afterAll, beforeAll, describe, it } from "vitest";
import { openStage, type Stage, type Tab } from "./helpers/t39-stage";
import { NONE, T, WIDTHS, added, boxLook, boxText, canvasText, checked, design, focusLook, lineLook, mark, onlyTheListScrolls, openOver, openPlan, openWindow, pick, pictured, planted, previewLook, read, seen, styled, type, walk, windowLook, windowScrolls } from "./dyn-t225-page";

let stage: Stage;
beforeAll(async () => { stage = await openStage({ runtimeAssets: true }); }, T);
afterAll(async () => { await stage?.close(); });

describe.each(WIDTHS)("%ipx", width => {
  it("T225.1 row 1 the window, its title, Close, values, groups and screens look like the CMS", () => {
    let p: Tab | undefined;
    return checked("T225.1 row 1", () => p, async c => {
      p = await openPlan(stage, await walk(stage), width, async q => { await q.evaluate("scrollTo(0, 0)"); await pictured(q, c, "save-bar"); });
      const q = p;
      await c.step("picture panel-text", async () => { await q.locator("[data-insp-entry=part-text]").filter({ visible: true }).first().scrollIntoViewIfNeeded(); await pictured(q, c, "panel-text"); });
      c.all(windowLook(await openWindow(q)));
      await c.step("the end of the list", async () => {
        const last = (await read(q)).rows.length - 1; await mark(q);
        await q.locator(`[data-t225-row="${last}"]`).scrollIntoViewIfNeeded();
        const at = (await q.locator(`[data-t225-row="${last}"]`).boundingBox())!, w = await read(q);
        c.ok("the last value can be scrolled into the window", at.y >= w.rect.t && at.y + at.height <= w.rect.b + 1, { value: at, window: w.rect });
        c.all(windowLook(w));
        await q.locator('[data-t225-row="0"]').scrollIntoViewIfNeeded();
      });
      const look = async () => windowLook(await read(q));
      for (const [what, el, styles] of [
        ["a value with corners of 3 px", '[data-t225-row="1"]', { "border-radius": "3px" }], ["the window's line in red", "[data-t225-window]", { "border-color": "#ff0000" }],
        ["the window on a grey ground", "[data-t225-window]", { "background-color": "#dddddd" }], ["Close in Georgia, 15 px", "[data-t225-close]", { "font-family": "Georgia", "font-size": "15px" }]
      ] as [string, string, Record<string, string>][]) await planted(q, c, "Look", `T225.1 row 1, ${width}: ${what}`, ...styled(el, styles), look);
      await q.context().close();
    });
  }, T);

  it.each([false, true])("T225.1 row 1 only the list scrolls, over a picked value: %s", over => {
    let p: Tab | undefined;
    return checked(`T225.1 row 1 only the list scrolls${over ? " over a value" : ""}`, () => p, async c => {
      p = await openPlan(stage, await walk(stage), width);
      const q = p; await openWindow(q);
      if (over) {
        await pick(q, "Motivation"); await q.waitForTimeout(1_200); // the phone draws itself again
        c.ok("the block Preview over the picked value", !!(await openOver(q, "Motivation")).preview);
      }
      const faults = await onlyTheListScrolls(q, over);
      c.all(faults);
      // Where the window scrolls by itself already, the plant is what stands there.
      if (!faults.length) await planted(q, c, "Look", `T225.1 row 1, ${width}: the window scrolls instead of the list${over ? ", over a value" : ""}`, ...windowScrolls(), () => onlyTheListScrolls(q, over));
      await q.context().close();
    });
  }, T);

  it("T225.1 row 2 the box, the ring of what has the focus, and the line for zzz", () => {
    let p: Tab | undefined;
    return checked("T225.1 row 2", () => p, async c => {
      p = await openPlan(stage, await walk(stage), width);
      const q = p;
      await c.step("Search values as the window opens", async () => {
        const w = await openWindow(q);
        c.all([...boxLook(w, false), ...focusLook(w, "box")]);
        await planted(q, c, "Look", `T225.1 row 2, ${width}: a pale glow round the box`, ...styled("[data-t225-box]", { "box-shadow": "0 0 0 4px rgba(100, 150, 250, 0.3)" }), async () => focusLook(await read(q), "box"));
      });
      await c.step("click, then the down arrow", async () => {
        await q.keyboard.type("click");
        await seen(q, w => w.boxValue === "click" && w.rows.length > 0 && w.rows.length < 20, "the list for click");
        await q.keyboard.press("ArrowDown");
        const w = await seen(q, x => x.focus.startsWith("row"), "the focus on a value", 3_000);
        c.all([...boxLook(w, true), ...focusLook(w, "row 0")]);
        await planted(q, c, "Look", `T225.1 row 2, ${width}: a value with the focus and no ring`, ...styled('[data-t225-row="0"]', { outline: "none", "box-shadow": "none" }), async () => focusLook(await read(q), "row 0").concat(boxLook(await read(q), true)));
      });
      await c.step("zzz", async () => {
        await type(q, "zzz");
        c.all(lineLook(await seen(q, w => w.boxValue === "zzz" && !w.rows.length, "no value for zzz"), NONE));
        await planted(q, c, "Look", `T225.1 row 2, ${width}: a second line for zzz`, ...added("[data-t225-box]", "<p>Nothing here</p>"), async () => lineLook(await read(q), NONE));
      });
      await c.step("the box emptied", async () => { await type(q, ""); await seen(q, w => w.rows.some(r => r.name === "Motivation"), "the whole list again"); });
      await q.context().close();
    });
  }, T);

  it("T225.1 row 2 over a picked value the window ends with Preview", () => {
    let p: Tab | undefined;
    return checked("T225.1 row 2 over a value", () => p, async c => {
      p = await openPlan(stage, await walk(stage), width);
      const q = p; await openWindow(q);
      await c.step("a value is picked", async () => {
        await pick(q, "Motivation");
        c.ok("the box Text holds the picked value", /Motivation/.test(await boxText(q)), await boxText(q));
        await pictured(q, c, "panel-value");
      });
      await c.step("the window over the value", async () => {
        const w = await openOver(q, "Motivation");
        c.all(previewLook(w));
        if (!w.preview) c.ok("the picked value in the panel", false, await q.evaluate("[...document.querySelectorAll('[data-insp-entry=part-text] [data-l1-chip]')].map(e => e.outerHTML).join().slice(0, 450)"));
        await planted(q, c, "Look", `T225.1 row 2, ${width}: Preview's list on a grey ground`, ...styled("[data-t225-window] select", { "background-color": "#cccccc" }), async () => previewLook(await read(q)));
        const [up, back] = styled("[data-t225-prev]", { position: "relative", top: "-250px" });
        await planted(q, c, "Look", `T225.1 row 2, ${width}: Preview up among the values`, `prev.el.setAttribute('data-t225-prev', ''); ${up}`, `${back} document.querySelector('[data-t225-prev]')?.removeAttribute('data-t225-prev');`, async () => previewLook(await read(q)));
      });
      await q.context().close();
    });
  }, T);

  describe("values-window", () => {
    design("values-window", width, async () => {
      const page = await openPlan(stage, await walk(stage), width), phone = await canvasText(page);
      await openWindow(page);
      return { page, phone };
    }, "");
  });
  describe("values-over-value", () => {
    design("values-over-value", width, async () => {
      const page = await openPlan(stage, await walk(stage), width);
      await openWindow(page); await pick(page, "Motivation"); await page.waitForTimeout(1_200); // the phone draws itself again
      const phone = await canvasText(page);
      await openOver(page, "Motivation");
      return { page, phone };
    }, "select");
  });
});
