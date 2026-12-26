// Order 211: a fill, a border colour and a shadow of its own for a pinned bar, only while it is held at the edge.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { require as requireTypeScript } from "tsx/cjs/api";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LOOK_SCOPE, lookCss, partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { validateLook, type LookValues } from "../src/public/leadgen/look/shape";
import { baseTree } from "./helpers/dyn-look-base";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const BASE = "ef87bf32df80ad115307f9be9d8399637219cb52";
const BP = { desktopMin: "640px", mobileMax: "639px" };
const STUCK = { "state.stuck.fill": "#123456", "state.stuck.border_colour": "#abcdef", "state.stuck.shadow": { x: 0, y: 4, blur: 9, spread: 0, colour: "#000000" } } as LookValues;
type Hooks = { boot(e: object): void; decorateComponent(c: object, el: MiniNode): void; screenEnter(i: number, s: object, root: MiniNode): void; screenLeave(i: number): void };
const load = async (): Promise<Hooks> => {
  vi.resetModules();
  return ((await vi.importActual("../src/public/leadgen/dynamic/l3/client/stick")) as { stickHooks: Hooks }).stickHooks;
};
const rules = (css: string) => css.split("}").filter(Boolean);

beforeEach(() => { ensureDynamicRegistered(); });
afterEach(() => { vi.unstubAllGlobals(); });

describe("the CSS", () => {
  const theme = (role: "pinned_bar" | "progress_row", values: LookValues) => themeLookSheet(LOOK_SCOPE, { saved: { [role]: values } }, BP);
  it.each(["pinned_bar", "progress_row"] as const)("%s: fill, border and shadow stand only under the mark", role => {
    const css = theme(role, STUCK);
    for (const value of ["#123456", "#abcdef", "9px"]) {
      const drawn = rules(css).filter(r => r.includes(value));
      expect(drawn.length, value).toBeGreaterThan(0);
      for (const r of drawn) for (const selector of r.slice(0, r.lastIndexOf("{")).replaceAll(LOOK_SCOPE, "root").split(",")) expect(selector).toContain("[data-lg-stick-now]");
    }
    expect(css).toContain("--lg-look-stuck:1");
  });
  it("the progress row's sizes hold from the start, as before", () => {
    const css = theme("progress_row", { ...STUCK, "state.stuck.above": 7, "state.stuck.min_height": 44 });
    const size = rules(css).find(r => r.includes("margin-top:7px"))!;
    expect(size).toContain("min-height:44px");
    expect(size).not.toContain("data-lg-stick-now");
  });
  it("a value for one width only, and one part's own value, ask for the mark too", () => {
    expect(theme("pinned_bar", { "state.stuck.fill@phone": "#123456" })).toContain("--lg-look-stuck:1");
    const part = partLookSheet(LOOK_SCOPE, [{ type: "Stack", question_id: "q_a", props: { dyn: { stick: { to: "top" } } }, look: { pinned_bar: { "state.stuck.fill": "#123456" } } }] as never, BP);
    expect(part).toContain("--lg-look-stuck:1");
    expect(part).toContain("[data-lg-stick-now]");
  });
  it("the funnel's value wins over the theme's", () => {
    const css = themeLookSheet(LOOK_SCOPE, { saved: { pinned_bar: { "state.stuck.fill": "#111111" } }, funnel: { pinned_bar: { "state.stuck.fill": "#222222" } } }, BP);
    expect(css).toContain("#222222");
    expect(css).not.toContain("#111111");
  });
});

it("without the new setting the sheet is letter for letter the one of the base", async () => {
  const base = requireTypeScript(`${await baseTree(BASE)}/api/src/public/leadgen/look/css.ts`, import.meta.url) as { lookCss: typeof lookCss };
  const plain = { "box.fill": "#ffffff", "box.shadow": { x: 0, y: 1, blur: 2, spread: 0, colour: "#000000" }, "box.pad.top": 9, "box.pad.top@phone": 4, "motion.in.type": "slide", "motion.in.duration_ms": 200 } as LookValues;
  const sizes: LookValues = { ...plain, "state.stuck.above": 5, "state.stuck.min_height": 42, "state.stuck.pad_y@phone": 3 };
  let compared = 0;
  for (const [role, values] of [["pinned_bar", plain], ["progress_row", plain], ["progress_row", sizes], ["button", plain], ["answer_card", { ...plain, "state.picked.fill": "#00ff00" }]] as const) {
    const now = lookCss(LOOK_SCOPE, { [role]: values }, BP);
    // RQ-P04-31 (look/css.ts, roleRules) renamed the motion properties in every sheet.
    const before = base.lookCss(LOOK_SCOPE, { [role]: values }, BP);
    expect(now).toBe(before.replaceAll("--lg-look-motion-in-", "--lg-look-play-in-"));
    expect(now).not.toContain("stick-now");
    expect(now).not.toContain("--lg-look-stuck");
    if (now.includes("padding-top:9px")) compared++; else console.log("NOT DRAWN", role, now.slice(0, 300));
  }
  expect(compared).toBe(5);
}, 60_000);

