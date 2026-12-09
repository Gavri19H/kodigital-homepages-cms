import { contrastRatioAA, FUNNEL_TOKEN_ROLES } from "../../../designs/theme";
import { registerDrawer, visualRoot, type VisualCtx } from "./core";

const tones = ["good", "mid", "line", "highlight"] as const;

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

// The browser resolves palette names, currentColor and part overrides to sRGB.
function backgroundHex(style: CSSStyleDeclaration): string {
  const colour = style.backgroundColor;
  const rgb = /^rgb\((\d+),\s*(\d+),\s*(\d+)\)$/.exec(colour);
  return rgb ? "#" + rgb.slice(1).map(channel => Number(channel).toString(16).padStart(2, "0")).join("") : colour;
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
  const up = bars?.direction === "up";
  const behindLabel = bars?.direction === "behind_label";
  const shares = bars?.shares ?? false;
  const ticks = bars?.tick === true;
  const items = (bars?.items ?? []).flatMap(item => {
    const label = ctx.text(item.label);
    const value = ctx.value(item.value);
    const nonnumeric = value === undefined && fill.show === "number" ? ctx.nonnumericLabel(item.value) : undefined;
    if (value === undefined && !label.trim() && !nonnumeric) return [];
    return [{ label, value, ref: item.value, nonnumeric }];
  });

  const count = items.length;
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
  const showPercent = fill.show === "percent";
  const showTip = fill.show !== "none";
  const numbers = fill.show === "number" ? new Intl.NumberFormat(document.documentElement.lang || undefined) : undefined;
  const percents = showPercent ? percentLabels(fractions, shares && !loading) : [];
  // Bar tips display each item's value. Keep a separate, explicitly authored end counter.
  if (showPercent || (showTip && !ctx.props.end)) root.querySelector("[data-lg-dyn-count]")?.setAttribute("hidden", "");
  const chart = div(root);
  chart.setAttribute("data-lg-dyn-bars", behindLabel ? "behind_label" : "");
  Object.assign(chart.style, {
    display: "flex", flexDirection: up ? "row" : "column", gap: "var(--lg-space-sm)", color: ctx.color("labels"),
  });
  const trackColor = ctx.color("track");
  const rtl = numbers && !up && !behindLabel && getComputedStyle(chart).direction === "rtl";
  const length = up ? "height" : "width";
  const rows = items.map(({ label, nonnumeric }, i) => {
    const item = div(chart);
    item.style.minWidth = "0";
    const name = div(item);
    name.textContent = label;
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
      tick.hidden = true;
    }

    const track = div(item);
    Object.assign(track.style, {
      display: "flex", flexDirection: up ? "column-reverse" : "row", alignItems: "center",
      backgroundColor: trackColor, borderRadius: "var(--lg-radius-full)",
    });
    if (up) {
      item.style.flex = "1";
      item.style.textAlign = "center";
      item.appendChild(name); // Keep all tracks on one baseline above their wrapping labels.
      Object.assign(track.style, { width: "min(100%, var(--lg-space-xl))", height: "8em", marginInline: "auto" });
      if (showPercent) track.style.marginTop = "1.5em";
    } else if (behindLabel) {
      // The wrapping label and value size the row. Its track covers that entire box.
      Object.assign(item.style, {
        position: "relative", isolation: "isolate", display: "flex", alignItems: "center",
        gap: "var(--lg-space-xs)", padding: "var(--lg-space-xs) var(--lg-space-sm)",
      });
      Object.assign(name.style, { flex: "1", minWidth: "0" });
      Object.assign(track.style, { position: "absolute", inset: "0", zIndex: "-1", opacity: "0.24" });
    } else {
      track.style.height = "var(--lg-space-sm)";
      if (showPercent) Object.assign(track.style, { marginBlock: "var(--lg-space-sm)", marginInlineEnd: "5ch" });
    }

    const bar = div(track);
    Object.assign(bar.style, {
      flex: "none", [up ? "width" : "height"]: "100%", borderRadius: "inherit",
      backgroundColor: count === 1
        ? singleBarColour(ctx, root, !loading && fractions[i]! > 0)
        : ctx.color(tones[i % tones.length]!),
    });
    if (loading) ensureLoaderContrast(bar, track);
    const tip = showTip ? div(numbers || behindLabel ? item : track) : undefined;
    if (tip) {
      if (numbers) {
        tip.setAttribute("data-lg-dyn-bar-value", "");
        if (nonnumeric !== undefined) tip.textContent = nonnumeric;
      }
      if (behindLabel) {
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
        tip.style.flex = "none";
        tip.style[up ? "marginBottom" : "marginInlineStart"] = "var(--lg-space-xs)";
      }
    }
    return { bar, tip, tick, lastShown: undefined as number | undefined };
  });

  return {
    frame(t) {
      rows.forEach((row, i) => {
        const { bar, tip, tick } = row;
        const progress = Math.min(1, Math.max(0, (t * (count + 1) - i) / 2));
        const filledPercent = fractions[i]! * progress * 100;
        bar.style[length] = `${filledPercent}%`;
        if (tick) {
          // The tick replaces this bar's number once the bar has filled.
          tick.hidden = progress < 1;
          if (tip) tip.hidden = !tick.hidden;
        }
        if (!tip) return;
        if (numbers && !up && !behindLabel) {
          tip.style.insetInlineStart = bar.style[length];
          tip.style.transform = `translateX(${rtl ? "" : "-"}${filledPercent}%)`;
        }
        const { value, ref } = items[i]!;
        // Cap each moving percentage at its apportioned final share.
        const shown = showPercent ? (progress === 1 ? percents[i]! : Math.min(percents[i]!, Math.round(filledPercent)))
          : value === undefined ? undefined : value * progress;
        if (shown === undefined || shown === row.lastShown) return;
        tip.textContent = showPercent ? ctx.format(shown / 100, undefined, "percent", `${shown}%`)
          : ctx.format(shown, ref, undefined, numbers!.format(Number.isInteger(value) ? Math.round(shown) : shown));
        row.lastShown = shown;
      });
    },
  };
});
