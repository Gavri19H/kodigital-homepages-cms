import type { registrationParts } from "../form";
import type { AccountSettings } from "../settings";

export const ACCOUNT_CSS = `
[data-account-look=filled] .lg-input,.lg-input[data-account-look=filled]{background-color:var(--lg-primary-wash,var(--lg-surface-muted,#f2f4f7));border-style:none none solid}
[data-account-look=outline] .lg-input,.lg-input[data-account-look=outline]{background-color:var(--lg-card,#fff);border:1px solid var(--lg-dyn-role-border,var(--lg-border,#b8c0c9))}
[data-account-label=inside] .lg-label{display:block;position:relative;z-index:1;height:1rem;line-height:1rem;margin:0 0 -1rem;top:.25rem;padding-inline:1rem;font-size:.75rem;pointer-events:none}
[data-account-label=inside] .lg-input{padding-top:1.35rem;min-height:3rem;box-sizing:border-box}
[data-account-label=above] .lg-label{display:block;position:static;height:auto;line-height:inherit;margin:0 0 .25rem;padding:0;font-size:inherit}
[data-account-label=above] .lg-input{padding-top:var(--lg-space-sm,.5rem)}
[data-account-nudged]{translate:var(--account-x) var(--account-y)}
[data-account-reveal]{cursor:pointer;min-height:2.5rem;margin-inline-start:.25rem;color:inherit;background:transparent;border:0;text-decoration:underline}
[data-account-waiting]{opacity:0}
@media(prefers-reduced-motion:reduce){[data-account-waiting]{opacity:1}}
`;

