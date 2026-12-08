// Release review MAJOR-1: Flow > "Fill answers from the link" filled nothing on a
// real visitor page. The real renderer puts data-lg-question ON the <input>
// itself (an input is a void element), so a descendant-only selector matched
// nothing. These checks render the screen with the SAME renderer the visitor
// page uses and run the BUILT l12 pack against that markup.
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Part = Record<string, unknown>;
const emailPart = { type: "EmailInputQuestion", question_id: "q-email", question_key: "email", internal_field: "email", props: {} };
const namePart = { type: "FreeTextQuestion", question_id: "q-name", question_key: "nickname", internal_field: "nickname", props: {} };
const noKeyPart = { type: "FreeTextQuestion", question_id: "abc", internal_field: "f1", props: {} };

// The browser's element classes, matched by tag so the pack's instanceof checks see real markup.
const HTMLInputElement = class { static [Symbol.hasInstance](node: unknown) { return (node as MiniNode)?.tagName === "INPUT"; } };
const HTMLTextAreaElement = class { static [Symbol.hasInstance](node: unknown) { return (node as MiniNode)?.tagName === "TEXTAREA"; } };

// Renders the screen with the visitor page's renderer, loads the built pack on a
// page whose link is `search`, boots it, and returns the screen plus the input
// events that bubbled up from the inputs (the engine records typing from them).
// The screen is a top-level node: test/helpers/mini-dom.ts treats a descendant
// selector as matched once its ancestor walk reaches the scope's parent element,
// which would hand back the wrong input; a browser has no such shortcut.
function visit(rows: Array<{ param: string; question: string }>, search: string, parts: Part[],
  prepare: (screen: MiniNode) => void = () => undefined, answers: Record<string, unknown> = {}) {
  const html = renderSectionComponents(parts as never, defaultFunnelDesign);
  const document = Object.assign(miniDocument(
    `<section data-lg-index="0">${html}</section><script id="lg-config"></script>`), {
    readyState: "interactive", visibilityState: "visible", referrer: "", cookie: "",
  });
  const screen = document.querySelector('[data-lg-index="0"]')!;
  // DOM properties the mini page does not reflect on its own: input.type and dispatchEvent.
  for (const node of screen.querySelectorAll("input")) {
    Object.defineProperty(node, "type", { get: () => node.getAttribute("type") ?? "text" });
    Object.assign(node, { dispatchEvent: (event: Event) => { node.fire(event.type, { bubbles: event.bubbles } as never); return true; } });
  }
  prepare(screen);
  const recorded: string[] = [];
  screen.addEventListener("input", event => {
    recorded.push(`${event.type}:${String((event as unknown as { bubbles?: boolean }).bubbles)}:${(event.target as MiniNode).getAttribute("data-lg-question")}`);
  });
  const config = { quote_id: "lgq_walk", funnel_variant_id: "lgn_1", sections: [{ section_public_id: "lgs_ready", components: parts }],
    dyn: { quote: { flow: { v: 1, prefill: rows } } } };
  document.getElementById("lg-config")!.textContent = JSON.stringify(config);
  const events = new EventTarget();
  let hooks: { boot?: (engine: unknown) => void } = {};
  const memory = () => { const m = new Map<string, string>(); return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); }, removeItem: (k: string) => { m.delete(k); } }; };
  const window = {
    localStorage: memory(), sessionStorage: memory(), location: new URL("https://quote.example/lg/walk" + search),
    history: { state: null, replaceState: () => undefined },
    __LG_DYN__: { register: (_lane: string, h: typeof hooks) => { hooks = h; } },
    addEventListener: events.addEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events),
    crypto: { randomUUID: () => "test-visitor" },
  };
  const timers: Array<() => void> = [];
  runInNewContext(LG_DYN_PACKS.l12!.js, {
    ...window, window, document, Date, URL, URLSearchParams, CustomEvent, Event, console: { warn: () => undefined },
    setTimeout: (fn: () => void) => { timers.push(fn); return timers.length; },
    HTMLInputElement, HTMLTextAreaElement, CSS: { escape: (v: string) => v },
  });
  hooks.boot?.({ config, answers: () => answers, sectionEl: (i: number) => (i === 0 ? screen : null), current: () => 0 });
  for (const run of timers.splice(0)) run();
  const input = (id: string) => screen.querySelector(`[data-lg-question="${id}"]`)!;
  return { screen, input, recorded, booted: hooks.boot !== undefined };
}

describe("Fill answers from the link on the real visitor markup", () => {
  it("the renderer puts the question attribute on the input itself (the markup the pack must match)", () => {
    const { input } = visit([], "", [emailPart, namePart]);
    for (const id of ["q-email", "q-name"]) {
      expect(input(id).tagName).toBe("INPUT");
      expect(input(id).hasAttribute("data-lg-input")).toBe(true);
    }
  });

  it("types the link value into the rendered question and fires the bubbling input event the engine records", () => {
    const page = visit([{ param: "nn", question: "answer:nickname" }], "?nn=RvLinkName&utm_source=fb", [emailPart, namePart]);
    expect(page.booted).toBe(true);
    expect(page.input("q-name").value).toBe("RvLinkName");
    expect(page.input("q-email").value).toBe("");
    expect(page.recorded).toEqual(["input:true:q-name"]);
  });

  it("fills an email question and a question picked by its id name", () => {
    const page = visit([{ param: "email", question: "answer:email" }, { param: "note", question: "answer:q_abc" }],
      "?email=a%40b.co&note=Hello", [emailPart, noKeyPart]);
    expect(page.input("q-email").value).toBe("a@b.co");
    expect(page.input("abc").value).toBe("Hello");
    expect(page.recorded).toEqual(["input:true:q-email", "input:true:abc"]);
  });

  it("leaves an answered or already typed question alone", () => {
    const rows = [{ param: "email", question: "answer:email" }];
    const answered = visit(rows, "?email=a%40b.co", [emailPart], undefined, { email: "kept@x.co" });
    expect(answered.input("q-email").value).toBe("");
    const typed = visit(rows, "?email=a%40b.co", [emailPart], screen => {
      screen.querySelector('[data-lg-question="q-email"]')!.value = "typed@x.co";
    });
    expect(typed.input("q-email").value).toBe("typed@x.co");
    expect(typed.recorded).toEqual([]);
  });

  it("never fills a hidden-typing question, waiting for or after its password decoration", () => {
    const rows = [{ param: "email", question: "answer:email" }];
    const pending = visit(rows, "?email=x", [emailPart], screen => {
      screen.querySelector('[data-lg-question="q-email"]')!.setAttribute("data-l2-secret-pending", "");
    });
    expect(pending.input("q-email").value).toBe("");
    const password = visit(rows, "?email=x", [emailPart], screen => {
      screen.querySelector('[data-lg-question="q-email"]')!.setAttribute("type", "password");
    });
    expect(password.input("q-email").value).toBe("");
    expect([...pending.recorded, ...password.recorded]).toEqual([]);
  });
});
