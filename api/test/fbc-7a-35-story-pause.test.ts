import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const slides = [{ text: "First", time: 1 }, { text: "Second", time: 2 }, { text: "Last", time: 3 }];
const pauseOn = { dyn: { show_as: { mode: "slides", pause_while_touched: true } } };

function publish(settings: Record<string, unknown> = {}) {
  const components = [{ type: "Story", question_id: "journey", props: { slides, story_bars: true, ...settings } }];
  const nodes = parseSectionComponents(JSON.stringify({ components }));
  return {
    errors: validateSectionContent({ components }).errors,
    parts: projectSectionComponents(nodes),
    html: renderSectionComponents(nodes, getFunnelDesign()),
  };
}

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  __resetDynamicRegistryForTests();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  __resetDynamicRegistryForTests();
});

it("serves the shared pause choice with the Story's slide times and rejects a Story-local pause field", () => {
  const { errors, parts, html } = publish(pauseOn);
  expect(errors).toEqual([]);
  expect(parts[0]!.props).toEqual({ slides, story_bars: true });
  expect(parts[0]!.dyn?.show_as).toEqual(pauseOn.dyn.show_as);
  const settings = miniDocument(html).querySelectorAll("[data-lg-story-deck]");
  expect(settings).toHaveLength(1);
  expect(JSON.parse(settings[0]!.getAttribute("data-lg-story-deck")!))
    .toEqual({ ...pauseOn.dyn.show_as, times: [1, 2, 3] });
  expect(publish({ pause_while_touched: true }).errors)
    .toContainEqual(expect.objectContaining({ path: "components[0].props.pause_while_touched" }));
});

it("serves the L7a-31 Story HTML byte for byte when pause is absent or off", () => {
  const one = { slides: [slides[0]!] };
  const legacy = '<div class="lg-question-card"><div data-lg-dyn="Story" data-lg-dyn-id="journey">' +
    '<div data-lg-story-slide style="display:grid;align-content:center;justify-items:center;min-width:0;gap:var(--lg-space-sm,.75rem)">' +
    '<div data-lg-story-bars aria-hidden="true"><span data-lg-story-bar="empty" style="--lg-story-time:1s"><span></span></span></div>' +
    '<p data-lg-story-text style="margin:0;max-width:100%;color:var(--lg-dyn-role-text_primary,var(--lg-text,inherit));' +
    'font-size:clamp(1.75rem,5vw,3rem);font-weight:600;line-height:1.2;text-align:center;white-space:pre-line;overflow-wrap:anywhere">First</p></div></div></div>';
  expect(publish(one).html).toBe(legacy);
  const withDeck = legacy.replace("data-lg-story-slide ", 'data-lg-story-slide data-lg-story-deck="{&quot;mode&quot;:&quot;slides&quot;,&quot;times&quot;:[1]}" ');
  for (const show_as of [{ mode: "slides" }, { mode: "slides", pause_while_touched: false }]) {
    expect(publish({ ...one, dyn: { show_as } }).html).toBe(withDeck);
  }
});

