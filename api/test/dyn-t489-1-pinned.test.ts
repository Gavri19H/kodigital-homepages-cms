import { phoneProgress } from "../src/public/leadgen/dynamic/l6/client/progress-slot";
import { lookCss } from "../src/public/leadgen/look/css";
import { toastStyle, layoutToastRow } from "../src/public/leadgen/dynamic/r6-p11/toast-model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openStage, put, type Obj, type Stage } from "./helpers/dyn-t317-table";
import { canvas } from "./helpers/dyn-t317-pieces";
import { openEditor, phone, world } from "./helpers/dyn-t226-page";
import { editor, tab, visitor, type Frame, type Page } from "./helpers/t41-stage";
import { Row, setup } from "./helpers/dyn-t309-table";
import { expose, pick } from "./helpers/dyn-t334-page";
import { settle } from "./helpers/dyn-t247-pieces";

const pin = '[data-lg-pin="bottom"][data-lg-pin-fade]:visible';
const prose = "This sentence needs room for every word, including the last one. ";
const near = (a: number, b: number, label: string) =>
  expect.soft(Math.abs(a - b), label + " (" + a + " vs " + b + ")").toBeLessThanOrEqual(1);

async function measure(view: Page | Frame) {
  return view.locator(pin).first().evaluate((button: any) => {
    const box = button.getBoundingClientRect();
    const footer = button.closest("[data-lg-pin-footer]");
    let parent = (footer || button).parentElement;
    if (!footer && parent.matches(".lg-el,.lg-continue-slot")) parent = parent.parentElement;
    const rect = parent.getBoundingClientRect();
    const css = button.ownerDocument.defaultView.getComputedStyle(parent);
    const start = rect.left + parent.clientLeft;
    const fade = footer && button.ownerDocument.defaultView.getComputedStyle(footer, "::before");
    return {
      left: box.left - start - parseFloat(css.paddingLeft),
      right: start + parent.clientWidth - parseFloat(css.paddingRight) - box.right,
      width: box.width, footer: footer?.getBoundingClientRect().width,
      fade: fade && fade.content !== "none" ? parseFloat(fade.width) : 0,
    };
  });
}

