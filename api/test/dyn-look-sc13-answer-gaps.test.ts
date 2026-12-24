import { transform, type Selector } from "lightningcss";
import { parse } from "postcss";
import { expect, it, onTestFinished, vi } from "vitest";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { funnelChromeCss } from "../src/public/leadgen/designs/default-funnel/styles";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { choiceLookCss } from "../src/public/leadgen/dynamic/l2/shared/choice-look-css";
import { mediaCss } from "../src/public/leadgen/dynamic/l2/shared/media-markup";
import { answerStyleCss } from "../src/public/leadgen/dynamic/r6-p01/answer-style-css";
import { hiddenMediaCss } from "../src/public/leadgen/dynamic/r6-p02/client/answers-css";
import { multiCss } from "../src/public/leadgen/dynamic/r6-p02/multi-css";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { LOOK_SCOPE, declareElements, partLookSheet, themeLookSheet, type Looks } from "../src/public/leadgen/look";
import { lookSideCss } from "../src/public/leadgen/look/css";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { MEDIA_PENDING_REF } from "../src/public/view-models/media-url";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

const design = getFunnelDesign();
const card = resolveTokens(design, { button_defaults: { layout: "card" } }).design as typeof design;
const bp = design.breakpoints;
const theme = (saved: Looks) => themeLookSheet(LOOK_SCOPE, { saved }, bp);

// MiniNode only understands simple selectors. Match the parsed child, sibling and edge
// conditions of the actual rules on the preset DOM, without simulating browser geometry.
function matches(el: MiniNode | null, sel: Selector, scope: MiniNode | null): boolean {
  if (el?.nodeType !== 1) return false;
  for (let i = sel.length - 1; i >= 0; i--) {
    const s = sel[i]!;
    if (s.type === "combinator") {
      const left = sel.slice(0, i);
      if (s.value === "child") return matches(el.parentNode, left, scope);
      if (s.value === "next-sibling") {
        const siblings = el.parentNode!.children;
        return matches(siblings[siblings.indexOf(el) - 1] ?? null, left, scope);
      }
      if (s.value !== "descendant") throw Error(s.value);
      for (let p = el.parentNode; p; p = p.parentNode) if (matches(p, left, scope)) return true;
      return false;
    }
    if (s.type === "universal") continue;
    if (s.type === "class" && el.classList.contains(s.name)) continue;
    if (s.type === "id" && el.id === s.name) continue;
    if (s.type === "type" && el.tagName === s.name.toUpperCase()) continue;
    if (s.type === "attribute" && (s.operation ? el.getAttribute(s.name) === s.operation.value : el.hasAttribute(s.name))) continue;
    if (s.type !== "pseudo-class") return false;
    switch (s.kind) {
      case "is": case "where": case "not":
        if (s.selectors.some(x => matches(el, x, scope)) === (s.kind === "not")) return false;
        break;
      case "has":
        if (!el.all().some(c => s.selectors.some(x => matches(c, x, el)))) return false;
        break;
      case "nth-child": case "nth-last-child": {
        const shown: MiniNode[] = el.parentNode!.children.filter(c => !s.of || s.of.some(x => matches(c, x, scope)));
        if (s.a !== 0 || shown.at(s.kind === "nth-child" ? s.b - 1 : -s.b) !== el) return false;
        break;
      }
      case "empty": if (el.childNodes.length) return false; break;
      case "scope": if (el !== scope) return false; break;
      case "dir": if (el.closest("[dir]")?.getAttribute("dir") !== s.direction) return false; break;
      default: throw Error(s.kind);
    }
  }
  return true;
}

function targets(css: string, property: string, value: string, block = "", important = true) {
  const selectors: Selector[] = [];
  parse(css).walkDecls(property, d => {
    const r = d.parent;
    if (r?.type !== "rule" || d.value !== value || !!d.important !== important) return;
    if ((r.parent?.type === "atrule" ? r.parent.params : "") !== block) return;
    transform({ filename: "answers.css", code: Buffer.from(r.selector + "{}"),
      visitor: { Selector(sel) { selectors.push(sel); } } });
  });
  return (el: MiniNode) => selectors.some(sel => matches(el, sel, el.closest("html")));
}

