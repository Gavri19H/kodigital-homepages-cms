import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import { showAsGroup } from "../src/admin/leadgen/dynamic/l7/show-as";
import { entryForNode } from "../src/admin/leadgen/inspector/engine";
import { popupQuestionOf } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderComponent } from "../src/public/leadgen/components/presets";
import { COMPONENT_CATALOG, type ComponentType } from "../src/public/leadgen/components/registry";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { LG_TRACK_URL } from "../src/public/leadgen/runtime/events";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const headline = { type: "QuestionHeadline", question_id: "q_headline", bind: "section_headline" } satisfies LeadgenComponentNode;

function choiceQuestion(id: "screen" | "ask") {
  return {
    type: "ButtonAnswerGroup", question_id: "q_" + id, question_key: id,
    internal_field: id === "ask" ? "hard_to_stick" : "likes_exercise", answer_type: "enum", required: true,
    props: { label: id === "ask" ? "Is it hard to stick to a routine?" : "Do you like exercise?" },
    choices: [{ label: "Yes", value: "yes", analytics_id: "yes" }, { label: "No", value: "no", analytics_id: "no" }],
  } satisfies LeadgenComponentNode;
}

it("finds the first question in a pop-up's nested content and resolves its ordinary Studio entry", () => {
  const first = choiceQuestion("ask");
  const section = {
    display_mode: "popup", headline_text: first.props.label,
    content: { components: [
      headline,
      { type: "Stack", question_id: "layout", children: [
        { type: "QuestionGrid", question_id: "grid", children: [first] },
      ] },
      { type: "FreeTextQuestion", question_id: "q_later", internal_field: "comments" },
    ] } satisfies LeadgenSectionContent,
  };
  const before = JSON.stringify(section);
  expect(validateSectionContent(section.content).errors).toEqual([]);
  expect(popupQuestionOf(section.content)).toEqual({ qid: "q_ask", type: "ButtonAnswerGroup" });
  expect(entryForNode(first)).toBe("part-choice");
  expect(JSON.stringify(section)).toBe(before);
});

it("returns null for a pop-up with a bound headline and no question", () => {
  const section = { display_mode: "popup", headline_text: "Keep going", content: { components: [headline] } };
  expect(validateSectionContent(section.content).errors).toEqual([]);
  expect(popupQuestionOf(section.content)).toBeNull();
});

type SectionState = { headline_text: string; content: LeadgenSectionContent; display_mode?: string };
type ShowAsHandlers = {
  populate(state: SectionState, root: MiniNode): void;
  collect(state: SectionState, root: MiniNode): void;
};

function openShowAs(section: SectionState) {
  const { root } = miniDocument(showAsGroup.html());
  const register = vi.fn<(key: string, group: ShowAsHandlers) => void>();
  runInNewContext(showAsGroup.script, {
    window: { __LG_STUDIO_DYN__: { group: register } },
    isQuestionType: (type: ComponentType) => COMPONENT_CATALOG[type]?.category === "question",
  });
  const [, group] = register.mock.calls[0]!;
  group.populate(section, root);
  return {
    screen: root.querySelector("#lg-l7-show-as-screen")!,
    popup: root.querySelector("#lg-l7-show-as-popup")!,
    collect: () => group.collect(section, root),
  };
}

it.each([undefined, "screen", "popup"])("preserves an untouched section byte-for-byte with display_mode %s", mode => {
  const set = vi.fn(Reflect.set);
  const section = new Proxy<SectionState>({
    headline_text: "Exercise", content: { components: [headline] }, ...(mode && { display_mode: mode }),
  }, { set });
  const before = JSON.stringify(section);
  const editor = openShowAs(section);
  expect([editor.screen.checked, editor.popup.checked]).toEqual([mode !== "popup", mode === "popup"]);
  editor.collect();
  expect(JSON.stringify(section)).toBe(before);
  expect(set).not.toHaveBeenCalled();
});

it("writes only the mode when the operator switches from Screen to Pop-up and back", () => {
  const section = { headline_text: "Exercise", content: { components: [headline, choiceQuestion("ask")] } };
  const before = structuredClone(section);
  const editor = openShowAs(section);
  editor.screen.checked = false;
  editor.popup.checked = true;
  editor.collect();
  expect(section).toEqual({ ...before, display_mode: "popup" });
  editor.screen.checked = true;
  editor.popup.checked = false;
  editor.collect();
  expect(section).toEqual({ ...before, display_mode: "screen" });
});

