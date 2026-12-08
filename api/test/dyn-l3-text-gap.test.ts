// Gap-fix task D: Text part highlight (row 8), count-up "one after another"
// (row 10) and "Shorten long text with More / Less" (row 14).
import { runInNewContext } from "node:vm";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import * as core from "../src/public/leadgen/dynamic/l3/client/count-up-core";
import { renderComponent } from "../src/public/leadgen/components/presets";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

beforeAll(ensureDynamicRegistered);
afterEach(() => vi.unstubAllGlobals());

type CountText = { original: string; tokens: core.NumberToken[] };
const inTurn = (core as unknown as {
  countUpInTurn?: (texts: CountText[], from: number, progress: number) => string[];
}).countUpInTurn;

function turn(copy: string[], from: number, progress: number): string {
  expect(typeof inTurn).toBe("function");
  const texts = copy.map(original => ({ original, tokens: core.parseNumberTokens(original) }));
  return inTurn!(texts, from, progress).join("|");
}

describe("count-up: numbers count one after another (row 10)", () => {
  it("counts 0 to 150, then shows the dash and counts 150 to 300 (live screen 06)", () => {
    // Eased distance over the whole chain: 300 steps in total.
    expect(turn(["150–300"], 0, 0)).toBe("0");
    expect(turn(["150–300"], 0, 0.1)).toBe("57");
    expect(turn(["150–300"], 0, 0.29)).toBe("149");
    expect(turn(["150–300"], 0, 0.3)).toBe("150–153");
    expect(turn(["150–300"], 0, 0.5)).toBe("150–225");
    expect(turn(["150–300"], 0, 0.999)).toBe("150–300");
    expect(turn(["150–300"], 0, 1)).toBe("150–300");
  });

  it("keeps text before the first number, shows text between numbers with the next number and text after the last with its turn", () => {
    const copy = ["Burn ", "150", " to ", "300 kcal", " daily"];
    expect(turn(copy, 0, 0)).toBe("Burn |0|||");
    expect(turn(copy, 0, 0.5)).toBe("Burn |150| to |225 kcal| daily");
    expect(turn(copy, 0, 1)).toBe(copy.join("|"));
  });

  it("starts each number from the one before, in either direction, and skips a number equal to the one before", () => {
    expect(turn(["10, 4, 4, 8"], 0, 0.5)).toBe("10, 5");
    expect(turn(["10, 4, 4, 8"], 0, 0.75)).toBe("10, 4, 4, 7");
    expect(turn(["2.73×"], 1, 0.5)).toBe("2.30×");
    expect(turn(["no numbers"], 0, 0.5)).toBe("no numbers");
    expect(turn(["5 and 5"], 5, 0.5)).toBe("5 and 5");
  });

  it("leaves the existing all-at-once count unchanged", () => {
    const text = "150–300 fewer calories";
    expect(core.countUpText(text, core.parseNumberTokens(text), 0, 0.5)).toBe("113–225 fewer calories");
  });
});

// --- Studio inspector groups ------------------------------------------------------

type StudioNode = { props?: { text?: string; dyn?: Record<string, unknown> } };
type Binding = { populate(node: StudioNode, root: MiniNode): void; collect(node: StudioNode, root: MiniNode): void };