const choice = { value: "a", analytics_id: "a", label: "Option" };
const glyph = { icon: "shield" };
const image = { imageMediaId: "sample.png" };
const pending = { imageMediaId: MEDIA_PENDING_REF };
const item = { kind: "emoji", emoji: "★" };
const buttons = "ButtonAnswerGroup", icons = "IconCardAnswerGrid", images = "ImageCardAnswerGrid";
const multi = "MultiChoiceCardGroup", binary = "TwoButtonYesNo";
const icon = ".lg-card-icon", photo = ".lg-card-img", slot = ".lg-card-img-placeholder", media = ".lg-l2-media";

function answer(type: string, fields: object, dyn: object, look?: Looks, dir = "ltr", plain = false) {
  const node = { type, question_id: "q", choices: [{ ...choice, ...fields }], look,
    props: { dyn, other: { enabled: true, choices: [{ ...choice, value: "b", analytics_id: "b" }] } } };
  const render = () => renderComponent(node, plain ? design : card);
  const dom = (html: string) => {
    const root = parseHtml(`<html dir="${dir}"><main class="lg-preview">${html}</main></html>`)
      .querySelector("[data-component-type]")!;
    // Visitor photos use responsive URLs. Preview photos use the original URL.
    for (const img of root.querySelectorAll("img.lg-card-img")) for (const attr of ["src", "srcset"]) img.removeAttribute(attr);
    return root;
  };
  const group = dom(withPlainMediaUrls(render));
  // Contract O28: a visitor's page leaves the slot of a picture nobody chose out, so its place is read where the editor draws it.
  const empty = "imageMediaId" in fields && fields.imageMediaId === MEDIA_PENDING_REF;
  return { node, group, button: group.querySelector("button[data-lg-choice]")!, visitor: () => dom(empty ? withPlainMediaUrls(render) : render()) };
}

const placed = (place: string, items?: object) => ({ answer_media: { place, size: "m", items } });
const layout = (look: string) => ({ choice_look: { look } });
const pictureRight = layout("picture_right");
const sides = [["above", "top", 17], ["below", "bottom", 15]] as const;

// Run the two client insertions on the visitor markup too. Both packs use the same
// projection and media builders as the script-free preview.
type Pack = { decorateComponent(component: object, root: MiniNode): void };
async function clientMedia() {
  const { hooks } = await vi.importActual<{ hooks: Pack }>("../src/public/leadgen/dynamic/l2/client/media");
  let answers!: Pack;
  onTestFinished(() => { vi.unstubAllGlobals(); });
  vi.stubGlobal("document", { readyState: "complete", head: { appendChild() {} }, createElement: () => ({}), getElementById: () => null });
  vi.stubGlobal("window", { __LG_DYN__: { register(_: string, pack: Pack) { answers = pack; } } });
  await vi.importActual("../src/public/leadgen/dynamic/r6-p02/client/pack-answers");
  return ({ node, visitor }: ReturnType<typeof answer>) => {
    const root = visitor();
    Object.assign(root.style, { getPropertyValue: () => "1rem" });
    Object.assign(root, { toggleAttribute() {} });
    for (const button of root.querySelectorAll("[data-lg-choice]")) Object.assign(button, {
      insertAdjacentHTML(at: string, html: string) {
        button.innerHTML = at === "afterbegin" ? html + button.innerHTML : button.innerHTML + html;
      },
      toggleAttribute(name: string, on: boolean) { if (on) button.setAttribute(name, ""); },
    });
    for (const [key, pack] of [["answer_media", hooks], ["hidden_answer_media", answers]] as const) {
      const option = dynOptionGroups().find(g => g.key === key)!;
      const value = (node.props.dyn as Record<string, unknown>)[key];
      if (value) pack.decorateComponent({ dyn: { [key]: option.project(value, node) } }, root);
    }
    return root;
  };
}

