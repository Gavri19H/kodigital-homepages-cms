import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderImageBlock } from "../src/public/leadgen/components/presets";
import { toPublicComponent, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import * as l3 from "../src/public/leadgen/dynamic/l3";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Fields = Record<string, unknown>;
const right = "2026/12/07/after.webp";
const textRow = { label: "Pace", left: "Before", right: "After", shown_as: "text" };
const levelRow = { label: "Fitness level", left: "1", right: 5, shown_as: "level_bars" };
const shapes = [["square", "1 / 1"], ["4_3", "4 / 3"], ["tall_3_4", "3 / 4"]] as const;
const once = "slides_once_show_moves";
const wiggle = "wiggles_until_first_touch";
beforeAll(() => {
  __resetDynamicRegistryForTests();
  registerDynamicLanes([l3]);
});
afterAll(__resetDynamicRegistryForTests);

function image(settings?: Fields): LeadgenComponentNode {
  return {
    type: "ImageBlock", question_id: "comparison",
    props: { source: "media", logoMediaId: "2026/12/07/before.webp", alt: "Before",
      ...(settings && { dyn: { compare: { right, ...settings } } }) },
  };
}

function errors(settings: Fields) {
  return validateSectionContent({ components: [image(settings)] }).errors;
}
function projected(settings: Fields) {
  return toPublicComponent(image(settings)).dyn?.compare;
}

type Hooks = { decorateComponent(part: PublicSectionComponent, el: MiniNode): void; answer(key: string, value: unknown): void };

function draw(settings: Fields, reduced = false, theme: Record<string, string> = {}) {
  const node = image(settings);
  const html = renderImageBlock(node, defaultFunnelDesign);
  const document = miniDocument(`<html><head></head><body>${html}</body></html>`);
  const createElement = document.createElement;
  document.createElement = tag => {
    const el = createElement(tag);
    Object.defineProperties(el.style, {
      setProperty: { value: (name: string, value: string) => { el.style[name] = value; } },
      removeProperty: { value: (name: string) => { delete el.style[name]; } },
    });
    return el;
  };
  const values: Fields = {};
  const register = vi.fn<(lane: string, hooks: Hooks) => void>();
  const matchMedia = vi.fn((query: string) => ({ matches: reduced && query === "(prefers-reduced-motion: reduce)" }));
  const getComputedStyle = () => ({ getPropertyValue: (name: string) => theme[name] ?? "" });
  const window = { __LG_DYN__: { register, vars: (ref: string) => values[ref] }, matchMedia, getComputedStyle };
  runInNewContext(LG_DYN_PACKS["l3-compare"]!.js, { document, window, matchMedia, getComputedStyle });
  const hooks = register.mock.calls[0]![1];
  const host = document.querySelector(".lg-image-block")!;
  const original = host.querySelector("img")!;
  const decorate = () => hooks.decorateComponent(toPublicComponent(node), host);
  decorate();
  const box = host.querySelector("[data-lg-compare]")!;
  const handle = box.querySelector("[role=slider]")!;
  function answer(key: string, value: unknown) {
    values["answer:" + key] = value;
    hooks.answer(key, value);
  }
  return { document, host, original, box, handle, matchMedia, decorate, answer };
}

describe("Before / after settings at save and projection", () => {
  it("accepts all shapes, all 14 theme colours, and all three hints on the registered ImageBlock group", () => {
    for (const fields of [
      ...shapes.map(([shape]) => ({ shape })), ...FUNNEL_TOKEN_ROLES.map(handle_colour => ({ handle_colour })),
      ...["none", once, wiggle].map(handle_hint => ({ handle_hint })),
    ]) {
      expect(errors(fields)).toEqual([]);
      expect(projected(fields)).toStrictEqual({ right, ...fields });
    }
  });

  it("keeps the picked variables for row values, captions and chips in one map", () => {
    const rows = [{ ...textRow, left: "{{v:speed}} km/h" }, { ...levelRow, right: "{{v:fitness}}" }];
    const settings = { rows_under_pictures: rows, right_caption: "{{v:caption}}", left_chips: ["{{v:speed}}"],
      spans: { speed: { var: "answer:speed" }, fitness: { var: "answer:fitness" }, caption: { var: "answer:title" } } };
    expect(errors(settings)).toEqual([]);
    expect(projected(settings)).toStrictEqual({ right, ...settings });
    expect(errors({ ...settings, spans: { ...settings.spans, extra: { var: "answer:extra" } } }))
      .toContainEqual(expect.objectContaining({ path: "components[0].props.dyn.compare.spans.extra" }));
  });

  it.each([
    ["shape", "wide", "Shape"], ["handle_colour", "#ffffff", "Handle colour"],
    ["handle_hint", true, "Handle hint"], ["rows_under_pictures", "Pace", "Rows under the pictures"],
  ])("names the control and omits an invalid %s", (key, value, label) => {
    const settings = { [String(key)]: value };
    expect(errors(settings)).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.compare." + key, message: expect.stringContaining(String(label)),
    }));
    expect(projected(settings)).toStrictEqual({ right });
  });

  it("caps the list at 12, accepts both ends of the level scale, and rejects incomplete rows and invalid levels", () => {
    const full = Array.from({ length: 12 }, () => ({ ...levelRow, left: 0 }));
    expect(errors({ rows_under_pictures: full })).toEqual([]);
    expect(projected({ rows_under_pictures: full })).toStrictEqual({ right, rows_under_pictures: full });
    for (const rows of [
      [...full, textRow], [null], [{ label: "Pace" }], [{ ...textRow, shown_as: "bars" }],
      [{ ...textRow, label: "a".repeat(121) }], [{ ...textRow, left: {} }], [{ ...textRow, right: "a".repeat(121) }],
      ...[-1, 6, 2.5, "3.5", "", true, "{{v:missing}}", "Level {{v:n}}"].map(left => [{ ...levelRow, left }]),
    ]) {
      expect(errors({ rows_under_pictures: rows })).toContainEqual(expect.objectContaining({
        message: expect.stringContaining("Rows under the pictures"),
      }));
      expect(projected({ rows_under_pictures: rows })).toStrictEqual({ right });
    }
    expect(errors({ rows_under_pictures: [{ ...textRow, extra: true }] })).toContainEqual(expect.objectContaining({
      path: "components[0].props.dyn.compare.rows_under_pictures[0].extra", message: expect.stringContaining("Rows under the pictures"),
    }));
  });
});

