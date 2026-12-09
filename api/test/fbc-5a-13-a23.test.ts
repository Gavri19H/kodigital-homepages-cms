import { parse } from "postcss";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import {
  computedLayers, parseDom, rulesFor, specIfMatches, visiblePage, type Rule, type Viewport,
} from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const { css } = await vi.importActual<{ css: string }>("../src/public/leadgen/dynamic/l2/client/choice-look");
const { applySelectionClasses } = await vi.importActual<{
  applySelectionClasses(group: MiniNode, value: string): void;
}>("../src/public/leadgen/runtime/render");
beforeAll(() => registerDynamicLanes([l2]));
afterAll(__resetDynamicRegistryForTests);

// The four answers from the recorded walk-fit weight goal. The browser spec
// reads the original config, including its kg/lbs labels, when it seeds the CMS.
const goal: LeadgenComponentNode = {
  type: "ButtonAnswerGroup", question_id: "q_mxeqr39n_5jqu", internal_field: "weight_goal",
  answer_type: "enum", required: true, props: { label: "Weight goal" },
  choices: [
    { label: "Lose 1-10 kg", value: "lose_1_10", analytics_id: "lose_1_10" },
    { label: "Lose 10-20 kg", value: "lose_10_20", analytics_id: "lose_10_20" },
    { label: "Lose over 20 kg", value: "lose_20_plus", analytics_id: "lose_20_plus" },
    { label: "I haven't decided yet", value: "undecided", analytics_id: "undecided" },
  ],
};
const list = { look: "list_circles" };
const withLook = { ...goal, props: { ...goal.props, dyn: { choice_look: list } } };
const card = resolveTokens(defaultFunnelDesign, {
  button_defaults: { layout: "card", selected: "mark" },
}).design as typeof defaultFunnelDesign;
const themes = [["default", defaultFunnelDesign], ["card", card]] as const;
const viewports: Viewport[] = ["mobile", "desktop"];

// PostCSS keeps commas inside :is() in the same selector, including the
// design-gated title and marker rules that share the choice pack.
function choiceRules(viewport: Viewport): Rule[] {
  const rules: Rule[] = [];
  parse(css).walkRules(rule => {
    if (rule.parent?.type === "atrule" && viewport === "desktop") return;
    const decls = new Map<string, string>();
    rule.walkDecls(decl => { decls.set(decl.prop, decl.value); });
    rules.push({ selectors: rule.selectors, decls });
  });
  return rules;
}

for (const [name, design] of themes) {
  const scope = `[data-funnel-design="${design.id}"]`;
  const chrome = funnelChromeCss(design, scope);
  const render = (node: LeadgenComponentNode) =>
    `<main data-funnel-design="${design.id}">${renderComponent(node, design)}</main>`;

  it.each(viewports)(`${name} theme, %s: four full-width radio rows keep the theme's padding`, viewport => {
    const html = render(withLook);
    const bare = render(goal);
    expect(html.replace(' data-l2-look="list_circles"', "")).toBe(bare);
    expect(answerMediaPreviewCss([goal])).toBe("");
    expect(answerMediaPreviewCss([withLook])).toBe(css);
    const tree = parseDom(html);
    const buttons = tree.filter(el => el.tag === "button" && el.attrs.has("data-lg-choice"));
    expect(buttons.map(el => el.attrs.get("data-lg-choice"))).toEqual(goal.choices!.map(c => c.value));
    const themeRules = rulesFor(chrome, viewport);
    const packRules = choiceRules(viewport);
    const rules = [...themeRules, ...packRules];
    for (const button of buttons) {
      expect(button.attrs.get("role")).toBe("radio");
      expect(button.classes.has("lg-tscard")).toBe(name === "card");
      const { own, pseudos } = computedLayers(rules, button, tree);
      const themePadding = computedLayers(themeRules, button, tree).own.get("padding")!.value;
      expect(own.get("padding")?.value).toBe(themePadding);
      expect(own.get("grid-column")?.value).toBe("1 / -1");
      expect(own.get("display")?.value).toBe("flex");
      expect(own.get("flex-direction")?.value).toBe("row");
      expect(own.get("justify-content")?.value).toBe("flex-start");
      expect(["left", "start"]).toContain(own.get("text-align")?.value);
      expect(pseudos.get("::before")?.get("border-radius")?.value).toBe("50%");
    }
    const unmarked = parseDom(bare);
    for (const el of unmarked) {
      expect(computedLayers(rules, el, unmarked)).toEqual(computedLayers(themeRules, el, unmarked));
    }
  });

  it(`${name} theme: every circle-list selector reaches real markup only while the look is set`, () => {
    // Exercise the conditional selectors too: Other, a placed icon, the phone
    // column override and the theme's own marker all have real producers.
    const node = { ...goal, props: { ...goal.props, selected_marker: "mark",
      other: { enabled: true, label: "Other", choices: [{ label: "Other goal", value: "other", analytics_id: "other" }] },
      dyn: { choice_look: { ...list, phone_cols: 2 },
        answer_media: { place: "left", size: "s", items: { undecided: { kind: "icon", icon: "route" } } } },
    } };
    const doc = miniDocument(render(node));
    const group = doc.querySelector('[role="radiogroup"]')!;
    applySelectionClasses(group, "undecided");
    const marked = parseDom(doc.root.innerHTML);
    group.removeAttribute("data-l2-look");
    const bare = parseDom(doc.root.innerHTML);
    const selectors = new Set(choiceRules("mobile").flatMap(rule => rule.selectors).filter(s => s.includes("list_circles")));
    expect(selectors.size).toBeGreaterThan(0);
    for (const selector of selectors) {
      // The repo matcher accepts simple compounds. Expand the alternatives in
      // a list rule's :is() and match a pseudo-element on its originating box.
      const host = selector.replace(/::before$/, "");
      const any = /:is\(([^()]+)\)/.exec(host);
      const hosts = any ? any[1]!.split(",").map(part => host.replace(any[0], part)) : [host];
      const matches = (tree: typeof marked) =>
        tree.some(el => hosts.some(s => specIfMatches(s, el, tree) !== null));
      expect(matches(marked), selector).toBe(true);
      expect(matches(bare), selector).toBe(false);
    }
  });
}

it.each(["aria-checked", "lg-selected"])("fills only the picked circle when %s carries selection", state => {
  const doc = miniDocument(renderComponent(withLook, card));
  const group = doc.querySelector('[role="radiogroup"]')!;
  group.setAttribute("style", "--lg-dyn-role-brand_primary:#9ac8ff");
  applySelectionClasses(group, "undecided");
  const picked = group.querySelector('[aria-checked="true"]')!;
  if (state === "aria-checked") picked.classList.remove("lg-selected");
  else picked.removeAttribute("aria-checked");
  const fills = visiblePage(css, doc.root.innerHTML).visible.filter(el => el.tag === "button")
    .map(el => el.pseudos.get("::before")?.get("background-color")?.value);
  expect(fills).toEqual([undefined, undefined, undefined, "#9ac8ff"]);
});
