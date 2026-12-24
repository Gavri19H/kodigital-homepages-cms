import { isAnswered } from "../../../runtime/dependencies";
import type { LgDynRuntime } from "../../client/hooks";
import type { ScopedVars } from "../../l1/client/fill";
import type { ValueRef } from "../visual-model";
import { registerDrawer, visualRoot, type VisualCtx } from "./core";

declare const window: Window & { __LG_DYN__: LgDynRuntime };

function part(name: string): HTMLDivElement {
  const el = document.createElement("div");
  el.setAttribute(`data-lg-dyn-scale-${name}`, "");
  return el;
}

const tones = ["good", "mid", "bad"] as const;
function automaticColor(ctx: VisualCtx, index: number, count: number): string {
  const point = 2 * index / Math.max(1, count - 1);
  const lower = Math.floor(point);
  const from = ctx.color(tones[lower]!);
  if (point === lower) return from;
  return `color-mix(in srgb, ${from}, ${ctx.color(tones[lower + 1]!)} ${100 * (point - lower)}%)`;
}

const wordWrap = {
  whiteSpace: "normal", overflowWrap: "normal", wordBreak: "keep-all", hyphens: "none",
  overflow: "hidden", textOverflow: "ellipsis",
};

function setMarkerCaption(ctx: VisualCtx, pill: HTMLElement, raw: string, marker: string) {
  const label = ctx.text(raw);
  function set(text: string, start: number, end = text.length) {
    pill.textContent = text;
    return ctx.countUp?.(pill, text.slice(start, end), text.slice(0, start), text.slice(end));
  }
  const start = ctx.props.start;
  // A picked start can have its own display format inside the authored label.
  if (start && "var" in start) {
    for (const [key, span] of Object.entries(ctx.comp.dyn?.vars?.spans ?? {})) {
      const token = `{{v:${key}}}`;
      const at = raw.indexOf(token);
      if (span.var !== start.var || at < 0) continue;
      const picked = ctx.text(token);
      if (/\p{N}/u.test(picked)) {
        const offset = ctx.countUp ? ctx.text(raw.slice(0, at)).length : 0;
        return set(label, offset, offset + picked.length);
      }
    }
  }

  // A literal value can sit next to punctuation or a unit. Match whole numbers and words.
  function tokens(text: string) {
    const found: { value: number | string; start: number; end: number }[] = [];
    const pattern = /[+\u2212-]?\p{N}+(?:[.,]\p{N}+)*(?:[eE][+-]?\d+)?|[\p{L}\p{M}]+|\S/gu;
    for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
      const part = match[0];
      const number = Number(part.replace("\u2212", "-"));
      found.push({ value: Number.isFinite(number) ? number : part, start: match.index, end: match.index + part.length });
    }
    return found;
  }
  const labelTokens = tokens(label);
  const markerTokens = tokens(marker);
  const first = labelTokens.findIndex((_, index) => markerTokens.every((token, i) => labelTokens[index + i]?.value === token.value));
  if (first >= 0) {
    const offset = labelTokens[first]!.start;
    return set(label, offset, labelTokens[first + markerTokens.length - 1]?.end ?? offset);
  }
  const text = [label, marker].filter(Boolean).join(" ");
  return set(text, text.length - marker.length);
}

