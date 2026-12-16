import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { sample, type Data } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

let db: Awaited<ReturnType<typeof openCatalogue>>;
let script: Script;
beforeAll(async () => {
  db = await openCatalogue();
  script = new Script([dynInspectorGroups().find(g => g.key === "card_colour")!.script,
    inspectorClientScript(), "window.__LG_INSPECTOR__"].join("\n"));
});
afterAll(() => db?.close());

function open(entry: string, node: Data) {
  const owner = entry.startsWith("theme-") ? "theme" : "part";
  const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const groups: Data = {};
  const window = { __LG_STUDIO_DYN__: { _groups: groups, group(key: string, impl: unknown) { groups[key] = impl; } } };
  const api = script.runInNewContext({ document, window, Event, URL, selectedNode: () => node,
    fetch: async () => Response.json({ items: [], choices: {}, groups: [] }) });
  const before = JSON.stringify(node);
  api.populate(entry, node, { owner });
  const initial = api.collect(node);
  expect(initial.changed).toBe(false);
  expect(JSON.stringify(initial.record)).toBe(before);
  const field = (id: string) => document.querySelector('[data-insp-control="' + entry + "/" + id + '"]')!;
  const row = (key: string) => field("style/" + key);
  const pick = (name: string, label: string) => row(name).querySelector('[data-insp-option="' + label + '"]')!.click();
  const custom = (el: MiniNode) => el.querySelector("[data-exact-custom]")!;
  const input = (name: string, key: string) => row(name).querySelector('[data-inline-key="' + key + '"]')!;
  const menu = () => document.querySelectorAll('[aria-label="Property"] option').map(o => o.value);
  const collect = (): Data => api.collect(node).record;
  async function save() {
    const record = collect();
    if (owner === "part") expect(validateSectionContent({ components: [record] }).errors).toEqual([]);
    return db.save(owner, record, owner === "part" ? "props.dyn.exact_style" : "dyn.exact_frame");
  }
  return { field, row, pick, custom, input, menu, collect, save };
}

function change(el: MiniNode, value: string) {
  el.value = value;
  expect(el.value).toBe(value);
  el.fire("input");
  el.fire("change");
}
function visitor(node: Data) {
  const section = { public_id: "test", content_json: JSON.stringify({ components: [node] }), continue_mode: "button" };
  return renderVariantSectionsHtml([{ section, position: 0 }] as any, getFunnelDesign(), null);
}
function picture(settings?: Data) {
  const node = sample("ImageBlock", "part-picture");
  if (settings) node.props.dyn = { picture: settings };
  return node;
}

it("renders the saved Custom picture pixels on a classic page without an exact style or dynamic runtime", async () => {
  const ui = open("part-picture", picture());
  for (const [axis, px] of [["width", "206"], ["height", "124"]] as const) {
    ui.custom(ui.row(axis)).click();
    change(ui.input(axis, axis), px);
  }
  const saved = await ui.save();
  expect(saved.design_overrides.size).toEqual({ width: { custom_px: 206, exact: true }, height: { custom_px: 124, exact: true } });
  expect(saved.props.dyn?.exact_style).toBeUndefined();
  const components = projectSectionComponents([saved] as any, true);
  expect(usesDynamic({ sections: [{ components }] } as LeadgenPublicConfig)).toBe(false);
  const html = visitor(saved);
  expect(html).toMatch(/<div [^>]*data-component-type="ImageBlock"[^>]*width:206px[^>]*height:124px/);
  expect(html).toMatch(/<img [^>]*width:100%[^>]*height:124px/);
  expect(html).not.toContain("max-width:208px");
  const classic = renderSectionComponents([saved] as any, getFunnelDesign(), {
    headline_text: "", subheadline_text: null, classic_studio: true,
  });
  expect(classic).toContain("max-width:208px");
});

it("saves border opacity as exact ink, retiring the colour token and preserving unrelated edges", async () => {
  const node = sample("CardPanel", "part-card");
  const card_detail = { border_colour: "own_112233", edge: "left", border_px: 3 };
  node.props.dyn = { card_detail };
  const ui = open("part-card", node);
  change(ui.input("border", "alpha"), "55");
  const saved = await ui.save();
  expect(saved.props.dyn.card_detail).toEqual({ edge: "left", border_px: 3 });
  expect(saved.props.dyn.exact_style["part-card"].root.border).toEqual({ hex: "#112233", alpha: 55 });
  expect(visitor(saved)).toContain("border-color:rgb(17 34 51 / 55%)!important");
  const again = open("part-card", saved);
  expect(again.input("border", "alpha").value).toBe("55");
  change(again.row("border").querySelector('[aria-label="Custom colour"]')!, "#336699");
  change(again.input("border", "alpha"), "0");
  expect((await again.save()).props.dyn.exact_style["part-card"].root.border).toEqual({ hex: "#336699", alpha: 0 });
});