describe("the panel", () => {
  const keys = (role: "pinned_bar" | "progress_row", scope: "theme" | "part") => lookPanelRole(role, undefined, scope).tabs.find(t => t.group === "state")?.keys.map(k => k.key) ?? [];
  it.each(["theme", "part"] as const)("offers fill, border colour and shadow while pinned, %s", scope => {
    expect(keys("pinned_bar", scope)).toEqual(["state.stuck.fill", "state.stuck.border_colour", "state.stuck.shadow"]);
    expect(keys("progress_row", scope).slice(0, 3)).toEqual(["state.stuck.fill", "state.stuck.border_colour", "state.stuck.shadow"]);
  });
  it("what it offers can be saved, and a wrong value is refused", () => {
    expect(validateLook({ pinned_bar: STUCK, progress_row: STUCK }, "theme")).toEqual([]);
    expect(validateLook({ pinned_bar: { "state.stuck.fill": "url(x)" } }, "theme")).not.toEqual([]);
  });
});

/** Bars at given heights on the page: the native sticky ones stop at the top edge, as the browser does it. */
function page(hooks: Hooks, bars: { to?: "top" | "bottom"; at: number; look?: boolean }[], more: { row?: { at: number; look?: boolean } } = {}) {
  const doc = miniDocument(`<html><head></head><body><main id="lg-funnel-root">${more.row ? '<div class="lg-frame-progress lg-frame-progress--sticky" data-frame-region="progress"></div>' : ""}
    <section>${bars.map(() => '<div class="lg-stack"></div>').join("")}</section></main></body></html>`);
  const root = doc.querySelector("section")!, pins = doc.querySelectorAll(".lg-stack"), row = doc.querySelector(".lg-frame-progress--sticky");
  const on: string[] = [];
  const screen: any = Object.assign(new EventTarget(), { innerHeight: 600, scrollY: 0 });
  const listen = screen.addEventListener.bind(screen);
  screen.addEventListener = (type: string, f: EventListener) => { on.push(type); listen(type, f); };
  for (const el of doc.root.all()) {
    Object.assign(el, { parentElement: el.parentNode, offsetHeight: 50,
      dataset: { get lgStick() { return el.getAttribute("data-lg-stick") ?? ""; }, set lgStick(v: string) { el.setAttribute("data-lg-stick", v); }, get lgStickRoom() { return el.getAttribute("data-lg-stick-room"); } },
      toggleAttribute(key: string, force: boolean) { if (force) el.setAttribute(key, ""); else el.removeAttribute(key); } });
    Object.assign(el.style, { getPropertyPriority: () => "", setProperty(k: string, v: string) { el.style[k] = v; }, removeProperty(k: string) { delete el.style[k]; } });
  }
  const box = (top: number, height: number) => ({ left: 0, right: 320, width: 320, top, height, bottom: top + height });
  Object.assign(root, { getBoundingClientRect: () => box(-screen.scrollY, 3000) });
  pins.forEach((el, i) => Object.assign(el, { getBoundingClientRect: () => el.hasAttribute("data-lg-stick-fixed") ? box(550, 50) : box(Math.max(0, bars[i]!.at - screen.scrollY), 50) }));
  if (row) Object.assign(row, { getBoundingClientRect: () => { const at = more.row!.at - screen.scrollY; return box(row.classList.contains("lg-frame-progress--sticky") ? Math.max(0, at) : at, 40); } });
  vi.stubGlobal("window", screen);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("getComputedStyle", (el: MiniNode) => {
    const i = pins.indexOf(el), look = i >= 0 ? bars[i]!.look : el === row && more.row!.look;
    return { overflow: "visible", overflowX: "visible", overflowY: "visible", paddingTop: "4px", paddingBottom: "4px", bottom: "0px", backgroundImage: "none", backgroundColor: "transparent", transform: "none",
      getPropertyValue: (key: string) => key === "--lg-look-stuck" && look ? "1" : "" };
  });
  vi.stubGlobal("requestAnimationFrame", () => 0);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.stubGlobal("MutationObserver", class { observe() {} disconnect() {} });
  const section = { section_public_id: "s" };
  hooks.boot({ config: { sections: [section] }, current: () => 0 });
  pins.forEach((el, i) => { if (bars[i]!.to) hooks.decorateComponent({ dyn: { stick: { to: bars[i]!.to } } }, el); });
  const enter = () => hooks.screenEnter(0, section, root);
  enter();
  return { doc, pins, row, on, enter, now: (el: MiniNode | null) => el!.hasAttribute("data-lg-stick-now"),
    scroll(y: number) { screen.scrollY = y; screen.dispatchEvent(new Event("scroll")); }, drawn: () => JSON.stringify([doc.root.innerHTML, doc.root.all().map(el => el.style)]) };
}

