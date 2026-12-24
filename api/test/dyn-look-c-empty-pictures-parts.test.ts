// O28 part by part, on the markup a visitor gets (serve.ts) and the one the editor gets (withPlainMediaUrls). The browser cases are in
// dyn-look-c-empty-pictures.test.ts. Expected values: contract O28 (a visitor sees nothing, the editor keeps the box) and X71 (a stored page
// without an empty picture keeps every letter).
import { readFileSync } from "node:fs";
import { Hono } from "hono";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
import type { Env } from "../src/env";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { serveFunnelShell } from "../src/public/leadgen/serve";
import type { PublicSiteVariables } from "../src/public/middleware";
import { withPlainMediaUrls } from "../src/public/templates/responsive-img";
import { MEDIA_PENDING_REF } from "../src/public/view-models/media-url";
import { buildEnv, makeFakeDb } from "./helpers/admin-test-kit";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(() => { ensureDynamicRegistered(); });
afterAll(() => { vi.unstubAllGlobals(); });

const table = (name: string): Record<string, any>[] => JSON.parse(readFileSync(new URL(`./fixtures/prod-config-fixture/${name}.json`, import.meta.url), "utf8"));
async function page(section: Record<string, any>, engine: string): Promise<string> {
  const resolved = makeResolved([{ public_id: section.public_id, content_version: 1 }]), ulid = "0".repeat(26);
  resolved.funnel.public_id = "lgf_" + ulid;
  resolved.variant.public_id = "lgn_" + ulid;
  resolved.quote.public_id = "lgq_" + ulid;
  // The frame of the funnel the section stands in.
  const place = table("leadgen_funnel_variant_sections").find(row => row.section_id === section.id)!;
  const variant = table("leadgen_funnel_variants").find(row => row.id === place.variant_id)!;
  resolved.funnel.frame_config_json = table("leadgen_funnels").find(row => row.id === variant.funnel_id)!.frame_config_json;
  resolved.funnel.theme_json = engine === "newer" ? '{"engine":"dyn"}' : null;
  Object.assign(resolved.sections[0]!.section, section);
  const app = new Hono<{ Bindings: Env; Variables: PublicSiteVariables }>();
  app.get("/lg", c => {
    c.set("siteContext", { siteId: "site-1", site_id: "site-1", hostname: "shape.example", status: "active", vertical_slug: "health", content_version: 1, settings_version: 1 });
    return serveFunnelShell(c, null, { resolved, shell: { answerMapVersions: {}, themeRecord: null, clickEvents: false } });
  });
  const response = await app.request("/lg", {}, buildEnv(makeFakeDb().db));
  expect(response.status).toBe(200);
  return response.text();
}
const drawing = (html: string) => html.replace(/<script type="application\/json" id="lg-config">[\s\S]*?<\/script>/, "");

describe.each(["older", "newer"])("answer buttons that still carry a picture field nobody filled, the %s engine", engine => {
  it.each([41, 48])("stored section %i: the page is letter for letter the page without that field", async id => {
    const stored = table("leadgen_sections").find(row => row.id === id)!;
    const content = JSON.parse(stored.content_json), group = content.components.find((part: LeadgenComponentNode) => part.type === "ButtonAnswerGroup");
    expect(group.choices.every((choice: Record<string, unknown>) => choice.imageMediaId === MEDIA_PENDING_REF), "or this case says nothing").toBe(true);
    const now = await page(stored, engine);
    for (const choice of group.choices) delete choice.imageMediaId;
    expect(drawing(now)).toBe(drawing(await page({ ...stored, content_json: JSON.stringify(content) }, engine)));
    for (const choice of group.choices) expect(now).toContain(choice.label);
    expect(now).not.toContain('class="lg-card-img-placeholder"');
  });
});

