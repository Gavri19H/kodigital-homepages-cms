// Release review MINOR-1: a "Copy a value" button that copies a hidden answer
// must show its dots and its button while the visitor types that answer on the
// SAME screen. The page is the real server markup of the screen, decorated by
// the real built packs (l2-secret, l4, l4-secret) the visitor page loads.
import { runInNewContext } from "node:vm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { packsFor } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode, type MiniEvent } from "./helpers/mini-dom";

beforeAll(() => ensureDynamicRegistered());

const ref = "answer:password";
const secret = "walk-2026-pass";

const password: LeadgenComponentNode = {
  type: "FreeTextQuestion", question_id: "pw", question_key: "password", internal_field: "field_password", answer_type: "string",
  props: { label: "Password", dyn: { hidden_typing: { min_length: 8 }, secret: true } },
} as LeadgenComponentNode;
const copySecret = {
  type: "ContinueButton", question_id: "copy-password",
  props: { label: "Copy password", dyn: { button_action: { do: "copy", hide_when_empty: true }, copy_secret: ref } },
} as unknown as LeadgenComponentNode;
const copySpan = {
  type: "ContinueButton", question_id: "copy-line",
  props: { label: "Copy line", dyn: { button_action: { do: "copy", hide_when_empty: true,
    copy: { text: "{{v:s1}}", spans: { s1: { var: ref } } } } } },
} as unknown as LeadgenComponentNode;
const nodes = [password, copySecret, copySpan, { type: "ContinueButton", question_id: "next", props: { label: "Continue" } } as LeadgenComponentNode];

interface Hooks {
  boot?(engine: unknown): void;
  decorateSection?(section: unknown, el: MiniNode): void;
  decorateComponent?(comp: unknown, el: MiniNode): void;
  screenEnter?(index: number, section: unknown, el: MiniNode): void;
}

function page() {
  const components = projectSectionComponents(nodes) as PublicSectionComponent[];
  const section = { section_index: 0, section_public_id: "create-account", components };
  const config = { sections: [section] };
  const body = renderSectionComponents(nodes, getFunnelDesign("default"));
  const document = miniDocument(
    `<html><head></head><body><main id="lg-root"><section data-lg-section data-lg-section-id="create-account" data-lg-index="0">${body}</section></main></body></html>`);
  const screen = document.querySelector("[data-lg-section]")!;
  // mini-dom lacks insertBefore and the capture phase; the browser has both.
  // Capture listeners on the document run before the target's own listeners.
  for (const host of screen.all().concat(screen)) {
    Object.assign(host, { insertBefore(node: MiniNode, before: MiniNode) {
      host.appendChild(node);
      host.childNodes.splice(host.childNodes.indexOf(node), 1);
      host.childNodes.splice(host.childNodes.indexOf(before), 0, node);
      return node;
    }, replaceChild(next: MiniNode, current: MiniNode) {
      host.childNodes[host.childNodes.indexOf(current)] = next;
      next.parentNode = host;
      current.parentNode = null;
      return current;
    } });
    // mini-dom keeps CSS properties apart from the style attribute.
    Object.assign(host.style, { removeProperty(name: string) {
      host.setAttribute("style", (host.getAttribute("style") ?? "").split(";")
        .filter(rule => rule.split(":")[0]!.trim() !== name).join(";"));
    } });
  }
  const capture: Record<string, ((event: MiniEvent) => void)[]> = {};
  const bubble = document.addEventListener;
  document.addEventListener = ((type: string, fn: (event: MiniEvent) => void, options?: boolean | { capture?: boolean }) => {
    if (options === true || (typeof options === "object" && options?.capture)) (capture[type] ??= []).push(fn);
    else bubble(type, fn);
  }) as typeof document.addEventListener;
  document.createElement = tag => {
    const node = new MiniNode(tag);
    Object.defineProperty(node, "id", { set: (value: string) => node.setAttribute("id", value), get: () => node.getAttribute("id") ?? "" });
    Object.assign(node, { append: (...children: MiniNode[]) => children.forEach(child => node.appendChild(child)) });
    return node;
  };
  Object.assign(document.head!, { append: (node: MiniNode) => document.head!.appendChild(node) });

  const storage = vi.fn();
  const outbound = vi.fn();
  const emit = vi.fn();
  const store = { setItem: storage, getItem: storage, removeItem: storage };
  Object.defineProperty(document, "cookie", { set: storage, get: () => "" });
  const hooks: Hooks[] = [];
  const runtime = {
    register: (_lane: string, registered: Hooks) => { hooks.push(registered); },
    actions: {} as Record<string, (arg: unknown) => void>,
    emit, vars: vi.fn(), c: vi.fn((_key: string, text: unknown) => text),
  };
  const writeText = vi.fn(async (_text: string) => undefined);
  const window = Object.assign(new EventTarget(), {
    __LG_DYN__: runtime, document, localStorage: store, sessionStorage: store, fetch: outbound,
    navigator: { clipboard: { writeText }, sendBeacon: outbound, userAgent: "", platform: "", maxTouchPoints: 0 },
    location: { assign: vi.fn() }, open: vi.fn(), setTimeout, clearTimeout, queueMicrotask,
  });
  const context = { ...window, window, document, Element: MiniNode, CSS: { escape: (key: string) => key }, CustomEvent, Node: { TEXT_NODE: 3 } };
  // The packs this screen loads, in the order the visitor page loads them.
  const packs = packsFor(config as never).first;
  for (const name of packs) runInNewContext(LG_DYN_PACKS[name]!.js, context);

  // The engine's own lookup: [data-question-id] for each part with options.
  const engine = { config, answers: () => ({}), current: () => 0, sectionEl: () => screen };
  for (const lane of hooks) {
    lane.boot?.(engine);
    lane.decorateSection?.(section, screen);
    for (const comp of components) {
      const el = comp.dyn ? screen.querySelector(`[data-question-id="${comp.question_id}"]`) : null;
      if (el) lane.decorateComponent?.(comp, el);
    }
    lane.screenEnter?.(0, section, screen);
  }

  const input = screen.querySelector("input[data-lg-field=\"field_password\"]")!;
  const button = (id: string) => screen.querySelector(`[data-question-id="${id}"]`)!;
  const row = () => screen.querySelector(".lg-l4-secret")!;
  async function type(value: string) {
    input.value = value;
    const event = { type: "input", target: input } as MiniEvent;
    for (const fn of capture.input ?? []) fn(event);
    input.fire("input");
    await Promise.resolve();
    await Promise.resolve();
  }
  return { packs, document, input, button, row, type, storage, outbound, emit, writeText };
}

