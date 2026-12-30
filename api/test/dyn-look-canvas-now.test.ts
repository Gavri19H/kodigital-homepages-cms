import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { editor } from "./helpers/t41-stage";
import { phone, world, type World } from "./helpers/dyn-t226-page";
import { area, selectPart, show, unfoldAll } from "./helpers/dyn-t239";
import { settle } from "./helpers/dyn-t247-pieces";
import { Row, setup } from "./helpers/dyn-t309-table";

let w: World;
beforeAll(async () => { w = await world(["part-text"]); }, 60_000);
afterAll(async () => { await w?.close(); }, 20_000);

// Read each new iframe document, including any later repaint of an older draft.
async function watchCanvas(row: Row, property: "fontWeight" | "fontSize") {
  const selector = `[data-question-id="${row.f.q}"],[data-lg-dyn-id="${row.f.q}"]`;
  await row.p.evaluate(({ phone, selector, property }) => {
    const win = globalThis as any;
    const history: string[] = [];
    win.canvasHistory = history;
    win.canvasValue = () => {
      const doc = win.document.querySelector(phone)?.contentDocument;
      const node = Array.from<any>(doc?.querySelectorAll(selector) ?? []).find(e => e.getClientRects().length);
      const value = node && doc.defaultView.getComputedStyle(node)[property];
      if (value && value !== history.at(-1)) history.push(value);
      return value;
    };
    win.requestAnimationFrame(function sample() {
      win.canvasValue();
      win.requestAnimationFrame(sample);
    });
  }, { phone, selector, property });
}

async function holdSizeAnswer(row: Row) {
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let ready = false;
  await row.p.route("**/looks/plan", async route => {
    const request = route.request();
    if (request.postDataJSON()?.changes?.["text.size"] !== 23 || ready) return route.fallback();
    const reply = await row.w.s.ask(new URL(request.url()).pathname, {
      method: request.method(), headers: request.headers(), body: request.postData(),
    });
    const body = await reply.text();
    ready = reply.ok;
    await gate;
    await route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body });
  });
  return { release, ready: () => ready };
}

for (const width of [390, 1280]) describe(`look rows at ${width}px`, () => {
  for (const action of ["Bold", "23 + Enter", "keep typing during the plan"] as const) {
    it(`${action} paints before blur and survives Save and reopen`, async () => {
      const p = await editor(w.s, width);
      try {
        const row = new Row(w, "text", {
          task: "canvas", name: action, slug: "text", parts: ["text"], keepToastPosition: true,
          run: async () => {},
          prepare(_, body) {
            const text = body.content_json.components[1];
            delete text.look;
            text.props.role = "body";
            (text.props.dyn ??= {}).text_look = { size_px: 18, weight: "regular" };
          },
        }, await setup(w, "text"), p);
        const bold = action === "Bold", typing = action === "keep typing during the plan";
        const key = bold ? "text.weight" : "text.size";
        const property = bold ? "fontWeight" : "fontSize";
        const field = area(p).locator(`[data-look-key="${key}"] ${bold ? "select" : 'input[type="number"]'}`)
          .filter({ visible: true }).first();
        const focused = () => field.evaluate((e: any) => e === e.ownerDocument.activeElement);
        const value = () => p.evaluate(() => (globalThis as any).canvasValue());
        async function painted(wanted: string, phase: string, timeout = 3000) {
          // setup-dyn-lanes lengthens expect.poll on CI. Use the page clock for this deadline.
          const actual = await p.evaluate(async ({ wanted, timeout }) => {
            const win = globalThis as any;
            const end = win.performance.now() + timeout;
            let last;
            do {
              last = win.canvasValue() ?? last;
              if (last === wanted) break;
              await new Promise(resolve => win.requestAnimationFrame(resolve));
            } while (win.performance.now() < end);
            return last;
          }, { wanted, timeout });
          expect(actual, `${phase}: canvas ${property} was ${actual}, wanted ${wanted} within ${timeout}ms`).toBe(wanted);
        }
        async function open() {
          await selectPart(p, "part-text", row.f.q);
          await show(p, "Style");
          await unfoldAll(p);
          await settle(p);
          await field.waitFor();
          await watchCanvas(row, property);
        }

        await row.start(false);
        await open();
        await painted(bold ? "400" : "18px", "before editing", 10_000);
        const held = typing ? await holdSizeAnswer(row) : undefined;
        if (bold) {
          await field.focus();
          await field.selectOption({ label: "Bold" });
        } else {
          await field.fill("23");
          await field.press("Enter");
        }
        if (held) {
          try {
            await expect.poll(held.ready, { timeout: 5000 }).toBe(true);
            expect(await focused()).toBe(true);
            await p.keyboard.press("ControlOrMeta+a");
            await p.keyboard.type("25");
            await p.keyboard.press("ArrowLeft");
            expect(await field.inputValue()).toBe("25");
          } finally {
            held.release();
          }
          // The uncommitted 25 stays in the box while the committed 23 paints.
          await painted("23px", "typing during the answer");
          expect(await focused()).toBe(true);
          expect(await field.inputValue()).toBe("25");
          // Number inputs have no selectionStart. Delete must hit the 5 after the caret.
          await p.keyboard.press("Delete");
          expect(await field.inputValue()).toBe("2");
          await p.keyboard.type("7");
          await p.keyboard.press("Enter");
        }

        const wanted = bold ? "700" : typing ? "27px" : "23px";
        await painted(wanted, "still focused");
        expect(await focused()).toBe(true);
        await field.blur();
        await settle(p);
        expect(await focused()).toBe(false);
        expect(await value()).toBe(wanted);
        const history: string[] = await p.evaluate(() => (globalThis as any).canvasHistory);
        const first = typing ? "23px" : wanted;
        expect(history.slice(history.indexOf(first))).toEqual(typing ? [first, wanted] : [wanted]);
        await row.save(false);

        await p.reload({ waitUntil: "domcontentloaded" });
        await open();
        await painted(wanted, "reopened", 10_000);
        if (bold) expect(await field.locator("option:checked").textContent()).toBe("Bold");
        else expect(await field.inputValue()).toBe(typing ? "27" : "23");
      } finally {
        await p.context().close();
      }
    }, 40_000);
  }
});