for (const width of [390, 1280]) describe(String(width), () => {
  let stage: Stage;
  beforeAll(async () => {
    stage = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
  }, 90000);
  afterAll(async () => { await stage?.close(); }, 30000);

  async function draw(start: Obj, words: string[], look: Obj | undefined,
    check: (page: Page, frame: Frame) => Promise<void>, select = false, inset = true) {
    const f = await put(stage, { start, words });
    if (look) {
      const path = "/sections/" + f.section;
      const { content_json } = await stage.send("GET", path);
      const button = content_json.components.at(-1);
      button.props = { label: "Next", dyn: { stick: { to: "bottom" },
        button_look: { fade: true, bottom_px: 16, ...(inset ? { inset_px: 20, max_width_px: 448 } : {}) } } };
      if (Object.keys(look).length) button.look = { pinned_bar: look };
      await stage.send("PATCH", path, { content_json });
    }
    const p = await openEditor(stage, { edit: f.edit } as never, width);
    try {
      if (select) {
        await p.locator('[data-outline-qid="p_go"] [data-outline-row]').first().evaluate((e: any) => e.click());
        await settle(p);
      }
      await canvas(p, width === 390 ? "Phone" : "Desktop");
      const frame = (await (await p.locator(phone).elementHandle())!.contentFrame())!;
      const v = await visitor(stage, f.slug, width, { still: true });
      try {
        for (const view of [v, frame]) await view.evaluate("document.fonts.ready.then(()=>true)");
        await check(v, frame);
      } finally { await v.context().close(); }
    } finally { await p.context().close(); }
  }

  it("T489 browser 16 resting width without inset or cap " + width, async () => {
    await draw({ type: "CardPanel", props: {} }, [prose.repeat(45)], {}, async (v, frame) => {
      near((await measure(frame)).width, (await measure(v)).width, "resting width");
    }, false, false);
  }, 90000);

  it("T489.1 line 1 stuck sides fill the remaining space and a cap stays centred " + width, async () => {
    const rest = new Map<string, Awaited<ReturnType<typeof measure>>>();
    for (const look of [{}, { "state.stuck.left": 40 }, { "state.stuck.right": 40 },
      { "state.stuck.left": 40, "state.stuck.right": 40 }, { "state.stuck.max_width": 240 }]) {
      await draw({ type: "CardPanel", props: {} }, [prose.repeat(45)], look, async (v, frame) => {
        for (const [where, view] of [["visitor", v], ["canvas", frame]] as const) {
          const box = await measure(view);
          const label = where + " " + JSON.stringify(look);
          if (!rest.has(where)) {
            rest.set(where, box);
            if (where === "canvas") near(box.width, rest.get("visitor")!.width, label + " row 16 rest");
            if (where === "visitor") {
              near(box.width, width === 390 ? 308 : 448, label);
              near(box.footer!, box.width, label + " footer at rest");
            }
          } else if (look["state.stuck.max_width"]) {
            near(box.width, 240, label);
            near(box.left, box.right, label + " centred");
          } else {
            const base = rest.get(where)!;
            const left = look["state.stuck.left"] ?? base.left;
            const right = look["state.stuck.right"] ?? base.right;
            near(box.left, left, label + " left");
            near(box.right, right, label + " right");
            near(box.width, base.width + base.left + base.right - left - right, label + " width");
          }
        }
      });
    }
  }, 180000);

  it("T489.1 line 1 the fade still covers the row beside a narrow button " + width, async () => {
    for (const look of [{ "state.stuck.max_width": 240 }, { "state.stuck.left": 40, "state.stuck.right": 40 }]) {
      await draw({ type: "CardPanel", props: {} }, [prose.repeat(45)], look, async v => {
        const box = await measure(v);
        near(box.fade, box.left + box.width + box.right, "fade " + JSON.stringify(look));
      });
    }
  }, 90000);

  it("T489.1 line 2 On phones Side by side keeps both parts in the row " + width, async () => {
    await draw({ type: "Stack", props: { direction: "horizontal", first_column_px: 100, gap_px: 24 },
      look: { group_box: { "place.columns@phone": 2 } } }, ["72%", prose.repeat(2)], undefined, async (v, frame) => {
      for (const view of [v, frame]) {
        const row = await view.locator('.lg-stack[style*="--lg-first-column"]:visible').first().evaluate((e: any) => {
          const [group, first, second] = [e, ...e.children].map(node => node.getBoundingClientRect());
          const page = e.ownerDocument.documentElement;
          return { width: group.width, first: first.width, second: second.width, offset: second.left - first.left,
            overflow: page.scrollWidth - page.clientWidth };
        });
        near(row.first, 100, "first column");
        near(row.offset, 124, "second column");
        near(row.second, row.width - 124, "remaining width");
        near(row.overflow, 0, "page overflow");
      }
    });
  }, 60000);

  it("T489.1 line 2 first column fills a stacked group and keeps 100 px beside its neighbour " + width, async () => {
    await draw({ type: "Stack", props: { direction: "horizontal", first_column_px: 100, gap_px: 25 } },
      ["72%", prose], undefined, async (v, frame) => {
        for (const view of [v, frame]) {
          const [group, first, second] = await view.locator('.lg-stack[style*="--lg-first-column"]:visible').first()
            .evaluate((e: any) => [e, e.children[0], e.children[1]].map(node => {
              const { width, left, top, bottom } = node.getBoundingClientRect();
              return { width, left, top, bottom };
            }));
          if (width === 390) {
            near(first!.width, group!.width, "stack width");
            near(first!.width, second!.width, "equal parts");
            expect(second!.top).toBeGreaterThanOrEqual(first!.bottom);
          } else {
            near(first!.width, 100, "first column");
            near(second!.left - first!.left, 125, "second column");
          }
        }
      });
  }, 60000);

  it("T489.1 line 3 question overrides use the panel hint colour and size " + width, async () => {
    const w = await world(["part-answer-toast"]);
    try {
      const f = await setup(w, "answer-toast");
      const p = await editor(w.s, width);
      try {
        const row = new Row(w, "answer-toast", {
          task: "T489", name: "Answer toast", slug: "position", parts: ["answer-toast"], keepToastPosition: true,
          prepare(_, body) {
            body.content_json.components[1].props.dyn.answer_toast = { position: "inline", look: "outline", corners: "square" };
          }, run: async () => {},
        }, f, p);
        await row.start();
        await pick(p, "part-choice", f.q);
        await tab(p, "Content");
        await settle(p);
        for (const key of ["message-look", "corners"]) {
          const control = p.locator(`[data-insp-entry="part-choice"] [data-insp-control$="/${key}"]`).first();
          await expose(p, control);
          const note = control.locator("[data-toast-source]");
          expect(await note.innerText()).toBe(key === "message-look" ? "This question uses Outline." : "This question uses Square.");
          expect(await note.evaluate((e: any) => {
            const s = e.ownerDocument.defaultView.getComputedStyle(e);
            return [s.fontSize, s.color, e.getBoundingClientRect().height > 0];
          })).toEqual(["10.5px", "rgb(138, 147, 163)", true]);
        }
      } finally { await p.context().close(); }
    } finally { await w.close(); }
  }, 90000);

  it("T489.1 line 4 the selected button name paints above the fade " + width, async () => {
    await draw({ type: "CardPanel", props: {} }, ["Aa"], {}, async (_, frame) => {
      const result = await frame.locator("[data-selection-wrap] [data-canvas-name][data-name-visible]").first()
        .evaluate((tag: any) => {
          const doc = tag.ownerDocument, win = doc.defaultView;
          const button = doc.querySelector("[data-lg-pin-fade]");
          const host = button.closest("[data-lg-section]") || button.closest(".lg-preview");
          const fade = win.getComputedStyle(host, "::before");
          const box = tag.getBoundingClientRect();
          return { name: tag.textContent.trim(), height: box.height, top: box.top,
            bottom: box.bottom, screen: win.innerHeight, fade: parseFloat(fade.height),
            layer: Number(win.getComputedStyle(tag.closest("[data-selection-wrap]")).zIndex),
            fadeLayer: Number(fade.zIndex) };
        });
      // The canvas names the action. “Next” is the label on the button itself.
      expect(result.name).toBe("Continue");
      expect(result.height).toBeGreaterThan(0);
      expect(result.top).toBeGreaterThanOrEqual(0);
      expect(result.bottom).toBeLessThanOrEqual(result.screen);
      expect(result.fade).toBeGreaterThan(0);
      expect(result.layer).toBeGreaterThan(result.fadeLayer);
    }, true);
  }, 60000);
});

