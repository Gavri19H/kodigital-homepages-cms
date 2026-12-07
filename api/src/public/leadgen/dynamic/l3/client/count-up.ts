import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { EVENT_PART_ENTER } from "../../shared/actions";
import { countUpText, parseNumberTokens, type NumberToken } from "./count-up-core";

type CountUpComponent = LgComponentConfig & { dyn?: { count_up?: { from?: number; seconds?: number } } };
type Counter = { from: number; seconds: number; visit?: { index: number; leave(): void } };
const counters = new Map<HTMLElement, Counter>();

export function countUpIsOn(value: unknown): value is { on: true } {
  return typeof value === "object" && value !== null && "on" in value && value.on === true;
}

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
    && getComputedStyle(document.documentElement).getPropertyValue("--lg-dyn-motion-reduce").trim() !== "0";
}

function enterCounter(el: HTMLElement, { from, seconds }: Counter): () => void {
  let frame: number | undefined;
  const texts: { node: Text; original: string; tokens: NumberToken[] }[] = [];

  function restore() {
    for (const { node, original } of texts) node.data = original;
    texts.length = 0;
  }

  function start(started: number) {
    // L1 has marked the filled values by this frame. Leave their surrounding
    // copy intact, including standalone digits such as the day of a plan.
    const picked = el.querySelectorAll("[data-lg-var]");
    for (const source of picked.length ? Array.from(picked) : [el]) {
      const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
      let current: Node | null;
      while ((current = walker.nextNode())) {
        const node = current as Text;
        const original = node.data;
        const tokens = parseNumberTokens(original);
        if (tokens.some(token => token.value > from)) texts.push({ node, original, tokens });
      }
    }
    if (!texts.length || reducedMotion()) {
      texts.length = 0;
      el.dataset.lgCountup = "done";
      return;
    }

    el.dataset.lgCountup = "running";
    function draw(now: number) {
      const progress = (now - started) / (seconds * 1000);
      if (progress >= 1) {
        frame = undefined;
        restore();
        el.dataset.lgCountup = "done";
        return;
      }
      for (const { node, original, tokens } of texts) {
        const value = countUpText(original, tokens, from, progress);
        if (node.data !== value) node.data = value;
      }
      frame = requestAnimationFrame(draw);
    }
    draw(started);
  }

  function partEntered(event: Event) {
    if (event.target !== el) return;
    el.removeEventListener(EVENT_PART_ENTER, partEntered);
    start(performance.now());
  }

  function waitingForMotion(): boolean {
    if (el.dataset.lgMotion !== "pending") return false;
    el.addEventListener(EVENT_PART_ENTER, partEntered);
    return true;
  }

  if (reducedMotion()) {
    el.dataset.lgCountup = "done";
  } else if (!waitingForMotion()) {
    // L1 can fill spans and L5 can mark a part pending later in this screenEnter.
    frame = requestAnimationFrame(now => {
      frame = undefined;
      if (!waitingForMotion()) start(now);
    });
  }

  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    el.removeEventListener(EVENT_PART_ENTER, partEntered);
    restore();
    delete el.dataset.lgCountup;
  };
}

export const countUpHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: CountUpComponent, el) {
    const option = comp.dyn?.count_up;
    if (countUpIsOn(option)) counters.set(el, { from: option.from ?? 0, seconds: option.seconds ?? 1.5 });
  },
  screenEnter(index, _section, root) {
    for (const [el, counter] of counters) {
      if (!counter.visit && root.contains(el)) counter.visit = { index, leave: enterCounter(el, counter) };
    }
  },
  screenLeave(index) {
    for (const counter of counters.values()) {
      if (counter.visit?.index === index) {
        counter.visit.leave();
        delete counter.visit;
      }
    }
  },
};
