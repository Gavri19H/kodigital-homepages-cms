import { contrastRatioAA, FUNNEL_TOKEN_ROLES } from "../../../designs/theme";
import { conditionMet } from "../../../runtime/dependencies";
import { registerDrawer, visualRoot, type VisualCtx } from "./core";

const tones = ["good", "mid", "line", "highlight"] as const;
const columnHeightEm = 8;
type Bars = NonNullable<VisualCtx["props"]["bars"]>;

function singleBarColour(ctx: VisualCtx, root: HTMLElement, showsValue: boolean): string {
  if (ctx.host.closest("[data-lg-rank-colour]")) return ctx.color("line");
  const fill = ctx.color("fill");
  if (!showsValue) return fill;
  // A value needs ink against the track. Retain a chosen fill or the part's own colour.
  const automaticFill = getComputedStyle(root).getPropertyValue("--lg-dyn-ink-wash").trim() || "var(--lg-primary-wash)";
  const partColour = root.style.getPropertyValue("--lg-dyn-visual-line");
  return partColour || fill === automaticFill ? ctx.color("line") : fill;
}

function percentLabels(fractions: number[], shares: boolean): number[] {
  const exact = fractions.map(fraction => fraction * 100);
  if (!shares) return exact.map(Math.round);

  // Give the leftover percentage points to the largest remainders. Bar lengths
  // keep their full precision while the displayed whole shares add up to 100.
  const labels = exact.map(Math.floor);
  const remaining = 100 - labels.reduce((sum, label) => sum + label, 0);
  const remainders = exact.map((value, index) => ({ index, remainder: value - labels[index]! }));
  remainders.sort((a, b) => b.remainder - a.remainder);
  for (const { index } of remainders.slice(0, remaining)) labels[index] = labels[index]! + 1;
  return labels;
}

function div(parent: HTMLElement): HTMLDivElement {
  return parent.appendChild(document.createElement("div"));
}

function segmentBar(track: HTMLElement, bar: HTMLElement, count: number, gap: string, corners: string, up: boolean) {
  const empty = track.style.backgroundColor;
  const { backgroundColor: fill, backgroundImage: gradient } = bar.style;
  // The cells own the paint so the gaps show the surface behind the track.
  track.style.backgroundColor = "transparent";
  Object.assign(bar.style, {
    display: "flex", flexDirection: track.style.flexDirection, gap, width: "100%", height: "100%",
    backgroundColor: "transparent", backgroundImage: "none",
  });
  // Give back only the gap space needed to keep a pixel per cell on a short track.
  const extent = up ? `${columnHeightEm}em` : "100%";
  const gapAdjustment = `clamp(-${gap}, (${extent} - ${count}px) / ${count - 1} - ${gap}, 0px)`;
  const cells = Array.from({ length: count }, (_, index) => {
    const cell = div(bar);
    cell.setAttribute("data-lg-dyn-bar-seg", "");
    Object.assign(cell.style, { flex: "1", borderRadius: corners, backgroundColor: empty });
    if (index && gap !== "0px") cell.style[up ? "marginBottom" : "marginInlineStart"] = gapAdjustment;
    return cell;
  });
  let filled = 0;
  return (fraction: number) => {
    const next = Math.round(fraction * count);
    for (let i = Math.min(filled, next); i < Math.max(filled, next); i++) {
      const cell = cells[i]!;
      if (i < next) cell.setAttribute("data-lg-dyn-filled", "");
      else cell.removeAttribute("data-lg-dyn-filled");
      cell.style.backgroundColor = i < next ? fill : empty;
      if (gradient) cell.style.backgroundImage = i < next ? gradient : "none";
    }
    filled = next;
  };
}

