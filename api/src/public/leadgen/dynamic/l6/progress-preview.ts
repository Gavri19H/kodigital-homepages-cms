// W2-I: the editor's preview pane runs no visitor script, so the frame's dyn progress host
// (frame.ts renderProgressRegion: <div class="lg-progress" data-lg-dyn-progress>) stayed empty there and
// only Back showed. This draws, on the server, the same bars client/progress.ts draws for one screen.
// Only the admin previews call it; visitor pages keep the empty host the progress pack fills.
import { escapeHtml } from "../../../../editor/sanitize";
import { progressColours, stepLabelColours } from "./progress-colours";
import { fillSpans } from "../shared/variables";
import { headerCount, progressVisibility, type ProgressSettings } from "./progress-types";

// client/core.ts themeColor: the computed `--lg-dyn-visuals-<token>`, or its palette default when the page
// declares none. A palette name reads its funnel variable, "text" is currentColor, a colour is used as is.
const paletteDefaults = { line: "primary", labels: "text", track: "border" } as const;
type Token = keyof typeof paletteDefaults;
export type PreviewColours = Partial<Record<Token | "active" | "upcoming", string>>;

function colour(token: Token, colours: PreviewColours | undefined): string {
  const name = colours?.[token]?.trim() || paletteDefaults[token];
  if (name === "text") return "currentColor";
  return /^[a-z][a-z-]*$/.test(name) ? `var(--lg-${name})` : name;
}

function css(entries: Record<string, string>): string {
  return Object.entries(entries).map(([key, value]) => `${key}:${value}`).join(";");
}

function bar(height: string, done: number, total: number, colours: PreviewColours | undefined, cornerPx = 999, on = false): string {
  const track = css({
    width: "100%", height, "border-radius": `${cornerPx}px`, overflow: "hidden", "background-color": colour("track", colours),
  });
  const fill = css({
    height: "100%", "border-radius": "inherit", "background-color": colour("line", colours),
    width: `${total ? done / total * 100 : 0}%`,
  });
  const state = on ? " data-lg-step-on" : "";
  return `<div data-lg-progress-track${state} style="${escapeHtml(track)}"><div data-lg-progress-fill${state} style="${escapeHtml(fill)}"></div></div>`;
}

function positionsOf(screens: readonly string[], ids: readonly string[]): number[] {
  return screens.flatMap((id, i) => ids.includes(id) ? [i] : []);
}

function stepPassed(positions: number[], end: number): boolean {
  const last = positions[positions.length - 1];
  return last !== undefined && last < end;
}

export type DynProgressPreview = { inner: string; attrs: Record<string, string>; hidden: boolean };

/**
 * The visitor drawing of a `dyn_sections` / `dyn_counter` frame progress host on `current`.
 * `screens` are the funnel's screen ids in visitor order with pop-ups left out.
 */
export function dynProgressPreview(
  style: "dyn_sections" | "dyn_counter", settings: ProgressSettings | undefined, screens: readonly string[],
  current: string, colours?: PreviewColours, counterNumber?: number, thickness?: string, hideNames = false,
): DynProgressPreview {
  const position = screens.indexOf(current);
  const height = thickness === "s" ? "4px" : thickness === "l" ? "12px" : undefined;
  const bySteps = settings?.fill?.fills === "steps_passed";
  const attrs: Record<string, string> = { role: "progressbar", "aria-valuemin": "0" };
  if (style === "dyn_sections") {
    const sections = settings?.sections ?? {
      segments: [{ label: "Progress", screens: [...screens] }], hide_on: [], hide_unmapped: false,
    };
    const look = sections.look === "segments" ? sections : undefined;
    const centred = look?.label === "centred";
    const segments = sections.segments.map(segment => ({ segment, positions: positionsOf(screens, segment.screens) }));
    const total = segments.reduce((sum, { positions }) => sum + positions.length, 0);
    const allMissing = total === 0 && sections.segments.some(segment => segment.screens.length > 0);
    const active = segments.findIndex(({ positions }) => positions.includes(position));
    const hidden = position < 0 || sections.hide_on.includes(current) || (active < 0 && sections.hide_unmapped && !allMissing);
    const end = position + (sections.count_current ? 1 : 0);

    function renderLabel(text: string, isActive: boolean, earlier = false) {
      if (hideNames) return "";
      const on = isActive || earlier;
      const ink = stepLabelColours(on, colour("labels", colours), colours);
      const style = css({
        "flex-grow": "1", "overflow-wrap": "anywhere", "font-size": "10px", "text-transform": "uppercase",
        "letter-spacing": ".5px", color: ink.color,
        "font-weight": isActive ? "700" : earlier ? "600" : "500", opacity: ink.opacity,
        ...(centred && { "text-align": "center", "margin-bottom": "4px" }),
      });
      const state = on ? " data-lg-step-on" : centred ? " hidden" : "";
      return `<div data-lg-progress-label${state} style="${escapeHtml(style)}">${escapeHtml(text)}</div>`;
    }

    let done = 0;
    let activeLabel = "";
    const cells = segments.map(({ segment, positions }, i) => {
      const text = segment.spans ? fillSpans(segment.label, segment.spans, () => undefined) : segment.label;
      if (i === active) activeLabel = text;
      const completed = positions.filter(p => p < end).length;
      const filled = bySteps ? Number(stepPassed(positions, end)) : completed;
      done += filled;
      const earlier = completed > 0 && (active < 0 || i < active);
      const cell = css({ flex: "1 1 0", "min-width": "0", display: "flex", "flex-direction": "column", gap: "4px" });
      return `<div data-lg-dyn-seg style="${escapeHtml(cell)}">${centred ? "" : renderLabel(text, i === active, earlier)}` +
        bar(height ?? "5px", filled, bySteps ? 1 : positions.length, colours, look?.corner_px, i === active || earlier) + `</div>`;
    });
    attrs["aria-valuemax"] = String(bySteps ? segments.length : total);
    attrs["aria-label"] = activeLabel || "Progress";
    attrs["aria-valuenow"] = String(done);
    const centredLabel = centred ? renderLabel(activeLabel, active >= 0) : "";
    const row = css({ display: "flex", gap: `${look?.gap_px ?? 8}px` });
    return { inner: `${centredLabel}<div style="${escapeHtml(row)}">${cells.join("")}</div>`, attrs, hidden };
  }
  const steps = bySteps ? settings?.sections?.segments.map(segment => positionsOf(screens, segment.screens)) ?? [] : [];
  const authored = headerCount(settings?.counter, position + 1, screens.length, counterNumber);
  const total = authored?.total ?? (steps.length || screens.length);
  const countCurrent = bySteps && settings?.sections?.count_current ? 1 : 0;
  const { hideCount, hideBar, hideRow } = progressVisibility(settings, current);
  const hidden = position < 0 || hideRow;
  const n = authored?.current ?? (steps.length ? steps.filter(positions => stepPassed(positions, position + countCurrent)).length : position + 1);
  attrs["aria-valuemax"] = String(total);
  attrs["aria-label"] = "Progress";
  attrs["aria-valuenow"] = String(n);
  const inner = (hideCount ? "" : `<div data-lg-dyn-counter style="text-align:right;margin-bottom:4px">` +
    `<span style="font-weight:700">${n}</span>` +
    `<span style="${escapeHtml(css({ color: colour("labels", colours) }))}"> / ${total}</span></div>`) +
    (hideBar ? "" : bar(height ?? "6px", n, total, colours));
  return { inner, attrs, hidden };
}

