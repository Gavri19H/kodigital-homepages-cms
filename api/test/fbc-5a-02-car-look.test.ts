import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents, type LeadgenSectionRenderCtx } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { groups } from "../src/public/leadgen/dynamic/l2/choice-look";
import { answerMediaPreviewCss } from "../src/public/leadgen/dynamic/l2/media";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { visiblePage, type Viewport } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const option = groups[0]!;
const { hooks, css } = await vi.importActual<{
  hooks: { decorateComponent(component: PublicSectionComponent, root: MiniNode): void };
  css: string;
}>("../src/public/leadgen/dynamic/l2/client/choice-look");
const { applySelectionClasses } = await vi.importActual<{
  applySelectionClasses(root: MiniNode, value: string): void;
}>("../src/public/leadgen/runtime/render");

beforeAll(() => registerDynamicLanes([l2]));
afterAll(__resetDynamicRegistryForTests);

const context: LeadgenSectionRenderCtx = {
  headline_text: "What make is your car?", subheadline_text: null,
  vehicle: {
    snapshot: "2026-11-23", sample: null, default_featured: [], logos: {},
    makes: [
      { make_id: 460, name: "Ford", slug: "ford" },
      { make_id: 474, name: "Honda", slug: "honda" },
      { make_id: 448, name: "Toyota", slug: "toyota" },
    ],
  },
};

function makeQuestion(look?: Record<string, unknown>, type: LeadgenComponentNode["type"] = "ButtonAnswerGroup"): LeadgenComponentNode {
  return {
    type, question_id: "q_car_make", question_key: "car_make", internal_field: "vehicle_make", answer_type: "enum",
    props: {
      label: "What make is your car?", choice_source: "vehicle", vehicle_asks: "make",
      vehicle_featured_makes: [448, 474], vehicle_other_label: "Other make",
      ...(look && { dyn: { choice_look: look } }),
    },
  };
}

const render = (node: LeadgenComponentNode) => renderSectionComponents([node], defaultFunnelDesign, context);
const paintedAnswers = (html: string, viewport: Viewport = "desktop") =>
  visiblePage(css, html, viewport).visible.filter(el => el.tag === "button" && el.el.attrs.has("data-lg-choice"));

it.each([
  ["Logo tiles", "logo_tiles", "ImageCardAnswerGrid"],
  ["Buttons", "buttons", "ButtonAnswerGroup"],
  ["Dropdown", "dropdown", "DropdownQuestion"],
  ["List with circles", "list_circles", "ButtonAnswerGroup"],
] as const)("saves %s and marks the same vehicle question in the preview and the client", (_, car_look, type) => {
  const look = { car_look };
  const node = makeQuestion(look, type);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(option.validate(look, node)).toEqual([]);
  expect(option.project(look, node)).toEqual(look);
  expect(option.serverAttrs!(look, node)).toEqual({ "data-l2-look": car_look });

  const [component] = projectSectionComponents([node]);
  expect(component!.dyn).toEqual({ choice_look: look });
  const html = render(node);
  expect(html.replace(` data-l2-look="${car_look}"`, "")).toBe(render(makeQuestion(undefined, type)));
  const host = miniDocument(html).querySelector('[data-lg-vehicle="make"]')!;
  expect(host.getAttribute("data-l2-look")).toBe(car_look);
  host.removeAttribute("data-l2-look");
  hooks.decorateComponent(component!, host);
  expect(host.getAttribute("data-l2-look")).toBe(car_look);
  if (car_look !== "list_circles") {
    expect(paintedAnswers(html).every(answer => !answer.pseudos.has("::before"))).toBe(true);
  }
});

it("keeps existing layouts and leaves a make question without settings on its original render path", () => {
  const plain = makeQuestion();
  expect(validateSectionContent({ components: [plain] }).errors).toEqual([]);
  expect(projectSectionComponents([plain])[0]).not.toHaveProperty("dyn");
  expect(render(plain)).not.toContain("data-l2-");
  expect(answerMediaPreviewCss([plain])).toBe("");

  const look = { label: "hidden", phone_cols: 1, subtitles: true };
  const node = makeQuestion(look);
  expect(option.validate(look, node)).toEqual([]);
  expect(JSON.stringify(option.project(look, node))).toBe(JSON.stringify(look));
  expect(JSON.stringify(option.serverAttrs!(look, node))).toBe(JSON.stringify({
    "data-l2-label": "hidden", "data-l2-phone-cols": "1", "data-l2-subtitles": "",
  }));
  const html = render(node);
  expect(html).not.toContain("data-l2-look");
  expect(paintedAnswers(html).map(answer => answer.pseudos.size)).toEqual([0, 0]);
});

