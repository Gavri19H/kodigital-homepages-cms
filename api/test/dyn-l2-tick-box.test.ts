import { runInNewContext } from "node:vm";
import { describe, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { isSafeLinkUrl, splitLinked } from "../src/public/leadgen/dynamic/l2/shared/linked-words";
import { L2_KEYS, type LinkedWords, type TickBox } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { dynOptionGroups } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { evaluateComponents } from "../src/public/leadgen/runtime/dependencies";
import { validateSection } from "../src/public/leadgen/runtime/validation";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const terms = { words: "Terms & conditions", url: "/terms" };
const privacy = { words: "Privacy Policy", popup: "Privacy_notice-1" };
const linkedWords: LinkedWords = { links: [terms, privacy] };
const agreementText = "I accept the Terms & conditions and Privacy Policy.";
const agreement = {
  type: "TwoButtonYesNo", question_id: "q_agreement", question_key: "agreement", internal_field: "field_agreement",
  answer_type: "boolean", props: { yesLabel: agreementText, noLabel: "I disagree", defaultValue: true },
} satisfies LeadgenComponentNode;
const textPart = {
  type: "TextBlock", question_id: "q_copy", props: { role: "body", text: "Read the Terms & conditions and Privacy Policy." },
} satisfies LeadgenComponentNode;

function withOptions(node: LeadgenComponentNode, dyn: Record<string, unknown>): LeadgenComponentNode {
  return { ...node, props: { ...node.props, dyn } };
}

ensureDynamicRegistered();
const tickGroup = dynOptionGroups().find(group => group.key === L2_KEYS.tickBox)!;
const linkGroup = dynOptionGroups().find(group => group.key === L2_KEYS.linkedWords)!;

describe("linked words", () => {
  it.each([
    ["https://terms.example/legal?a=1#policy", true],
    ["/terms/conditions?country=us", true],
    ["/", true],
    ["http://terms.example", false],
    ["javascript:alert(1)", false],
    ["//terms.example/path", false],
    ["/\\terms.example/path", false],
    ["#privacy", false],
    ["terms", false],
    ["", false],
  ] as const)("accepts only HTTPS and site paths (%j)", (url, accepted) => {
    expect(isSafeLinkUrl(url)).toBe(accepted);
  });

  it("returns links in reading order and leaves repeated words as plain text", () => {
    const text = agreementText + " Read the Privacy Policy again.";
    expect(splitLinked(text, [privacy, terms])).toEqual([
      { text: "I accept the " },
      { text: terms.words, link: { url: terms.url } },
      { text: " and " },
      { text: privacy.words, link: { popup: privacy.popup } },
      { text: ". Read the Privacy Policy again." },
    ]);
  });

  it("preserves the text verbatim when the words are missing", () => {
    const text = "<Terms> & privacy";
    expect(splitLinked(text, [terms, privacy])).toEqual([{ text }]);
  });

  it("skips a phrase whose first occurrence overlaps an earlier link", () => {
    const text = "Terms & conditions; conditions apply.";
    expect(splitLinked(text, [terms, { words: "conditions", popup: "details" }])).toEqual([
      { text: terms.words, link: { url: terms.url } }, { text: "; conditions apply." },
    ]);
  });
});

describe("tick-box save validation", () => {
  it.each([
    { must_tick: false }, { must_tick: true }, { must_tick: true, must_tick_text: "👍".repeat(120) },
  ] satisfies TickBox[])("accepts and projects %j", config => {
    expect(tickGroup.validate(config, agreement)).toEqual([]);
    expect(tickGroup.project(config, agreement)).toEqual(config);
  });

  it.each([
    ["a null group", null],
    ["an array", []],
    ["no must-tick choice", {}],
    ["a string flag", { must_tick: "false" }],
    ["a numeric flag", { must_tick: 0 }],
    ["a non-text message", { must_tick: true, must_tick_text: 1 }],
    ["a message over 120 characters", { must_tick: true, must_tick_text: "a".repeat(121) }],
  ] as const)("refuses %s", (_reason, config) => {
    expect(tickGroup.validate(config, agreement)).not.toHaveLength(0);
  });
});

describe("linked-words save validation", () => {
  const longWords = "📝".repeat(80);
  const tenLinks = Array.from({ length: 10 }, (_, i) => ({ words: String(i), url: "/legal" }));

  it("accepts the word, pop-up ID and link count limits", () => {
    const node = { ...textPart, props: { ...textPart.props, text: longWords + " 0123456789" } };
    for (const links of [[{ words: longWords, popup: "p".repeat(64) }], tenLinks]) {
      expect(linkGroup.validate({ links }, node)).toEqual([]);
      expect(linkGroup.project({ links }, node)).toEqual({ links });
    }
  });

  it.each([
    ["a missing collection", {}],
    ["a non-list collection", { links: {} }],
    ["an empty list", { links: [] }],
    ["more than ten links", { links: Array(11).fill(terms) }],
    ["a malformed link", { links: [null] }],
    ["missing words", { links: [{ url: "/terms" }] }],
    ["empty words", { links: [{ ...terms, words: "" }] }],
    ["non-string words", { links: [{ ...terms, words: 2 }] }],
    ["words over 80 characters", { links: [{ ...terms, words: "a".repeat(81) }] }],
    ["a missing destination", { links: [{ words: terms.words }] }],
    ["two destinations", { links: [{ ...terms, popup: "legal" }] }],
    ["a non-string URL", { links: [{ ...terms, url: 2 }] }],
    ["an unsafe URL", { links: [{ ...terms, url: "javascript:alert(1)" }] }],
    ["an empty URL", { links: [{ ...terms, url: "" }] }],
    ["a non-string pop-up", { links: [{ ...privacy, popup: 2 }] }],
    ["an empty pop-up", { links: [{ ...privacy, popup: "" }] }],
    ["a pop-up path", { links: [{ ...privacy, popup: "/privacy" }] }],
    ["a pop-up ID over 64 characters", { links: [{ ...privacy, popup: "p".repeat(65) }] }],
  ] as const)("refuses %s", (_reason, config) => {
    // Include the over-length phrase in the text so only its length makes it invalid.
    const node = { ...textPart, props: { ...textPart.props, text: textPart.props.text + "a".repeat(81) } };
    expect(linkGroup.validate(config, node)).not.toHaveLength(0);
  });

  it("uses the displayed text for each part and identifies the exact missing phrase", () => {
    const config = { links: [{ words: "Read policy", url: "/privacy" }] };
    const decoyText = { text: "Read policy", label: "Read policy", noLabel: "Read policy" };
    const node = withOptions({ ...agreement, props: { ...agreement.props, ...decoyText } }, { tick_box: { must_tick: false } });
    const copy = { ...textPart, props: { ...textPart.props, yesLabel: "Read policy" } };
    for (const part of [node, copy]) {
      expect(linkGroup.validate(config, part).map(issue => issue.message)).toEqual(['The words "Read policy" are not in the text.']);
    }
  });

  it("accepts the existing Yes label default", () => {
    const node = withOptions({ ...agreement, props: {} }, { tick_box: { must_tick: false } });
    expect(linkGroup.validate({ links: [{ words: "Yes", url: "/agreement" }] }, node)).toEqual([]);
  });

  it("explains why a yes/no question with linked words needs the tick box", () => {
    const node = withOptions(agreement, { linked_words: linkedWords });
    expect(validateSectionContent({ components: [node] }).errors.map(issue => issue.message)).toEqual([
      "Linked words on a yes/no question need the tick box.",
    ]);
  });
});

describe("saved section content and public projection", () => {
  it("round-trips both supported parts with their original text and the existing default answer", () => {
    const tickOptions = { tick_box: { must_tick: false }, linked_words: linkedWords };
    const textOptions = { linked_words: linkedWords };
    const saved = [withOptions(agreement, tickOptions), withOptions(textPart, textOptions)];
    const nodes = parseSectionComponents(JSON.stringify({ components: saved }));
    expect(validateSectionContent({ components: nodes }).errors).toEqual([]);
    const [question, copy] = projectSectionComponents(nodes);
    expect(question).toMatchObject({
      props: agreement.props, dyn: tickOptions, default_answer: { value: true, answer_source: "default_applied" },
    });
    expect(copy).toMatchObject({ props: textPart.props, dyn: textOptions });
    expect(question?.props).not.toHaveProperty("dyn");
    expect(copy?.props).not.toHaveProperty("dyn");
    expect(nodes).toEqual(saved);
  });

  it("keeps unauthored questions and text parts free of dynamic options", () => {
    for (const node of projectSectionComponents([agreement, textPart])) expect(node).not.toHaveProperty("dyn");
  });

  it("rejects the groups on unsupported component types at their stored option paths", () => {
    const components = [
      withOptions(textPart, { tick_box: { must_tick: true } }),
      withOptions({ type: "QuestionHeadline", question_id: "q_title", props: { text: agreementText } }, { linked_words: linkedWords }),
    ];
    expect(validateSectionContent({ components }).errors).toMatchObject([
      { path: "components[0].props.dyn.tick_box", code: "unknown_dynamic_option" },
      { path: "components[1].props.dyn.linked_words", code: "unknown_dynamic_option" },
    ]);
  });
});

interface VisitorRuntime {
  c(hook: string, ...args: unknown[]): unknown;
  actions: Record<string, (arg: unknown) => void>;
}

function visitorDocument(html: string) {
  const doc = miniDocument(html);
  class VisitorNode extends MiniNode {
    override get id() { return super.id; }
    override set id(value: string) { this.setAttribute("id", value); }
    get parentElement() { return this.parentNode; }
    get data() { return this.text; }
    splitText(offset: number) {
      const tail = new VisitorNode("#text", 3);
      tail.text = this.text.slice(offset);
      this.text = this.text.slice(0, offset);
      const parent = this.parentNode!;
      parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, tail);
      tail.parentNode = parent;
      return tail;
    }
    get dataset() { return { lgDyn: this.getAttribute("data-lg-dyn") }; }
    override contains(node: MiniNode | null): boolean {
      for (let current = node; current; current = current.parentNode) if (current === this) return true;
      return false;
    }
    append(...nodes: (MiniNode | string)[]) {
      for (const node of nodes) this.appendChild(typeof node === "string" ? doc.createTextNode(node) : node);
    }
    before(node: MiniNode) {
      const parent = this.parentNode!;
      node.parentNode?.removeChild(node);
      parent.childNodes.splice(parent.childNodes.indexOf(this), 0, node);
      node.parentNode = parent;
    }
    override replaceWith(...nodes: MiniNode[]) {
      for (const node of nodes) this.before(node);
      this.parentNode?.removeChild(this);
    }
  }
  for (const node of [doc.root, ...doc.root.all()]) Object.setPrototypeOf(node, VisitorNode.prototype);
  doc.createElement = tag => new VisitorNode(tag);
  Object.assign(doc, {
    createTreeWalker(root: MiniNode) {
      const textNodes: MiniNode[] = [];
      const visit = (node: MiniNode) => {
        if (node.nodeType === 3) textNodes.push(Object.setPrototypeOf(node, VisitorNode.prototype));
        else node.childNodes.forEach(visit);
      };
      visit(root);
      return { nextNode: () => textNodes.shift() ?? null };
    },
    createRange() {
      // The endpoints enclose whole children of the label or text container.
      let parent: MiniNode, start: number, end: number;
      return {
        setStartBefore(node: MiniNode) {
          parent = node.parentNode!;
          start = parent.childNodes.indexOf(node);
        },
        setEndAfter(node: MiniNode) {
          end = parent.childNodes.indexOf(node) + 1;
          if (end <= start) throw new Error("Range end must follow its start in the text container");
        },
        extractContents() {
          const fragment = doc.createDocumentFragment();
          for (const child of parent.childNodes.slice(start, end)) fragment.appendChild(child);
          return fragment;
        },
        insertNode(node: MiniNode) {
          parent.childNodes.splice(start, 0, node);
          node.parentNode = parent;
        },
      };
    },
  });
  return doc;
}

