import { expect, it } from "vitest";
import { observePair } from "../scripts/looks-copy/observe";
import { buildProposalV1 } from "../scripts/looks-copy/to-v1";
import type { Box, CaptureCard, Inv, InvRow, ObsRow } from "../scripts/looks-copy/types";
import { planProposal } from "../src/admin/leadgen/looks-copy/save-plan";
import type { LookShape } from "../src/admin/leadgen/looks-copy/types";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";

const row = (tag: string, box: Box, attrs: Partial<InvRow> = {}): InvRow => ({ tag, box, ...attrs });
const part = (type: string, index = 0) => ({
  da: `data-component-type=${type} data-lg-part=${type}:${index}`,
  anc: "[data-lg-section-id=quote]",
});
const title = (t: string, y: number, index = 0) =>
  row("h1", [22, y, 368, 31], { t, lc: "lg-headline", ...part("QuestionHeadline", index) });
function card(rows: InvRow[], width = 412, picked?: InvRow[]): CaptureCard {
  const inv = (rows: InvRow[]): Inv => ({ rows, iw: width, sw: width, ih: 860, sh: 860, bodyBg: "#FFFFFF", htmlBg: "#FFFFFF" });
  return { n: "quote", key: "quote", inv: inv(rows), picks: picked && [{ what: "click Quarterly", inv: inv(picked) }] };
}
const observe = (a: InvRow[], b: InvRow[], w = 412) => observePair(card(a, w), card(b, w), w);
function copy(rows: ObsRow[]) {
  const { proposal, v1, issues } = buildProposalV1(rows, {
    funnel: "quote", shape: LOOK_SHAPE as unknown as LookShape, visible: r => r.orig !== r.ours,
  });
  expect(issues).toEqual([]);
  const plan = planProposal(v1, { funnelId: "quote" });
  const local = (role: string, index = 0) => plan.find(p => p.part?.partIndex === index && p.role === role)?.changes ?? {};
  return { ...v1, local, rules: proposal.rules };
}

