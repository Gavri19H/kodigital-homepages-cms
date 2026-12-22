import { expect, it } from "vitest";
import { observePair } from "../scripts/looks-copy/observe";
import { buildProposalV1 } from "../scripts/looks-copy/to-v1";
import type { Box, CaptureCard, InvRow, ObsRow } from "../scripts/looks-copy/types";
import { stableStringify } from "../src/admin/leadgen/looks-copy/propose";
import { planProposal } from "../src/admin/leadgen/looks-copy/save-plan";
import type { LookShape, Observation } from "../src/admin/leadgen/looks-copy/types";
import { buttonLookGroup } from "../src/public/leadgen/dynamic/l4/button-action";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";

const row = (tag: string, box: Box, attrs: Partial<InvRow> = {}): InvRow => ({ tag, box, ...attrs });
const part = (section: string, type: string, index = 0) => ({
  da: `data-component-type=${type} data-lg-part=${type}:${index}`,
  anc: `[data-lg-section-id=${section}]`,
});
const widths = [414, 1136];
const height = 878;
function card(n: string, w: number, rows: InvRow[], sy = 0): CaptureCard {
  return { n, key: n, inv: { iw: w, sw: w, ih: height, sh: height + sy, sy, rows, bodyBg: "#FFFFFF", htmlBg: "#FFFFFF" } };
}
function copy(rows: ObsRow[], content?: Record<string, unknown>, visible = (r: Observation) => r.orig !== r.ours) {
  const { v1, issues } = buildProposalV1(rows, {
    funnel: "quote", shape: LOOK_SHAPE as unknown as LookShape, visible, content,
  });
  expect(issues).toEqual([]);
  planProposal(v1, { funnelId: "quote" });
  return v1;
}