// Deliver slide attribute changes after paint, as the browser does. The pack and
// Slides register their real listeners and use the markup and config from publish().
function storyDocument(html: string) {
  const doc = miniDocument(`<html><head></head><body><section data-lg-section>${html}</section></body></html>`);
  type Watch = { root: MiniNode; subtree?: boolean; attributeFilter: string[]; notify: () => void };
  const watches = new Set<Watch>();
  vi.stubGlobal("MutationObserver", class {
    constructor(private notify: () => void) {}
    observe(root: MiniNode, options: Pick<Watch, "subtree" | "attributeFilter">) {
      watches.add({ root, ...options, notify: this.notify });
    }
    disconnect() { for (const watch of watches) if (watch.notify === this.notify) watches.delete(watch); }
  });
  const dataAttr = (key: string) => "data-" + key.replace(/[A-Z]/g, letter => "-" + letter.toLowerCase());
  function equip(node: MiniNode) {
    Object.defineProperties(node, {
      id: { get: () => node.getAttribute("id"), set: value => node.setAttribute("id", value) },
      parentElement: { get: () => node.parentNode?.nodeType === 1 ? node.parentNode : null },
      dataset: { value: new Proxy({}, {
        get: (_, key: string) => node.getAttribute(dataAttr(key)) ?? undefined,
        set: (_, key: string, value: string) => { node.setAttribute(dataAttr(key), value); return true; },
      }) },
    });
    return Object.assign(node, {
      contains: (target: MiniNode | null) => target === node || (target !== null && node.all().includes(target)),
      matches: (selector: string) => selector === ":focus-visible" && node.focused,
      insertBefore(child: MiniNode, reference: MiniNode | null) {
        node.appendChild(child);
        if (reference) {
          node.childNodes.pop();
          node.childNodes.splice(node.childNodes.indexOf(reference), 0, child);
        }
        return child;
      },
      toggleAttribute(name: string, on: boolean) {
        if (node.hasAttribute(name) === on) return on;
        if (on) node.setAttribute(name, "");
        else node.removeAttribute(name);
        for (const watch of watches) {
          if (watch.attributeFilter.includes(name) && (node === watch.root || (watch.subtree && watch.root.all().includes(node)))) {
            void Promise.resolve().then(watch.notify);
          }
        }
        return on;
      },
    });
  }
  doc.root.all().forEach(equip);
  doc.createElement = tag => equip(new MiniNode(tag));
  return doc;
}

async function visit(settings: Record<string, unknown>, deckFirst = false) {
  const { parts, html } = publish(settings);
  const doc = storyDocument(html);
  const screen = doc.querySelector("section")!;
  const host = screen.querySelector('[data-lg-dyn="Story"]')!;
  const events = new EventTarget();
  const cancelledFills: MiniNode[] = [];
  vi.useFakeTimers();
  const browser = {
    setTimeout, clearTimeout, addEventListener: events.addEventListener.bind(events),
    matchMedia: () => ({ matches: false }),
    getComputedStyle: (node: MiniNode) => ({
      direction: "ltr", getPropertyValue: () => "",
      // Mini DOM has no CSS timeline. Record when the browser would resolve
      // animation-name to none, discarding that fill's previous progress.
      get animationName() {
        if (node.style.animationName === "none") cancelledFills.push(node);
        return node.style.animationName;
      },
    }),
  };
  vi.stubGlobal("window", browser);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("CSS", { escape: (value: string) => value });
  vi.stubGlobal("dispatchEvent", events.dispatchEvent.bind(events));
  vi.resetModules();
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  const runtime = (browser as typeof browser & { __LG_DYN__: {
    c(name: string, ...args: unknown[]): unknown; register(lane: string, hooks: object): void;
  } }).__LG_DYN__;
  const { slidesHooks } = await vi.importActual<{ slidesHooks: object }>("../src/public/leadgen/dynamic/l3/client/slides");
  if (deckFirst) runtime.register("l3", slidesHooks);
  await vi.importActual("../src/public/leadgen/dynamic/story/client/pack");
  if (!deckFirst) runtime.register("l3", slidesHooks);
  runtime.c("boot", { config: { sections: [{ section_public_id: "screen", components: parts }] },
    current: () => 0, answers: () => ({}), sectionEl: () => screen });
  await vi.advanceTimersByTimeAsync(0);

  const bars = host.querySelectorAll("[data-lg-story-bar]");
  const fills = bars.map(bar => bar.querySelector("span")!);
  return { host, fills, cancelledFills, active: () => host.querySelector("[data-lg-slide-active]")!.textContent,
    barStates: () => bars.map(bar => bar.getAttribute("data-lg-story-bar")) };
}

function pointer(target: MiniNode, type: string, pointerType = "touch") {
  const event = { type, pointerType, pointerId: 1, isPrimary: true, button: 0, clientX: 25, clientY: 25 };
  target.fire(type, event);
}

function focusOut(target: MiniNode, relatedTarget: MiniNode | null) {
  const event = { type: "focusout", relatedTarget };
  target.fire(event.type, event);
}