it("records the pop-up choice and answer_click, closes the dialog, and saves and submits both answers", async () => {
  vi.useFakeTimers();
  const sections = (["screen", "ask"] as const).map((id, index) => {
    const question = choiceQuestion(id);
    const content = { components: [question] };
    expect(validateSectionContent(content).errors).toEqual([]);
    return { section_public_id: id, section_index: index, headline: question.props.label, continue_mode: "button",
      section_mapping_version: 1, answer_mapping_version: "1", address_validation_enabled: false,
      ...(index === 1 && { display_mode: "popup" }), ...content };
  });
  const design = getFunnelDesign("default");
  const markup = sections.map(section => `<section data-lg-section data-lg-index="${section.section_index}"
    data-lg-section-id="${section.section_public_id}">${renderComponent(section.components[0]!, design)}
    <button data-lg-continue>Continue</button></section>`).join("");
  const doc = Object.assign(miniDocument(`<html><head></head><body><main id="lg-funnel-root">${markup}</main></body></html>`), {
    readyState: "loading", createComment: () => new MiniNode("#comment", 8),
  });
  const root = doc.getElementById("lg-funnel-root")!;
  // The real pop-up moves the section into its dialog, then back to its placeholder.
  Object.assign(root, {
    contains: (node: MiniNode) => root.all().includes(node),
    replaceChild(child: MiniNode, old: MiniNode) {
      const index = root.childNodes.indexOf(old);
      if (index < 0) throw new Error("Missing pop-up placeholder or section");
      child.parentNode?.removeChild(child);
      root.childNodes[index] = child;
      child.parentNode = root;
      old.parentNode = null;
    },
  });
  for (const node of root.all()) Object.assign(node, { dataset: {}, localName: node.tagName.toLowerCase() });
  const storage = new Map<string, string>();
  const page = Object.assign(new EventTarget(), {
    sessionStorage: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      get length() { return storage.size; },
    },
    matchMedia: () => ({ matches: true }), setTimeout, clearTimeout,
    __LG_ATTEMPT_P__: { vid: "variant", p: Promise.resolve({ funnel_attempt_id: "test", signed_config_token: "test" }) },
  });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("Element", MiniNode);
  vi.stubGlobal("HTMLElement", MiniNode);
  vi.stubGlobal("CSS", { escape: String });
  vi.stubGlobal("getComputedStyle", () => ({
    getPropertyValue: (name: string) => name === "--lg-dyn-popups-close-button" ? "none" : "",
  }));
  vi.stubGlobal("location", new URL("https://example.test/lg/exercise"));
  vi.stubGlobal("navigator", { language: "en" });
  vi.stubGlobal("addEventListener", page.addEventListener.bind(page));
  vi.stubGlobal("dispatchEvent", page.dispatchEvent.bind(page));
  vi.stubGlobal("__LG_DYN__", true);
  const posts = vi.fn(async (url: string, init: { body: string }) => {
    if (url === "/lg/auction") return Response.json({ unfilled: true });
    if (url === LG_TRACK_URL) return new Response(null, { status: 204 });
    throw new Error("Unexpected request " + url);
  });
  vi.stubGlobal("fetch", posts);
  // Load the browser sources under Node, as in dyn-l7-popup.test.ts.
  const registryPath = "../src/public/leadgen/dynamic/client/registry";
  const enginePath = "../src/public/leadgen/runtime/engine";
  const packPath = "../src/public/leadgen/dynamic/l7/client/pack";
  await import(/* @vite-ignore */ registryPath);
  const { LgEngine } = await import(/* @vite-ignore */ enginePath);
  await import(/* @vite-ignore */ packPath);
  const engine = new LgEngine(root, { quote_id: "quote", funnel_id: "funnel", funnel_variant_id: "variant",
    section_order_hash: "order", content_version: 1, sections }, false);
  await engine.init();
  const visitor = page as typeof page & {
    __LG_DYN__: { actions: Record<string, (args: { section: string }) => void> };
    __LG_ENGINE__: { getAnswers(): Record<string, unknown> };
  };
  const screen = root.querySelector('[data-lg-section-id="screen"]')!;
  screen.querySelector('[data-lg-choice="yes"]')!.click();
  visitor.__LG_DYN__.actions[ACTION_OPEN_POPUP]!({ section: "ask" });
  const dialog = root.querySelector("[data-lg-dyn-popup-open]")!;
  dialog.querySelector('[data-lg-choice="no"]')!.click();
  expect(visitor.__LG_ENGINE__.getAnswers()).toEqual({ likes_exercise: "yes", hard_to_stick: "no" });
  expect(Boolean(root.querySelector("[data-lg-dyn-popup-open]"))).toBe(false);

  const saved = JSON.parse(storage.get("lg:test")!).answers;
  screen.querySelector("[data-lg-continue]")!.click();
  page.dispatchEvent(new Event("pagehide"));
  const submitted = JSON.parse(posts.mock.calls.find(([url]) => url === "/lg/auction")![1].body).answers;
  const events = posts.mock.calls.filter(([url]) => url === LG_TRACK_URL).flatMap(([, init]) => JSON.parse(init.body).events);
  expect(events).toContainEqual(expect.objectContaining({
    event_type: "answer_click", internal_field: "hard_to_stick", section_id: "ask", answer_value_normalized: "no",
  }));
  const expectedAnswers = { likes_exercise: { value: "yes" }, hard_to_stick: { value: "no" } };
  expect(saved).toMatchObject(expectedAnswers);
  expect(submitted).toMatchObject(expectedAnswers);
});
