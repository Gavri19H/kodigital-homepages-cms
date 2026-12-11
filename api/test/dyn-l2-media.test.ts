import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { leadgenIconSvg } from "../src/public/leadgen/components/icons.generated";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { groups } from "../src/public/leadgen/dynamic/l2/media";
import { mediaCss, mediaHtml } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { L2_KEYS, type AnswerMedia } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { MEDIA_PENDING_REF, mediaUrl } from "../src/public/view-models/media-url";
import { MiniNode, parseHtml } from "./helpers/mini-dom";

const group = groups[0]!;
const question = {
  type: "ButtonAnswerGroup",
  choices: [
    { value: "trail", label: "Hiking", analytics_id: "hike" },
    { value: 0, label: "No experience", analytics_id: "zero" },
    { value: false, label: "Something else", analytics_id: "other" },
  ],
};
const photo = "2026/12/trail.png";
const picture = { kind: "picture", media: photo, alt: "Hiking trail" } as const;
const icon = { kind: "icon", icon: "shield" } as const;
const emoji = { kind: "emoji", emoji: "🥾" } as const;
const layout = { place: "right", size: "l" } as const;
const items = { trail: picture, "0": icon, false: emoji };

describe("answer media validation and projection", () => {
  it.each([
    ["left", "s", 24], ["right", "m", 32], ["top", "l", 48], ["background", "xl", 72],
  ] as const)("accepts %s at size %s and projects each kind by its saved answer value", (place, size, px) => {
    const value = { place, size, bleed: true, items };
    expect(group.validate(value, question)).toEqual([]);
    expect(group.project(value, question)).toEqual({
      place, size, bleed: true, items: {
        trail: { kind: "picture", src: mediaUrl(photo), alt: picture.alt },
        "0": { kind: "icon", svg: leadgenIconSvg(icon.icon, px) },
        false: emoji,
      },
    });
  });

  it.each([
    ["unknown placement", { place: "bottom" }, "place"],
    ["missing placement", { place: undefined }, "place"],
    ["unknown size", { size: "tiny" }, "size"],
    ["missing size", { size: undefined }, "size"],
    ["false bleed", { bleed: false }, "bleed"],
    ["an array of items", { items: [] }, "items"],
  ] as const)("rejects %s", (_reason, invalid, path) => {
    expect(group.validate({ ...layout, items, ...invalid }, question)).toMatchObject([{ path }]);
  });

  // FULL-W1 (M1): answer-media settings with no answer media on a Choice are "None", as on Yes / No — a Look change
  // on a Walk question that stores place + size with no items saves, and the stored bytes are kept.
  it.each([
    ["missing items on buttons", { ...layout }],
    ["undefined items on buttons", { ...layout, items: undefined }],
    ["empty items on buttons", { ...layout, items: {} }],
  ] as const)("treats %s as no answer pictures and keeps the stored value", (_reason, stored0) => {
    const value: Record<string, unknown> = { ...stored0 };
    const stored = structuredClone(value);
    expect(group.validate(value, question)).toEqual([]);
    expect(group.project(value, question)).toBeUndefined();
    expect(group.serverAttrs!(value, question)).toEqual({});
    const html = '<button type="button" data-lg-choice="trail">Hiking</button>';
    expect(group.previewMarkup!(value, question, html)).toBe(html);
    expect(value).toStrictEqual(stored);
    expect(Object.keys(value)).toEqual(Object.keys(stored));
  });

  it.each([
    ["two filled fields", { ...emoji, icon: "shield" }],
    ["a mismatched kind", { kind: "picture", emoji: "🥾", alt: "Boot" }],
    ["an unknown kind", { kind: "badge", icon: "shield" }],
    ["an empty emoji", { kind: "emoji", emoji: " " }],
    ["a long emoji", { kind: "emoji", emoji: "a".repeat(17) }],
    ["an unknown icon", { kind: "icon", icon: "missing-icon" }],
    ["an inherited icon key", { kind: "icon", icon: "constructor" }],
    ["a missing media ref", { ...picture, media: " " }],
    ["a missing picture description", { kind: "picture", media: photo }],
    ["a blank picture description", { ...picture, alt: " " }],
    ["a long picture description", { ...picture, alt: "a".repeat(201) }],
  ])("names the answer when rejecting %s", (_reason, item) => {
    expect(group.validate({ ...layout, items: { trail: item } }, question)).toMatchObject([
      { path: expect.stringContaining("items.trail"), message: expect.stringContaining("Hiking") },
    ]);
  });

  it("rejects a saved value that only exists outside the question's choices", () => {
    const node = { ...question, props: { choices: [{ value: "gone", label: "Old answer" }] } };
    const value = { ...layout, items: { gone: icon } };
    expect(group.validate(value, node)).toMatchObject([{ path: "items.gone", message: expect.stringContaining("gone") }]);
    expect(group.project(value, node)).toBeUndefined();
  });

  it("preserves a saved answer value that is also an object property name", () => {
    const node = { ...question, choices: [{ value: "__proto__", label: "Hiking" }] };
    const value = { ...layout, items: { ["__proto__"]: emoji } };
    expect(group.validate(value, node)).toEqual([]);
    expect(JSON.stringify(group.project(value, node))).toBe(JSON.stringify(value));
  });

  it("accepts the character and item limits and rejects the 51st item", () => {
    const choices = Array.from({ length: 51 }, (_, value) => ({ value, label: String(value) }));
    const values = Object.fromEntries(choices.slice(0, 50).map(({ value }) => [value, emoji]));
    const limited = { ...values, "0": { ...emoji, emoji: "a".repeat(16) }, "1": { ...picture, alt: "a".repeat(200) } };
    const node = { ...question, choices };
    expect(group.validate({ ...layout, items: limited }, node)).toEqual([]);
    expect(group.validate({ ...layout, items: { ...limited, "50": emoji } }, node)).toMatchObject([{ path: "items" }]);
  });

  it("uses computed media only and omits pending or unresolvable pictures independently", () => {
    for (const ref of [MEDIA_PENDING_REF, "", null]) {
      const value = { ...layout, items: { trail: { ...picture, media: ref }, "0": { ...icon, svg: "authored markup" } } };
      expect(group.project(value, question)).toEqual({
        ...layout, items: { "0": { kind: "icon", svg: leadgenIconSvg(icon.icon, 48) } },
      });
      expect(group.project({ ...layout, items: { trail: { ...picture, media: ref } } }, question)).toBeUndefined();
    }
    expect(group.project({}, question)).toBeUndefined();
    expect(group.project({ ...layout, items: { trail: { kind: "icon", icon: "none" } } }, question)).toBeUndefined();
  });

  it.each([
    ["IconCardAnswerGrid", { icon: "shield" }], ["ImageCardAnswerGrid", { imageMediaId: photo, image_alt: picture.alt }],
  ] as const)("places native %s media without per-answer overrides", (type, native) => {
    const node = {
      type, question_id: "q_native", question_key: "native", internal_field: "native", answer_type: "enum",
      choices: [{ ...question.choices[0], ...native }], props: { dyn: { [L2_KEYS.media]: layout } },
    };
    expect(group.validate(layout, node)).toEqual([]);
    const [component] = projectSectionComponents(parseSectionComponents(JSON.stringify({ components: [node] })));
    expect(component!.dyn?.[L2_KEYS.media]).toEqual(layout);
    const root = parseHtml(renderComponent(node, getFunnelDesign("default"))).querySelector("[data-question-id]")!;
    expect(root.querySelector(type === "IconCardAnswerGrid" ? ".lg-card-icon" : ".lg-card-img")).toBeTruthy();
    const original = root.innerHTML;
    enableDecoration(root);
    loadMediaPack().decorate(component!, root);
    expect(root.getAttribute("data-l2-place")).toBe(layout.place);
    expect(root.getAttribute("data-l2-size")).toBe(layout.size);
    expect(root.innerHTML).toBe(original);
  });

  it("remains dormant when every native card has an empty glyph or a pending picture", () => {
    const icons = [{ value: 0, icon: "none" }, { value: 1, emoji: " ", icon: "shield" }];
    expect(group.project(layout, { type: "IconCardAnswerGrid", choices: icons })).toBeUndefined();
    const pictures = [{ value: 0, imageMediaId: MEDIA_PENDING_REF, icon: "shield" }];
    expect(group.project(layout, { type: "ImageCardAnswerGrid", choices: pictures })).toBeUndefined();
  });
});

