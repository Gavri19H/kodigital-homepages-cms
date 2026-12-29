import { describe, it } from "vitest";
import { buildProposalV1, observeCopyPair } from "../scripts/looks-copy/to-v1";
import type { Box, CaptureCard, InvRow, ObsRow } from "../scripts/looks-copy/types";
import type { LookShape } from "../src/admin/leadgen/looks-copy/types";
import { buttonLookGroup } from "../src/public/leadgen/dynamic/l4/button-action";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";

const row = (tag: string, box: Box, attrs: Partial<InvRow> = {}): InvRow => ({ tag, box, ...attrs });
const part = (section: string, type: string, index = 0) => ({
  da: `data-component-type=${type} data-lg-part=${type}:${index}`,
  anc: `[data-lg-section-id=${section}]`,
});
const textOf = (node: FakeNode): string => node.textContent + node.children.map(textOf).join("");const widths = [390, 1280];
const height = 878;
function card(n: string, w: number, rows: InvRow[], sy = 0): CaptureCard {
  return { n, key: n, inv: { iw: w, sw: w, ih: height, sh: height + sy, sy, rows, bodyBg: "#FFFFFF", htmlBg: "#FFFFFF" } };
}
import { applyProposal, lookSaveBuilder } from "../scripts/looks-copy/apply-proposal";
import { pickMotion } from "../scripts/looks-copy/runner/walker";
import { having, type FakeNode } from "./helpers/dyn-look-s6-dom";
import { partLookSheet, themeLookSheet } from "../src/public/leadgen/look/css";
import { ADMIN, FUNNEL, SEC, routerFetch, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { operator, section, studio, type DB } from "./helpers/dyn-t428-copy";
import { report } from "./helpers/dyn-t428-screen";

function build(rows: ObsRow[]) {
  return buildProposalV1(rows, { funnel: FUNNEL, shape: LOOK_SHAPE as unknown as LookShape,
    visible: r => r.orig !== r.ours });
}
  const gradient = "linear-gradient(to bottom, transparent, #FFFFFF 37px)";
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
      return observeCopyPair(ref, ours, w);
    });

const fade = () => steps(SEC.a, { fade: true }).filter(r => /^(fade|pin)\./.test(r.prop));
const pinned = () => fade().filter(r => r.prop.startsWith("pin."));
function off() {
  return widths.flatMap(w => {
    const button = (bg: string) => row("button", [23, 680, w - 46, 56], {
      ...part(SEC.a, "ContinueButton", 1), lc: "lg-btn lg-continue", t: "Continue", bg, c: "#FFFFFF", dis: true, op: 0.6,
    });
    return observeCopyPair(card(SEC.a, w, [button("#61758A")]), card(SEC.a, w, [button("#888888")]), w)
      .filter(r => r.prop === "state.off");
  });
}

// S6 B6 samples. The clock for a pick starts with the answer press.
// A separate exit trace keeps the entry sample out of the hold calculation.
const delays = [[SEC.b, 450], [SEC.c, 850]] as const;
function answers() {
  return delays.flatMap(([id, delay]) => widths.flatMap(w => {
    const labels = ["Answer A", "Answer B", "Answer C"];
    const items = labels.map((t, i) => row("button", [20, 200 + i * 80, w - 40, 68],
      { t, bg: "#FFFFFF", ...part(id, "ButtonAnswerGroup"), anc: "lg-answer-group " + part(id, "ButtonAnswerGroup").anc }));
    const ref = card(id, w, items), ours = card(id, w, items.map((b, i) => ({ ...b,
      box: [20 + (i % 2) * 180, 200 + Math.floor(i / 2) * 80, 168, 68] as Box })));
    const epoch = 1798525462552;
    const motion = pickMotion([0, delay, delay + 150, delay + 300].map((ms, i) =>
      [epoch + ms, Object.fromEntries(items.map(b => ['button "' + b.t + '"', [[1, 1, .5, 0][i], ...b.box]]))]),
      epoch, delay + 301);
    ref.picks = [Object.assign({ what: labels[0]!, inv: ref.inv }, { motion })];
    ours.picks = [{ what: labels[0]!, inv: ours.inv }];
    return observeCopyPair(ref, ours, w);
  }));
}

