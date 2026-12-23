// P05 W01, beside dyn-look-p05-refile: the behaviour and content rows that test cannot draw, because their control writes
// another record than the part (47 rows in the full run of 23 December). The question is the same: is the row filed right?
//   1. "Use this look for every part of this kind" and its reset own no value: each value they write or take away belongs to
//      another control of the part.
//   2. "Card around it" only puts the part into a new card part, or takes that card away.
//   3. Which messages, marks and buttons show, and for how long, changes no style of the toast; the eye on the password and
//      the button's place on the screen store nothing but themselves.
// The other three have their proof in older tests: screen-settings/look/show-as in dyn-l7-show-as (what it stores), the disclosure text
// in leadgen-disclosure-popup, Generate (theme-frame/logos/images/btns-6) in fbc-8b-18-bind-frame.
// part-headline "side by side" is a look that is still filed as behaviour; it is one of the 18 guarded rows of the refile test.
// The values are the old editor's own saves (P05_STATE/oldside-*.json), never the map's.
import { afterAll, describe, expect, it, vi } from "vitest";
import "../src/admin/leadgen/inspector/engine"; // first: its spec files and their list import each other
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { FUNNEL_DEFAULT_TARGETS } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { toastStyle } from "../src/public/leadgen/dynamic/r6-p11/toast-model";
import { MAP_ROWS, type MapRow } from "../src/public/leadgen/look/map/index";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { captures, part, put, valuesOf, type Write } from "./helpers/dyn-look-p05-draw";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const CAPTURED = captures(), filed = MAP_ROWS.filter(r => r.kind === "behaviour" || r.kind === "content");
const BUTTON = /\/look-for-the-whole-funnel$/, CARD = /\/card-around-it$/, ROW = "part-headline/style/more-placement/side-by-side-with-the-next-part";
const saves = (control: string): [string, Write[]][] => Object.entries(CAPTURED[control] ?? {});

/** Every path that another control of the part writes: its row's own paths, and what the old editor saved for it. */
function owned(entry: string): Set<string> {
  const out = new Set<string>();
  for (const r of MAP_ROWS.filter(row => row.entry === entry && !BUTTON.test(row.control))) {
    const b = r.binding;
    for (const p of [b.path, ...(b.owns ?? []), ...Object.values(b.typePaths ?? {}), ...(b.valueMap ?? []).map(v => v.path)]) if (p) out.add(p);
    for (const [, writes] of saves(r.control)) for (const w of writes) out.add(w.path);
  }
  return out;
}
/** What a press writes that no other control owns. A funnel default counts as the part's setting it is copied from. */
function orphans(entry: string, writes: Write[], own = owned(entry)): string[] {
  const from = new Map((FUNNEL_DEFAULT_TARGETS[entry] ?? []).map(t => [t.path as string, t.from]));
  return writes.flatMap(w => {
    const path = w.owner === "funnel-theme" ? from.get(w.path) ?? w.path : w.owner === "quote-area:part_looks" && w.path.startsWith(`${entry}.`) ? w.path.slice(entry.length + 1) : w.path;
    const inside = [...own].some(p => path === p || path.startsWith(`${p}.`));
    // A reset may take away a whole group whose values other controls own.
    const group = w.value === null && [...own].some(p => p.startsWith(`${path}.`));
    return inside || group ? [] : [`${w.owner} ${path} = ${JSON.stringify(w.value)}`];
  });
}
/** What "Card around it" writes beside one new card part with this part in it. */
function extras(writes: Write[]): string[] {
  const free = (w: Write) => w.owner === "section" && (w.value === null ? w.path === "content.<new part id>"
    : w.path === "content.<new part id>.type" ? w.value === "CardPanel" : w.path === "content.<new part id>.question_id" ? w.value === "<new part id>"
      : w.path === "content.<new part id>.children" && Array.isArray(w.value) && w.value.length === 1);
  return writes.filter(w => !free(w)).map(w => `${w.owner} ${w.path} = ${JSON.stringify(w.value)}`);
}

