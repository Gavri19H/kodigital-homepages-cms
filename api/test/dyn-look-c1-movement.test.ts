// C1 · Movement: every movement the panel offers is seen to move on the visitor page, at 390 and 1280. What is measured is where the part
// stands on screen, frame after frame, never the stored value or the style that carries it (lesson L10).
import type { Page } from "playwright";
import { afterAll, describe, expect, it, vi } from "vitest";
import { motionChoices, motionPlayed } from "../src/public/leadgen/look/motion-played";
import { closePages, onPage, part, ROOT, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { lookCss } from "../src/public/leadgen/look/css";
import { isSectionVisible } from "../src/public/leadgen/runtime/dependencies";
import { effectiveThemeDyn, dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import "../src/public/leadgen/dynamic";
import { lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
type Frame = { at: number; x: number; y: number; w: number; h: number; opacity: number; turn: number; shown: number; text: string };
const TIMEOUT = 240_000;
afterAll(closePages);

const node = (entry: string, id: string, role: string, look: Obj, props: Obj = {}): Obj => {
  const n = part(entry, 1);
  return { ...n, question_id: id, props: { ...n.props, ...props }, look: { [role]: look } };
};
/** Samples the part on every frame. `again`: leaves its screen and comes back first, so an entrance is seen from its first frame. */
async function frames(page: Page, id: string, ms: number, again = false): Promise<Frame[]> {
  return page.evaluate(async ([root, ms, again]) => {
    const w = globalThis as any, el = w.document.querySelector(root), out: any[] = [];
    const wait = (n: number) => new Promise(done => w.setTimeout(done, n));
    if (again) {
      const e = w.p05Engine, at = e.config.sections.findIndex((_: unknown, i: number) => e.sectionEl(i)?.contains(el));
      e.goTo(at === 0 ? 1 : at - 1);
      await wait(1500);
      e.goTo(at);
    }
    const start = w.performance.now();
    await new Promise<void>(done => {
      const take = () => {
        const r = el.getBoundingClientRect(), css = w.getComputedStyle(el), at = w.performance.now() - start;
        const cut = /inset\(([^)]*)\)/.exec(css.clipPath)?.[1]?.split(" ").map(parseFloat) ?? [0], right = cut[1] ?? cut[0]!, left = cut[3] ?? right;
        out.push({ at, x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, opacity: +css.opacity,
          turn: css.rotate === "none" ? 0 : parseFloat(css.rotate), shown: 100 - right - left, text: el.textContent });
        if (at < ms) w.requestAnimationFrame(take); else done();
      };
      take();
    });
    return out;
  }, [ROOT(id), ms, again] as const);
}
const span = (list: Frame[], key: "x" | "y" | "w" | "h" | "opacity" | "turn" | "shown") => Math.max(...list.map(f => f[key])) - Math.min(...list.map(f => f[key]));
const still = (list: Frame[]) => Math.max(span(list, "x"), span(list, "y"), span(list, "w"), span(list, "h"), span(list, "turn")) < 0.6;
/** The entrance's first frame. Before it the part waits for its turn, unseen, where it will stand in the end. */
const begun = (list: Frame[]) => {
  const end = list.at(-1)!, i = list.findIndex(f => f.w > 0 && (f.opacity > 0 || Math.abs(f.x - end.x) + Math.abs(f.y - end.y) + Math.abs(f.w - end.w) > 0.5));
  return list[i]!;
};
const page = (id: string, parts: Obj[], width: (typeof WIDTHS)[number], run: (page: Page) => Promise<void>, theme?: Obj) =>
  onPage([`[data-question-id="${id}"]`], lookFixture({ parts, ...theme && { theme } } as never), width, run);

const LOOPS = ["pulse", "shine", "float", "zoom", "wiggle", "marquee"];
const moves: Record<string, (list: Frame[], first: Frame) => void> = {
  pulse: list => expect(Math.max(span(list, "w"), span(list, "opacity") * 100)).toBeGreaterThan(1),
  float: list => expect(span(list, "y")).toBeGreaterThan(2),
  zoom: list => {
    const small = Math.min(...list.map(f => f.w)), large = Math.max(...list.map(f => f.w));
    expect(large / small).toBeGreaterThan(1.05);
    expect(span(list, "x")).toBeLessThan(1); // round its middle
    expect(span(list, "y")).toBeLessThan(1);
  },
  wiggle: list => { expect(Math.max(...list.map(f => f.turn))).toBeGreaterThan(2); expect(Math.min(...list.map(f => f.turn))).toBeLessThan(-2); },
  marquee: list => {
    const width = list[0]!.w;
    expect(span(list, "x")).toBeGreaterThan(width); // right through its own box
    const back = list.filter((f, i) => i > 0 && f.x - list[i - 1]!.x > width / 2).length;
    expect(back).toBeGreaterThan(0); // and starts again
    expect(Math.min(...list.map(f => f.shown))).toBeLessThan(20);
  },
};

describe.each(WIDTHS)("at %i", width => {
  it.each(LOOPS.filter(l => l !== "shine"))("%s moves, and still moves after 10 seconds", async effect => {
    const [entry, role, props] = effect === "marquee" ? ["part-headline", "headline", { text: "Save today on your cover" }] as const : ["part-button", "button", {}] as const;
    await page("q_move", [node(entry, "q_move", role, { "motion.loop.effect": effect, "motion.loop.duration_ms": 1000 }, props)], width, async p => {
      const early = await frames(p, "q_move", 2500);
      moves[effect]!(early, early[0]!);
      await p.waitForTimeout(8_000);
      const late = await frames(p, "q_move", 2500);
      moves[effect]!(late, early[0]!);
      expect(await p.evaluate(() => { const w = globalThis as any; return w.document.documentElement.scrollWidth - w.innerWidth; })).toBeLessThanOrEqual(0);
    });
  }, TIMEOUT);

  it("shine passes over the button", async () => {
    await page("q_move", [node("part-button", "q_move", "button", { "motion.loop.effect": "shine", "motion.loop.duration_ms": 1000 })], width, async p => {
      const places = await p.evaluate(async root => {
        const w = globalThis as any, el = w.document.querySelector(root), seen = new Set<string>();
        for (let i = 0; i < 60; i++) { const css = w.getComputedStyle(el, "::after"); seen.add(css.transform + css.translate + css.backgroundPosition + css.left); await new Promise(done => w.requestAnimationFrame(done)); }
        return seen.size;
      }, ROOT("q_move"));
      expect(places).toBeGreaterThan(10);
    });
  }, TIMEOUT);

  it("a group with a loop and a headline in it: the group moves, the headline has no movement of its own", async () => {
    const inner = { type: "QuestionHeadline", question_id: "q_inner", props: { text: "Inside" } };
    const group = { type: "Stack", question_id: "q_move", props: {}, children: [inner], look: { group_box: { "motion.loop.effect": "wiggle", "motion.loop.duration_ms": 1000 } } };
    await page("q_move", [group], width, async p => {
      moves.wiggle!(await frames(p, "q_move", 1500), {} as Frame);
      expect(span(await frames(p, "q_inner", 1500), "turn")).toBe(0);
    });
  }, TIMEOUT);

  it("once: ends where it began", async () => {
    await page("q_move", [node("part-button", "q_move", "button", { "motion.loop.effect": "wiggle", "motion.loop.duration_ms": 1000, "motion.loop.repeat": "once" })], width, async p => {
      const list = await frames(p, "q_move", 4000, true);
      expect(span(list, "turn")).toBeGreaterThan(2);
      const end = list.filter(f => f.at > 3000);
      expect(still(end)).toBe(true);
      expect(end[0]!.turn).toBe(0);
    });
  }, TIMEOUT);

  it.each(["pointerdown", "keydown"])("until touch: moves until the first %s on it", async how => {
    await page("q_move", [node("part-button", "q_move", "button", { "motion.loop.effect": "zoom", "motion.loop.duration_ms": 1000, "motion.loop.repeat": "until_touch" })], width, async p => {
      moves.zoom!(await frames(p, "q_move", 2000), {} as Frame);
      await p.dispatchEvent("body", how);
      moves.zoom!(await frames(p, "q_move", 2000), {} as Frame); // elsewhere on the page changes nothing
      await p.dispatchEvent(ROOT("q_move"), how);
      await p.waitForTimeout(100);
      expect(still(await frames(p, "q_move", 2000))).toBe(true);
    });
  }, TIMEOUT);

  const from: Record<string, (first: Frame, end: Frame) => void> = {
    fade: (a, z) => { expect(Math.abs(a.y - z.y) + Math.abs(a.x - z.x)).toBeLessThan(1); expect(a.opacity).toBeLessThan(0.4); },
    fade_up: (a, z) => { expect(a.y - z.y).toBeGreaterThan(4); expect(a.opacity).toBeLessThan(0.4); },
    fade_down: (a, z) => { expect(z.y - a.y).toBeGreaterThan(4); expect(a.opacity).toBeLessThan(0.4); },
    // As a look of a part Slide comes from below (motion.ts entryLook); the old part setting of that name comes from the side.
    slide: (a, z) => { expect(a.y - z.y).toBeGreaterThan(4); expect(Math.abs(a.x - z.x)).toBeLessThan(1); },
    pop: (a, z) => expect(a.w / z.w).toBeLessThan(0.97),
    scale: (a, z) => expect(a.w / z.w).toBeLessThan(0.97),
    grow: (a, z) => expect(a.w / z.w).toBeLessThan(0.8),
    none: (a, z) => { expect(Math.abs(a.y - z.y) + Math.abs(a.x - z.x) + Math.abs(a.w - z.w)).toBeLessThan(1); expect(a.opacity).toBe(1); },
  };
  it.each(motionChoices("button", "motion.in.type", ["none", "fade", "slide", "scale", "fade_up", "fade_down", "pop", "grow", "words"]))("entrance %s", async type => {
    await page("q_move", [node("part-button", "q_move", "button", { "motion.in.type": type, "motion.in.duration_ms": 900 })], width, async p => {
      const list = await frames(p, "q_move", 2500, true), first = begun(list);
      from[type]!(first, list.at(-1)!);
      if (type !== "none") {
        const end = list.find(f => f.at > first.at + 100 && Math.abs(f.opacity - 1) < 0.001 && Math.abs(f.w - list.at(-1)!.w) < 0.1 && Math.abs(f.y - list.at(-1)!.y) < 0.1 && Math.abs(f.x - list.at(-1)!.x) < 0.1)!;
        expect(end.at - first.at).toBeGreaterThan(400);
        expect(end.at - first.at).toBeLessThan(1200);
      }
    });
  }, TIMEOUT);

  it.each([{ "motion.loop.duration_ms": 3000, "motion.loop.repeat": "until_touch" }, { "motion.loop.effect": "none" }])("a loop's time and end, or None, leave the part as it was: there from the first frame, still", async look => {
    await page("q_move", [node("part-button", "q_move", "button", look)], width, async p => {
      expect(await p.evaluate(root => (globalThis as any).document.querySelector(root).hasAttribute("data-lg-motion"), ROOT("q_move"))).toBe(false);
    }, { looks: { headline: { "text.size": 20 } } });
  }, TIMEOUT);

  it("a nudge stays while the marquee runs", async () => {
    const look = { "motion.loop.effect": "marquee", "motion.loop.duration_ms": 1000 }, at = async (slot: Obj) => {
      let y = 0;
      const part = node("part-headline", "q_move", "headline", look, { text: "Save today" });
      await page("q_move", [{ ...part, look: { ...part.look, ...slot } }], width, async p => { y = (await frames(p, "q_move", 300))[0]!.y; });
      return y;
    };
    expect(await at({ headline: { ...look, "place.offset_y": 20 } }) - await at({})).toBeCloseTo(width === 390 ? 0 : 20, 0); // fine-tune is for computers
  }, TIMEOUT);

  it("the theme's own speed and entrance play on a part that follows the theme", async () => {
    const plain = { ...node("part-button", "q_move", "button", {}, { dyn: { motion: { start: "after_prev" } } }), look: undefined };
    await page("q_move", [plain], width, async p => {
      const list = await frames(p, "q_move", 3000, true), first = begun(list), end = list.at(-1)!;
      expect(first.w / end.w).toBeLessThan(0.97);
      const there = list.find(f => f.at > first.at + 100 && Math.abs(f.w - end.w) < 0.1)!;
      expect(there.at - first.at).toBeGreaterThan(800);
    }, { looks: { page: { "motion.in.type": "pop", "motion.in.duration_ms": 1500 } } });
  }, TIMEOUT);

  it("a part without any movement stays without one under a theme that has them", async () => {
    const plain = { ...node("part-button", "q_move", "button", {}), look: undefined };
    await page("q_move", [plain], width, async p => {
      expect(await p.evaluate(root => (globalThis as any).document.querySelector(root).hasAttribute("data-lg-motion"), ROOT("q_move"))).toBe(false);
    }, { looks: { page: { "motion.in.type": "pop", "motion.in.duration_ms": 1500 } } });
  }, TIMEOUT);

  it("count-up time 5 seconds: the last number stands within 0.05 seconds of it", async () => {
    const headline = { type: "QuestionHeadline", question_id: "q_move", props: { text: "Save 500 today", dyn: { count_up: {} } }, look: { headline: { "motion.count.from": 9, "motion.count.duration_ms": 5000 } } };
    await page("q_move", [headline], width, async p => {
      const list = await frames(p, "q_move", 7000, true), last = list.at(-1)!.text, first = list.find(f => /\b9\b/.test(f.text))!;
      expect(last).toContain("500");
      const begun = list.filter(f => f.text === first.text).at(-1)!.at, ended = list.find(f => f.at > begun && f.text === last)!.at;
      expect(ended - begun).toBeLessThan(5_050);
      expect(ended - begun).toBeGreaterThan(4_700);
    });
  }, TIMEOUT);
});

it("planted: with the loops' own style gone the measure sees nothing move", async () => {
  await page("q_move", [node("part-button", "q_move", "button", { "motion.loop.effect": "zoom", "motion.loop.duration_ms": 1000 })], 1280, async p => {
    await p.evaluate(() => (globalThis as any).document.getElementById("lg-dyn-look-loops").remove());
    expect(still(await frames(p, "q_move", 2000))).toBe(true);
    await expect(async () => moves.zoom!(await frames(p, "q_move", 1000), {} as Frame)).rejects.toThrow();
  });
}, TIMEOUT);

describe("which level and which page plays", () => {
  const css = (record: Obj | null, funnelLooks?: Obj, funnelDyn?: Obj) => dynThemeCss(record as never, resolveTokens(getFunnelDesign()).roles, funnelDyn as never, funnelLooks as never);
  const saved = { id: "t", name: "T", dyn: {}, looks: { page: { "motion.in.type": "slide", "motion.in.duration_ms": 700 } } };
  it("the theme's speed and entrance reach the player", () => { expect(css(saved)).toContain("--lg-dyn-motion-ms:700ms"); expect(css(saved)).toContain("--lg-dyn-motion-from:translateX(24px)"); });
  it("the funnel's own win, with a saved theme and without one", () => {
    const own = { page: { "motion.in.type": "pop", "motion.in.duration_ms": 1500 } };
    for (const record of [saved, null]) { expect(css(record, own)).toContain("--lg-dyn-motion-ms:1500ms"); expect(css(record, own)).toContain("--lg-dyn-motion-from:scale(.92)"); }
  });
  it("without such a look the theme's settings are the very same object", () => { const dyn = { shape: {} }; expect(effectiveThemeDyn({ dyn, looks: { headline: { "text.size": 20 } } } as never)).toBe(dyn); });
  const packs = (look: Obj | undefined, dyn?: Obj) => packsFor({ sections: [{ components: [{ type: "QuestionHeadline", question_id: "q", props: { text: "A" }, ...look && { look } }] }] } as never, dyn, undefined, true).first;
  it("a page whose only movement is a look loads the player, and no other page does", () => {
    expect(packs(undefined)).not.toContain("l5");
    expect(packs({ headline: { "text.size": 20 } })).not.toContain("l5");
    expect(packs({ headline: { "motion.loop.effect": "zoom" } })).toContain("l5");
    expect(packs(undefined, effectiveThemeDyn(null, undefined, { headline: { "motion.loop.effect": "zoom" } } as never))).toContain("l5");
  });
});

it("a group is named to the player when it has a movement of its own, and only then", () => {
  const named = (look?: Obj) => projectSectionComponents([{ type: "Stack", question_id: "g", props: {}, children: [{ type: "QuestionHeadline", question_id: "h", props: { text: "A" } }], ...look && { look } }] as never).map(c => c.question_id);
  expect(named()).toEqual(["h"]);
  expect(named({ group_box: { "box.pad_x": 4 } })).toEqual(["h"]);
  expect(named({ group_box: { "motion.loop.effect": "zoom" } })).toEqual(["g", "h"]);
  expect(motionPlayed("group_box", "motion.loop.effect", false, "theme")).toBe(false);
});

it("a screen with nothing to show is skipped, also with a moving group around its parts", () => {
  const rule = { when: [{ field: "a", op: "equals", value: "yes" }] };
  const parts = (look?: Obj) => projectSectionComponents([{ type: "Stack", question_id: "g", props: {}, ...look && { look },
    children: [{ type: "QuestionHeadline", question_id: "h", props: { text: "A" }, conditional: rule }] }] as never);
  const listed = parts({ group_box: { "motion.loop.effect": "zoom" } });
  expect(listed[0]!.moves_only).toBe(true);
  vi.stubGlobal("__LG_DYN__", true);
  try {
    for (const a of ["yes", "no"]) expect(isSectionVisible({ components: listed } as never, { a })).toBe(isSectionVisible({ components: parts() } as never, { a }));
    expect(isSectionVisible({ components: listed } as never, { a: "no" })).toBe(false);
  } finally { vi.unstubAllGlobals(); }
});

it("a loop's repeat and time stay with the loop: not the button's glow, not a pinned bar's arrival", () => {
  const css = lookCss(".r", { button: { "motion.loop.repeat": "forever" } } as never, { mobileMax: "480px", desktopMin: "640px" } as never);
  expect(css).toContain("animation-iteration-count:infinite,1!important");
  expect(css).toContain(":not([data-lg-loop=shine],[data-lg-stick-motion],[data-lg-stick-arriving])");
});

it("a part inside another part's drawing is offered no movement: nothing plays it", () => {
  for (const role of ["big_number", "answer_card", "review_card", "slider", "field_label"] as const) for (const key of ["motion.in.type", "motion.loop.effect", "motion.count.from"])
    expect(motionPlayed(role, key, false), `${role} ${key}`).toBe(false);
});