function populate(db: DB) {
  const update = db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?");
  const components = ["skip", "next"].map(question_id => ({ id: question_id, type: "ContinueButton",
    question_id, props: { label: "Continue", dyn: { stick: { to: "bottom" } } } }));
  update.run(JSON.stringify({ components }), SEC.a);
  for (const [id] of delays) update.run(JSON.stringify({ components: [{ type: "ButtonAnswerGroup",
    question_id: "choose", id: "choose", internal_field: "choice_" + id.slice(-2), answer_type: "enum",
    choices: ["A", "B", "C"].map(value => ({ label: "Answer " + value, value, analytics_id: value })) }] }), id);
}

function sheet(theme: ReturnType<typeof build>["v1"]["theme"]) {
  return themeLookSheet("#lg-funnel-root", { funnel: theme }, { desktopMin: "768px" });
}
function timing(db: DB, exit: boolean) {
  const issues: string[] = [];
  const theme = JSON.parse(String(storedState(db).funnels[0]!.theme_json ?? "{}"));
  for (const [id, ms] of delays) {
    const node = section(db, id).components[0];
    const cfg = node.props?.dyn?.after_answer;
    if (exit) {
      const css = partLookSheet("#lg-funnel-root", [node], { desktopMin: "768px" });
      if (!css.includes("animation:lg-answer-exit 300ms linear " + (ms - 300) + "ms") || !css.includes("to{opacity:0}"))
        issues.push("missing selected answer fade for " + ms);
    }
    const look = { ...theme?.looks?.answer_card, ...node.look?.answer_card };
    if (exit ? look["motion.out.type"] !== "fade" || look["motion.out.duration_ms"] !== 300 :
        cfg?.then !== "move_after" || cfg.delay_ms !== ms)
      issues.push(id.slice(-2) + " saw " + JSON.stringify(exit ? look : cfg) + " expected " + (exit ? "motion.out fade 300 ms" : "move_after " + ms));
  }
  return issues;
}

describe("piece 6", () => {
  const traces = answers();
  for (const width of widths) {
    for (const [name, exit] of [["T428.2-4 P08:CT-X44", false], ["T428.2-5 P08:ST-027", true]] as const)
      it(name + " " + width, async () => {
        const db = seed();
        try {
          populate(db);
          const { v1, issues } = build(traces.filter(r => r.width === width));
          if (!(await operator(db, v1)).ok) issues.push("Operator refused the answer proposal");
          report("Copy two answer holds and leave fades → apply", [...issues, ...timing(db, exit)]);
        } finally { db.close(); }
      });

    it("T428.2-8 P08:HO-111 " + width, async () => {
      const db = seed();
      try {
        populate(db);
        const hover = steps(SEC.a, { hover: "#426CA4" }).filter(r => r.prop === "state.hover.fill");
        const { v1, issues } = build([...hover, ...off(), ...pinned()]);
        await operator(db, v1);
        const theme = JSON.parse(String(storedState(db).funnels[0]!.theme_json ?? "{}"));
        const css = sheet(theme?.looks ?? {});
        for (const [selector, colour] of [[":hover", "#426CA4"], [":disabled", "#61758A"]] as const)
          if (!css.split("}").some(rule => rule.includes(selector) && rule.toUpperCase().includes(colour)))
            issues.push("expected published " + selector + " " + colour + " saw " + JSON.stringify(theme?.looks?.button));
        report("Copy hover and off at " + width + " → publish stylesheet", issues);
      } finally { db.close(); }
    });

    it("T428.2-10 P06:ST-115 " + width, async () => {
      const db = seed();
      try {
        populate(db);
        const { v1, issues } = build(fade());
        await operator(db, v1);
        const theme = JSON.parse(String(storedState(db).funnels[0]!.theme_json ?? "{}"));
        const bar = theme?.looks?.pinned_bar, css = sheet(theme?.looks ?? {});
        if (bar?.["box.overlay.height"] !== 93 || bar?.["box.overlay.stop"] !== 37 ||
            !css.split("}").some(rule => /::(before|after)/.test(rule) && /height:\s*93px/.test(rule) && rule.includes("37px")))
          issues.push("expected pinned fade 93px with solid stop 37px, saw " + JSON.stringify(bar) +
            " measured " + fade().filter(r => r.width === width && r.prop.startsWith("fade.")).map(r => r.orig));
        report("Measure bottom gradient → save → draw", issues);
      } finally { db.close(); }
    });
  }
});