const pending = (more: object = {}): LeadgenComponentNode => ({ type: "ImageBlock", question_id: "empty", props: { source: "media", logoMediaId: MEDIA_PENDING_REF, ...more } });
const words: LeadgenComponentNode = { type: "TextBlock", question_id: "words", props: { role: "body", text: "Some words" } };
const design = getFunnelDesign(), ctx = { headline_text: "", subheadline_text: null, picture_branding: null };
const visitor = (nodes: LeadgenComponentNode[]) => renderSectionComponents(nodes, design, ctx), editor = (nodes: LeadgenComponentNode[]) => withPlainMediaUrls(() => visitor(nodes));

it.each(["Stack", "Columns", "GridContainer", "CardPanel"] as const)("%s: as if the empty picture were not in it; the editor keeps the box", type => {
  const holder = (children: LeadgenComponentNode[]): LeadgenComponentNode[] => [{ type, question_id: "holder", children } as LeadgenComponentNode];
  expect(visitor(holder([pending(), words]))).toBe(visitor(holder([words])));
  expect(editor(holder([pending(), words]))).toContain(">Image</div>");
});
it("side by side in a row: no empty place is left beside the words", () => {
  const row = (nodes: LeadgenComponentNode[]) => nodes.map(node => ({ ...node, layout: { row: "r1", width: "s" } }) as unknown as LeadgenComponentNode);
  const html = visitor(row([pending(), words]));
  expect(html).toContain("Some words");
  expect(html).not.toMatch(/<div class="lg-el"[^>]*><\/div>|lg-image-block/);
});
it("a header bar whose logo was never picked: nothing for a visitor, the word Logo in the editor", () => {
  const bar: LeadgenComponentNode = { type: "HeaderBar", question_id: "bar", props: { logoMediaId: MEDIA_PENDING_REF, back: true } };
  expect(visitor([bar])).not.toMatch(/placeholder|>Logo</);
  expect(visitor([bar])).toContain("data-lg-back");
  expect(editor([bar])).toContain(">Logo</span>");
});
it("a video without a first picture is drawn, without the word Image", () => {
  const html = visitor([pending({ dyn: { media: { kind: "video", video: "clip.mp4" } } })]);
  expect(html).toMatch(/<video[^>]* src="[^"]*clip\.mp4"/);
  expect(html).not.toContain(" poster=");
  expect(html).not.toContain(">Image<");
});

