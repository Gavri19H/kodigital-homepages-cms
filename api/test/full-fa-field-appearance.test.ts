import { runInNewContext } from "node:vm";
import { build } from "esbuild";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dynOptionGroups, packsFor } from "../src/public/leadgen/dynamic/registry";
import { p03FieldTypes } from "../src/public/leadgen/dynamic/r6-p03/appearance";
import { fieldTypes } from "../src/public/leadgen/dynamic/r6-p04/appearance";
import { miniDocument } from "./helpers/mini-dom";

// FULL-FA: P03 (typed questions) and P04 (field questions) both store props.dyn.field_appearance. Registering two
// groups under one key threw "Duplicate dynamic option group" at startup; they are ONE group, picked by part type.
vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
beforeAll(() => ensureDynamicRegistered());
afterAll(() => vi.unstubAllGlobals());

const phone: LeadgenComponentNode = { type: "PhoneInputQuestion", question_id: "q_phone", internal_field: "phone", required: true, props: { placeholder: "Phone" } };
const address: LeadgenComponentNode = { type: "AddressAutocompleteQuestion", question_id: "q_addr", internal_field: "address", required: true, props: { placeholder: "Address" } };
const withLook = (node: LeadgenComponentNode, look: Record<string, unknown>): LeadgenComponentNode =>
  ({ ...node, props: { ...node.props, dyn: { field_appearance: look } } });
const config = (...nodes: LeadgenComponentNode[]) =>
  ({ sections: [{ components: projectSectionComponents(nodes) }] } as LeadgenPublicConfig);

it("registers ONE field_appearance group covering both slices' part types", () => {
  const groups = dynOptionGroups().filter(group => group.key === "field_appearance");
  expect(groups).toHaveLength(1);
  expect([...groups[0]!.forTypes].sort()).toEqual([...p03FieldTypes, ...fieldTypes].sort());
});

it("validates each part type with its own slice's rules", () => {
  expect(validateSectionContent({ components: [withLook(phone, { look: "label_inside", icon_colour: "accent" })] }).errors).toEqual([]);
  expect(validateSectionContent({ components: [withLook(address, { look: "inside" })] }).errors).toEqual([]);
  // A P04 look on a Phone and a P03 look on an Address are refused.
  expect(validateSectionContent({ components: [withLook(phone, { look: "inside" })] }).ok).toBe(false);
  expect(validateSectionContent({ components: [withLook(address, { look: "label_inside" })] }).ok).toBe(false);
  expect(validateSectionContent({ components: [withLook(phone, { boxes: "first" })] }).ok).toBe(false);
});

it("projects and draws each part with its own slice", () => {
  const p = withLook(phone, { look: "underline" });
  const a = withLook(address, { look: "box" });
  expect(config(p).sections[0]!.components[0]!.dyn).toEqual({ field_appearance: { look: "underline" } });
  expect(config(a).sections[0]!.components[0]!.dyn).toEqual({ field_appearance: { look: "box" } });
  const phoneHtml = renderComponent(p, defaultFunnelDesign);
  expect(phoneHtml).toContain('data-p03-look="underline"');
  expect(phoneHtml).not.toContain("data-lg-field-look");
  const addressHtml = renderComponent(a, defaultFunnelDesign);
  expect(addressHtml).toContain('data-lg-field-look="box"');
  expect(addressHtml).not.toContain("data-p03-look");
});

it("serves each part only its own slice's visitor pack", () => {
  expect(packsFor(config(phone)).first).not.toContain("r6-p03");
  expect(packsFor(config(address)).first).not.toContain("r6-p04");
  const phoneOnly = packsFor(config(withLook(phone, { look: "box" }))).first;
  expect(phoneOnly).toContain("r6-p03");
  expect(phoneOnly).not.toContain("r6-p04");
  const addressOnly = packsFor(config(withLook(address, { look: "box" }))).first;
  expect(addressOnly).toContain("r6-p04");
  expect(addressOnly).not.toContain("r6-p03");
  const both = packsFor(config(withLook(phone, { look: "box" }), withLook(address, { look: "underline" }))).first;
  expect(both).toEqual(expect.arrayContaining(["r6-p03", "r6-p04"]));
});

it("each visitor pack decorates only its own slice's part types", async () => {
  type Hooks = { decorateComponent(part: object, el: ReturnType<ReturnType<typeof miniDocument>["querySelector"]>): void };
  async function pack(name: "r6-p03" | "r6-p04") {
    const document = miniDocument('<html><head></head><body><div id="phone"></div><div id="address"></div></body></html>');
    const exposed: { hooks?: Hooks } = {};
    const bundle = await build({ entryPoints: [`src/public/leadgen/dynamic/${name}/client/pack.ts`], bundle: true, platform: "browser", format: "iife", write: false });
    runInNewContext(bundle.outputFiles[0]!.text, { document, CSS: { escape: (text: string) => text }, window: {
      addEventListener() {}, removeEventListener() {}, __LG_DYN__: { register(_id: string, hooks: Hooks) { exposed.hooks = hooks; } },
    } });
    return { document, hooks: exposed.hooks! };
  }
  const phonePart = { type: "PhoneInputQuestion", dyn: { field_appearance: { look: "underline", icon_colour: "accent" } } };
  const addressPart = { type: "AddressAutocompleteQuestion", dyn: { field_appearance: { look: "underline" } } };
  const p03 = await pack("r6-p03");
  p03.hooks.decorateComponent(phonePart, p03.document.querySelector("#phone")!);
  p03.hooks.decorateComponent(addressPart, p03.document.querySelector("#address")!);
  expect(p03.document.querySelector("#phone")!.getAttribute("data-p03-look")).toBe("underline");
  expect(p03.document.querySelector("#phone")!.getAttribute("data-p03-ink")).toBe("accent");
  expect(p03.document.querySelector("#address")!.getAttribute("data-p03-look")).toBeNull();
  const namePart = { type: "NameFieldsGroup", props: { fields: ["first", "last"] }, dyn: { field_appearance: { boxes: "first" } } };
  const textPart = { type: "FreeTextQuestion", props: { fields: ["first", "last"] }, dyn: { field_appearance: { boxes: "first" } } };
  const p04 = await pack("r6-p04");
  p04.hooks.decorateComponent(namePart, p04.document.querySelector("#address")!);
  p04.hooks.decorateComponent(textPart, p04.document.querySelector("#phone")!);
  expect(namePart.props.fields).toEqual(["first"]);
  expect(textPart.props.fields).toEqual(["first", "last"]);
});
