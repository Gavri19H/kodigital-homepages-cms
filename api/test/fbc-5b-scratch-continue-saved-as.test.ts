import { setImmediate as settle } from "node:timers/promises";
import { createContext, runInContext } from "node:vm";
import { beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import type { LgDynRuntime } from "../src/public/leadgen/dynamic/client/hooks";
import { EVENT_VISUAL_FINISHED } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => { assets = await buildDynamicRuntime(); });

async function visit({ savedAs, unlock = false, shownFor }: { savedAs?: string; unlock?: boolean; shownFor?: string } = {}) {
  const question = { type: "FreeTextQuestion", question_id: "name", internal_field: "first_name", props: {} };
  const scratch = { type: "Stack", question_id: "gift-card", props: {},
    ...(shownFor && { conditional: { when: "first_name", op: "eq", value: shownFor } }),
    dyn: { scratch: { cover: "accent", ...(savedAs !== undefined && { saved_as: savedAs }) } } };
  const sections = [
    { section_public_id: "intro", components: [question] },
    { section_public_id: "reward", components: [scratch], ...(unlock && { continue_timing: { mode: "visual", after: "unlock" } }) },
    { section_public_id: "finish", components: [] },
  ].map((section, section_index) => ({ ...section, section_index, continue_mode: "button", answer_mapping_version: "1" }));
  const config = { funnel_variant_id: "variant", content_version: 1, section_order_hash: "order", sections };
  const document = miniDocument(`<html><head></head><body><main id="lg-funnel-root">
    <section data-lg-section data-lg-index="0" data-lg-section-id="intro">
      <label data-lg-question="name" data-lg-field="first_name"><input data-lg-input></label><button data-lg-continue></button>
    </section>
    <section data-lg-section data-lg-index="1" data-lg-section-id="reward" hidden>
      <div data-component-type="Stack" data-question-id="gift-card" data-lg-node="gift-card"${unlock ? " data-lg-scratch-continue" : ""}></div>
      <button data-lg-continue></button>
    </section>
    <section data-lg-section data-lg-index="2" data-lg-section-id="finish" hidden>
      <button data-lg-back></button><button data-lg-continue></button>
    </section>
    </main><script id="lg-config">${JSON.stringify(config)}</script></body></html>`);
  document.readyState = "loading";
  for (const el of document.root.all()) Object.assign(el, {
    dataset: {}, ownerDocument: document,
    contains: (node: MiniNode) => node === el || el.all().includes(node),
    getBoundingClientRect: () => ({ width: 0, height: 0 }),
  });
  const saved = new Map<string, string>();
  const window = {
    addEventListener: document.addEventListener,
    __LG_DYN__: undefined as LgDynRuntime | undefined,
    __LG_ENGINE__: undefined as {
      getAnswers(): Record<string, unknown>;
      getState(): { section_index: number; back_stack: number[]; funnel_attempt_id: string };
    } | undefined,
    __LG_ATTEMPT_P__: { vid: "variant", p: Promise.resolve({ funnel_attempt_id: "visit", signed_config_token: "test",
      // The named-answer case uses a card in a sibling section of the current page.
      page_plan: sections.map(({ section_public_id }, i) => ({ section_public_id,
        page_id: !unlock && i === 1 ? "intro" : section_public_id, slot_id: i + 1, assignment_reason: "fixed" })),
    }) },
    sessionStorage: {
      get length() { return saved.size; }, key: (i: number) => [...saved.keys()][i] ?? null,
      getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value),
      removeItem: (key: string) => saved.delete(key),
    },
  };
  const submissions: unknown[] = [];
  const fetch = async (url: string, options: RequestInit) => {
    if (url === "/lg/track") return new Response(null, { status: 204 });
    if (url !== "/lg/auction") throw new Error("Unexpected request " + url);
    submissions.push(JSON.parse(String(options.body)));
    return Response.json({ unfilled: true });
  };
  const warn = vi.fn();
  // window.__LG_DYN__.emit dispatches each moment on the window (L6a-25 K6a-40: scratch_revealed).
  const moments: { type: string; detail: unknown }[] = [];
  const dispatchEvent = (event: CustomEvent) => { moments.push({ type: event.type, detail: event.detail }); return true; };
  const context = createContext({
    dispatchEvent, CustomEvent,
    document, window, fetch, location: new URL("https://funnel.example/"), URLSearchParams, crypto,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, CSS: { escape: String },
    getComputedStyle: () => ({ position: "relative" }), addEventListener: document.addEventListener,
    setTimeout: vi.fn(), clearTimeout: vi.fn(), console: { ...console, warn },
  });
  runInContext(assets.engine.js, context);
  const answer = vi.fn();
  window.__LG_DYN__!.register("observe", { answer });
  runInContext(assets.packs["l3-scratch"]!.js, context);
  runInContext(assets.packs["l4-timing"]!.js, context);
  document.root.fire("DOMContentLoaded");
  await settle();
  expect(warn.mock.calls).toEqual([]);
  const engine = window.__LG_ENGINE__!;
  expect(engine.getState().funnel_attempt_id).toBe("visit");
  const find = (selector: string) => document.querySelector(selector)!;
  return { find, engine, answer, saved, submissions, moments,
    next: (i: number) => find(`[data-lg-index="${i}"] [data-lg-continue]`).click(),
    reveal: () => find("[data-lg-scratch-cover]").fire("keydown", { key: "Enter" }),
    name: (value: string) => {
      const input = find("[data-lg-input]");
      input.value = value;
      input.fire("input");
    },
  };
}

