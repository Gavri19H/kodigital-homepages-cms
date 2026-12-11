import { runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { POPUP_ENDED_EVENT } from "../src/public/leadgen/dynamic/l7/popups-model";
import { dynComponents, packsFor, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, type MiniEvent, type MiniNode } from "./helpers/mini-dom";

const type = "LoadingSteps";
const pack = "loading-steps";
const looks = ["checklist", "bar_under_label", "ring"] as const;
const steps = ["🔍 Check details", "Prepare summary"];
const part = (props: Record<string, unknown>, id = "plan") => ({ type, id, question_id: "loader_" + id, props });
let script: string | undefined;

beforeAll(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  script = (await buildDynamicRuntime()).packs[pack]?.js;
});
beforeEach(() => { vi.useFakeTimers({ now: 0 }); });
afterEach(() => { vi.useRealTimers(); });
afterAll(() => { vi.unstubAllGlobals(); });

function definition() {
  const def = dynComponents().find(component => component.type === type);
  expect(def, "registered LoadingSteps component").toBeDefined();
  return def!;
}

it("adds a neutral tile and requests the pack only for sections that contain LoadingSteps", () => {
  expect(definition().packs).toEqual([pack]);
  const tiles = dynLibraryTiles().filter(tile => tile.defaultType === type);
  expect(tiles).toHaveLength(1);
  expect(tiles[0]).toMatchObject({ label: "Loading steps", lane: pack, svg: expect.stringContaining("<svg") });
  // RULING C-16: a newly added Loading steps part gets the design's Speed "Slows at the end" written at creation.
  expect(tiles[0]!.defaultProps).toStrictEqual({ steps: ["Step one", "Step two"], fill: { curve: "slows_end" } });
  const classic = { components: [{ type: "TextBlock", question_id: "old", props: { text: "Hello" } }] };
  const loading = { components: [toPublicComponent(part({ steps }))] };
  const config = (...sections: object[]) => ({ sections }) as LeadgenPublicConfig;
  expect(usesDynamic(config(classic))).toBe(false);
  expect(packsFor(config(classic))).toEqual({ first: [], later: [] });
  expect(usesDynamic(config(loading))).toBe(true);
  expect(packsFor(config(loading)).first).toContain(pack);
  expect(packsFor(config(classic, loading)).first).not.toContain(pack);
  expect(packsFor(config(classic, loading)).later).toContain(pack);
});

it("validates saved labels and projects exactly the authored settings, including false", () => {
  const maxSteps = Array.from({ length: 8 }, () => "A".repeat(120));
  for (const props of [
    { steps: maxSteps }, { steps: ["Keep my spacing  "] },
    { steps, look: "checklist", bar_ends: "round", pause_for_popup: false },
    { steps, look: "bar_under_label", bar_ends: "square" }, { steps, look: "ring", pause_for_popup: true },
  ]) {
    const node = part(props);
    expect(definition().validate(node)).toEqual([]);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(toPublicComponent(node).props).toStrictEqual(props);
  }
  const motion = { motion: { enter: "fade" } };
  const node = part({ steps, dyn: motion });
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(toPublicComponent(node)).toMatchObject({ props: { steps }, dyn: motion });
  expect(definition().project(node)).toStrictEqual({ props: { steps } });
});

it("rejects missing, non-text, blank, overlong and out-of-count step labels at their paths", () => {
  const def = definition();
  for (const props of [null, false, []]) {
    expect(def.validate({ type, props })).toEqual([expect.objectContaining({ path: "props", message: expect.any(String) })]);
  }
  for (const invalid of [undefined, "One step", [], Array(9).fill("A")]) {
    const issues = def.validate(part(invalid === undefined ? {} : { steps: invalid }));
    expect(issues).toEqual([expect.objectContaining({ path: "props.steps", message: expect.stringMatching(/1.*8/) })]);
  }
  for (const label of [null, 3, "   ", "x".repeat(121)]) {
    expect(def.validate(part({ steps: ["Valid", label] }))).toEqual([
      expect.objectContaining({ path: "props.steps[1]", message: expect.stringMatching(/label|step/i) }),
    ]);
  }
});

