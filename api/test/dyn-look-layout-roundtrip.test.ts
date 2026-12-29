import { setField } from "../src/public/leadgen/look/reader";
import { beforeAll, expect, it } from "vitest";
import { MAP_ROWS } from "../src/public/leadgen/look/map/index";
import { partLookEdits, partReadBack, writePartEdits } from "../src/public/leadgen/look/write-through";
import { todayRenderer, type Renderer } from "./helpers/dyn-look-base";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { env } from "./helpers/x06-a2-sqlite";

let visitor: Renderer, input: Parameters<Renderer["page"]>[0];
beforeAll(async () => {
  const db = seed();
  try {
    await markNewerEngine(db, FUNNEL);
    db.prepare("UPDATE leadgen_sections SET subheadline_text = 'Example' WHERE public_id = ?").run(SEC.a);
    visitor = await todayRenderer();
    const funnel = db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL);
    const variant = db.prepare("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = 61").get();
    input = await visitor.resolve(env(db).DB, { site_id: "offline", settings_overrides_json: null, quote_id: 61 }, funnel, variant);
  } finally { db.close(); }
}, 60000);

type Part = Record<string, unknown>;
function draw(node: Part) {
  input.sections[0]!.section.content_json = JSON.stringify({ components: [makePart("part-text", 2), node, makePart("part-text", 3)] });
  return visitor.page(input, null) as string;
}
function verify(kind: number, parts: string, suffix: string, path: string, key: string, values: unknown[],
  setup?: (part: Part) => void) {
  for (const name of parts.split(" ")) it(kind + " " + name + " " + suffix, () => {
    const entry = "part-" + name;
    const row = MAP_ROWS.find(r => r.control === entry + (suffix.startsWith("animation/") ? "/" : "/style/") + suffix)!;
    expect(row.kind).toBe("look");
    const part = makePart(entry, 1);
    setup?.(part);
    setField(part, path, undefined);
    const initial = draw(part);
    let changed = false;
    let previous = { components: [part] };
    for (const value of values) {
      const old = structuredClone(part);
      setField(old, path, value);
      const draft = structuredClone(partReadBack(previous) as typeof previous);
      setField(draft.components[0]!, path, value);
      const edits = partLookEdits(previous, draft, MAP_ROWS, true);
      expect(edits.map(e => e.row.control)).toContain(row.control);
      const saved = JSON.parse(JSON.stringify(writePartEdits(draft, edits)));
      if (path === "design_overrides.size.height") previous = saved;
      const node = saved.components[0];
      expect(node.look?.[row.role]?.[key], JSON.stringify(node)).toBeDefined();
      const at = (o: unknown) => path.split(".").reduce<unknown>((x, k) =>
        x && typeof x === "object" ? (x as Part)[k] : undefined, o);
      expect(at(node)).toBeUndefined();
      expect(at((partReadBack(saved) as typeof saved).components[0])).toEqual(value);
      const a = draw(old), b = draw(node);
      changed ||= a !== initial;
      if (a !== b) {
        let i = 0;
        while (a[i] === b[i]) i++;
        throw Error(JSON.stringify(value) + " at " + i + " old " + a.slice(i-45,i+115) + " saved " + b.slice(i-45,i+115));
      }
    }
    if (path === "design_overrides.size.height") {
      const draft = structuredClone(partReadBack(previous) as typeof previous);
      setField(draft.components[0]!, path, undefined);
      const reset = writePartEdits(draft, partLookEdits(previous, draft, MAP_ROWS, true));
      expect((reset.components as Part[])[0]?.look).toBeUndefined();
    }
    expect(changed, "the fixture exercises this field").toBe(true);
  }, 30000);
}
verify(36, "columns grid group", "more-placement/space-above-and-below-overrides-the-section-gap",
  "props.dyn.spacing.space_above_below", "place.above", ["none","xs","s","m","l","xl"]);
const widths = ["s","m","l","full",{custom_px:200},{custom_px:316},{custom_px:600}];
verify(38, "headline subheadline", "width", "design_overrides.size.width", "size.max_width", widths,
  part => setField(part, "design_overrides.size.height", "large"));
verify(38, "highlight", "width", "layout.width", "size.max_width", widths.slice(0,4), part => setField(part, "props.number", 42));
verify(40, "choice multi-select picture-answers", "width", "design_overrides.size.width", "size.max_width", widths,
  part => { part.layout = { align: "end" }; part.design_overrides = { columns: 3 }; });
verify(44, "choice multi-select picture-answers yes-no", "exact-card-width", "props.dyn.choice_look.card_width", "size.width", [88,196]);
verify(45, "choice multi-select picture-answers", "exact-card-height", "props.dyn.choice_look.card_height", "size.height", [64,160]);
verify(46, "choice multi-select picture-answers", "minimum-answer-height", "props.dyn.choice_look.min_height", "size.min_height", [60,128]);
const heights = ["small", {custom_px:240}, "large", "medium"];
verify(47, "address amount button car date email free-text multi-select name number phone picture-answers zip", "more-style/height", "design_overrides.size.height", "size.min_height", heights,
  part => setField(part, "design_overrides.size.width", "m"));
