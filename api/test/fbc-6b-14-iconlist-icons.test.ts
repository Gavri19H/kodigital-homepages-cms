import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { buildSync } from "esbuild";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { LEADGEN_ICONS } from "../src/public/leadgen/components/icons.generated";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { iconListOption } from "../src/public/leadgen/dynamic/l3/options";
import {
  __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic, type DynOptionGroupDef,
} from "../src/public/leadgen/dynamic/registry";
import { miniDocument, parseHtml, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
const group: DynOptionGroupDef = iconListOption;
const legacy = [{}, { colour: "success" }, { colour: "accent" }];
const titles = ["Daily walks", "Community", "Sleep tips", "Rewards"];
const media = "2026/12/09/moon.webp";
const items = [
  { title: titles[0]!, icon: { kind: "emoji", emoji: "🚶" } },
  { title: titles[1]! },
  { title: titles[2]!, icon: { kind: "picture", media } },
  { title: titles[3]!, icon: { kind: "icon", icon: "trophy" } },
];

function part(settings: Fields): LeadgenComponentNode {
  return { type: "TextBlock", question_id: "benefits", props: {
    role: "body", text: titles.join("\n"), dyn: { icon_list: settings },
  } };
}
const render = (settings: Fields) => renderSectionComponents([part(settings)], defaultFunnelDesign);
const config = (...sections: PublicSectionComponent[][]) => ({
  sections: sections.map(components => ({ components })),
} as LeadgenPublicConfig);

let legacyMarkup: string[];
beforeAll(() => {
  // Capture the real server-only renderer, before the option group can add attributes.
  __resetDynamicRegistryForTests();
  registerDynamicLanes([]);
  legacyMarkup = legacy.map(render);
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l3]);
});
afterAll(__resetDynamicRegistryForTests);