it("escapes author text and image attributes and exposes only described pictures to screen readers", () => {
  const glyph = mediaHtml({ kind: "emoji", emoji: "<3 &" }, "s");
  expect(glyph).toContain("&lt;3 &amp;");
  expect(glyph).toContain('aria-hidden="true"');
  const svg = leadgenIconSvg("shield", 32);
  const iconHtml = mediaHtml({ kind: "icon", svg }, "m");
  expect(iconHtml).toContain(svg);
  expect(iconHtml).toContain('aria-hidden="true"');
  const src = mediaUrl('folder/"trail".png')!;
  const html = mediaHtml({ kind: "picture", src, alt: '<"Trail">' }, "xl");
  expect(html).toContain('&lt;&quot;Trail&quot;&gt;');
  expect(html).toContain('&quot;trail&quot;.png');
  const span = parseHtml(html).querySelector(".lg-l2-media")!;
  expect(span.getAttribute("aria-hidden")).toBe("false");
  const img = span.querySelector("img")!;
  expect(["src", "alt", "loading", "decoding", "width", "height"].map(key => img.getAttribute(key)))
    .toEqual([src, '<"Trail">', "lazy", "async", "72", "72"]);
  expect(mediaHtml({ kind: "picture", src }, "m")).toContain('aria-hidden="true"');
});

