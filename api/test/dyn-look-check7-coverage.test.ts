// Check 7 inventory, saved sections and visitor scripts. These checks run without Chromium.
import { afterAll, expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { studioTypeMeta } from "../src/admin/leadgen/ui-section-studio";
import {
  validateSectionContent, type DynamicComponentNode, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { registeredFrameProgressStyle } from "../src/public/leadgen/designs/frames";
import { withFunnelOwnValues, type ThemeRecord } from "../src/public/leadgen/designs/theme";
import { effectiveThemeDyn, funnelOwnDyn } from "../src/public/leadgen/designs/theme-dyn";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { visualDef } from "../src/public/leadgen/dynamic/l6/visual-def";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { resolveEffectiveFrameOnly } from "../src/public/leadgen/resolver";
import { parts as charts, runtimeScript } from "./helpers/dyn-look-check7-charts";
import { parts as indicators } from "./helpers/dyn-look-check7-indicators";
import { parts as inputs } from "./helpers/dyn-look-check7-inputs";
import { canvasRequestBody, drawPlace, setup, teardown, type Stage } from "./helpers/dyn-look-check7-pages";
import { parts as surfaces } from "./helpers/dyn-look-check7-surfaces";

afterAll(teardown);

const ids = Object.keys(ADD_PART_TYPES);
const types = new Set(Object.values(ADD_PART_TYPES).map(tile => tile.type));
const kinds = ["bars", "cycle", "line", "ring", "scale"];

it("assigns every addable Studio catalogue id to exactly one of the four groups", () => {
  // These four entries open settings or an existing question, so have no standalone stored part.
  const settings = new Set(["part-answer-toast", "part-popup", "part-exit-offer", "part-create-account"]);
  const addable = CATALOGUE.filter(e => e.kind === "part" && !e.inside && !e.readOnly && !settings.has(e.id));
  expect(ids).toEqual(addable.map(e => e.id));
  expect(ids).toHaveLength(55);
  expect(types.size).toBe(40);
  // Compare lists, retaining duplicates even if two groups own the same id.
  expect([inputs, indicators, charts, surfaces].flatMap(group => Object.keys(group)).sort()).toEqual([...ids].sort());
});

const meta = studioTypeMeta();
function checkSeed(node: LeadgenComponentNode, id: string): void {
  expect(node.question_id, id).toMatch(/\S/);
  const required = meta[node.type]?.required;
  if (required?.internal_field) expect(node.internal_field, id).toMatch(/\S/);
  if (required?.choices) {
    expect(node.choices?.length, id).toBeGreaterThanOrEqual(2);
    for (const choice of node.choices!) {
      expect(choice.label, id).toMatch(/\S/);
      expect(choice.analytics_id, id).toMatch(/\S/);
      if (required.choice_icon) expect(choice.icon, id).toMatch(/\S/);
      if (required.choice_image) expect(choice.imageMediaId, id).toMatch(/\S/);
    }
  }
  for (const key of required?.text_props ?? []) {
    if (key === "text" && node.bind) expect(node.props?.text, id).toBeUndefined();
    else expect(node.props?.[key], `${id} ${key}`).toMatch(/\S/);
  }
  for (const key of required?.numeric_props ?? []) expect(Number.isFinite(node.props?.[key]), `${id} ${key}`).toBe(true);
  if (node.type === "QuestionHeadline") expect(node.bind, id).toBe("section_headline");
  if (node.type === "Subheadline") expect(node.bind, id).toBe("section_subheadline");
  for (const child of node.children ?? []) checkSeed(child, id);
}

it("saves valid section content with a preceding role and the Studio seed requirements for each tile", async () => {
  const { sections } = (await setup()).everyPart!;
  expect(sections.map(s => s.section_name)).toEqual(ids);
  for (const section of sections) {
    const id = String(section.section_name);
    const tile = ADD_PART_TYPES[id]!;
    const content = JSON.parse(String(section.content_json)) as LeadgenSectionContent;
    expect(section.continue_mode, id).toBe("button");
    expect(section.headline_text, id).toMatch(/\S/);
    expect(section.subheadline_text, id).toMatch(/\S/);
    expect(validateSectionContent(content, "button").errors, id).toEqual([]);
    expect(content.components, id).toHaveLength(2);
    const [before, target] = content.components;
    expect(["QuestionHeadline", "Subheadline"], id).toContain(before!.type);
    expect(target!.type, id).toBe(tile.type);
    expect(entryForNode(target!), id).toBe(id);
    if (tile.childTypes) expect(target!.children?.map(c => c.type), id).toEqual(tile.childTypes);
    // Supply drawable data for blank charts, show the count and use two reviews.
    const defaults = structuredClone(tile.defaultProps);
    if (id === "part-line-chart") Object.assign(defaults!, { start: { num: 0 }, end: { num: 100 } });
    if (id === "part-scale") Object.assign(defaults!, { start: { num: 50 } });
    if (id === "part-ring-loader") Object.assign(defaults!.fill as object, { show: "number" });
    if (id === "part-reviews") defaults!.reviews = [5, 4].map(stars => ({
      stars, name: expect.stringMatching(/\S/), text: expect.stringMatching(/\S/),
    }));
    if (defaults) expect(target!.props, id).toMatchObject(defaults);
    for (const node of content.components) checkSeed(node, id);
  }
});

function checkCatalogue(stage: Stage) {
  // Identify the stored node with Studio's own inspector. In particular several different ids store a Stack.
  const actual = stage.input.sections.map(({ section }) => {
    const { components } = JSON.parse(section.content_json) as { components: DynamicComponentNode[] };
    const node = components.at(-1)!;
    const id = entryForNode(node);
    expect(id, section.section_name).toBe(section.section_name);
    return { id, node };
  });
  const present = actual.map(part => part.id);
  const missing = ids.filter(id => !present.includes(id));
  if (missing.length) throw new Error(`Missing check 7 parts: ${missing.join(", ")}`);
  expect(present).toEqual(ids);
  const stored = new Set(actual.map(({ node }) => node.type));
  const visuals = actual.filter(({ node }) => node.type === "Visual").map(({ node }) => node.props?.kind).sort();
  expect(stored).toEqual(types);
  expect(visuals).toEqual(kinds);
  return `${present.length}/${ids.length} catalogue ids, ${stored.size}/${types.size} stored types, ${visuals.length}/${kinds.length} visual kinds`;
}

it("resolves the second active version on the same theme with every intended section and all five visuals", async () => {
  const h = await setup();
  const stage = h.everyPart!;
  const { funnel, variant, sections } = stage.input;
  expect(funnel.public_id).not.toBe(h.funnel.public_id);
  expect(funnel.quote_id).toBe(stage.input.quote.id);
  expect(funnel.quote_id).not.toBe(h.funnel.quote_id);
  expect(JSON.parse(funnel.theme_json!)).toMatchObject({ theme_id: h.themeId });
  expect(variant).toMatchObject({ public_id: stage.variant.public_id, funnel_id: funnel.id, status: "active" });
  expect(sections.map(s => s.section.public_id)).toEqual(stage.sections.map(s => s.public_id));
  expect(new Set(sections.map(s => s.section.public_id)).size).toBe(ids.length);
  const addon = stage.sections.find(s => s.section_name === "part-addon-offer")!;
  const body = canvasRequestBody(addon, stage.funnel, stage.variant, funnel.quote_id, h.themeId);
  const { preview } = JSON.parse(await h.admin.preview(h.env.DB, h.env, body));
  expect(preview.html).toMatch(/data-l9-plan="[^"]+"[^>]*data-picked>.*?<span data-l9-badge>[^<]+<\/span>/s);
  // The toast requires a specific trigger. Selection of its section needs no browser probe.
  for (const place of ["canvas", "preview"] as const) {
    const html = await drawPlace(h, place, h.record, "popup");
    expect(html, place).toMatch(/data-lg-question="[^"]+_toast"/);
  }
  console.log(`check 7 resolved ${checkCatalogue(stage)}`);
});

const path = "/lg/runtime/dyn/";
async function visitorScripts() {
  const h = await setup();
  const { input } = h.everyPart!;
  const html = await drawPlace(h, "page", h.record, "popup");
  const config = JSON.parse(/<script type="application\/json" id="lg-config">([\s\S]*?)<\/script>/.exec(html)![1]!) as LeadgenPublicConfig;
  expect(config.funnel_variant_id).toBe(input.variant.public_id);
  expect(config.sections.map(s => s.section_public_id)).toEqual(input.sections.map(s => s.section.public_id));
  expect(config.sections.flatMap(s => s.components.filter(c => c.type === "Visual").map(c => c.props.kind)).sort()).toEqual(kinds);
  const timer = config.sections.find(s => s.components.some(c => c.type === "Timer"))!;
  expect(config.dyn?.quote?.variables).toMatchObject({ timers: [{
    id: timer.components.find(c => c.type === "Timer")!.props.timer_id, start: timer.section_public_id, seconds: 125,
  }] });

  // Derive requirements from the resolved data, independently of the URLs emitted in the page.
  const { funnel, variant, saved_template_defaults } = input;
  const frame = resolveEffectiveFrameOnly({ ...funnel, frame_overrides_json: variant.frame_overrides_json, saved_template_defaults });
  expect(frame?.footer).toMatchObject({ enabled: true, show_on: "all" });
  const framePacks = registeredFrameProgressStyle(frame?.progress?.style)?.packs ?? [];
  const theme = withFunnelOwnValues(h.record as unknown as ThemeRecord, funnel.theme_json);
  const { first, later } = packsFor(buildPublicConfig(input, h.today.design(variant.funnel_design_id)),
    effectiveThemeDyn(theme, funnelOwnDyn(funnel.theme_json)));
  expect(first.length).toBeGreaterThan(0);
  expect(later.length).toBeGreaterThan(0);
  expect([...first, ...later]).toEqual(expect.arrayContaining(visualDef.packs));
  const required = new Map([[path + LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS]]);
  for (const name of [...first, ...framePacks, ...later]) {
    const pack = LG_DYN_PACKS[name];
    if (!pack) throw new Error(`No generated script for required pack ${name}`);
    required.set(path + pack.file, pack.js);
  }
  return { html, required, later };
}

function checkScripts(html: string, required: Map<string, string>, resolve = runtimeScript) {
  const scripts = [...html.matchAll(/<script\b[^>]*?\bsrc=["']([^"']*\/lg\/runtime\/[^"']+)["']/g)].map(m => m[1]!);
  const links = [...html.matchAll(/<link\b(?=[^>]*\bas=["']script["'])[^>]*?\bhref=["']([^"']+)["']/g)].map(m => m[1]!);
  const checkout = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*\bdata-checkout-packs="([^"]*)"[^>]*>/g)];
  const deferred = checkout.flatMap(match => match[2]!.split(" "));
  const all = [...scripts, ...deferred];
  const missing = [...required.keys()].filter(url => !all.includes(url));
  if (missing.length) throw new Error(`Missing required scripts: ${missing.join(", ")}`);
  for (const url of new Set([...all, ...links])) {
    const bytes = resolve(url);
    if (!bytes || bytes !== required.get(url)) throw new Error(`Missing or wrong runtime bytes for ${url}`);
  }
  const expected = [...required.keys()];
  const lazy = (url: string) => /\/(?:l9-[\w-]+|l10)\./.test(url);
  expect(checkout.map(match => match[1])).toEqual([path + LG_DYN_PACKS.l9!.file]);
  expect(deferred).toEqual(expected.filter(lazy));
  expect(scripts).toEqual(expected.filter(url => !lazy(url)));
  expect(links).toContain(path + LG_DYN_ENGINE_FILE);
  return all.length;
}

it("serves the exact engine, first and later packs and every runtime URL referenced by the visitor page", async () => {
  const { html, required } = await visitorScripts();
  const served = checkScripts(html, required);
  console.log(`check 7 runtime ${served}/${required.size} scripts, ${required.size - served} missing`);
});

it("names the omitted addable id in a separately saved and resolved version", async () => {
  const missing = "part-slider";
  const planted = (await setup([missing])).everyPart!;
  expect(() => checkCatalogue(planted)).toThrow(`Missing check 7 parts: ${missing}`);
});

it("names the missing required script whether its tag or its bytes are absent", async () => {
  const { html, required, later } = await visitorScripts();
  const missing = path + LG_DYN_PACKS[later.filter(name => name !== "l9" && !name.startsWith("l9-") && name !== "l10").at(-1)!]!.file;
  expect(later).toContain("l9");
  const deferred = path + LG_DYN_PACKS["l9-memory"]!.file;
  expect(() => checkScripts(html.replace(deferred, ""), required)).toThrow(`Missing required scripts: ${deferred}`);
  expect(() => checkScripts(html, required, url => url === deferred ? undefined : runtimeScript(url))).toThrow(deferred);
  expect(() => checkScripts(html.replace(`src="${missing}"`, ""), required)).toThrow(`Missing required scripts: ${missing}`);
  expect(() => checkScripts(html, required, url => url === missing ? undefined : runtimeScript(url))).toThrow(missing);
});
