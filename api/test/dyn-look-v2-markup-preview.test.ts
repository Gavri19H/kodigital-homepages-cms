// T-d2: exercise both replies of the section preview handler with real renderers and synthetic bindings.
import { Context } from "hono";
import { afterAll, afterEach, beforeEach, expect, it, vi } from "vitest";
import { funnelPageEngine, previewSectionHandler } from "../src/admin/leadgen/sections-handlers";
import type { Env } from "../src/env";
import { THEME_RECORD_ROLE_KEYS } from "../src/public/leadgen/designs/theme";
import * as registry from "../src/public/leadgen/dynamic/registry";
import * as engine from "../src/public/leadgen/look/engine";
import type { MapRow } from "../src/public/leadgen/look/map/index";
import * as reader from "../src/public/leadgen/look/reader";
import { FUNNEL, SEC, seed, storedState } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

// Play draws a bare section. Separately check the composed progress row.
const choices = vi.hoisted(() => [
  { key: "place.row", role: "slot", value: "with_next", path: "layout.row", stored: "pair", html: 'data-row-cols="2"' },
  { key: "place.variant", role: "answer_card", value: "cards", path: "props.dyn.answer_style.look",
    stored: "tall_cards", html: 'data-r6-answer-look="tall_cards"' },
  { key: "state.picked.marker", role: "answer_card", value: "tick", path: "props.selected_marker",
    stored: "mark", html: 'class="lg-check-hollow"' },
]);
// The real card-shadow row stays: the panel reads its steps while it loads. No sample here uses its role or keys.
vi.mock(import("../src/public/leadgen/look/map/index"), async original => {
  const real = await original();
  const rows = choices.map(({ key, role, value, path, stored }): MapRow => ({
    control: key, entry: "part-choice", role, kind: "look", look_kind: "preset", look: [key],
    binding: { owner: "part", path, valueMap: [{ option: value, stored }] },
    options: { [typeof stored === "string" ? stored : JSON.stringify(stored)]: { [key]: value } },
    desktop: false, why: "", owner: "S2",
  }));
  for (const [key, path] of [["place.region", "progress.position"], ["place.variant", "progress.style"]] as const) {
    rows.push({ control: `theme-progress/look/${key}`, entry: "theme-progress", role: "progress_row", kind: "look", look_kind: "value",
      look: [key], binding: { owner: "frame", path, valueMap: [] }, options: {}, desktop: false, why: "", owner: "S2" });
  }
  rows.push(...real.MAP_ROWS.filter(r => r.control === "part-card/style/shadow"));
  return { ...real, MAP_ROWS: rows };
});

const db = seed();
const { kv, store } = makeKvStub();
const bindings = { ...env(db), CACHE: kv };
const page = { funnel_public_id: FUNNEL };
const keys = choices.map(c => c.key);
const drawn = (html: string) => choices.filter(c => html.includes(c.html)).map(c => c.key);
const frame = { version: 1, template: "centered", progress: { style: "bar", position: "top" } };
function content(styled: boolean) {
  return { components: [{ type: "Stack", question_id: "stack", children: [
    { type: "ButtonAnswerGroup", question_id: "answer", internal_field: "answer",
      choices: [{ label: "One", value: "one", emoji: "+" }], props: { selected_marker: "wash" },
      ...(styled && { look: { slot: { "place.row": "with_next" }, answer_card: { "state.picked.marker": "tick" } } }) },
    { type: "TextBlock", question_id: "next", props: { text: "Next" }, layout: { row: "pair" } },
  ] }] };
}

function configure(styled: boolean, marker: boolean) {
  const saved = { id: "sample", name: "Sample", roles: Object.fromEntries(THEME_RECORD_ROLE_KEYS.map(k => [k, "#123456"])),
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    ...(styled && { looks: { answer_card: { "place.variant": "cards", "state.picked.marker": "fill" } } }) };
  store.set("lg-funnel-themes", JSON.stringify({ sample: saved }));
  const theme = { theme_id: saved.id, ...(marker && { engine: "dyn" }),
    ...(styled && { looks: {
      progress_row: { "place.region": "in_card" } } }) };
  db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ?").run(JSON.stringify(theme), JSON.stringify(frame));
  db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = NULL").run();
  db.prepare("UPDATE leadgen_sections SET content_json = ?").run(JSON.stringify({ components: [] }));
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(content(styled)), SEC.a);
}
beforeEach(() => configure(true, true));
afterEach(() => { vi.restoreAllMocks(); });
afterAll(() => db.close());

async function draw(place: "preview" | "play", styled = true, extra: Record<string, unknown> = {}) {
  const body = { content_json: content(styled), section_public_id: SEC.a, viewport: "mobile", sim: { answers: {} },
    ...(place === "preview" ? { frame_context: page, match_live: true }
      : { theme_from: page, runtime: true, studio_play: true, play_screen: true }), ...extra };
  // Hand the handler the actual draft object so a mutation cannot hide behind request serialization.
  const ctx = new Context<{ Bindings: Env }>(new Request("https://example.test/sections/preview", { method: "POST" }), { env: bindings });
  vi.spyOn(ctx.req, "json").mockResolvedValue(body);
  const snapshot = () => JSON.stringify([body, storedState(db), db.prepare("SELECT * FROM leadgen_funnel_variants").all(), [...store]]);
  const before = snapshot();
  const response = await previewSectionHandler(ctx);
  expect(response.status).toBe(200);
  expect(snapshot()).toBe(before);
  const { preview } = await response.json() as { preview: { html: string; desktop: string; mobile: string; events_html?: string } };
  const html = place === "preview" ? preview.html : preview.events_html!;
  const unit = /<section data-lg-section\b[^>]*>([\s\S]*?)<\/section>/.exec(html)![1]!.replace(/<style\b[^>]*>[\s\S]*?<\/style>/g, "");
  return { ...preview, unit };
}

