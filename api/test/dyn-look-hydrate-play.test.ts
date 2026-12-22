import { runInNewContext } from "node:vm";
import { expect, it, onTestFinished, vi } from "vitest";
import { module as play } from "../src/admin/leadgen/studio/play";
import type { LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import * as engine from "../src/public/leadgen/look/engine";
import { lookSaveRequests, planLookSave, type LookChanges } from "../src/public/leadgen/look/save";
import { partLookRows } from "../src/public/leadgen/look/write-through";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

it("Play hydrates a look-only segmented chart on a later screen without changing the engine decision", async () => {
  const db = seed();
  onTestFinished(() => db.close());
  const request = routerFetch(db);
  const decisions = vi.spyOn(engine, "decideEngine");
  onTestFinished(() => decisions.mockRestore());
  const content = { components: [{ type: "ContinueButton", question_id: "next", props: { label: "Continue" } }] };
  const chart = { type: "Visual", question_id: "bars", props: defaultVisualProps("bars") };
  db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE position >= 2").run();
  const save = db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?");
  save.run(JSON.stringify(content), SEC.a);

  async function run(styled: boolean) {
    const look = { chart_drawing: { "place.variant": "segments", "place.segment_count": 7 } };
    save.run(JSON.stringify({ components: [styled ? { ...chart, look } : chart] }), SEC.b);
    decisions.mockClear();
    const document = miniDocument(`<div data-play>${play.html({ sectionPublicId: SEC.a, quoteId: 61, live: true })}</div>
      <div data-studio-module="preview"><select data-preview-in><option value="${FUNNEL}">Example</option></select></div>
      <div class="studio-cell-canvas"></div>`);
    const studio = { on() {}, state: () => ({ public_id: SEC.a }), draftSection: () => ({ content }) };
    let played!: ReturnType<typeof miniDocument>;
    class DOMParser {
      parseFromString(html: string) {
        const doc = miniDocument(html);
        const mount = doc.querySelector("[data-lg-mount]");
        if (mount) Object.assign(mount, { insertBefore(node: MiniNode, before: MiniNode) {
          node.parentNode?.removeChild(node);
          mount.childNodes.splice(mount.childNodes.indexOf(before), 0, node);
          node.parentNode = mount;
        } });
        // Play serializes the first document after merging the later screens into #lg-config.
        Object.defineProperty(doc.documentElement, "outerHTML", { get() { played = doc; return doc.root.innerHTML; } });
        return doc;
      }
    }
    runInNewContext(play.script, { document, DOMParser, AbortController, window: {
      fetch: (path: string, init: RequestInit) => request(ADMIN + path, init),
      addEventListener() {}, __LG_INSPECTOR__: {
        on() {}, module(_key: string, impl: { mount(root: MiniNode, api: typeof studio): void }) {
          impl.mount(document.querySelector("[data-play]")!, studio);
        },
      },
    } });
    document.querySelector("[data-play-screen]")!.click();
    await vi.waitFor(() => expect(played, document.querySelector("[data-play-status]")!.textContent).toBeDefined(), { timeout: 5000 });
    const config: LeadgenPublicConfig = JSON.parse(played.getElementById("lg-config")!.textContent);
    expect(config.sections.map(s => s.section_public_id)).toEqual([SEC.a, SEC.b]);
    expect(config.sections[0]!.components.map(p => p.type)).toEqual(["ContinueButton"]);
    expect(played.querySelectorAll("script[data-lg-dyn-engine]")).toHaveLength(1);
    const calls = decisions.mock.calls.map(([input], i) => ({
      ...input, config: engine.stripLooks(input.config), result: decisions.mock.results[i]!.value,
    }));
    return { calls, part: config.sections[1]!.components[0]! };
  }

  const plain = await run(false);
  expect(plain.calls.some(({ config, result }) => config.sections[0]?.section_public_id === SEC.b && result === "dyn")).toBe(true);
  expect(plain.part.props.bars).not.toHaveProperty("segments");
  const styled = await run(true);
  expect(styled.calls).toEqual(plain.calls);
  expect(styled.part.props.bars).toMatchObject({ look: "segments", segments: { count: 7 } });
});

const cards = { "place.variant": "cards" };

async function playChoices(style: Record<string, string>, changes: LookChanges) {
  const db = seed();
  onTestFinished(() => db.close());
  db.prepare("UPDATE leadgen_funnels SET theme_json = ?").run(JSON.stringify({ engine: "dyn" }));
  db.prepare("UPDATE leadgen_sections SET content_json = ?").run(JSON.stringify({ components: [] }));
  const request = routerFetch(db);
  const old = {
    type: "ButtonAnswerGroup", question_id: "q", internal_field: "choice", answer_type: "enum",
    props: { label: "Choose", dyn: { answer_style: style } },
    choices: [{ value: "a", label: "A", style: { selected_marker: "mark" } }, { value: "b", label: "B" }],
  };
  const content = { components: [old] };
  const plan = planLookSave({ scope: "part", targetId: SEC.a, rows: partLookRows(old),
    current: { section: { content_json: content }, nodePath: [0] }, role: "answer_card", changes });
  const { content_json } = lookSaveRequests(plan)[0]!.body as { content_json: { components: object[] } };
  const saved = content_json.components[0]!;
  expect(saved).toHaveProperty("look.answer_card", changes);

  async function draw(draft: { components: object[] }) {
    const response = await request(ADMIN + "/api/admin/leadgen/sections/preview", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content_json: draft, section_public_id: SEC.a, viewport: "mobile", sim: { answers: {} },
        theme_from: { funnel_public_id: FUNNEL }, runtime: true, studio_play: true, play_screen: true }),
    });
    expect(response.status).toBe(200);
    const { preview } = await response.json() as { preview: { events_html: string } };
    const doc = miniDocument(preview.events_html);
    const config: LeadgenPublicConfig = JSON.parse(doc.getElementById("lg-config")!.textContent);
    const packs = doc.querySelectorAll("script[data-lg-dyn-pack]").map(script => script.getAttribute("data-lg-dyn-pack"));
    return { doc, config, packs, part: config.sections[0]!.components[0]! };
  }

  const twin = await draw(content);
  expect(twin.packs).toContain("r6-p01");
  expect(twin.part.dyn).toEqual({ answer_style: style });
  return { saved, twin, look: await draw(content_json) };
}

