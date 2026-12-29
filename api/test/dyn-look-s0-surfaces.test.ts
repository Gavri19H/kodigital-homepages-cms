import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import { expect, it } from "vitest";
import { renderSectionComponents, type LeadgenSectionRenderCtx } from "../src/public/leadgen/components/presets";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { partLookSheet, LOOK_SCOPE } from "../src/public/leadgen/look/css";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { partLookEdits, partLookRows, partReadBack, partWithoutEchoes, writePartEdits } from "../src/public/leadgen/look/write-through";

ensureDynamicRegistered();
const design = getFunnelDesign(null);
type Node = Record<string, any>;
const wrap = (node: Node) => ({ components: [node] });
const ctx: LeadgenSectionRenderCtx = {
  headline_text: "Choose", subheadline_text: null,
  vehicle: {
    snapshot: "2026-01-01", logos: {}, default_featured: [1, 2],
    makes: [{ make_id: 1, name: "A", slug: "a" }, { make_id: 2, name: "B", slug: "b" }],
    sample: null,
  },
};

function draw(node: Node) {
  const { look, ...player } = toPublicComponent(node as never);
  return [partLookSheet(LOOK_SCOPE, [node], design.breakpoints),
    renderSectionComponents([node as never], design, ctx), JSON.stringify(player)].join("\n");
}

function save(before: Node, old: Node, expected: Node) {
  const edits = partLookEdits(wrap(before), wrap(old), MAP_ROWS, true);
  const kept = partWithoutEchoes(wrap(before), wrap(old), MAP_ROWS, true);
  const saved = JSON.parse(JSON.stringify(writePartEdits(kept, edits)));
  const node = saved.components[0];
  expect(node).toEqual(expected);
  const opened = partReadBack(saved) as { components: Node[] };
  expect(opened.components[0]!.props).toEqual(old.props);
  expect(partWithoutEchoes(saved, opened)).toEqual(saved);
  const view = markupRecord(node, node.look, partLookRows(node));
  const { look, ...legacy } = old;
  expect(draw(view)).toBe(draw(legacy));
  return node;
}

it("75 round-trips all car markers without taking the rest of field appearance", () => {
  for (const type of ["ButtonAnswerGroup", "IconCardAnswerGrid", "ImageCardAnswerGrid"]) {
    const props = { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1, 2],
      dyn: { field_appearance: { subtitles: false } } };
    const base = { type, question_id: "q", internal_field: "make", props };
    const drawings = new Set<string>();
    let before: Node = base;
    for (const [marker, stored] of [["outline", "outline"], ["tick", "mark"], ["fill", "wash"]] as const) {
      const choice = marker === "outline" ? { dyn: { field_appearance: { ...props.dyn.field_appearance, marker } } }
        : { selected_marker: stored };
      const old = { ...base, props: { ...props, ...choice } };
      before = save(before, { ...before, props: old.props },
        { ...base, look: { answer_card: { "state.picked.marker": marker } } });
      drawings.add(draw(old));
    }
    expect(drawings.size).toBe(3);
    save(before, before, base);
  }
});

function words(role: string, text_look?: Node) {
  return { type: "TextBlock", question_id: "text", props: { role, text: "Fast and secure",
    dyn: text_look ? { text_look } : {} } };
}

const roles = ["reassurance", "secure_badge", "body", "heading", "category_label", "helper"];
const background = "soft_box_theme_colour";
it("78 keeps the inherited base, custom colour and solid fill on the text container", () => {
  for (const role of roles) {
    const base = words(role, { background });
    const drawings = new Set([draw(base)]);
    for (const box_colour of ["brand_primary", "own_12Ab34", undefined]) {
      for (const solid of [false, true]) {
        if (!solid && !box_colour) continue;
        const old = words(role, { background, ...(box_colour && { box_colour }), ...(solid && { box_strength: "solid" }) });
        const colour = box_colour?.replace("own_", "#");
        const values = { ...(colour && { "box.fill.tint": colour }), ...(solid && { "box.fill.strength": "solid" }) };
        save(base, old, { ...base, look: { body_text: values } });
        drawings.add(draw(old));
      }
    }
    expect(drawings.size).toBe(6);
  }
});

