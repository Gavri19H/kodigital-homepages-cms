import { ownColourHex } from "../../../designs/colour";
import type { LgComponentConfig } from "../../../runtime/state";
import type { LgDynHooks } from "../../client/hooks";
import { cornerRoom } from "../corner-room";

type PlaceComponent = LgComponentConfig & {
  dyn?: { corner?: { at?: string }; steps?: { colour?: string } };
};

// R3 N-11: the container sits on the picked corner of the part above it. Both
// go into one positioned frame where the part above was; the container is
// laid over that part's corner, as the live "Goal reached" badge on the ring.
export function placeOnCorner(el: HTMLElement, at: string, type?: string): void {
  const slot = el.parentElement?.classList.contains("lg-el") ? el.parentElement : el;
  const above = slot.previousElementSibling as HTMLElement | null;
  const [edge, side] = at.split("_") as [string, string];
  if (!above || !side || slot.hasAttribute("data-lg-corner")) return;
  if (type === "CardPanel" || type === "Columns" || cornerFrames.get(above)?.beside) return fitOnCorner(el, slot, above, at);
  const frame = document.createElement("div");
  frame.setAttribute("data-lg-corner-frame", "");
  frame.style.position = "relative";
  above.parentNode!.insertBefore(frame, above);
  frame.appendChild(above);
  frame.appendChild(slot);
  slot.setAttribute("data-lg-corner", at);
  Object.assign(slot.style, { position: "absolute", [edge]: "0", [side]: "0", zIndex: "1", margin: "0" });
  // R8 MINOR-4: over a picture or a visual it overlaps the corner, as live.
  // Text above keeps a safe inset as wide as the container, so the container
  // never covers the end of a full-width heading.
  if (above.querySelector(MEDIA) || !above.textContent?.trim()) return;
  const pad = side === "left" ? "paddingLeft" : "paddingRight";
  const base = window.getComputedStyle(above)[pad] || "0px";
  const inset = () => { above.style[pad] = `calc(${base} + ${slot.getBoundingClientRect().width}px)`; };
  if (typeof ResizeObserver === "function") new ResizeObserver(inset).observe(slot);
  else inset();
}

const MEDIA = "img,svg,video,canvas,picture";
const ownWidth = ".lg-card-panel,.lg-columns";

