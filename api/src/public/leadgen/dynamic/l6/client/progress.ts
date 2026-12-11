import type { LgPublicConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { EVENT_DYN_VARS } from "../../shared/actions";
import type { ProgressSettings } from "../progress-types";
import { themeColor } from "./core";
import type { VisualFormatters } from "./pack-text";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime & { l6Text: VisualFormatters };
};

type Screen = { section_public_id: string; display_mode?: "popup" };
type ScreenHeader = { section: string; header?: "hide"; logo?: "hide"; back_button?: "hide" };
type ProgressConfig = {
  sections: Screen[];
  dyn?: { quote?: { progress?: ProgressSettings; flow?: { screens?: ScreenHeader[] } } };
};
type Draw = (position: number, screenId: string, reduced: boolean) => void;

function append(parent: HTMLElement, tag: "div" | "span" = "div"): HTMLElement {
  return parent.appendChild(document.createElement(tag));
}

// Theme › Progress › Colour is stored as the frame's progress.color_role (frame.ts renders it as
// lg-frame-progress--role-<role>). Its classic rule paints .lg-progress-fill, which these bars do not
// use, so the pick never reached them. The frame default (brand_primary) keeps today's Visuals line colour.
const FRAME_DEFAULT_ROLE = "brand_primary";
export function progressFillColour(region: Element): string {
  const role = /(?:^|\s)lg-frame-progress--role-([a-z_]+)(?:\s|$)/.exec(region.className)?.[1];
  const line = themeColor("line");
  return role && role !== FRAME_DEFAULT_ROLE ? `var(--lg-dyn-role-${role}, ${line})` : line;
}

function bar(parent: HTMLElement, height: string, fillColour = themeColor("line")) {
  const track = append(parent);
  Object.assign(track.style, {
    width: "100%", height, borderRadius: "999px", overflow: "hidden", backgroundColor: themeColor("track"),
  });
  const fill = append(track);
  Object.assign(fill.style, { height: "100%", borderRadius: "inherit", backgroundColor: fillColour });
  return (done: number, total: number, reduced: boolean) => {
    fill.style.transition = reduced ? "none" : "width .35s cubic-bezier(.4,0,.2,1)";
    fill.style.width = `${total ? done / total * 100 : 0}%`;
  };
}

// "Hide on these screens": the frame's own display rules (e.g. the back-beside-progress
// flex row) outrank [hidden], so a hidden row also gets an inline display:none (R5-I) --
// unless a showing Back button sits in that row: then only Back stays (W2-A,
// HIDDEN_PROGRESS_ROW_CSS). The engine sets Back's visibility after the screen enters,
// so the inline rule is re-read once that settles.
function hide(region: HTMLElement, hidden: boolean) {
  region.hidden = hidden;
  const apply = () => {
    const backShown = Array.from(region.querySelectorAll<HTMLElement>(".lg-back")).some(back => !back.hidden);
    region.style.display = region.hidden && !backShown ? "none" : "";
  };
  apply();
  void Promise.resolve().then(apply);
}

function screenPositions(screens: Screen[], ids: string[]): number[] {
  // Index the live screens in quote order. Removed screens and pop-ups cannot contribute.
  return screens.flatMap((screen, i) => ids.includes(screen.section_public_id) ? [i] : []);
}

function stepPassed(positions: number[], end: number): boolean {
  const last = positions[positions.length - 1];
  return last !== undefined && last < end;
}

