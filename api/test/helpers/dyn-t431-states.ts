import { readFileSync } from "node:fs";
import type { Locator, Page } from "playwright";
import { isDeepStrictEqual } from "node:util";
import { makePart, parts } from "./dyn-look-check7-inputs";
import type { Obj } from "./dyn-look-editor-page";
import { settle } from "./dyn-t239-pieces";

export const names = [
  "", "P06:NT-05", "P04:ST-147", "P04:ST-151", "P04:OM-10", "P04:ST-153", "P05:OM2-05", "fault:B165", "P04:OM-16"
];
export const row = (n: number, how: string, width: number) => `T431.1-${n} ${names[n]} ${how} ${width}`;
export const mark = "state.picked.tick", paint = "#123456", painted = "rgb(18, 52, 86)";
export const invert = { "state.pressed.filter": "invert", "state.pressed.time_ms": 300 };
export const openFill = { "state.open.fill": paint };
export const selected = { [mark]: "show" };
export const samples: [number, string, Obj][] = [
  [1, "answer_tick", selected], [7, "unit_switch", selected], [6, "answer_card", selected],
  [2, "pinned_bar", { "state.stuck.fill": paint }], [3, "group_box", openFill], [3, "input", openFill],
  [4, "answer_picture", invert], [5, "answer_card", { "state.picked.effect": "pop" }],
  [8, "answer_card", { "state.wrong.fill": paint }],
];
export const line = (error: unknown) => String(error).replace(/\s+/g, " ").slice(0, 240);
export function check(action: string, saw: unknown, want: unknown) {
  if (!isDeepStrictEqual(saw, want))
    throw new Error(`${action} saw ${line(JSON.stringify(saw))}, expected ${line(JSON.stringify(want))}`);
}
export async function gather(tests: Record<string, () => Promise<void>>) {
  const issues: string[] = [];
  for (const [action, run] of Object.entries(tests)) {
    try { await run(); } catch (e) { issues.push(action + " " + line(e)); }
  }
  if (issues.length) throw new Error(issues.join(" | "));
}

// T336's all-parts record supplies the images and the two real foldout children.
// Drop old motion, sizing and colours so they cannot stand in for the saved state.
const records = JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8"));
export function sample(id: string, look?: Obj): Obj {
  const entry = "part-" + id;
  const node: Obj = structuredClone(records.screens.find((s: Obj) => s.entry === entry).section.content_json.components[1]);
  delete node.layout;
  delete node.design_overrides;
  const dyn = node.props.dyn;
  if (id === "foldout") node.props = { dyn: { show_as: { mode: "collapsible" } } };
  if (id === "dropdown") node.props = {};
  if (id === "picture-answers") node.props = { selected_marker: "wash" };
  if (id === "tick-box") node.props = { dyn: { tick_box: { ...dyn.tick_box, must_tick: false } } };
  if (id === "number") {
    const unit = makePart(entry, 431);
    parts[entry]!(unit);
    node.props = unit.props;
  }
  if (look) node.look = look;
  return node;
}
export async function fill(p: Page, selector: string) {
  await settle(p);
  return p.locator(selector).first().evaluate((el: any) => el.ownerDocument.defaultView.getComputedStyle(el).backgroundColor);
}

// X56 reads the painted glyph. A checked attribute, browser-native mark, hidden
// label or a motion-only flash does not count as the stored tick.
export async function glyph(target: Locator) {
  return target.evaluate((el: any) => {
    const win = el.ownerDocument.defaultView;
    const root = el.matches("[data-l2-tick]") ? el.parentElement : el;
    return [root, ...root.querySelectorAll("*")].some((node: any) => {
      if (!node.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
      return ["", "::after", "::before"].some(pseudo => {
        const s = win.getComputedStyle(node, pseudo || null);
        const words = pseudo ? s.content : [...node.childNodes].filter((n: any) => n.nodeType === 3).map((n:any) => n.textContent).join("");
        return /[✓✔]/.test(words) && s.display !== "none" && s.visibility === "visible" && +s.opacity > 0 &&
          s.fontSize !== "0px" && !s.color.endsWith(", 0)");
      });
    });
  });
}
