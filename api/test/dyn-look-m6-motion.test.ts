import { existsSync } from "node:fs";
import { buildSync } from "esbuild";
import { chromium } from "playwright";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { firstScreenMotionCss, motionThemeCss, motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
import { lookCss } from "../src/public/leadgen/look/css";
import { LOOK_SHAPE, type LookValues } from "../src/public/leadgen/look/shape";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const sheet = (headline: LookValues) => lookCss("#lg-funnel-root", { headline }, { desktopMin: "640px" });
const headline = (question_id: string, motion?: Record<string, unknown>) => ({
  type: "QuestionHeadline", question_id, props: {}, ...(motion && { dyn: { motion } }),
});
const slide = {
  "motion.in.type": "slide", "motion.in.distance": -19, "motion.in.duration_ms": 173,
  "motion.in.delay_ms": 37, "motion.in.curve": [0.2, 0, 0.3, 1],
};
const state = (el: MiniNode) => el.getAttribute("data-lg-motion");
const from = "--lg-dyn-motion-from";
const ms = "--lg-dyn-motion-ms";
const ease = "--lg-dyn-motion-ease";

// The pack l5-look hands each --lg-look-play-* value over as --lg-look-motion-* (RQ-P04-31).
// Mini DOM has no cascade. Supply the declarations drawn by the real writer on each headline.
function declarations(values: LookValues) {
  return Object.fromEntries(Array.from(sheet(values).matchAll(/--lg-look-play-([\w-]+):([^!]+)!important/g),
    match => ["--lg-look-motion-" + match[1]!, match[2]!]));
}

async function open(items: { look?: LookValues; motion?: Record<string, unknown> }[],
  { dropDuration = false, gap }: { dropDuration?: boolean; gap?: number } = {}) {
  const components = items.map((item, i) => headline("part" + i, item.motion));
  const doc = miniDocument(`<html><body><section id="lg-funnel-root" data-lg-index="0">${components.map(part =>
    `<h1 class="lg-headline" data-question-id="${part.question_id}">Title</h1>`).join("")}</section></body></html>`);
  const root = doc.querySelector("section")! as MiniNode & { lgShow(visible: boolean): void };
  const hosts = root.querySelectorAll("h1");
  const looks = items.map(item => declarations(item.look ?? {}));
  const entries = hosts.map((): number[] => []);
  const media = Object.assign(new EventTarget(), { matches: false });
  const theme = motionThemeCssVars({});
  for (const [i, el] of hosts.entries()) {
    const events = new EventTarget();
    events.addEventListener(EVENT_PART_ENTER, () => entries[i]!.push(performance.now()));
    Object.assign(el, {
      dataset: {}, parentElement: root, dispatchEvent: events.dispatchEvent.bind(events),
      addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events),
    });
    Object.assign(el.style, {
      getPropertyValue: (key: string) => el.style[key] ?? "",
      setProperty: (key: string, value: string) => { el.style[key] = value; },
      removeProperty: (key: string) => { delete el.style[key]; },
    });
  }
  const style = (el: MiniNode) => ({
    getPropertyValue(key: string) {
      if (dropDuration && key === "--lg-look-motion-in-duration_ms") return "";
      return looks[hosts.indexOf(el)]?.[key] ?? el.style[key] ?? theme[key] ?? "";
    },
  });
  const browser = {} as { __LG_DYN__: { c(name: string, engine: object): void } };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", style);
  vi.stubGlobal("matchMedia", () => media);
  vi.spyOn(console, "warn").mockImplementation((...args) => { throw new Error(args.join(" ")); });
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/l5/client/pack");
  const section = { components, dyn: gap === undefined ? undefined : { reveal: { reveal: "one_by_one", gap_s: gap } } };
  browser.__LG_DYN__.c("boot", { config: { sections: [section] }, current: () => 0, sectionEl: () => root });
  return { hosts, entries, looks, media, root, value: (i: number, key: string) => style(hosts[i]!).getPropertyValue(key) };
}

