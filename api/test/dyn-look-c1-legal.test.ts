// C1 · Legal line: the colour and underline of its links are look values of the role "link". The parts here go through the
// product's own save and are drawn by the product's own renderer, so a save that costs the note its links is seen.
import { describe, expect, it } from "vitest";
import { generate } from "../scripts/dyn-look/map-gen/generate";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import "../src/public/leadgen/serve";
import { lookCss } from "../src/public/leadgen/look/css";
import { lookSaveRequests, planLookSave } from "../src/public/leadgen/look/save";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";

const { rows, faults } = generate(true);
const RICH = 'Read our <a href="https://example.com/terms">terms</a> first.';
const note = (legal: Record<string, unknown> | undefined, html = RICH) => ({ type: "LegalNote", question_id: "q_1",
  props: { html, dyn: legal ? { legal } : {} } });
const press = (part: unknown, control: string, value: unknown) => {
  const plan = planLookSave({ scope: "part", targetId: "s", rows, control: { id: `part-legal/style/${control}`, value },
    current: { section: { content_json: { components: [part] } }, nodePath: [0] } } as never);
  return (lookSaveRequests(plan)[0]!.body as any).content_json.components[0];
};
const page = (part: unknown) => renderComponent(part as never, getFunnelDesign());
const editor = (part: unknown) => withPlainMediaUrls(() => page(part));

it("the generator takes the rules", () => expect(faults).toEqual([]));

describe.each([
  ["links", "brand_primary", { link_colour: "accent" }, { "text.colour": "brand_primary" }],
  ["link-colour", "success", { link_colour: "accent" }, { "text.colour": "success" }],
  ["link-decoration", "none", { decoration: "none" }, { "text.decoration": "none" }],
])("%s", (control, value, before, look) => {
  it("is stored as the look of the links and leaves no old setting", () => {
    const saved = press(note(before), control, value);
    expect(saved.look).toEqual({ link: look });
    expect(saved.props.dyn).toEqual({});
  });
  it.each([["page", page], ["editor", editor]])("saved and loaded again, the link is still a link: %s", (_, draw) => {
    const saved = JSON.parse(JSON.stringify(press(note(before), control, value)));
    expect(draw(note(before))).toContain('<a href="https://example.com/terms"');
    expect(draw(saved)).toContain('<a href="https://example.com/terms"');
    expect(draw(saved)).not.toContain("&lt;a");
  });
  it("is drawn on all three kinds of link", () => {
    const css = lookCss(".x", { link: look } as never, { phone: 767, desktop: 1024 } as never, { partScope: ".x" });
    for (const selector of ["div.lg-legal a", "div.lg-legal .lg-legal-link", "div.lg-legal [data-l2-link]"]) expect(css).toContain(selector);
  });
  it("pressed on a note without any legal setting, and cleared again: as before", () => {
    const saved = press(note(undefined), control, value);
    expect(page(saved)).toContain('<a href="https://example.com/terms"');
    const cleared = press(saved, control, null);
    expect(cleared.look).toBeUndefined();
    expect(page(cleared)).toBe(page(note(undefined)));
  });
});

it("a colour and no underline together: one press leaves the other, in either order", () => {
  const both = note({ link_colour: "accent", decoration: "none" });
  const colour = press(both, "link-colour", "success");
  expect(colour.props.dyn.legal).toEqual({ decoration: "none" });
  const twice = press(colour, "link-decoration", "none");
  expect(twice.look).toEqual({ link: { "text.colour": "success", "text.decoration": "none" } });
  expect(press(press(both, "link-decoration", "none"), "link-colour", "success").look).toEqual(twice.look);
});

it("the linked phrases of a plain note stay stored and stay marked in the editor", () => {
  const links = [{ label: "terms", to: "site_page", page: "terms" }];
  const before = note({ link_colour: "accent", links }, "See terms now");
  const saved = press(before, "link-colour", "success");
  expect(saved.props.dyn.legal).toEqual({ links });
  const mark = '<span class="lg-legal-link" data-lg-legal-preview>terms</span>';
  expect(editor(before)).toContain(mark);
  expect(editor(saved)).toContain(mark);
});

it("links without a line keep the outline a keyboard user sees", () => {
  const outline = ":focus-visible{outline:2px solid currentColor";
  const saved = press(note({ decoration: "none" }), "link-decoration", "none");
  for (const part of [note({ decoration: "none" }), saved]) {
    expect(page(part)).toContain(outline);
    expect(page(part)).toContain('data-legal-decoration="none"');
  }
});

// A look that also places the part is scoped on its wrapper (presets.ts scopeOnSlot): another way through withServerAttrs.
describe.each([
  ["no dyn at all", { type: "LegalNote", question_id: "q_1", props: { html: RICH } }],
  ["an empty dyn", note(undefined)],
])("with a placement look beside it, %s", (_, bare) => {
  it.each([["placed first", ["slot", "link"]], ["placed after", ["link", "slot"]]] as const)("%s: the link is a link", (_, order) => {
    const looks = { slot: { "place.above": 20 }, link: { "text.decoration": "none" } };
    const part = { ...bare, look: Object.fromEntries(order.map(role => [role, looks[role]])) };
    for (const draw of [page, editor]) {
      expect(draw(part)).toContain('<a href="https://example.com/terms"');
      expect(draw(part)).toContain('data-legal-decoration="none"');
    }
  });
  it("saved through the control", () => {
    const saved = press({ ...bare, look: { slot: { "place.above": 20 } } }, "link-colour", "accent");
    expect(saved.look).toEqual({ slot: { "place.above": 20 }, link: { "text.colour": "accent" } });
    expect(page(saved)).toContain('<a href="https://example.com/terms"');
  });
});

it("a note without legal settings and without a look is drawn as today", () => {
  expect(page(note(undefined))).toContain("&lt;a");
  expect(page({ ...note(undefined), look: { legal_text: { "text.size": 12 } } })).toContain("&lt;a");
});
