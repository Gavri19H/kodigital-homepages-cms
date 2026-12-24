// The control-kind registry of the look panel (PLAN-P07 §3.2, WI-39; S0 rows 677 and 705).
//
// lookTabs (../shell.ts) draws each look value through a kind. The panel reaches the browser as source text (embedFn),
// so a kind cannot import anything: its functions read nothing outside themselves, and everything they need is in ctx.
// Each kind file belongs to one plan; this file and `field` stay with the registry desk.
import { embedFn } from "../../embed-fn";
import { align } from "./align";
import { colour } from "./colour";
import { corners } from "./corners";
import { fill } from "./fill";
import { font } from "./font";
import { layout } from "./layout";
import { motion } from "./motion";
import { nudge } from "./nudge";
import { shadow } from "./shadow";
import { show } from "./show";
import { size } from "./size";
import { spacing } from "./spacing";
import { states } from "./states";
import { text } from "./text";
import { units } from "./units";

// Browser elements are typed loosely on purpose, as in shell.ts: the Worker build has no DOM types.
export interface KindCtx {
  /** The box the kind draws into. */
  field: any;
  value: unknown;
  /** Reports the new value; null = back to not set. It redraws the field, so call it on "change", not on "input". */
  onChange(next: unknown): void;
  control: {
    /** unit, min, max, step: of the unit the value is stored in now, else of the first one. */
    key: string; options?: { value: unknown; label: string }[]; unit?: string; min?: number; max?: number; step?: number;
    colourRoles?: string[];
  };
  /** The theme's value, shown in grey while nothing is set here. */
  themeValue: unknown;
  /** Which twin is edited. */
  widthKey: "" | "@desktop";
  scope: "theme" | "part" | "section";
  helpers: KindHelpers;
}

/** Built by lookTabs. The only shared code a kind may use. All but `field` return an element for the kind to place. */
export interface KindHelpers {
  el(tag: string, attrs?: Record<string, string>, text?: string): any;
  numberInput(ctx: KindCtx, o?: { unit?: string }): any;
  select(ctx: KindCtx): any;
  swatch(ctx: KindCtx): any;
  chips(ctx: KindCtx, o: { multi?: boolean }): any;
  /** The row's one desktop switch. A kind that places it moves it; otherwise it stays at the end of the row. */
  desktopToggle(ctx: KindCtx): any;
  /** Draws the built-in control of this value. */
  field(ctx: KindCtx): void;
}

export interface LookKind {
  kind: string;
  label: string;
  render(ctx: KindCtx): void;
  /** The value in plain words; "" = the built-in words. */
  summary(value: unknown): string;
}

export interface StyleHook {
  /** Runs before and after one group's controls are drawn into `el`. */
  beforeGroup(el: any, role: string): void;
  afterGroup(el: any, role: string): void;
}

const kinds = new Map<string, LookKind>();
const hooks: StyleHook[] = [];

// `render(ctx) { … }` turns into source text that is not an expression, so it would break the whole page script.
// The name is unique on purpose: a second top-level `source` makes the bundler renumber names in the preview's script.
function kindFnText(name: string, fn: (...args: any[]) => unknown): string {
  if (!/^(function\b|\(|[\w$]+\s*=>)/.test(fn.toString())) {
    throw new Error(`${name} must be written as "name: function (…) { … }" or an arrow function.`);
  }
  return embedFn(fn);
}

export function registerKind(k: LookKind): void {
  if (kinds.has(k.kind)) throw new Error(`Look kind "${k.kind}" is registered twice.`);
  kinds.set(k.kind, k);
}

/** P08 F2: draws around a group of the look panel. Call it from this file: the Studio's script is built when it loads. */
export function registerStyleHook(h: StyleHook): void {
  hooks.push(h);
}

/** Browser code for lookTabs' `kinds`. The hooks travel in it under "$hooks", so a host passes one value. */
export function kindsSource(): string {
  const rows = [...kinds.values()].map(k => `${JSON.stringify(k.kind)}: { render: ${kindFnText(`${k.kind}.render`, k.render)}, summary: ${kindFnText(`${k.kind}.summary`, k.summary)} }`);
  const around = hooks.map(h => `{ beforeGroup: ${kindFnText("beforeGroup", h.beforeGroup)}, afterGroup: ${kindFnText("afterGroup", h.afterGroup)} }`);
  return `{ ${[...rows, `"$hooks": [${around.join(", ")}]`].join(",\n")} }`;
}

// The default: draws every value that has no kind of its own.
registerKind({ kind: "field", label: "Field", render: function (ctx) { ctx.helpers.field(ctx); }, summary: function () { return ""; } });
[colour, corners, shadow, fill, text, units, size, spacing, layout, nudge, align, show, motion, states, font].forEach(registerKind);