function drawLabel(name: HTMLElement, label: string, item: Bars["items"][number], ctx: VisualCtx): void {
  const style = ctx.props.bars?.icon;
  if (!item.icon || (style !== "plain" && style !== "circle")) {
    name.textContent = label;
    return;
  }
  // Keep the glyph with its words when a tick or an end-of-row value shares the label row.
  const group = name.appendChild(document.createElement("span"));
  Object.assign(group.style, {
    display: "inline-flex", alignItems: "center", gap: "var(--lg-space-xs)", minWidth: "0", maxWidth: "100%",
  });
  const icon = group.appendChild(document.createElement("span"));
  icon.setAttribute("data-lg-dyn-bar-icon", style);
  icon.setAttribute("aria-hidden", "true");
  Object.assign(icon.style, { display: "inline-grid", placeItems: "center", flex: "none", color: ctx.color("labels") });
  if (style === "circle") Object.assign(icon.style, {
    width: "1.75em", height: "1.75em", borderRadius: "50%", backgroundColor: ctx.color("track"),
  });
  if (item.icon_svg) icon.innerHTML = item.icon_svg; // Supplied only by the Button catalogue in the public projection.
  else icon.textContent = item.icon;
  group.appendChild(document.createElement("span")).textContent = label;
}

function placeInsideTrack(track: HTMLElement, bar: HTMLElement, tip: HTMLElement, up: boolean): void {
  // Overlay the fill origin. A tiny or empty fill still leaves room for the value on the track.
  track.appendChild(tip);
  Object.assign(track.style, { display: "grid", gridTemplateColumns: "minmax(0, 1fr)" });
  Object.assign(bar.style, { gridArea: "1 / 1", alignSelf: "end", justifySelf: "start" });
  Object.assign(tip.style, {
    gridArea: "1 / 1", alignSelf: up ? "end" : "center", justifySelf: up ? "center" : "start",
    margin: "0.15em", paddingInline: "0.2em", borderRadius: "inherit", backgroundColor: "inherit",
  });
  track.style.height = "auto";
  track.style.minHeight = up ? `${columnHeightEm}em` : "1.6em";
  if (up) Object.assign(track.style, { width: "fit-content", minWidth: "min(100%, var(--lg-space-xl))", maxWidth: "100%" });
}

// The browser resolves palette names, currentColor and part overrides to sRGB.
function backgroundHex(style: CSSStyleDeclaration): string {
  const colour = style.backgroundColor;
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(colour);
  return rgb ? "#" + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, "0")).join("") : colour;
}

function readableOnTrack(bar: HTMLElement, track: HTMLElement): boolean {
  const contrast = contrastRatioAA(backgroundHex(getComputedStyle(bar)), backgroundHex(getComputedStyle(track)));
  // Colours the browser cannot resolve to sRGB here are left as drawn.
  return !contrast || contrast.ratio >= 3;
}

function ensureLoaderContrast(bar: HTMLElement, track: HTMLElement): void {
  const theme = getComputedStyle(track);
  const background = backgroundHex(theme);
  const fill = backgroundHex(getComputedStyle(bar));
  const contrast = contrastRatioAA(fill, background);
  if (!contrast || contrast.ratio >= 3) return;

  function contrastingSwatch(against: string, properties: string[]): string | undefined {
    for (const property of properties) {
      const colour = theme.getPropertyValue(property).trim();
      if ((contrastRatioAA(colour, against)?.ratio ?? 0) >= 3) return colour;
    }
  }
  const ink = contrastingSwatch(background, ["--lg-dyn-ink-wash", "--lg-primary"]);
  if (ink) {
    bar.style.backgroundColor = ink;
    return;
  }
  // When both fill inks blend into the track, keep the fill. Try the theme's
  // muted track colour, then its ink on the wash or another readable swatch.
  const surface = contrastingSwatch(fill, ["--lg-dyn-role-text_muted", "--lg-dyn-ink-on-wash",
    ...FUNNEL_TOKEN_ROLES.map(role => `--lg-dyn-role-${role}`)]);
  if (surface) track.style.backgroundColor = surface;
}