it("Play keeps the twin's inline pack order when saving tall cards removes answer_style", async () => {
  const { saved, twin, look } = await playChoices({ look: "tall_cards" }, cards);
  expect(saved).not.toHaveProperty("props.dyn.answer_style");
  expect(look.packs).toEqual(twin.packs);
});

it("Play hydrates the outline look so r6-p01 preserves only the choice's own marker", async () => {
  const { saved, twin, look } = await playChoices({ picked: "outline" }, { "state.picked.marker": "outline" });
  expect(saved).not.toHaveProperty("props.dyn.answer_style");
  // Run the same shipped decorator on both configs, independently of pack selection.
  const script = twin.doc.querySelector('script[data-lg-dyn-pack="r6-p01"]')!.textContent;
  const register = vi.fn();
  runInNewContext(script, { window: { __LG_DYN__: { register } },
    document: { createElement: () => ({}), head: { append() {} }, addEventListener() {} } });
  const hooks = register.mock.calls[0]![1] as { decorateComponent(part: object, el: MiniNode): void };
  function ownMarkers({ doc, part }: typeof twin) {
    const root = doc.querySelector('[data-r6-answer-picked="outline"]')!;
    Object.assign(root, { matches: (selector: string) => root.closest(selector) === root });
    const buttons = root.querySelectorAll("button[data-lg-choice]");
    const markers = () => buttons.map(button => button.hasAttribute("data-r6-own-marker"));
    // The preview HTML already marks choices. Require the decorator to recreate those flags from #lg-config.
    for (const button of buttons) button.removeAttribute("data-r6-own-marker");
    expect(markers()).toEqual([false, false]);
    hooks.decorateComponent(part, root);
    return markers();
  }
  expect(ownMarkers(twin)).toEqual([true, false]);
  expect(ownMarkers(look)).toEqual([true, false]);
  expect(look.packs).toEqual(twin.packs);
});

it("Play matches the twin's packs and config when fit cover keeps answer_style after saving tall cards", async () => {
  const { saved, twin, look } = await playChoices({ look: "tall_cards", fit: "cover" }, cards);
  expect(saved).toHaveProperty("props.dyn.answer_style", { fit: "cover" });
  expect(look.packs).toEqual(twin.packs);
  // Only the saved part carries the new authoring metadata.
  expect(look.part.look).toEqual({ answer_card: cards });
  expect(engine.stripLooks(look.config)).toEqual(twin.config);
});
