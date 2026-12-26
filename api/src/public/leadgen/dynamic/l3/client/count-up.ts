import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { EVENT_PART_ENTER } from "../../shared/actions";
import { countUpInTurn, countUpText, parseNumberTokens, type CountUpSpeed, type NumberToken } from "./count-up-core";

type CountUpComponent = LgComponentConfig & {
  dyn?: { count_up?: { from?: number; seconds?: number; in_turn?: boolean; speed?: CountUpSpeed } };
};
type Counter = {
  from: number; seconds: number; inTurn: boolean; speed?: CountUpSpeed; scoreOnly: boolean;
  visit?: { index: number; leave(): void };
};
const counters = new Map<HTMLElement, Counter>();

export function countUpIsOn(value: unknown): value is { on: true } {
  return typeof value === "object" && value !== null && "on" in value && value.on === true;
}

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches
    && getComputedStyle(document.documentElement).getPropertyValue("--lg-dyn-motion-reduce").trim() !== "0";
}

function enterCounter(el: HTMLElement, { from, seconds, inTurn, speed, scoreOnly }: Counter): () => void {
  let frame: number | undefined;
  const texts: { node: Text; original: string; tokens: NumberToken[] }[] = [];

  function restore() {
    for (const { node, original } of texts) node.data = original;
    texts.length = 0;
  }

  function start(started: number) {
    // L1 has filled picked values by this frame. A Rating can also have picks
    // in its caption, so only its score elements participate.
    const sources = Array.from(el.querySelectorAll(scoreOnly ? "[data-lg-rating-score]" : "[data-lg-var]"));
    if (!scoreOnly && sources.length === 0) sources.push(el);
    for (const source of sources) {
      const walker = document.createTreeWalker(source, NodeFilter.SHOW_TEXT);
      let current: Node | null;
      while ((current = walker.nextNode())) {
        const node = current as Text;
        const original = node.data;
        const tokens = parseNumberTokens(original);
        // One after another also hides the copy between numbers until its turn.
        if (inTurn || tokens.some(token => token.value > from)) texts.push({ node, original, tokens });
      }
    }
    if (inTurn && countUpInTurn(texts, from, 0, speed).every((value, i) => value === texts[i]!.original)) texts.length = 0;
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
      const values = inTurn ? countUpInTurn(texts, from, progress, speed) : [];
      texts.forEach(({ node, original, tokens }, i) => {
        const value = inTurn ? values[i]! : countUpText(original, tokens, from, progress, speed);
        if (node.data !== value) node.data = value;
      });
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
    if (comp.type === "Visual" || comp.type === "BigNumber") return; // its own pack owns the numbers
    const option = comp.dyn?.count_up;
    if (countUpIsOn(option)) {
      counters.set(el, {
        from: option.from ?? 0, seconds: option.seconds ?? 1.5, inTurn: option.in_turn === true,
        speed: option.speed, scoreOnly: comp.type === "Rating",
      });
    }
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

// L6a-30 K6a-07: "Words appear: Typed out" (TextBlock). The words show one by one
// once per screen visit, starting when the part's appear motion has finished
// (the count-up wait above). The words still to come stay in the page, drawn
// invisibly, so screen readers and the layout have the full text from the start.
// Reduced motion shows every word at once; leaving restores the original text.
type TypedComponent = LgComponentConfig & { dyn?: { text_motion?: { words_appear?: "typed_out" } } };
const WORD_MS = 90;
const typers = new Map<HTMLElement, { visit?: { index: number; leave(): void } }>();

function enterTyping(el: HTMLElement): () => void {
  let frame: number | undefined;
  const texts: { node: Text; original: string; ends: number[]; rest: HTMLElement }[] = [];

  function restore() {
    for (const { node, original, rest } of texts) {
      rest.parentNode?.removeChild(rest);
      node.data = original;
    }
    texts.length = 0;
  }

  function show(count: number) {
    let left = count;
    for (const { node, original, ends, rest } of texts) {
      const take = Math.min(left, ends.length);
      left -= take;
      const cut = take ? ends[take - 1]! : 0;
      node.data = original.slice(0, cut);
      rest.textContent = original.slice(cut);
    }
  }

  function start(started: number) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    let current: Node | null;
    while ((current = walker.nextNode())) nodes.push(current as Text);
    for (const node of nodes) {
      const original = node.data;
      const ends: number[] = [];
      original.replace(/\S+/g, (word: string, at: number) => { ends.push(at + word.length); return word; });
      if (!ends.length) continue;
      const rest = document.createElement("span");
      rest.setAttribute("data-lg-typed-rest", "");
      rest.style.opacity = "0";
      node.parentNode!.insertBefore(rest, node.nextSibling);
      texts.push({ node, original, ends, rest });
    }
    const total = texts.reduce((sum, text) => sum + text.ends.length, 0);
    if (total < 2 || reducedMotion()) {
      restore();
      el.dataset.lgTyped = "done";
      return;
    }
    el.dataset.lgTyped = "running";
    function draw(now: number) {
      const count = Math.floor((now - started) / WORD_MS) + 1;
      if (count >= total) {
        frame = undefined;
        restore();
        el.dataset.lgTyped = "done";
        return;
      }
      show(count);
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
    el.dataset.lgTyped = "done";
  } else if (!waitingForMotion()) {
    frame = requestAnimationFrame(now => {
      frame = undefined;
      if (!waitingForMotion()) start(now);
    });
  }

  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    el.removeEventListener(EVENT_PART_ENTER, partEntered);
    restore();
    delete el.dataset.lgTyped;
  };
}

export const typedHooks: Partial<LgDynHooks> = {
  decorateComponent(comp: TypedComponent, el) {
    if (comp.type === "TextBlock" && comp.dyn?.text_motion?.words_appear === "typed_out") typers.set(el, {});
  },
  screenEnter(index, _section, root) {
    for (const [el, typer] of typers) {
      if (!typer.visit && root.contains(el)) typer.visit = { index, leave: enterTyping(el) };
    }
  },
  screenLeave(index) {
    for (const typer of typers.values()) {
      if (typer.visit?.index === index) {
        typer.visit.leave();
        delete typer.visit;
      }
    }
  },
};