registerDrawer("bars", ctx => {
  const { bars, fill, max } = ctx.props;
  const segments = bars?.look === "segments" ? bars.segments : undefined;
  const up = bars?.direction === "up";
  const behindLabel = bars?.direction === "behind_label";
  const shares = bars?.shares ?? false;
  const ticks = bars?.tick === true;
  let answers: Readonly<Record<string, unknown>> | undefined;
  const effects = ctx.chart && ctx.effects;
  const options = ctx.chart ?? {};
  const candidates = (bars?.items ?? []).flatMap(item => {
    const visible = !item.conditional || conditionMet(item.conditional, answers ??= ctx.answers());
    if (!visible && !(effects && options.bar_min)) return [];
    const label = ctx.text(item.label);
    const value = ctx.value(item.value);
    const nonnumeric = value === undefined && fill.show === "number" ? ctx.nonnumericLabel(item.value) : undefined;
    if (value === undefined && !label.trim() && !nonnumeric) return [];
    return [{ item, label, value, nonnumeric, visible }];
  });
  const items = effects ? effects.selectBars(candidates, ctx, options) : candidates;
  const count = items.length;
  const timing = effects?.barTiming(options, count);
  if (bars?.number_headline_follows) ctx.publishShownCount(count);
  const loading = fill.mode === "time";
  // A lone value has no peer for comparison. On a 0–100 scale the Studio's 50 fills half the track.
  const chartMax = shares ? 0 : ctx.value(max) ?? (count === 1 ? 100 : 0);
  const maximum = Math.max(0, chartMax, ...items.map(item => item.value ?? 0));
  // Scaling first also keeps the sum finite for very large picked values.
  const relative = items.map(item => maximum > 0 ? Math.max(0, item.value ?? 0) / maximum : 0);
  const total = relative.reduce((sum, value) => sum + value, 0);
  const shareCount = items.filter(item => item.nonnumeric === undefined).length;
  const fractions = relative.map((value, index) => {
    if (loading) return 1;
    if (!shares) return value;
    return total > 0 ? value / total : items[index]!.nonnumeric === undefined ? 1 / shareCount : 0;
  });

  const root = visualRoot(ctx.host);
  if (bars?.chart) {
    const chart = div(root);
    Object.assign(chart.style, { width: "min(100%, 12rem)", aspectRatio: "1", borderRadius: "50%", margin: "auto" });
    if (bars.chart === "donut") chart.style.maskImage = "radial-gradient(circle, transparent 38%, black 39%)";
    const colours = items.map(({ item }, index) =>
      effects?.barColour(options, item, index, count) || ctx.color(tones[index % tones.length]!));
    let end = 0;
    const slices = items.map(({ label, value }, index) => {
      const line = div(root);
      line.textContent = [label, ctx.format(value, items[index]!.item.value)].filter(Boolean).join(" · ");
      line.style.borderInlineStart = "0.75rem solid " + colours[index];
      line.style.paddingInlineStart = "0.5rem";
      const start = end;
      end += total > 0 ? relative[index]! / total * 100 : 100 / count;
      return colours[index] + " " + start + "% " + end + "%";
    });
    chart.style.background = slices.length ? "conic-gradient(" + slices.join(",") + ")" : ctx.color("track");
    return { frame(t) { chart.style.opacity = String(t); } };
  }
  let gap = "", corners = "";
  if (segments) {
    const style = getComputedStyle(root);
    gap = style.getPropertyValue("--lg-dyn-visuals-segment-gap").trim() || `${segments.gap_px}px`;
    corners = style.getPropertyValue("--lg-dyn-visuals-segment-corners").trim() || `${segments.corner_px}px`;
  }
  const showPercent = fill.show === "percent";
  const showTip = fill.show !== "none";
  // A moving percent beside the fill otherwise reserves 5ch of the track, even on a single loader.
  const fullLoader = options.bar_gradient && loading && count === 1 && !up && !behindLabel;
  const position = showTip ? bars?.value_position ?? (fullLoader ? "end_row" : undefined) : undefined;
  const aboveColumn = up && position === "above_bar";
  const columnGrid = aboveColumn || (up && position === "inside_bar");
  const numbers = fill.show === "number" ? new Intl.NumberFormat(document.documentElement.lang || undefined) : undefined;
  const percents = showPercent ? percentLabels(fractions, shares && !loading) : [];
  // Apportion tied remainders in authored order, then draw by rank. Unresolved values follow the numeric ones.
  const order = items.map((_, index) => index);
  if (!effects && bars?.sort === "biggest_first") {
    order.sort((a, b) => (items[b]!.value ?? -Infinity) - (items[a]!.value ?? -Infinity) || a - b);
  }
  // Bar tips display each item's value. Keep a separate, explicitly authored end counter.
  if (showPercent || (showTip && !ctx.props.end)) root.querySelector("[data-lg-dyn-count]")?.setAttribute("hidden", "");
  const chart = div(root);
  chart.setAttribute("data-lg-dyn-bars", behindLabel ? "behind_label" : "");
  Object.assign(chart.style, {
    display: "flex", flexDirection: up ? "row" : "column", gap: "var(--lg-space-sm)", color: ctx.color("labels"),
  });
  // Shared rows keep the columns on one scale when a formatted value wraps.
  if (columnGrid) Object.assign(chart.style, {
    display: "grid", gridAutoFlow: "column", gridAutoColumns: "minmax(0, 1fr)",
    gridTemplateRows: aboveColumn ? "auto auto auto" : "auto auto", rowGap: "0",
  });
  const trackColor = ctx.color("track");
  const movingNumber = numbers && !up && !behindLabel && !position;
  const rtl = movingNumber && getComputedStyle(chart).direction === "rtl";
  const length = up ? "height" : "width";
  const rows = order.map((index, rank) => {
    const source = items[index]!;
    const item = div(chart);
    item.style.minWidth = "0";
    // A value outside a behind-label bar needs a separate box for the shaded label and track.
    const body = behindLabel && (position === "end_row" || position === "above_bar") ? div(item) : item;
    const name = div(body);
    drawLabel(name, source.label, source.item, ctx);
    name.style.overflowWrap = "anywhere";
    if (!behindLabel) name.style[up ? "marginBlockStart" : "marginBlockEnd"] = "var(--lg-space-xs)";
    let tick: HTMLDivElement | undefined;
    if (ticks) {
      // "Tick when full": the label row ends with a tick in the theme's good colour.
      name.style.display = "flex";
      name.style.justifyContent = "space-between";
      name.style.gap = "var(--lg-space-xs)";
      tick = div(name);
      tick.setAttribute("data-lg-dyn-bar-tick", "");
      tick.setAttribute("aria-hidden", "true");
      tick.textContent = "\u2713";
      tick.style.color = ctx.color("good");
      // Keep the finished glyph's line box and wrapping even while the tick
      // is hidden. The tick can be taller than the label's own font.
      tick.style.display = "block";
      tick.style.visibility = "hidden";
      tick.hidden = true;
    }

    const track = div(body);
    Object.assign(track.style, {
      display: "flex", flexDirection: up ? "column-reverse" : "row", alignItems: "center",
      backgroundColor: trackColor, borderRadius: "var(--lg-radius-full)",
    });
    if (up) {
      item.style.flex = "1";
      item.style.textAlign = "center";
      item.appendChild(name); // Keep all tracks on one baseline above their wrapping labels.
      Object.assign(track.style, { width: "min(100%, var(--lg-space-xl))", height: `${columnHeightEm}em`, marginInline: "auto" });
      if (columnGrid) {
        Object.assign(item.style, { display: "grid", gridRow: aboveColumn ? "span 3" : "span 2", gridTemplateRows: "subgrid", rowGap: "0" });
        // Each track keeps its row when a completion tick hides the value above it.
        track.style.gridRow = aboveColumn ? "2" : "1";
        name.style.gridRow = aboveColumn ? "3" : "2";
      }
      if (showPercent && !position) track.style.marginTop = "1.5em";
    } else if (behindLabel) {
      // The wrapping label and value size the row. Its track covers that entire box.
      Object.assign(body.style, {
        position: "relative", isolation: "isolate", display: "flex", alignItems: "center",
        gap: "var(--lg-space-xs)", padding: "var(--lg-space-xs) var(--lg-space-sm)",
      });
      Object.assign(name.style, { flex: "1", minWidth: "0" });
      Object.assign(track.style, { position: "absolute", inset: "0", zIndex: "-1", opacity: "0.24" });
    } else {
      track.style.height = "var(--lg-space-sm)";
      if (showPercent && !position) Object.assign(track.style, { marginBlock: "var(--lg-space-sm)", marginInlineEnd: "5ch" });
    }

    const bar = div(track);
    Object.assign(bar.style, {
      flex: "none", [up ? "width" : "height"]: "100%", borderRadius: "inherit",
      backgroundColor: count === 1
        ? singleBarColour(ctx, root, !loading && fractions[index]! > 0)
        : ctx.color(tones[rank % tones.length]!),
    });
    const pickedColour = effects?.barColour(options, source.item, rank, count);
    if (options.bar_gradient && effects) bar.style.backgroundImage = effects.barGradient(options, up);
    else if (pickedColour) bar.style.backgroundColor = pickedColour;
    else if (loading) ensureLoaderContrast(bar, track);
    else if (count === 1 && fractions[index]! > 0 && !ctx.host.closest("[data-lg-rank-colour]")) {
      // A kept theme fill can be as pale as the track (walk 27: wash on a light track), so the value never shows.
      // Below 3:1 the value takes the theme's line ink, then the loader's readable swatches.
      if (!readableOnTrack(bar, track)) {
        bar.style.backgroundColor = ctx.color("line");
        ensureLoaderContrast(bar, track);
      }
    }
    const tip = showTip ? div(position || numbers || behindLabel ? item : track) : undefined;
    if (tip) {
      if (numbers) {
        tip.setAttribute("data-lg-dyn-bar-value", "");
        if (source.nonnumeric !== undefined) tip.textContent = source.nonnumeric;
      }
      if (position) {
        tip.setAttribute("data-lg-dyn-bar-position", position);
        tip.style.overflowWrap = "anywhere";
      }
      if (position === "end_row") {
        const labelRow = behindLabel ? item : name;
        labelRow.appendChild(tip);
        Object.assign(labelRow.style, { display: "flex", alignItems: "center", gap: "var(--lg-space-xs)" });
        if (up) labelRow.style.flexWrap = "wrap";
        if (behindLabel) Object.assign(body.style, { flex: "1", minWidth: "0" });
        Object.assign(tip.style, { marginInlineStart: "auto", maxWidth: up ? "100%" : "50%", textAlign: "end" });
      } else if (position === "above_bar") {
        item.appendChild(behindLabel ? body : track);
        tip.style.marginBlockEnd = "var(--lg-space-xs)";
        if (up) {
          item.appendChild(name);
          Object.assign(tip.style, { gridRow: "1", alignSelf: "end", position: "relative", zIndex: "1" });
        }
        if (tick) {
          // Only temporary values float. Keep the column's moving tip anchored
          // to the empty first grid row, or use the label's end above the track.
          item.style.position = "relative";
          tip.style.position = "absolute";
          if (up) Object.assign(tip.style, { gridRowEnd: "2", insetInline: "0", bottom: "0" });
          else Object.assign(tip.style, {
            insetInlineEnd: behindLabel ? "var(--lg-space-sm)" : "0",
            ...(behindLabel ? { bottom: "0" } : { transform: "translateY(calc(-100% - var(--lg-space-xs)))" }),
            zIndex: "1", backgroundColor: trackColor,
          });
        }
      } else if (position === "inside_bar" && !behindLabel) {
        placeInsideTrack(track, bar, tip, up);
        if (segments) tip.style.backgroundColor = track.style.backgroundColor;
      } else if (behindLabel) {
        Object.assign(tip.style, { maxWidth: "50%", overflowWrap: "anywhere", textAlign: "end" });
      } else if (numbers) {
        // A chosen unit, date or choice label gets its own wrapping row.
        Object.assign(tip.style, {
          position: "relative", width: "max-content", maxWidth: "100%", overflowWrap: "anywhere",
          marginBlock: "var(--lg-space-xs)", marginInline: up ? "auto" : "0",
        });
        if (up) item.appendChild(name);
      } else {
        // This sibling follows the tip even while the fill is moving.
        if (segments) {
          track.style.position = "relative";
          tip.style.position = "absolute";
        }
        tip.style.flex = "none";
        tip.style[up ? "marginBottom" : "marginInlineStart"] = "var(--lg-space-xs)";
      }
    }
    effects?.sizeTrack(track, options, bars?.direction ?? "across", position === "inside_bar");
    const fillSegments = segments && segmentBar(track, bar, segments.count, gap, corners, up);
    const countUp = tip && numbers && source.value !== undefined
      ? ctx.countUp?.(tip, ctx.format(source.value, source.item.value, undefined, numbers.format(source.value))) : undefined;
    return { index, bar, tip, tick, countUp, fillSegments, lastShown: undefined as number | undefined };
  });

  const start = effects ? ctx.value(ctx.props.start) ?? 0 : 0;
  const startPercent = maximum > 0 ? 100 * Math.min(1, Math.max(0, start / maximum)) : 0;
  return {
    seconds: timing?.seconds,
    frame(t, _refreshing, elapsed = t) {
      rows.forEach((row, rank) => {
        const { index, bar, tip, tick } = row;
        const progress = timing?.progress(elapsed, rank, ctx.ease) ?? Math.min(1, Math.max(0, (t * (count + 1) - rank) / 2));
        const endPercent = fractions[index]! * 100;
        const filledPercent = startPercent ? startPercent + (endPercent - startPercent) * progress : fractions[index]! * progress * 100;
        if (row.fillSegments) {
          row.fillSegments(progress === 1 ? fractions[index]! : filledPercent / 100);
          if (tip && showPercent && !position && !behindLabel) tip.style[up ? "bottom" : "insetInlineStart"] = `${filledPercent}%`;
        } else bar.style[length] = `${filledPercent}%`;
        if (tick) {
          // The tick replaces this bar's number once the bar has filled.
          tick.hidden = progress < 1;
          tick.style.visibility = tick.hidden ? "hidden" : "";
          if (tip) tip.hidden = !tick.hidden;
        }
        if (!tip) return;
        if (aboveColumn) tip.style.transform = `translateY(${columnHeightEm * (1 - filledPercent / 100)}em)`;
        if (movingNumber) {
          tip.style.insetInlineStart = row.fillSegments ? `${filledPercent}%` : bar.style[length];
          tip.style.transform = `translateX(${rtl ? "" : "-"}${filledPercent}%)`;
        }
        if (row.countUp) {
          row.countUp(progress);
          return;
        }
        const { value, item } = items[index]!;
        // Cap each moving percentage at its apportioned final share.
        const shown = showPercent ? (progress === 1 ? percents[index]! : startPercent > endPercent
          ? Math.max(percents[index]!, Math.round(filledPercent)) : Math.min(percents[index]!, Math.round(filledPercent)))
          : value === undefined ? undefined : start + (value - start) * progress;
        if (shown === undefined || shown === row.lastShown) return;
        tip.textContent = showPercent ? ctx.format(shown / 100, undefined, "percent", `${shown}%`)
          : ctx.format(shown, item.value, undefined, numbers!.format(Number.isInteger(value) ? Math.round(shown) : shown));
        row.lastShown = shown;
      });
    },
  };
});