describe("a container that takes its first picture, and nobody chose that one", () => {
  const prize: LeadgenComponentNode = { type: "ImageBlock", question_id: "prize", props: { source: "media", logoMediaId: "prize.png", alt: "Prize" } };
  // Browser code: loaded like this it stays out of the server's type check.
  type Hooks = { decorateComponent(comp: object, el: MiniNode): void };
  let pictureHooks: Hooks, scratchHooks: Hooks;
  beforeAll(async () => {
    ({ pictureHooks } = await vi.importActual<{ pictureHooks: Hooks }>("../src/public/leadgen/dynamic/l3/client/picture"));
    ({ scratchHooks } = await vi.importActual<{ scratchHooks: Hooks }>("../src/public/leadgen/dynamic/l3/client/scratch"));
  });
  const decorate = (dyn: object, hooks: Hooks, ...first: LeadgenComponentNode[]) => {
    const document = miniDocument(`<html><head></head><body>${visitor([{ type: "Stack", question_id: "holder", props: { dyn }, children: [...first, prize, words] } as LeadgenComponentNode])}</body></html>`);
    if (first.some(node => (node as { closed?: true }).closed)) document.querySelector('[data-question-id="chosen"]')!.hidden = true; // its condition is off
    const mount = (el: MiniNode) => Object.defineProperty(el, "parentElement", { get: () => el.parentNode, configurable: true });
    document.root.all().forEach(mount);
    const create = document.createElement;
    document.createElement = tag => mount(create(tag));
    vi.stubGlobal("document", document);
    const host = document.querySelector('[data-question-id="holder"],[data-component-type="Stack"]')!;
    // This document has no canvas to draw on: what is measured has happened before the drawing starts.
    try { hooks.decorateComponent!({ type: "Stack", question_id: "holder", props: {}, dyn } as never, host as never); } catch { /* see above */ }
    return { document, host };
  };
  const pictures = (document: ReturnType<typeof miniDocument>) => document.querySelectorAll('[data-component-type="ImageBlock"]').map(el => el.hidden === true);
  it("a scratch card: the prize doesn't become the cover", () => {
    const chosen = decorate({ scratch: { cover: "picture" } }, scratchHooks, { ...prize, question_id: "chosen" });
    expect(pictures(chosen.document), "a chosen first picture is taken as the cover, or this case says nothing").toEqual([true, false]);
    const { document } = decorate({ scratch: { cover: "picture" } }, scratchHooks, pending());
    expect(document.querySelectorAll("img"), "the prize is there").toHaveLength(1);
    // The first picture of all is switched off, the next one is empty: still not the prize.
    const off = { ...prize, question_id: "off", props: { ...prize.props, dyn: { hidden: true } } };
    expect(pictures(decorate({ scratch: { cover: "picture" } }, scratchHooks, off, pending()).document).at(-1), "a picture switched off before the empty one").toBe(false);
    expect(pictures(decorate({ scratch: { cover: "picture" } }, scratchHooks, pending(), off).document).at(-1), "and after it").toBe(false);
    expect(pictures(document).at(-1), "and seen").toBe(false);
  });
  it("a picture behind the parts: the next picture doesn't go behind them", () => {
    const chosen = decorate({ over_picture: { picture: "first" } }, pictureHooks, { ...prize, question_id: "chosen" });
    expect(chosen.host.querySelectorAll("[data-lg-picture-background]"), "a chosen first picture does, or this case says nothing").toHaveLength(1);
    const { document } = decorate({ over_picture: { picture: "first" } }, pictureHooks, pending());
    expect(document.querySelector("[data-lg-picture-background]")).toBeNull();
  });
  it("a chosen picture whose condition is off when the script starts still goes behind the parts", () => {
    const { host } = decorate({ over_picture: { picture: "first" } }, pictureHooks, { ...prize, question_id: "chosen", closed: true } as never);
    expect(host.querySelectorAll("[data-lg-picture-background]")).toHaveLength(1);
  });
  const OF: Record<string, object> = { "a scratch card": { scratch: { cover: "picture" } }, "a picture behind the parts": { over_picture: { picture: "first" } } };
  const FLAG = / data-lg-first-picture="empty"/;
  it.each(Object.keys(OF).flatMap(name => ["Stack", "CardPanel"].map(type => [name, type] as const)))("%s in a %s: no element is left, so nothing takes a gap or a place", (name, type) => {
    const holder = (...children: LeadgenComponentNode[]) => [{ type, question_id: "holder", props: { dyn: OF[name] }, children } as unknown as LeadgenComponentNode];
    const plain = visitor(holder(words, prize)), empty = visitor(holder(pending(), words, prize));
    expect(empty).toMatch(FLAG);
    expect(empty.replace(FLAG, ""), "as if the empty picture were not in it").toBe(plain);
    const place = (node: LeadgenComponentNode) => ({ ...node, layout: { row: "r1", width: "s" } }) as unknown as LeadgenComponentNode;
    expect(visitor(holder(place(pending()), place(words), prize)), "side by side").not.toMatch(/<div class="lg-el"[^>]*><\/div>|data-question-id="empty"/);
    expect(visitor(holder({ ...pending(), layout: { width: "s" } } as unknown as LeadgenComponentNode, words, prize)), "alone, with a width").not.toMatch(/<div class="lg-el"[^>]*><\/div>|data-question-id="empty"/);
    // Nothing is said where the first picture is there, or where the editor draws its box.
    expect(plain).not.toMatch(FLAG);
    expect(visitor(holder(prize, pending()))).not.toMatch(FLAG);
    expect(editor(holder(pending(), words, prize))).not.toMatch(FLAG);
  });
});