describe("List with icons at save, projection and server render", () => {
  it.each(legacy)("preserves the original bytes and classic pack selection for %j", settings => {
    const node = part(settings);
    expect(group.validate(settings, node)).toEqual([]);
    expect(group.project(settings, node)).toBeUndefined();
    expect(group.serverAttrs?.(settings, node) ?? {}).toEqual({});
    const html = render(settings);
    expect(html).toBe(legacyMarkup[legacy.indexOf(settings)]);
    const colour = settings.colour === "accent" ? "accent" : "success";
    const ticks = parseHtml(html).querySelectorAll(".lg-text-li svg");
    expect(ticks.map(tick => tick.getAttribute("stroke"))).toEqual(titles.map(() => defaultFunnelDesign.color[colour]));
    const page = config([toPublicComponent(node)]);
    expect(usesDynamic(page)).toBe(false);
    expect(packsFor(page)).toEqual({ first: [], later: [] });
  });

  it("accepts all theme roles in the existing colour field and exposes the chosen role on the list", () => {
    for (const colour of FUNNEL_TOKEN_ROLES) {
      const settings = { colour, icon_size: "large" };
      const node = part(settings);
      expect(group.validate(settings, node)).toEqual([]);
      expect(group.project(settings, node)).toEqual(settings);
      expect(group.serverAttrs!(settings, node)).toMatchObject({
        "data-l3-icons": "", "data-l3-icon-colour": colour, "data-l3-icon-size": "large",
      });
      const root = parseHtml(render(settings)).querySelector("p.lg-text-list")!;
      expect(root.getAttribute("data-l3-icon-colour")).toBe(colour);
    }
    const roleOnly = part({ colour: "brand_primary" });
    expect(toPublicComponent(roleOnly).dyn?.icon_list).toEqual({ colour: "brand_primary" });
    const old = toPublicComponent(part({ colour: "accent" }));
    const modern = toPublicComponent(roleOnly);
    expect(packsFor(config([old], [modern, modern])).later).toEqual(["iconlist"]);
    expect(packsFor(config([old], [modern])).first).not.toContain("iconlist");
    expect(packsFor(config([modern])).first).toContain("iconlist");
  });

  it("saves each phone column and tick choice on its own and retains one to fifty ordered items", () => {
    for (const [settings, attribute, value] of [
      [{ columns_phones: 1 }, "data-l3-icon-columns-phones", "1"],
      [{ columns_phones: 2 }, "data-l3-icon-columns-phones", "2"],
      [{ ticks: "shown" }, "data-l3-icon-ticks", "shown"],
      [{ ticks: "tick_one_one" }, "data-l3-icon-ticks", "tick_one_one"],
    ] as const) {
      const node = part(settings);
      expect(group.validate(settings, node)).toEqual([]);
      expect(group.project(settings, node)).toEqual(settings);
      expect(group.serverAttrs!(settings, node)).toMatchObject({ "data-l3-icons": "", [attribute]: value });
    }
    for (const count of [1, 50]) {
      const settings = { items: Array.from({ length: count }, (_, i) =>
        i % 2 ? { title: `Item ${i}`, line: "Line under" } : { title: `Item ${i}` }) };
      expect(group.validate(settings, part(settings))).toEqual([]);
      expect(group.project(settings, part(settings))).toEqual(settings);
      expect(parseHtml(render(settings)).querySelector("p")!.hasAttribute("data-l3-icons")).toBe(true);
    }
  });

  it("points to the invalid choice or item field with an instruction for the editor", () => {
    const invalid: [Fields, string, RegExp][] = [
      [{ colour: "#abc" }, "colour", /theme colour/i],
      [{ icon_size: "huge" }, "icon_size", /small.*medium.*large/i],
      [{ columns_phones: "2" }, "columns_phones", /1.*2/],
      [{ ticks: "stagger" }, "ticks", /shown.*one by one/i],
      [{ items: [] }, "items", /1.*50/],
      [{ items: Array(51).fill({ title: "Item" }) }, "items", /1.*50/],
      [{ items: [null] }, "items[0]", /item|row/i],
      [{ items: [{ title: "  " }] }, "items[0].title", /title/i],
      [{ items: [{ title: "A", line: false }] }, "items[0].line", /line|text/i],
      [{ items: [{ title: "A", extra: true }] }, "items[0].extra", /field|item/i],
    ];
    for (const [settings, path, message] of invalid) {
      expect(group.validate(settings, part(settings)), path).toContainEqual(expect.objectContaining({
        path, message: expect.stringMatching(message),
      }));
    }
    const wrongRole = part({ icon_size: "large" });
    wrongRole.props!.role = "heading";
    expect(group.validate({ icon_size: "large" }, wrongRole)).toContainEqual(expect.objectContaining({ path: "" }));
    expect(group.project({ icon_size: "large" }, wrongRole)).toBeUndefined();
    expect(group.serverAttrs!({ icon_size: "large" }, wrongRole)).toEqual({});
    expect(group.project({ colour: "#abc", icon_size: false }, part({}))).toBeUndefined();
  });

  it("accepts exactly one chosen emoji, catalogue icon or storage key per item", () => {
    const settings = { colour: "brand_primary", icon_size: "large", columns_phones: 2, ticks: "shown", items };
    const node = part(settings);
    expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
    expect(toPublicComponent(node).dyn?.icon_list).toEqual({
      ...settings, items: [
        items[0], items[1], { title: titles[2], icon: { kind: "picture", src: "/media/" + media } },
        { title: titles[3], icon: { kind: "icon", svg: LEADGEN_ICONS.trophy } },
      ],
    });
    for (const icon of [
      null, { kind: "text" }, { kind: "emoji", emoji: " " }, { kind: "emoji", emoji: "🌙".repeat(17) },
      { kind: "icon", icon: "missing" }, { kind: "icon", icon: "none" }, { kind: "icon", icon: "constructor" },
      { kind: "picture", media: "https://example.test/moon.png" }, { kind: "picture", media: "__pending__" },
      { kind: "picture", media: "../moon.png" }, { kind: "emoji", emoji: "🌙", icon: "trophy" },
    ]) {
      const bad = { items: [{ title: "Moon", icon }] };
      expect(group.validate(bad, part(bad)), JSON.stringify(icon)).toContainEqual(expect.objectContaining({
        path: expect.stringMatching(/^items\[0\]\.icon\b/), message: expect.stringMatching(/emoji|icon|picture/i),
      }));
    }
    const missingTitle = { items: [{ title: "" }, items[3]] };
    // The item without a title draws nothing, the others stay (S0 row 3379); before, the whole list fell back to sample words.
    expect(group.project(missingTitle, part(missingTitle))).toEqual({ items: [{ title: titles[3], icon: { kind: "icon", svg: LEADGEN_ICONS.trophy } }] });
    const rows = (settings: Fields) => parseHtml(render(settings)).querySelectorAll(".lg-text-li").map(row => row.textContent.trim());
    expect(rows(missingTitle)).toEqual([titles[3]]);
    for (const empty of [{ items: [{ title: "" }] }, { items: [{ title: " " }, { title: "", icon: items[0]!.icon }] }]) {
      expect(rows(empty), "a list with only empty titles draws no row").toEqual([]);
      for (const word of titles) expect(render(empty), "nor a sample word").not.toContain(word);
    }
  });
});