it.each([{ deckFirst: true, input: "mouse" }, { deckFirst: false, input: "touch" }])(
  "holds the slide and its fill on $input down, then restarts both for a full dwell (deck first: $deckFirst)", async ({ deckFirst, input }) => {
    const { host, fills, cancelledFills, active, barStates } = await visit(pauseOn, deckFirst);
    const caption = host.querySelector("[data-lg-story-text]")!;
    await vi.advanceTimersByTimeAsync(700);
    pointer(caption, "pointerdown", input);
    await vi.advanceTimersByTimeAsync(3500);
    expect(active()).toBe("First");
    expect(barStates()).toEqual(["current", "empty", "empty"]);
    expect(fills[0]!.style.animationPlayState).toBe("paused");
    expect(cancelledFills).toHaveLength(0);
    pointer(caption, "pointerup", input);
    expect(fills[0]!.style.animationPlayState).not.toBe("paused");
    expect(cancelledFills).toEqual([fills[0]]);
    expect(fills[0]!.style.animationName).toBe("");
    await vi.advanceTimersByTimeAsync(999);
    expect(active()).toBe("First");
    await vi.advanceTimersByTimeAsync(1);
    expect(active()).toBe("Second");
    expect(barStates()).toEqual(["full", "current", "empty"]);
  },
);

it("keeps a keyboard-focused Story paused across pointer cancellation, internal focus moves and slide changes", async () => {
  const { host, fills, cancelledFills, active, barStates } = await visit(pauseOn);
  const dots = host.querySelectorAll("[data-lg-slide-dot]");
  dots[0]!.focus();
  dots[0]!.fire("focusin");
  pointer(dots[0]!, "pointerdown");
  focusOut(dots[0]!, dots[1]!);
  dots[1]!.focus();
  dots[1]!.fire("focusin");
  pointer(dots[0]!, "pointercancel");
  dots[1]!.click();
  await vi.advanceTimersByTimeAsync(3500);
  expect(active()).toBe("Second");
  expect(barStates()).toEqual(["full", "current", "empty"]);
  expect(fills[1]!.style.animationPlayState).toBe("paused");
  expect(cancelledFills).toHaveLength(0);
  focusOut(dots[1]!, null);
  expect(fills[1]!.style.animationPlayState).not.toBe("paused");
  expect(cancelledFills).toEqual([fills[1]]);
  expect(fills[1]!.style.animationName).toBe("");
  await vi.advanceTimersByTimeAsync(1999);
  expect(active()).toBe("Second");
  await vi.advanceTimersByTimeAsync(1);
  expect(active()).toBe("Last");
  expect(barStates()).toEqual(["full", "full", "current"]);
});

it("releases a cancelled pointer even when its tap gave a dot mouse focus", async () => {
  const { host, fills, cancelledFills, active } = await visit(pauseOn);
  const dot = host.querySelector("[data-lg-slide-dot]")!;
  await vi.advanceTimersByTimeAsync(600);
  pointer(dot, "pointerdown", "mouse");
  dot.fire("focusin");
  pointer(dot, "pointercancel", "mouse");
  expect(cancelledFills).toEqual([fills[0]]);
  expect(fills[0]!.style.animationPlayState).not.toBe("paused");
  await vi.advanceTimersByTimeAsync(1000);
  expect(active()).toBe("Second");
});

it("continues the original autoplay and bar fill while held when the key is absent", async () => {
  const { host, fills, cancelledFills, active, barStates } = await visit({});
  const dot = host.querySelector("[data-lg-slide-dot]")!;
  await vi.advanceTimersByTimeAsync(700);
  pointer(dot, "pointerdown");
  dot.focus();
  dot.fire("focusin");
  expect(fills[0]!.style.animationPlayState).not.toBe("paused");
  await vi.advanceTimersByTimeAsync(300);
  expect(active()).toBe("Second");
  expect(barStates()).toEqual(["full", "current", "empty"]);
  await vi.advanceTimersByTimeAsync(800);
  pointer(dot, "pointerup");
  focusOut(dot, null);
  expect(cancelledFills).toHaveLength(0);
  await vi.advanceTimersByTimeAsync(1200);
  expect(active()).toBe("Last");
});