it("preview draws all markup choices on visible nested parts and resolves progress inside the card", async () => {
  const preview = await draw("preview");
  expect(drawn(preview.unit)).toEqual(keys);
  expect(preview.html).toMatch(/data-frame-region="section_slot">[^>]*data-frame-region="progress"/);
  expect(preview.desktop).toBe(preview.mobile);
  expect(drawn((await draw("preview", true, { sim: undefined })).unit)).toEqual(keys);
  const variant = db.prepare("SELECT public_id FROM leadgen_funnel_variants").get() as { public_id: string };
  db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = ?")
    .run(JSON.stringify({ progress: { style: "dots", position: "under_header" } }));
  const pinned = await draw("preview", true, { frame_context: { ...page, variant_public_id: variant.public_id } });
  expect(pinned.html.indexOf("lg-frame-progress--dots")).toBeGreaterThan(-1);
  expect(pinned.html.indexOf("lg-frame-progress--dots")).toBeLessThan(pinned.html.indexOf('data-frame-region="section_slot"'));
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = NULL").run();
  const themed = await draw("preview");
  expect(themed.html).toContain('data-frame-template="minimal"');
  expect(themed.html).not.toContain('data-frame-region="header"');
  expect(themed.html).toContain('data-frame-region="section_slot"><div class="lg-frame-region lg-frame-progress ');
});

it("Play draws the same choices in the runtime document publishing the same fields and packs as the old-field twin", async () => {
  const play = await draw("play");
  expect(drawn(play.unit)).toEqual(keys);
  expect(drawn(play.unit)).toEqual(drawn((await draw("preview")).unit));
  const config = /id="lg-config">([^<]+)<\/script>/.exec(play.events_html!)![1]!;
  configure(false, true);
  // Keep the same part.look metadata in the DTO. Only the old fields can draw the twin.
  const twin = content(true);
  Object.assign(twin.components[0]!.children[0]!, {
    layout: { row: "pair" }, props: { selected_marker: "mark", dyn: { answer_style: { look: "tall_cards" } } },
  });
  vi.spyOn(reader, "markupRecord").mockImplementation(record => record);
  // Without its id the twin is drawn as sent; with it the preview moves an old field into the look the part already has, as a save does.
  const old = (await draw("play", false, { content_json: twin, section_public_id: undefined })).events_html!.replaceAll("lgs_preview", SEC.a);
  const packs = (html: string) => Array.from(html.matchAll(/<script data-lg-dyn-pack="([^"]+)"/g), m => m[1]);
  expect(packs(play.events_html!)).toEqual(packs(old));
  expect(JSON.parse(config).sections).toEqual(JSON.parse(/id="lg-config">([^<]+)<\/script>/.exec(old)![1]!).sections);
});

it("all four choices leave live and draft engine inputs, results and pack requests unchanged", async () => {
  const decisions = vi.spyOn(engine, "decideEngine"), packs = vi.spyOn(registry, "packsFor");
  async function sample(styled: boolean, marker: boolean, extra: Record<string, unknown>, dynamic: boolean) {
    configure(styled, marker);
    decisions.mockClear();
    packs.mockClear();
    const live = await funnelPageEngine(bindings.DB, kv, FUNNEL);
    expect(live?.config?.sections.length).toBeGreaterThan(0);
    expect(live?.framePacks).toBe(0);
    const preview = await draw("preview", styled, extra), play = await draw("play", styled, extra);
    for (const reply of [preview, play]) expect(drawn(reply.unit)).toEqual(styled && dynamic ? keys : []);
    expect(preview.html.includes('data-frame-region="section_slot"><div class="lg-frame-region lg-frame-progress ')).toBe(styled && dynamic);
    expect(play.events_html!.includes("<script data-lg-dyn-engine>")).toBe(dynamic);
    return {
      decisions: decisions.mock.calls.map(([{ config, ...inputs }], i) =>
        [inputs, engine.stripLooks(config).sections, decisions.mock.results[i]!.value]),
      packs: packs.mock.calls.map(([config, theme]) => [engine.stripLooks(config).sections, theme]),
    };
  }
  for (const [marker, draft, dynamic] of [
    [false, {}, false], [false, { display_mode: "popup" }, true], [false, { engine: "dyn" }, true],
    [true, {}, true], [true, { engine: "classic" }, false],
  ] as const) {
    const plain = await sample(false, marker, draft, dynamic);
    expect(plain.decisions.length).toBeGreaterThan(0);
    if (dynamic) expect(plain.packs.length).toBeGreaterThan(0);
    expect(await sample(true, marker, draft, dynamic)).toEqual(plain);
  }
});

it("planted omission of any one mapping from Play is visible against the preview", async () => {
  const preview = drawn((await draw("preview")).unit);
  const original = reader.markupRecord;
  const inversion = vi.spyOn(reader, "markupRecord");
  for (const key of keys) {
    inversion.mockImplementation((record, looks, rows) => original(record, looks, rows.filter(r => !r.look.includes(key))));
    const play = drawn((await draw("play")).unit);
    expect(preview.filter(k => !play.includes(k))).toEqual([key]);
  }
});