it("reports unknown fields and invalid choices and excludes them from the public props", () => {
  const node = part({ steps, note: "private", look: "dots", pause_for_popup: "false", bar_ends: "sharp" });
  const issues = definition().validate(node);
  expect(issues).toHaveLength(4);
  expect(issues).toEqual(expect.arrayContaining([
    expect.objectContaining({ path: "props.look", message: expect.stringMatching(/checklist.*bar under label.*ring/i) }),
    expect.objectContaining({ path: "props.pause_for_popup", message: expect.stringMatching(/pause/i) }),
    expect.objectContaining({ path: "props.bar_ends", message: expect.stringMatching(/round.*square/i) }),
    expect.objectContaining({ path: "props.note", message: expect.stringMatching(/note/i) }),
  ]));
  expect(toPublicComponent(node).props).toStrictEqual({ steps });
  expect(definition().project({ type, props: {} })).toStrictEqual({ props: {} });
});

function server(props: Record<string, unknown>) {
  return miniDocument(renderComponent(part(props), getFunnelDesign()));
}
const bars = (root: MiniNode) => root.querySelectorAll('[role="progressbar"]');
const values = (root: MiniNode) => bars(root).map(el => Number(el.getAttribute("aria-valuenow")));
const statuses = (root: MiniNode) => root.querySelectorAll("[data-lg-step-status]").map(el => el.textContent);

it.each(looks)("serves a labelled, unfilled %s with its own geometry and theme colours", look => {
  const html = definition().renderServer!(part({ steps, look }));
  const doc = miniDocument(html);
  expect(doc.querySelector(`ol[data-lg-loading-steps="${look}"]`)).toBeTruthy();
  expect(bars(doc.root).map(el => el.getAttribute("aria-label"))).toEqual(steps);
  expect(values(doc.root)).toEqual([0, 0]);
  expect(statuses(doc.root)).toEqual(["0%", "0%"]);
  const track = doc.querySelector("[data-lg-step-track]")!;
  const style = track.getAttribute("style");
  if (look === "bar_under_label") {
    expect(style).toContain("border-radius:");
    expect(bars(doc.root)[0]!.children.at(-1)).toBe(track);
  } else if (look === "checklist") {
    expect(style).toContain("border-radius:50%");
    expect(style).toContain("border:");
  } else {
    expect(style).toContain("conic-gradient");
    expect(style).toContain("radial-gradient");
  }
  expect(html).toContain("--lg-dyn-role-success");
  expect(html).toContain("--lg-dyn-role-text_primary");
  expect(track.innerHTML + style).toContain("var(--lg-step-fill,0%)");
});

it("draws an absent look as bars with round ends and honours square ends", () => {
  const track = (props: object) => server({ steps, ...props }).querySelector('[data-lg-loading-steps="bar_under_label"] [data-lg-step-track]');
  expect(track({})).toBeTruthy();
  expect(track({})!.getAttribute("style")).toBe(track({ look: "bar_under_label", bar_ends: "round" })!.getAttribute("style"));
  expect(track({})!.getAttribute("style")).toMatch(/border-radius:[1-9]/);
  expect(track({ bar_ends: "square" })!.getAttribute("style")).toMatch(/border-radius:0(?:;|$)/);
});

it("uses a whole leading emoji as the icon and renders the rest of each label as text", () => {
  const labels = ["👩🏾‍💻 Review <b> & \"confirm\"", "🇯🇵 Prepare", "1️⃣ Ready", "2 plain", "Done 🎉"];
  const doc = server({ steps: labels });
  expect(doc.querySelectorAll("[data-lg-step-icon]").map(el => el.textContent)).toEqual(["👩🏾‍💻", "🇯🇵", "1️⃣"]);
  expect(doc.querySelectorAll("[data-lg-step-label]").map(el => el.textContent))
    .toEqual(['Review <b> & "confirm"', "Prepare", "Ready", "2 plain", "Done 🎉"]);
  expect(bars(doc.root).map(el => el.getAttribute("aria-label"))).toEqual(labels);
  expect(doc.querySelector("b")).toBeNull();
});

