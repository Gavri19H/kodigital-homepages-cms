import { createContext, runInContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { varsOption } from "../src/public/leadgen/dynamic/l1/vars-option";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { ACTION_UNIT, EVENT_UNIT_CHOSEN } from "../src/public/leadgen/dynamic/shared/actions";
import { MiniNode, parseHtml } from "./helpers/mini-dom";

const vars = { spans: { s1: { var: "answer:dyn_pick" } } };
const rawText = "You picked {{v:s1}}";
const resultText: LeadgenComponentNode = {
  type: "TextBlock", question_id: "result_text", props: { role: "body", text: rawText, dyn: { vars } },
};
const pick: LeadgenComponentNode = {
  type: "ButtonAnswerGroup", question_id: "pick_question", question_key: "dyn_pick", internal_field: "picked_choice",
  answer_type: "enum", required: true, choices: [
    { label: "Alpha", value: "Alpha", analytics_id: "pick_alpha" },
    { label: "Beta", value: "Beta", analytics_id: "pick_beta" },
  ],
};

describe("L1 variable spans", () => {
  it("registers vars for every component and projects the frozen TextBlock shape", () => {
    expect(validateSectionContent({ components: [resultText] }).errors).toEqual([]);
    expect(dynOptionGroups().find(group => group.key === "vars")).toBe(varsOption);
    expect(varsOption).toMatchObject({ key: "vars", lane: "l1", forTypes: "*", packs: ["l1"] });
    expect(projectSectionComponents([resultText])).toEqual([{
      type: "TextBlock", question_id: "result_text", props: { role: "body", text: rawText }, dyn: { vars },
    }]);
  });

  it("accepts all four reference kinds and publishes only the span fields", () => {
    const key = "a".repeat(32);
    const spans = {
      [key]: { var: "answer:dyn_pick", format: "a".repeat(32) },
      ready_0: { var: "ready:today" }, c: { var: "calc:plan-2" }, t: { var: "timer:T_01", format: "" },
    };
    const value = { private: "draft", spans: { ...spans, c: { ...spans.c, private: "draft" } } };
    expect(varsOption.validate(value, resultText)).toEqual([]);
    expect(varsOption.project(value, resultText)).toEqual({ spans });
  });

  it("accepts an empty spans map and omits the option from the public component", () => {
    const empty = { spans: {} };
    const props = { role: "body", text: rawText };
    const cleared = { ...resultText, props: { ...props, dyn: { vars: empty } } };
    expect(varsOption.validate(empty, cleared)).toEqual([]);
    expect(varsOption.project(empty, cleared)).toBeUndefined();
    expect(projectSectionComponents([cleared])).toStrictEqual(projectSectionComponents([{ ...resultText, props }]));
  });

  it.each<[string, unknown, string]>([
    ["missing spans", {}, "spans"],
    ["a null group", null, "spans"],
    ["a spans array", { spans: [] }, "spans"],
    ["an empty key", { spans: { "": vars.spans.s1 } }, "spans."],
    ["an uppercase key", { spans: { A: vars.spans.s1 } }, "spans.A"],
    ["a long key", { spans: { ["a".repeat(33)]: vars.spans.s1 } }, `spans.${"a".repeat(33)}`],
    ["a missing span", { spans: { s1: null } }, "spans.s1.var"],
    ["a bare field name", { spans: { s1: { var: "picked_choice" } } }, "spans.s1.var"],
    ["a non-string format", { spans: { s1: { ...vars.spans.s1, format: 0 } } }, "spans.s1.format"],
    ["a long format", { spans: { s1: { ...vars.spans.s1, format: "x".repeat(33) } } }, "spans.s1.format"],
  ])("rejects %s at the affected field", (_reason, value, path) => {
    expect(varsOption.validate(value, resultText)).toMatchObject([{ path, message: expect.any(String) }]);
    expect(varsOption.project(value, resultText)).toBeUndefined();
  });
});

describe("L1 and L2 unit hand-off", () => {
  it("exports the shared unit action and event names", () => {
    expect(ACTION_UNIT).toBe("l2.unit");
    expect(EVENT_UNIT_CHOSEN).toBe("lg-dyn:unit-chosen");
  });

  it("chains formatText hooks in registration order when formatting a validation message", () => {
    const sandbox = createContext({ window: {} });
    const runtime: LgDynRuntime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
    const component = { type: "TextBlock", question_id: "height", props: {}, dyn: { vars } };
    const message = "Enter at most {{v:s1}} cm.";
    expect(runtime.c("formatText", message, component)).toBe(message);

    runInContext(LG_DYN_PACKS.l1!.js, sandbox);
    vi.spyOn(runtime, "vars").mockReturnValue(100);
    const convert = vi.fn((text: string) => text.replace("100 cm", "1 m"));
    runtime.register("skip", { formatText: () => undefined });
    runtime.register("l2", { formatText: convert });

    expect(runtime.c("formatText", message, component)).toBe("Enter at most 1 m.");
    expect(convert).toHaveBeenCalledExactlyOnceWith("Enter at most 100 cm.", component);

    runtime.register("clear", { formatText: () => "" });
    expect(runtime.c("formatText", message, component)).toBe("");
  });
});

describe("the built L1 pack", () => {
  it.each(["before", "after"])("fills the later screen when the pack loads %s the first answer", load => {
    const badge: LeadgenComponentNode = {
      ...resultText, question_id: "badge", props: { ...resultText.props, role: "reassurance", icon: "✓" },
    };
    const authored = [[pick], [resultText, badge]];
    const sections = authored.map(parts => ({ components: projectSectionComponents(parts) }));
    const design = getFunnelDesign("default");
    const dom = parseHtml(authored.map((parts, index) =>
      `<section${index === 0 ? "" : " hidden"}>${renderSectionComponents(parts, design)}</section>`).join(""));
    const pages = dom.querySelectorAll("section");
    for (const host of dom.querySelectorAll("[data-question-id]")) Object.assign(host, { dataset: {} });

    const sandbox = createContext({ window: {}, CSS: { escape: String }, Node: { TEXT_NODE: 3 }, Element: MiniNode });
    const runtime = runInContext(LG_DYN_ENGINE_JS + "\nwindow.__LG_DYN__", sandbox);
    const register = vi.spyOn(runtime, "register");
    const pack = LG_DYN_PACKS.l1!;
    const answers: Record<string, unknown> = {};
    if (load === "before") runInContext(pack.js, sandbox);
    runtime.c("boot", { config: { sections }, answers: () => answers, sectionEl: (i: number) => pages[i] });
    answers.picked_choice = "Alpha";
    runtime.c("answer", "dyn_pick", "Alpha");
    if (load === "after") runInContext(pack.js, sandbox);

    expect(register).toHaveBeenCalledExactlyOnceWith("l1", expect.any(Object));
    const body = dom.querySelector('[data-question-id="result_text"]')!;
    const badgeText = dom.querySelector(".lg-badge-text")!;
    expect(body.textContent).toBe("You picked Alpha");
    expect(badgeText.textContent).toBe("You picked Alpha");

    answers.picked_choice = "Beta";
    runtime.c("answer", "dyn_pick", "Beta");
    expect(body.textContent).toBe("You picked Beta");
    expect(badgeText.textContent).toBe("You picked Beta");

    const answer = "<b>Alpha & Beta</b>";
    answers.picked_choice = answer;
    runtime.c("screenEnter", 1, sections[1], pages[1]);
    for (const target of [body, badgeText]) {
      expect(target.textContent).toContain(answer);
      expect(target.querySelector("b")).toBeNull();
      expect(target.all()).toEqual(target.querySelectorAll("span[data-lg-var]"));
    }
    expect(badgeText.textContent).toBe(body.textContent);
    expect(dom.querySelector(".lg-badge-icon")!.textContent).toBe("✓");

    answers.picked_choice = 0;
    expect(runtime.c("formatText", rawText, sections[1]!.components[0])).toBe("You picked 0");
    expect(runtime.c("formatText", rawText, sections[0]!.components[0])).toBe("You picked "); // L5b-04: no raw token reaches the visitor
  });
});
