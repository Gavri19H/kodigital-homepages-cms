import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { FORMAT_DEFS, formatValue, UNIT_LABEL_FORMAT } from "../src/public/leadgen/dynamic/l1/formats";
import { varsOption } from "../src/public/leadgen/dynamic/l1/vars-option";
import { resolveSource } from "../src/public/leadgen/dynamic/l11/server/build";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

// N-4 and N-16 (post-release plan section 6). The live walk funnel joins the chosen
// pain words with the locale joiner (controller.ts:1551: ' and ', ' y ', '、') and
// sends weightUnit 'lb' for the lbs unit (runtime.ts:290 and :555).
const english = { locale: "en-US" };
const pain = [
  { value: "knee_pain", label: "knees" }, { value: "back_pain", label: "back" }, { value: "joint_pain", label: "joints" },
];

describe("N-4 list formats", () => {
  it("offers the two list styles for choice values and the unit spelling for text values", () => {
    const offered = (id: string) => FORMAT_DEFS.find(def => def.id === id);
    expect(offered("list")).toEqual({ id: "list", label: "A, B and C", for: ["choice"] });
    expect(offered("list_each")).toEqual({ id: "list_each", label: "A and B and C", for: ["choice"] });
    // Shared pickers without spelling inputs never offer the unit spelling.
    expect(offered("unit_label")).toBeUndefined();
    expect(UNIT_LABEL_FORMAT).toEqual({ id: "unit_label", label: "Unit name, your spelling", for: ["text"] });
  });

  it.each([
    ["list", ["knee_pain"], "knees"],
    ["list", ["knee_pain", "back_pain"], "knees and back"],
    ["list", ["knee_pain", "back_pain", "joint_pain"], "knees, back and joints"],
    ["list_each", ["knee_pain", "back_pain", "joint_pain"], "knees and back and joints"],
    ["list: y ", ["knee_pain", "back_pain", "joint_pain"], "knees, back y joints"],
    ["list_each:、", ["knee_pain", "back_pain", "joint_pain"], "knees、back、joints"],
    ["list_each:", ["knee_pain", "back_pain"], "knees and back"],
    ["list", [], ""],
    ["list", "back_pain", "back"],
    ["list", ["typed"], "typed"],
  ])("%s joins %j as %j", (format, value, text) => {
    expect(formatValue(value, format, { ...english, choices: pain })).toBe(text);
  });

  it("joins plain values without choices", () => {
    expect(formatValue(["a", 2, true], "list", english)).toBe("a, 2 and true");
    expect(formatValue(["a", "b"], "list_each: or ", english)).toBe("a or b");
  });

  it("fills visitor text through the built l1 pack with the question's own and Other labels", () => {
    const node = {
      type: "MultiChoiceCardGroup", question_id: "barriers", question_key: "barriers", internal_field: "physical_barriers",
      props: { other: { enabled: true, choices: [{ value: "hips", label: "hips" }] } }, choices: pain,
    };
    const runtime = runInNewContext(LG_DYN_ENGINE_JS + "\n" + LG_DYN_PACKS.l1!.js + "\nwindow.__LG_DYN__", {
      window: {}, document: miniDocument("<html><body></body></html>"), HTMLElement: MiniNode, CSS: { escape: String },
    });
    const answers = { physical_barriers: ["knee_pain", "back_pain", "hips"] };
    runtime.c("boot", { config: { sections: [{ components: projectSectionComponents([node as never]) }] },
      answers: () => answers, sectionEl: () => null });
    const spans = {
      a: { var: "answer:barriers", format: "list" }, b: { var: "answer:barriers", format: "list_each" },
      c: { var: "answer:barriers", format: "list_each:、" },
    };
    const text = (raw: string) => runtime.c("formatText", raw, { dyn: { vars: { spans } } });
    expect(text("for your {{v:a}}.")).toBe("for your knees, back and hips.");
    expect(text("for your {{v:b}}.")).toBe("for your knees and back and hips.");
    expect(text("{{v:c}}")).toBe("knees、back、hips");
    answers.physical_barriers = ["joint_pain"];
    expect(text("for your {{v:a}}.")).toBe("for your joints.");
  });
});

describe("N-16 unit spelling", () => {
  it.each([
    ["unit_label:lbs=lb", "lbs", "lb"],
    ["unit_label:lbs=lb", "kg", "kg"],
    ["unit_label:kg=kilograms/lbs=pounds", "kg", "kilograms"],
    ["unit_label:kg=kilograms/lbs=pounds", "lbs", "pounds"],
    ["unit_label", "lbs", "lbs"],
    ["unit_label:=x/lbs", "lbs", "lbs"],
  ])("%s writes %s as %s", (format, value, text) => {
    expect(formatValue(value, format, english)).toBe(text);
  });

  it("sends the operator's spelling from the real connector field builder", () => {
    const source = { template: "{{v:s1}}", spans: { s1: { var: "ready:unitlabel_weight_kg", format: "unit_label:lbs=lb" } } };
    const ctx = (unit: string) => ({
      envelope: { event_id: "e1", moment: "lead", ts: 0, test: false } as never,
      values: { "ready:unitlabel_weight_kg": unit }, page: {},
    });
    expect(resolveSource(source, ctx("lbs"))).toBe("lb");
    expect(resolveSource(source, ctx("kg"))).toBe("kg");
  });

  it("keeps the 32-character format ID and bounds the operator's words", () => {
    const span = (format: string) => varsOption.validate({ spans: { s1: { var: "ready:unitlabel_weight_kg", format } } }, {});
    const refused = (message: string) => [{ path: "spans.s1.format", code: "invalid_span_format", message }];
    expect(span("unit_label:kg=kilograms/lbs=pounds")).toEqual([]);
    expect(span("list: y ")).toEqual([]);
    expect(span("list_each:" + "y".repeat(20))).toEqual([]);
    expect(span("x".repeat(32))).toEqual([]);
    expect(span("x".repeat(33))).toEqual(refused("Use up to 32 characters for the span format."));
    expect(span("x".repeat(33) + ":y")).toEqual(refused("Use up to 32 characters for the span format."));
    expect(span("list_each:" + "y".repeat(21))).toEqual(refused("Use 1 to 20 characters for the joining word."));
    expect(span("list:")).toEqual(refused("Use 1 to 20 characters for the joining word."));
    const unit = "Write each unit as name=spelling, up to 20 characters per spelling and 64 in all.";
    expect(span("unit_label:kg=" + "k".repeat(20) + "/lbs=" + "p".repeat(20))).toEqual([]);
    expect(span("unit_label:kg=" + "k".repeat(21))).toEqual(refused(unit));
    expect(span("unit_label:" + ["a", "b", "c", "d"].map(name => name + "=" + "s".repeat(15)).join("/"))).toEqual(refused(unit));
    expect(span("unit_label:=x/lbs")).toEqual(refused(unit));
    expect(span("money:anything")).toEqual(refused("Only the list and unit name formats take your own words after a colon."));
  });
});