describe("l5 stored entrances", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ now: 0 });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("consumes each v1 property independently on the drawn part", async () => {
    const samples: LookValues = { ...slide, "motion.in.type": "fade", "motion.in.curve": "ease-in-out" };
    const names = Object.keys(LOOK_SHAPE.motion.values);
    const page = await open(names.map(name => ({
      motion: { enter: "fade_up" }, look: { ["motion.in." + name]: samples["motion.in." + name]! },
    })));
    vi.advanceTimersByTime(36);
    for (const [i, name] of names.entries()) {
      expect(page.value(i, from), name).toBe(name === "type" ? "none" : name === "distance" ? "translateY(-19px)" : "translateY(16px)");
      expect(page.value(i, ms), name).toBe(name === "duration_ms" ? "173ms" : "400ms");
      expect(page.value(i, ease), name).toBe(name === "curve" ? "ease-in-out" : motionThemeCssVars({})[ease]);
      expect(page.entries[i], name).toEqual(name === "delay_ms" ? [] : [0]);
    }
    vi.advanceTimersByTime(1);
    expect(page.entries[names.indexOf("delay_ms")]).toEqual([37]);
  });

  it("arms a plain part on first entry, times its follower and reads fresh values on return", async () => {
    const page = await open([{ look: slide }, { motion: { enter: "fade", start: "after_prev", delay_s: 0.013 } }]);
    const first = page.hosts[0]!;
    expect(first.hasAttribute("data-lg-motion-armed")).toBe(true);
    vi.advanceTimersByTime(36);
    expect(state(first)).toBe("pending");
    vi.advanceTimersByTime(1);
    expect(state(first)).toBe("in");
    expect(page.value(0, from)).toBe("translateY(-19px)");
    expect(page.value(0, ease)).toBe("cubic-bezier(0.2,0,0.3,1)");
    vi.advanceTimersByTime(172);
    expect(state(first)).toBe("in");
    vi.advanceTimersByTime(1);
    expect(state(first)).toBe("done");
    vi.advanceTimersByTime(13);
    expect(page.entries).toEqual([[37], [223]]);
    page.root.lgShow(false);
    page.looks[0] = declarations({ "motion.in.type": "scale", "motion.in.duration_ms": 61 });
    page.root.lgShow(true);
    vi.advanceTimersByTime(0);
    expect(page.value(0, from)).toBe("scale(.92)");
    expect(page.value(0, ease)).toBe(motionThemeCssVars({})[ease]);
    vi.advanceTimersByTime(74);
    expect(page.entries).toEqual([[37, 223], [223, 297]]);
    page.root.lgShow(false);
    page.looks[0] = {};
    page.root.lgShow(true);
    vi.advanceTimersByTime(400);
    expect(state(first)).toBeNull();
    expect(first.hasAttribute("data-lg-motion-armed")).toBe(false);
    expect(page.entries[0]).toEqual([37, 223]);

    vi.resetModules();
    const sequence = await open([{ look: slide }, { look: { "motion.in.delay_ms": 11 } }], { gap: 0.125 });
    const now = performance.now();
    vi.advanceTimersByTime(346);
    expect(sequence.entries).toEqual([[now + 37], [now + 346]]);
  });

  it("honours zero pixels and milliseconds, explicit none and reduced motion", async () => {
    const motion = { enter: "slide", start: "delay", delay_s: 1 };
    const page = await open([
      { motion, look: { ...slide, "motion.in.delay_ms": 0, "motion.in.distance": 0 } },
      { motion, look: { ...slide, "motion.in.delay_ms": 0, "motion.in.duration_ms": 0 } },
      { motion, look: { ...slide, "motion.in.delay_ms": 0, "motion.in.type": "none" } },
    ]);
    vi.advanceTimersByTime(0);
    expect(page.hosts.map(state)).toEqual(["in", "done", "done"]);
    expect(page.value(0, from)).toBe("translateY(0px)");
    expect(page.value(2, from)).toBe("none");
    expect(page.value(2, "--lg-dyn-motion-from-opacity")).toBe("1");
    page.root.lgShow(false);
    page.media.matches = true;
    page.looks[0] = declarations(slide);
    page.root.lgShow(true);
    vi.advanceTimersByTime(0);
    expect(page.hosts.map(state)).toEqual(["done", "done", "done"]);
    vi.advanceTimersByTime(1500);
    expect(page.entries).toEqual([[0, 0], [0, 0], [0, 0]]);
  });

  it("preserves the unset schedule, the old horizontal slide and unscheduled hosts", async () => {
    const page = await open([
      { motion: { enter: "slide", start: "delay", delay_s: 0.123, loop: "pulse" } },
      { motion: { start: "after_prev" } },
      { look: { "motion.out.duration_ms": 20 } },
    ]);
    vi.advanceTimersByTime(119);
    expect(page.hosts.map(state)).toEqual(["pending", "pending", null]);
    vi.advanceTimersByTime(400);
    expect(page.value(0, from)).toBe("translateX(24px)");
    expect(page.hosts.map(state)).toEqual(["in", "pending", null]);
    vi.advanceTimersByTime(1);
    expect(page.entries).toEqual([[120], [520], []]);
    expect(page.hosts[0]!.getAttribute("data-lg-loop")).toBe("pulse");
    page.root.lgShow(false);
    page.looks[2] = declarations(slide);
    page.root.lgShow(true);
    vi.advanceTimersByTime(520);
    expect(page.entries).toEqual([[120, 640], [520, 1040], [557]]);
  });

  it("detects a planted reader that drops the duration even when the writer supplies it", async () => {
    async function probe(drop: boolean) {
      const page = await open([{ motion: { enter: "fade" }, look: { "motion.in.duration_ms": 113 } }], { dropDuration: drop });
      vi.advanceTimersByTime(112);
      const before = state(page.hosts[0]!);
      vi.advanceTimersByTime(1);
      const result = [before, state(page.hosts[0]!)];
      page.root.lgShow(false);
      return result;
    }
    expect(await probe(false)).toEqual(["in", "done"]);
    vi.resetModules();
    expect(await probe(true)).toEqual(["in", "in"]);
  });
});