it("holds Continue on a Scratch-only screen until the card's reveal event", async () => {
  const page = await visit({ unlock: true });
  page.next(0);
  const button = page.find('[data-lg-index="1"] [data-lg-continue]');
  expect(page.find('[data-lg-index="1"]').querySelector('[data-lg-dyn="Visual"]')).toBeNull();
  expect(button.getAttribute("aria-disabled")).toBe("true");
  page.next(1);
  expect(page.engine.getState().section_index).toBe(1);

  // L6a-24 removes the covered-card marker and bubbles this event after the fade.
  const card = page.find("[data-lg-scratch-continue]");
  card.removeAttribute("data-lg-scratch-continue");
  card.fire(EVENT_VISUAL_FINISHED);
  expect(button.hasAttribute("aria-disabled")).toBe(false);
  expect(page.engine.getState().section_index).toBe(1);
  page.next(1);
  expect(page.engine.getState().section_index).toBe(2);
});

it("records one named reveal alongside a question and keeps both through Back and submit", async () => {
  const page = await visit({ savedAs: "Gift revealed" });
  page.name("Ada");
  expect(page.engine.getAnswers()).toEqual({ first_name: "Ada" });
  page.reveal();
  page.reveal();
  const answers = { first_name: "Ada", "Gift revealed": true };
  expect(page.engine.getAnswers()).toEqual(answers);
  expect(page.answer.mock.calls).toEqual([["first_name", "Ada"], ["Gift revealed", true]]);
  // L6a-25's moment and L5b-42's answer share the one Saved as name, once per card.
  expect(page.moments.filter(moment => moment.type === "scratch_revealed")).toEqual([
    { type: "scratch_revealed", detail: expect.objectContaining({ saved_as: "Gift revealed" }) },
  ]);
  expect(JSON.parse(page.saved.get("lg:visit")!).answers).toEqual({
    first_name: { value: "Ada", answer_source: "user_selected", question_id: "name", section_public_id: "intro", answered_at: expect.any(Number) },
    "Gift revealed": { value: true, answer_source: "user_selected", question_id: "gift-card", section_public_id: "reward", answered_at: expect.any(Number) },
  });
  page.next(1);
  expect(page.engine.getState()).toMatchObject({ section_index: 2, back_stack: [0] });
  page.find("[data-lg-back]").click();
  expect(page.engine.getState()).toMatchObject({ section_index: 0, back_stack: [] });
  expect(page.engine.getAnswers()).toEqual(answers);
  page.next(1);
  page.next(2);
  await settle();
  expect(page.submissions).toEqual([expect.objectContaining({ answers: {
    first_name: { value: "Ada", answer_source: "user_selected" },
    "Gift revealed": { value: true, answer_source: "user_selected" },
  } })]);
});

it("reveals an unnamed card without recording an answer or holding Continue", async () => {
  const page = await visit();
  page.reveal();
  expect(page.find("[data-lg-scratch-cover]").hasAttribute("data-lg-scratch-revealed")).toBe(true);
  expect(page.engine.getAnswers()).toEqual({});
  expect(page.answer).not.toHaveBeenCalled();
  page.next(1);
  expect(page.engine.getState().section_index).toBe(2);
});

it("honors the same reserved field names as a question", async () => {
  const page = await visit({ savedAs: "__page" });
  page.reveal();
  expect(page.engine.getAnswers()).toEqual({});
  expect(page.answer).not.toHaveBeenCalled();
});

it("keeps a dependency-hidden reveal in memory and excludes it from the snapshot and submit", async () => {
  const page = await visit({ savedAs: "Gift revealed", shownFor: "Ada" });
  page.name("Ada");
  page.reveal();
  expect(page.engine.getAnswers()["Gift revealed"]).toBe(true);
  page.name("Eve");
  expect(page.find('[data-lg-node="gift-card"]').hidden).toBe(true);
  expect(page.engine.getAnswers()["Gift revealed"]).toBe(true);
  expect(JSON.parse(page.saved.get("lg:visit")!).answers).not.toHaveProperty("Gift revealed");
  page.next(0);
  page.next(2);
  await settle();
  expect(page.submissions).toEqual([expect.objectContaining({ answers: {
    first_name: { value: "Eve", answer_source: "user_selected" },
  } })]);
});