type Section = { section_public_id: string };
type Hooks = {
  boot(): void;
  renderComponent(comp: Record<string, unknown>, host: MiniNode): boolean;
  screenEnter(index: number, section: Section, el: MiniNode): void;
  screenLeave(index: number, section: Section): void;
};

// Feed the actual pack the public DTO and the host drawn by the section renderer.
function page() {
  expect(script, "built loading-steps visitor pack").toBeDefined();
  const doc = miniDocument("<html><body></body></html>");
  const events = new EventTarget();
  let hooks!: Hooks;
  const register = vi.fn((_name: string, registered: Hooks) => { hooks = registered; });
  runInNewContext(script!, {
    window: Object.assign(events, { __LG_DYN__: { register } }), document: doc, CustomEvent,
    performance: { now: Date.now }, requestAnimationFrame: (fn: (time: number) => void) => setTimeout(() => fn(Date.now()), 16),
    cancelAnimationFrame: clearTimeout,
  });
  expect(register).toHaveBeenCalledExactlyOnceWith(pack, expect.any(Object));
  hooks.boot();
  const finished: unknown[] = [];
  doc.root.addEventListener(EVENT_VISUAL_FINISHED, event => {
    const { bubbles, detail } = event as MiniEvent & CustomEvent;
    finished.push({ bubbles, detail, host: event.target.getAttribute("data-lg-dyn-id") });
  });
  function screen(id: string) {
    const el = doc.createElement("section");
    el.setAttribute("data-lg-section-id", id);
    doc.body!.appendChild(el);
    const section = { section_public_id: id };
    return {
      add(props: Record<string, unknown>, partId = "plan") {
        const node = part(props, partId);
        const host = miniDocument(renderComponent(node, getFunnelDesign())).querySelector("[data-lg-dyn]")!;
        el.appendChild(host);
        Object.assign(host, { dispatchEvent(event: CustomEvent) {
          return !host.fire(event.type, { detail: event.detail, bubbles: event.bubbles } as Partial<MiniEvent>).defaultPrevented;
        } });
        for (const row of bars(host)) {
          Object.assign(row.style, { setProperty(name: string, value: string) { row.style[name] = value; } });
        }
        expect(hooks.renderComponent(toPublicComponent(node), host)).toBe(true);
        return host;
      },
      enter: () => hooks.screenEnter(0, section, el),
      leave: () => hooks.screenLeave(0, section),
    };
  }
  return { screen, finished, boot: () => hooks.boot(), popup(name: string, popup = "ask") {
    events.dispatchEvent(new CustomEvent(name, { detail: { popup } }));
  } };
}

const finish = (section: string, part = "plan") => ({ bubbles: true, detail: { part, section }, host: part });

it.each(looks)("hydrates the existing %s rows, ticks each after four seconds and finishes once", look => {
  const p = page();
  const screen = p.screen("main");
  const host = screen.add({ steps, look });
  const rows = bars(host);
  vi.advanceTimersByTime(4000);
  expect(values(host)).toEqual([0, 0]);
  screen.enter();
  vi.advanceTimersByTime(1600);
  expect(values(host)).toEqual([40, 0]);
  expect(statuses(host)).toEqual(["40%", "0%"]);
  expect(rows[0]!.style["--lg-step-fill"]).toBe("40%");
  vi.advanceTimersByTime(2400);
  expect(statuses(host)).toEqual(["✓", "0%"]);
  vi.advanceTimersByTime(3984);
  expect(values(host)).toEqual([100, 99]);
  expect(p.finished).toEqual([]);
  vi.advanceTimersByTime(16);
  expect(statuses(host)).toEqual(["✓", "✓"]);
  expect(bars(host)[0]).toBe(rows[0]);
  expect(bars(host)[1]).toBe(rows[1]);
  vi.advanceTimersByTime(8000);
  expect(p.finished).toEqual([finish("main")]);
});