it("lets a newly chosen card colour and its opacity change together before Save", async () => {
  const ui = open("part-card", sample("CardPanel", "part-card"));
  const border = ui.row("border");
  ui.custom(border).click();
  change(border.querySelector('[aria-label="Border colour"]')!, "own");
  const picker = border.querySelector('[aria-label="Custom colour"]')!;
  change(picker, "#112233");
  const opacity = ui.input("border", "alpha");
  expect(opacity.parentNode!.hidden).toBe(false);
  change(opacity, "55");
  change(picker, "#445566");
  const saved = await ui.save();
  expect(saved.props.dyn.card_detail?.border_colour).toBeUndefined();
  expect(saved.props.dyn.exact_style["part-card"].root.border).toEqual({ hex: "#445566", alpha: 55 });
});

it("reselects column width before saving without reviving a discarded inset", async () => {
  const ui = open("part-picture", picture({ column_width: "edge", column_inset: 17, shadow: "soft" }));
  ui.pick("width", "Full");
  ui.pick("width", "Edge to edge");
  expect(ui.input("width", "inset").value).toBe("");
  expect((await ui.save()).props.dyn.picture).toEqual({ column_width: "edge", shadow: "soft" });
});

it("replaces Stretch with the picture fit preset and keeps picture position", async () => {
  const node = picture();
  const place = { x: 15, y: 40 };
  node.props.dyn = { exact_style: { "part-picture": { picture: { fit: "fill", place } } } };
  const ui = open("part-picture", node);
  ui.pick("fit", "Fill the box");
  const saved = await ui.save();
  expect(saved.props.image_fit).toBe("cover");
  expect(saved.props.dyn.exact_style["part-picture"].picture).toEqual({ place });
  expect(visitor(saved)).not.toContain("object-fit:fill!important");
  const again = open("part-picture", saved);
  again.custom(again.row("fit")).click();
  change(again.input("fit", "fit"), "fill");
  expect((await again.save()).props.dyn.exact_style["part-picture"].picture).toEqual({ fit: "fill", place });
});

it.each([
  ["ImageCardAnswerGrid", "part-picture-answers", "picture-fit"],
  ["ButtonAnswerGroup", "part-choice", "pictures-and-icons-on-the-answers/picture-fit"],
] as const)("replaces Stretch on %s without erasing the answer image position", async (type, entry, control) => {
  const node = sample(type, entry);
  const place = { x: 33, y: 50 };
  node.props.dyn = { ...node.props.dyn, exact_style: { [entry]: { answerImage: { fit: "fill", place } } } };
  const ui = open(entry, node);
  ui.pick(control, "Show whole picture");
  const saved = await ui.save();
  expect(entry === "part-choice" ? saved.props.dyn.answer_style.fit : saved.props.image_fit).toBe("contain");
  expect(saved.props.dyn.exact_style[entry].answerImage).toEqual({ place });
});

it("replaces the exact entrance with None through the timeline without changing a child effect", async () => {
  const node = sample("ContinueButton", "part-button");
  node.props.dyn = { motion: { enter: "pop" },
    exact_style: { "part-button": { root: { motion: "rise", opacity: 65 }, buttonLabel: { motion: "slide" } } } };
  const ui = open("part-button", node);
  const appear = ui.field("animation/how-it-appears");
  appear.querySelector('[data-insp-option="None"]')!.click();
  const saved = await ui.save();
  expect(saved.props.dyn.motion.enter).toBe("none");
  expect(saved.props.dyn.exact_style["part-button"]).toEqual({ root: { opacity: 65 }, buttonLabel: { motion: "slide" } });
  expect(visitor(saved)).not.toContain("animation-name:lg-exact-rise");
  const again = open("part-button", saved);
  const row = again.field("animation/how-it-appears");
  again.custom(row).click();
  change(row.querySelector('[data-inline-key="motion"]')!, "rise");
  expect((await again.save()).props.dyn.exact_style["part-button"].root.motion).toBe("rise");
});

it("shows saved Story text in Custom and lets Extra large replace it", async () => {
  const node = sample("Story", "part-story");
  node.props.dyn = { story_settings: { text_size: "large" }, exact_style: { "part-story": { copy: { size: 37, weight: 450 } } } };
  const ui = open("part-story", node);
  expect(ui.row("text-size").querySelector('[aria-pressed="true"]')?.textContent).toBe("Custom");
  expect(ui.input("text-size", "size").value).toBe("37");
  expect(ui.menu()).not.toContain("size");
  ui.pick("text-size", "Extra large");
  const saved = await ui.save();
  expect(saved.props.dyn.story_settings.text_size).toBe("extra_large");
  expect(saved.props.dyn.exact_style["part-story"].copy).toEqual({ weight: 450 });
  const again = open("part-story", saved);
  again.custom(again.row("text-size")).click();
  change(again.input("text-size", "size"), "32.5");
  expect((await again.save()).props.dyn.exact_style["part-story"].copy.size).toBe(32.5);
});