it("checks the text and picture edges for every preset, L2 and per-answer media form in both directions", async () => {
  const decorate = await clientMedia();
  const chrome = funnelChromeCss(card, ".lg-preview");
  const mediaRules = mediaCss(true), choiceRules = choiceLookCss();
  const layoutRule = (css: string, prop: string, value: string) => targets(css, prop, value, "", false);
  const layouts = {
    row: layoutRule(mediaRules, "flex-direction", "row"),
    iconGrid: layoutRule(mediaRules, "grid-template-rows", "auto auto"),
    pictureGrid: layoutRule(choiceRules, "display", "grid"),
    list: layoutRule(choiceRules, "flex-direction", "row"),
    multiRow: layoutRule(multiCss, "flex-direction", "row"),
    stack: layoutRule(mediaRules, "flex-direction", "column"),
    tile: layoutRule(mediaRules, "flex-flow", "column nowrap"),
    column: layoutRule(chrome, "flex-direction", "column"),
  };
  const edges = ["answer_text", "answer_picture"].map(role => sides.map(([key, side, value]) =>
    targets(theme({ [role]: { ["place." + key]: value } }), "padding-" + side, "0")));
  const hidden = { rows: [{ value: "a", analytics_id: "a", occurrence: 0, item }] };
  const sub = { subtitle: "Detail" };
  for (const place of ["left", "right"]) for (const dir of ["ltr", "rtl"]) {
    const native = placed(place), inserted = placed(place, { a: item });
    // type, choice, settings, media node, layout, outer edges touched by text and picture
    const forms = [
      [icons, glyph, native, icon, "row", "both", "both"],
      [images, glyph, native, icon, "row", "both", "both"],
      [images, image, native, photo, "row", "both", "both"],
      [icons, { ...glyph, description: "Detail" }, native, icon, "iconGrid", "top", "both"],
      [images, { ...image, ...sub }, native, photo, "row", "top", "top"],
      [images, { ...image, ...sub }, pictureRight, photo, "pictureGrid", "top", "both"],
      [images, { ...image, ...sub }, { ...pictureRight, answer_style: { subtitles: false } }, photo, "pictureGrid", "both", "both"],
      [images, pending, pictureRight, slot, "pictureGrid", "both", "both"],
      [icons, glyph, layout("list_circles"), icon, "list", "both", "both"],
      [icons, { ...glyph, ...sub }, layout("list_circles"), icon, "list", "both", "both"],
      [buttons, {}, inserted, media, "row", "both", "none"],
      [icons, glyph, placed(place, { a: { kind: "icon", ...glyph } }), media, "row", "both", "none"],
      [images, image, placed(place, { a: { kind: "picture", media: "new.png", alt: "New" } }), media, "row", "both", "none"],
      [buttons, sub, { ...inserted, ...pictureRight }, media, "pictureGrid", "top", "none"],
      [multi, {}, { ...inserted, ...layout("list_ticks") }, media, "list", "both", "none"],
      [multi, sub, { ...inserted, multi_style: { subtitles: false } }, media, "row", "both", "none"],
      [multi, {}, { multi_style: { buttons: true }, hidden_answer_media: hidden }, "[data-p02-answer-art]", "multiRow", "both", "none"],
      [binary, {}, placed(place, { true: item }), media, "row", "both", "none"],
      [icons, glyph, { ...native, hidden_answer_media: hidden }, "[data-p02-answer-art]", "row", "both", "none"],
      [images, image, placed("top"), photo, "stack", "bottom", "top"],
      [images, image, { answer_media: { tile_size: "small", place, size: "m" } }, photo, "tile", "bottom", "top"],
      [images, glyph, { answer_media: { tile_size: "small", place, size: "m" } }, icon, "row", "both", "both"],
      [images, pending, {}, slot, "column", "bottom", "top"],
      [icons, glyph, {}, icon, "column", "bottom", "top"],
    ] as const;
    for (const [type, fields, dyn, art, form, textEdges, pictureEdges] of forms) {
      const rendered = answer(type, fields, dyn, undefined, dir);
      const { group, button } = rendered;
      const label = [type, art, form, place, dir].join(" ");
      const part = type === images ? "part-picture-answers" : type === multi ? "part-multi-select"
        : type === binary ? "part-yes-no" : "part-choice";
      const title = type === buttons || type === binary ? ".lg-tscard-title" : ".lg-card-title";
      const declared = declareElements(part);
      expect(declared.some(e => e.role === "answer_text" && e.selector === title), label).toBe(true);
      expect(declared.some(e => e.role === "answer_picture" && e.selector === art), label).toBe(pictureEdges !== "none");
      const words = button.querySelector(title)!, visual = button.querySelector(art)!;
      expect(words.parentNode, label).toBe(button);
      expect(visual.parentNode, label).toBe(button);
      expect(layouts[form](button), label).toBe(true);
      if (group.hasAttribute("data-l2-tile")) expect(layouts.tile(button)).toBe(form === "tile");
      if (form === "row" || form === "iconGrid") {
        expect(layoutRule(mediaRules, "flex-direction", "row-reverse")(button), label).toBe(dir === "rtl");
        if (art !== "[data-p02-answer-art]") expect(layoutRule(mediaRules, "order", place === "right" ? "1" : "-1")(visual)).toBe(true);
      }
      if (form === "list" && type === icons) expect(layoutRule(mediaRules, "flex-wrap", "wrap")(button)).toBe(false);
      if (art === "[data-p02-answer-art]") {
        expect(layoutRule(hiddenMediaCss, "display", "inline-flex")(visual)).toBe(true);
        expect(visual.querySelector(media)).toBeTruthy();
      }
      if ("answer_style" in dyn) expect(targets(answerStyleCss, "display", "none")(button.querySelector(".lg-card-desc")!)).toBe(true);
      if ("multi_style" in dyn && "subtitles" in dyn.multi_style) {
        expect(layoutRule(multiCss, "display", "none")(button.querySelector(".lg-card-desc")!)).toBe(true);
      }
      if (art === media && (type === images || type === icons)) {
        expect(layoutRule(mediaRules, "display", "none")(button.querySelector(type === images ? photo : icon)!)).toBe(true);
      }
      if (form === "iconGrid") expect(layoutRule(mediaRules, "grid-area", place === "left" ? "1/1/3/2" : "1/2/3/3")(visual)).toBe(true);
      if (form === "pictureGrid") expect(layoutRule(choiceRules, "grid-row", "1 / -1")(visual)).toBe(true);
      if (form !== "tile") expect(decorate(rendered).innerHTML, label).toBe(group.innerHTML);
      if (art === media) expect(button.children.indexOf(visual) < button.children.indexOf(words), label).toBe(place === "left");
      const other = group.querySelector("button[data-lg-other-trigger]");
      if (other) {
        expect(other.querySelector(title)?.parentNode).toBe(other);
        expect(other.hasAttribute("data-lg-choice")).toBe(false);
        expect(other.querySelector("svg")).toBeTruthy();
        expect.soft(edges[0]!.map(hit => hit(other)), "Other " + label)
          .toEqual([true, type === buttons || form === "pictureGrid" || form === "list"]);
      }
      const expected = [textEdges, pictureEdges].map(edge => sides.map(([, side]) => edge === "both" || edge === side));
      expect.soft(edges.map(pair => pair.map(hit => hit(button))), label).toEqual(expected);
    }
  }
});

