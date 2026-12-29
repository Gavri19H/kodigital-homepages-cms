import { expect, it } from "vitest";
import { bindingEvidence, bindingProblems } from "../scripts/dyn-look/binding-evidence";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { answerMediaGroup, answerMediaPreviewCss, groups } from "../src/public/leadgen/dynamic/l2/media";
import { MEDIA_SIZE_PX, TILE_SIZE_PX, mediaCss, type TileSize } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { decideEngine, type EngineInput } from "../src/public/leadgen/look/engine";
import type { MapRow } from "../src/public/leadgen/look/map/index";
import { declareElements } from "../src/public/leadgen/look/roles";
import { lookKeyOffered, validateLook, type Looks } from "../src/public/leadgen/look/shape";
import { partLookEdits, partReadBack, partWithoutEchoes, shownField, writePartEdits } from "../src/public/leadgen/look/write-through";

const order = { left: "before", right: "after", top: "above", background: "behind" };
const items = {
  a: { kind: "picture", media: "lake.png", alt: "Lake" },
  "0": { kind: "icon", icon: "signal-2" }, false: { kind: "emoji", emoji: "☀" },
};
const html = '<button data-lg-choice="a">A</button><button data-lg-choice="0">B</button><button data-lg-choice="false">C</button>';
const layout = { place: "right", size: "l", bleed: true } as const;
const values = { "place.order": order.right, "size.width": `${MEDIA_SIZE_PX.l}px`, "place.bleed": true };

// Single-source candidates for the three controls covered by the inspector's media widget.
function candidates(entry: string, role = "answer_picture"): MapRow[] {
  function row(leaf: string, key: string, options: MapRow["options"] = {}): MapRow {
    const detail = leaf === "bleed" ? "picture-reaches-the-card-edge" : leaf;
    return { entry, control: `${entry}/style/pictures-and-icons-on-the-answers/${detail}`, kind: "look", role,
      binding: { kind: "widget", owner: "part", path: "", owns: ["props.dyn.answer_media." + leaf], valueMap: [] },
      look_kind: Object.keys(options).length ? "preset" : "value", look: [key], options, desktop: false, owner: "S2", why: "" };
  }
  return [
    row("place", "place.order", Object.fromEntries(Object.entries(order).map(([k, v]) => [k, { "place.order": v }]))),
    row("size", "size.width", Object.fromEntries(Object.entries(MEDIA_SIZE_PX).map(([k, px]) => [k, { "size.width": `${px}px` }]))),
    row("bleed", "place.bleed"),
  ];
}
const rows = candidates("part-choice");
function part(answer_media: Record<string, unknown>, look: Looks, type = "ButtonAnswerGroup") {
  return { type, question_id: "q", question_key: "choice", internal_field: "choice",
    answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum", props: { label: "Choose", dyn: { answer_media } }, look,
    choices: ["a", 0, false].map(value => ({ value, label: String(value), analytics_id: String(value),
      ...(type === "ImageCardAnswerGrid" && { imageMediaId: "photo.png" }), ...(type === "IconCardAnswerGrid" && { icon: "shield" }) })) };
}
const engine = (node: object) => decideEngine({ config: { sections: [{ components: [node] }] } as EngineInput["config"] });

function check(node: ReturnType<typeof part>, mappings: MapRow[], expected: { place: string; size: keyof typeof MEDIA_SIZE_PX;
  bleed?: true; tile_size?: TileSize; tile_width?: number; tile_height?: number }) {
  const group = answerMediaGroup(mappings), raw = node.props.dyn.answer_media;
  const savedItems = raw.items;
  const before = structuredClone(node), decision = engine(node);
  const { place, size, bleed, tile_size } = expected;
  const px = tile_size ? TILE_SIZE_PX[tile_size] : MEDIA_SIZE_PX[size];
  expect(validateLook(node.look, "part")).toEqual([]);
  expect(group.validate(raw, node)).toEqual([]);
  expect(group.project(raw, node)).toEqual({ ...expected, items: {
    a: { kind: "picture", src: "/media/lake.png", alt: "Lake" }, false: items.false,
    "0": { kind: "icon", svg: expect.stringContaining(`width="${MEDIA_SIZE_PX[size]}"`) },
  } });
  expect(group.serverAttrs!(raw, node)).toEqual({ "data-l2-place": place, "data-l2-size": size,
    ...(bleed && { "data-l2-bleed": "" }), ...(tile_size && { "data-l2-tile": tile_size }) });
  const preview = group.previewMarkup!(raw, node, html);
  expect(preview).toContain(`width="${px}" height="${px}" alt="Lake"`);
  expect(preview).toBe(groups[0]!.previewMarkup!({ ...expected, items }, node, html));
  expect(answerMediaPreviewCss([{ type: "Stack", children: [node] }], false, undefined, undefined, undefined, mappings))
    .toContain(mediaCss(!!tile_size));
  expect(node).toStrictEqual(before);
  expect(node.props.dyn.answer_media).toBe(raw);
  expect(raw.items).toBe(savedItems);
  expect(engine(node)).toBe(decision);
}

it("validates the answer picture placement written by the current mappings", () => {
  const group = answerMediaGroup();
  for (const type of ["ButtonAnswerGroup", "MultiChoiceCardGroup", "ImageCardAnswerGrid"]) {
    const draft = { components: [part({ place: "left", size: "m", items }, {}, type)] };
    const saved = writePartEdits(draft, partLookEdits({}, draft)) as typeof draft;
    const node = saved.components[0]!, media = node.props.dyn.answer_media;
    expect(node.look.answer_picture).toMatchObject({ "place.order": "before" });
    expect(media).not.toHaveProperty("place");
    expect(group.validate(media, node)).toEqual([]);
    expect(group.project(media, node)).toMatchObject({ place: "left", size: "m" });
  }
});

