import { createContext, runInContext } from "node:vm";
import { expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

interface QuoteOptions {
  resume?: { lastPage: boolean };
  following?: "none" | "popups";
  required?: boolean;
  checkpoint?: boolean;
  routed?: "press" | "reload";
  target?: string[]; // The target funnel's own order; the first funnel is start, sibling, middle.
  mark?: boolean;
}

async function openQuote(grouped: boolean, action: "go_to" | "skip" = "go_to", {
  resume, following, required = !grouped, checkpoint, routed, target, mark,
}: QuoteOptions = {}) {
  const question: LeadgenComponentNode = {
    type: "FreeTextQuestion", question_id: "name", internal_field: "first_name", required,
    props: { error_text: "Enter your first name.", ...(grouped && { requiredWhen: { when: "__state", op: "eq", value: "CA" } }) },
  };
  const button: LeadgenComponentNode = {
    type: "ContinueButton", question_id: "jump",
    props: { label: "Review", dyn: { button_action: action === "go_to" ? { do: action, screen: "summary" } : { do: action } } },
  };
  const conditional: LeadgenComponentNode = {
    type: "TextBlock", question_id: "answered", conditional: { when: "first_name", op: "eq", value: "Ada" },
    props: { text: "Thanks for your name" },
  };
  const ids = following === "none" ? ["start"] : ["start", "sibling", "middle", "summary"];
  const nodes = grouped ? [[button], [question], [], []] : [[question, button], [conditional], [], []];
  const sections = ids.map((id, i) => ({
    section_public_id: id, section_index: i, continue_mode: "button", components: projectSectionComponents(nodes[i]!),
    ...(i > 0 && following === "popups" && { display_mode: "popup" }),
  }));
  const tuple = { funnel_variant_id: "variant", content_version: 1, section_order_hash: "order" };
  const markup = sections.map((section, i) =>
    `<section data-lg-section data-lg-section-id="${section.section_public_id}" data-lg-index="${i}" ${i ? "hidden" : ""}>
      ${renderSectionComponents(nodes[i]!, defaultFunnelDesign)}${i === 0 ? "<button data-lg-continue>Next</button>" : ""}</section>`).join("");
  const document = miniDocument(`<main id="lg-funnel-root">${markup}</main>
    <script id="lg-config" type="application/json">${JSON.stringify({ sections, ...tuple })}</script>`);
  document.readyState = "interactive";
  for (const el of document.root.all()) Object.assign(el, {
    ownerDocument: document, dataset: {}, type: el.getAttribute("type"), dispatchEvent: (event: Event) => el.fire(event.type),
  });
  const screenIds = sections.filter(section => section.display_mode !== "popup").map(section => section.section_public_id);
  const plan = (target ? screenIds.slice(0, 3) : resume?.lastPage || routed ? screenIds.slice(0, 1) : screenIds).map((id, i) => ({
    section_public_id: id, page_id: grouped && i === 1 ? ids[0] : id, slot_id: i + 1, assignment_reason: "fixed",
  }));
  const storage = new Map<string, string>();
  if (resume || routed === "reload") storage.set("lg:visit", JSON.stringify({
    v: 1, tuple, section_index: target ? 1 : routed ? 3 : 0, back_stack: target ? [0, 2] : routed ? [0] : [], saved_at: 1,
    answers: { first_name: { value: "Ada", answer_source: "user_selected", section_public_id: "start", question_id: "name", answered_at: 1 } },
  }));
  if (mark) storage.set("lgd:routed", "variant");
  const window = {
    __LG_ENGINE__: undefined as {
      getState(): { section_index: number; back_stack: number[]; funnel_attempt_id: string };
      getAnswers(): Record<string, unknown>;
    } | undefined,
    __LG_ATTEMPT_P__: { vid: tuple.funnel_variant_id, p: Promise.resolve({
      funnel_attempt_id: "visit", page_plan: plan, ctx: { state: "CA" }, ...(checkpoint && { cps: ["start"] }),
    }) },
    sessionStorage: {
      get length() { return storage.size; },
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  };
  const emit = vi.fn();
  const fetch = vi.fn(async (url: string, _init: { body: string }) => Response.json(url === "/lg/ck" ? (routed ? {
    sw: true, k: "token-2", v: "variant-2", so: "order-2", cv: 2, ar: "routing_rule:x", r: target?.[0] ?? "summary",
    pp: ["start", ...(target ?? ["summary"])].map((id, i) => ({ section_public_id: id, page_id: id, slot_id: i + 1, assignment_reason: "fixed" })),
  } : { sw: false }) : { unfilled: true }));
  const sandbox = createContext({
    window, document, fetch, sessionStorage: window.sessionStorage, Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode,
    CSS: { escape: String }, Event, CustomEvent, URLSearchParams, location: new URL("https://example.test/quote"),
    addEventListener: vi.fn(), dispatchEvent: emit, setTimeout: vi.fn(), clearTimeout: vi.fn(),
  });
  runInContext(LG_DYN_ENGINE_JS, sandbox);
  runInContext(LG_DYN_PACKS.l4!.js, sandbox);
  document.root.fire("DOMContentLoaded");
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(window.__LG_ENGINE__?.getState().funnel_attempt_id).toBe("visit");
  const tap = () => document.querySelector('[data-question-id="jump"]')!.click();
  const moments = () => emit.mock.calls.map(([event]) => [event.type, event.detail]);
  return { document, emit, fetch, state: () => window.__LG_ENGINE__!.getState(), answers: () => window.__LG_ENGINE__!.getAnswers(), tap, moments };
}

it.each([false, true])("M1 keeps Go to a screen on an unanswered page and uses its field error (grouped=%s)", async grouped => {
  const { document, tap, state, moments } = await openQuote(grouped);
  const error = document.querySelector('[data-lg-error-for="first_name"]')!;
  const input = document.querySelector('[data-lg-field="first_name"]')!;
  const moment = ["button_tapped", { section: "start", part: "jump", action: "go_to", label: "Review" }];
  tap();
  expect(state()).toMatchObject({ section_index: 0, back_stack: [] });
  expect(error.hidden).toBe(false);
  expect(error.textContent).toBe("This field is required.");
  expect(input.getAttribute("aria-invalid")).toBe("true");
  expect(moments()).toEqual([moment]);

  input.value = "Ada";
  input.fire("input");
  tap();
  expect(error.hidden).toBe(true);
  expect(input.hasAttribute("aria-invalid")).toBe(false);
  expect(state()).toMatchObject({ section_index: 3, back_stack: [0] });
  expect(moments()).toEqual([moment, moment]);
});

it("an unsuccessful jump does not redirect a later ordinary Continue", async () => {
  const { document, tap, state, moments } = await openQuote(false);
  tap();
  const input = document.querySelector('[data-lg-field="first_name"]')!;
  input.value = "Ada";
  input.fire("input");
  document.querySelector("[data-lg-continue]")!.click();
  expect(state()).toMatchObject({ section_index: 1, back_stack: [0] });
  expect(moments()).toHaveLength(1);
});

it("Skip evaluates successor visibility after clearing the current answer", async () => {
  const { document, tap, state, answers } = await openQuote(false, "skip");
  const input = document.querySelector('[data-lg-field="first_name"]')!;
  input.value = "Ada";
  input.fire("input");
  expect(answers().first_name).toBe("Ada");
  tap();
  expect(answers().first_name).toBe("");
  expect(state()).toMatchObject({ section_index: 2, back_stack: [0] });
});

it.each([false, true])("Skip handles a restored text answer in a blank control (last winning page=%s)", async lastPage => {
  const { document, tap, state, answers } = await openQuote(false, "skip", { resume: { lastPage } });
  const input = document.querySelector('[data-lg-field="first_name"]')!;
  expect(input.value).toBe("");
  expect(answers().first_name).toBe("Ada");
  tap();
  expect(state().section_index).toBe(lastPage ? 0 : 2);
  expect(answers().first_name).toBe(lastPage ? "Ada" : "");
  expect(input.value).toBe("");
});

it.each(["none", "popups"] as const)("Skip finishes an optional final screen with the answer cleared (following screens=%s)", async following => {
  const { document, fetch, tap, answers } = await openQuote(false, "skip", { following, required: false });
  const root = document.getElementById("lg-funnel-root")!;
  const input = document.querySelector('[data-lg-field="first_name"]')!;
  input.value = "Ada";
  input.fire("input");
  expect(answers().first_name).toBe("Ada");

  tap();
  expect(fetch).toHaveBeenCalledExactlyOnceWith("/lg/auction", expect.objectContaining({ method: "POST" }));
  expect(JSON.parse(fetch.mock.calls[0]![1].body).answers.first_name.value).toBe("");
  expect(root.getAttribute("data-lg-auction")).toBe("pending");
  expect(answers().first_name).toBe("");
  expect(input.value).toBe("");
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(root.getAttribute("data-lg-complete")).toBe("1");
  expect(document.querySelector(".lg-runtime-notice")).toBeNull();
});

it("Skip restores the draft and recorded answer and shows the notice when final Continue marks a field invalid", async () => {
  const { document, fetch, tap, state, answers } = await openQuote(false, "skip", { following: "none" });
  const input = document.querySelector('[data-lg-field="first_name"]')!;
  input.value = "Ada";
  input.fire("input");
  input.value = "Ada Lovelace";
  const markField = vi.spyOn(input, "setAttribute");

  tap();
  expect(markField).toHaveBeenCalledWith("aria-invalid", "true");
  expect(state()).toMatchObject({ section_index: 0, back_stack: [] });
  expect(fetch).not.toHaveBeenCalled();
  expect(input.value).toBe("Ada Lovelace");
  expect(answers().first_name).toBe("Ada");
  expect(document.querySelector(".lg-runtime-notice")?.textContent).toBe("There isn't another screen to skip to.");
});

it("keeps the final answer cleared while Continue waits for a routing checkpoint", async () => {
  const { document, fetch, tap } = await openQuote(false, "skip", { following: "none", required: false, checkpoint: true });
  const input = document.querySelector('[data-lg-field="first_name"]')!;
  input.value = "Ada";
  input.fire("input");
  tap();
  expect(input.value).toBe("");
  expect(document.querySelector(".lg-runtime-notice")).toBeNull();
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-complete")).toBe("1");
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/lg/ck", "/lg/auction"]);
  expect(fetch.mock.calls.map(([, init]) => JSON.parse(init.body)).map(body => (body.a ?? body.answers).first_name.value)).toEqual(["", ""]);
  expect(document.querySelector(".lg-runtime-notice")).toBeNull();
});

it.each(["press", "reload"] as const)("an answer rule opens the other funnel's screen, and Back leads to the question (%s)", async routed => {
  const { document, fetch, answers, state } = await openQuote(false, "skip", { checkpoint: true, routed });
  if (routed === "press") {
    const input = document.querySelector('[data-lg-field="first_name"]')!;
    input.value = "Ada";
    input.fire("input");
    document.querySelector("[data-lg-continue]")!.click();
  }
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/lg/ck"]);
  expect(state()).toMatchObject({ section_index: 3, back_stack: [0] });
  expect(answers()).toMatchObject({ first_name: "Ada" });
});

// Page order: start 0, sibling 1, middle 2 (the first funnel), summary 3 (only the target's).
it.each([[["middle", "sibling"], [2, 1], "Continue"], [["summary", "middle", "sibling"], [3, 2, 1], "Continue"], [["summary", "middle", "sibling"], [3, 2, 1], "Skip"], [["middle", "summary", "sibling"], [2, 3, 1], "Continue"], [["sibling"], [1], "Continue"]] as const)(
  "shared screens follow the target funnel's own order (%j, %j, %s)", async (target, shown, by) => {
    const { document, state, tap, fetch } = await openQuote(false, "skip", { checkpoint: true, routed: "press", target: [...target] });
    const on = by === "Skip" ? tap : () => document.querySelector("[data-lg-continue]")!.click();
    const input = document.querySelector('[data-lg-field="first_name"]')!;
    input.value = "Ada";
    input.fire("input");
    document.querySelector("[data-lg-continue]")!.click();
    await new Promise<void>(resolve => setImmediate(resolve));
    const seen = [state().section_index];
    for (let i = 1; i < shown.length; i++) { on(); seen.push(state().section_index); }
    expect(seen).toEqual(shown);
    expect(state().back_stack).toEqual([0, ...shown.slice(0, -1)]);
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/lg/ck"]);
    on();
    await new Promise<void>(resolve => setImmediate(resolve));
    expect(fetch.mock.calls.map(([url]) => url)).toContain("/lg/auction");
  });

it("a reload on a shared screen stays in the target funnel, at its place", async () => {
  const { state, fetch } = await openQuote(false, "skip", { checkpoint: true, routed: "reload", target: ["middle", "sibling"], mark: true });
  await new Promise<void>(resolve => setImmediate(resolve));
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/lg/ck"]);
  expect(state()).toMatchObject({ section_index: 1, back_stack: [0, 2] });
});

it("N11: the first report of a Skip carries no typed value, Continue keeps it", async () => {
  for (const action of ["skip", "go_to"] as const) {
    const { document, emit, tap, answers } = await openQuote(false, action);
    const input = document.querySelector('[data-lg-field="first_name"]')!;
    input.value = "Ada";
    input.fire("input");
    const reported: unknown[] = [];
    emit.mockImplementation((event: Event) => { if (event.type === "button_tapped") reported.push([answers().first_name, input.value]); });
    tap();
    expect(reported, action).toEqual([action === "skip" ? ["", ""] : ["Ada", "Ada"]]);
  }
});