it("copies car insurance footer bounds, backing fade and confirmed vehicle-year hover fills", () => {
  const gradient = "linear-gradient(to top, white, transparent)";
  const steps = (name: string, opts: { column?: boolean; fade?: boolean; match?: boolean; helper?: boolean;
    flow?: boolean; asymmetric?: boolean; stacked?: boolean; sameWidth?: boolean; legacy?: boolean; header?: boolean;
    hover?: string; oursHover?: string; partial?: boolean; missing?: boolean } = {}) =>
    widths.flatMap(w => {
      const sy = w === widths[0] ? 137 : 0;
      const edge = sy + height;
      const track = opts.column ? Math.min(w, 516) : w;
      const width = Math.min(track - 46, 564);
      const offset = opts.helper ? 61 : 19;
      const footer = row("div", [(w - track) / 2, edge - offset - 74, track, offset + 74], {
        pos: opts.flow ? undefined : opts.column ? "sticky z4" : "fixed z4", pad: "17/23/19/23",
        bgi: opts.fade ? gradient : undefined,
      });
      const label = "Continue to review your car insurance quote";
      const original = row("button", [(w - width) / 2 + (opts.asymmetric ? 13 : 0), edge - offset - 57, width, 57],
        { t: label, bg: "#19304A", anc: `[data-lg-section-id=${name}]` });
      const now = opts.match || opts.helper || opts.stacked || opts.sameWidth ? width : Math.min(w - 28, 493);
      const marker = part(name, "ContinueButton", 1);
      if (opts.legacy) marker.da = "data-component-type=ContinueButton data-question-id=quote";
      const button = row("button", [(w - now) / 2, edge - (opts.match ? offset : opts.stacked ? 76 : 9) - 57, now, 57], {
        ...marker, lc: "lg-btn lg-continue", bg: "#25384B", pos: opts.flow ? undefined : "fixed z6",
        da: marker.da + (opts.flow ? "" : " data-lg-pin=bottom") + (opts.fade && opts.match ? " data-lg-pin-fade=" : ""),
      });
      const year = row("select", [27, 210, 142, 41], { ...part(name, "DropdownQuestion"), t: "Vehicle year" });
      const words = row("span", [(w - 142) / 2, button.box[1] + 13, 142, 27], {
        t: label, lc: "lg-btn-label", anc: `lg-btn.lg-continue[${marker.da.replace(" ", ",")}] < ${marker.anc}`,
      });
      const top = { pseudo: 1, pos: "fixed", bgi: gradient, at: "0px,0px", h: "40px" };
      const ref = card(name, w, [...opts.header ? [
        row("section", [0, sy, w, height], { da: `data-lg-section-id=${name}` }),
        row("section::before", [0, sy, w, height], top),
      ] : [], year, footer, original,
        ...opts.helper ? [row("p", [(w - width) / 2, edge - 44, width, 21], { t: "Terms apply" })] : []], sy);
      const ours = card(name, w, [year, button, words, ...opts.stacked ? [
        row("button", [(w - now) / 2, edge - 66, now, 57], { ...part(name, "ContinueButton", 2),
          lc: "lg-btn lg-continue", pos: "fixed z6", t: "Save quote" }),
      ] : []], sy);
      if (opts.hover) {
        const t = label.slice(0, 40); // walker probe labels are shorter than inventory text
        ref.hover = [{ k: "button", t, rest: [original], hov: [{ ...original, bg: opts.hover }] }];
        if (!opts.missing) ours.hover = [{ k: "button", t, rest: opts.partial ? [] : [button, words],
          hov: [{ ...button, bg: opts.oursHover ?? "#355777" }, words] }];
      }
      return observePair(ref, ours, w);
    });

  // L4 settings are content suggestions per ContinueButton, separate from the validated look keys.
  const result = copy([...steps("model", { column: true, header: true }), ...steps("year", { fade: true }),
    ...steps("offset", { column: true, sameWidth: true }),
    ...steps("already", { match: true, fade: true }), ...steps("flow", { flow: true, fade: true }),
    ...steps("side", { asymmetric: true }), ...steps("stacked", { stacked: true }),
    ...steps("terms", { helper: true, fade: true })]);
  const settings = JSON.parse(stableStringify(result)).buttonSettings ?? [];
  const at = (section: string) => settings.find((s: { section: string }) => s.section === section);
  expect.soft(at("model"), "PIN column").toEqual({ card: "model", section: "model", partType: "ContinueButton", partIndex: 1,
    button_look: { max_width_px: 470, inset_px: 23, bottom_px: 19 } });
  expect.soft(at("year")?.button_look, "PIN fixed").toEqual({ max_width_px: 564, inset_px: 23, bottom_px: 19, fade: true });
  expect.soft(at("offset")?.button_look, "PIN preserve column when enabling sizing").toEqual({ max_width_px: 470, inset_px: 23, bottom_px: 19 });
  expect.soft(at("terms")?.button_look, "OFF without moving the helper").toEqual({ fade: true });
  expect.soft(at("stacked"), "PIN clearance includes a separate fixed action").toBeUndefined();
  expect.soft(settings).toHaveLength(4);
  expect.soft(result.theme.pinned_bar).toBeUndefined();
  for (const { button_look } of settings) expect(buttonLookGroup.validate(button_look, {})).toEqual([]);
  const attrs = buttonLookGroup.serverAttrs!(at("year")?.button_look, {});
  expect.soft(attrs["data-lg-pin-fade"], "OFF gradient").toBe("");
  expect.soft(attrs.style, "PIN drawn cap").toContain("--lg-pin-max:564px");
  expect.soft(buttonLookGroup.serverAttrs!(at("model")?.button_look, {})).not.toHaveProperty("data-lg-pin-fade");
  const older = steps("renewal", { legacy: true, fade: true });
  const stored = (...ids: string[]) => ({ renewal: { components: ids.map(question_id => ({ type: "ContinueButton", question_id })) } });
  expect.soft(JSON.parse(stableStringify(copy(older, stored("skip", "quote")))).buttonSettings,
    "PIN visible owner after a hidden Continue").toMatchObject([{ section: "renewal", partIndex: 1, button_look: { fade: true } }]);
  expect.soft(copy(older, stored("quote", "quote"))).not.toHaveProperty("buttonSettings");

  const hover = (phone: string, desktop: string) => [
    ...steps("vehicle", { hover: phone }).filter(r => r.width === widths[0]),
    ...steps("vehicle", { hover: desktop }).filter(r => r.width === widths[1]),
  ];
  const changed = hover("#426ca4", "#295487");
  expect.soft(copy(changed).theme.button, "A both widths").toMatchObject({
    "state.hover.fill": "#426CA4", "state.hover.fill@desktop": "#295487", "box.fill.colour": "#19304A",
  });
  const wide = copy(hover("#19304A", "#295487"));
  expect.soft(wide.theme.button?.["state.hover.fill@desktop"], "A desktop only").toBe("#295487");
  expect.soft(wide.theme.button?.["state.hover.fill"]).toBeUndefined();
  for (const desktop of [steps("vehicle", { hover: "#19304A" }), steps("vehicle")]) {
    const phoneOnly = copy([...changed.filter(r => r.width === widths[0]), ...desktop.filter(r => r.width === widths[1])]);
    expect.soft(phoneOnly.theme.button?.["state.hover.fill"]).toBeUndefined();
    expect.soft(phoneOnly.parts.some(p => p.key === "state.hover.fill"), "A base value would also change desktop").toBe(false);
  }
  for (const opts of [{ hover: "#19304A" }, { hover: "#426CA4", partial: true }, { hover: "#426CA4", oursHover: "#25384B" }]) {
    const unchanged = copy(steps("year", opts));
    expect.soft(Object.keys(unchanged.theme.button ?? {}).filter(k => k.startsWith("state.hover."))).toEqual([]);
    expect.soft(unchanged.parts.some(p => p.key.startsWith("state.hover."))).toBe(false);
  }
  const mixed = copy([...changed, ...steps("trim", { hover: "#19304A" })]);
  expect.soft(mixed.theme.button?.["state.hover.fill"]).toBeUndefined();
  expect.soft(mixed.theme.button?.["state.hover.fill@desktop"]).toBeUndefined();
  expect.soft(mixed.parts.filter(p => p.key.startsWith("state.hover.")).map(p => [p.section, p.key, p.value]))
    .toEqual([["vehicle", "state.hover.fill", "#426CA4"], ["vehicle", "state.hover.fill@desktop", "#295487"]]);
  const missing = copy([...changed, ...steps("trim", { hover: "#426CA4", missing: true })]);
  expect.soft(missing.theme.button?.["state.hover.fill"], "A incomplete probe cannot inherit a theme fill").toBeUndefined();
  const frozen = copy([...steps("make", { hover: "#446798" }), ...steps("trim", { hover: "#235789" })], undefined, () => false);
  expect.soft(frozen.parts.some(p => p.key === "state.hover.fill" && p.value !== frozen.theme.button?.[p.key]),
    "A older cause lists cannot contain the new property").toBe(true);
});

