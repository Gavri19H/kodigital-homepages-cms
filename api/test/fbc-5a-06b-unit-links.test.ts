import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const pair = { pair: "kg_lbs", start: "a" };
const labels = { small: "Up to 22 lbs" };
const headline: LeadgenComponentNode = { type: "QuestionHeadline", question_id: "title", props: { text: "Your goal" } };
function choice(settings: Record<string, unknown> = {}): LeadgenComponentNode {
  return {
    type: "IconCardAnswerGrid", question_id: "goal", internal_field: "goal", answer_type: "enum",
    props: { label: "Choose a range", dyn: { choice_units: { ...pair, labels, ...settings } } },
    choices: [{ value: "small", label: "Up to 10 kg", analytics_id: "goal_small" }],
  };
}
function number(settings: Record<string, unknown> = {}): LeadgenComponentNode {
  return {
    type: "NumberInputQuestion", question_id: "weight", internal_field: "weight", answer_type: "number",
    props: { label: "Your weight", dyn: { units: { ...pair, ...settings } } },
  };
}

let pack: string;
beforeAll(async () => {
  registerDynamicLanes([l2]);
  pack = (await buildDynamicRuntime()).packs["l2-units"]!.js;
});
afterAll(__resetDynamicRegistryForTests);
const group = (key: string) => dynOptionGroups().find(def => def.key === key)!;
const conversion = { base: "kg", alt: "lbs", factor: 2.205 };

it.each(["hidden", "segmented", "text_links"])("validates and publishes the %s look on number and choice parts", switch_look => {
  const units = { ...pair, switch_look };
  expect(group("units").validate(units, number())).toEqual([]);
  expect(group("units").project(units, number())).toStrictEqual({ ...units, ...conversion });
  for (const switch_place of ["above_answers", "under_headline"]) {
    const choiceUnits = { ...units, labels, switch_place };
    expect(group("choice_units").validate(choiceUnits, choice())).toEqual([]);
    expect(group("choice_units").project(choiceUnits, choice())).toStrictEqual(choiceUnits);
  }
});

it.each([
  ["units", "switch_place", "above_answers"], ["units", "switch_place", "under_headline"],
  ["choice_units", "switch_place", "below_answers"], ["choice_units", "switch_look", null],
  ["units", "switch_look", "links"],
] as const)("refuses %s.%s = %s at the authored field", (key, field, value) => {
  const raw = { ...pair, ...(key === "choice_units" && { labels }), [field]: value };
  const node = key === "choice_units" ? choice() : number();
  expect(group(key).validate(raw, node)).toEqual([{ path: field, code: "invalid_units", message: expect.stringMatching(/\S/) }]);
  expect(group(key).project(raw, node)).toBeUndefined();
});

it("keeps the existing number and choice projections byte-for-byte when both fields are absent", () => {
  const existing = { ...pair, start: "country", b_countries: ["GB"], follow: "previous_weight" };
  expect(group("units").validate(existing, number())).toEqual([]);
  expect(JSON.stringify(group("units").project(existing, number()))).toBe(JSON.stringify({ ...existing, ...conversion }));
  const choiceUnits = { ...existing, labels };
  expect(group("choice_units").validate(choiceUnits, choice())).toEqual([]);
  expect(JSON.stringify(group("choice_units").project(choiceUnits, choice()))).toBe(JSON.stringify(choiceUnits));
});

interface Hooks {
  boot(api: { config: LeadgenPublicConfig; answers(): Record<string, number> }): void;
  decorateComponent(comp: PublicSectionComponent, el: MiniNode): void;
  screenEnter(index: number, section: LeadgenPublicConfig["sections"][number], el: MiniNode): void;
}

function visit(...pages: LeadgenComponentNode[][]) {
  const resolved = makeResolved(pages.map((_, i) => ({ public_id: `screen_${i}`, content_version: 1 })));
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  pages.forEach((components, i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components }), headline_text: "Weight", continue_mode: "button",
  }));
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  const html = renderVariantSectionsHtml(resolved.sections, design, null);
  const doc = miniDocument(`<html><head></head><body>${html}</body></html>`);

  function withDomMethods(el: MiniNode) {
    const insert = (child: MiniNode, offset: number) => {
      const parent = el.parentNode!;
      parent.childNodes.splice(parent.childNodes.indexOf(el) + offset, 0, child);
      child.parentNode = parent;
    };
    return Object.assign(el, {
      before: (child: MiniNode) => insert(child, 0), after: (child: MiniNode) => insert(child, 1),
      dispatchEvent: (event: Event) => el.fire(event.type),
      append(...children: Array<MiniNode | string>) {
        for (const child of children) el.appendChild(typeof child === "string" ? doc.createTextNode(child) : child);
      },
    });
  }
  doc.root.all().forEach(withDomMethods);
  doc.createElement = tag => {
    const el = withDomMethods(new MiniNode(tag));
    for (const name of ["id", "type"]) Object.defineProperty(el, name, {
      get: () => el.getAttribute(name), set: (value: string) => el.setAttribute(name, value),
    });
    return el;
  };

  let country = "US";
  const register = vi.fn<(name: string, hooks: Hooks) => void>();
  const window = Object.assign(new EventTarget(), {
    __LG_DYN__: { register, actions: {}, vars: (key: string) => key === "ready:visitor_country" ? country : undefined },
  });
  runInNewContext(pack, {
    window, document: doc, Event, CustomEvent, navigator: { language: "en" },
    getComputedStyle: () => ({ getPropertyValue: () => "" }),
  });
  const hooks = register.mock.calls[0]![1];
  hooks.boot({ config, answers: () => ({ weight: 70 }) });
  const screens = doc.querySelectorAll("[data-lg-section]");
  config.sections.forEach((section, i) => {
    for (const comp of section.components) {
      if (comp.dyn) hooks.decorateComponent(comp, screens[i]!.querySelector(`[data-question-id="${comp.question_id}"]`)!);
    }
    hooks.screenEnter(i, section, screens[i]!);
  });
  return { doc, screens, setCountry(code: string) {
    country = code;
    window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: ["ready:visitor_country"] } }));
  } };
}