type Decorate = (comp: PublicSectionComponent, el: MiniNode) => void;

it("uses the original 22% opacity when the theme leaves background answer media at its default", () => {
  const media = ":is(.lg-l2-media,.lg-card-icon:not(:empty),.lg-card-img)";
  const rule = mediaCss().split(`[data-l2-place=background] > [data-lg-choice] > ${media} {`)[1]?.split("}")[0];
  const defaultOpacity = rule?.match(/\bopacity:\s*var\(--lg-dyn-media-bg-opacity,\s*([.\d]+)\)/)?.[1];
  // 191beaa4 painted this media layer with opacity:.22.
  expect(Number(defaultOpacity)).toBe(0.22);
  expect(rule).not.toMatch(/\bmask(?:-|:)/);
});

function loadMediaPack() {
  let decorate!: Decorate;
  const append = vi.fn();
  const getComputedStyle = vi.fn(() => ({ paddingTop: "9px", paddingLeft: "13px", paddingRight: "15px" }));
  runInNewContext(LG_DYN_PACKS["l2-media"]!.js, {
    window: { __LG_DYN__: { register(_lane: string, hooks: { decorateComponent: Decorate }) { decorate = hooks.decorateComponent; } } },
    document: { createElement: () => ({}), head: { append } }, getComputedStyle,
  });
  expect(append).toHaveBeenCalledWith(expect.objectContaining({ textContent: expect.stringContaining(mediaCss()) }));
  return { decorate, getComputedStyle };
}