it("assigns business loan text and home security glyphs only to roles their parts draw", () => {
  const measure = (name: string, rows: InvRow[]) => observePair(card(name, 414, rows),
    card(name, 414, rows.map(r => ({ ...r, fs: "14px" }))), 414);
  const text = (index: number, cls: string, t: string, fs: string, lc?: string) =>
    row("span", [27, 82 + 52 * index, 360, 33], { t, fs, lc,
      anc: `${cls}[data-component-type=TextBlock,data-lg-part=TextBlock:${index}] < [data-lg-section-id=loan]` });
  const loan = measure("loan", [
    row("div", [0, 0, 414, 55], { lc: "lg-frame-progress", da: "data-frame-region=progress" }),
    row("span", [27, 11, 120, 21], { t: "Loan details", anc: "lg-frame-progress" }),
    text(0, "lg-category", "Loan options", "12px"),
    text(1, "lg-text-heading", "Your loan limit", "31px"),
    text(2, "lg-text-body", "Rates may vary", "17px"),
    text(3, "lg-text-heading", "Exclusions", "21px", "lg-text-hl"),
    text(4, "lg-text-li", "Fixed term", "15px"),
  ]);
  const labels = loan.filter(r => r.prop === "text.size" && r.partType === "TextBlock");
  expect.soft(labels.map(r => r.el), "K/BODY inherited roles").toEqual(["chip", "headline", "body text", "highlight", "body text"]);
  expect.soft(loan.find(r => r.prop === "space.above" && r.partIndex === 0), "K progress gap")
    .toMatchObject({ el: "chip", orig: "27px" });
  expect.soft(loan.find(r => r.prop === "space.above" && r.partIndex === 1)?.role).toBe("part-text › headline (below chip)");
  // Historical observations can name the wrong TextBlock variant. Its stored role resolves the target.
  const legacy = labels.slice(0, 3).map((r, i) => {
    const el = i === 1 ? "chip" : "body text";
    return { ...r, el, role: "part-text › " + el };
  });
  const content = { loan: { components: [{ type: "Stack", children: ["category_label", "heading", "body"]
    .map(role => ({ type: "TextBlock", props: { role } })) }] } };
  const saved = copy(legacy, content);
  expect.soft(saved.theme.headline?.["text.size"], "K heading classified as chip").toBe(31);
  expect.soft(saved.theme.chip?.["text.size"], "K category classified as body").toBe(12);
  expect.soft(saved.theme.body_text?.["text.size"], "BODY paragraph").toBe(17);
  expect.soft(copy([{ ...legacy[1]!, el: "body text", role: "part-text › body text" }], content).theme.headline?.["text.size"],
    "BODY heading classified as body").toBe(31);
  const bound = text(1, "lg-text-heading", "Net proceeds", "31px");
  bound.anc = bound.anc!.replace(",data-lg-part=TextBlock:1", "");
  const wrapped = copy(measure("loan", [bound]).filter(r => r.prop === "text.size"), content);
  expect.soft(wrapped.theme.headline?.["text.size"], "K wrapped heading after a hidden category").toBe(31);
  expect.soft(wrapped.theme.chip).toBeUndefined();

  // A hidden loan heading precedes a visible paragraph in older inventories without stored indexes.
  const rates = ["monthly", "annual", "variable"].flatMap(n => measure(n, [
    row("p", [27, 81, 360, 45], { t: "Your rate", fs: n === "variable" ? "23px" : "17px", lc: "lg-text-body",
      da: "data-component-type=TextBlock data-question-id=rate", anc: `[data-lg-section-id=${n}]` }),
  ])).filter(r => r.prop === "text.size");
  const variable = rates.find(r => r.origCard === "variable")!;
  const twoLayouts = [...rates, { ...variable, width: 1136, partIndex: 1 }];
  const uncertain = copy(twoLayouts);
  expect.soft(uncertain.theme.body_text?.["text.size"]).toBe(17);
  expect.soft(uncertain.parts.some(p => p.section === "variable"), "BODY unstable DOM order without content").toBe(false);
  const sparse = copy(twoLayouts, { variable: { components: [
    { type: "TextBlock", question_id: "intro", props: { role: "heading" } },
    { type: "Stack", children: [{ type: "TextBlock", question_id: "rate", props: { role: "body" } }] },
  ] } });
  expect.soft(sparse.parts, "BODY visible owner after hidden heading").toMatchObject([
    { section: "variable", partType: "TextBlock", partIndex: 1, role: "body_text", key: "text.size", value: 23 },
  ]);

  const alarm = measure("alarm", [
    row("span", [27, 112, 39, 39], { lc: "lg-card-icon", t: "🔔", fs: "18px", ...part("alarm", "MultiChoiceCardGroup") }),
    row("span", [77, 112, 208, 39], { lc: "lg-card-title", t: "Door sensor", ...part("alarm", "MultiChoiceCardGroup") }),
    row("span", [27, 158, 39, 39], { lc: "lg-l2-media", t: "🔑", fs: "18px", ...part("alarm", "MultiChoiceCardGroup") }),
    row("span", [77, 158, 208, 39], { lc: "lg-card-title", t: "Keypad", ...part("alarm", "MultiChoiceCardGroup") }),
    row("img", [27, 201, 125, 93], { lc: "lg-card-img", br: "9px", ...part("alarm", "ImageCardAnswerGrid") }),
    row("span", [172, 201, 183, 39], { lc: "lg-card-title", t: "Entry camera", ...part("alarm", "ImageCardAnswerGrid") }),
  ]);
  expect.soft(alarm.filter(r => r.prop === "picture.size" && r.partType === "MultiChoiceCardGroup").map(r => r.el),
    "I glyph enclosures").toEqual(["answer other picture", "answer other picture"]);
  const choices = copy(alarm);
  expect.soft(choices.theme.answer_picture?.["box.corners.all"], "I native picture corners").toBe(9);
  expect.soft(Object.keys(choices.theme.answer_picture ?? {}).filter(k => /^(size|text)\./.test(k)),
    "I glyph cannot size native images").toEqual([]);
  expect.soft(new Set(choices.parts.filter(p => p.role === "answer_picture").map(p => p.partType)))
    .toEqual(new Set(["ImageCardAnswerGrid"]));
});
