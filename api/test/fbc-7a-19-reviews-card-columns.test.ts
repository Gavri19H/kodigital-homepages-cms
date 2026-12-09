import { createHash } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { contrastRatioAA, resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const reviews = [
  { stars: 5, text: "Clear & simple.", name: "Sam" },
  { stars: 3.5, text: "Helpful notes.", name: "Jo" },
  { stars: 4, text: "I would return.", name: "Ari" },
];
const looks = ["plain", "outline", "filled"] as const;
const palettes = {
  light: { page_background: "#F8FAFC", card_background: "#EDF3F9", border: "#64809A", text_primary: "#172B3E" },
  dark: { page_background: "#15212C", card_background: "#23384A", border: "#A0B7CB", text_primary: "#F2F7FD" },
};
type Settings = Record<string, unknown>;

function publish(...settings: Settings[]) {
  const components = settings.map((values, i) => ({
    type: "Reviews", question_id: i === 0 ? "readers" : "readers_" + i, props: { reviews, fields: ["text"], ...values },
  }));
  const content = { components };
  const nodes = parseSectionComponents(JSON.stringify(content));
  return {
    errors: validateSectionContent(content).errors,
    parts: projectSectionComponents(nodes),
    html: renderSectionComponents(nodes, getFunnelDesign()),
  };
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
  ensureDynamicRegistered();
});
afterEach(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

// mini-dom keeps style separate from the HTML attribute. Reflect CSSOM writes
// so the paint helper sees the same inline cascade as a browser.
function reflectStyle(el: MiniNode) {
  function setProperty(name: string, value: string) {
    const kept = (el.getAttribute("style") ?? "").split(";").filter(d => d && !d.startsWith(name + ":"));
    el.setAttribute("style", [...kept, name + ":" + value].join(";"));
  }
  el.style = new Proxy(Object.assign(el.style, { setProperty }), {
    set(_style, key: string, value: string) {
      setProperty(key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
}

async function visit(...settings: Settings[]) {
  const published = publish(...settings);
  const doc = miniDocument(`<html><head></head><body>${published.html}</body></html>`);
  doc.root.all().forEach(reflectStyle);
  for (const card of doc.querySelectorAll("[data-lg-review-slides]")) {
    Object.assign(card, { dataset: { lgReviewSlides: card.getAttribute("data-lg-review-slides") } });
  }
  const register = vi.fn<(name: string, hooks: { renderComponent(part: object, host: MiniNode): boolean }) => void>();
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", { __LG_DYN__: { register, loadPack: vi.fn().mockResolvedValue(undefined) } });
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/reviews/client/pack");
  const hooks = register.mock.calls[0]![1];
  for (const part of published.parts) {
    const host = doc.querySelector(`[data-lg-dyn-id="${part.dyn_id}"]`)!;
    expect(hooks.renderComponent(part, host)).toBe(true);
  }
  return { ...published, doc };
}

it("accepts each stored choice independently, including a column preference saved outside Grid", () => {
  for (const settings of [
    ...looks.map(card => ({ card })), ...[1, 2, 3].map(columns_desktop => ({ columns_desktop })),
    { layout: "grid", card: "outline", columns_desktop: 3 }, { layout: "carousel", columns_desktop: 1 },
  ]) {
    const { errors, parts } = publish(settings);
    expect(errors).toEqual([]);
    expect(parts[0]!.props).toEqual({ reviews, fields: ["text"], ...settings });
  }
});

it.each([
  ["card", /plain.*outline.*filled/i, [null, false, 1, [], {}, "", "Plain", "#abc"]],
  ["columns_desktop", /1.*2.*3/, [null, true, 0, 4, 1.5, "2", [], {}]],
] as const)("reports the choices for invalid %s and drops only that value on read", (key, message, invalid) => {
  const other = key === "card" ? { columns_desktop: 3 } : { card: "outline" };
  for (const value of invalid) {
    const { errors, parts } = publish({ ...other, [key]: value });
    expect(errors).toEqual([expect.objectContaining({ path: "components[0].props." + key, message: expect.stringMatching(message) })]);
    expect(parts[0]!.props).toEqual({ reviews, fields: ["text"], ...other });
  }
});

it.each(["light", "dark"] as const)("paints every card with the %s theme's roles and radius", async scheme => {
  const { doc } = await visit(...looks.map(card => ({ card, layout: "grid" })));
  const { design, roles } = resolveTokens(getFunnelDesign(), {
    version: 1, palette: palettes[scheme], scales: { radius: scheme === "dark" ? "round" : "sharp" },
  });
  const variables = Object.entries(roles).map(([role, colour]) => `--lg-dyn-role-${role}:${colour}`).join(";");
  const html = `<main data-funnel-design="${design.id}" style="${variables}">${doc.body!.innerHTML}</main>`;
  const cards = visiblePage(funnelChromeCss(design), html).visible.filter(node => node.el.attrs.has("data-lg-review-card"));
  expect(cards).toHaveLength(looks.length * reviews.length);
  for (const [i, { style, el }] of cards.entries()) {
    const look = looks[Math.floor(i / reviews.length)];
    expect(style.get("color")?.value).toBe(roles.text_primary);
    expect(style.get("background")?.value).toBe(look === "filled" ? roles.card_background : "none");
    expect(style.get("border")?.value).toBe(look === "outline" ? "1px solid " + roles.border : "none");
    expect(style.get("border-radius")?.value).toBe(design.radius.lg);
    expect(contrastRatioAA(roles.text_primary, look === "filled" ? roles.card_background : roles.page_background)?.passes).toBe(true);
    const paint = ["color", "background", "border"].map(prop => el.inline.get(prop)).join(" ");
    expect(paint).toContain("var(--lg-dyn-role-text_primary");
    if (look === "filled") expect(paint).toContain("var(--lg-dyn-role-card_background");
    if (look === "outline") expect(paint).toContain("var(--lg-dyn-role-border");
    expect(paint.replace(/var\(--lg-[\w-]+|inherit|none|solid|1px|[,()\s]/g, "")).toBe("");
  }
});

it.each([1, 2, 3])("draws %i desktop columns and one phone column in the real grid", async columns_desktop => {
  const { doc } = await visit({ layout: "grid", columns_desktop }, { layout: "grid" });
  const design = getFunnelDesign();
  const html = `<main data-funnel-design="${design.id}">${doc.body!.innerHTML}</main>`;
  for (const viewport of ["desktop", "mobile"] as const) {
    const grids = visiblePage(funnelChromeCss(design), html, viewport).visible.filter(node => node.el.classes.has("lg-grid-container"));
    const expected = viewport === "mobile" ? [1, 1] : [columns_desktop, 2];
    expect(grids.map(grid => grid.style.get("grid-template-columns")?.value))
      .toEqual(expected.map(cols => `repeat(${cols}, minmax(0, 1fr))`));
  }
});

it.each(["stack", "carousel"])("ignores the desktop column choice on %s", async layout => {
  const base = await visit({ layout });
  const picked = await visit({ layout, columns_desktop: 3 });
  expect(picked.parts[0]!.props.columns_desktop).toBe(3);
  expect(picked.doc.root.innerHTML).toBe(base.doc.root.innerHTML);
});

it.each([
  [undefined, "16852ce99078eacfdcfcf527c9c128d4b88ccd96baa8160cc5fc91defe895e1b", "0d3a3eee0c37db4ed9455ac631d5954e447c83d6b803d3c34ea0f353a68487fa"],
  ["grid", "e2052369fa190a9cee5ffe5144b7933a840d306d5d3225d896cc07e2c6afe80f", "b041ab2fff47dedca892c7478f58dec0c72b99d2d2e060507ff98c3ec07c313a"],
] as const)("preserves projection, served bytes and pack output for %s with neither key", async (layout, served, mounted) => {
  // Captured through the same public renderer and Reviews hook at c6c0c219 (L7a-21).
  const layoutProps = layout ? { layout } : {};
  const { parts, html, doc } = await visit(layoutProps);
  expect(JSON.stringify(parts)).toBe(JSON.stringify([{
    type: "Reviews", question_id: "readers", props: { reviews, ...layoutProps, fields: ["text"] }, dyn_id: "readers",
  }]));
  expect(createHash("sha256").update(html).digest("hex")).toBe(served);
  expect(createHash("sha256").update(doc.root.innerHTML).digest("hex")).toBe(mounted);
});