function drawMarker(ctx: VisualCtx, chart: HTMLElement, bar: HTMLElement, label: string, marker: string, target: number) {
  const afterMarker = ctx.props.scale?.bubble === "after_marker";
  const atValue = ctx.props.scale?.marker === "at_value";
  const look = ctx.props.scale?.marker_look;
  const pill = chart.appendChild(part("pill"));
  const countUp = setMarkerCaption(ctx, pill, label, marker);
  pill.dir = "auto";
  Object.assign(pill.style, {
    position: "relative", width: "max-content", maxWidth: "100%", boxSizing: "border-box",
    ...wordWrap, textAlign: "center", fontWeight: "700",
  });
  if (look !== "pin" && look !== "line") {
    Object.assign(pill.style, {
      backgroundColor: `var(--lg-dyn-ink-scale-fill,${ctx.color("fill")})`, color: "var(--lg-dyn-ink-on-scale-fill,inherit)",
      borderRadius: "var(--lg-radius-full)", padding: "var(--lg-space-xs) var(--lg-space-sm)",
    });
  } else pill.setAttribute("data-lg-dyn-scale-plain", ""); // no bubble: its words take the label colour (look/roles/chart_label.ts)
  pill.style.marginBottom = look === "pin" ? "calc(var(--lg-space-xs) + 8px)" : "var(--lg-space-xs)";
  const pointer = bar.appendChild(part("marker"));
  pointer.style.position = "absolute";
  if (look === "pin") {
    Object.assign(pointer.style, {
      bottom: "100%", transform: "translateX(-50%)", width: "12px", height: "8px",
      clipPath: "polygon(0 0, 100% 0, 50% 100%)",
    });
  } else if (look === "line") {
    Object.assign(pointer.style, { top: "-3px", bottom: "-3px", transform: "translateX(-50%)", width: "2px" });
  } else {
    Object.assign(pointer.style, {
      top: "50%", transform: "translate(-50%, -50%)", boxSizing: "border-box",
      width: "14px", height: "14px", borderRadius: "50%", border: "2px solid var(--lg-card)",
    });
  }
  pointer.style.backgroundColor = ctx.color("line");
  return (t: number) => {
    countUp?.(t);
    const progress = atValue || ctx.reduced ? 1 : 1 - (1 - t) ** 3;
    const position = target * progress;
    const left = `${position}%`;
    pointer.style.left = left;
    pill.style.left = left;
    // Keep the caption above the marker and inside the scale at both ends.
    const transform = `translateX(-${left})`;
    pill.style.transform = transform;
    if (afterMarker) {
      if (position !== target) {
        pill.style.visibility = "hidden";
      } else if (pill.style.visibility === "hidden") {
        pill.style.visibility = "";
        if (!ctx.reduced) pill.animate?.([
          { opacity: 0, transform: `${transform} scale(.92)` },
          { opacity: 1, transform },
        ], { duration: 160, easing: "ease-out" });
      }
    }
    return position / 100;
  };
}

function isClearedPick(ctx: VisualCtx, value: number | undefined): boolean {
  const { start } = ctx.props;
  // A cleared number input and an actual zero both have numeric value 0.
  if (value !== 0 || !start || !("var" in start)) return false;
  const vars = window.__LG_DYN__.vars as ScopedVars;
  const previous = vars.at;
  vars.at = ctx.host;
  try {
    return !isAnswered(vars(start.var));
  } finally {
    vars.at = previous;
  }
}

function drawZoneMessage(ctx: VisualCtx, raw = "") {
  // Keep the live region outside the chart image so it survives a redraw and
  // assistive technology can read the change. Only the message gets a box.
  let region = ctx.host.querySelector<HTMLElement>("[data-lg-dyn-scale-message-region]");
  if (!region) {
    region = part("message-region");
    region.setAttribute("role", "status");
    region.setAttribute("aria-live", "polite");
    ctx.host.appendChild(region);
  }
  const text = raw && ctx.text(raw);
  if (!text.trim()) {
    region.style.position = "absolute";
    if (region.firstChild) region.textContent = "";
    return;
  }
  region.style.position = "";
  let box = region.querySelector<HTMLElement>("[data-lg-dyn-scale-zone-message]");
  if (!box) {
    box = region.appendChild(part("zone-message"));
    box.dir = "auto";
    Object.assign(box.style, {
      marginInline: "var(--lg-space-sm)", marginTop: "var(--lg-space-sm)", paddingTop: "var(--lg-space-sm)",
      fontSize: "0.875em", lineHeight: "1.4", textAlign: "start", whiteSpace: "pre-wrap",
      wordBreak: "keep-all", overflowWrap: "normal", hyphens: "none", overflowX: "auto",
    });
  }
  box.style.borderTop = `1px solid ${ctx.color("track")}`;
  box.style.color = ctx.color("labels");
  const newline = /[\r\n]/.test(raw) ? text.search(/[\r\n]/) : -1;
  const heading = newline > 0 ? text.slice(0, newline) : undefined;
  if (box.textContent === text && box.querySelector("strong")?.textContent === heading) return;
  if (heading) {
    box.textContent = "";
    box.appendChild(document.createElement("strong")).textContent = heading;
    box.appendChild(document.createTextNode(text.slice(newline)));
  } else {
    box.textContent = text;
  }
}