describe("rows whose control writes another record", () => {
  const buttons = filed.filter(r => BUTTON.test(r.control)), cards = filed.filter(r => CARD.test(r.control));

  it("the capture has them, and there is no other kind of such row", () => {
    expect([...buttons, ...cards].filter(r => !saves(r.control).some(([, w]) => w.length)).map(r => r.control)).toEqual([]);
    // The refile test draws a row of a part only from the part's own record, and no row from the section's (Create account).
    const elsewhere = (r: MapRow) => { const v = valuesOf(r); return typeof v !== "string" && v.some(o => o.writes.some(w => w.owner === "section" || w.owner !== "part" && Object.hasOwn(ADD_PART_TYPES, r.entry))); };
    const left = filed.filter(r => r.entry.startsWith("part-") && elsewhere(r)).map(r => r.control).filter(c => !BUTTON.test(c) && !CARD.test(c));
    expect(left.sort()).toEqual(["part-create-account/style/eye-to-show-the-password", ROW]);
  });

  it.each(buttons.map(r => r.control))("%s owns no value", control => {
    const entry = control.split("/")[0]!, own = owned(entry);
    expect(saves(control).flatMap(([option, writes]) => orphans(entry, writes, own).map(o => `${option}: ${o}`))).toEqual([]);
  });

  it.each(cards.map(r => r.control))("%s only adds or removes a card part", control => {
    expect(saves(control).flatMap(([option, writes]) => extras(writes).map(e => `${option}: ${e}`))).toEqual([]);
  });

  it("planted: a value of its own, on a button and on a card, is caught", () => {
    const own = new Set(["props.dyn.input_look.look", "design_overrides.size"]), w = (path: string, value: unknown, owner = "quote-area:part_looks"): Write => ({ owner, path, value }) as Write;
    expect(orphans("part-email", [w("part-email.props.dyn.input_look.look", "line"), w("part-email.design_overrides.size.height", "l"), w("props.dyn.input_look", null, "part")], own)).toEqual([]);
    expect(orphans("part-email", [w("part-email.props.dyn.glow", 3), w("props.dyn.input_look", "x", "part")], own)).toHaveLength(2);
    expect(orphans("part-button", [w("button_defaults.fill", "outline", "funnel-theme"), w("button_defaults.glow", 1, "funnel-theme")], new Set(["props.dyn.button_look.look"]))).toEqual(["funnel-theme button_defaults.glow = 1"]);
    expect(extras([w("content.<new part id>.type", "CardPanel", "section"), w("content.<new part id>.children", ["q"], "section")])).toEqual([]);
    expect(extras([w("content.<new part id>.props.radius", "lg", "section")])).toHaveLength(1);
  });
});

describe("rows the refile test cannot draw", () => {
  const TOAST = { look: "solid", corners: "pill", width: "m" } as const;
  it("answer toast, how long it stays: the toast has the same style", () => {
    const values = saves("part-answer-toast/animation/stays-for").map(([, w]) => w);
    expect(values.length).toBeGreaterThan(1);
    for (const writes of values) {
      expect(writes.map(w => w.path)).toEqual(["props.dyn.answer_toast.stays_s"]);
      expect(toastStyle({ ...TOAST, stays_s: writes[0]!.value as number }, true)).toBe(toastStyle(TOAST, true));
    }
  });

  it("answer toast, its mark: the toast in the canvas is the same apart from the mark", () => {
    // The mark is drawn only on a toast with a colour or a text size of its own (hasToastAppearance).
    const toast = (icon: string, own: Record<string, unknown>) => {
      const node = part("part-choice", 1);
      put(node, "props.dyn.after_answer", { then: "message_stay", messages: { option_1: { text: "Good" }, option_2: { text: "Fine" } }, icon });
      put(node, "props.dyn.answer_toast", { ...TOAST, ...own });
      const el = miniDocument(withPlainMediaUrls(() => renderSectionComponents([node as never], getFunnelDesign()))).querySelector("[data-r6-toast-preview]")!;
      return { style: el.getAttribute("style"), mark: el.querySelector('[aria-hidden="true"]')?.textContent };
    };
    for (const own of [{ icon_colour: "brand_primary" }, { text_size_px: 18 }]) {
      const [tick, none] = [toast("tick", own), toast("none", own)];
      expect([tick.mark, none.mark]).toEqual(["✓", undefined]);
      // Without a colour of its own the mark brings one: a variable that only the mark reads (TOAST_TICK_STYLE).
      expect(none.style).toBe(tick.style!.replace("icon_colour" in own ? "" : /--lg-dyn-toast-icon:var\(--lg-dyn-role-brand_primary,#1b3a5c\);/, ""));
    }
  });

  it("the eye on the password stores on or off and nothing else", () => {
    expect(Object.fromEntries(saves("part-create-account/style/eye-to-show-the-password"))).toEqual({
      on: [{ owner: "section", path: "dyn.create_account.show_password", value: true }], off: [{ owner: "section", path: "dyn.create_account.show_password", value: false }] });
  });

  it("the button's place on the screen stores where it sticks and nothing else", () => {
    const values = valuesOf(MAP_ROWS.find(r => r.control === "part-button/style/position")!);
    expect(Array.isArray(values) && values.length).toBeGreaterThan(1);
    expect((values as { writes: Write[] }[]).flatMap(v => v.writes).filter(w => !/^props\.dyn\.stick(\.|$)/.test(w.path))).toEqual([]);
  });
});
