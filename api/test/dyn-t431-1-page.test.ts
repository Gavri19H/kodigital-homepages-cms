import { afterAll, beforeAll, describe, it } from "vitest";
import type { Page } from "playwright";
import { holds, next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { settle } from "./helpers/dyn-t239-pieces";
import { check, fill, gather, glyph, invert, mark, openFill, paint, painted, row, sample, selected } from "./helpers/dyn-t431-states";

const toggle = "[data-lg-fold-toggle]", body = "[data-lg-fold-body]", bar = '[data-lg-stick="top"]';
const unit = "[data-l2-units] > button", card = ".lg-card[data-lg-choice]", box = "input[data-l2-tick]";
const reset = async (p: Page) => {
  await p.evaluate("window.scrollTo(0,0)");
  await settle(p);
};
for (const [i, width] of WIDTHS.entries()) describe("piece " + (2 + i), () => {
  let both: Both, p: Page;
  beforeAll(async () => { both = await startBoth(); p = both.page; }, 120_000);
  afterAll(async () => { await both?.stop(); });
  async function show(nodes: Obj[], old = false) {
    if (old) await both.stored([...nodes, next()]);
    else await both.show([...nodes, next()]);
    await both.measure("page", width, () => true, null);
  }
  describe("saved answers", () => {
    beforeAll(async () => {
      await show([sample("tick-box", { answer_tick: selected }), sample("number", { unit_switch: selected }),
        sample("picture-answers", { answer_card: selected })]);
    });
    it(row(1, "check and clear", width), async () => {
      const field = p.locator(box).first();
      check("Unchecked box", await glyph(field), false);
      await field.check(); await settle(p);
      check("Check box", await glyph(field), true);
      await field.press("Space"); await settle(p);
      check("Clear by Space", [await field.isChecked(), await glyph(field)], [false, false]);
    });
    it(row(7, "move the mark", width), async () => {
      const buttons = p.locator(unit);
      check("Open number, units", await buttons.count(), 2);
      for (const n of [1, 0]) {
        const picked = buttons.nth(n), other = buttons.nth(1 - n);
        await picked.click(); await settle(p);
        check("Pick unit " + n, [await picked.getAttribute("aria-pressed"), await glyph(picked), await glyph(other)], ["true", true, false]);
      }
    });
    it(row(6, "existing picture label", width), async () => {
      const tiles = p.locator(card);
      await tiles.first().click(); await settle(p);
      check("Pick first picture", [await glyph(tiles.first()), await glyph(tiles.nth(1))], [true, false]);
    });
  });

  describe("open and pinned", () => {
    beforeAll(async () => {
      const pin = holds("Stack", "q_bar", [text("q_in", "Words in the bar")], { dyn: { stick: { to: "top" } } });
      pin.look = { pinned_bar: { "state.stuck.fill": paint } };
      await show([sample("foldout", { group_box: openFill }), sample("dropdown", { input: openFill }),
        text("q_first", "First words"), pin, text("q_words", "Words on the screen. ".repeat(150))]);
    });
    const fold = async () => {
      const head = p.locator(toggle).first();
      if (await head.getAttribute("aria-expanded") === "true") await head.click();
      const before = await fill(p, body);
      await head.click();
      const during = await fill(p, body), visible = await p.locator(body).first().isVisible();
      await head.click();
      check("Click foldout twice", [before === painted, visible, during, await fill(p, body)], [false, true, painted, before]);
    };
    it(row(2, "click and scroll", width), async () => {
      await gather({ fold, pin: async () => {
        await reset(p);
        const rest = await fill(p, bar);
        await p.evaluate("window.scrollTo(0,650)");
        const held = await fill(p, bar), y = (await p.locator(bar).first().boundingBox())?.y;
        await reset(p);
        check("Scroll past bar and back", [rest === painted, held, Math.abs(y ?? 999) < 2, await fill(p, bar)], [false, painted, true, rest]);
      } });
    });
    it(row(3, "foldout and native list", width), async () => {
      await gather({ fold, dropdown: async () => {
        const list = "select[data-lg-input]", input = p.locator(list).first();
        const before = await fill(p, list);
        await input.click();
        const during = await fill(p, list);
        await p.keyboard.press("Escape");
        check("Open dropdown then Escape", [before === painted, during, await fill(p, list)], [false, painted, before]);
      } });
    });
  });

  it(row(4, "tap inverts for 300 ms then clears", width), async () => {
    await show([sample("picture-answers", { answer_picture: invert })]);
    const image = p.locator(card + " .lg-card-img").first();
    await image.scrollIntoViewIfNeeded();
    await image.evaluate((el: any) => {
      el.probe = new Promise(resolve => {
      el.closest("[data-lg-choice]").addEventListener("click", async () => {
      const win = el.ownerDocument.defaultView;
      const seen: number[] = [];
      const read = () => /invert\((?:1(?:\.0+)?|100%)\)/.test(win.getComputedStyle(el).filter);

      const start = win.performance.now();

      do {
        if (read()) seen.push(win.performance.now() - start);
        await new Promise(r => win.requestAnimationFrame(r));
      } while (win.performance.now() - start < 450);
      resolve({ first: seen[0], last: seen.at(-1), end: read() });
      }, { capture: true, once: true });
      });
    });
    const rest = await image.evaluate((el: any) => el.ownerDocument.defaultView.getComputedStyle(el).filter);
    await image.click();
    const frames = await image.evaluate((el: any) => el.probe) as { first?: number; last?: number; end: boolean };
    check("Tap picture, full inversion at start and through 300 ms " + JSON.stringify(frames),
      !rest.includes("invert") && (frames.first ?? Infinity) < 75 && (frames.last ?? 0) >= 240 && (frames.last ?? 999) < 360 && !frames.end, true);
  });

  it(row(5, "one visible effect on entry", width), async () => {
    const effects = ["pop", "glow", "tick", "shake", "pulse", "zoom", "none"];
    const nodes = effects.map((effect, n) => {
      const node = sample("picture-answers", { answer_card: { "state.picked.effect": effect } });
      node.question_id += "_" + n; node.internal_field += "_" + n;
      return node;
    });
    await show(nodes);
    const plays = new Map<string, string>();
    await gather(Object.fromEntries(effects.map((effect, n) => [effect, async () => {
      const target = p.locator('[data-component-type="ImageCardAnswerGrid"]:visible').nth(n).locator(card).first();
      await target.scrollIntoViewIfNeeded();
      await settle(p);
      await target.evaluate((el: any) => {
        el.played = new Promise(resolve => {
        el.addEventListener("click", async () => {
        const w = el.ownerDocument.defaultView, seen = new Set<any>();
        const old = new Set(el.getAnimations({ subtree: true }));

        const start = w.performance.now();
        do {
          for (const a of el.getAnimations({ subtree: true })) {
            if (!old.has(a) && !a.transitionProperty && a.effect?.getKeyframes().length > 1) seen.add(a);
          }
          await new Promise(r => w.requestAnimationFrame(r));
        } while (w.performance.now() - start < 900);
        resolve([...seen].map(a => ({ frames: a.effect.getKeyframes(), repeats: a.effect.getTiming().iterations })));
        }, {capture:true, once:true});
        });
      });
      await target.click();
      const result = await target.evaluate((el: any) => el.played) as { frames: unknown[]; repeats: number }[];
      check("Playback contains animated frames", result.every(a => a.frames.length > 1), true);
      check("Pick with " + effect + ", playback", result.length > 0, effect !== "none");
      check("Hold picked " + effect + ", plays once", result.every(a => a.repeats === 1), true);
      const signature = JSON.stringify(result);
      if (plays.has(signature)) throw new Error("Pick " + effect + " saw " + plays.get(signature) + ", expected distinct keyframes");
      plays.set(signature, effect);
    }])));
  }, 60_000);

  it(row(8, "invalid then corrected", width), async () => {
    const question = sample("picture-answers", { answer_card: { "state.wrong.fill": paint } });
    question.required = true;
    await show([question]);
    const before = await fill(p, card);
    await p.locator("[data-lg-continue]:visible").first().click();
    const invalid = await fill(p, card);
    await p.locator(card).first().click();
    check("Next without required answer, then correct", [before === painted, invalid, await fill(p, card + ":not(.lg-selected)") === painted], [false, painted, false]);
  });

  it(row(1, "older stored checkbox and unit", width), async () => {
    await show([sample("tick-box"), sample("number")], true);
    const field = p.locator(box).first();
    await field.check(); await p.locator(unit).nth(1).click(); await settle(p);
    check("Pick with no stored marks", [await field.isChecked(), await glyph(field), await glyph(p.locator(unit).nth(1))], [true, false, false]);
  });
  it(row(7, "turn the mark off", width), async () => {
    await show([sample("number", { unit_switch: { [mark]: "hide" } })]);
    await p.locator(unit).nth(1).click(); await settle(p);
    check("Hide then pick unit", await glyph(p.locator(unit).nth(1)), false);
  });
});