type Hooks = { decorateComponent(component: PublicSectionComponent, root: MiniNode): void };
let packSource: string;
function mount(settings: Fields) {
  const document = miniDocument(`<html><head></head><body>${render(settings)}</body></html>`);
  const root = document.querySelector("p.lg-text-list")!;
  // The mini DOM parses fragments but has no native outerHTML setter.
  for (const tick of root.querySelectorAll("svg")) {
    Object.defineProperty(tick, "outerHTML", { set(html: string) {
      const row = tick.parentNode!;
      const replacement = parseHtml(html).children[0]!;
      row.childNodes[row.childNodes.indexOf(tick)] = replacement;
      replacement.parentNode = row;
      tick.parentNode = null;
    } });
  }
  packSource ??= buildSync({
    entryPoints: [fileURLToPath(new URL("../src/public/leadgen/dynamic/iconlist/client/pack.ts", import.meta.url))],
    bundle: true, format: "iife", platform: "browser", target: "es2019", write: false, logLevel: "silent",
  }).outputFiles[0]!.text;
  let hooks!: Hooks;
  const window = { __LG_DYN__: { register(_name: string, installed: Hooks) { hooks = installed; } } };
  runInNewContext(packSource, { window, document });
  const decorate = () => hooks.decorateComponent(toPublicComponent(part(settings)), root);
  decorate();
  return { root, css: document.head!.textContent, decorate };
}

describe("iconlist visitor pack on the server's list rows", () => {
  it.each([["small", ".75em"], ["medium", "1em"], ["large", "1.5em"]])(
    "uses the %s size and the selected theme stroke on the existing tick", (size, em) => {
      const { root, css } = mount({ icon_size: size, colour: "brand_primary" });
      expect(root.getAttribute("data-l3-icon-size")).toBe(size);
      const tick = root.querySelector(".lg-text-li svg")!;
      expect([tick.getAttribute("width"), tick.getAttribute("height")]).toEqual(["1em", "1em"]);
      const rules = [...css.matchAll(/([^{}]+)\{([^{}]+)\}/g)];
      expect(rules.every(([, selector]) => selector!.includes("[data-l3-icons]"))).toBe(true);
      const declarations = (selectorPart: string) =>
        rules.filter(([, selector]) => selector!.includes(selectorPart)).map(rule => rule[2]).join("");
      expect(declarations(`[data-l3-icon-size=${size}]`)).toContain("--lg-list-icon-size:" + em);
      expect(declarations("[data-l3-icon-colour=brand_primary]")).toContain("var(--lg-dyn-role-brand_primary,");
      const tickCss = declarations(".lg-text-li > svg");
      expect(tickCss).toContain("stroke:var(--lg-list-icon-colour)");
      expect(tickCss).toContain("width:var(--lg-list-icon-size)");
      expect(tickCss).toContain("height:var(--lg-list-icon-size)");
    },
  );

  it("replaces only the selected rows' ticks and keeps a decorative picture within the icon box", () => {
    const { root, css, decorate } = mount({ items, icon_size: "large" });
    const rows = root.querySelectorAll(".lg-text-li");
    expect(rows.map(row => row.children[1]!.textContent)).toEqual(titles);
    const markers = rows.map(row => row.children[0]!);
    expect(markers.map(marker => marker.getAttribute("aria-hidden"))).toEqual(titles.map(() => "true"));
    expect(markers[0]!.textContent).toBe("🚶");
    expect(markers[1]!.querySelector("path")!.getAttribute("d")).toBe("M5 12l5 5L20 7");
    const image = markers[2]!.querySelector("img")!;
    expect([image.getAttribute("src"), image.getAttribute("alt")]).toEqual(["/media/" + media, ""]);
    const trophy = parseHtml(LEADGEN_ICONS.trophy!);
    expect(markers[3]!.querySelectorAll("path").map(path => path.getAttribute("d")))
      .toEqual(trophy.querySelectorAll("path").map(path => path.getAttribute("d")));
    expect(css).toMatch(/\.lg-l2-media\s*>\s*img\s*\{[^}]*width:100%[^}]*height:100%[^}]*object-fit:contain/);
    const html = root.innerHTML;
    decorate();
    expect(root.innerHTML).toBe(html);
  });
});