function sectionsProgress(
  host: HTMLElement, region: HTMLElement, screens: Screen[], settings: NonNullable<ProgressSettings["sections"]>,
  config: LgPublicConfig, bySteps: boolean,
): Draw {
  const row = append(host);
  Object.assign(row.style, { display: "flex", gap: "8px" });
  const segments = settings.segments.map(segment => {
    const cell = append(row);
    cell.setAttribute("data-lg-dyn-seg", "");
    Object.assign(cell.style, { flex: "1 1 0", minWidth: "0", display: "flex", flexDirection: "column", gap: "4px" });
    const label = append(cell);
    Object.assign(label.style, {
      flexGrow: "1", overflowWrap: "anywhere", fontSize: "10px", textTransform: "uppercase",
      letterSpacing: ".5px", color: themeColor("labels"),
    });
    const positions = screenPositions(screens, segment.screens);
    return { positions, segment, label, fill: bar(cell, "5px", progressFillColour(region)) };
  });
  const total = segments.reduce((sum, segment) => sum + segment.positions.length, 0);
  // If every saved screen ID has disappeared, keep the named steps visible at zero.
  const allAssignmentsMissing = total === 0 && settings.segments.some(segment => segment.screens.length > 0);
  const hideUnmapped = settings.hide_unmapped && !allAssignmentsMissing;
  host.setAttribute("aria-valuemax", String(bySteps ? segments.length : total));
  return (position, screenId, reduced) => {
    const active = segments.findIndex(segment => segment.positions.includes(position));
    hide(region, position < 0 || settings.hide_on.includes(screenId) || (active < 0 && hideUnmapped));
    if (position < 0) return;

    const end = position + (settings.count_current ? 1 : 0);
    let done = 0;
    segments.forEach(({ positions, segment, label, fill }, i) => {
      const raw = segment.label;
      const text = segment.spans ? window.__LG_DYN__.l6Text.fill(raw, segment.spans, window.__LG_DYN__, config) : raw;
      if (label.textContent !== text) label.textContent = text;
      const completed = positions.filter(p => p < end).length;
      const filled = bySteps ? Number(stepPassed(positions, end)) : completed;
      done += filled;
      const earlier = completed > 0 && (active < 0 || i < active);
      label.style.fontWeight = i === active ? "700" : earlier ? "600" : "500";
      label.style.opacity = i === active || earlier ? "1" : "0.6";
      fill(filled, bySteps ? 1 : positions.length, reduced);
    });
    host.setAttribute("aria-label", segments[active]?.label.textContent || "Progress");
    host.setAttribute("aria-valuenow", String(done));
  };
}

function counterProgress(
  host: HTMLElement, region: HTMLElement, screens: Screen[], hideOn: string[], stepSettings: ProgressSettings["sections"],
): Draw {
  const steps = stepSettings?.segments.map(segment => screenPositions(screens, segment.screens)) ?? [];
  const total = steps.length || screens.length;
  const countCurrent = stepSettings?.count_current ? 1 : 0;
  const counter = append(host);
  counter.setAttribute("data-lg-dyn-counter", "");
  Object.assign(counter.style, { textAlign: "right", marginBottom: "4px" });
  const current = append(counter, "span");
  current.style.fontWeight = "700";
  const suffix = append(counter, "span");
  suffix.style.color = themeColor("labels");
  suffix.textContent = ` / ${total}`;
  const fill = bar(host, "6px", progressFillColour(region));
  host.setAttribute("aria-valuemax", String(total));
  return (position, screenId, reduced) => {
    hide(region, position < 0 || hideOn.includes(screenId));
    if (position < 0) return;
    const n = steps.length
      ? steps.filter(positions => stepPassed(positions, position + countCurrent)).length
      : position + 1;
    current.textContent = String(n);
    host.setAttribute("aria-valuenow", String(n));
    fill(n, total, reduced);
  };
}

function screenHeaderVisibility(header: HTMLElement | null, rows: ScreenHeader[]): Draw {
  // Both frame band names use this wrapper. Its logo and header extras are siblings.
  const logo = header?.querySelector<HTMLElement>("header.lg-header, .lg-frame-logo-fallback");
  // W2-J: the theme's Back button, wherever Page frame › Back button › Where puts it
  // (in the header, beside the progress, inside or below the card, in the footer).
  const backs = Array.from(document.querySelectorAll<HTMLElement>('[data-frame-region="back"]'));
  const targets = new Map<string, HTMLElement[]>();
  for (const row of rows) {
    const hide: HTMLElement[] = [];
    if (row.header === "hide" && header) hide.push(header);
    else if (row.logo === "hide" && logo) hide.push(logo);
    if (row.back_button === "hide") hide.push(...backs);
    if (hide.length) targets.set(row.section, hide);
  }
  const attribute = "data-lg-screen-hidden";
  const style = document.createElement("style");
  style.textContent = `[${attribute}]{display:none!important}`;
  document.head.appendChild(style);
  let hidden: HTMLElement[] | undefined;
  return (_position, screenId) => {
    const target = targets.get(screenId);
    if (hidden === target) return;
    for (const el of hidden ?? []) el.removeAttribute(attribute);
    for (const el of target ?? []) el.setAttribute(attribute, "");
    hidden = target;
  };
}