// A Card or Columns is only as wide as its content, at most half of the part
// above. That part keeps its outer box: a text wraps in the room that is left.
// A picture stays where it is, because its styles need its own parent: there
// the frame takes no space and stands beside it.
// One that is taller gives the part above its height: around a text on the frame, else inside the part itself.
// A second one joins the same frame. r6-p07/canvas.ts draws the same.
const cornerFrames = new WeakMap<HTMLElement, { parts: [HTMLElement, HTMLElement][]; draw(): void; beside: boolean; watcher?: ResizeObserver }>();
function fitOnCorner(el: HTMLElement, slot: HTMLElement, above: HTMLElement, at: string): void {
  slot.setAttribute("data-lg-corner", at);
  Object.assign(slot.style, { position: "absolute", zIndex: "1", margin: "0" });
  const known = cornerFrames.get(above);
  if (known) {
    above.appendChild(slot);
    known.parts.push([slot, el]);
    known.draw();
    known.watcher?.observe(slot);
    return;
  }
  const frame = document.createElement("div");
  frame.setAttribute("data-lg-corner-frame", "");
  slot.before(frame);
  const outer = above;
  while (above.classList.contains("lg-el") && above.childElementCount === 1) above = above.firstElementChild as HTMLElement;
  const text = !above.matches(MEDIA) && !above.querySelector(MEDIA) && !!above.textContent?.trim();
  if (text) {
    frame.style.position = "relative";
    frame.append(outer, slot);
  } else {
    Object.assign(frame.style, { position: "absolute", left: "0", right: "0", height: "0", margin: "0" });
    frame.append(slot);
  }
  const look = above.style;
  const plain = [look.paddingLeft, look.paddingRight, look.boxSizing, look.width, look.maxWidth, look.overflowWrap];
  const own = new Map<HTMLElement, { width: string; maxWidth: string }>();
  const parts: [HTMLElement, HTMLElement][] = [[slot, el]];
  const host = text ? frame : above;
  let given: [paddingTop: string, paddingBottom: string, minHeight: string] | undefined;
  const giveRoom = () => {
    const { height } = above.getBoundingClientRect();
    const room = cornerRoom(parts.filter(([, inner]) => inner.matches(ownWidth)).map(([one]) =>
      ({ edge: one.getAttribute("data-lg-corner")!.split("_")[0]!, height: one.getBoundingClientRect().height })), height, !text);
    if (!room.top && !room.bottom) return;
    const { style } = host, { paddingTop, paddingBottom, boxSizing } = window.getComputedStyle(host);
    given = [style.paddingTop, style.paddingBottom, style.minHeight];
    if (room.top) style.paddingTop = `calc(${paddingTop} + ${room.top}px)`;
    if (room.bottom) style.paddingBottom = `calc(${paddingBottom} + ${room.bottom}px)`;
    // A height of its own, or a crop, would take the room from the picture instead.
    if (!text && boxSizing === "border-box") style.minHeight = `${height + room.top + room.bottom}px`;
  };
  // A part that is still moving in is measured where it comes to rest: an important value outranks a running
  // animation and does not restart it. One with a transition is left alone, as this would start that transition.
  const draw = () => {
    const moving = [...new Set([outer, above, ...parts.flat()])].filter(one =>
      one.getAnimations?.().length && !parseFloat(window.getComputedStyle(one).transitionDuration));
    const before = moving.map(({ style }) => [style.getPropertyValue("transform"), style.getPropertyPriority("transform")] as const);
    for (const { style } of moving) style.setProperty("transform", "none", "important");
    // Measured without the room of the last draw. The page keeps its length meanwhile, or a window at its end would jump.
    const page = document.body?.style, long = page?.minHeight;
    if (given) {
      page.minHeight = `${document.documentElement.scrollHeight}px`;
      [host.style.paddingTop, host.style.paddingBottom, host.style.minHeight] = given;
      given = undefined;
      lay();
      page.minHeight = long;
    } else lay();
    moving.forEach(({ style }, i) => style.setProperty("transform", ...before[i]!));
  };
  const lay = () => {
    if (text) [look.paddingLeft, look.paddingRight, look.boxSizing, look.width, look.maxWidth, look.overflowWrap] = plain as [string, string, string, string, string, string];
    const box = above.getBoundingClientRect();
    if (!box.width) return;
    const on = (side: string) => parts.filter(([one]) => one.getAttribute("data-lg-corner")!.endsWith(side));
    const left = on("left"), right = on("right");
    // With one at each side a text still needs room between them.
    const share = box.width / (text && left.length && right.length ? 3 : 2);
    for (const [one, inner] of parts) {
      // A Group or Grid that joins may be as wide as the part above, as ever.
      const most = inner.matches(ownWidth) ? share : box.width;
      // The place of the last draw would narrow what is measured.
      one.style.left = one.style.right = "";
      const wide = (width: string) => { one.style.width = width; return one.getBoundingClientRect().width; };
      for (const part of new Set([one, inner])) {
        if (!own.has(part)) own.set(part, { width: part.style.width, maxWidth: part.style.maxWidth });
        const { width, maxWidth } = own.get(part)!;
        part.style.maxWidth = maxWidth;
        const cap = window.getComputedStyle(part).maxWidth;
        if (part === one) {
          part.style.maxWidth = "none";
          // A width of its own stays; one that fills the row becomes the content's.
          const mine = wide(width);
          wide(Math.abs(mine - wide("100%")) < 1 ? "fit-content" : width);
        }
        part.style.maxWidth = cap && cap !== "none" ? `min(${cap}, ${most}px)` : `${most}px`;
      }
    }
    if (text) {
      const { paddingLeft, paddingRight } = window.getComputedStyle(above);
      // 12px between the part and the words.
      const room = (side: typeof parts) => `${Math.max(...side.map(([one]) => one.getBoundingClientRect().width)) + 12}px`;
      if (left.length) look.paddingLeft = `calc(${paddingLeft} + ${room(left)})`;
      if (right.length) look.paddingRight = `calc(${paddingRight} + ${room(right)})`;
      look.boxSizing = "border-box";
      look.overflowWrap = "anywhere";
      if (Math.abs(above.getBoundingClientRect().width - box.width) > .5) {
        look.maxWidth = "none";
        look.width = `${box.width}px`;
      }
    }
    giveRoom();
    const from = frame.getBoundingClientRect(), to = above.getBoundingClientRect();
    for (const [one] of parts) {
      const [edge, side] = one.getAttribute("data-lg-corner")!.split("_") as ["top" | "bottom", "left" | "right"];
      // Below zero where the part above reaches out of the frame.
      one.style[edge] = `${edge === "top" ? to.top - from.top : from.bottom - to.bottom}px`;
      one.style[side] = `${side === "left" ? to.left - from.left : from.right - to.right}px`;
    }
  };
  // Drawing changes the frame's height: in the next frame, so that the observer never loops. A second draw changes nothing.
  const watcher = typeof ResizeObserver === "function" ? new ResizeObserver(() => requestAnimationFrame(draw)) : undefined;
  cornerFrames.set(frame, { parts, draw, beside: !text, watcher });
  draw();
  window.addEventListener("resize", draw);
  void document.fonts?.ready.then(draw);
  // A movement changes no size, so the observer does not see its end. Only one that carries these parts counts, and of
  // the transitions only a movement: drawing itself may start one of the padding.
  const rest = (event: Event) => {
    const { propertyName } = event as TransitionEvent;
    if (event.type === "transitionend" && !/^(transform|translate|scale|rotate)$/.test(propertyName)) return;
    if ([above, ...parts.flat()].some(one => (event.target as Node).contains(one))) draw();
  };
  const box = frame.closest("[data-lg-section]") ?? frame.parentElement!;
  for (const type of ["animationend", "animationcancel", "transitionend"]) box.addEventListener(type, rest);
  for (const one of [frame, frame.parentElement!, above, slot]) watcher?.observe(one);
}

