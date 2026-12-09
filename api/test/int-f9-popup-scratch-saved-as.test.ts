// Coordinator ruling (INT-M17): a Scratch "Saved as" answer inside an OPENED pop-up behaves like a
// question beside it (L7b-23: answers inside pop-ups are saved and sent); a never-opened pop-up sends neither.
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { LgComponentConfig, LgPublicConfig } from "../src/public/leadgen/runtime/state";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const question: LgComponentConfig = {
  type: "ButtonAnswerGroup", question_id: "habit", question_key: "routine", internal_field: "daily_routine",
  required: true, props: {}, choices: [{ label: "No", value: false, analytics_id: "no" }],
};
const emailQuestion: LgComponentConfig = {
  type: "EmailInputQuestion", question_id: "email", internal_field: "contact_email", required: true, props: {},
};
const hiddenNote: LgComponentConfig = {
  type: "FreeTextQuestion", question_id: "note", internal_field: "note", required: true, props: {},
  conditional: { when: "include_note", op: "eq", value: true },
};
const answer = { value: false, answer_source: "user_selected" };
const scratch = (id: string): LgComponentConfig => ({
  type: "Stack", question_id: id, props: {}, dyn: { scratch: { cover: "accent", saved_as: id + " revealed" } },
} as unknown as LgComponentConfig);
const proceed = "<button data-lg-continue>Continue</button>";
const gift = (id: string) => `<div data-component-type="Stack" data-question-id="${id}" data-lg-node="${id}"></div>`;

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

async function visit(options: { saved?: Map<string, string>; pendingAttempt?: Promise<void>; pagePlan?: boolean; email?: boolean } = {}) {
  vi.resetModules();
  const config = {
    quote_id: "quote", funnel_id: "funnel", funnel_variant_id: "variant", funnel_name: "Habits",
    content_version: 1, funnel_design_id: "default", design_tokens: {}, section_order_hash: "order",
    ga4_measurement_id: null, funnel_ab_test_id: "", funnel_ab_test_revision: 0, variant_label: "A",
    traffic_allocation_bp: 10000, assignment_reason: "fixed",
    dyn: { quote: { popups: { rules: [{
      id: "pause-and-ask", popup: "ask", where: ["loader"], once: "screen_visit",
      trigger: { kind: "time_on_screen", seconds: 1 },
    }] } } },
    sections: [
      { section_public_id: "loader", components: [
        { ...hiddenNote, default_answer: { value: "held", answer_source: "default_applied" as const } },
        { type: "ContinueButton", question_id: "next", props: {} },
      ] },
      { section_public_id: "ask", display_mode: "popup", components: [
        options.email ? emailQuestion : question, scratch("gift"),
      ] },
      { section_public_id: "unopened", display_mode: "popup", components: [{ ...question, question_id: "other", internal_field: "other_routine" }, scratch("prize")] },
      { section_public_id: "finish", components: [] },
    ].map((section, section_index) => ({
      ...structuredClone(section), section_index, headline: section.section_public_id, continue_mode: "button",
      address_validation_enabled: false, section_mapping_version: 1, answer_mapping_version: "1",
    })),
  };
  const askMarkup = options.email
    ? '<input type="email" data-lg-input data-lg-question="email" data-lg-field="contact_email"><p data-lg-error-for="contact_email" hidden></p>'
    : '<div data-lg-question="habit" data-lg-field="daily_routine"><button data-lg-choice="false">No</button></div><p data-lg-error-for="daily_routine" hidden></p>';
  const markup = config.sections.map(({ section_public_id: id, section_index: i }) =>
    `<section data-lg-section data-lg-section-id="${id}" data-lg-index="${i}" ${i ? "hidden" : ""}>
      ${id === "ask" ? askMarkup + gift("gift") : ""}
      ${id === "unopened" ? '<div data-lg-question="other" data-lg-field="other_routine"><button data-lg-choice="false">No</button></div>' + gift("prize") : ""}
      ${proceed}</section>`).join("");
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">${markup}</main></body></html>`), {
    readyState: "loading", cookie: "ko_sid=test", referrer: "", createComment: () => new MiniNode("#comment", 8),
  });
  // The Scratch client reads dataset and sizes (as in fbc-5b-scratch-continue-saved-as.test.ts).
  const decorate = (el: MiniNode) => Object.assign(el, {
    dataset: {}, ownerDocument: doc, getBoundingClientRect: () => ({ width: 0, height: 0 }),
    contains: (node: MiniNode) => node === el || el.all().includes(node),
  });
  doc.root.all().forEach(decorate);
  const root = doc.getElementById("lg-funnel-root")!;
  Object.assign(root, {
    contains: (el: MiniNode) => el.closest("#lg-funnel-root") === root,
    replaceChild(child: MiniNode, old: MiniNode) {
      child.parentNode?.removeChild(child);
      root.childNodes.splice(root.childNodes.indexOf(old), 1, child);
      child.parentNode = root;
      old.parentNode = null;
    },
  });
  doc.createElement = tag => {
    const el = decorate(new MiniNode(tag));
    return Object.assign(el, { remove: () => el.parentNode?.removeChild(el) });
  };
  const saved = options.saved ?? new Map<string, string>();
  const sessionStorage = {
    get length() { return saved.size; }, key: (i: number) => [...saved.keys()][i] ?? null,
    getItem: (key: string) => saved.get(key) ?? null, setItem: (key: string, value: string) => saved.set(key, value),
    removeItem: (key: string) => saved.delete(key),
  };
  const win = Object.assign(new EventTarget(), {
    sessionStorage, setTimeout, clearTimeout, matchMedia: () => ({ matches: true }),
    __LG_ENGINE__: undefined as { getState(): { section_index: number }; getAnswers(): Record<string, unknown> } | undefined,
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("location", new URL("https://example.invalid/lg/habits"));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "", position: "relative" }));
  vi.stubGlobal("CSS", { escape: String });
  for (const type of ["Element", "HTMLElement", "HTMLInputElement"]) vi.stubGlobal(type, MiniNode);
  vi.stubGlobal("addEventListener", win.addEventListener.bind(win));
  vi.stubGlobal("dispatchEvent", win.dispatchEvent.bind(win));
  vi.stubGlobal("__LG_DYN__", true);

  const auctions: unknown[] = [];
  const checkpoints: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    if (url.startsWith("/lg/attempt?")) {
      await options.pendingAttempt;
      return Response.json({
        funnel_attempt_id: "attempt", signed_config_token: "ticket",
        ...(options.pagePlan && {
          cps: ["loader"], page_plan: ["loader", "finish"].map(id => ({
            page_id: id, section_public_id: id, slot_id: id, assignment_reason: "fixed",
          })),
        }),
      });
    }
    if (url === "/lg/auction" || url === "/lg/ck") {
      expect(init.method).toBe("POST");
      const body = JSON.parse(String(init.body));
      if (url === "/lg/auction") auctions.push(body.answers);
      else checkpoints.push(body.a);
      return Response.json(url === "/lg/auction" ? { unfilled: true } : { sw: false });
    }
    if (url === "/lg/track") return new Response(null, { status: 204 });
    throw new Error("Unexpected request " + url);
  });
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual("../src/public/leadgen/dynamic/l7/client/pack");
  await vi.importActual("../src/public/leadgen/dynamic/l7/client/pack-triggers");
  await vi.importActual("../src/public/leadgen/dynamic/l3/client/pack-scratch");
  const { LgEngine } = await vi.importActual<{
    LgEngine: new (el: MiniNode, config: LgPublicConfig, preview: boolean) => { init(): Promise<void> };
  }>("../src/public/leadgen/runtime/engine");
  const ready = new LgEngine(root, config, false).init();
  if (!options.pendingAttempt) await ready;
  const find = (selector: string) => doc.querySelector(selector)!;
  return {
    ready, saved, auctions, checkpoints, find,
    clickNext: (id: string) => find(`[data-lg-section-id="${id}"] [data-lg-continue]`).click(),
    opened: () => Boolean(doc.querySelector("[data-lg-dyn-popup-open]")),
    current: () => win.__LG_ENGINE__!.getState().section_index,
    answers: () => win.__LG_ENGINE__!.getAnswers(),
    savedAnswers: () => JSON.parse(saved.get("lg:attempt")!).answers,
    reveal: (id: string) => find(`[data-lg-node="${id}"] [data-lg-scratch-cover]`).fire("keydown", { key: "Enter" }),
  };
}