for (const [names, group] of [["card","more-placement/"],["dropdown multi-select number picture-answers","more-style/"],
  ["headline highlight slider subheadline tick-box yes-no",""]] as const) {
  verify(52, names, group + "alignment", "layout.align", "place.align", ["start","center","end"], part => {
    part.layout = { width: "s" };
    if (part.type === "BigNumber") setField(part, "props.number", 42);
  });
}
verify(53, "choice multi-select picture-answers", "answer-text", "props.choice_text.align", "place.align", ["left","center","right"]);
verify(54, "choice multi-select picture-answers", "on-phones", "props.dyn.choice_look.phone_cols", "place.columns@phone", [1,2]);
verify(54, "car", "on-phones", "props.dyn.choice_look.phone_cols", "place.columns@phone", [1,2],
  part => { part.type = "ImageCardAnswerGrid"; });
it("54 vehicle list stays a list", () => {
  const part = makePart("part-car",1);
  expect(draw({ ...part, look: {answer_list: {"place.columns@phone": 2}} }) === draw(part)).toBe(true);
});
function nested(part: Part) {
  part.children = [makePart("part-text",4),makePart("part-text",5)];
}
function reviews(part: Part) {
  setField(part, "props.reviews", [1,2,3,4].map(i => ({name:"Guest " + i, text:"Review " + i, stars:5})));
  setField(part, "props.layout", "grid");
}
verify(55, "grid", "columns-on-phones", "props.columnsMobile", "place.columns@phone", [1,2,3], nested);
verify(55, "grid", "columns-on-desktop", "props.columnsDesktop", "place.columns@desktop", [2,3,4,5], nested);
verify(55, "reviews", "more-style/columns-on-desktop", "props.columns_desktop", "place.columns@desktop", [1,2,3], reviews);
verify(56, "columns", "split", "props.ratio", "place.columns", ["50/50","60/40","40/60","70/30"], nested);
verify(57, "columns group", "space-between-parts", "props.gap", "place.gap", ["xs","s","m","l","xl"], nested);
verify(57, "grid", "space-between-tiles", "props.gap", "place.gap", ["xs","s","m","l","xl"], nested);
verify(59, "slides", "next-slide-peeks-in", "props.dyn.show_as.peek", "place.region", [true,false], nested);
verify(59, "reviews", "animation/more-motion/next-card-peeks-in", "props.dyn.show_as.peek", "place.region", [true,false], part => {
  reviews(part);
  setField(part,"props.layout","carousel");
  setField(part,"props.dyn.show_as.mode","slides");
});
verify(60, "choice multi-select", "circle-size", "props.dyn.choice_look.circle_size", "size.width", [12,24,48]);
verify(60, "tick-box", "box-size", "props.dyn.binary_look.tick_size", "text.size", ["s","m","l"]);
verify(49, "sticky", "more-placement/height", "design_overrides.size.height", "size.min_height", heights);
verify(58, "group", "direction", "props.direction", "place.layout", ["vertical","horizontal"], nested);
verify(58, "group", "on-phones", "props.mobile", "place.layout@phone", ["stack","keep"], part => setField(part,"props.direction","horizontal"));
function sidePicture(part: Part) {
  part.choices = ["a","b"].map(value => ({label:value, value, analytics_id:value,
    ...(part.type === "ImageCardAnswerGrid" && {imageMediaId:"photo.png",image_alt:"Picture"})}));
  setField(part,"props.dyn.answer_media",{place:"right",size:"l",
    ...(part.type !== "ImageCardAnswerGrid" && {items:{a:{kind:"icon",icon:"signal-2"}}})});
}
verify(61, "choice multi-select picture-answers", "pictures-and-icons-on-the-answers/picture-reaches-the-card-edge", "props.dyn.answer_media.bleed", "place.bleed", [true], sidePicture);
for (const side of ["width","height"]) verify(62, "picture-answers", "side-picture-" + side,
  "props.dyn.choice_look.picture_" + side, "size." + side, [64,96], sidePicture);
verify(64, "picture", "fit", "props.image_fit", "box.fit", ["cover","contain"], part => { setField(part,"props.source","media"); setField(part,"props.logoMediaId","photo.png"); setField(part,"design_overrides.size.height",{custom_px:200}); });
verify(64, "picture-answers", "picture-fit", "props.image_fit", "box.fit", ["cover","contain"], sidePicture);
verify(67, "beforeafter", "chip-position", "props.dyn.compare.chip_position", "place.region", ["bottom"], part => {
  part.props = { source:"media", logoMediaId:"left.webp", dyn:{compare:{right:"right.webp", left_chips:["Before"], right_chips:["After"]}} };
});
verify(33, "card columns grid group", "more-placement/sit-on-a-corner-of-the-part-above", "props.dyn.corner", "place.anchor",
  ["top_left","top_right","bottom_left","bottom_right"].map(at => ({at})));
verify(43, "text", "box-width", "props.dyn.text_look.box_width", "size.width", ["fit_content"], part => {
  setField(part, "props.dyn.text_look", {background:"soft_box_theme_colour", box_shape:"pill",box_colour:"brand_primary"});
});
function pinned(part: Part) {
  setField(part,"props.dyn.stick",{to:"bottom"});
}
verify(50, "button", "side-inset-when-pinned", "props.dyn.button_look.inset_px", "state.stuck.left", [0,16], pinned);
verify(50, "button", "bottom-inset-when-pinned", "props.dyn.button_look.bottom_px", "state.stuck.below", [0,12], pinned);
verify(50, "button", "maximum-pinned-width", "props.dyn.button_look.max_width_px", "state.stuck.max_width", [320,440], pinned);
verify(51, "button", "white-fade-behind-the-button", "props.dyn.button_look.fade", "box.overlay.enabled", [true,false], pinned);