// These boxes place a part in its parent layout. A real container is a part
// in its own right: a child's override stops inside that container.
const spaceWrappers = ".lg-el,.lg-qgrid-q,.lg-field-box,.lg-field-boxed,.lg-continue-slot,[data-selection-wrap]";
type Edge = "top" | "bottom";
type Margins = Record<Edge, Map<HTMLElement, string>>;

function layoutRows(parent: HTMLElement) {
  const items = Array.from(parent.children) as HTMLElement[];
  const visible = items.filter(item => {
    if (!item.getClientRects().length) return false;
    const { position } = window.getComputedStyle(item);
    return position !== "absolute" && position !== "fixed";
  });
  const style = window.getComputedStyle(parent);
  const grid = style.display.includes("grid");
  const flex = style.display.includes("flex");
  const gap = (grid || flex) && parseFloat(style.rowGap) > 0 ? style.rowGap : "";
  const rows: HTMLElement[][] = [];
  if (flex && style.flexDirection.startsWith("row")) {
    // Only horizontal Stacks wrap. The slots of a placement row share one
    // line on desktop and become separate vertical items on a phone.
    for (const item of visible) {
      const row = rows[rows.length - 1];
      const previous = row?.[row.length - 1];
      const wraps = previous && style.flexWrap !== "nowrap" &&
        (style.direction === "rtl" ? item.offsetLeft >= previous.offsetLeft : item.offsetLeft <= previous.offsetLeft);
      if (!row || wraps) rows.push([item]);
      else row.push(item);
    }
  } else {
    // Resolved gridTemplateColumns lists one used track width per column,
    // including after Columns or GridContainer stacks at a breakpoint.
    const columns = grid ? style.gridTemplateColumns.split(/\s+/).length : 1;
    for (let i = 0; i < visible.length; i += columns) rows.push(visible.slice(i, i + columns));
  }
  return { rows, gap };
}

