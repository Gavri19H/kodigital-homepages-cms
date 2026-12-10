// The Worker embeds this function as source. Its program uses the Workers
// library, so describe only the elements the canvas painter uses here.
interface CanvasElement {
  parentElement?: CanvasElement | null;
  parentNode?: { removeChild(child: CanvasElement): unknown } | null;
  textContent: string | null;
  getAttribute(name: string): string | null;
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
  appendChild<T extends CanvasElement>(el: T): T;
  querySelector<T extends CanvasElement = CanvasElement>(sel: string): T | null;
  querySelectorAll(sel: string): ArrayLike<CanvasElement>;
  addEventListener(name: string, fn: () => void): void;
  removeEventListener(name: string, fn: () => void): void;
  getBoundingClientRect(): { height: number };
}
interface CanvasImage extends CanvasElement { src: string; currentSrc: string; alt: string }
interface CanvasDocument {
  head: CanvasElement | null;
  documentElement?: CanvasElement;
  defaultView?: {
    setTimeout(fn: () => void, ms: number): number;
    clearTimeout(id?: number): void;
    getComputedStyle?(el: CanvasElement): { getPropertyValue(name: string): string };
  } | null;
  createElement(name: "img"): CanvasImage;
  createElement(name: "button"): CanvasElement & { type: string };
  createElement(name: string): CanvasElement;
  querySelectorAll(selector: string): ArrayLike<CanvasElement>;
}

// Studio's edit and review frames render authored HTML with scripts disabled.
// Apply scoped presentation to those existing nodes. The visitor and Play run
// the interactive L3 packs and use their own navigation and answer state.
type Part = { question_id: string; type?: string; props?: Record<string, any>; children?: readonly Part[] };

