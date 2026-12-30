// Going back to release 1: it refuses a section whose settings release 2 moved into the look. A setting its old field can hold
// therefore stays there through the section's real Save; only what the old field can't say goes into the look.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import { writeEngineMarker } from "../src/public/leadgen/look/engine";
import { partReadBack } from "../src/public/leadgen/look/write-through";
import { setup, teardown } from "./helpers/dyn-look-check7-pages";
import { part } from "./helpers/dyn-look-p05-draw";

type Obj = Record<string, any>;
const get = (node: Obj, path: string) => path.split(".").reduce((x: any, key) => x?.[key], node);
/** `node` with `path` set; undefined takes the field out, with the groups it leaves empty. */
function put(node: Obj, path: string, value: unknown): Obj {
  const [key, ...rest] = path.split(".") as [string, ...string[]];
  const next = rest.length ? put(node[key] ?? {}, rest.join("."), value) : value;
  const out = { ...node, [key]: next };
  if (next === undefined || (value === undefined && !Object.keys(next as Obj).length)) delete out[key];
  return out;
}

let h: Awaited<ReturnType<typeof setup>>, screen: Obj, base: Obj;
beforeAll(async () => {
  h = await setup();
  screen = h.sections.filter((s: Obj) => !/"(offer|auction)":/.test(String(s.content_json)))
    .sort((a: Obj, b: Obj) => String(b.content_json).length - String(a.content_json).length || Number(a.id) - Number(b.id))[0]!;
  base = JSON.parse(String(screen.content_json));
  await writeEngineMarker(h.env.DB, String(h.funnel.id));
}, 120_000);
afterAll(teardown);

const store = (node: Obj) => h.db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?")
  .run(JSON.stringify({ ...base, components: [node, part("part-text", 2)] }), screen.id);
const content = () => JSON.parse(String((h.db.prepare("SELECT content_json c FROM leadgen_sections WHERE id=?").get(screen.id) as Obj).c)) as Obj;
const stored = () => content().components[0] as Obj;

/** One change made in the editor, as it shows the stored section, and the section's own Save. */
async function save(path: string, value: unknown) {
  const shown = partReadBack(content()) as Obj, later: Promise<unknown>[] = [];
  const body = { content_json: { ...shown, components: [put(shown.components[0], path, value), ...shown.components.slice(1)] } };
  const res = await admin.request(`/api/admin/leadgen/sections/${screen.public_id}`, { method: "PATCH",
    headers: { "content-type": "application/json", "X-Lg-Look-Read-Back": "1" }, body: JSON.stringify(body) }, h.env,
  { waitUntil: (x: Promise<unknown>) => { later.push(x); }, passThroughOnException() {}, props: {},
    exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } } as never);
  const text = await res.text();
  await Promise.all(later);
  expect(res.status, text.slice(0, 300)).toBe(200);
  return stored();
}

describe("a setting its old field can hold stays there", () => {
  // name, part, old field, first value, second value, the look of a record already moved, a value for one screen only
  it.each<[string, string, string, unknown, unknown, Obj, Obj]>([
    ["Choice height", "part-choice", "design_overrides.size.height", "large", "small",
      { answer_card: { "size.min_height.button": 60 } }, { answer_card: { "size.min_height.button@desktop": 77 } }],
    ["Heading size", "part-headline", "props.dyn.title_appearance.size_px", 60, 13.37,
      { headline: { "text.size": 60 } }, { headline: { "text.size@desktop": 33 } }],
    ["Yes / No look", "part-yes-no", "props.dyn.choice_look.look", "side_by_side", "stacked",
      { answer_card: { "place.variant": "side_by_side" } }, { answer_card: { "size.height@desktop": "200px" } }],
    ["Divider line", "part-divider", "props.dyn.divider_look.line", "thick", "dashed",
      { divider: { "box.divider_line": "thick" } }, { divider: { "box.divider_line@desktop": "thin" } }],
  ])("%s", async (_name, entry, path, first, second, moved, oneScreen) => {
    const bare = put(part(entry, 1) as Obj, path, undefined);
    const expectField = (node: Obj, value: unknown, look?: Obj) => {
      expect(get(node, path)).toEqual(value);
      expect(node.look).toEqual(look);
    };
    store(bare);
    expectField(await save(path, first), first);
    expectField(await save(path, second), second);
    expectField(await save(path, undefined), undefined);

    store({ ...bare, look: moved });
    expectField(await save(path, second), second);
    store({ ...bare, look: moved });
    expectField(await save(path, undefined), undefined);

    store({ ...put(bare, path, first), look: oneScreen });
    expectField(await save(path, second), second, oneScreen);
  });

  it("a Card's height still goes into the look, where the card grows with its words", async () => {
    const path = "props.dyn.card_detail.height_px";
    store(put(part("part-card", 1) as Obj, path, undefined));
    for (const px of [60, 90]) {
      const node = await save(path, px);
      expect(get(node, path)).toBeUndefined();
      expect(node.look).toEqual({ info_card: { "size.height": `${px}px` } });
    }
    expect((await save(path, undefined)).look).toBeUndefined();
  });
});

// Frozen: the settings release 1 refuses in the look and takes in the old field. Don't shorten this list.
const REFUSED_WHEN_MOVED: [control: string, path: string, value: unknown][] = [
  ["part-car/style/look", "props.dyn.choice_look.car_look", "logo_tiles"],
  ["part-choice/style/answer-height", "design_overrides.size.height", "small"],
  ["part-contact/style/look", "props.dyn.group_look.look", "label_above"],
  ["part-divider/content/word-in-the-middle-of-the-line", "props.dyn.divider_look.word_middle_line", "Sample words"],
  ["part-divider/style/line", "props.dyn.divider_look.line", "dashed"],
  ["part-divider/style/line-width", "props.dyn.divider_look.line_width", "full"],
  ["part-divider/animation/line-draws-in", "props.dyn.motion.line_draws", "left"],
  ["part-group/style/more-placement/sit-on-a-corner-of-the-part-above", "props.dyn.corner.at", "top_right"],
  ["part-in-page-progress/style/look", "props.look", "numbered"],
  ["part-multi-select/style/look", "props.dyn.choice_look.look", "list_ticks"],
  ["part-multi-select/style/pictures-and-icons-on-the-answers/place", "props.dyn.answer_media.place", "top"],
  ["part-picture-answers/style/look", "props.dyn.answer_style.look", "photo_band"],
  ["part-picture/style/allow-picture-past-padding", "props.dyn.picture.extend_to_frame", true],
  ["part-question-group/style/look", "props.dyn.group_look.look", "label_left_right"],
  ["part-question-group/style/line-between-questions", "props.dyn.group_look.line_between_questions", true],
  ["part-slides/style/move-between-slides-with", "props.dyn.show_as.nav", "dashes"],
  ["part-trust/style/badges-look", "props.dyn.trust_look.badges_look", "pills"],
  ["part-trust/style/logos", "props.dyn.trust_look.logo_colour", "greyed_out"],
  ["part-yes-no/style/look", "props.dyn.choice_look.look", "side_by_side"],
];

describe("the 19 settings release 1 refuses in the look end in their old field", () => {
  it("lists 19", () => expect(new Set(REFUSED_WHEN_MOVED.map(([control]) => control)).size).toBe(19));
  it.each(REFUSED_WHEN_MOVED)("%s", async (control, path, value) => {
    store(part(control.split("/")[0]!, 4) as Obj);
    const node = await save(path, value);
    expect(get(node, path)).toEqual(value);
    expect(node.look).toBeUndefined();
  });
});