it("recovers the inspector's three leaves on ordinary questions across placements and media sizes", () => {
  for (const [type, entry, role] of [["ButtonAnswerGroup", "part-choice", "answer_picture"],
    ["IconCardAnswerGrid", "part-choice", "answer_picture"], ["MultiChoiceCardGroup", "part-multi-select", "answer_card"],
    ["ImageCardAnswerGrid", "part-picture-answers", "answer_picture"]] as const) {
    const mappings = candidates(entry, role);
    expect(declareElements(entry).some(e => e.role === role)).toBe(true);
    for (const row of mappings) {
      expect(bindingEvidence(row)?.paths).toEqual(row.binding.owns);
      expect(bindingProblems(row)).toEqual([]);
      expect(lookKeyOffered(role, row.look[0]!)).toBe(true);
    }
    for (const [place, position] of Object.entries(order)) {
      for (const size of Object.keys(MEDIA_SIZE_PX) as (keyof typeof MEDIA_SIZE_PX)[]) {
        const look = { [role]: { "place.order": position, "size.width": `${MEDIA_SIZE_PX[size]}px`, "place.bleed": true } };
        check(part({ items }, look, type), mappings, { place, size, bleed: true });
      }
    }
  }
});

it("keeps tile presets, exact axes and the axis-only layout independent of media size", () => {
  const mappings = candidates("part-picture-answers"), type = "ImageCardAnswerGrid";
  const axes = { tile_width: 121, tile_height: 83 };
  for (const tile_size of Object.keys(TILE_SIZE_PX) as TileSize[]) {
    check(part({ items, tile_size, ...axes }, { answer_picture: values }, type), mappings, { ...layout, tile_size, ...axes });
  }
  check(part({ items, ...axes }, { answer_picture: values }, type), mappings, { ...layout, ...axes, tile_size: "fill_row" });
  const raw = { tile_size: "small", items };
  expect(answerMediaGroup(mappings).serverAttrs!(raw, part(raw, {}, type))).toEqual({ "data-l2-tile": "small" });
});

it("recovers either required leaf or bleed alone without overriding stored siblings", () => {
  for (const key of ["place", "size", "bleed"] as const) {
    const raw: Record<string, unknown> = { ...layout, items };
    delete raw[key];
    const row = rows.find(r => r.binding.owns![0] === "props.dyn.answer_media." + key)!;
    const target = row.look[0]! as keyof typeof values;
    const node = part(raw, { answer_picture: { [target]: values[target] } });
    expect(shownField(row, node, node.look)?.stored).toBe(layout[key]);
    check(node, [row], layout);
  }
  const local = { place: "left", size: "s" } as const;
  check(part({ ...local, items }, { answer_picture: { ...values, "place.bleed": false } }), rows, local);
});

it("keeps missing, unsupported and explicitly invalid fields subject to the original validation", () => {
  const group = answerMediaGroup(rows);
  const absent = { ...part({}, { answer_picture: values }), props: {} };
  expect(engine(absent)).toBe("classic");
  expect(group.project(undefined, absent)).toBeUndefined();
  expect(answerMediaPreviewCss([absent], false, undefined, undefined, undefined, rows)).not.toContain(mediaCss());
  expect(absent.props).toEqual({});
  expect(engine(absent)).toBe("classic");
  for (const [raw, look, path, type] of [
    [undefined, values, ""], [null, values, ""], [{ items }, {}, "place"],
    [{ items, size: "s" }, values, "place", "ImageCardAnswerGrid"], [{ items }, { ...values, "size.width": "37px" }, "size"],
    [{ items, place: null }, values, "place"], [{ items, size: "bad" }, values, "size"],
    [{ items, bleed: false }, values, "bleed"], [{ items, tile_width: 0 }, values, "tile_width"],
    [{ items, size: "l" }, { "place.order": "invalid" }, "place"], [{ place: "left", tile_size: "small" }, values, "tile_size", "TwoButtonYesNo"],
    [{ items: { missing: items.a } }, values, "items.missing"], [{ place: "top" }, values, "place", "TwoButtonYesNo"],
  ] as const) {
    const node = part(raw ?? {}, { answer_picture: look }, type);
    expect(group.validate(raw, node)).toMatchObject([{ code: "invalid_answer_media", path }]);
    expect(group.project(raw, node)).toBeUndefined();
    expect(group.serverAttrs!(raw, node)).toEqual({});
    expect(group.previewMarkup!(raw, node, html)).toBe(html);
  }
});

it("reopens a mapped save and drops unchanged echoes without storing another copy", () => {
  const original = part({ ...layout, items }, {});
  const edits = rows.map((row, i) => ({ row, value: [layout.place, layout.size, layout.bleed][i], nodePath: [0] }));
  const saved = writePartEdits({ components: [original] }, edits, rows);
  const node = part({ items }, { answer_picture: values });
  expect(saved).toEqual({ components: [node] });
  const opened = partReadBack(saved, rows) as typeof saved;
  expect(opened).toEqual({ components: [{ ...original, look: node.look }] });
  expect(validateSectionContent(opened).errors).toEqual([]);
  const clean = partWithoutEchoes(saved, opened, rows);
  expect(clean).toEqual({ components: [node] });
  const stored = (clean.components as typeof node[])[0]!;
  check(stored, rows, layout);
  expect(engine(stored)).toBe(engine(original));
});