const revealed = { value: true, answer_source: "user_selected" };

it("saves and sends a Scratch reveal and a question answered in the same opened pop-up", async () => {
  const v = await visit();
  await vi.advanceTimersByTimeAsync(1000);
  expect(v.opened()).toBe(true);
  v.reveal("gift");
  expect(v.answers()["gift revealed"]).toBe(true);
  v.find('[data-lg-section-id="ask"] [data-lg-choice]').click();
  expect(v.opened()).toBe(false);
  v.clickNext("loader");
  expect(v.current()).toBe(3);
  expect(v.savedAnswers()).toEqual({
    daily_routine: { ...answer, section_public_id: "ask", question_id: "habit", answered_at: expect.any(Number) },
    "gift revealed": { ...revealed, section_public_id: "ask", question_id: "gift", answered_at: expect.any(Number) },
  });
  v.clickNext("finish");
  expect(v.auctions).toEqual([{ daily_routine: answer, "gift revealed": revealed }]);
});

it("sends neither the Scratch reveal nor the question of a pop-up that never opened", async () => {
  const v = await visit();
  v.reveal("prize");
  expect(v.answers()["prize revealed"]).toBe(true);
  v.find('[data-lg-section-id="unopened"] [data-lg-choice]').click();
  expect(v.opened()).toBe(false);
  v.clickNext("loader");
  expect(v.current()).toBe(3);
  expect(v.savedAnswers()).toEqual({});
  v.clickNext("finish");
  expect(v.auctions).toEqual([{}]);
});