// The canvas and Play use the same question IDs as the visitor page. Work on each
// existing field box so Studio selection and keyboard focus retain their original nodes.
export function drawAccount(root: ParentNode, parts: NonNullable<ReturnType<typeof registrationParts>>,
  settings: AccountSettings, css: string, preview: boolean): () => void {
  const doc = (root as HTMLElement).ownerDocument ?? root as Document;
  const view = doc.defaultView;
  const undo: (() => void)[] = [];
  const boxes: HTMLElement[] = [];
  function attribute(el: HTMLElement, name: string, value: string) {
    const prior = el.getAttribute(name);
    el.setAttribute(name, value);
    undo.push(() => prior === null ? el.removeAttribute(name) : el.setAttribute(name, prior));
  }
  function property(el: HTMLElement, name: string, value: string, restores = undo) {
    const prior = el.style.getPropertyValue(name), priority = el.style.getPropertyPriority(name);
    el.style.setProperty(name, value, "important");
    restores.push(() => prior ? el.style.setProperty(name, prior, priority) : el.style.removeProperty(name));
  }
  if (!doc.getElementById("lg-account-form-style")) {
    const style = doc.createElement("style");
    style.id = "lg-account-form-style";
    style.textContent = css;
    doc.head.appendChild(style);
  }
  for (const [role, node] of Object.entries(parts)) {
    if (!node) continue;
    const element = root.querySelector<HTMLElement>('[data-question-id="' + CSS.escape(node.question_id) + '"]');
    if (!element) continue;
    const input = element.tagName === "INPUT" ? element as HTMLInputElement : element.querySelector("input");
    const box = element.closest<HTMLElement>(".lg-field-boxed") ?? element;
    if (!boxes.includes(box)) boxes.push(box);
    if (!input || role === "terms" || role === "submit") continue;
    if (settings.field_look && settings.field_look !== "theme") attribute(box, "data-account-look", settings.field_look);
    if (settings.labels) attribute(box, "data-account-label", settings.labels);
    if ((role !== "password" && role !== "confirm") || settings.show_password === undefined) continue;
    const native = input.parentElement?.querySelector<HTMLButtonElement>("[data-l2-reveal]");
    if (native) {
      if (!settings.show_password) {
        input.type = "password";
        attribute(native, "hidden", "");
      }
    } else if (settings.show_password) {
      // The L2 secret decorator owns the input, its private value, and its validation.
      // An ordinary visitor input must never be turned into a password collector by this view.
      if (!preview && (input.type !== "password" || input.hasAttribute("data-lg-input"))) continue;
      if (preview) attribute(input, "type", "password");
      const button = doc.createElement("button");
      button.type = "button"; button.setAttribute("data-account-reveal", "");
      function label() {
        button.textContent = input!.type === "password" ? "Show password" : "Hide password";
        button.setAttribute("aria-pressed", String(input!.type !== "password"));
      }
      label();
      button.addEventListener("click", () => {
        input.type = input.type === "password" ? "text" : "password";
        label();
      });
      input.after(button);
      undo.push(() => { input.type = "password"; button.remove(); });
    }
  }
  boxes.sort((a, b) => a === b ? 0 : a.compareDocumentPosition(b) & 4 ? -1 : 1);
  if (settings.nudge) {
    for (const box of boxes) {
      property(box, "--account-x", settings.nudge.x + "px");
      property(box, "--account-y", settings.nudge.y + "px");
      attribute(box, "data-account-nudged", "");
    }
  }
  let first = boxes[0], last = boxes[boxes.length - 1];
  const outer = first && last ? placeBlock(first, last) : undefined;
  if (outer) first = last = outer;
  if (first && last && settings.space_above_below) {
    const spaces = { none: "0px", xs: "var(--lg-space-xs)", s: "var(--lg-space-sm)", m: "var(--lg-space-md)",
      l: "var(--lg-space-lg)", xl: "var(--lg-space-xl)" };
    const margins: (() => void)[] = [];
    const clear = () => { for (const restore of margins.splice(0).reverse()) restore(); };
    const edge = (box: HTMLElement, propertyName: string, neighbour: Element | null) => {
      const parent = box.parentElement;
      // As in L3 placement, the neighbour's facing margin can hold the joint open
      // even with no row gap. Restore it with the rest of the form on redraw.
      const above = propertyName === "margin-block-start";
      while (neighbour && view && view.getComputedStyle(neighbour).display === "none") {
        neighbour = above ? neighbour.previousElementSibling : neighbour.nextElementSibling;
      }
      if (neighbour && !neighbour.hasAttribute("data-lg-part-space")) {
        const other = neighbour as HTMLElement;
        const facing = above ? "margin-block-end" : "margin-block-start";
        if (!other.style.getPropertyValue(facing).startsWith("calc(-1 ")) property(other, facing, "0px", margins);
      }
      const gap = parent && neighbour && view ? parseFloat(view.getComputedStyle(parent).rowGap) || 0 : 0;
      property(box, propertyName, "calc(" + spaces[settings.space_above_below!] + " - " + gap + "px)", margins);
    };
    // A conditional part can appear or go without the form being redrawn.
    const start = first, end = last;
    const update = () => {
      clear();
      if (!outer || !settings.pull_up) edge(start, "margin-block-start", start.previousElementSibling);
      edge(end, "margin-block-end", end.nextElementSibling);
    };
    update();
    undo.push(clear);
    if (view?.MutationObserver) {
      const observer = new view.MutationObserver(update);
      for (const parent of [start.parentElement, end.parentElement]) {
        if (parent) observer.observe(parent, { childList: true, subtree: true, attributeFilter: ["hidden", "class"] });
      }
      undo.push(() => observer.disconnect());
    }
  }
  if (first && view && !view.matchMedia("(prefers-reduced-motion: reduce)").matches &&
      (settings.enter || settings.start || settings.delay_s || settings.loop)) {
    const theme = view.getComputedStyle(first);
    const duration = Number.parseFloat(theme.getPropertyValue("--lg-dyn-motion-ms"));
    const easing = theme.getPropertyValue("--lg-dyn-motion-ease").trim() || "ease-out";
    const transforms = { theme: theme.getPropertyValue("--lg-dyn-motion-from").trim() || "none", none: "none",
      fade_up: "translateY(16px)", slide: "translateX(-16px)", pop: "scale(.94)" };
    const enter = settings.enter ?? "fade_up";
    const from = transforms[enter];
    const opacity = enter === "theme" ? (theme.getPropertyValue("--lg-dyn-motion-from-opacity").trim() || "1") : "0";
    const animations: Animation[] = [];
    let active = true;
    // The Studio canvas never hides the form while it waits: it plays the motion at once on each redraw.
    if (enter !== "none" && !preview) for (const box of boxes) attribute(box, "data-account-waiting", "");
    const play = () => {
      if (!active) return;
      for (const box of boxes) {
        box.removeAttribute("data-account-waiting");
        const ms = Number.isFinite(duration) ? duration : 400;
        const delay = 1000 * (settings.delay_s ?? 0);
        if (enter !== "none" && box.animate) animations.push(box.animate([
          { opacity, transform: from }, { opacity: 1, transform: "none" },
        ], { duration: ms, easing, delay, fill: "backwards" }));
        const loop = settings.loop;
        if (loop && loop !== "none" && box.animate) {
          const frames = loop === "shine" ? [{ filter: "brightness(1)" }, { filter: "brightness(1.18)" }] :
            loop === "float" ? [{ transform: "translateY(0)" }, { transform: "translateY(-4px)" }] :
              [{ transform: "scale(1)" }, { transform: "scale(1.025)" }];
          animations.push(box.animate(frames, { iterations: Infinity, duration: 1000, direction: "alternate",
            easing: "ease-in-out", delay: delay + (enter === "none" ? 0 : ms) }));
        }
      }
    };
    if (preview) play();
    else if (settings.start === "scroll" && view.IntersectionObserver) {
      const observer = new view.IntersectionObserver(entries => {
        if (entries.some(e => e.isIntersecting)) { observer.disconnect(); play(); }
      });
      observer.observe(first);
      undo.push(() => observer.disconnect());
    } else if (settings.start === "after_prev") {
      const previous = first.previousElementSibling;
      const waitForPrevious = () => {
        if (!active) return;
        if (previous?.matches('[data-lg-motion="pending"]') && !previous.hasAttribute("hidden")) {
          view.requestAnimationFrame(waitForPrevious);
          return;
        }
        const preceding = previous?.getAnimations({ subtree: true }) ?? [];
        void Promise.all(preceding.filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => undefined))).then(play);
      };
      view.requestAnimationFrame(waitForPrevious);
    } else play();
    undo.push(() => { active = false; for (const animation of animations) animation.cancel(); });
  }
  return () => { for (const restore of undo.reverse()) restore(); };

  // Side by side, Width in its row and Pull up treat the form as one part: its field boxes move into one block
  // (they keep their own spacing), the block joins the next part in the funnel's own placement row
  // (.lg-el-row: side by side, stacked at 480 px and below). Undo puts every node back where it was.
  function placeBlock(start: HTMLElement, end: HTMLElement): HTMLElement | undefined {
    if (!settings.side_by_side && !settings.pull_up) return undefined;
    const parent = start.parentElement;
    if (!parent || end.parentElement !== parent) return undefined;
    const members: Element[] = [];
    for (let node: Element | null = start; node; node = node.nextElementSibling) {
      members.push(node);
      if (node === end) break;
    }
    if (members[members.length - 1] !== end) return undefined;
    // The next part is the first following sibling that draws a part; with none (the form ends the screen) the
    // form stays on its own line.
    let next: Element | null = null;
    if (settings.side_by_side) for (let node = end.nextElementSibling; node; node = node.nextElementSibling) {
      if (node.matches("[data-question-id]") || node.querySelector("[data-question-id]")) { next = node; break; }
    }
    if (!next && !settings.pull_up) return undefined;
    const marker = doc.createComment("account-form");
    parent.insertBefore(marker, start);
    const nextMarker = next ? doc.createComment("account-next") : null;
    if (next) parent.insertBefore(nextMarker!, next);
    const gaps = members.map(node => view ? view.getComputedStyle(node).marginBlockStart : "");
    const block = doc.createElement("div");
    block.setAttribute("data-account-block", "");
    let outerEl: HTMLElement = block;
    if (next) {
      const row = doc.createElement("div");
      row.className = "lg-el-row";
      row.setAttribute("data-row-cols", "2");
      row.setAttribute("data-account-row", "");
      const mine = row.appendChild(doc.createElement("div"));
      mine.className = "lg-el";
      // The funnel's width sizes (300 / 384 / 480 px), capped to a third, half or two thirds of a narrow row so the
      // next part always keeps room beside the form.
      const basis = { s: "min(300px, 33%)", m: "min(384px, 50%)", l: "min(480px, 67%)" }[settings.width_in_row as "s" | "m" | "l"];
      if (basis) { mine.setAttribute("data-el-basis", "1"); mine.style.setProperty("--lg-el-basis", basis); }
      mine.appendChild(block);
      const theirs = row.appendChild(doc.createElement("div"));
      theirs.className = "lg-el";
      theirs.appendChild(next);
      outerEl = row;
    }
    parent.insertBefore(outerEl, marker);
    members.forEach((node, i) => {
      block.appendChild(node);
      if (i > 0 && gaps[i]) property(node as HTMLElement, "margin-block-start", gaps[i]!);
    });
    if (settings.pull_up) {
      property(outerEl, "position", "relative");
      property(outerEl, "z-index", "1");
      property(outerEl, "margin-block-start", "calc(-1 * var(--lg-space-" + settings.pull_up + "))");
    }
    undo.push(() => {
      for (const node of members) marker.parentNode?.insertBefore(node, marker);
      if (next && nextMarker) nextMarker.parentNode?.insertBefore(next, nextMarker);
      outerEl.remove();
      marker.remove();
      nextMarker?.remove();
    });
    return outerEl;
  }
}