it.skipIf(!existsSync(chromium.executablePath()))("Chromium draws the stored keyframes and timing on both visits", async () => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ reducedMotion: "no-preference" });
    await page.clock.install({ time: 1000 });
    await page.clock.pauseAt(2000);
    const components = [headline("title", { enter: "none" })];
    const vars = Object.entries(motionThemeCssVars({})).map(([key, value]) => key + ":" + value).join(";");
    await page.setContent(`<!doctype html><style>:root{${vars}}${motionThemeCss({})}${firstScreenMotionCss(components)}${sheet(slide)}</style>
      <section id="lg-funnel-root" data-lg-index="0"><h1 class="lg-headline" data-question-id="title" data-lg-motion="pending">Title</h1></section>`);
    const bundle = buildSync({
      stdin: { contents: 'import "./src/public/leadgen/dynamic/client/registry";' +
        'import "./src/public/leadgen/dynamic/l5/client/pack-look";import "./src/public/leadgen/dynamic/l5/client/pack";',
        resolveDir: process.cwd() },
      bundle: true, write: false, platform: "browser",
    });
    await page.addScriptTag({ content: bundle.outputFiles[0]!.text });
    await page.evaluate(`window.__LG_DYN__.c("boot", {config:{sections:[{components:${JSON.stringify(components)}}]},
      current:()=>0,sectionEl:()=>document.querySelector("section")})`);
    for (const repeat of [false, true]) {
      if (repeat) await page.evaluate('const root = document.querySelector("section"); root.lgShow(false); root.lgShow(true)');
      await page.clock.runFor(36);
      expect(await page.evaluate('getComputedStyle(document.querySelector("h1")).opacity')).toBe("0");
      await page.clock.runFor(1);
      expect(await page.evaluate(`(() => {
        const el = document.querySelector("h1"), animation = el.getAnimations()[0];
        animation.pause();
        animation.currentTime = 0;
        const css = getComputedStyle(el);
        return [css.animationName, css.animationDuration, css.animationTimingFunction, new DOMMatrix(css.transform).m42];
      })()`)).toEqual(["lg-dyn-enter", "0.173s", "cubic-bezier(0.2, 0, 0.3, 1)", -19]);
      await page.clock.runFor(173);
      expect(await page.locator("h1").getAttribute("data-lg-motion")).toBe("done");
    }
  } finally { await browser.close(); }
});