async function mountVisitor(tickOptions: TickBox, content = {
  yesLabel: agreementText, text: "{{v:name}}, read the Terms & conditions and Privacy Policy.",
  role: "reassurance", links: linkedWords,
}) {
  const name = {
    type: "FreeTextQuestion", question_id: "q_name", question_key: "name", internal_field: "field_name", answer_type: "string",
    required: true,
  } satisfies LeadgenComponentNode;
  const vars = { spans: { name: { var: "answer:name" } } };
  const saved = [
    withOptions({ ...agreement, props: { ...agreement.props, yesLabel: content.yesLabel } }, {
      tick_box: tickOptions, linked_words: content.links, ...(content.yesLabel.includes("{{v:") && { vars }),
    }),
    name,
    withOptions({ ...textPart, props: {
      role: content.role, text: content.text, ...(content.role === "reassurance" && { icon: "i" }),
    } }, { vars, linked_words: content.links }),
  ];
  expect(validateSectionContent({ components: saved }).errors).toEqual([]);
  const components = projectSectionComponents(saved);
  const section = { section_index: 0, section_public_id: "s0", components };
  const html = renderSectionComponents(saved, getFunnelDesign("default"), {
    headline_text: "", subheadline_text: null, continue_placement: "below_unit",
  });
  const document = visitorDocument(`<html><head></head><body><section data-lg-section data-lg-index="0">${html}</section></body></html>`);
  document.readyState = "loading";
  const screen = document.querySelector("[data-lg-section]")!;
  const next = screen.querySelector("[data-lg-continue]")!;
  const error = screen.querySelector('[data-lg-error-for="field_agreement"]')!;
  const copy = screen.querySelector('[data-question-id="q_copy"]')!;
  const icon = copy.querySelector(".lg-badge-icon")!;
  const answers: Record<string, unknown> = { field_name: "Rowan", field_agreement: components[0]!.default_answer!.value };
  const image = [LG_DYN_ENGINE_JS, LG_DYN_PACKS.l1!.js, LG_DYN_PACKS.l2!.js, "window.__LG_DYN__"].join("\n");
  const window = new EventTarget();
  const runtime = runInNewContext(image, {
    window, CustomEvent, document, CSS: { escape: String }, Element: MiniNode, HTMLElement: MiniNode, Node: { TEXT_NODE: 3 },
    NodeFilter: { SHOW_TEXT: 4 }, URL,
    console: { warn: (_lane: string, _hook: string, error: unknown) => { throw error; } },
  }) as VisitorRuntime;
  const popup = vi.fn();
  runtime.actions[ACTION_OPEN_POPUP] = popup;
  const record = vi.fn((value: string) => {
    answers.field_agreement = value;
    runtime.c("answer", "agreement", value);
  });
  const buttons = screen.querySelectorAll("button[data-lg-choice]");
  for (const button of buttons) button.addEventListener("click", () => record(button.getAttribute("data-lg-choice")!));
  runtime.c("boot", { config: { sections: [section] }, current: () => 0, sectionEl: () => screen, answers: () => answers });
  await Promise.resolve();
  const checkbox = screen.querySelector("label input[type=checkbox][data-l2-tick]")!;
  const beforeNext = () => runtime.c("beforeNext", 0);
  const enter = () => runtime.c("screenEnter", 0, section, screen);
  const waitTokens = () => (next.getAttribute("data-l2-wait") ?? "").split(/\s+/).filter(Boolean);
  return { runtime, window, screen, components, checkbox, record, popup, buttons, answers, beforeNext, enter, next, error, icon, copy, waitTokens };
}