const sibling = (el: MiniNode, offset: number) => el.parentNode!.children[el.parentNode!.children.indexOf(el) + offset];

it("puts underlined text buttons after this screen's headline and shares clicks with the number part", () => {
  const { doc, screens } = visit(
    [{ ...headline, question_id: "earlier" }, number({ switch_look: "text_links" })],
    [headline, choice({ switch_look: "text_links", switch_place: "under_headline", follow: "weight" })],
  );
  const box = screens[0]!.querySelector(".l2-number")!;
  const wrap = screens[1]!.querySelector("[data-l2-choice-units]")!;
  expect(sibling(screens[1]!.querySelector(".lg-headline")!, 1)).toBe(wrap);
  for (const parent of [box, wrap]) {
    const toggle = parent.querySelector("[data-l2-units]")!;
    expect(toggle.textContent).toBe("kg · lbs");
    expect(toggle.querySelectorAll("button[type=button]").map(button => button.textContent)).toEqual(["kg", "lbs"]);
    expect(toggle.querySelector('[aria-pressed="true"]')!.textContent).toBe("kg");
  }
  const css = doc.head!.textContent;
  expect(css).toMatch(/\{[^}]*text-decoration:\s*underline/);
  expect(css).toMatch(/\[aria-pressed=["']?true["']?\]\s*\{[^}]*font-weight:\s*(?:bold|700)/);
  expect(css).toContain("--lg-dyn-role-brand_primary");
  wrap.querySelector('[data-l2-unit="b"]')!.click();
  const answer = screens[1]!.querySelector("[data-lg-choice]")!;
  expect(answer.querySelector(".lg-card-title")!.textContent).toBe(labels.small);
  expect([answer.getAttribute("data-lg-choice"), answer.getAttribute("data-analytics-id")]).toEqual(["small", "goal_small"]);
  expect(box.querySelector('[aria-pressed="true"]')!.textContent).toBe("lbs");
  expect(box.querySelector("[data-l2-proxy]")!.value).toBe("154");
  expect(screens[0]!.querySelector("[data-lg-input]")!.value).toBe("70");
  box.querySelector('[data-l2-unit="a"]')!.click();
  expect(wrap.querySelector('[aria-pressed="true"]')!.textContent).toBe("kg");
  expect(answer.querySelector(".lg-card-title")!.textContent).toBe("Up to 10 kg");
});

it("falls back above the answers when only a different screen has a headline", () => {
  const { screens } = visit([headline], [choice({ switch_look: "text_links", switch_place: "under_headline" })]);
  const answers = screens[1]!.querySelector('[data-question-id="goal"]')!;
  expect(screens[0]!.querySelector("[data-l2-units]")).toBeNull();
  expect(sibling(answers, -1)?.textContent).toBe("kg · lbs");
});

it("hides both switches while country and follow still update the number and answer labels", () => {
  const { doc, setCountry } = visit([
    number({ switch_look: "hidden", start: "country" }), headline,
    choice({ switch_look: "hidden", switch_place: "under_headline", follow: "weight" }),
  ]);
  expect(doc.querySelector("[data-l2-units],[data-l2-choice-units],[data-l2-unit]")).toBeNull();
  const displayed = () => [doc.querySelector("[data-l2-proxy]")!.value, doc.querySelector(".lg-card-title")!.textContent];
  expect(displayed()).toEqual(["154", "Up to 22 lbs"]);
  setCountry("DE");
  expect(displayed()).toEqual(["70", "Up to 10 kg"]);
  expect(doc.querySelector("[data-lg-input]")!.value).toBe("70");
});

it.each([false, true])("keeps the segmented markup, CSS and position (explicit settings: %s)", explicit => {
  const look = explicit ? { switch_look: "segmented" } : {};
  const place = explicit ? { switch_place: "above_answers" } : {};
  const { doc } = visit([headline, number(look), choice({ ...look, ...place })]);
  const wrap = doc.querySelector("[data-l2-choice-units]")!;
  expect(sibling(doc.querySelector('[data-question-id="goal"]')!, -1)).toBe(wrap);
  const buttons = '<button type="button" data-l2-unit="a" aria-pressed="true">kg</button>' +
    '<button type="button" data-l2-unit="b" aria-pressed="false">lbs</button>';
  expect(wrap.innerHTML).toBe(`<span data-l2-units="">${buttons}</span>`);
  expect(doc.querySelector(".l2-number")!.children[0]!.innerHTML).toBe(buttons);
  expect(doc.head!.querySelectorAll("style")).toHaveLength(1);
  expect(doc.head!.textContent).not.toContain("text-decoration:underline");
});
