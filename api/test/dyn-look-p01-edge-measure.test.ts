// Orders 166 and 175, S0's rule (REQUESTS line 3113) for "Edge to edge" (place.bleed), measured on the visitor page in a browser:
// (1) alone in its row an element reaches both edges; (2) beside something in the same row the choice has no meaning and the
// element stays where it is without it; (3) the page is never wider than the screen. Every kind that offers it, at 390 and 1280.
// The edges are those of the container the drawing measures from (100cqi): the page's column, or the card, pop-up or frame row around it.
import { existsSync } from "node:fs";
import { chromium } from "playwright";
import { afterAll, describe, expect, it } from "vitest";
import { lookPanelKinds, lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import { closePages, onPage, part, ROOT, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { lookFixture } from "./helpers/dyn-look-places";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

type Seen = { alone: boolean; what: string; left: number; right: number; was: { left: number; right: number }; edges: { left: number; right: number } };
const ROLES = lookPanelKinds().map(kind => kind.role)
  .filter(role => role !== "answer_picture" && lookPanelRole(role).tabs.some(tab => tab.keys.some(key => key.key === "place.bleed")));
// The kinds crew A saw miss an edge while alone in their row.
const MISSED = ["back_button", "headline", "field_label", "error_text", "answer_text", "button"];
const ENTRIES = ["part-headline", "part-subheadline", "part-text", "part-choice", "part-picture-answers", "part-multi-select", "part-yes-no", "part-dropdown",
  "part-slider", "part-number", "part-email", "part-free-text", "part-tick-box", "part-picture", "part-divider", "part-card", "part-legal", "part-button"];
const TOLERANCE = 1;

/** Runs in the page: puts the sheet in, reads every element it reaches, without and with it. */
const read = ({ css, probe }: { css: string; probe: string }) => {
  const doc = (globalThis as any).document, view = globalThis as any;
  const put = (text: string) => { const style = doc.createElement("style"); style.textContent = text; doc.head.appendChild(style); return style; };
  // The selectors of the drawing itself name the elements, whatever it writes on them.
  const marker = put(probe), selectors: string[] = [];
  const walk = (rules: any) => { for (const rule of rules) { if (rule.selectorText && rule.style.length) selectors.push(rule.selectorText); if (rule.cssRules?.length) walk(rule.cssRules); } };
  walk(marker.sheet.cssRules);
  marker.remove();
  const box = (el: any) => el.getBoundingClientRect(), shown = (el: any) => { const r = box(el); return r.width > 0 && r.height > 0 && view.getComputedStyle(el).visibility !== "hidden"; };
  const elements = [...new Set(selectors.flatMap(sel => { try { return [...doc.querySelectorAll(sel)]; } catch { return []; } }))].filter(shown);
  const container = (el: any) => { let up = el.parentElement; while (up && view.getComputedStyle(up).containerType === "normal") up = up.parentElement; return up ?? doc.documentElement; };
  const edgesOf = (el: any) => {
    const r = box(el), s = view.getComputedStyle(el), px = (name: string) => parseFloat(s[name]) || 0;
    return { left: r.left + px("borderLeftWidth") + px("paddingLeft"), right: r.right - px("borderRightWidth") - px("paddingRight") };
  };
  // Beside something: up to the container, another box or words stand to its left or right at the same height.
  const alone = (el: any) => {
    const top = container(el);
    for (let at = el; at && at !== top; at = at.parentElement) for (const other of at.parentElement?.childNodes ?? []) {
      if (other === at) continue;
      const range = doc.createRange();
      if (other.nodeType === 3 && other.textContent.trim()) range.selectNodeContents(other); else if (other.nodeType !== 1 || !shown(other)) continue;
      const b = other.nodeType === 3 ? range.getBoundingClientRect() : box(other), a = box(el);
      if (b.width > 0 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 2 && (b.right <= a.left + 1 || b.left >= a.right - 1)) return false;
    }
    return true;
  };
  const before = elements.map(el => ({ alone: alone(el), was: { left: box(el).left, right: box(el).right }, edges: edgesOf(container(el)) }));
  const width = () => doc.documentElement.scrollWidth, narrow = width(), style = put(css);
  const seen = elements.map((el, i) => ({ ...before[i]!, left: box(el).left, right: box(el).right,
    what: `${el.tagName.toLowerCase()}.${String(el.className?.baseVal ?? el.className).split(" ")[0]} in ${el.closest("[data-component-type]")?.getAttribute("data-component-type") ?? "the frame"}` }));
  const wide = width();
  style.remove();
  return { seen, wide, narrow, screen: view.innerWidth };
};

describe.skipIf(!hasSqlite || !existsSync(chromium.executablePath()))("Edge to edge on the page", () => {
  afterAll(closePages);
  it.each(WIDTHS)("at %i: alone both edges, beside something as without it, never wider than the screen", async width => {
    ensureDynamicRegistered();
    const parts = ENTRIES.map((entry, i) => part(entry, i + 1));
    // Two of them share a row, as "Side by side with the next part" stores it.
    const pair = [part("part-text", 90), part("part-dropdown", 91)].map(node => ({ ...node, layout: { ...node.layout, row: "edge" } }));
    const nodes = [...parts, ...pair], wrong: string[] = [], alone = new Set<string>(), beside = new Set<string>();
    const design = getFunnelDesign("default"), sheet = (role: string, value: unknown) => lookCss(LOOK_SCOPE, { [role]: value } as never, design.breakpoints, { design } as never);
    await onPage([ROOT(nodes[0]!.question_id as string)], lookFixture({ parts: nodes }), width, async page => {
      for (const role of ROLES) {
        const { seen, wide, narrow, screen } = await page.evaluate(read, { css: sheet(role, { "place.bleed": true }), probe: sheet(role, { "place.bleed": true }) }) as { seen: Seen[]; wide: number; narrow: number; screen: number };
        if (narrow <= screen && wide > screen) wrong.push(`${role}: the page is ${wide} wide on a screen of ${screen}`);
        for (const one of seen) {
          (one.alone ? alone : beside).add(role);
          const want = one.alone ? one.edges : one.was, at = (v: { left: number; right: number }) => `${v.left.toFixed(1)} to ${v.right.toFixed(1)}`;
          if (Math.abs(one.left - want.left) > TOLERANCE || Math.abs(one.right - want.right) > TOLERANCE) wrong.push(`${role}, ${one.alone ? "alone" : "beside"}, ${one.what}: ${at(one)}, wanted ${at(want)}`);
        }
      }
    });
    const lines = [...new Set(wrong)];
    console.log(`EDGE ${width}: ${lines.length} wrong; alone seen: ${[...alone].join(" ")}; beside seen: ${[...beside].join(" ")}; not on this page: ${ROLES.filter(role => !alone.has(role) && !beside.has(role)).join(" ")}\n${lines.map(line => `EDGE ${width} ${line}`).join("\n")}`);
    expect(MISSED.filter(role => !alone.has(role) && !beside.has(role)), "kinds that missed before and are not on this page").toEqual([]);
    expect(lines).toEqual([]);
  }, 180_000);
});
