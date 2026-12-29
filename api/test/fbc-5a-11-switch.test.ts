import { webcrypto } from "node:crypto";
import { setImmediate as tick } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { buildDynamicRuntime } from "../scripts/build-leadgen-runtime";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { buildPublicConfig, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import * as l2 from "../src/public/leadgen/dynamic/l2";
import { __resetDynamicRegistryForTests, dynOptionGroups, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { ACTION_OPEN_POPUP } from "../src/public/leadgen/dynamic/shared/actions";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { makeResolved } from "./helpers/leadgen-analytics-harness";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const caption = "I accept the terms";
const message = "Accept the terms before continuing.";
const field = "terms_ok";
type Link = { url: string } | { popup: string };

function consent(tickBox: Record<string, unknown>, link?: Link): LeadgenComponentNode {
  return {
    type: "TwoButtonYesNo", question_id: "q_consent", question_key: "consent", internal_field: field, answer_type: "boolean",
    props: { yesLabel: caption, noLabel: "No", dyn: {
      tick_box: tickBox, ...(link && { linked_words: { links: [{ words: caption, ...link }] } }),
    } },
  };
}

let assets: Awaited<ReturnType<typeof buildDynamicRuntime>>;
beforeAll(async () => {
  registerDynamicLanes([l2]);
  assets = await buildDynamicRuntime();
});
afterAll(__resetDynamicRegistryForTests);

const tickGroup = () => dynOptionGroups().find(group => group.key === "tick_box")!;

it.each([
  { must_tick: false }, { must_tick: true, must_tick_text: "" },
  { must_tick: false, look: "switch" }, { must_tick: true, must_tick_text: message, look: "switch" },
])("validates and projects exactly the authored tick box %j", settings => {
  const node = consent(settings);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(tickGroup().validate(settings, node)).toEqual([]);
  expect(JSON.stringify(tickGroup().project(settings, node))).toBe(JSON.stringify(settings));
  expect(JSON.stringify(projectSectionComponents([node])[0]!.dyn)).toBe(JSON.stringify({ tick_box: settings }));
});

it.each([
  [{ look: "switch" }, "must_tick"],
  [{ must_tick: true, look: "buttons" }, "look"],
  [{ must_tick: false, look: null }, "look"],
] as const)("rejects %j at its stored field", (settings, path) => {
  const node = consent(settings);
  const issues = tickGroup().validate(settings, node);
  expect(issues).toEqual([{ code: "invalid_tick_box", path, message: expect.stringMatching(/\S/) }]);
  expect(validateSectionContent({ components: [node] }).errors).toEqual([
    { ...issues[0], path: `components[0].props.dyn.tick_box.${path}` },
  ]);
  expect(tickGroup().project(settings, node)).toBeUndefined();
});

function visitorDocument(html: string) {
  const doc = miniDocument(html);
  class VisitorNode extends MiniNode {
    override get id() { return super.id; }
    override set id(value: string) { this.setAttribute("id", value); }
    get parentElement() { return this.parentNode; }
    get data() { return this.text; }
    get dataset() { return { lgDyn: this.getAttribute("data-lg-dyn") }; }
    override contains(child: MiniNode | null): boolean {
      for (let node = child; node; node = node.parentNode) if (node === this) return true;
      return false;
    }
    append(...children: MiniNode[]) { children.forEach(child => this.appendChild(child)); }
    before(child: MiniNode) {
      const parent = this.parentNode!;
      parent.childNodes.splice(parent.childNodes.indexOf(this), 0, child);
      child.parentNode = parent;
    }
  }
  for (const node of [doc.root, ...doc.root.all()]) Object.setPrototypeOf(node, VisitorNode.prototype);
  doc.createElement = tag => new VisitorNode(tag);
  doc.readyState = "loading";
  // Each linked-words fixture selects the full consent caption as one text range.
  return Object.assign(doc, {
    createTreeWalker(root: MiniNode) {
      const texts = [root, ...root.all()].flatMap(el => el.childNodes.filter(child => child.nodeType === 3));
      texts.forEach(node => Object.setPrototypeOf(node, VisitorNode.prototype));
      return { nextNode: () => texts.shift() ?? null };
    },
    createRange() {
      let start: MiniNode, parent: MiniNode, offset: number;
      return {
        setStartBefore(node: MiniNode) {
          start = node;
          parent = node.parentNode!;
          offset = parent.childNodes.indexOf(node);
        },
        setEndAfter(node: MiniNode) { expect(node).toBe(start); },
        extractContents() {
          const fragment = doc.createDocumentFragment();
          fragment.appendChild(start);
          return fragment;
        },
        insertNode(node: MiniNode) {
          parent.childNodes.splice(offset, 0, node);
          node.parentNode = parent;
        },
      };
    },
  });
}

async function visit(node: LeadgenComponentNode) {
  const resolved = makeResolved([{ public_id: "s_consent", content_version: 1 }, { public_id: "s_next", content_version: 1 }]);
  resolved.quote.public_id = "lgq_01JF100000000000000000000Q";
  resolved.funnel.public_id = "lgf_01JF100000000000000000000F";
  resolved.variant.public_id = "lgn_01JF100000000000000000000V";
  const screens: LeadgenComponentNode[][] = [
    [node, { type: "ContinueButton", question_id: "q_next", props: { label: "Continue" } }],
    [{ type: "TextBlock", question_id: "q_done", props: { role: "body", text: "Done" } }],
  ];
  screens.forEach((components, i) => Object.assign(resolved.sections[i]!.section, {
    content_json: JSON.stringify({ components }), continue_mode: "button",
  }));
  const design = getFunnelDesign();
  const config = buildPublicConfig(resolved, design);
  const html = renderVariantSectionsHtml(resolved.sections, design, null);
  const document = visitorDocument(`<html><head></head><body><main id="lg-funnel-root" data-lg-preview="1">${html}</main>
    <script type="application/json" id="lg-config">${JSON.stringify(config)}</script></body></html>`);
  const location = new URL("https://example.test/lg/consent");
  const window = Object.assign(new EventTarget(), {
    location, crypto: webcrypto, history: { replaceState() {}, pushState() {} },
  });
  const warn = vi.fn();
  runInNewContext([assets.engine.js, assets.packs.l2!.js].join("\n"), {
    window, document, location, crypto: webcrypto, URL, URLSearchParams, TextEncoder, Event, CustomEvent,
    Element: MiniNode, HTMLElement: MiniNode, HTMLInputElement: MiniNode, NodeFilter: { SHOW_TEXT: 4 }, CSS: { escape: String },
    navigator: { userAgent: "test", language: "en" }, console: { ...console, warn }, queueMicrotask,
    addEventListener: window.addEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    performance: { now: () => 0 }, setTimeout: vi.fn(), clearTimeout: vi.fn(), requestAnimationFrame: () => 0,
    getComputedStyle: () => ({ direction: "ltr", getPropertyValue: () => "" }),
  });
  document.root.fire("DOMContentLoaded");
  await tick();
  expect(warn.mock.calls).toEqual([]);
  expect(document.getElementById("lg-funnel-root")!.getAttribute("data-lg-ready")).toBe("1");
  const visitor = window as typeof window & {
    __LG_ENGINE__: { getAnswers(): Record<string, unknown> };
    __LG_DYN__: { actions: Record<string, (arg: unknown) => void> };
  };
  const screen = document.querySelector('[data-lg-index="0"]')!;
  const input = screen.querySelector("input[type=checkbox][data-l2-tick]")!;
  const next = screen.querySelector("[data-lg-continue]")!;
  const error = screen.querySelector(`[data-lg-error-for="${field}"]`)!;
  return { document, screen, input, next, error, visitor, answer: () => visitor.__LG_ENGINE__.getAnswers()[field] };
}

it("keeps the native tick box markup and stylesheet when the look is absent", async () => {
  const { document, input } = await visit(consent({ must_tick: false }));
  const label = input.closest("label")!;
  expect(label.className).toBe("l2-tick-label");
  expect(label.hasAttribute("data-l2-switch")).toBe(false);
  expect(label.innerHTML).toBe(`<input type="checkbox" data-l2-tick=""><span>${caption}</span>`);
  expect(document.head!.textContent).toContain("accent-color:currentColor");
  expect(document.head!.textContent).not.toContain("[data-l2-switch]");
});

it("records both switch positions through the hidden buttons and holds Continue until consent", async () => {
  const { document, screen, input, next, error, answer } = await visit(consent({ must_tick: true, must_tick_text: message, look: "switch" }));
  expect(input.closest("label[data-l2-switch]")?.textContent).toBe(caption);
  expect(input.getAttribute("role")).toBe("switch");
  expect(input.getAttribute("aria-checked")).toBe("false");
  expect(input.checked).toBe(false);
  expect(input.fire("keydown", { key: " " }).defaultPrevented).toBe(false);
  expect(answer()).toBeUndefined();
  const styles = document.head!.textContent;
  expect(styles).toMatch(/\[data-l2-switch\][^{]*\{[^}]*appearance:\s*none/);
  expect(styles).toMatch(/\[data-l2-switch\][^{]*:checked\s*\{[^}]*var\(--lg-dyn-role-brand_primary,var\(--lg-primary\)\)/);
  expect(styles).toMatch(/\[data-l2-switch\][^{]*:checked::(?:before|after)\s*\{[^}]*(?:transform|margin-inline-start|inset-inline-start):/);
  expect(styles).toMatch(/\[data-l2-switch\][^{]*:focus-visible\s*\{[^}]*outline:\s*[1-9]/);

  const clicks: string[] = [];
  const buttons = screen.querySelectorAll("button[data-lg-choice]");
  expect(buttons.map(button => button.style.display)).toEqual(["none", "none"]);
  buttons.forEach(button => button.addEventListener("click", () => clicks.push(button.getAttribute("data-lg-choice")!)));
  const toggle = (on: boolean) => {
    input.checked = on;
    input.fire("change");
    expect(input.getAttribute("aria-checked")).toBe(String(on));
    expect(answer()).toBe(String(on));
  };
  const expectHeld = () => {
    expect(next.getAttribute("aria-disabled")).toBe("true");
    next.click();
    expect(screen.hidden).toBe(false);
    expect(input.getAttribute("aria-invalid")).toBe("true");
    expect(error.hidden).toBe(false);
    expect(error.textContent).toBe(message);
  };
  expectHeld();
  toggle(true);
  expect(next.hasAttribute("aria-disabled")).toBe(false);
  expect(input.hasAttribute("aria-invalid")).toBe(false);
  expect(error.hidden).toBe(true);
  expect(error.textContent).toBe("");
  toggle(false);
  expectHeld();
  expect(clicks).toEqual(["true", "false"]);
  toggle(true);
  next.click();
  expect(document.querySelector('[data-lg-index="1"]')!.hidden).toBe(false);
});

it("reflects a saved true default and lets an optional switch continue when off", async () => {
  const node = consent({ must_tick: false, look: "switch" });
  const { document, input, next, answer } = await visit({ ...node, props: { ...node.props, defaultValue: true } });
  expect(answer()).toBe(true);
  expect(input.checked).toBe(true);
  expect(input.getAttribute("aria-checked")).toBe("true");
  input.checked = false;
  input.fire("change");
  expect(answer()).toBe("false");
  expect(input.getAttribute("aria-checked")).toBe("false");
  next.click();
  expect(document.querySelector('[data-lg-index="1"]')!.hidden).toBe(false);
});

it.each([{ url: "/terms" }, { popup: "consent_terms" }] as const)("keeps a linked switch caption interactive for %j", async link => {
  const { input, visitor, answer } = await visit(consent({ must_tick: false, look: "switch" }, link));
  const action = input.closest("label[data-l2-switch]")?.querySelector("[data-l2-link]");
  expect(action?.textContent).toBe(caption);
  if ("url" in link) {
    expect(action!.tagName).toBe("A");
    expect(action!.getAttribute("href")).toBe(link.url);
    expect(action!.click().defaultPrevented).toBe(false);
  } else {
    const open = vi.fn();
    visitor.__LG_DYN__.actions[ACTION_OPEN_POPUP] = open;
    action!.click();
    expect(open.mock.calls).toEqual([[{ section: link.popup, via: "link" }]]);
  }
  expect(input.checked).toBe(false);
  expect(answer()).toBeUndefined();
});