export function paintLayoutCanvas(doc: CanvasDocument, nodes: readonly Part[], answers: Record<string, unknown> = {}): () => void {
  function partId(el: CanvasElement) { return el.getAttribute("data-question-id") || el.getAttribute("data-lg-dyn-id")!; }
  const hosts = new Map(Array.from(doc.querySelectorAll("[data-question-id],[data-lg-dyn-id]"), el => [partId(el), el]));
  const selectors = new Map<CanvasElement, string>();
  const added: CanvasElement[] = [];
  const cleanup: (() => void)[] = [];
  const rules: string[] = [];
  const rankVariables = new Set<CanvasElement>();
  function selector(el: CanvasElement) {
    let id = selectors.get(el);
    if (!id) {
      id = String(selectors.size + 1);
      selectors.set(el, id);
      el.setAttribute("data-studio-layout-node", id);
    }
    return '[data-studio-layout-node="' + id + '"]';
  }
  function style(el: CanvasElement, css: string, suffix = "") { rules.push(selector(el) + suffix + "{" + css + "}"); }
  function add(host: CanvasElement, kind: string, name: string) {
    const el = doc.createElement(kind);
    el.setAttribute("data-studio-layout-" + name, "");
    host.appendChild(el);
    added.push(el);
    return el;
  }
  function role(name: unknown, fallback: string) {
    return typeof name === "string" && /^[a-z][a-z_]*$/.test(name) ? "var(--lg-dyn-role-" + name + "," + fallback + ")" : fallback;
  }
  function deck(host: CanvasElement, items: CanvasElement[], show: Record<string, any>) {
    if (!items.length) return;
    const spaces: Record<string, string> = { small: "sm", medium: "md", large: "lg" };
    const gap = "var(--lg-space-" + (spaces[show.space_between_slides] || "sm") + ",.75rem)";
    if (show.scroll_s) {
      style(host, "display:flex;overflow:hidden;column-gap:" + gap);
      items.forEach((el, i) => {
        const start = items.length - i - 1;
        const step = " * (100% + " + gap + "))";
        style(el, "flex:0 0 85%;animation:studio-layout-round " + Number(show.scroll_s) + "s linear infinite;" +
          "animation-delay:-" + Number(show.scroll_s) * start / items.length + "s;--studio-layout-from:calc(" + start + step +
          ";--studio-layout-to:calc(" + (-i - 1) + step);
      });
      return;
    }
    style(host, "display:grid;grid-template-columns:minmax(0,1fr);gap:" + gap);
    const colour = role(show.dot_tab_colour, "var(--lg-primary,currentColor)");
    const nav = show.nav !== "swipe" ? add(host, "div", "slide-nav") : null;
    if (nav) style(nav, "grid-row:2;display:flex;align-items:center;justify-content:center;gap:.4em;color:" + colour);
    const buttons: CanvasElement[] = [];
    let active = 0, held = false, timer: number | undefined;
    const win = doc.defaultView;
    function schedule() {
      win?.clearTimeout(timer);
      const delay = Number(show.times?.[active] || show.autoplay_s || 0);
      if (!held && delay > 0 && active + 1 < items.length) timer = win?.setTimeout(() => select(active + 1), delay * 1000);
    }
    function select(index: number) {
      active = Math.max(0, Math.min(index, items.length - 1));
      items.forEach((el, i) => el.setAttribute("data-studio-layout-slide", i === active ? "current" : i < active ? "before" : "after"));
      buttons.forEach((el, i) => el.setAttribute("aria-current", String(i === active)));
      schedule();
    }
    function button(label: string, click: () => void) {
      if (!nav) return;
      const el = doc.createElement("button");
      el.type = "button";
      el.textContent = label;
      el.addEventListener("click", click);
      nav.appendChild(el);
      return el;
    }
    const transition = show.transition === "up" ? "translateY(2rem)" : show.transition === "across" ? "translateX(100%)" : "none";
    items.forEach((el, i) => {
      style(el, "grid-area:1/1;min-width:0;transition:opacity " + Number(show.transition_s || .3) + "s,transform " + Number(show.transition_s || .3) + "s");
      style(el, "opacity:0;visibility:hidden;transform:" + transition, ":not([data-studio-layout-slide=current])");
      if (nav && show.nav !== "arrows") {
        const tab = show.nav === "tabs";
        const choice = button(tab ? String(show.labels?.[i] || i + 1) : "●", () => select(i))!;
        choice.setAttribute("aria-label", "Slide " + (i + 1));
        style(choice, "background:none;border:0;color:inherit;opacity:.5");
        style(choice, "font-weight:700;opacity:1", "[aria-current=true]");
        buttons.push(choice);
      }
    });
    if (show.nav === "arrows") { button("‹", () => select(active - 1)); button("›", () => select(active + 1)); }
    if (show.pause_while_touched) {
      const pause = () => { held = true; schedule(); };
      const resume = () => { held = false; schedule(); };
      for (const [event, handler] of [["pointerdown", pause], ["pointerup", resume], ["pointercancel", resume], ["focusin", pause], ["focusout", resume]] as const) {
        host.addEventListener(event, handler);
        cleanup.push(() => host.removeEventListener(event, handler));
      }
    }
    select(0);
    cleanup.push(() => { win?.clearTimeout(timer); items.forEach(el => el.removeAttribute("data-studio-layout-slide")); });
  }
  function visit(node: Part) {
    node.children?.forEach(visit);
    const dyn = node.props?.dyn;
    const host = hosts.get(node.question_id);
    if (!dyn || !host || !["GridContainer", "Columns", "CardPanel", "Stack"].includes(node.type || "")) return;
    const children = node.children || [];
    const items = children.map(n => hosts.get(n.question_id)).filter((el): el is CanvasElement => !!el);
    const direct = items.map(el => {
      let slot = el;
      while (slot.parentElement && slot.parentElement !== host) slot = slot.parentElement;
      return slot;
    });
    const slots = direct.filter((slot, i) => direct.indexOf(slot) === i);
    const picture = children.find(n => n.type === "ImageBlock");
    const source = picture && hosts.get(picture.question_id)?.querySelector<CanvasImage>("img");
    if (dyn.scratch) {
      style(host, "position:relative;isolation:isolate");
      const cover = add(host, "div", "cover");
      cover.textContent = dyn.scratch.text || "";
      style(cover, "position:absolute;inset:0;display:grid;place-content:center;isolation:isolate;z-index:2;pointer-events:none;font-weight:700;color:" +
        role("button_primary_text", "white") + ";background:" + role(dyn.scratch.cover === "picture" ? "brand_primary" : dyn.scratch.cover, "var(--lg-primary)"));
      if (dyn.scratch.cover === "picture" && source) {
        const img = cover.appendChild(doc.createElement("img"));
        img.src = source.currentSrc || source.src;
        img.alt = "";
        style(img, "position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:-1");
      }
      if (dyn.scratch.hint) {
        const hint = add(cover, "span", "hint");
        hint.textContent = "☞";
        hint.setAttribute("aria-hidden", "true");
        style(hint, "text-align:center;font-size:2em;animation:studio-layout-hint 1.6s ease-in-out infinite alternate");
      }
    } else if (dyn.over_picture?.picture === "first" && source) {
      style(host, "display:grid;position:relative;isolation:isolate;align-content:" +
        (dyn.over_picture.place === "middle" ? "center" : dyn.over_picture.place === "bottom" ? "end" : "start"));
      const image = hosts.get(picture!.question_id)!;
      style(image, "position:absolute;inset:0;height:100%;width:100%;z-index:-1");
      style(source, "width:100%;height:100%;object-fit:cover");
      if (dyn.over_picture.backing === "card") items.filter(el => el !== image).forEach(el => style(el,
        "background:" + role("card_background", "var(--lg-card,white)") + ";border-radius:var(--lg-radius-lg,14px);padding:var(--lg-space-md,1rem)"));
    }
    if (dyn.steps) slots.slice(1).forEach(el => style(el, "border-block-start:1px solid " + role(dyn.steps.colour || "border", "var(--lg-border)")));
    if (dyn.limit?.ranked) {
      const ref = dyn.limit.tap_order as string | undefined;
      const taps = ref && (answers[ref] || answers[ref.slice("answer:".length)]);
      const links = dyn.limit.tap_rows || {};
      const order = items.map((el, index) => ({ el, index, slot: direct[index]!, choice: links[partId(el)] }));
      if (Array.isArray(taps)) {
        const linked = order.filter(item => item.choice);
        const positions = linked.map(item => item.index);
        linked.sort((a, b) => {
          const left = taps.indexOf(a.choice), right = taps.indexOf(b.choice);
          return (left < 0 ? Infinity : left) - (right < 0 ? Infinity : right);
        });
        linked.forEach((item, i) => { order[positions[i]!] = item; });
        order.forEach((item, i) => style(item.slot, item.choice && !taps.includes(item.choice) ? "display:none" : "order:" + i));
      }
      const shown = order.filter(item => !item.choice || !Array.isArray(taps) || taps.includes(item.choice));
      const palette = doc.documentElement && doc.defaultView?.getComputedStyle?.(doc.documentElement);
      const tones = ["bad", "mid", "highlight", "line", "good"];
      const defaults = ["error", "accent", "accent", "primary", "success"];
      shown.forEach(({ el }, i) => {
        for (const variable of Array.from(el.querySelectorAll('[data-lg-var="ready:rank_position"],[data-lg-var="ready:rank_count"]'))) {
          // A nested ranked list owns its own values.
          if (rankVariables.has(variable)) continue;
          rankVariables.add(variable);
          const previous = variable.textContent;
          variable.textContent = String(variable.getAttribute("data-lg-var") === "ready:rank_position" ? i + 1 : shown.length);
          cleanup.push(() => { variable.textContent = previous; });
        }
        if (!dyn.limit.colour_by_position) return;
        const tone = i % tones.length;
        const picked = palette?.getPropertyValue("--lg-dyn-visuals-" + tones[tone]).trim();
        const token = picked && /^(?:[a-z][a-z0-9_-]*|#[a-fA-F0-9]{3,8})$/.test(picked) ? picked : defaults[tone]!;
        const colour = token === "text" ? "currentColor" : token.startsWith("#") ? token : "var(--lg-" + token + ")";
        style(el, "--lg-dyn-visual-line:" + colour);
        style(el, "color:" + colour + "!important", " :is(.lg-text-hl,[data-lg-var])");
      });
    }
    if (dyn.limit?.reveal === "one_by_one") slots.forEach((el, i) => style(el, "animation:studio-layout-appear .3s ease-out " +
      (Number(dyn.limit.gap_s ?? .4) * i) + "s backwards"));
    const show = dyn.show_as;
    if (show?.mode === "slides") deck(host, slots, show);
    if (show?.mode === "collapsible" && dyn.display_details) {
      const size: Record<string, string> = { small: ".875rem", medium: "1rem", large: "1.25rem" };
      slots.forEach((slot, i) => {
        const title = slot.querySelector('[data-component-type="TextBlock"],[data-component-type="QuestionHeadline"],[data-component-type="Subheadline"]');
        if (title && size[dyn.display_details.title_size]) style(title, "font-size:" + size[dyn.display_details.title_size] + "!important");
        if (dyn.display_details.line_colour && (i || show.fold_look === "cards")) style(slot, "border-block-start:1px solid " + role(dyn.display_details.line_colour, "var(--lg-border)"));
      });
    }
    if (dyn.stick) {
      const edge = dyn.stick.to === "top" ? "top" : "bottom";
      // Studio's selection outline writes an inline position:relative on the selected node.
      style(host, "position:sticky!important;" + edge + ":0;z-index:2");
      if (dyn.stick.leave_room === false) style(host, "margin-block-" + (edge === "top" ? "end" : "start") + ":-" + host.getBoundingClientRect().height + "px");
    }
  }
  nodes.forEach(visit);
  if (rules.length && doc.head) {
    const sheet = add(doc.head, "style", "styles");
    sheet.textContent = rules.join("\n") + "@keyframes studio-layout-round{from{transform:translateX(var(--studio-layout-from))}to{transform:translateX(var(--studio-layout-to))}}" +
      "@keyframes studio-layout-hint{to{transform:translateX(.5em) rotate(10deg)}}@keyframes studio-layout-appear{from{opacity:0}}" +
      "@media(prefers-reduced-motion:reduce){[data-studio-layout-node]{animation:none!important;transition:none!important}}";
  }
  return () => {
    cleanup.forEach(fn => fn());
    added.forEach(el => el.parentNode?.removeChild(el));
    selectors.forEach((_id, el) => el.removeAttribute("data-studio-layout-node"));
  };
}
