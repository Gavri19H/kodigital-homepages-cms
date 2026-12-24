// C1 · Tick box: the box size is the look "text.size" of answer_tick. The colour of linked words keeps its own save (S0-0053): a
// link look stored for a funnel or theme reaches the legal line only, and must not recolour a consent text. Parts go through the product's own save and renderer. States: plan repo C, plans/C1-answers-questions.md.
import { describe, expect, it } from "vitest";
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { binaryCss } from "../src/public/leadgen/dynamic/r6-p02/binary-css";
import { lookCss } from "../src/public/leadgen/look/css";
import { roleById } from "../src/public/leadgen/look/roles";
import { effectiveLook } from "../src/public/leadgen/look/project";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import "../src/public/leadgen/serve";

const { rows, faults } = generate(true);
const own = rows.filter(r => r.entry === "part-tick-box");
const LINKS = { links: [{ phrase: "terms", action: { kind: "link", url: "https://example.com/terms" } }] };
const box = (binary?: Record<string, unknown>, tick: Record<string, unknown> = {}) => ({ type: "TwoButtonYesNo", question_id: "q_1", internal_field: "agree", answer_type: "boolean",
  props: { yesLabel: "I accept the terms", noLabel: "No", dyn: { tick_box: { must_tick: true, ...tick }, ...(binary && { binary_look: binary }) } } });
const press = (part: unknown, control: string, value: unknown) => {
  const plan = planLookSave({ scope: "part", targetId: "s", rows, control: { id: `part-tick-box/style/${control}`, value },
    current: { section: { content_json: { components: [part] } }, nodePath: [0] } } as never);
  return JSON.parse(JSON.stringify((lookSaveRequests(plan)[0]!.body as any).content_json.components[0]));
};
const seen = (role: string, part: unknown, theme?: object, funnel?: object) => effectiveLook(role, { rows: own, ...(theme && { savedTheme: { [role]: theme } }),
  ...(funnel && { funnelTheme: { [role]: funnel } }), node: (part as { look?: object }).look, old: { part: { node: part } } } as never);
const css = (role: string, values: object) => lookCss(".x", { [role]: values } as never, { mobileMax: "480px", desktopMin: "640px" } as never, { partScope: ".x" });
const on = (sheet: string, selector: string) => [...sheet.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(m => m[1]!.includes(selector)).map(m => m[2]!.replaceAll("!important", "")).join(";");
const TICK = "[data-l2-tick]";
const CASES = [
  ["box-size", "tick_size", "s", "answer_tick", { "text.size": 16 }, TICK, "font-size:16px"],
  ["box-size", "tick_size", "m", "answer_tick", { "text.size": 20 }, TICK, "font-size:20px"],
  ["box-size", "tick_size", "l", "answer_tick", { "text.size": 24 }, TICK, "font-size:24px"],
] as const;

it("the generator takes the rules", () => expect(faults).toEqual([]));

describe.each(CASES)("%s: %s = %s", (control, field, stored, role, values, selector, drawn) => {
  const other = { link_role: "accent" }, key = "text.size", far = { [key]: 40 };
  it("means the same look value, alone", () => expect(seen(role, box({ [field]: stored }))).toEqual(values));
  it("is drawn on the same element as the old setting", () => {
    expect(on(css(role, values), selector)).toContain(drawn);
    expect(binaryCss).toContain(`[data-binary-tick_size=${stored}] ${selector}{${drawn}}`);
  });
  it.each([["box", {}], ["switch", { look: "switch" }]])("saved alone, the part is still a tick box: %s", (_, tick) => {
    const saved = press(box({ [field]: stored }, tick), control, stored);
    expect(saved.look).toEqual({ [role]: values });
    expect(saved.props.dyn).toEqual({ tick_box: { must_tick: true, ...tick } });
    expect(validateSectionContent({ components: [saved] } as never).errors).toEqual([]);
    expect(renderComponent(saved as never, getFunnelDesign())).not.toContain("data-binary-" + field);
  });
  it("its neighbour in the same group stays, and so do the linked words", () => {
    const part = box({ [field]: stored, ...other });
    Object.assign(part.props.dyn, { linked_words: LINKS });
    const saved = press(part, control, stored);
    expect(saved.look).toEqual({ [role]: values });
    expect(saved.props.dyn).toEqual({ tick_box: { must_tick: true }, binary_look: other, linked_words: LINKS });
  });
  it("cleared again, nothing is left of it", () => {
    const saved = press(press(box({ [field]: stored }), control, stored), control, null);
    expect(saved).toEqual(box());
  });
  it("the part's old value over the theme's and the funnel's look; the part's look over its old value", () => {
    expect(seen(role, box({ [field]: stored }), far, far)).toEqual(values);
    expect(seen(role, box(), far)).toEqual(far);
    expect(seen(role, { ...box({ [field]: stored }), look: { [role]: far } })).toEqual(far);
  });
  it("a phone-only value leaves the computer alone", () => {
    const sheet = css(role, { [`${key}@phone`]: values[key] });
    expect(sheet.split("@container")[0]).not.toContain(drawn);
    expect(sheet).toContain(drawn);
  });
});

it("a link look of the funnel or theme leaves the linked words of a consent text as they are", () => {
  const sheet = lookCss(".y", { link: { "text.colour": "accent", "text.decoration": "none" } } as never, { mobileMax: "480px", desktopMin: "640px" } as never);
  const selectors = [...sheet.matchAll(/([^{}]+)\{/g)].map(m => m[1]!.trim()).filter(x => !x.startsWith("@"));
  expect(selectors.length).toBeGreaterThan(0);
  for (const selector of selectors.flatMap(x => x.split(/,(?![^(]*\))/))) expect(selector).toContain("div.lg-legal");
  const part = box({ link_role: "error" });
  expect(seen("link", part, { "text.colour": "accent" })).toEqual({ "text.colour": "accent" }); // the look exists, no element of this part takes it
  expect(roleById("link")!.elements.map(e => e.part)).not.toContain("part-tick-box");
  expect(own.find(r => r.control === "part-tick-box/style/linked-words-colour")!.kind).toBe("");
  expect(renderComponent(part as never, getFunnelDesign())).toContain("--lg-binary-link:");
});
