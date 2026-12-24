import { existsSync } from "node:fs";
import { transform, type Selector } from "lightningcss";
import { chromium } from "playwright";
import { parse } from "postcss";
import { afterAll, expect, it, onTestFinished } from "vitest";
import { load, VIEWPORTS, WIDTHS } from "../scripts/dyn-look/check7";
import { drawPlace, PLACES, saveLook, setup, teardown, type Place } from "./helpers/dyn-look-check7-pages";
import { parseHtml, type MiniNode } from "./helpers/mini-dom";

afterAll(teardown);
type Card = "default" | "frameless" | "bare" | "card";
const gap = { "place.above": 17, "place.below": 17 };

// Keep the same first question on the visitor page and in the Studio draft.
// A theme id alone selects a minimal frame, so remove it for the legacy shell.
async function render(place: Place, card: Card, values: Record<string, number> | null = gap) {
  const h = await setup();
  const frame = card === "frameless" ? null : JSON.stringify({
    template: "centered", version: 1, header: { enabled: true, row_height_px: 64 }, back: { style: "hidden" },
    progress: { style: "bar", position: "under_header" },
    section_slot: card === "default" ? {} : { card },
  });
  const theme = card === "frameless" ? null : h.funnel.theme_json;
  h.db.prepare("UPDATE leadgen_funnels SET frame_config_json=?,theme_json=? WHERE id=?").run(frame, theme, h.funnel.id);
  const record = values ? await saveLook(h, "column", values) : h.record;
  if (typeof record === "string") throw new Error(record);
  const question = {
    continue_mode: "button", design_overrides_json: null, headline_text: "Question",
    content_json: JSON.stringify({ components: [
      { type: "QuestionHeadline", question_id: "title", bind: "section_headline" },
      { type: "ContinueButton", question_id: "next" },
    ] }),
  };
  const input = structuredClone(h.input);
  Object.assign(input.funnel, { frame_config_json: frame, theme_json: theme });
  // A single screen makes its card both the first and last shown child.
  input.sections = input.sections.slice(0, 1);
  input.popups = [];
  Object.assign(input.sections[0]!.section, question);
  return drawPlace({ ...h, input, section: { ...h.sections[0]!, ...question } }, place, record);
}

// Like sc13-answer-gaps, use Lightning CSS for selector syntax and match the parsed
// compounds against the rendered tree. The padding rules use child-relative :has.
function matches(el: MiniNode | null, sel: Selector, scope?: MiniNode): boolean {
  if (el?.nodeType !== 1) return false;
  for (let i = sel.length - 1; i >= 0; i--) {
    const s = sel[i]!;
    if (s.type === "combinator") {
      const left = sel.slice(0, i);
      if (s.value === "child") return matches(el.parentNode, left, scope);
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
      default: throw Error(s.kind);
    }
  }
  return true;
}

function drawing(html: string) {
  const doc = parseHtml(html);
  const card = doc.querySelector(".lg-question-card")!;
  const content = card.closest(".lg-content")!;
  const slot = card.closest(".lg-frame-slot");
  const css = parse(doc.querySelectorAll("style").map(node => node.textContent).join("\n"));
  // Read the design's shorthand and the important longhands separately. The
  // latter override the former regardless of the order of the two sheets.
  function hits(el: MiniNode, property: RegExp, important: boolean) {
    const found: string[] = [];
    css.walkDecls(property, d => {
      const r = d.parent;
      if (r?.type !== "rule" || !!d.important !== important) return;
      if (d.prop.startsWith("margin") && d.value === "0") return;
      if (!important && !r.selector.endsWith(".lg-question-card")) return;
      const selectors: Selector[] = [];
      transform({ filename: "column.css", code: Buffer.from(r.selector + "{}"),
        visitor: { Selector(sel) { selectors.push(sel); } } });
      if (selectors.some(s => matches(el, s))) {
        const width = r.parent?.type === "atrule" ? r.parent.params + " " : "";
        found.push(width + d.prop + ":" + d.value);
      }
    });
    return found;
  }
  return { card, content, slot, hits };
}

for (const place of ["page", "canvas"] as const) {
  for (const kind of ["default", "frameless", "bare", "card"] as const) {
    it(`${place} · ${kind} · the column gap clears transparent padding and preserves the painted card`, async () => {
      const { card, content, slot, hits } = drawing(await render(place, kind));
      expect(!!slot).toBe(kind !== "frameless");
      expect(hits(slot ?? card, /^margin-(top|bottom)$/, true)).toEqual(["margin-top:17px", "margin-bottom:17px"]);
      const padding = /^padding-(top|bottom)$/;
      const reset = ["padding-top:0", "padding-bottom:0"];
      expect(hits(content, padding, true)).toEqual(reset);
      if (kind === "bare") {
        expect(hits(card, /^background$/, false)).toContain("background:transparent");
        expect(hits(card, padding, true)).toEqual(reset);
        return;
      }
      const phone = "(max-width: 480px) ";
      expect(hits(card, /^background$/, false).sort()).toEqual(kind === "card"
        ? [phone + "background:transparent", "background:#FFFFFF"] : ["background:#FFFFFF"]);
      expect(hits(card, /^padding$/, false)).toEqual(["padding:44px 46px 40px", phone + "padding:28px 20px 24px"]);
      // Explicit Card paints only on desktop. Check its desktop inset independently.
      const cleared = hits(card, padding, true);
      expect(kind === "card" ? cleared.filter(s => !s.startsWith(phone)) : cleared).toEqual([]);
    });
  }

  it(`${place} · X41 stored column padding still replaces the design inset`, async () => {
    const { card, slot, hits } = drawing(await render(place, "default", { "box.pad.top": 11, "box.pad.bottom": 13 }));
    const padding = /^padding-(top|bottom)$/;
    expect(hits(slot!, padding, true)).toEqual(["padding-top:11px", "padding-bottom:13px"]);
    expect(hits(card, padding, true)).toEqual(["padding-top:0", "padding-bottom:0"]);
  });
}

const browserTest = it.skipIf(!existsSync(chromium.executablePath()));
for (const place of PLACES) for (const width of WIDTHS) {
  browserTest(`${place} ${width} · 17px outside the painted card, unchanged headline inset`, async () => {
    const browser = await chromium.launch();
    onTestFinished(() => browser.close());
    const page = await browser.newPage({ viewport: VIEWPORTS[width] });
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    async function measure(values: typeof gap | null) {
      await load(page, await render(place, "default", values), "column");
      return page.evaluate<{ inset: number; outside: number; padding: string }>(`(() => {
        const card = document.querySelector(".lg-question-card");
        const title = card.querySelector(".lg-headline").getBoundingClientRect();
        const progress = document.querySelector(".lg-frame-progress").getBoundingClientRect();
        const box = card.getBoundingClientRect(), style = getComputedStyle(card);
        if (!title.height || !progress.height || style.backgroundColor === "rgba(0, 0, 0, 0)") throw Error("Missing painted edge");
        return { inset: title.top - box.top, outside: box.top - progress.bottom, padding: style.paddingBottom };
      })()`);
    }
    const baseline = await measure(null);
    expect(baseline.inset).toBeGreaterThanOrEqual(width === 390 ? 28 : 44);
    expect(await measure(gap)).toEqual({ ...baseline, outside: 17 });
  });
}