describe("T489 repair", () => {
  it("10 scrolls capped answers and resolves percentages against natural height", () => {
    for (const height of [90, "50%"]) {
      const sheet = lookCss(".x", { answer_list: { "size.max_height": height } } as never,
        { mobileMax: "480px", desktopMin: "640px" } as never, { partScope: ".x" });
      expect.soft(sheet).toContain("overflow-y:auto");
      if (height === "50%") expect(sheet).toContain("calc-size(max-content, size * 0.5)");
      else expect.soft(sheet).toContain("max-height:90px");
    }
  });

  it("11 the progress pack handles the phone slot", () => {
    let parent = "frame";
    let resize = () => {};
    const phone = { matches: true, addEventListener(_: string, fn: () => void) { resize = fn; } };
    const slot = { prepend(el: unknown) { expect(el).toBe(bar); parent = "slot"; } };
    const bar = { hasAttribute: () => false, before() {}, setAttribute() {} };
    const root = { querySelector: (s: string) => s.endsWith(".lg-frame-slot") ? slot : bar };
    phoneProgress({
      querySelector: () => root,
      createComment: () => ({ after(el: unknown) { expect(el).toBe(bar); parent = "frame"; } }),
      defaultView: { getComputedStyle: () => ({ getPropertyValue: () => "480px" }), matchMedia: () => phone },
    });
    expect(parent).toBe("slot");
    phone.matches = false;
    resize();
    expect(parent).toBe("frame");
    expect(LG_DYN_PACKS["l6-progress"]!.js).toContain("lg-frame--m-progress-in_card");
  });

  it("25 beside layout preserves the authored vertical margins", () => {
    for (const extra of [{ space: "xl" }, { pull_up: "lg" }] as const) {
      const margin = toastStyle({ position: "inline", ...extra } as never).match(/margin-block[^;]*/)?.[0];
      expect(margin).toBeTruthy();
      const part = () => ({ style: { margin: "", display: "", verticalAlign: "", maxWidth: "" } });
      const node = part();
      layoutToastRow(node, part());
      expect(node.style.margin).toBe("");
    }
  });
});