describe("the mark", () => {
  it("a top bar has it from the moment it is held until it comes loose again, also on a second visit", async () => {
    const hooks = await load(), ui = page(hooks, [{ to: "top", at: 200, look: true }]), pin = ui.pins[0]!;
    for (let visit = 0; visit < 2; visit++) {
      expect(ui.now(pin)).toBe(false);
      ui.scroll(199); expect(ui.now(pin)).toBe(false);
      ui.scroll(200); expect(ui.now(pin)).toBe(true);
      ui.scroll(900); expect(ui.now(pin)).toBe(true);
      ui.scroll(100); expect(ui.now(pin)).toBe(false);
      ui.scroll(900);
      hooks.screenLeave(0);
      expect(ui.now(pin)).toBe(false);
      ui.scroll(0); ui.enter();
    }
  });
  it("a bar that starts at the very top is not held before the page moves", async () => {
    const ui = page(await load(), [{ to: "top", at: 0, look: true }]);
    expect(ui.now(ui.pins[0]!)).toBe(false);
    ui.scroll(1); expect(ui.now(ui.pins[0]!)).toBe(true);
  });
  it("a bottom bar has it all the time, and only the bars with such a look have it", async () => {
    const ui = page(await load(), [{ to: "bottom", at: 900, look: true }, { to: "bottom", at: 950 }, { at: 0, look: true }]);
    expect(ui.pins.map(el => ui.now(el))).toEqual([true, false, false]);
    ui.scroll(500);
    expect(ui.pins.map(el => ui.now(el))).toEqual([true, false, false]);
  });
  it("the progress row has it on a page with no pinned part, and not on a screen that takes its Keep on top away", async () => {
    const ui = page(await load(), [], { row: { at: 60, look: true } });
    expect(ui.now(ui.row)).toBe(false);
    ui.scroll(61); expect(ui.now(ui.row)).toBe(true);
    ui.row!.classList.remove("lg-frame-progress--sticky");
    ui.enter(); expect(ui.now(ui.row)).toBe(false);
    ui.row!.classList.add("lg-frame-progress--sticky");
    ui.enter(); expect(ui.now(ui.row)).toBe(true);
    ui.scroll(0); expect(ui.now(ui.row)).toBe(false);
  });
  it("without the new setting: the drawing, the marks and the listeners of the base, step by step", async () => {
    const base = requireTypeScript(`${await baseTree(BASE)}/api/src/public/leadgen/dynamic/l3/client/stick.ts`, import.meta.url) as { stickHooks: Hooks };
    const run = (hooks: Hooks) => {
      const ui = page(hooks, [{ to: "top", at: 200 }, { to: "bottom", at: 900 }, { to: "bottom", at: 950 }], { row: { at: 60 } }), seen = [ui.drawn()];
      for (const y of [150, 400, 2500, 0]) { ui.scroll(y); seen.push(ui.drawn()); }
      hooks.screenLeave(0); seen.push(ui.drawn());
      ui.enter(); seen.push(ui.drawn());
      hooks.screenLeave(0);
      return { seen, on: ui.on };
    };
    const now = run(await load());
    expect(now).toEqual(run(base.stickHooks));
    expect(now.seen.join("")).not.toContain("stick-now");
    expect(now.seen[0]).toContain("data-lg-stick-fixed");
  }, 60_000);
});