it("79 saves a soft box together with its children, switches off and resets", () => {
  for (const role of roles) {
    const base = words(role);
    const shape = role === "reassurance" || role === "secure_badge" ? { box_shape: "pill" } : {};
    const old = words(role, { background, ...shape, box_colour: "accent", box_strength: "solid" });
    const on = save(base, old, { ...(shape.box_shape ? words(role, shape) : base), look: { body_text: {
      "place.variant": "soft_box", "box.fill.tint": "accent", "box.fill.strength": "solid",
    } } });
    const none = words(role, { background: "none" });
    const off = save(on, { ...none, look: on.look }, { ...base, look: { body_text: { "place.variant": "none" } } });
    expect(draw(none)).not.toBe(draw(old));
    save(off, { ...base, look: off.look }, base);
  }
});

function notes(legal: Node) {
  const props = { dyn: { legal } };
  const html = 'Read the <a href="https://example.com">terms</a> and details.';
  const links = [{ label: "details", to: "text_popup", text: "Terms apply" }];
  return [
    { type: "LegalNote", question_id: "q", props: { ...props, html } },
    { type: "LegalNote", question_id: "q", props: { html: "More details", dyn: { legal: { links, ...legal } } } },
    { type: "TextBlock", question_id: "q", props: { role: "legal", text: "More details", dyn: { legal: { links, ...legal } } } },
  ];
}

function saveLinks(settings: Node, values: Node) {
  const base = notes({ lock: true });
  for (const [index, old] of notes({ lock: true, ...settings }).entries()) {
    const plain = base[index]!;
    save(plain, old, { ...plain, look: { link: values } });
    expect(draw(old)).not.toBe(draw(plain));
  }
}

it("87 restores the legal link colour on rich copy, disclosure links and linked text", () => {
  for (const link_colour of ["brand_primary", "success", "own_273A41"]) {
    saveLinks({ link_colour }, { "text.colour": link_colour.replace("own_", "#") });
  }
});


it("95 restores no underline and keyboard focus with and without a colour", () => {
  saveLinks({ decoration: "none" }, { "text.decoration": "none" });
  saveLinks({ decoration: "none", link_colour: "accent" }, { "text.decoration": "none", "text.colour": "accent" });
  expect(draw(notes({ decoration: "none" })[0]!)).toContain(":focus-visible{outline:2px solid currentColor");
});


it("96 draws System sans on every text role and returns to the theme", () => {
  for (const role of roles) {
    const target = role === "heading" ? "headline" : role === "helper" ? "helper_text"
      : role === "category_label" ? "chip" : "body_text";
    const base = words(role);
    const old = words(role, { font: "system_sans" });
    const saved = save(base, old, { ...base, look: { [target]: { "text.font": "System sans" } } });
    expect(draw(old)).toContain("font-family:ui-sans-serif,system-ui,sans-serif");
    save(saved, { ...base, look: saved.look }, base);
  }
});


it("draws the same canvas when a local style shares its scope with another key", () => {
  const withPlacement = (node: Node) => ({ ...node, look: { slot: { "place.above": 12 }, ...node.look } });
  const canvas = (node: Node) => studioCanvasDocument(wrap(withPlacement(node)) as never,
    design, undefined, { engine: { marker: true, framePacks: 0 } });
  const styled = notes({ lock: true, link_colour: "accent", decoration: "none" })[0]!;
  const saved = { ...notes({ lock: true })[0]!, look: { link: { "text.colour": "accent", "text.decoration": "none" } } };
  expect(canvas(saved) === canvas(styled)).toBe(true);
  expect(canvas({ ...words("secure_badge"), look: { body_text: { "text.font": "System sans" } } })
    === canvas(words("secure_badge", { font: "system_sans" }))).toBe(true);
});

