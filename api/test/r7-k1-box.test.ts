import { studioEvents } from "./helpers/mini-dom";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));
afterAll(() => vi.unstubAllGlobals());

type Part = LeadgenComponentNode;
type Look = Record<string, unknown>;
const fixture = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const rows: { section_name: string; content_json: string }[] = JSON.parse(readFileSync(fixture, "utf8"));
function walk(screen: string, role = "category_label"): Part {
  const row = rows.find(item => item.section_name.startsWith("Walk " + screen + " "))!;
  function find(parts: Part[]): Part | undefined {
    for (const part of parts) {
      if (part.type === "TextBlock" && part.props?.role === role) return part;
      const child = find(part.children || []);
      if (child) return child;
    }
  }
  const part = find(JSON.parse(row.content_json).components);
  expect(part).toBeDefined();
  return part!;
}
function styled(node: Part, look: Look): Part {
  return { ...node, props: { ...node.props, dyn: { ...(node.props?.dyn as Look), text_look: look } } };
}
const design = getFunnelDesign();
const draw = (part: Part) => renderComponent(part, design);
const errors = (part: Part) => validateSectionContent({ components: [part] }).errors;
const box = { background: "soft_box_theme_colour", box_shape: "pill" };
const pill = { ...box, box_strength: "solid", box_width: "fit_content" };

function editor(node: Part) {
  const html = renderInspectorV2({ live: true, quoteId: 16, sectionPublicId: null }, { entries: ["part-text"] });
  const document = miniDocument(html);
  const api = runInNewContext(inspectorClientScript() + "\nwindow.__LG_INSPECTOR__", { document, window: { addEventListener() {} }, Event });
  api.studio = { ...studioEvents, selected: () => node, state: () => ({ content: { components: [node] } }) };
  api.populate("part-text", node);
  expect(api.collect(node)).toEqual({ changed: false, record: node });
  const field = (id: string) => document.querySelector('[data-insp-control="part-text/' + id + '"]')!;
  const pick = (id: string, text: string) => field(id).querySelector('[data-insp-option="' + text + '"]')!.click();
  const hex = (id: string, value: string) => {
    const select = field(id).querySelector("select")!;
    Object.assign(select, { dispatchEvent: (event: Event) => !select.fire(event.type).defaultPrevented });
    const input = field(id).querySelector("[data-insp-hex]")!;
    input.value = value;
    input.fire("change");
  };
  const current = (id: string) => field(id).querySelector('[aria-pressed="true"]')?.textContent;
  const save = () => {
    const { record } = api.collect(node);
    expect(errors(record)).toEqual([]);
    return record as Part;
  };
  return { field, pick, hex, current, save };
}

it.each(["01", "04"])("Walk %s renders the navy kicker around the words in Studio and for visitors", screen => {
  const look = { ...pill, box_colour: "own_0f1f3d", align: "left" };
  const part = styled(walk(screen), look);
  expect(errors(part)).toEqual([]);
  expect(toPublicComponent(part).dyn).toEqual({ text_look: look });
  const html = draw(part);
  expect(withPlainMediaUrls(() => draw(part))).toBe(html);
  expect(html.toLowerCase()).toContain("background:#0f1f3d");
  expect(html).not.toContain("color-mix");
  expect(html).toContain("border-radius:var(--lg-radius-full)");
  expect(html).toContain("width:fit-content");
  expect(html).toContain("max-width:100%");
  expect(html).toContain("WALK MORE. EARN REWARDS.");
  const narrow = { ...part, design_overrides: { size: { width: { custom_px: 220 } } } };
  expect(draw(narrow)).toContain("max-width:220px");
  expect(draw(narrow)).not.toContain("max-width:100%");
  const centred = styled(part, { ...look, align: "center" });
  expect(draw(centred)).toContain("margin-left:auto;margin-right:auto");
});