describe("copy a hidden answer on the same screen as the password", () => {
  it("shows the dots row and both Copy buttons as the visitor types, and hides them again when cleared", async () => {
    const ui = page();
    expect(ui.packs).toEqual(expect.arrayContaining(["l2-secret", "l4", "l4-secret"]));
    expect(ui.input.getAttribute("type")).toBe("password");
    expect(ui.row().hidden).toBe(true);
    expect(ui.button("copy-password").hidden).toBe(true);
    expect(ui.button("copy-line").hidden).toBe(true);

    await ui.type(secret);
    expect(ui.row().hidden).toBe(false);
    expect(ui.row().childNodes[0]!.textContent).toBe("•".repeat(14));
    expect(ui.button("copy-password").hidden).toBe(false);
    expect(ui.button("copy-password").getAttribute("aria-disabled")).toBeNull();
    expect(ui.button("copy-password").getAttribute("data-l2-wait")).toBeNull();
    expect(ui.button("copy-line").hidden).toBe(false);

    await ui.type("");
    expect(ui.row().hidden).toBe(true);
    expect(ui.button("copy-password").hidden).toBe(true);
    expect(ui.button("copy-line").hidden).toBe(true);
  });

  it("copies what was typed on this screen, and the value never leaves the page", async () => {
    const ui = page();
    await ui.type(secret);
    ui.button("copy-password").click();
    await vi.waitFor(() => expect(ui.writeText).toHaveBeenCalledWith(secret));
    ui.button("copy-line").click();
    await vi.waitFor(() => expect(ui.writeText).toHaveBeenNthCalledWith(2, secret));
    expect(ui.storage).not.toHaveBeenCalled();
    expect(ui.outbound).not.toHaveBeenCalled();
    expect(JSON.stringify(ui.emit.mock.calls)).not.toContain(secret);
    // The dots row shows dots, not the value, and no attribute holds it.
    expect(ui.document.root.innerHTML).not.toContain(secret);
  });
});