const soft = "Soft box in a theme colour";
function textBox(enabled: boolean) {
  const node = sample("TextBlock", "part-text");
  node.props.dyn = {
    ...(enabled && { text_look: { background: "soft_box_theme_colour", box_colour: "success" } }),
    exact_style: { "part-text": { root: { background: { hex: "#112233", alpha: 55 }, corners: 37, spacing: 3 } } },
  };
  return node;
}

it("releases the conditional colour and corners when None removes the text box", async () => {
  const ui = open("part-text", textBox(true));
  ui.pick("background", "None");
  expect(ui.row("box-shape").hidden).toBe(true);
  const saved = await ui.save();
  expect(saved.props.dyn.exact_style["part-text"].root).toEqual({ spacing: 3 });
  expect(visitor(saved)).not.toContain("background-color:rgb(17 34 51 / 55%)");
  expect(ui.menu()).toEqual(expect.arrayContaining(["background", "corners"]));
});

it("hands saved styles to a newly enabled text box and lets Pill replace the exact shape", async () => {
  const ui = open("part-text", textBox(false));
  ui.pick("background", soft);
  expect(ui.row("box-shape").hidden).toBe(false);
  expect(ui.input("box-shape", "corners")?.value).toBe("37");
  expect(ui.menu()).not.toContain("corners");
  expect(ui.menu()).not.toContain("background");
  ui.pick("box-shape", "Pill");
  const saved = await ui.save();
  expect(saved.props.dyn.text_look.box_shape).toBe("pill");
  expect(saved.props.dyn.exact_style["part-text"].root).toEqual({ background: { hex: "#112233", alpha: 55 }, spacing: 3 });
});

it("retires the legacy popup width when a wider desktop value requires an exact length", async () => {
  const entry = "theme-popups", key = "pop-up-frame/width-on-desktop";
  const theme = db.initial("theme", "dyn.popups");
  theme.dyn = { ...theme.dyn, popups: { width_desktop: 420 } };
  const ui = open(entry, theme);
  const width = ui.field(key).querySelector("[data-insp-input]")!;
  expect(width.value).toBe("420");
  change(width, "740");
  const saved = await ui.save();
  expect(saved.dyn.popups?.width_desktop).toBeUndefined();
  expect(saved.dyn.exact_frame[entry].panel.widthDesktop).toBe("740px");
  const again = open(entry, saved);
  expect(again.field(key).querySelector("[data-insp-input]")!.value).toBe("740");
});

it("routes typed popup widths by the finished value, retiring the superseded native width", async () => {
  const theme = db.initial("theme", "dyn.popups");
  theme.dyn = { ...theme.dyn, popups: { width_desktop: 420 } };
  const ui = open("theme-popups", theme);
  const width = ui.field("pop-up-frame/width-on-desktop").querySelector("[data-insp-input]")!;
  function type(value: string) {
    for (let i = 1; i <= value.length; i++) {
      width.value = value.slice(0, i);
      width.fire("input");
    }
    width.fire("change");
  }
  type("500");
  expect(ui.collect().dyn.popups.width_desktop).toBe(500);
  expect(ui.collect().dyn.exact_frame?.["theme-popups"]).toBeUndefined();
  type("380.5");
  const saved = await ui.save();
  expect(saved.dyn.popups?.width_desktop).toBeUndefined();
  expect(saved.dyn.exact_frame["theme-popups"].panel.widthDesktop).toBe("380.5px");
});

it("shows Reset immediately on the active Custom field and hides it after clearing", async () => {
  const ui = open("part-text", sample("TextBlock", "part-text"));
  ui.custom(ui.row("size")).click();
  const reset = ui.row("size").querySelectorAll("button").find(b => b.textContent === "Reset")!;
  const input = ui.input("size", "size");
  expect(reset.hidden).toBe(true);
  input.value = "22.5";
  input.fire("input");
  expect(reset.hidden).toBe(false);
  expect(ui.input("size", "size")).toBe(input);
  expect((await ui.save()).props.dyn.text_look.size_px).toBe(22.5);
  reset.click();
  expect(ui.collect().props.dyn?.text_look?.size_px).toBeUndefined();
  expect(ui.row("size").querySelectorAll("button").find(b => b.textContent === "Reset")!.hidden).toBe(true);
});
