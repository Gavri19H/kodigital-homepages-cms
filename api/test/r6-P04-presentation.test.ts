import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { packsFor } from "../src/public/leadgen/dynamic/registry";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(() => ensureDynamicRegistered());
afterAll(() => vi.unstubAllGlobals());

// Snapshot-3, Car ZIP section 54 and Zip Code section 10.
const zip: LeadgenComponentNode = { type: "ZIPInputQuestion", question_id: "q_zip", internal_field: "address_zip", required: true, props: { placeholder: "ZIP code" } };
const button: LeadgenComponentNode = { type: "ContinueButton", question_id: "q_mu2ks2u1_ckn0", props: { label: "Get Started " } };
function config(node: LeadgenComponentNode) {
  return { sections: [{ components: projectSectionComponents([node]) }] } as LeadgenPublicConfig;
}
it.each([
  [zip, "field_appearance", "look", "underline", 'data-lg-field-look="underline"'],
  [button, "button_style", "align", "right", "margin-inline-start:auto"],
  [button, "button_style", "shadow", "soft", "box-shadow:"],
] as const)("projects only authored %1.%2 and rejects a bad value on the section save path", (original, group, field, setting, markup) => {
  const node = { ...original, props: { ...original.props, dyn: { [group]: { [field]: setting } } } };
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(config(node).sections[0]!.components[0]!.dyn).toEqual({ [group]: { [field]: setting } });
  expect(renderComponent(node, defaultFunnelDesign)).toContain(markup);
  expect(validateSectionContent({ components: [{ ...node, props: { dyn: { [group]: { [field]: "wrong" } } } }] }).ok).toBe(false);
  expect(config(original).sections[0]!.components[0]!.dyn).toBeUndefined();
  expect(packsFor(config(original)).first).not.toContain("r6-p04");
  if (group === "field_appearance") expect(packsFor(config(node)).first).toContain("r6-p04");
});

it("validates every new field against its supported part and keeps unset settings out of the visitor DTO", () => {
  const group = "field_appearance";
  const car: LeadgenComponentNode = {type:"ImageCardAnswerGrid",question_id:"q_make",internal_field:"car_make",
    props:{choice_source:"vehicle",vehicle_asks:"make",vehicle_featured_makes:[452,467,476,460,472,474,498,483,499,473,478,496,523,441,448,482],vehicle_other_label:"Other make"}};
  const cases = [
    [{...zip,type:"NameFieldsGroup"}, "boxes", "first"],
    [{...zip,type:"NameFieldsGroup"}, "label", "hide"],
    [zip, "icon_colour", "accent"],
    [{...zip,type:"CurrencyInputQuestion"}, "icon", "star"],
    [car,"marker","outline"], [car,"subtitles",true],
    [{...car,type:"DropdownQuestion"},"text_colour","accent"],
  ] as const;
  for (const [original,field,value] of cases) {
    const component = (candidate: unknown) => ({...original, props:{...original.props, dyn:{[group]:{[field]:candidate}}}});
    const section = config(component(value));
    expect(section.sections[0]!.components[0]!.dyn?.[group],field).toMatchObject({[field]:value});
    expect(packsFor(section).first).toContain("r6-p04");
    expect(validateSectionContent({components:[component(111)]}).errors.some(error=>error.code==="invalid_field_appearance"),field).toBe(true);
    expect(config(original).sections[0]!.components[0]!.dyn?.[group]).toBeUndefined();
  }
});

it("projects a curated Amount icon into the script-free Studio canvas next to the authored currency sign", () => {
  const amount: LeadgenComponentNode = {...zip,type:"CurrencyInputQuestion",props:{currency:"CHF",dyn:{field_appearance:{icon:"star",icon_colour:"accent"}}}};
  expect(validateSectionContent({components:[amount]}).ok).toBe(true);
  const canvas=withPlainMediaUrls(()=>renderComponent(amount,defaultFunnelDesign));
  expect(canvas).toContain('class="lg-amount-icon"><svg');
  expect(canvas).toContain("CHF");
  expect(canvas).toContain('data-lg-field-ink="accent"');
  expect(config(amount).sections[0]!.components[0]!.dyn).toMatchObject({field_appearance:{icon:"star",icon_svg:expect.stringContaining("<svg")}});
});

