import { motionThemeCssVars } from "../src/public/leadgen/dynamic/l5/theme-motion";
import { EVENT_PART_ENTER } from "../src/public/leadgen/dynamic/shared/actions";
import { type LookValues } from "../src/public/leadgen/look/shape";
import { miniDocument } from "./helpers/mini-dom";
const sheet = (headline: LookValues) => lookCss("#lg-funnel-root", { headline }, { desktopMin: "640px" });
const headline = (question_id: string, motion?: Record<string, unknown>) => ({
  type: "QuestionHeadline", question_id, props: {}, ...(motion && { dyn: { motion } }),
});
const slide = {
  "motion.in.type": "slide", "motion.in.distance": -19, "motion.in.duration_ms": 173,
  "motion.in.delay_ms": 37, "motion.in.curve": [0.2, 0, 0.3, 1],
};
const from = "--lg-dyn-motion-from";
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
  const root = doc.querySelector("section")! as import("./helpers/mini-dom").MiniNode & { lgShow(visible: boolean): void };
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
  const style = (el: import("./helpers/mini-dom").MiniNode) => ({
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

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { rowsFor, rowsForRole } from "../src/public/leadgen/look/map";
import { effectiveLook, lookSources, exclusivePartners } from "../src/public/leadgen/look/project";
import { lookKeyOffered, validateLook } from "../src/public/leadgen/look/shape";

const progress = rowsFor("theme-progress");
const steps = ["step-look", "segment-gap", "segment-corners", "step-labels"];
const progressMap = steps.map(id => progress.find(r => r.control === "theme-progress/style/" + id));

describe("piece 1", () => {
  it("T482.1-16 P06:HO-102 maps all four progress controls at G2", () => {
    for (const [i, row] of progressMap.entries()) {
      const why = "G2 " + steps[i] + " expected an active look mapping, saw " + (row?.why || row?.kind || "missing");
      expect.soft(row?.kind, why).toBe("look");
      expect.soft(row?.why, why).toBe("");
      expect.soft(row?.look.length ?? 0, why).toBeGreaterThan(0);
      for (const key of row?.look ?? []) expect.soft(lookKeyOffered(row!.role, key), why + " " + key).toBe(true);
    }
  });

  it("T482.1-17 P06:CP-A05 registers segmented progress geometry alongside chart drawing", () => {
    for (const role of ["chart_drawing", "progress_row"] as const) {
      expect.soft(lookKeyOffered(role, "place.variant"), role + " must offer place.variant").toBe(true);
      expect.soft(rowsForRole(role).some(r => r.kind === "look" && r.look.some(k => k === "place.variant")),
        role + " needs a mapped variant").toBe(true);
    }
    const geometry = progressMap.slice(0, 3);
    expect.soft(geometry.map(row => row?.role)).toEqual(["progress_row", "progress_row", "progress_row"]);
    expect.soft(geometry[0]?.look).toContain("place.variant");
    expect.soft(new Set(geometry.flatMap(r => r?.look ?? [])).size, "mode, gap and corners need independent values").toBeGreaterThanOrEqual(3);
  });

  it("T482.1-14 P02:ST-173 maps both Fit choices to the picture's image", () => {
    const rows = rowsFor("part-picture");
    const fit = rows.find(r => r.control.endsWith("/style/fit"));
    expect.soft(fit).toMatchObject({ role: "picture", kind: "look", look: ["box.fit"], why: "" });
    for (const [option, stored] of [["Fill the box", "cover"], ["Whole picture", "contain"]] as const) {
      expect.soft(fit?.binding.valueMap).toContainEqual({ option, stored });
      const node = { type: "ImageBlock", props: { logoMediaId: "sunrise.png", image_fit: stored } };
      const picture = effectiveLook("picture", { rows, old: { part: { node } } });
      expect.soft(picture["box.fit"], option + " → box.fit").toBe(stored);
      const css = partLookSheet("", [{ ...node, look: { picture } }], getFunnelDesign().breakpoints);
      expect.soft(css.split("}").some(rule => rule.includes(".lg-image-block-img") &&
        rule.includes("object-fit:" + stored + "!important")), option + " must reach image").toBe(true);
    }
  });

  it("T482.1-15 P06:ST-214 registers brand logos and maps the strip switch both ways", () => {
    const rows = rowsFor("theme-frame");
    expect.soft(declareElements("frame").some(e => e.role === "brand_strip")).toBe(true);
    expect.soft(rows.find(r => r.control.endsWith("/show-the-brand-logos-strip")))
      .toMatchObject({ kind: "look", role: "brand_strip", look: ["box.visible"] });
    for (const enabled of [false, true]) {
      const frame = { brand_logos: { enabled } };
      expect.soft(effectiveLook("brand_strip", { rows, old: { funnel: { frame } } })["box.visible"],
        "stored brand_logos.enabled " + enabled).toBe(enabled);
    }
  });

  it("T482.1-19 P05:CP-E74 joins answer media, tick, list and both slider parts", () => {
    for (const role of ["answer_picture", "answer_tick"] as const) {
      for (const part of ["part-choice", "part-picture-answers"]) {
        expect.soft(declareElements(part).some(e => e.role === role), part + " " + role).toBe(true);
      }
    }
    expect.soft(lookKeyOffered("answer_picture", "box.fit")).toBe(true);
    for (const [role, part, control] of [
      ["answer_list", "part-choice", "gap-between-answers"],
      ["slider_fill", "part-slider", "filled-part-of-the-track"],
      ["slider_handle", "part-slider", "handle-and-icon-colour"],
    ] as const) {
      const row = rowsFor(part).find(r => r.role === role && r.control === part + "/style/" + control);
      expect.soft(declareElements(part).some(e => e.role === role), part + " " + role).toBe(true);
      expect.soft(row?.kind, control + " → " + role).toBe("look");
      expect.soft(row?.look.length ?? 0, control + " has a target").toBeGreaterThan(0);
      for (const key of row?.look ?? []) expect.soft(lookKeyOffered(role, key), role + "." + key).toBe(true);
    }
  });

  it("T482.1-22 P01:P01-REG-B1C-SHADOW excludes step against each number across all levels and old fields", () => {
    const numbers = { "box.shadow.x": 2, "box.shadow.y": 3, "box.shadow.blur": 8,
      "box.shadow.spread": 1, "box.shadow.colour": "#123456" };
    expect.soft(validateLook({ headline: numbers }, "part"), "independent shadow settings coexist").toEqual([]);
    for (const [a, x, b, y] of [
      ...Object.entries(numbers).map(([key, value]) => ["box.shadow.step", "md", key, value] as const),
      ["text.size", 23, "text.scale", 1.25], ["size.height", "82px", "size.min_height", 34],
    ] as const) {
      const conflict = { headline: { [a]: x, [b]: y } };
      expect.soft(validateLook(conflict, "part").length, a + " excludes " + b).toBeGreaterThan(0);
      for (const [key, value, other, losing] of [[a, x, b, y], [b, y, a, x]] as const) {
        const why = key + " overrides " + other;
        const winner = { headline: { [key]: value } }, lower = { headline: { [other]: losing } };
        expect.soft(exclusivePartners(key), why).toContain(other);
        expect.soft(mergeThemeLooks(lower, winner), why).toEqual(winner);
        for (const [from, src] of [
          ["funnel", { savedTheme: lower, funnelTheme: winner, rows: [] }],
          ["part", { savedTheme: lower, funnelTheme: lower, node: winner, rows: [] }],
        ] as const) {
          expect.soft(effectiveLook("headline", src), from + " " + why).toEqual(winner.headline);
          expect.soft(lookSources("headline", src), from + " " + why).toEqual({ [key]: { from } });
        }
        // Feed liftOldFields through its public entry, using the same scalar reader for each member.
        const row = rowsFor("part-defaults").find(r => r.kind === "look" && r.binding.kind === "scalar")!;
        const reader = { ...row, role: "headline", look: [key], look_kind: "value",
          binding: { kind: "scalar", owner: "funnel-theme", path: "legacy", valueMap: [] }, options: {} } as typeof row;
        const lifted = funnelLooksWithOldFields(undefined, lower, { legacy: value }, {}, [reader]);
        expect.soft(lifted?.headline?.[key], "lift old " + why).toBe(value);
      }
    }
  });
});

import { declareElements, partLookSheet, lookCss } from "../src/public/leadgen/look";
import { mergeThemeLooks } from "../src/public/leadgen/look/css";
import { funnelLooksWithOldFields } from "../src/public/leadgen/look/precedence";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { motionPlayed } from "../src/public/leadgen/look/motion-played";

describe("piece 2", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.useFakeTimers({ now: 0 });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });
  it("T482.1-18 P04:ST-048 plays the stored sideways entrance on the part", async () => {
    const direction = motionPlayed("headline", "motion.in.direction", false);
    const look = direction ? { ...slide, "motion.in.direction": "left" } : { ...slide, "motion.in.type": "slide_side" };
    expect.soft(validateLook({ headline: look }, "part"), "offered sideways entrance must store").toEqual([]);
    const page = await open([{ look: JSON.parse(JSON.stringify(look)) }, { look: slide }]);
    vi.advanceTimersByTime(37);
    expect(page.value(0, from), "sideways entrance should translate 19px horizontally").toMatch(/translateX\(-?19px\)/);
    expect(page.value(1, from)).toBe("translateY(-19px)");
  });
});