describe("Before / after in the generated visitor pack", () => {
  it("keeps a plain picture on the classic path and the legacy comparison at its natural height", () => {
    const config = { sections: [{ components: [toPublicComponent(image())] }] } as LeadgenPublicConfig;
    expect(usesDynamic(config)).toBe(false);
    expect(packsFor(config)).toStrictEqual({ first: [], later: [] });
    const fields = { start: 35, left_label: "Now", left_chips: ["A"] };
    expect(errors(fields)).toEqual([]);
    expect(projected(fields)).toStrictEqual({ right, ...fields });
    const { document, host, original, box, handle, matchMedia } = draw(fields);
    expect(host.children).toEqual([box]);
    expect(Object.fromEntries(box.attrs)).toStrictEqual({ "data-lg-compare": "" });
    expect(box.children.map(n => n.tagName)).toEqual(["IMG", "IMG", "DIV", "DIV", "DIV"]);
    expect(box.children[0]).toBe(original);
    expect(box.style).toEqual({});
    expect(box.children[1]!.style.clipPath).toBe("inset(0 0 0 35%)");
    expect(handle.style).toEqual({ left: "35%" });
    expect(handle.textContent).toBe("‹ ›");
    expect(handle.children[0]!.style).toEqual({});
    expect(document.head!.children.map(el => el.id)).toEqual(["lg-l3-compare"]);
    expect(document.head!.textContent).not.toMatch(/aspect-ratio|@keyframes|data-lg-compare-rows/);
    expect(matchMedia).not.toHaveBeenCalled();
  });

  it.each(shapes)("crops both pictures to the %s box", (shape, ratio) => {
    const { box, handle, host } = draw({ shape });
    expect(box.style.aspectRatio).toBe(ratio);
    expect(box.querySelectorAll("img").map(img => img.style.objectFit)).toEqual(["cover", "cover"]);
    expect(handle.style).toEqual({ left: "50%" });
    expect(host.children).toHaveLength(1);
  });

  it("uses the selected theme fill on the line and knob, with the theme's contrasting mark", () => {
    for (const role of ["card_background", "text_primary"]) {
      const { box, handle } = draw({ handle_colour: role }, false, { ["--lg-dyn-ink-on-" + role]: "#abc" });
      const knob = handle.children[0]!;
      expect(handle.style.backgroundColor).toBe(`var(--lg-dyn-role-${role})`);
      expect(knob.style.backgroundColor).toBe(handle.style.backgroundColor);
      expect(knob.style.color).toContain("--lg-dyn-ink-on-" + role);
      expect(box.style).toEqual({});
    }
    const { handle } = draw({ handle_colour: "accent" }, false, {
      "--lg-dyn-role-accent": "#fff", "--lg-dyn-role-button_primary_text": "#fff", "--lg-dyn-role-text_primary": "#111",
    });
    expect(handle.children[0]!.style.color).toContain("--lg-dyn-role-text_primary");
  });

  it("slides the divider and the clip together once, then restores the authored split", () => {
    const { document, box, handle, decorate } = draw({ handle_hint: once, start: 95 });
    expect(box.getAttribute("data-lg-compare-hint")).toBe(once);
    const peak = parseFloat(box.style["--lg-compare-hint-position"]!);
    expect(peak).toBeGreaterThanOrEqual(5);
    expect(peak).toBeLessThan(95);
    const css = document.head!.textContent;
    expect(css).toContain("left:var(--lg-compare-hint-position)");
    expect(css).toContain("clip-path:inset(0 0 0 var(--lg-compare-hint-position))");
    expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*no-preference\)/);
    expect(css).toMatch(/\[data-lg-compare-hint[^\]]*\]>\[data-lg-compare-handle\]\{animation-name:lg-compare-handle-hint/);
    expect(css).toMatch(/\[data-lg-compare-hint[^\]]*\]>img\+img\{animation-name:lg-compare-clip-hint/);
    const end = { type: "animationend", animationName: "lg-compare-handle-hint" };
    handle.fire(end.type, end);
    decorate();
    expect(box.hasAttribute("data-lg-compare-hint")).toBe(false);
    expect(handle.style.left).toBe("95%");
    expect(box.children[1]!.style.clipPath).toBe("inset(0 0 0 95%)");
  });

  it.each(["pointer", "key"])("wiggles until the first %s input and leaves the slider interactive", input => {
    const { document, box, handle, decorate } = draw({ handle_hint: wiggle, start: 5 });
    expect(box.getAttribute("data-lg-compare-hint")).toBe(wiggle);
    expect(parseFloat(box.style["--lg-compare-hint-position"]!)).toBeGreaterThan(5);
    expect(document.head!.textContent).toMatch(/\[data-lg-compare-hint=wiggles_until_first_touch\][^{]*\{animation-iteration-count:infinite/);
    if (input === "pointer") {
      const event = { type: "pointerdown", button: 0, pointerId: 1, clientX: 72 };
      box.fire(event.type, event);
      expect(handle.style.left).toBe("72%");
    } else {
      handle.fire("keydown", { key: "Tab" });
    }
    decorate();
    expect(box.hasAttribute("data-lg-compare-hint")).toBe(false);
    handle.fire("keydown", { key: "ArrowRight" });
    expect(handle.getAttribute("aria-valuenow")).toBe(input === "pointer" ? "77" : "10");
  });

  it("keeps both hints still for reduced motion and honours an explicit None", () => {
    for (const [hint, reduced] of [[once, true], [wiggle, true], ["none", false]] as const) {
      const { document, box, handle } = draw({ handle_hint: hint, start: 30 }, reduced);
      expect(document.head!.textContent).not.toContain("@keyframes");
      expect(box.hasAttribute("data-lg-compare-hint")).toBe(false);
      expect(handle.style.left).toBe("30%");
    }
  });

  it("keeps the visitor's split when an answer updates a caption and a row on a styled comparison", () => {
    const token = "{{v:pace}}";
    const settings = {
      shape: "4_3", handle_colour: "accent", handle_hint: wiggle, start: 40,
      left_caption: token, rows_under_pictures: [{ ...textRow, right: token }],
      spans: { pace: { var: "answer:pace" } },
    };
    expect(errors(settings)).toEqual([]);
    expect(projected(settings)).toStrictEqual({ right, ...settings });
    const { box, handle, host, answer } = draw(settings);
    handle.fire("keydown", { key: "ArrowRight" });
    answer("pace", "Brisk");
    expect(box.querySelector("[data-lg-compare-label=left]")!.textContent).toBe("Brisk");
    expect(host.querySelector("[data-lg-compare-value=right]")!.textContent).toBe("Brisk");
    expect(handle.getAttribute("aria-valuenow")).toBe("45");
    expect(box.style.aspectRatio).toBe("4 / 3");
    expect(handle.style.backgroundColor).toBe("var(--lg-dyn-role-accent)");
    expect(box.hasAttribute("data-lg-compare-hint")).toBe(false);
  });

  it("renders two sides below the pictures, escapes text, and refreshes text and all five level bars on answer", () => {
    const { document, box, host, handle, answer, decorate } = draw({
      rows_under_pictures: [
        { label: "<b>Pace</b>", left: "{{v:name}}", right: "A & B", shown_as: "text" },
        { ...levelRow, left: "{{v:level}}", right: "5" },
      ],
      spans: { name: { var: "answer:name" }, level: { var: "answer:level" } },
    });
    const list = host.querySelector("ul")!;
    expect(host.children).toEqual([box, list]);
    expect(list.children.map(el => el.tagName)).toEqual(["LI", "LI"]);
    const [text, levels] = list.children;
    expect(text!.children[0]!.textContent).toBe("<b>Pace</b>");
    expect(text!.children[2]!.textContent).toBe("A & B");
    const [before, after] = levels!.querySelectorAll("[role=img]");
    expect(before!.hidden).toBe(true);
    expect(after!.children).toHaveLength(5);
    expect(after!.getAttribute("aria-label")).toBe("5 out of 5");
    const filled = (cell: MiniNode) => cell.querySelectorAll('[data-filled="true"]').length;
    expect(filled(after!)).toBe(5);
    answer("name", "<i>Alex</i>");
    expect(text!.children[1]!.textContent).toBe("<i>Alex</i>");
    expect(text!.innerHTML).toContain("&lt;i&gt;Alex&lt;/i&gt;");
    expect(text!.querySelector("b,i")).toBeNull();
    for (const value of [0, "3", 5]) {
      answer("level", value);
      expect(before!.hidden).toBe(false);
      expect(before!.children).toHaveLength(5);
      expect(filled(before!)).toBe(Number(value));
      expect(before!.getAttribute("aria-label")).toBe(value + " out of 5");
    }
    for (const value of [undefined, "", 2.5, 9, "three"]) {
      answer("level", value);
      expect(before!.hidden).toBe(true);
      expect(before!.hasAttribute("aria-label")).toBe(false);
    }
    expect(document.head!.textContent).toMatch(/\[data-filled=true\]\{background:var\(--lg-dyn-role-[a-z_]+\)/);
    decorate();
    expect(host.querySelectorAll("ul")).toHaveLength(1);
    expect(handle.style).toEqual({ left: "50%" });
    expect(box.style.aspectRatio).toBeUndefined();
  });
});