it.each(["popup_closed", POPUP_ENDED_EVENT])("holds at 40 percent and resumes from that point on %s", ended => {
  const p = page();
  const main = p.screen("main");
  const held = main.add({ steps, pause_for_popup: true });
  const running = main.add({ steps }, "unpaused");
  const off = main.add({ steps, pause_for_popup: false }, "off");
  const ask = p.screen("ask");
  const own = ask.add({ steps, pause_for_popup: true }); // the same part id on another screen
  main.enter();
  vi.advanceTimersByTime(1600);
  ask.enter();
  p.popup("popup_shown");
  expect(values(held)).toEqual([40, 0]);
  vi.advanceTimersByTime(4000);
  p.popup("popup_shown");
  vi.advanceTimersByTime(4000);
  expect(statuses(held)).toEqual(["40%", "0%"]);
  expect(bars(held)[0]!.style["--lg-step-fill"]).toBe("40%");
  for (const host of [own, running, off]) expect(statuses(host)).toEqual(["✓", "✓"]);
  expect(p.finished).toEqual([finish("main", "unpaused"), finish("main", "off"), finish("ask")]);
  p.popup(ended);
  p.popup(ended);
  expect(values(held)).toEqual([40, 0]);
  vi.advanceTimersByTime(400);
  expect(values(held)).toEqual([50, 0]);
  vi.advanceTimersByTime(5984);
  expect(values(held)).toEqual([100, 99]);
  expect(p.finished).toHaveLength(3);
  vi.advanceTimersByTime(16);
  expect(p.finished.at(-1)).toEqual(finish("main"));
  expect(p.finished).toHaveLength(4);
});

it("holds a newly entered screen under an open pop-up and cancels work on leave and reboot", () => {
  const p = page();
  const main = p.screen("main");
  const host = main.add({ steps: ["Only"], pause_for_popup: true });
  p.popup("popup_shown");
  main.enter();
  vi.advanceTimersByTime(8000);
  expect(values(host)).toEqual([0]);
  main.leave();
  p.popup("popup_closed");
  vi.advanceTimersByTime(8000);
  expect(p.finished).toEqual([]);
  main.enter();
  vi.advanceTimersByTime(2000);
  expect(values(host)).toEqual([50]);
  main.leave();
  main.enter();
  expect(values(host)).toEqual([0]);
  vi.advanceTimersByTime(4000);
  expect(p.finished).toEqual([finish("main")]);
  main.enter();
  p.boot();
  vi.advanceTimersByTime(8000);
  expect(p.finished).toEqual([finish("main")]);
});

it("lets a second pop-up's own loader run when its screen enters before popup_shown", () => {
  const p = page();
  const main = p.screen("main");
  const background = main.add({ steps, pause_for_popup: true });
  const ask = p.screen("ask");
  const question = ask.add({ steps, pause_for_popup: true });
  const next = p.screen("next");
  const top = next.add({ steps: ["Confirm"], pause_for_popup: true });
  main.enter();
  vi.advanceTimersByTime(1600);
  ask.enter();
  p.popup("popup_shown", "ask");
  vi.advanceTimersByTime(400);
  // The real producer enters the new screen before announcing it (l7/client/popup.ts:277-278).
  next.enter();
  p.popup("popup_shown", "next");
  vi.advanceTimersByTime(4000);
  expect(values(top)).toEqual([100]);
  expect(values(background)).toEqual([40, 0]);
  expect(values(question)).toEqual([10, 0]);
  expect(p.finished).toEqual([finish("next")]);
});