// Add CSS property access and HTML insertion to the existing preset nodes.
function enableDecoration(root: MiniNode) {
  Object.assign(root.style, {
    setProperty(key: string, value: string) { root.style[key] = value; },
    getPropertyValue(key: string) { return root.style[key] ?? ""; },
  });
  Object.assign(root, {
    toggleAttribute(key: string, set: boolean) { if (set) root.setAttribute(key, ""); else root.removeAttribute(key); },
  });
  for (const button of root.querySelectorAll("[data-lg-choice]")) {
    Object.assign(button, {
      insertAdjacentHTML(position: string, html: string) {
        const original = [...button.childNodes];
        button.appendChild(parseHtml(html).children[0]!);
        if (position === "afterbegin") original.forEach(child => button.appendChild(child));
        else expect(position).toBe("beforeend");
      },
    });
  }
}

it.each([
  ["ButtonAnswerGroup", "left"], ["MultiChoiceCardGroup", "right"],
  ["IconCardAnswerGrid", "top"], ["ImageCardAnswerGrid", "background"],
] as const)("saves, projects and decorates %s with %s media through the registered pack", (type, place) => {
  const native = type === "IconCardAnswerGrid" ? { icon: "shield" }
    : type === "ImageCardAnswerGrid" ? { imageMediaId: photo, image_alt: picture.alt } : {};
  const bleed = place === "right";
  const secondItem = type === "ButtonAnswerGroup" ? emoji : picture;
  const media: AnswerMedia = { place, size: "m", ...(bleed && { bleed }), items: { trail: icon, false: secondItem } };
  const components = parseSectionComponents(JSON.stringify({ components: [{
    type, question_id: "q_activity", question_key: "activity", internal_field: "activity",
    answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum",
    props: { label: "Choose an activity", dyn: { [L2_KEYS.media]: media } },
    choices: question.choices.map(choice => ({ ...choice, ...native })),
  }] }));
  expect(validateSectionContent({ components }).errors).toEqual([]);
  const projected = projectSectionComponents(components)[0]!;
  expect(projected.dyn).toMatchObject({ answer_media: { items: { trail: { svg: expect.stringMatching(/^<svg /) } } } });
  expect(projected.props).not.toHaveProperty("dyn");

  const root = parseHtml(renderComponent(components[0]!, getFunnelDesign("default"))).querySelector("[data-question-id]")!;
  const button = root.querySelector('[data-lg-choice="trail"]')!;
  const untouched = root.querySelector('[data-lg-choice="0"]')!;
  const original = [...button.childNodes];
  const otherMarkup = untouched.innerHTML;
  button.setAttribute("aria-checked", "true");
  enableDecoration(root);
  const { decorate, getComputedStyle } = loadMediaPack();
  decorate(projected, root);
  decorate(projected, root);
  expect(getComputedStyle).toHaveBeenCalledExactlyOnceWith(button);
  expect(root.style["--lg-l2-pad"]).toBe("9px");
  expect(root.style["--lg-l2-side-pad"]).toBe(place === "right" ? "15px" : "13px");
  expect(root.getAttribute("data-l2-place")).toBe(place);
  expect(root.getAttribute("data-l2-size")).toBe("m");
  expect(root.hasAttribute("data-l2-bleed")).toBe(bleed);
  expect(root.querySelector('[data-lg-choice="trail"]')).toBe(button);
  expect(button.getAttribute("aria-checked")).toBe("true");
  const spans = button.querySelectorAll(".lg-l2-media");
  expect(spans).toHaveLength(1);
  expect(spans[0]!.querySelector("svg")?.getAttribute("width")).toBe("32");
  expect(button.childNodes[place === "right" ? button.childNodes.length - 1 : 0]).toBe(spans[0]);
  expect(button.childNodes.filter(child => child !== spans[0])).toEqual(original);
  expect(untouched.innerHTML).toBe(otherMarkup);
  const second = root.querySelector('[data-lg-choice="false"]')!.querySelector(".lg-l2-media")!;
  expect(second.getAttribute("data-l2-media")).toBe(secondItem.kind);
  if (secondItem.kind === "emoji") expect(second.textContent).toBe(emoji.emoji);
  else expect(second.querySelector("img")?.getAttribute("src")).toBe(mediaUrl(photo));
});