function partMargins(parts: HTMLElement[]) {
  const margins: Margins = { top: new Map(), bottom: new Map() };
  const layouts = new Map<HTMLElement, ReturnType<typeof layoutRows>>();
  const rowGaps = new Map<HTMLElement, string>();
  function layout(parent: HTMLElement) {
    const cached = layouts.get(parent);
    if (cached) return cached;
    const result = layoutRows(parent);
    layouts.set(parent, result);
    return result;
  }
  function clearFacing(box: HTMLElement, edge: Edge): void {
    // "Pull up over the part above" is stored in this very margin. The space of the part above counts, and the
    // pull-up is taken off it, as in the editor.
    if (edge === "top" && box.style.getPropertyValue("margin-block-start").startsWith("calc(-1 ")) return;
    margins[edge].set(box, "0px");
    // A lone wrapper can collapse with its child's own margin as well.
    if (box.matches(spaceWrappers) || box.classList.contains("lg-el-row") || box.hasAttribute("data-lg-dyn")) {
      const { rows } = layout(box);
      for (const child of rows[edge === "top" ? 0 : rows.length - 1] ?? []) clearFacing(child, edge);
    }
  }
  function setEdge(box: HTMLElement, edge: Edge, length: string): void {
    const parent = box.parentElement;
    if (!parent) return;
    const { rows, gap } = layout(parent);
    const index = rows.findIndex(row => row.includes(box));
    if (index < 0) return;
    const before = edge === "top";
    const neighbours = rows[index + (before ? -1 : 1)];
    const placementRow = parent.classList.contains("lg-el-row");
    // Cells on one line share its outer edge. An unconfigured cell's own
    // margin can hold the whole row away even after its gutter is removed.
    if (neighbours || placementRow) {
      for (const peer of rows[index]!) {
        if (peer !== box && !margins[edge].has(peer)) clearFacing(peer, edge);
      }
    }
    if (neighbours) {
      for (const neighbour of neighbours) clearFacing(neighbour, before ? "bottom" : "top");
      if (gap) rowGaps.set(parent, "0px");
    } else if (placementRow) {
      // The section floor falls on the whole row. Each outside-facing slot
      // supplies its own margin inside it; an interior phone slot doesn't.
      setEdge(parent, edge, "0px");
    }
    if (!box.classList.contains("lg-el-row")) clearFacing(box, edge);
    margins[edge].set(box, length);
  }
  // A joint has one owner. When both parts pick a gap, the following part's
  // top wins there, just as the section puts its stack margin on the follower.
  for (const edge of ["bottom", "top"] as const) {
    for (const part of parts) {
      let box = part;
      for (;;) {
        // Some questions render their caption and helper as siblings of the
        // hydration root. Keep those with the control when finding its edge.
        if (edge === "top" && box.previousElementSibling?.classList.contains("lg-label")) {
          box = box.previousElementSibling as HTMLElement;
        } else if (edge === "bottom") {
          while (box.nextElementSibling?.classList.contains("lg-field-help")) box = box.nextElementSibling as HTMLElement;
        }
        if (!box.parentElement?.matches(spaceWrappers)) break;
        margins[edge].set(box, "0px");
        box = box.parentElement;
      }
      const length = part.getAttribute("data-lg-part-space")!;
      setEdge(box, edge, edge === "bottom" && length.startsWith("calc(-1 *") ? "0px" : length);
    }
  }
  // A grid track cannot shrink below zero. Subtracting a large gutter from
  // a short part's own margins can therefore leave a gap. Replace the native
  // row gutter and give it back only at joints that still use the layout gap.
  for (const parent of rowGaps.keys()) {
    const { rows, gap } = layout(parent);
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i]!;
      if (row.some(box => margins.top.has(box)) || rows[i - 1]!.some(box => margins.bottom.has(box))) continue;
      for (const box of row) {
        const own = window.getComputedStyle(box).marginTop;
        margins.top.set(box, parseFloat(own) ? `calc(${own} + ${gap})` : gap);
      }
    }
  }
  return { "margin-top": margins.top, "margin-bottom": margins.bottom, "row-gap": rowGaps };
}