it("Walk 03 keeps motion, persists its own solid colour, and clears the box as one setting", () => {
  const goal = walk("03");
  const ui = editor(goal);
  for (const name of ["box-colour", "box-strength", "box-width"]) expect(ui.field("style/" + name)?.hidden).toBe(true);
  ui.pick("style/background", "Soft box in a theme colour");
  ui.pick("style/box-shape", "Pill");
  ui.pick("style/box-strength", "Solid");
  ui.pick("style/box-width", "Hug the words");
  const colour = ui.field("style/box-colour");
  expect(colour.hidden).toBe(false);
  const select = colour.querySelector("select")!;
  select.value = "success";
  select.fire("change");
  const saved = ui.save();
  expect(saved).toEqual(styled(goal, { ...pill, box_colour: "success" }));
  expect(draw(saved)).toContain("background:var(--lg-dyn-role-success)");
  const reloaded = editor(saved);
  expect(reloaded.field("style/box-colour").querySelector("select")!.value).toBe("success");
  expect(reloaded.current("style/box-strength")).toBe("Solid");
  expect(reloaded.current("style/box-width")).toBe("Hug the words");
  const custom = editor(saved);
  custom.hex("style/box-colour", "#2BAE8E");
  custom.hex("style/text-colour", "#FFFFFF");
  const green = custom.save();
  expect(draw(green).toLowerCase()).toContain("background:#2bae8e");
  expect(draw(green).toLowerCase()).toContain("color:#ffffff");
  expect(editor(green).field("style/box-colour").querySelector("[data-insp-hex]")!.value).toBe("#2BAE8E");
  reloaded.pick("style/background", "None");
  expect(reloaded.save()).toEqual(styled(goal, {}));
});

it("Walk 34 distinguishes Role from explicit None, including the stored tick", () => {
  const badge = walk("34", "reassurance");
  expect(badge.props?.icon).toBe("✓");
  expect(draw(badge)).toContain('class="lg-badge-icon"');
  const ui = editor(badge);
  expect(ui.current("style/background")).toBe("Role");
  ui.pick("style/background", "None");
  const saved = ui.save();
  expect(saved).toEqual(styled(badge, { background: "none" }));
  expect(toPublicComponent(saved).dyn).toEqual({ text_look: { background: "none" } });
  expect(draw(saved)).not.toMatch(/✓|lg-badge-icon|class="lg-badge"/);
  expect(draw(saved)).toContain("Your plan is ready!");
  expect(withPlainMediaUrls(() => draw(saved))).toBe(draw(saved));
  const reopened = editor(saved);
  expect(reopened.current("style/background")).toBe("None");
  reopened.pick("style/background", "Role");
  expect(draw(reopened.save())).toBe(draw(badge));
  const custom = styled(badge, { ...pill, box_colour: "success" });
  expect(draw(custom)).toContain("border:none");
  expect(draw(custom)).toContain("background:var(--lg-dyn-role-success)");
});

it("updates the default and the effect of None when changing to a secure badge", () => {
  const ui = editor(walk("01"));
  expect(ui.current("style/background")).toBe("None");
  ui.pick("content/role", "Secure badge");
  expect(ui.current("style/background")).toBe("Role");
  expect(draw(ui.save())).toContain("🔒");
  ui.pick("style/background", "None");
  expect(draw(ui.save())).not.toMatch(/🔒|lg-secure-badge-icon|class="lg-secure-badge"/);
  ui.pick("content/role", "Kicker");
  expect(ui.save()).toEqual(walk("01"));
});

it("keeps the existing inherited tint and supports a chosen tint or solid fill for every role", () => {
  const kicker = walk("04");
  expect(draw(styled(kicker, box))).toContain("background:color-mix(in srgb,var(--lg-text-box-tint,");
  expect(draw(styled(kicker, { ...box, box_colour: "own_2bae8e" })).toLowerCase()).toContain("color-mix(in srgb,#2bae8e 8%,");
  for (const colour of FUNNEL_TOKEN_ROLES) {
    const part = styled(kicker, { ...pill, box_colour: colour });
    expect(errors(part)).toEqual([]);
    expect(draw(part)).toContain("background:var(--lg-dyn-role-" + colour + ")");
  }
});

it("rejects malformed fields, orphaned box settings and fields on other part types", () => {
  const node = walk("01");
  for (const [key, value] of Object.entries({ box_colour: "own_ffffff;position:fixed", box_strength: "bold", box_width: "25px" })) {
    const invalid = styled(node, { ...box, [key]: value });
    expect(errors(invalid).map(e => e.path)).toEqual(["components[0].props.dyn.text_look." + key]);
    expect(draw(invalid)).not.toContain(value);
  }
  const fields = { box_colour: "brand_primary", box_strength: "solid", box_width: "fit_content" };
  expect(errors(styled(node, { background: "none", ...fields }))).toHaveLength(3);
  const headline = styled({ type: "QuestionHeadline", question_id: "headline", props: { text: "Headline" } },
    { background: box.background, ...fields });
  expect(errors(headline)).toHaveLength(4);
  expect(draw(headline)).not.toContain("width:fit-content");
});
