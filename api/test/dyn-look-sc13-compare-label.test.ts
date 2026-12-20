import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import type { CompareOptions } from "../src/public/leadgen/dynamic/l3/content-types";
import { lookEntryOf, M02_TYPE_MAP } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { valueCanvasScript } from "../src/public/leadgen/dynamic/r6-p06/preview-values";
import { roleRegistry } from "../src/public/leadgen/look/roles";
import { role } from "../src/public/leadgen/look/roles/compare_label";
import { parseDom, specIfMatches } from "./helpers/leadgen-visible-paint";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const registry = roleRegistry([role], [role.id]);
const declarations = registry.declareElements("part-beforeafter");
const { compareHooks } = await vi.importActual<{ compareHooks: {
  decorateComponent(props: { dyn: { compare: CompareOptions } }, host: MiniNode): void;
  answer(key: string, value: string): void;
} }>("../src/public/leadgen/dynamic/l3/client/compare");

afterEach(() => vi.unstubAllGlobals());

function* scenarios() {
  for (const look of ["slider", "side_by_side"] as const) {
    for (const mode of ["legacy", "height only", "typed"]) {
      for (const missing of ["neither", "label", "caption"]) {
        yield { look, mode, missing };
      }
    }
  }
}

it.each(["visitor", "canvas"])("declares each %s comparison line once in both type orders", async writer => {
  expect(role).toMatchObject({ id: "compare_label", label: "Compare label", owner: "S5" });
  expect(role.elements).toHaveLength(2);
  expect(declarations).toEqual([
    { role: "compare_label", selector: "[data-lg-compare-label] > small" },
    { role: "compare_label", selector: "[data-lg-compare-label] > strong" },
  ]);

  for (const { look, mode, missing } of scenarios()) {
    const compare: CompareOptions = {
      look, right: "right.png", left_chips: ["A"], right_chips: ["B"],
      rows_under_pictures: [{ label: "Row", left: "A", right: "B", shown_as: "text" }],
      spans: { item: { var: "answer:item", fallback: "initial" } },
    };
    if (mode === "typed") compare.label_size_px = 16;
    if (mode === "height only") compare.height_px = 240;
    for (const side of ["left", "right"] as const) {
      if (missing !== "label") compare[`${side}_label`] = `${side} label {{v:item}}`;
      if (missing !== "caption") compare[`${side}_caption`] = `${side} caption {{v:item}}`;
    }
    const part = { type: "ImageBlock", question_id: "pair", props: { dyn: { compare } } };
    expect(lookEntryOf(M02_TYPE_MAP, part)).toBe("part-beforeafter");
    const doc = miniDocument(`<head></head><section id="lg-studio-canvas-render">
      <div data-question-id="pair"><img class="lg-image-block-img"><small>Other</small><strong>Other</strong></div>
    </section>`);
    const host = doc.querySelector("[data-question-id]")!;
    if (mode !== "legacy") host.setAttribute("data-lg-compare-custom", "");

    function check(value: string) {
      const els = parseDom(host.innerHTML);
      const groups = els.filter(el => el.attrs.has("data-lg-compare-label"));
      expect(groups).toHaveLength(2);
      for (const side of ["left", "right"]) {
        const group = groups.find(el => el.attrs.get("data-lg-compare-label") === side)!;
        const lines = els.filter(el => el.parent === group.index);
        const order = mode === "typed" ? ["label", "caption"] : ["caption", "label"];
        // The original canvas keeps an empty tag for an absent line.
        const keepEmpty = writer === "canvas" && mode === "legacy";
        expect(lines.map(el => [el.tag, el.text])).toEqual(order.flatMap((key, i) =>
          key === missing && !keepEmpty ? [] : [[i ? "strong" : "small", key === missing ? "" : `${side} ${key} ${value}`]]));
      }
      // Check every node, including the wrappers, chips, handle and unrelated text.
      for (const el of els) {
        const matches = declarations.filter(d => specIfMatches(d.selector, el, els) !== null);
        const line = groups.some(group => group.index === el.parent);
        expect(matches.map(d => d.role)).toEqual(line ? ["compare_label"] : []);
      }
    }

    if (writer === "visitor") {
      let answer: string | undefined;
      vi.stubGlobal("document", doc);
      vi.stubGlobal("window", { __LG_DYN__: { vars: () => answer } });
      compareHooks.decorateComponent(part.props, host);
      check("initial");
      answer = "updated";
      compareHooks.answer("item", answer);
    } else {
      const document = miniDocument('<iframe id="lg-studio-canvas-frame"></iframe><input data-frame-pick-quote value="sample">');
      const frame = Object.assign(document.querySelector("iframe")!, { contentDocument: doc });
      runInNewContext(valueCanvasScript, {
        document, window: {}, MutationObserver: class { observe() {} },
        inspector: { studio: { state: () => ({ content: { components: [part] } }) } },
        fetch: async () => ({ ok: true, json: async () => ({ text: "updated" }) }),
      });
      frame.fire("load");
      check("initial");
      await new Promise<void>(resolve => setImmediate(resolve));
    }
    const chips = host.querySelectorAll("[data-lg-compare-chips]").flatMap(row => row.children);
    expect(chips.map(chip => chip.textContent)).toEqual(["A", "B"]);
    const handle = writer === "visitor" ? "[data-lg-compare-handle]" : "[data-p06-compare-handle]";
    expect(host.querySelectorAll(handle)).toHaveLength(look === "slider" && (writer === "visitor" || mode !== "legacy") ? 1 : 0);
    check("updated");
  }
});