it.each([
  ["typed choices", "ButtonAnswerGroup", { choice_source: "typed", vehicle_asks: "make" }],
  ["a missing vehicle question kind", "ButtonAnswerGroup", { choice_source: "vehicle" }],
  ["an unsupported part", "FreeTextQuestion", { choice_source: "vehicle", vehicle_asks: "make" }],
] as const)("refuses the car look for %s and preserves other valid settings", (_, type, props) => {
  const node = { type, props };
  const look = { label: "hidden", car_look: "list_circles" };
  expect(option.validate(look, node)).toEqual([{
    path: "car_look", code: "invalid_choice_look", message: "The car look is for car-database questions only.",
  }]);
  expect(option.project(look, node)).toEqual({ label: "hidden" });
  expect(option.serverAttrs!(look, node)).toEqual({ "data-l2-label": "hidden" });
});

it("drops an unrecognised car look from projection and flags it at save", () => {
  for (const car_look of ["tiles", "", null, 2]) {
    const look = { car_look };
    const node = makeQuestion(look);
    expect(option.validate(look, node)).toMatchObject([{ path: "car_look" }]);
    expect(option.project(look, node)).toBeUndefined();
    expect(option.serverAttrs!(look, node)).toEqual({});
    expect(validateSectionContent({ components: [node] }).errors).toMatchObject([
      { path: "components[0].props.dyn.choice_look.car_look" },
    ]);
  }
});

it.each(["ButtonAnswerGroup", "ImageCardAnswerGrid"] as const)("draws compact radio rows on %s and honors the saved phone columns", type => {
  const look = { car_look: "list_circles", phone_cols: 2 };
  const node = makeQuestion(look, type);
  expect(option.project(look, node)).toEqual(look);
  expect(option.serverAttrs!(look, node)).toEqual({ "data-l2-phone-cols": "2", "data-l2-look": "list_circles" });
  expect(answerMediaPreviewCss([node])).toBe(css);
  const html = render(node);
  const rows = paintedAnswers(html);
  expect(rows.map(row => [row.el.attrs.get("data-lg-choice"), row.el.attrs.get("role")]))
    .toEqual([["448", "radio"], ["474", "radio"]]);
  expect(miniDocument(html).querySelectorAll("button[data-lg-choice]").map(answer => answer.textContent)).toEqual(["Toyota", "Honda"]);
  for (const row of rows) {
    expect(row.style.get("grid-column")?.value).toBe("1 / -1");
    expect(row.style.get("flex-direction")?.value).toBe("row");
    expect(row.pseudos.get("::before")?.get("border-radius")?.value).toBe("50%");
  }
  expect(paintedAnswers(html, "mobile").map(row => row.style.get("grid-column")?.value)).toEqual(["auto", "auto"]);
  const oneColumn = render(makeQuestion({ car_look: "list_circles" }, type));
  expect(paintedAnswers(oneColumn, "mobile").map(row => row.style.get("grid-column")?.value)).toEqual(["1 / -1", "1 / -1"]);
  const other = visiblePage(css, html).visible.find(el => el.el.attrs.has("data-lg-other-trigger"))!;
  expect(other.pseudos.has("::before")).toBe(false);
});

it.each([
  ["dark dynamic roles", "--lg-dyn-role-brand_primary:#90caf9;--lg-role-brand_primary:#557799;--lg-primary:#124578", "#90caf9"],
  ["preview theme roles", "--lg-role-brand_primary:#557799;--lg-primary:#124578", "#557799"],
  ["base theme tokens alone", "--lg-primary:#124578", "#124578"],
  ["no theme variables", "", "currentColor"],
])("fills only the picked make's circle with %s", (_, variables, colour) => {
  const doc = miniDocument(render(makeQuestion({ car_look: "list_circles" })));
  const host = doc.querySelector("[data-lg-vehicle]")!;
  host.setAttribute("style", `${host.getAttribute("style") ?? ""};${variables}`);
  const fills = () => paintedAnswers(doc.root.innerHTML).map(row => row.pseudos.get("::before")?.get("background-color")?.value);
  expect(fills()).toEqual([undefined, undefined]);
  applySelectionClasses(host, "448");
  expect(fills()).toEqual([colour, undefined]);
  applySelectionClasses(host, "474");
  expect(fills()).toEqual([undefined, colour]);
});

it("keeps the picked circle visible when the answer itself fills with the theme brand colour", () => {
  const node = makeQuestion({ car_look: "list_circles" });
  node.design_overrides = { buttonBackground: "brand_primary" };
  const doc = miniDocument(render(node));
  applySelectionClasses(doc.querySelector("[data-lg-vehicle]")!, "448");
  const sheet = funnelChromeCss(defaultFunnelDesign, ".lg-question-card") + "\n" + css;
  const picked = visiblePage(sheet, doc.root.innerHTML, "mobile").visible.find(el => el.el.attrs.get("data-lg-choice") === "448")!;
  expect(picked.style.get("background")?.value).toBe(defaultFunnelDesign.color.primary);
  const circle = picked.pseudos.get("::before")!;
  expect(circle.get("background-color")?.value).toBe(defaultFunnelDesign.color.primary);
  expect(circle.get("box-shadow")?.value).toBe(`inset 0 0 0 2px ${defaultFunnelDesign.color.card}`);
});