// W2-A: Back beside the progress makes the progress row a flex box
// (designs/default-funnel/styles.ts frameBackExtrasRules), which outranks the
// [hidden] attribute set below. A hidden row keeps a showing Back button only.
export const HIDDEN_PROGRESS_ROW_CSS =
  '[data-frame-region="progress"][hidden]>.lg-frame-progress-main{display:none}' +
  '[data-frame-region="progress"][hidden]:not(:has(.lg-back:not([hidden]))){display:none!important}';

export function progressHooks(): Pick<LgDynHooks, "boot" | "screenEnter"> {
  let draw: (() => void) | undefined;
  const refresh = () => draw?.();
  // L1 publishes answers, timer changes and newly resolved ready values here.
  window.addEventListener?.(EVENT_DYN_VARS, refresh);
  return {
    boot(engine) {
      const config: ProgressConfig = engine.config;
      const settings = config.dyn?.quote?.progress;
      const bySteps = settings?.fill?.fills === "steps_passed";
      const screens = config.sections.filter(section => section.display_mode !== "popup");
      const updates: Draw[] = [];
      const headerRows = config.dyn?.quote?.flow?.screens?.filter(row =>
        row.header === "hide" || row.logo === "hide" || row.back_button === "hide");
      if (headerRows?.length) {
        const header = document.querySelector<HTMLElement>(".lg-frame-header");
        // A Back hide still applies on a frame with no header band.
        if (header || headerRows.some(row => row.back_button === "hide")) updates.push(screenHeaderVisibility(header, headerRows));
      }
      const selector = '[data-lg-dyn-progress="dyn_sections"],[data-lg-dyn-progress="dyn_counter"]';
      const hosts = document.querySelectorAll<HTMLElement>(selector);
      // Only a row with Back beside it is a flex box (the frame's --with-back class); other
      // frames' [hidden] already hides the row, so their head keeps its sheets (R6-INT).
      if (Array.from(hosts).some(host => host.closest(".lg-frame-progress--with-back"))) {
        const rowStyle = document.createElement("style");
        rowStyle.textContent = HIDDEN_PROGRESS_ROW_CSS;
        (document.head ?? document.documentElement).appendChild(rowStyle);
      }
      hosts.forEach(host => {
        const named = host.getAttribute("data-lg-dyn-progress") === "dyn_sections";
        // Never an empty progress box: unsaved styles draw their defaults, whoever loaded this pack.
        const region = host.closest<HTMLElement>('[data-frame-region="progress"]') ?? host;
        host.textContent = "";
        if (named) {
          // No named steps saved yet: draw the editor's default (one "Progress" step over every screen).
          const sections = settings?.sections ?? {
            segments: [{ label: "Progress", screens: screens.map(screen => screen.section_public_id) }],
            hide_on: [], hide_unmapped: false,
          };
          updates.push(sectionsProgress(host, region, screens, sections, engine.config, bySteps));
        } else {
          const stepSettings = bySteps ? settings?.sections : undefined;
          updates.push(counterProgress(host, region, screens, settings?.counter?.hide_on ?? [], stepSettings));
        }
        // Auto side margins in the reordered mobile frame would otherwise shrink the bars to their labels.
        region.style.width = "100%";
        host.setAttribute("role", "progressbar");
        host.setAttribute("aria-label", "Progress");
        host.setAttribute("aria-valuemin", "0");
      });
      const motion = matchMedia("(prefers-reduced-motion: reduce)");
      draw = () => {
        // A page may enter several sections. Only the engine's current one advances progress.
        const current = config.sections[engine.current()];
        const position = current ? screens.indexOf(current) : -1;
        for (const update of updates) update(position, current?.section_public_id ?? "", motion.matches);
      };
      draw();
    },
    screenEnter: refresh,
  };
}