const spacedSections = new WeakMap<HTMLElement, () => void>();
function applyPartSpacing(section: HTMLElement): void {
  const refresh = spacedSections.get(section);
  if (refresh) return refresh();
  if (!section.querySelector("[data-lg-part-space]")) return;
  spacedSections.set(section, update);
  const prepared = new WeakSet<HTMLElement>();
  const original: { box: HTMLElement; property: string; value: string; priority: string }[] = [];
  function update(): void {
    // Resolve the layout's own margins and gutter afresh at this breakpoint.
    // This also restores the edges of neighbours which have hidden or moved.
    for (const { box, property, value, priority } of original) box.style.setProperty(property, value, priority);
    original.length = 0;
    if (!section.getClientRects().length) return;
    const parts = Array.from(section.querySelectorAll<HTMLElement>("[data-lg-part-space]"));
    // The server sets the initial margin on the hydration root. From here the
    // visible slot, label or helper owns the edge, including on viewport changes.
    for (const part of parts) if (!prepared.has(part)) {
      part.style.removeProperty("margin-block");
      prepared.add(part);
    }
    const visible = parts.filter(part => part.getClientRects().length > 0);
    for (const [property, targets] of Object.entries(partMargins(visible))) {
      for (const [box, value] of targets) {
        const current = box.style.getPropertyValue(property);
        const priority = box.style.getPropertyPriority(property);
        if (current === value && priority === "important") continue;
        original.push({ box, property, value: current, priority });
        box.style.setProperty(property, value, "important");
      }
    }
  }
  update();
  let pending = false;
  function schedule(): void {
    if (pending) return;
    pending = true;
    requestAnimationFrame(() => { pending = false; update(); });
  }
  window.addEventListener("resize", schedule);
  if (typeof ResizeObserver === "function") new ResizeObserver(schedule).observe(section);
  if (typeof MutationObserver === "function") {
    new MutationObserver(records => {
      if (records.some(record => record.type === "attributes" ||
        Array.from(record.addedNodes).some(node => node.nodeType === 1) ||
        Array.from(record.removedNodes).some(node => node.nodeType === 1))) schedule();
    }).observe(section, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class"] });
  }
}

// What a part draws: its picture, else its text, else its box.
function drawn(part: Element): DOMRect {
  const media = part.querySelector(MEDIA);
  if (media) return media.getBoundingClientRect();
  const range = document.createRange?.();
  if (range) {
    range.selectNodeContents(part);
    const box = range.getBoundingClientRect();
    if (box.width > 0) return box;
  }
  return part.getBoundingClientRect();
}

// An item's parts with no part inside them; the first is its marker (the step number).
function leaves(item: Element): Element[] {
  const parts = Array.from(item.querySelectorAll("[data-component-type]")).filter(part => !part.querySelector("[data-component-type]"));
  return parts.length ? parts : [item];
}

// R3 N-12: "Steps" draws a line in a theme colour from each visible item's
// marker down to the next item's marker. Lines follow every size change.
export function drawStepLines(el: HTMLElement, colour = "border"): void {
  for (const line of Array.from(el.children)) if (line.hasAttribute("data-lg-step-line")) el.removeChild(line);
  const box = el.getBoundingClientRect();
  const items = Array.from(el.children).filter(item => item.getClientRects().length > 0);
  for (let i = 0; i + 1 < items.length; i++) {
    const parts = leaves(items[i]!);
    const from = drawn(parts[0]!);
    const to = drawn(leaves(items[i + 1]!)[0]!);
    const x = from.left + from.width / 2;
    // R8 MINOR-1: the line starts below every part of the item at its x (the
    // text under a full-width number), so it never runs through text.
    let bottom = from.bottom;
    for (const part of parts.slice(1)) {
      if (!part.getClientRects().length) continue;
      const at = part.getBoundingClientRect();
      if (at.left <= x && at.right >= x && at.bottom > bottom) bottom = at.bottom;
    }
    const top = bottom - box.top;
    const height = to.top - bottom;
    if (height <= 0) continue;
    const line = document.createElement("div");
    line.setAttribute("data-lg-step-line", "");
    line.setAttribute("aria-hidden", "true");
    line.style.cssText = "position:absolute;margin:0;width:2px;pointer-events:none;" +
      `left:${x - box.left - 1}px;top:calc(${top}px + .375rem);height:calc(${height}px - .75rem);` +
      `background:${ownColourHex(colour) ?? `var(--lg-dyn-role-${colour})`}`;
    el.appendChild(line);
  }
}

export const placeHooks: Partial<LgDynHooks> = {
  decorateSection(_config, el) { if (!spacedSections.has(el)) applyPartSpacing(el); },
  partSpacing: applyPartSpacing,
  decorateComponent(comp: PlaceComponent, el) {
    const dyn = comp.dyn;
    if (dyn?.corner?.at) placeOnCorner(el, dyn.corner.at, comp.type);
    const steps = dyn?.steps;
    if (!steps || el.hasAttribute("data-lg-steps")) return;
    el.setAttribute("data-lg-steps", "");
    if (window.getComputedStyle(el).position === "static") el.style.position = "relative";
    const draw = () => drawStepLines(el, steps.colour);
    if (typeof ResizeObserver === "function") new ResizeObserver(draw).observe(el);
    else draw();
  },
};