describe("visitor tick box and links in the built packs", () => {
  it("uses the existing button click path and gates Continue for both stored yes/no representations", async () => {
    const page = await mountVisitor({ must_tick: true, must_tick_text: "Please accept the Terms." });
    const { checkbox, answers, buttons, record, waitTokens, next, error, beforeNext } = page;
    expect(buttons.map(button => button.style.display)).toEqual(["none", "none"]);
    expect(checkbox.closest("label")?.textContent).toBe(agreementText);
    expect(checkbox.closest("label")?.classList.contains("l2-tick-label")).toBe(true);
    expect(error.classList.contains("l2-tick-error")).toBe(true);
    expect(checkbox.checked).toBe(true);
    expect(record).not.toHaveBeenCalled();
    expect(beforeNext()).toBeUndefined();

    next.setAttribute("data-l2-wait", "secret");
    next.setAttribute("aria-disabled", "true");
    checkbox.checked = false;
    checkbox.fire("change");
    await Promise.resolve();
    expect(record.mock.calls).toEqual([["false"]]);
    expect(answers.field_agreement).toBe("false");
    expect(checkbox.checked).toBe(false);
    expect(waitTokens().sort()).toEqual(["secret", "tick"]);
    expect(beforeNext()).toBe(false);
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe("Please accept the Terms.");

    checkbox.checked = true;
    checkbox.fire("change");
    await Promise.resolve();
    expect(record.mock.calls).toEqual([["false"], ["true"]]);
    expect(answers.field_agreement).toBe("true");
    expect(checkbox.checked).toBe(true);
    expect(beforeNext()).toBeUndefined();
    expect(error.hidden).toBe(true);
    expect(error.textContent).toBe("");
    expect(waitTokens()).toEqual(["secret"]);
    expect(next.getAttribute("aria-disabled")).toBe("true");

    answers.field_agreement = false;
    page.enter();
    await Promise.resolve();
    expect(checkbox.checked).toBe(false);
    expect(beforeNext()).toBe(false);
  });

  it("uses the default error for a required box and allows an optional unticked answer", async () => {
    for (const must_tick of [true, false]) {
      const { checkbox, beforeNext, waitTokens, error } = await mountVisitor({ must_tick });
      checkbox.checked = false;
      checkbox.fire("change");
      await Promise.resolve();
      expect(beforeNext()).toBe(must_tick ? false : undefined);
      expect(waitTokens()).toEqual(must_tick ? ["tick"] : []);
      expect(error.textContent).toBe(must_tick ? "Please tick the box to continue." : "");
      checkbox.closest("[data-question-id]")!.hidden = true;
      expect(beforeNext()).toBeUndefined();
    }
  });

  it("shows the tick error on Continue even when a native required field fails before the navigation hook", async () => {
    const message = "Please accept the Terms.";
    const { runtime, screen, components, answers, next, checkbox, error } = await mountVisitor({ must_tick: true, must_tick_text: message });
    delete answers.field_name;
    checkbox.checked = false;
    checkbox.fire("change");
    await Promise.resolve();
    expect(error.hidden).toBe(true);

    const hooks = vi.spyOn(runtime, "c");
    const nameError = screen.querySelector('[data-lg-error-for="field_name"]')!;
    screen.addEventListener("click", () => {
      // sectionPassesAt clears the section's earlier feedback and reports the
      // native failures. handleContinue calls beforeNext only if they all pass.
      for (const slot of screen.querySelectorAll("[data-lg-error-for]")) {
        slot.textContent = "";
        slot.hidden = true;
      }
      checkbox.removeAttribute("aria-invalid");
      const visibility = evaluateComponents(components, answers).components;
      const failures = validateSection(components, answers, visibility);
      for (const failure of failures) {
        const slot = screen.querySelector(`[data-lg-error-for="${failure.internal_field}"]`)!;
        slot.textContent = failure.message;
        slot.hidden = false;
      }
      if (!failures.length) runtime.c("beforeNext", 0);
    });

    next.click();
    await Promise.resolve();
    expect(hooks.mock.calls.map(([hook]) => hook)).not.toContain("beforeNext");
    expect(nameError.hidden).toBe(false);
    expect(nameError.textContent).toBe("This field is required.");
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe(message);
    expect(checkbox.getAttribute("aria-invalid")).toBe("true");
  });

  it("restores links after a variable changes while retaining the badge markup and a single link per phrase", async () => {
    const { runtime, checkbox, answers, copy, icon, popup, record, enter } = await mountVisitor({ must_tick: false });
    for (const part of [checkbox.closest("label")!, copy]) {
      const link = part.querySelector("a[data-l2-link]")!;
      const button = part.querySelector("button[data-l2-link]")!;
      expect([link.textContent, link.getAttribute("href"), link.getAttribute("target"), link.getAttribute("rel")])
        .toEqual([terms.words, terms.url, "_blank", "noopener"]);
      expect(link.click().defaultPrevented).toBe(false);
      expect([button.textContent, button.getAttribute("type")]).toEqual([privacy.words, "button"]);
      button.click();
    }
    expect(popup.mock.calls).toEqual(Array(2).fill([{ section: privacy.popup, via: "link" }]));
    expect(record).not.toHaveBeenCalled();
    expect(checkbox.checked).toBe(true);
    const body = copy.querySelector(".lg-badge-text")!;
    expect(body.textContent).toBe("Rowan, read the Terms & conditions and Privacy Policy.");

    answers.field_name = "Dana";
    runtime.c("answer", "name", "Dana");
    await Promise.resolve();
    enter();
    await Promise.resolve();
    expect(copy.querySelector(".lg-badge-icon")).toBe(icon);
    expect(copy.querySelector(".lg-badge-text")).toBe(body);
    expect(body.textContent).toBe("Dana, read the Terms & conditions and Privacy Policy.");
    expect(body.querySelectorAll("[data-l2-link]").map(link => link.textContent)).toEqual([terms.words, privacy.words]);
  });

  it("keeps a picked variable inside the linked phrase in both a tick label and plain text", async () => {
    const phrase = "Read {{v:name}}'s terms";
    const { checkbox, copy, answers, runtime } = await mountVisitor({ must_tick: false }, {
      yesLabel: `I agree. ${phrase}.`, text: `${phrase} before continuing.`,
      role: "body", links: { links: [{ words: phrase, url: "/personal-terms" }] },
    });
    const expectPhrase = (name: string) => {
      for (const part of [checkbox.closest("label")!, copy]) {
        expect(part.querySelectorAll("a[data-l2-link]").map(link => [link.textContent, link.getAttribute("href")]))
          .toEqual([[`Read ${name}'s terms`, "/personal-terms"]]);
      }
      expect(copy.querySelector("a[data-l2-link] [data-lg-var]")?.textContent).toBe(name);
      expect(copy.textContent).toBe(`Read ${name}'s terms before continuing.`);
    };
    expectPhrase("Rowan");
    for (const name of ["Dana", "Dana {{v:example}}"]) {
      answers.field_name = name;
      runtime.c("answer", "name", name);
      await Promise.resolve();
      expectPhrase(name);
    }
  });

  it("keeps the original variable spans at both edges of a pop-up link on each render", async () => {
    const words = "{{v:name}} and {{v:name}}";
    const text = `Contact ${words} for help.`;
    const { checkbox, copy, enter, answers, runtime, window } = await mountVisitor({ must_tick: false }, {
      yesLabel: text, text, role: "body", links: { links: [{ words, popup: "help" }] },
    });
    const expectRendered = async (name: string) => {
      // L1 has refilled the text. Capture its nodes before L2 wraps the phrase.
      const variables = copy.querySelectorAll("[data-lg-var]");
      expect(variables).toHaveLength(2);
      await Promise.resolve();
      for (const part of [checkbox.closest("label")!, copy]) {
        const links = part.querySelectorAll("[data-l2-link]");
        expect(links.map(link => [link.tagName, link.getAttribute("data-l2-link"), link.textContent]))
          .toEqual([["BUTTON", "help", `${name} and ${name}`]]);
        expect(part.textContent).toBe(`Contact ${name} and ${name} for help.`);
      }
      const linked = copy.querySelectorAll("button[data-l2-link] [data-lg-var]");
      expect(linked).toHaveLength(2);
      variables.forEach((variable, index) => expect(linked[index]).toBe(variable));
    };

    const caption = checkbox.closest("label")!;
    const originalButton = caption.querySelector("button[data-l2-link]");
    enter();
    await expectRendered("Rowan");
    expect(caption.querySelector("button[data-l2-link]")).toBe(originalButton);
    answers.field_name = "Dana";
    runtime.c("answer", "name", "Dana");
    await expectRendered("Dana");
    window.dispatchEvent(new CustomEvent(EVENT_DYN_VARS, { detail: { ids: [] } }));
    await expectRendered("Dana");
  });
});