describe("piece 7", () => {
  for (const width of widths) it("T428.2-9 P06:ST-114 " + width, async () => {
    const { v1, issues } = build(pinned());
    for (const path of ["Studio", "operator"]) {
      const db = seed();
      try {
        populate(db);
        if (path === "Studio") {
          const panel = await studio(db, v1);
          await panel.preview("after");
          await panel.save(undefined, true);
        } else await operator(db, v1);
        const [first, second] = section(db, SEC.a).components;
        const look = second.props.dyn?.button_look;
        if (first.props.dyn.button_look || second.props.dyn.stick?.to !== "bottom" ||
            Math.min(width - 2 * look?.inset_px, look?.max_width_px) !== Math.min(width - 46, 564) ||
            look?.max_width_px !== 564 || look.inset_px !== 23 || look.bottom_px !== 19 ||
            !look.fade || buttonLookGroup.serverAttrs!(look, {})["data-lg-pin-fade"] !== "")
          issues.push(path + " saw " + JSON.stringify(look) + " expected second Continue pinned 564/23/19 with fade");
      } finally { db.close(); }
    }
    report("Copy measured buttonSettings → Save → reload", issues);
  });

  for (const width of widths) it("T428.2-13 P08:CP-P11 " + width, async () => {
    const db = seed();
    try {
      populate(db);
      const rows = [...answers(), ...steps(SEC.a, { fade: true, hover: "#426CA4" }), ...off()];
      const { v1, issues } = build(rows);
      const initial = JSON.stringify(storedState(db));
      const dry = await applyProposal(v1, { funnelId: FUNNEL, admin: ADMIN, dryRun: true, build: lookSaveBuilder,
        fetch: routerFetch(db), log: () => {} });
      if (!dry.ok || dry.skipped.length || JSON.stringify(storedState(db)) !== initial)
        issues.push("dry run failed, skipped records or changed storage");
      const panel = await studio(db, v1);
      await panel.preview("before");
      await panel.preview("after");
      if (panel.message()) issues.push(panel.message());
      const after = panel.requests.at(-1);
      if (!after?.studio_canvas || !after.picture_editor || after.copy_looks?.pinned_bar?.["box.overlay.height"] !== 93)
        issues.push("After missing Studio pin or theme geometry");
      if (having(panel.root, "data-copy-exceptions")[0]?.parentNode?.tagName !== "DETAILS" ||
          having(panel.root, "data-copy-rules")[0]?.parentNode?.tagName !== "DETAILS" ||
          /ContinueButton|ButtonAnswerGroup|lgs_/.test(textOf(having(panel.root, "data-copy-exceptions")[0]!)))
        issues.push("expected folded changes with editor names");
      if (panel.writes().length) issues.push("preview wrote before Save");
      await panel.save();
      if (!panel.redraws() || !panel.canvas.content.components[1].props.dyn.button_look?.fade)
        issues.push("canvas did not receive saved pin");
      for (const [id] of delays) {
        const node = section(db, id).components[0];
        if (node.design_overrides?.columns !== 1 || node.look?.answer_card?.["size.width"] !== "fill")
          issues.push("expected one answer per row inside card");
      }
      issues.push(...timing(db, false), ...timing(db, true));
      const look = section(db, SEC.a).components[1].props.dyn?.button_look;
      if (!look?.fade || Math.min(width - 2 * look.inset_px, look.max_width_px) !== Math.min(width - 46, 564))
        issues.push("expected measured button width and fade, saw " + JSON.stringify(look));
      report("Two-width local walk → dry run → Save without typed values", issues);
    } finally { db.close(); }
  });
});

import { expect } from "vitest";
import { approved } from "./helpers/dyn-t428-copy";
import { one } from "./helpers/dyn-look-s6-dom";
it("describes theme rules in After without exceptions and a refused Save changes nothing", async () => {
  const db = seed();
  try {
    const p = approved();
    p.parts = [];
    p.counts.exceptions = p.counts.partKeys = 0;
    const before = storedState(db);
    const ui = await studio(db, p);
    await ui.preview("after");
    // The router may still be drawing after the harness has dispatched the request.
    await expect.poll(() => (one(ui.root, "data-copy-frame") as any).srcdoc, { timeout: 3000 }).toContain("Synthetic one");
    expect(ui.requests.at(-1).copy_looks.headline["text.size"]).toBe(28);
    expect(one(ui.root, "data-copy-preview-status").textContent).toMatch(/3 theme rules.*no exceptions/i);
    await ui.save("refused");
    expect(ui.status()).toContain("Not saved");
    expect(storedState(db)).toEqual(before);
  } finally { db.close(); }
});
