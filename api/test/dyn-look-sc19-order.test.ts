import { Context } from "hono";
import { parse } from "postcss";
import { afterAll, expect, it, vi } from "vitest";
import { previewSectionHandler } from "../src/admin/leadgen/sections-handlers";
import { studioCanvasDocument } from "../src/admin/leadgen/ui-section-studio";
import type { Env } from "../src/env";
import type { PreparedFunnelBundle } from "../src/public/leadgen/bundle";
import type { LeadgenComponentNode, LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import type { ThemeRecord } from "../src/public/leadgen/designs/theme";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { answerMediaGroup } from "../src/public/leadgen/dynamic/l2/media";
import type { AnswerMedia } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LOOK_SCOPE, mergeThemeLooks } from "../src/public/leadgen/look/css";
import type { MapRow } from "../src/public/leadgen/look/map/index";
import { markupRecord } from "../src/public/leadgen/look/reader";
import { declareElements } from "../src/public/leadgen/look/roles";
import { validateLook, type Looks } from "../src/public/leadgen/look/shape";
import { partLookRows, shownField } from "../src/public/leadgen/look/write-through";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import type { Place } from "./helpers/dyn-look-check7-pages";
import { FUNNEL, SEC, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { makeKvStub, makeResolved } from "./helpers/leadgen-analytics-harness";
import { parseHtml } from "./helpers/mini-dom";
import { env } from "./helpers/x06-a2-sqlite";

// CR-S2-41/O is held. Give the real drawers just the nominated widget rows, retaining the catalogue IDs.
vi.mock(import("../src/public/leadgen/look/map/index"), async original => {
  const catalogue = await original();
  const rows = catalogue.MAP_ROWS.filter(r => r.control.endsWith("/pictures-and-icons-on-the-answers/place"));
  return { ...catalogue, MAP_ROWS: rows.map(({ entry, control }): MapRow => ({
    entry, control, kind: "look", look_kind: "preset", role: "answer_picture", look: ["place.order"],
    binding: { kind: "widget", owner: "part", path: "", owns: ["props.dyn.answer_media.place"], valueMap: [] },
    options: { left: { "place.order": "before" }, right: { "place.order": "after" },
      top: { "place.order": "above" }, background: { "place.order": "behind" } },
    desktop: false, why: "", owner: "S4",
  })) };
});

const placements = [
  { stored: "left", order: "before", css: "order:-1!important;z-index:auto!important" },
  { stored: "right", order: "after", css: "order:1!important;z-index:auto!important" },
  { stored: "top", order: "above", css: "order:0!important;position:relative!important;z-index:1!important" },
  { stored: "background", order: "behind", css: "order:0!important;position:relative!important;z-index:-1!important" },
] as const;
const widgets = [
  { entry: "part-choice", type: "ButtonAnswerGroup", selector: ".lg-l2-media" },
  { entry: "part-choice", type: "IconCardAnswerGrid", selector: ".lg-card-icon" },
  { entry: "part-multi-select", type: "MultiChoiceCardGroup", selector: ".lg-l2-media" },
  { entry: "part-picture-answers", type: "ImageCardAnswerGrid", selector: ".lg-card-img" },
] as const;
type Widget = typeof widgets[number];

function question({ type, selector }: Widget, place?: AnswerMedia["place"]) {
  const answer_media = { size: "m", ...(place && { place }),
    ...(selector === ".lg-l2-media" && { items: { a: { kind: "picture", media: "lake.png", alt: "Lake" } } }) };
  return {
    type, question_id: "q", question_key: "choice", internal_field: "choice",
    answer_type: type === "MultiChoiceCardGroup" ? "array" : "enum", props: { label: "Choose", dyn: { answer_media } },
    choices: ["a", "b"].map(value => ({ value, label: value.toUpperCase(), analytics_id: value,
      ...(type === "IconCardAnswerGrid" && { icon: "shield" }),
      ...(type === "ImageCardAnswerGrid" && { imageMediaId: "lake.png", image_alt: "Lake" }) })),
  } satisfies LeadgenComponentNode;
}

const db = seed();
afterAll(() => db.close());
const frame = JSON.stringify({ version: 1, template: "centered", section_slot: { card: "bare" } });
type Levels = { saved?: Looks; funnel?: Looks };

async function page(content: LeadgenSectionContent, themeJson: string, themeRecord: ThemeRecord) {
  const resolved = makeResolved([{ public_id: SEC.a, content_version: 1 }]);
  resolved.funnel.public_id = FUNNEL;
  resolved.variant.public_id = "lgn_" + "0".repeat(26);
  resolved.quote.public_id = "lgq_" + "0".repeat(26);
  resolved.funnel.frame_config_json = frame;
  resolved.funnel.theme_json = themeJson;
  resolved.sections[0]!.section.content_json = JSON.stringify(content);
  const bundle: PreparedFunnelBundle = { resolved, shell: { answerMapVersions: {}, themeRecord, clickEvents: false } };
  const before = structuredClone(bundle);
  const response = await serveFunnelShell({
    env: {}, get: () => ({ siteId: "site", hostname: "visitor.invalid" }), req: { header: () => undefined },
  } as unknown as Parameters<typeof serveFunnelShell>[0], null, bundle);
  expect(response.status).toBe(200);
  expect(bundle).toStrictEqual(before);
  return response.text();
}

async function section(place: "preview" | "play", content: LeadgenSectionContent, themeJson: string, theme: ThemeRecord) {
  // Only the unsaved draft carries the target question, so the live page's sheet cannot mask a dropped draft rule.
  const { kv, store } = makeKvStub();
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ?").run(themeJson, frame);
  const funnel = { funnel_public_id: FUNNEL };
  const body = { content_json: content, section_public_id: SEC.a, viewport: "mobile", sim: { answers: {} },
    ...(place === "preview" ? { frame_context: funnel, match_live: true }
      : { theme_from: funnel, runtime: true, studio_play: true, play_screen: true }) };
  const ctx = new Context<{ Bindings: Env }>(new Request("https://example.test/sections/preview", { method: "POST" }),
    { env: { ...env(db), CACHE: kv } });
  const read = vi.spyOn(ctx.req, "json").mockResolvedValue(body);
  const snapshot = () => [structuredClone(body), storedState(db), db.prepare("SELECT * FROM leadgen_funnel_variants").all(), [...store]];
  const before = snapshot();
  const response = await previewSectionHandler(ctx).finally(() => read.mockRestore());
  expect(response.status).toBe(200);
  expect(snapshot()).toStrictEqual(before);
  const { preview } = await response.json() as { preview: { html: string; css: string; events_html?: string } };
  if (place === "preview") return `<style>${preview.css}</style>${preview.html}`;
  expect(preview.events_html).toBeDefined();
  return preview.events_html!;
}

async function draw(place: Place, node: LeadgenComponentNode, levels: Levels = {}) {
  const content = { components: [node] };
  const theme: ThemeRecord = {
    id: "sample", name: "Sample", ...(levels.saved && { looks: levels.saved }),
    roles: { brand_primary: "#111111", accent: "#333333", page_bg: "#ffffff", card: "#ffffff",
      text: "#222222", success: "#117733", error: "#bb2222" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  };
  const themeJson = JSON.stringify({ engine: "dyn", theme_id: theme.id, looks: levels.funnel });
  const canvasTheme = { engine: { marker: true, framePacks: 0 }, looks: mergeThemeLooks(levels.saved, levels.funnel) };
  const before = structuredClone({ content, theme, canvasTheme });
  const html = place === "page" ? await page(content, themeJson, theme)
    : place === "canvas" ? studioCanvasDocument(content, getFunnelDesign(null), undefined, canvasTheme)
    : await section(place, content, themeJson, theme);
  expect({ content, theme, canvasTheme }).toStrictEqual(before);
  return parseHtml(html);
}

// Read only actual stylesheets. Play can repeat the same rule in its two sheets.
function orderRules(doc: ReturnType<typeof parseHtml>, selector: string) {
  const rules = new Set<string>();
  for (const style of doc.querySelectorAll("style")) {
    if (!style.textContent.includes(LOOK_SCOPE)) continue;
    parse(style.textContent).walkRules(rule => {
      if (!rule.selector.includes(LOOK_SCOPE)) return;
      for (const target of rule.selectors) {
        if (!target.startsWith(LOOK_SCOPE + " ") || !target.endsWith(" " + selector)) continue;
        const values: string[] = [];
        rule.walkDecls(/^(order|position|z-index)$/, d => {
          values.push(`${d.prop}:${d.value}${d.important ? "!important" : ""}`);
        });
        if (values.length) {
          expect(rule.parent?.type).toBe("root");
          rules.add(`${target}{${values.join(";")}}`);
        }
      }
    });
  }
  return [...rules];
}

async function observe(place: Place, widget: Widget, node: LeadgenComponentNode, stored?: AnswerMedia["place"], levels?: Levels) {
  const { type, selector } = widget;
  const doc = await draw(place, node, levels);
  const root = doc.querySelector(`[data-component-type="${type}"][data-question-id="q"]`)!;
  expect(root?.closest("#lg-funnel-root, .lg-preview"), type).toBeTruthy();
  expect(root.getAttribute("data-l2-place"), type).toBe(stored ?? null);
  expect(root.getAttribute("data-l2-size"), type).toBe(stored ? "m" : null);
  const button = root.querySelector('button[data-lg-choice="a"]')!;
  expect(button, type).toBeTruthy();
  if (place === "page" || place === "play") {
    const config: LeadgenPublicConfig = JSON.parse(doc.querySelector("#lg-config")!.textContent);
    const part = config.sections[0]!.components[0]!;
    expect(part.question_id).toBe("q");
    expect(part.look, type).toEqual(node.look);
    expect(part.dyn?.answer_media, type).toEqual(stored ? { place: stored, size: "m",
      ...(selector === ".lg-l2-media" && { items: { a: { kind: "picture", src: "/media/lake.png", alt: "Lake" } } }) } : undefined);
    if (stored) {
      const hasPack = place === "play" ? !!doc.querySelector('script[data-lg-dyn-pack="l2-media"]')
        : doc.querySelectorAll("script[src]").some(s => s.getAttribute("src")!.startsWith("/lg/runtime/dyn/l2-media."));
      expect(hasPack, type).toBe(true);
    }
  }
  // The visitor pack inserts item pictures from the config after boot. Both grids draw native media directly.
  if (selector === ".lg-card-img") expect(button.querySelector(selector)?.getAttribute("src")).toContain("lake.png");
  else if (selector === ".lg-card-icon") expect(button.querySelector(`${selector} svg`)).toBeTruthy();
  else if (place !== "page") {
    const image = button.querySelector('.lg-l2-media[data-l2-media="picture"] img');
    expect(image?.getAttribute("src"), type).toBe(stored ? "/media/lake.png" : undefined);
  }
  return { tag: root.getAttribute("data-lg-look"), markup: root.innerHTML, rules: orderRules(doc, selector) };
}

for (const place of ["page", "canvas", "preview", "play"] as const) {
  it.each(placements)(`${place} draws $stored from the old field and $order from the part look`, async ({ stored, order, css }) => {
    for (const widget of widgets) {
      const { entry, type, selector } = widget;
      const old = question(widget, stored);
      const own = { ...question(widget), look: { answer_picture: { "place.order": order } } };
      const missing = question(widget);
      const before = structuredClone({ old, own, missing });
      expect(old).not.toHaveProperty("look");
      expect(own.props.dyn.answer_media).not.toHaveProperty("place");
      expect(old.props.dyn.answer_media).toStrictEqual({ ...own.props.dyn.answer_media, place: stored });
      const rows = partLookRows(own);
      expect(rows.map(row => row.entry), type).toEqual([entry]);
      expect(declareElements(entry)).toContainEqual({ role: "answer_picture", selector });
      expect(validateLook(own.look, "part")).toEqual([]);
      expect(shownField(rows[0]!, own, own.look)).toMatchObject({ path: "props.dyn.answer_media.place", stored });
      expect(markupRecord(own, own.look, rows)).toBe(own);
      expect(markupRecord(missing, own.look, rows)).toBe(missing);
      const group = answerMediaGroup();
      for (const part of [old, own]) expect(group.validate(part.props.dyn.answer_media, part), type).toEqual([]);
      expect(group.validate(missing.props.dyn.answer_media, missing)).toMatchObject([{ code: "invalid_answer_media", path: "place" }]);

      const reference = await observe(place, widget, old, stored);
      const styled = await observe(place, widget, own, stored);
      expect(reference, type).toMatchObject({ tag: null, rules: [] });
      expect(styled.markup, type).toBe(reference.markup);
      expect(styled.tag, type).toMatch(/^[0-9a-f]{12}$/);
      expect(styled.rules, type).toEqual([`${LOOK_SCOPE} [data-lg-look="${styled.tag}"] ${selector}{${css}}`]);

      const omitted = await observe(place, widget, missing);
      expect(omitted, type).toMatchObject({ tag: null, rules: [] });
      // A theme can style the element but cannot repair the missing required leaf on this draft.
      for (const level of ["saved", "funnel"] as const) {
        const inherited = await observe(place, widget, question(widget), undefined, { [level]: structuredClone(own.look) });
        expect(inherited, type).toEqual({ ...omitted, rules: [`${LOOK_SCOPE} ${selector}{${css}}`] });
      }
      // Native grids still have pictures when the entire media group is absent.
      if (selector !== ".lg-l2-media") {
        const bare = { ...structuredClone(own), props: { label: "Choose" } };
        const ungrouped = await observe(place, widget, bare);
        expect(ungrouped.rules, type).toEqual(styled.rules);
        expect(ungrouped.tag, type).toBe(styled.tag);
      }
      expect({ old, own, missing }).toStrictEqual(before);
    }
  });
}