const EMPTY_HOST = /<div class="lg-progress" data-lg-dyn-progress="(dyn_sections|dyn_counter)"><\/div>/;

export function hasEmptyDynProgressHost(pageHtml: string): boolean {
  return EMPTY_HOST.test(pageHtml);
}

/**
 * Fill the first empty dyn progress host of a composed admin preview page, or hide its progress row where the
 * visitor's is hidden (the edited screen is not in this version, or progress is hidden on it).
 */
export function withDynProgressPreview(
  pageHtml: string, settings: ProgressSettings | undefined, screens: readonly string[], current: string,
  colours?: PreviewColours, counterNumber?: number,
): string {
  const match = pageHtml.match(EMPTY_HOST);
  if (!match || match.index === undefined) return pageHtml;
  const style = match[1] as "dyn_sections" | "dyn_counter";
  const region = pageHtml.lastIndexOf('data-frame-region="progress"', match.index);
  const classes = region < 0 ? "" : pageHtml.slice(pageHtml.lastIndexOf("<", region), region).match(/class="([^"]+)"/)?.[1] ?? "";
  const frame = progressColours(classes, colour("line", colours));
  const thickness = /(?:^|\s)lg-frame-progress--th-([sl])(?:\s|$)/.exec(classes)?.[1];
  const drawn = dynProgressPreview(style, settings, screens, current, {
    ...colours, active: frame.active, upcoming: frame.upcoming, line: frame.line ?? colours?.line,
  }, counterNumber, thickness, /(?:^|\s)lg-frame-progress--no-label(?:\s|$)/.test(classes));
  // client/progress.ts hides the whole row (Back beside it included) and otherwise widens it: auto side
  // margins would shrink the bars to their labels.
  const regionStyle = drawn.hidden ? "display:none" : "width:100%";
  let html = pageHtml;
  if (!drawn.hidden) {
    const attrs = Object.entries(drawn.attrs).map(([key, value]) => ` ${key}="${escapeHtml(value)}"`).join("");
    const host = `<div class="lg-progress" data-lg-dyn-progress="${style}"${attrs}>${drawn.inner}</div>`;
    html = html.slice(0, match.index) + host + html.slice(match.index + match[0].length);
  }
  if (region !== -1) {
    const open = html.lastIndexOf("<", region);
    const close = html.indexOf(">", region);
    let tag = html.slice(open, close);
    tag = /\sstyle="/.test(tag) ? tag.replace(/\sstyle="/, ` style="${regionStyle};`) : tag + ` style="${regionStyle}"`;
    if (drawn.hidden) tag += " hidden";
    html = html.slice(0, open) + tag + html.slice(close);
  }
  if (style === "dyn_counter" && (settings?.counter?.bar_hide_on || settings?.sections)) {
    // The original frame's CSS ties the header to the entire progress region.
    const display = progressVisibility(settings, current).hideCount ? "none" : "inline";
    html = html.replace('<span class="lg-frame-header-counter ', `<span style="display:${display}" class="lg-frame-header-counter `);
  }
  return html;
}