it("copies visual sizes, confirmed choice rings, overlapping sheets and first gaps only onto their measured owners", () => {
  // Insurance quote. A single brand image replaces an entire disk and vector, far from its original centre.
  const vehicles = (ours: boolean) => [
    title("Find cover", 19),
    row("img", [22, 57, 368, 243], { lc: "lg-image-block-img", fit: "cover", ...part("ImageBlock") }),
    title("Vehicle", 320, 1),
    row("img", [83, 362, 246, ours ? 243 : 91], { lc: "lg-card-img", ...part("ImageCardAnswerGrid") }),
    title("Manufacturer", ours ? 620 : 463, 2),
    ...ours ? [row("img", [22, 667, 368, 243], { lc: "lg-card-img", ...part("ImageCardAnswerGrid", 1) })]
      : [row("div", [169, 505, 74, 74], { bg: "#335577", br: "50%" }), row("svg", [186, 522, 40, 40])],
    title("Next vehicle", ours ? 919 : 589, 3),
  ];
  const fleet = copy(observe(vehicles(false), vehicles(true)));
  expect.soft(fleet.local("picture")).toMatchObject({ "size.height": "243px", "size.min_height": 243 });
  expect.soft(fleet.local("answer_picture")).toMatchObject({ "size.width": "246px", "size.height": "91px", "size.min_height": 91 });
  expect.soft(fleet.local("answer_picture", 1)).toMatchObject({ "size.width": "74px", "size.height": "74px", "size.min_height": 74 });
  const ambiguous = vehicles(false);
  ambiguous.splice(-1, 0, row("svg", [90, 522, 40, 40]));
  expect.soft(copy(observe(ambiguous, vehicles(true))).local("answer_picture", 1)["size.height"]).toBeUndefined();
  const compare = observe([
    title("Compare trims", 19), row("img", [22, 61, 368, 117]), row("img", [22, 61, 368, 117]),
    row("div", [189, 102, 34, 34], { bg: "#FFFFFF", br: "50%" }), row("svg", [198, 111, 16, 16]),
  ], [
    title("Compare trims", 19), row("div", [22, 61, 368, 243], { lc: "lg-image-block", ...part("ImageBlock") }),
    ...[61, 304].map(y => row("img", [22, y, 368, 243], {
      anc: "[data-lg-compare=] < lg-image-block[data-component-type=ImageBlock,data-lg-part=ImageBlock:0] < [data-lg-section-id=quote]",
    })),
  ]);
  expect.soft(compare.filter(r => r.prop === "picture.size").map(r => r.orig)).toEqual(["368x117"]);
  const photo = compare.find(r => r.prop === "picture.size")!;
  expect.soft(copy([photo, { ...photo, orig: "368x96" }]).local("picture")).toEqual({});
  expect.soft(copy([{ ...photo, orig: "368x99999" }]).local("picture")).toEqual({});

  // Business loan terms. Only the picked list grows a dot. A second group on the same page uses pills.
  const terms = (ours: boolean, picked: boolean, right = false) => [
    ...["Quarterly", "Yearly"].flatMap((t, i) => {
      const y = 101 + i * 76, x = right ? 351 : 39;
      const button = row("button", [22, y, 368, 62], { bg: "#ECF2FE", br: "13px" });
      return ours ? [{ ...button, t, lc: "lg-btn-answer", anc: "lg-answer-group[data-component-type=ButtonAnswerGroup,data-lg-part=ButtonAnswerGroup:0] < [data-lg-section-id=quote]" }]
        : [button, row("span", [81, y + 17, 216, 28], { t }),
          row("div", [x, y + 20, 22, 22], { b: "1/1/1/1 solid #102030", br: "50%" }),
          ...picked && !i ? [row("span", [x + 6, y + 26, 10, 10], { bg: "#336699", br: "50%" })] : []];
    }),
    row("button", [22, 311, 143, 45], { t: "Flexible", lc: "lg-btn-answer", br: "50%", ...part("ButtonAnswerGroup", 1) }),
  ];
  const choices = (picked: boolean, right = false) => observePair(
    card(terms(false, false, right), 412, terms(false, picked, right)), card(terms(true, false), 412, terms(true, true)), 412);
  const loan = copy(choices(true));
  expect.soft(loan.local("answer_tick")).toMatchObject({ "place.order": "before", "size.width": "22px", "size.height": "22px" });
  expect.soft(copy(choices(true, true)).local("answer_tick")["place.order"]).toBe("after");
  expect.soft(loan.local("answer_tick", 1)).toEqual({});
  expect.soft(loan.theme.answer_tick).toBeUndefined();
  expect.soft(copy(choices(false)).local("answer_tick")).toEqual({});
  const native = row("input", [39, 121, 22, 22], { role: "radio" });
  const radio = observePair(card([...terms(false, false), native], 412, [...terms(false, true), native]),
    card(terms(true, false), 412, terms(true, true)), 412);
  expect.soft(radio.some(r => r.prop.startsWith("circle."))).toBe(false);

  // Security quote. Measure the sheet once, including the signed distance to the photo's bottom.
  const summary = (ours: boolean, painted = true) => [
    row("img", [0, 0, 412, 272], { lc: "lg-image-block-img", ...part("ImageBlock") }),
    row("div", ours ? [22, 260, 368, 280] : [0, 241, 412, 463], {
      ...painted && { bg: "#FFFFFF", br: "23px/0px" }, pad: ours ? "8/12/8/12" : "29/33/15/33",
      ...ours && { lc: "lg-stack", ...part("Stack") },
    }),
    title("Alarm package", 282), row("p", [34, 324, 322, 51], { t: "Monitoring included", ...part("Subheadline") }),
    row("button", [22, 788, 368, 48], { t: "Get a quote", pos: "fixed", ...part("ContinueButton") }),
  ];
  const sheet = copy(observe(summary(false), summary(true)));
  expect.soft(sheet.local("group_box")).toMatchObject({
    "size.width": "412px", "place.above": -31, "box.pad.top": 29, "box.pad.left": 33, "box.pad.right": 33, "box.pad.bottom": 15,
  });
  expect.soft(sheet.local("group_box")["size.height"]).toBeUndefined();
  expect.soft(sheet.theme.group_box?.["place.above"]).toBeUndefined();
  expect.soft(copy(observe(summary(false, false), summary(true))).local("group_box")["place.above"]).toBeUndefined();
  const inset = summary(false);
  inset[1]!.box = [22, 276, 368, 280];
  expect.soft(observe(inset, summary(true)).some(r => r.prop.startsWith("sheet."))).toBe(false);

  // The outer title owns one inset. A real band keeps the existing band gap. An unresolved band must wait.
  const intro = (y: number, width: number) => [
    row("h1", [(width - 368) / 2, y, 368, 49], { lc: "lg-headline", ...part("QuestionHeadline"), pad: "9/0/9/0" }),
    row("span", [(width - 368) / 2, y + 9, 368, 31], { t: "Working capital", anc: "lg-headline[data-component-type=QuestionHeadline,data-lg-part=QuestionHeadline:0] < [data-lg-section-id=quote]" }),
    title("Loan term", 160, 1),
  ];
  const small = intro(37, 412), now = intro(76, 412);
  const first = copy([...observe(small, now), ...observe(intro(53, 1056), intro(85, 1056), 1056)]);
  expect.soft(first.local("headline")).toMatchObject({ "place.above": 37, "place.above@desktop": 53 });
  expect.soft(first.local("headline", 1)["place.above"]).toBeUndefined();
  const band = row("div", [0, 0, 412, 44], { da: "data-frame-region=progress", lc: "lg-frame-progress" });
  const step = row("span", [22, 9, 156, 21], { t: "Terms", anc: "lg-frame-progress" });
  const withBar = observe([band, step, ...intro(61, 412)], [band, step, ...now]);
  expect.soft(withBar.find(r => r.prop === "space.above" && r.el === "headline")?.orig).toBe("17px");
  expect.soft(copy(withBar).local("headline")["place.above"]).toBeUndefined();
  const centered = { ...row("div", [0, 0, 412, 860]), disp: "flex column j:center" };
  for (const previous of [band, centered, title("Unpaired", 3), row("div", [0, 0, 412, 860], { pos: "fixed", role: "dialog" })])
    expect.soft(copy(observe(small, [previous, ...now])).local("headline")["place.above"]).toBeUndefined();
  const collapsed = row("div", [22, 0, 368, 0], part("TextBlock"));
  expect.soft(copy(observe(small, [collapsed, ...now])).local("headline")["place.above"]).toBe(37);

  // Energy quote. The bar host contains a variable fill, and two coincident SVGs draw a single trend.
  const energy = (ours: boolean) => [
    title("Energy use", 27),
    row("div", [22, 71, 368, ours ? 246 : 49], { role: "img", ...ours && { lc: "lg-dyn-visual lg-dyn-visual--bars", ...part("Visual"), anc: "[data-lg-dyn=Visual] < [data-lg-section-id=quote]" } }),
    row("div", [22, 76, 368, 7], { bg: "#EDEDED" }), row("div", [22, 76, ours ? 137 : 85, 7], { bg: "#34679A" }),
    title("Annual trend", ours ? 337 : 128, 1),
    ...Array.from({ length: ours ? 2 : 1 }, () => row("svg", ours ? [22, 380, 246, 246] : [22, 167, 368, 153], {
      anc: "lg-dyn-visual.lg-dyn-visual--line < [data-lg-dyn=Visual,data-lg-part=Visual:1] < [data-lg-section-id=quote]",
    })),
    row("input", [22, 700, 368, 37], { role: "slider", ...part("NumberRangeQuestion") }),
  ];
  const quote = copy(observe(energy(false), energy(true)));
  expect.soft(quote.local("chart_drawing")).toMatchObject({ "size.width": "fill", "size.height": "49px", "size.min_height": 49 });
  expect.soft(quote.local("chart_drawing", 1)).toMatchObject({ "size.width": "fill", "size.height": "153px", "size.min_height": 153 });
  expect.soft(quote.rules.filter(r => r.role.includes("chart drawing") && r.prop === "picture.size")).toEqual([]);
  expect.soft(quote.parts.some(p => p.partType === "NumberRangeQuestion")).toBe(false);
  const tracksOnly = (ours: boolean) => energy(ours).filter(r => r.role !== "img");
  expect.soft(copy(observe(tracksOnly(false), tracksOnly(true))).local("chart_drawing")).toEqual({});
});