function studioGroup(key: string, globals: Record<string, unknown> = {}) {
  const group = dynInspectorGroups().find(entry => entry.key === key);
  expect(group, key).toBeDefined();
  expect(group!.script).not.toMatch(/=>|\b(?:const|let|async|await)\b|`/);
  expect(/^[\x00-\x7f]*$/.test(group!.script + group!.html())).toBe(true);
  const register = vi.fn<(key: string, binding: Binding) => void>();
  runInNewContext(group!.script, { window: { __LG_STUDIO_DYN__: { group: register } }, ...globals });
  const binding = register.mock.calls.find(call => call[0] === key)![1];
  const { root } = miniDocument(`<div>${group!.html()}</div>`);
  return { group: group!, binding, root };
}

describe("Count up inspector: one after another (row 10)", () => {
  it("saves in_turn only when ticked and keeps it disabled while count-up is off", () => {
    const { binding, root } = studioGroup("count_up");
    const box = root.querySelector("[data-count-up-in-turn]")!;
    expect(box).not.toBeNull();
    expect(box.closest("label")!.textContent.trim()).toBe("Numbers count one after another");
    const node: StudioNode = { props: { text: "150–300", dyn: { count_up: { in_turn: true } } } };
    binding.populate(node, root);
    expect([box.checked, box.disabled]).toEqual([true, false]);
    binding.collect(node, root);
    expect(node.props!.dyn!.count_up).toEqual({ in_turn: true });
    box.checked = false;
    binding.collect(node, root);
    expect(node.props!.dyn!.count_up).toEqual({});
    const off: StudioNode = {};
    binding.populate(off, root);
    expect([box.checked, box.disabled]).toEqual([false, true]);
  });
});

describe("Highlight inspector (row 8)", () => {
  function highlight(value: string, start: number, end: number) {
    const field = { value, selectionStart: start, selectionEnd: end };
    const ui = studioGroup("highlight", {
      document: {
        getElementById: (id: string) => id === "lg-content-text" ? field : null,
        createElement: (tag: string) => miniDocument("").createElement(tag),
      },
      Event: function Event(this: { type: string }, type: string) { this.type = type; },
    });
    expect(ui.group.target).toEqual({ kind: "component", forTypes: ["TextBlock"] });
    expect(ui.group.tab).toBe("content");
    const changes: string[] = [];
    const store = ui.root.querySelector("[data-l3-highlight-words]")! as MiniNode & { dispatchEvent(e: { type: string }): void };
    store.dispatchEvent = event => { changes.push(event.type); };
    return { ...ui, field, changes, add: ui.root.querySelector("[data-l3-highlight-add]")! };
  }

  it("adds the selected words, widened to whole variables, and removes them again", () => {
    const text = "Finish registration to save your progress, {{v:a}} kg";
    const ui = highlight(text, text.indexOf("save"), text.indexOf(","));
    const node: StudioNode = { props: { text } };
    ui.binding.populate(node, ui.root);
    ui.add.click();
    expect(ui.changes).toEqual(["change"]);
    ui.binding.collect(node, ui.root);
    expect(node.props!.dyn).toEqual({ highlight: { words: ["save your progress"] } });

    ui.field.selectionStart = text.indexOf("{{v:a}}") + 3;
    ui.field.selectionEnd = text.length;
    ui.add.click();
    ui.binding.collect(node, ui.root);
    expect(node.props!.dyn).toEqual({ highlight: { words: ["save your progress", "{{v:a}} kg"] } });
    const items = ui.root.querySelectorAll("[data-l3-highlight-list] li");
    expect(items.map(item => item.querySelector("span")!.textContent)).toEqual(["save your progress", "{{v:a}} kg"]);

    items[0]!.querySelector("button")!.click();
    ui.binding.collect(node, ui.root);
    expect(node.props!.dyn).toEqual({ highlight: { words: ["{{v:a}} kg"] } });
    ui.root.querySelectorAll("[data-l3-highlight-list] li")[0]!.querySelector("button")!.click();
    ui.binding.collect(node, ui.root);
    expect(node.props).toEqual({ text });
  });

  it("asks for a selection instead of saving an empty highlight", () => {
    const ui = highlight("Some words", 2, 2);
    const node: StudioNode = { props: { text: "Some words" } };
    ui.binding.populate(node, ui.root);
    ui.add.click();
    expect(ui.root.querySelector("[data-l3-highlight-hint]")!.hidden).toBe(false);
    expect(ui.changes).toEqual([]);
    ui.binding.collect(node, ui.root);
    expect(node.props).toEqual({ text: "Some words" });
  });
});

describe("Shorten long text inspector (row 14)", () => {
  it("round-trips lines and characters with the More / Less labels", () => {
    const { group, binding, root } = studioGroup("clamp");
    expect(group.target).toEqual({ kind: "component", forTypes: ["TextBlock"] });
    const on = root.querySelector("[data-l3-clamp-on]")!;
    const max = root.querySelector("#lg-l3-clamp-max")!;
    const unit = root.querySelector("#lg-l3-clamp-unit")!;
    const more = root.querySelector("#lg-l3-clamp-more")!;
    const less = root.querySelector("#lg-l3-clamp-less")!;
    const node: StudioNode = { props: { text: "A long review" } };
    binding.populate(node, root);
    expect(on.checked).toBe(false);
    binding.collect(node, root);
    expect(node.props).toEqual({ text: "A long review" });
    on.checked = true;
    binding.collect(node, root);
    expect(node.props!.dyn).toEqual({ clamp: { max: 3 } });
    max.value = "160";
    unit.value = "characters";
    more.value = "more";
    less.value = "less";
    binding.collect(node, root);
    expect(node.props!.dyn).toEqual({ clamp: { max: 160, unit: "characters", more: "more", less: "less" } });
    binding.populate({ props: {} }, root);
    expect([on.checked, max.value, unit.value, more.value]).toEqual([false, "3", "lines", ""]);
    binding.populate(node, root);
    expect([on.checked, max.value, unit.value, more.value, less.value]).toEqual([true, "160", "characters", "more", "less"]);
    on.checked = false;
    binding.collect(node, root);
    expect(node.props).toEqual({ text: "A long review" });
  });
});

// --- server render: highlight -------------------------------------------------------

function textBlock(props: Record<string, unknown>): string {
  return renderComponent({ type: "TextBlock", question_id: "t1", props } as LeadgenComponentNode, defaultFunnelDesign);
}

describe("Text part highlight render (row 8)", () => {
  const accent = defaultFunnelDesign.color.accent;

  it("paints every highlighted phrase in the accent colour, bold, in body and heading", () => {
    const body = textBlock({
      role: "body", text: "Save <now> & save your progress, save your progress",
      dyn: { highlight: { words: ["save your progress", "<now>"] } },
    });
    expect(body).toContain(
      `>Save <strong class="lg-text-hl" style="color:${accent}">&lt;now&gt;</strong> &amp; ` +
      `<strong class="lg-text-hl" style="color:${accent}">save your progress</strong>, ` +
      `<strong class="lg-text-hl" style="color:${accent}">save your progress</strong></p>`,
    );
    const heading = textBlock({ text: "Finish registration to save your progress", dyn: { highlight: { words: ["save your progress"] } } });
    expect(heading).toContain(
      `>Finish registration to <strong class="lg-text-hl" style="color:${accent};font-weight:inherit">save your progress</strong></h2>`,
    );
  });

  it("prefers the longer phrase where two overlap and keeps variable tokens whole", () => {
    const html = textBlock({ role: "body", text: "lose {{v:a}} kg fast", dyn: { highlight: { words: ["kg", "{{v:a}} kg"] } } });
    expect(html).toContain(`lose <strong class="lg-text-hl" style="color:${accent}">{{v:a}} kg</strong> fast</p>`);
  });

  it("renders text without a highlight byte-identically", () => {
    for (const role of ["body", "heading", "helper"]) {
      const plain = textBlock({ role, text: "Save your progress" });
      expect(textBlock({ role, text: "Save your progress", dyn: { highlight: { words: [] } } })).toBe(plain);
      expect(textBlock({ role, text: "Save your progress", dyn: { highlight: { words: ["absent"] } } })).toBe(plain);
    }
    expect(textBlock({ role: "helper", text: "Save", dyn: { highlight: { words: ["Save"] } } }))
      .toBe(textBlock({ role: "helper", text: "Save" }));
  });
});

// --- visitor: shorten long text -------------------------------------------------------

type ClampHooks = {
  decorateComponent(component: object, el: MiniNode): void;
  screenEnter(index: number, section: object, root: { contains(el: unknown): boolean }): void;
  screenLeave(index: number, section: object): void;
};

async function clampVisitor(copy: string[], clamp: Record<string, unknown>, layout = { scroll: 120, client: 60 }) {
  const parts = await vi.importActual<{ partHooks: object[]; clampHooks?: ClampHooks }>("../src/public/leadgen/dynamic/l3/client/parts");
  const hooks = parts.clampHooks;
  expect(hooks, "clamp hooks exported").toBeDefined();
  expect(parts.partHooks).toContain(hooks);
  const doc = miniDocument("<html><body><div><p></p></div></body></html>");
  const el = doc.querySelector("p")! as MiniNode & Record<string, unknown>;
  for (const text of copy) el.appendChild(doc.createTextNode(text));
  const extend = (node: MiniNode) => Object.assign(node, {
    remove() { node.parentNode?.removeChild(node); },
    after(next: MiniNode) {
      const parent = node.parentNode!;
      parent.appendChild(next);
      parent.childNodes.splice(parent.childNodes.indexOf(next), 1);
      parent.childNodes.splice(parent.childNodes.indexOf(node) + 1, 0, next);
    },
  });
  extend(el);
  Object.assign(el.style, {
    setProperty(name: string, value: string) { (el.style as Record<string, unknown>)[name] = value; },
    removeProperty(name: string) { delete (el.style as Record<string, unknown>)[name]; },
  });
  Object.defineProperty(el, "scrollHeight", { get: () => (el.style.overflow ? layout.scroll : layout.client) });
  Object.defineProperty(el, "clientHeight", { get: () => layout.client });
  function textNodes(root: MiniNode): { data: string }[] {
    return root.childNodes.flatMap(child => child.nodeType === 3 ? [{
      get data() { return child.text; }, set data(value: string) { child.text = value; },
    }] : child.getAttribute("data-lg-clamp") !== null ? [] : textNodes(child));
  }
  const frames: Array<() => void> = [];
  vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
  vi.stubGlobal("requestAnimationFrame", (draw: () => void) => frames.push(draw));
  vi.stubGlobal("document", {
    ...doc,
    createElement: (tag: string) => extend(doc.createElement(tag)),
    createTextNode(text: string) {
      const node = doc.createTextNode(text);
      return Object.defineProperty(node, "data", { get: () => node.text, set: (value: string) => { node.text = value; } });
    },
    createTreeWalker(root: MiniNode) {
      const nodes = textNodes(root).values();
      return { nextNode: () => nodes.next().value ?? null };
    },
  });
  hooks!.decorateComponent({ type: "TextBlock", question_id: "r", props: { text: copy.join("") }, dyn: { clamp } }, el);
  return {
    el, frames, hooks: hooks!,
    shown: () => el.textContent,
    button: () => (el.parentNode!.querySelector("[data-lg-clamp] button") ?? el.parentNode!.querySelector("button[data-lg-clamp]")),
    enter: () => { hooks!.screenEnter(0, {}, { contains: node => node === el }); for (const f of frames.splice(0)) f(); },
    leave: () => hooks!.screenLeave(0, {}),
  };
}

describe("visitor: shorten long text (row 14)", () => {
  it("cuts after N characters with '... more', expands with 'less' and restores on leave (live paywall review)", async () => {
    const review = "a".repeat(150) + "<b>" + "b".repeat(20);
    const ui = await clampVisitor([review.slice(0, 100), review.slice(100)], { on: true, max: 160, unit: "characters" });
    ui.enter();
    expect(ui.shown()).toBe(review.slice(0, 160) + "... more");
    const button = ui.button()!;
    expect(button.getAttribute("aria-expanded")).toBe("false");
    button.click();
    expect(ui.shown()).toBe(review + " less");
    expect(button.getAttribute("aria-expanded")).toBe("true");
    button.click();
    expect(ui.shown()).toBe(review.slice(0, 160) + "... more");
    ui.leave();
    expect(ui.shown()).toBe(review);
    expect(ui.button()).toBeNull();
  });

  it("leaves short text alone", async () => {
    const ui = await clampVisitor(["short"], { on: true, max: 160, unit: "characters", more: "Read more" });
    ui.enter();
    expect(ui.shown()).toBe("short");
    expect(ui.button()).toBeNull();
    ui.leave();
  });

  it("clamps to N lines with a More button after the text only when the text overflows", async () => {
    const ui = await clampVisitor(["one two three four five"], { on: true, max: 2, more: "More", less: "Less" });
    ui.enter();
    expect(ui.el.style["-webkit-line-clamp"]).toBe("2");
    const button = ui.button()!;
    expect(button.textContent).toBe("More");
    expect(ui.el.parentNode!.childNodes.indexOf(button)).toBe(ui.el.parentNode!.childNodes.indexOf(ui.el) + 1);
    button.click();
    expect(ui.el.style["-webkit-line-clamp"] ?? "").toBe("");
    expect(button.textContent).toBe("Less");
    button.click();
    expect(ui.el.style["-webkit-line-clamp"]).toBe("2");
    ui.leave();
    expect(ui.el.style["-webkit-line-clamp"] ?? "").toBe("");
    expect(ui.button()).toBeNull();

    const fits = await clampVisitor(["short"], { on: true, max: 2 }, { scroll: 40, client: 40 });
    fits.enter();
    expect(fits.button()).toBeNull();
    expect(fits.el.style["-webkit-line-clamp"] ?? "").toBe("");
    fits.leave();
  });
});

describe("visitor: count-up one after another (row 10)", () => {
  it("counts the chain across text nodes and restores the copy", async () => {
    const { countUpHooks } = await vi.importActual<{ countUpHooks: ClampHooks }>("../src/public/leadgen/dynamic/l3/client/count-up");
    const doc = miniDocument("<html><body><p></p></body></html>");
    const el = Object.assign(doc.querySelector("p")!, { dataset: {} as Record<string, string> });
    for (const text of ["150", "–300"]) el.appendChild(doc.createTextNode(text));
    const texts = () => el.childNodes.map(child => ({
      get data() { return child.text; }, set data(value: string) { child.text = value; },
    }));
    let now = 0;
    const frames: Array<(time: number) => void> = [];
    vi.stubGlobal("NodeFilter", { SHOW_TEXT: 4 });
    vi.stubGlobal("document", { ...doc, createTreeWalker() {
      const nodes = texts().values();
      return { nextNode: () => nodes.next().value ?? null };
    } });
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    vi.stubGlobal("performance", { now: () => now });
    vi.stubGlobal("requestAnimationFrame", (draw: (time: number) => void) => frames.push(draw));
    vi.stubGlobal("cancelAnimationFrame", () => {});
    const frame = (time: number) => { now = time; for (const draw of frames.splice(0)) draw(time); };
    // Public shape after projection: { on: true, in_turn: true, seconds: 2 }.
    countUpHooks.decorateComponent({ type: "TextBlock", question_id: "n", props: { text: "150–300" },
      dyn: { count_up: { on: true, in_turn: true, seconds: 2 } } }, el);
    countUpHooks.screenEnter(0, {}, { contains: node => node === el });
    frame(0);
    expect(el.textContent).toBe("0");
    frame(1000);
    expect(el.textContent).toBe("150–225");
    frame(2000);
    expect(el.textContent).toBe("150–300");
    expect(el.dataset.lgCountup).toBe("done");
    countUpHooks.screenLeave(0, {});
    expect(el.textContent).toBe("150–300");
  });
});