it.each(sides)("draws only the stored space %s at theme and part scope, including both breakpoints", (key, side, value) => {
  const other = side === "top" ? "bottom" : "top";
  for (const role of ["answer_text", "answer_picture"]) {
    const text = role === "answer_text";
    const fixture = (look?: Looks) => text
      ? answer(buttons, {}, placed(side === "top" ? "left" : "right", { a: item }), look)
      : answer(icons, { ...glyph, badge: "New" }, placed("right"), look);
    for (const [suffix, block, n] of [
      ["", "", value], ["@phone", `lg-page (max-width: ${bp.mobileMax})`, 0],
      ["@desktop", `lg-page (min-width: ${bp.desktopMin})`, value + 3],
    ] as const) {
      const look = { [role]: { ["place." + key + suffix]: n } };
      const { group, button, node } = fixture(look);
      const child = button.querySelector(text ? ".lg-tscard-title" : icon)!;
      // The old first/last-shown path misses this edge, even though the child shares the row.
      expect(button.children.at(side === "top" ? 0 : -1)).not.toBe(child);
      for (const part of [false, true]) {
        const css = part ? partLookSheet(LOOK_SCOPE, node, bp) : theme(look);
        const reset = targets(css, "padding-" + side, "0", block);
        expect(targets(css, "margin-" + side, n + "px", block)(child)).toBe(true);
        expect(reset(button), role + suffix).toBe(true);
        expect(reset(fixture().button)).toBe(!part);
        expect(reset(group)).toBe(false);
        expect(targets(css, "padding-" + other, "0", block)(button)).toBe(false);
        expect(targets(css, "row-gap", "0", block)(group)).toBe(false);
        if (suffix) expect(targets(css, "padding-" + side, "0")(button)).toBe(false);
      }
    }
  }
});