registerDrawer("scale", ctx => {
  const { props } = ctx;
  const scale = props.scale;
  if (!scale?.zones.length) return { frame: () => 0 };
  const { zones } = scale;
  const min = ctx.value(props.min) ?? 0;
  const max = ctx.value(props.max) ?? zones[zones.length - 1]!.upto;
  const span = max - min;
  function percent(n: number): number {
    if (n <= min || max <= min) return 0;
    if (n >= max) return 100;
    if (Number.isFinite(span)) return 100 * ((n - min) / span);
    // Opposite finite endpoints can have an infinite difference.
    return 100 * ((n / 2 - min / 2) / (max / 2 - min / 2));
  }
  const value = ctx.value(props.start);
  const scaleRef = [props.start, props.min, props.max].find(ref => ref && "var" in ref);
  const bounded = value === undefined ? undefined : Math.min(max, Math.max(min, value));
  const active = bounded === undefined ? -1 : zones.findIndex(zone => zone.upto > min && bounded <= zone.upto);

  const root = visualRoot(ctx.host);
  const chart = root.appendChild(part("chart"));
  chart.dir = "ltr";
  Object.assign(chart.style, {
    color: ctx.color("labels"), fontSize: "0.875em", lineHeight: "1.25", marginInline: "var(--lg-space-sm)",
  });
  const title = scale.show_title_page === true && props.title ? ctx.text(props.title) : "";
  const reference = scale.reference_mark ? ctx.text(scale.reference_mark) : "";
  const hasTitle = Boolean(title.trim());
  const hasReference = Boolean(reference.trim());
  if (hasTitle || hasReference) {
    const row = chart.appendChild(part("top-row"));
    Object.assign(row.style, {
      display: "flex", justifyContent: hasTitle ? "space-between" : "flex-end", alignItems: "baseline", marginBottom: "var(--lg-space-xs)",
    });
    if (hasTitle) {
      row.style.columnGap = "var(--lg-space-sm)";
      const heading = row.appendChild(part("title"));
      heading.dir = "auto";
      heading.textContent = title;
      Object.assign(heading.style, { ...wordWrap, minWidth: "0", textAlign: "start", fontWeight: "700" });
    }
    if (hasReference) {
      const mark = row.appendChild(part("reference-mark"));
      mark.dir = "auto";
      mark.textContent = reference;
      Object.assign(mark.style, {
        ...wordWrap, minWidth: "0", textAlign: "end", fontSize: "0.85em", color: ctx.color("labels"), opacity: "0.75",
      });
    }
  }
  const bar = part("bar");
  let frame: (t: number) => number = () => 0;
  const count = props.fill.show === "number" ? root.querySelector<HTMLElement>("[data-lg-dyn-count]") : null;
  // Keep the shared counter's formatted text available while the pill displays the same value.
  if (count) count.style.display = "";
  if (value !== undefined) {
    const marker = ctx.format(value, scaleRef, undefined, String(Number(value.toFixed(1))));
    frame = drawMarker(ctx, chart, bar, scale.you_label, marker, percent(value));
    if (count && (!props.end || (ctx.value(props.end) === value && ctx.format(value, props.end) === marker))) {
      count.style.display = "none";
    }
  }
  let trackFrame = chart;
  let grid: HTMLDivElement | undefined;
  if (props.grid_lines_behind === "dashed") {
    trackFrame = chart.appendChild(part("track-frame"));
    trackFrame.style.position = "relative";
    grid = trackFrame.appendChild(part("grid"));
    grid.setAttribute("aria-hidden", "true");
    Object.assign(grid.style, { position: "absolute", inset: "-0.4em 0", pointerEvents: "none" });
  }
  trackFrame.appendChild(bar);
  const track = ctx.color("track");
  const blocks = scale.track === "blocks";
  const settings = blocks ? scale.blocks : undefined;
  Object.assign(bar.style, { position: "relative", height: "10px", borderRadius: "var(--lg-radius-full)" });
  if (blocks) bar.style.display = "flex";
  else bar.style.backgroundColor = track;
  let gap = "", corners = "";
  if (settings) {
    const style = getComputedStyle(root);
    gap = style.getPropertyValue("--lg-dyn-visuals-segment-gap").trim() || `${settings.gap_px}px`;
    corners = style.getPropertyValue("--lg-dyn-visuals-segment-corners").trim() || `${settings.corner_px}px`;
    bar.style.gap = gap;
  }
  const ticks = scale.numbers_under_zone !== false ? chart.appendChild(part("ticks")) : undefined;
  if (ticks) {
    Object.assign(ticks.style, { position: "relative", height: "1.4em", fontSize: "0.85em", marginTop: "var(--lg-space-xs)" });
  } else {
    // The server reserves room for a scale with ticks. Let the shorter drawing set its own height.
    root.style.minHeight = "0";
  }
  const labels = chart.appendChild(part("labels"));
  Object.assign(labels.style, { display: "flex", textAlign: "center" });
  if (ctx.chart) ctx.effects?.styleScale(ctx.chart, bar, labels);

  function tick(boundary: number, left: number, bound?: ValueRef) {
    if (!ticks) return;
    const el = ticks.appendChild(document.createElement("span"));
    el.textContent = ctx.format(boundary, bound && "var" in bound ? bound : scaleRef);
    const align = left === 0 ? 0 : left === 100 ? -100 : -50;
    Object.assign(el.style, { position: "absolute", left: `${left}%`, transform: `translateX(${align}%)` });
  }
  function gridEdge(left: number) {
    if (!grid) return;
    const guide = grid.appendChild(document.createElement("span"));
    Object.assign(guide.style, { position: "absolute", left: `${left}%`, top: "0", bottom: "0", borderLeft: `1px dashed ${track}` });
  }
  let drawn = 0;
  function blocksThrough(right: number, color: string) {
    if (!settings) return;
    const { count } = settings;
    // Round cumulative zone edges so each block takes its centre's tone and the total stays exact.
    const end = Math.round(right / 100 * count);
    // As on bars, reduce the gap only if the blocks would shrink below one pixel.
    const gapAdjustment = `clamp(-${gap}, (100% - ${count}px) / ${count - 1} - ${gap}, 0px)`;
    for (; drawn < end; drawn++) {
      const block = bar.appendChild(part("block"));
      Object.assign(block.style, { flex: "1", borderRadius: corners, backgroundColor: color });
      if (drawn && gap !== "0px") block.style.marginInlineStart = gapAdjustment;
    }
  }
  tick(min, 0, props.min);
  const stops: string[] = [];
  let left = 0;
  zones.forEach((zone, index) => {
    const right = percent(zone.upto);
    if (right <= left) return;
    if (left === 0) gridEdge(left);
    gridEdge(right);
    if (scale.track !== "one_colour") {
      const color = zone.tone ? ctx.color(zone.tone) : automaticColor(ctx, index, zones.length);
      if (settings) blocksThrough(right, color);
      else if (blocks) {
        const block = bar.appendChild(part("block"));
        const width = right - left;
        // Take the gap from this zone so its far edge still lines up with its tick.
        const gap = left === 0 ? "0px" : `min(2px, ${width / 2}%)`;
        Object.assign(block.style, { width: `calc(${width}% - ${gap})`, marginLeft: gap, backgroundColor: color });
      } else {
        if (!stops.length) stops.push(`${color} 0%`);
        stops.push(`${color} ${(left + right) / 2}%`);
        // A picked maximum can extend beyond the last authored zone.
        if (index === zones.length - 1 && right < 100) stops.push(`${color} ${right}%`, `${track} ${right}%`);
      }
    }
    const label = labels.appendChild(part("zone"));
    label.dir = "auto";
    label.textContent = ctx.text(zone.label);
    const emphasize = index === active && scale.your_zone_label !== "same_as_others";
    Object.assign(label.style, {
      width: `${right - left}%`, flex: "none", ...(value === undefined ? { overflowWrap: "anywhere" } : wordWrap),
      opacity: emphasize ? "1" : "0.55", fontWeight: emphasize ? "700" : "400",
    });
    tick(Math.min(max, zone.upto), right, right === 100 ? props.max : undefined);
    left = right;
  });
  if (settings) blocksThrough(100, track);
  else if (blocks && left < 100) {
    const remainder = bar.appendChild(part("remainder"));
    Object.assign(remainder.style, { flex: "1", backgroundColor: track });
  }
  if (left < 100 && max > min) tick(max, 100, props.max);
  if (stops.length) bar.style.backgroundImage = `linear-gradient(to right, ${stops.join(", ")})`;
  if (scale.zone_messages?.length) {
    const row = scale.zone_messages.find(row => row.zone === active);
    drawZoneMessage(ctx, row && !isClearedPick(ctx, value) ? row.message : undefined);
  }
  return { frame };
});
