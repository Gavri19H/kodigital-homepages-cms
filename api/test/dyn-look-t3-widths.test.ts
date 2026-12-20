import { parse, type Root } from "postcss";
import { afterAll, beforeAll, expect, it } from "vitest";
import type { LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { resolveTokens, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { LOOK_SCOPE, lookAttrs, mergeThemeLooks, partLookSheet, themeLookSheet, type LookBreakpoints } from "../src/public/leadgen/look";
import { canvasRequestBody, setup, teardown } from "./helpers/dyn-look-check7-pages";

const saved = {
  headline: { "text.size": 23, "text.size@desktop": 30, "text.size@phone": 19 },
  column: { "box.pad.right@desktop": 24, "box.pad.left@phone": 12 },
};
const funnel = { headline: { "text.size@desktop": 33, "text.size@phone": 18 } };
const part = { look: { headline: {
  "text.size": 25, "text.size@desktop": 37, "text.size@phone": 21,
  "place.below@desktop": 14, "place.above@phone": 7,
} } };
const phoneOnly = { look: { headline: { "text.size@phone": 16 } } };
const content: LeadgenSectionContent = { components: [
  { type: "QuestionHeadline", question_id: "first", props: { text: "First" } },
  { type: "QuestionHeadline", question_id: "second", props: { text: "Second" }, ...part },
  { type: "QuestionHeadline", question_id: "third", props: { text: "Third" }, ...phoneOnly },
] };

const container = `body:has(${LOOK_SCOPE})`;
const heading = `${LOOK_SCOPE} h1.lg-headline`;
const partTag = `data-lg-look="${lookAttrs(part)["data-lg-look"]}"`;
const phoneTag = `data-lg-look="${lookAttrs(phoneOnly)["data-lg-look"]}"`;
const scoped = (tag: string) => `${heading}[${tag}],${LOOK_SCOPE} [${tag}] h1.lg-headline`;
const partHeading = scoped(partTag);
const phoneHeading = scoped(phoneTag);
const custom = { mobileMax: "29.5rem", desktopMin: "53rem" };

function sheet(name: string, css: string, bp: Required<LookBreakpoints>, html: string | null) {
  return { name, css: parse(css), html,
    desktop: `@container lg-page (min-width: ${bp.desktopMin})`, phone: `@container lg-page (max-width: ${bp.mobileMax})` };
}

// Use the server documents directly. drawFourPlaces launches Chromium to assemble Play's frame.
const sheets: ReturnType<typeof sheet>[] = [];
beforeAll(async () => {
  sheets.push(sheet("theme and part", themeLookSheet(LOOK_SCOPE, { saved, funnel }, custom) +
    partLookSheet(LOOK_SCOPE, content.components, custom), custom, null));

  const h = await setup();
  const themes: Record<string, ThemeRecord> = JSON.parse(h.themesJson);
  const record = themes[h.themeId]!;
  record.looks = saved;
  h.store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify(themes));
  const input = structuredClone(h.input);
  const section = input.sections[0]!.section;
  section.content_json = JSON.stringify(content);
  input.funnel.theme_json = JSON.stringify({ ...JSON.parse(input.funnel.theme_json!), looks: funnel });
  h.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE id=?").run(input.funnel.theme_json, input.funnel.id);
  const design = h.today.design(input.variant.funnel_design_id);
  const bp = design.breakpoints;
  const page = h.today.page(input, record);
  const canvas = h.today.canvas(content, design, undefined, { ...resolveTokens(design, null, null, record),
    looks: mergeThemeLooks(saved, funnel), engine: { marker: true, framePacks: 0 } });
  // The editor replaces the initial canvas sheet with the framed draft response after an edit.
  const draft = canvasRequestBody({ public_id: section.public_id, content_json: section.content_json },
    h.funnel, h.variant, input.funnel.quote_id, h.themeId);
  const { preview: redraw } = JSON.parse(await h.admin.preview(h.env.DB, h.env, draft));
  const frame = { funnel_public_id: input.funnel.public_id, variant_public_id: input.variant.public_id };
  const body = { content_json: content, section_public_id: section.public_id, viewport: "mobile" };
  const { preview } = JSON.parse(await h.admin.preview(h.env.DB, h.env, { ...body, frame_context: frame, match_live: true }));
  const { preview: play } = JSON.parse(await h.admin.play(h.env.DB, h.env, { ...body, theme_from: frame, runtime: true }));
  const runtime = (html: string) => /<style id="lg-dyn-theme">([\s\S]*?)<\/style>/.exec(html)![1]!;
  sheets.push(sheet("page", runtime(page), bp, page), sheet("canvas", /^<style>([\s\S]*?)<\/style>/.exec(canvas)![1]!, bp, canvas),
    sheet("canvas redraw", redraw.css, bp, redraw.html),
    sheet("preview", preview.css, bp, preview.html), sheet("Play", runtime(play.events_html), bp, play.events_html),
    sheet("Play preview", play.css, bp, play.html));
}, 60_000);
afterAll(teardown);

// Keep the enclosing query, part scope and source order. The surrounding design can have its own media rules.
function declarations(css: Root, property: string, matches: (selector: string) => boolean) {
  const rows: [string, string, string][] = [];
  css.walkDecls(property, d => {
    const rule = d.parent;
    if (rule?.type !== "rule" || !matches(rule.selector)) return;
    const block = rule.parent;
    const query = block?.type === "root" ? "" : block?.type === "atrule" && block.parent?.type === "root"
      ? `@${block.name} ${block.params}` : "unexpected wrapper";
    rows.push([query, rule.selector, d.value + (d.important ? "!important" : "")]);
  });
  return rows;
}
const sizes = (css: Root) => declarations(css, "font-size", s => s.startsWith(heading));

it("keeps the base sizes unqualified between the breakpoints and the part after the theme", () => {
  for (const { name, css, desktop, phone } of sheets) {
    const rows = sizes(css);
    expect(rows.map(([query]) => query), name).toEqual(["", desktop, phone, "", desktop, phone, phone]);
    expect(rows.filter(([query]) => !query), name).toEqual([["", heading, "23px!important"], ["", partHeading, "25px!important"]]);
  }
});

it("draws the desktop sizes at the design's minimum column width", () => {
  for (const { name, css, desktop } of sheets) {
    expect(declarations(css, "container", s => s === container), name).toContainEqual(["", container, "lg-page / inline-size!important"]);
    expect(sizes(css).filter(([query]) => query === desktop), name).toEqual([
      [desktop, heading, "33px!important"], [desktop, partHeading, "37px!important"],
    ]);
  }
});

it("draws the phone sizes at the design's maximum column width", () => {
  for (const { name, css, phone } of sheets) {
    expect(sizes(css).filter(([query]) => query === phone), name).toEqual([
      [phone, heading, "18px!important"], [phone, partHeading, "21px!important"], [phone, phoneHeading, "16px!important"],
    ]);
  }
});

it("keeps a phone-only part's scope on the rendered element and only its phone rule", () => {
  expect(lookAttrs(phoneOnly)["data-lg-look"]).toMatch(/^[0-9a-f]{12}$/);
  // The phone-only part must establish the container even in the absence of all other looks.
  const alone = partLookSheet(LOOK_SCOPE, phoneOnly, custom);
  expect(sizes(parse(alone))).toEqual([[`@container lg-page (max-width: ${custom.mobileMax})`, phoneHeading, "16px!important"]]);
  expect(alone).toContain(`${container}{container:lg-page / inline-size!important}@container lg-page (max-width: ${custom.mobileMax})`);
  expect(alone).not.toContain("@media");
  for (const { name, css, phone, html } of sheets) {
    expect(sizes(css).filter(([, selector]) => selector === phoneHeading), name).toEqual([[phone, phoneHeading, "16px!important"]]);
    if (html !== null) expect(new RegExp(`<h1 [^>]*${phoneTag}[^>]*>Third</h1>`).test(html), name).toBe(true);
  }
});

it("resets only the responsive side of the column and the tagged part inside the same queries", () => {
  const column = `${LOOK_SCOPE} .lg-frame-region[data-frame-region="section_slot"]`;
  for (const { name, css, desktop, phone } of sheets) {
    for (const [selector, target, property, reset, query, value] of [
      [column, ".lg-frame-region", "padding-right", "padding-right", desktop, 24],
      [column, ".lg-frame-region", "padding-left", "padding-left", phone, 12],
      [partHeading, partTag, "margin-bottom", "padding-bottom", desktop, 14],
      [partHeading, partTag, "margin-top", "padding-top", phone, 7],
    ] as const) {
      expect(declarations(css, property, s => s === selector), name).toEqual([[query, selector, `${value}px!important`]]);
      const resets = declarations(css, reset, s => s.startsWith(`${LOOK_SCOPE} :where(`) && s.includes(target));
      expect(resets.length, `${name} ${property}`).toBeGreaterThan(0);
      expect([...new Set(resets.map(([at, , value]) => `${at} ${value}`))], name).toEqual([`${query} 0!important`]);
    }
  }
});

it("detects a planted missing phone block independently for theme and part", () => {
  for (const { name, css, phone } of sheets) {
    const original = sizes(css);
    for (const target of [heading, partHeading]) {
      const cut = css.clone();
      cut.walkAtRules("container", block => {
        if (`@container ${block.params}` === phone && block.nodes?.some(n => n.type === "rule" && n.selector === target)) block.remove();
      });
      const remaining = sizes(cut);
      expect(original.filter(row => !remaining.some(r => r[0] === row[0] && r[1] === row[1])), name)
        .toEqual([[phone, target, target === heading ? "18px!important" : "21px!important"]]);
    }
  }
});