it("keeps the after-role condition, explicit padding, row spacing and plain button ownership", () => {
  const { group, button } = answer(icons, glyph, placed("left"));
  const after = { answer_text: { "place.above_after.answer_picture": 11 } };
  // Inspect each title selector of the grouped X32 declaration on its own.
  const rules = parse(theme(after));
  rules.walkRules(r => {
    if (r.parent?.type !== "atrule" || r.parent.name !== "scope") return;
    for (const selector of r.selectors) r.cloneBefore({ selector });
    r.remove();
  });
  const css = rules.toString();
  expect(css).toContain(".lg-card-title:is(:scope,:scope *){margin-top:11px!important}");
  const scoped = targets(css, "padding-top", "0", "(:root)");
  expect(scoped(button)).toBe(true);
  expect(scoped(answer(multi, {}, placed("left", { a: item })).button)).toBe(false);
  expect(scoped(answer(icons, glyph, placed("top")).button)).toBe(false);
  expect(targets(css, "padding-top", "0")(button)).toBe(false);
  const explicit = { answer_card: { "box.pad.top": 8, "box.pad.bottom": 6, "place.above": 12 } };
  const sheet = theme({ ...explicit, answer_text: { "place.above": 17 }, answer_picture: { "place.below": 15 } });
  expect(targets(sheet, "padding-top", "8px")(button)).toBe(true);
  expect(targets(sheet, "padding-bottom", "6px")(button)).toBe(true);
  expect(targets(sheet, "row-gap", "12px")(group)).toBe(true);
  parse(sheet).walkDecls(/^padding-(top|bottom)$/, d => {
    if (d.value === "0" && d.parent?.type === "rule") {
      for (const sel of d.parent.selectors) expect(sel.startsWith(LOOK_SCOPE + " :where(")).toBe(true);
    }
  });
  expect(lookSideCss(LOOK_SCOPE, { answer_text: { "text.size": 16 }, answer_picture: { "place.left": 4 } }, bp)).toBe("");
  const plain = answer(buttons, {}, placed("right", { a: item }), undefined, "ltr", true).button;
  expect(targets(sheet, "margin-top", "17px")(plain)).toBe(true);
  expect(targets(sheet, "padding-top", "0")(plain)).toBe(false);
});
