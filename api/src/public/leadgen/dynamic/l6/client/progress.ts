import type { LgPublicConfig } from "../../../runtime/state";
import type { LgDynHooks, LgDynRuntime } from "../../client/hooks";
import { EVENT_DYN_VARS } from "../../shared/actions";
import { BACK_ARROW_SVG } from "../back-arrow";
import { headerCount, progressVisibility, type HeaderScreen, type ProgressSettings } from "../progress-types";
import { progressColours, stepLabelColours } from "../progress-colours";
import { themeColor } from "./core";
import type { VisualFormatters } from "./pack-text";

declare const window: Window & {
  __LG_DYN__: LgDynRuntime & { l6Text: VisualFormatters };
};

type Screen = { section_public_id: string; display_mode?: "popup" };
type ProgressConfig = {
  sections: Screen[];
  // Play can start mid-funnel. Include earlier screens for progress only, without replaying their questions.
  preview_progress_before?: string[];
  preview_progress_after?: string[];
  dyn?: { quote?: { progress?: ProgressSettings; flow?: { screens?: HeaderScreen[] } } };
};
type Draw = (position: number, screenId: string, reduced: boolean) => void;

function append(parent: HTMLElement, tag: "div" | "span" = "div"): HTMLElement {
  return parent.appendChild(document.createElement(tag));
}

// Theme › Progress › Colour is stored as the frame's progress.color_role (frame.ts renders it as
// lg-frame-progress--role-<role>). Its classic rule paints .lg-progress-fill, which these bars do not
// use, so the pick never reached them. The frame default (brand_primary) keeps today's Visuals line colour.
export function progressFillColour(region: Element): string {
  const line = themeColor("line");
  return progressColours(region.className || "", line).line ?? line;
}

function bar(parent: HTMLElement, height: string, fillColour = themeColor("line"), cornerPx = 999) {
  const track = append(parent);
  track.setAttribute("data-lg-progress-track", "");
  Object.assign(track.style, {
    width: "100%", height, borderRadius: `${cornerPx}px`, overflow: "hidden", backgroundColor: themeColor("track"),
  });
  const fill = append(track);
  fill.setAttribute("data-lg-progress-fill", "");
  Object.assign(fill.style, { height: "100%", borderRadius: "inherit", backgroundColor: fillColour });
  const update = (done: number, total: number, reduced: boolean) => {
    fill.style.transition = reduced ? "none" : "width .35s cubic-bezier(.4,0,.2,1)";
    fill.style.width = `${total ? done / total * 100 : 0}%`;
  };
  return Object.assign(update, { track, fill });
}

// "Hide on these screens": the frame's own display rules (e.g. the back-beside-progress
// flex row) outrank [hidden], so a hidden row also gets an inline display:none (R5-I) --
// unless a showing Back button sits in that row: then only Back stays (W2-A,
// HIDDEN_PROGRESS_ROW_CSS). The engine sets Back's visibility after the screen enters,
// so the inline rule is re-read once that settles.
function hide(region: HTMLElement, hidden: boolean) {
  region.hidden = hidden;
  const apply = () => {
    const backShown = Array.from(region.querySelectorAll<HTMLElement>(".lg-back")).some(back =>
      !back.hidden && !back.closest('[data-frame-region="back"][hidden],[data-frame-region="back"][data-lg-screen-hidden]'));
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
  const line = themeColor("line");
  const colours = progressColours(region.className || "", line);
  // Thin and Thick follow the classic track. Medium keeps each bar's original height.
  const height = region.classList.contains("lg-frame-progress--th-s") ? "4px"
    : region.classList.contains("lg-frame-progress--th-l") ? "12px" : "5px";
  const labels = themeColor("labels");
  const look = settings.look === "segments" ? settings : undefined;
  // Its text stays: the name of the running step is read from it for screen readers.
  const hideNames = region.classList.contains("lg-frame-progress--no-label");
  function makeLabel(parent: HTMLElement) {
    const label = append(parent);
    label.setAttribute("data-lg-progress-label", "");
    Object.assign(label.style, {
      flexGrow: "1", overflowWrap: "anywhere", fontSize: "10px", textTransform: "uppercase",
      letterSpacing: ".5px", color: labels,
    });
    if (hideNames) label.style.display = "none";
    return label;
  }
  const centred = look?.label === "centred" ? makeLabel(host) : undefined;
  if (centred) Object.assign(centred.style, { textAlign: "center", marginBottom: "4px" });
  const row = append(host);
  Object.assign(row.style, { display: "flex", gap: `${look?.gap_px ?? 8}px` });
  const segments = settings.segments.map(segment => {
    const cell = append(row);
    cell.setAttribute("data-lg-dyn-seg", "");
    Object.assign(cell.style, { flex: "1 1 0", minWidth: "0", display: "flex", flexDirection: "column", gap: "4px" });
    const label = centred ?? makeLabel(cell);
    const positions = screenPositions(screens, segment.screens);
    return { positions, segment, label, fill: bar(cell, height, colours.line ?? line, look?.corner_px) };
  });
  const total = segments.reduce((sum, segment) => sum + segment.positions.length, 0);
  // If every saved screen ID has disappeared, keep the named steps visible at zero.
  const allAssignmentsMissing = total === 0 && settings.segments.some(segment => segment.screens.length > 0);
  const hideUnmapped = settings.hide_unmapped && !allAssignmentsMissing;
  host.setAttribute("aria-valuemax", String(bySteps ? segments.length : total));
  return (position, screenId, reduced) => {
    const active = segments.findIndex(segment => segment.positions.includes(position));
    hide(region, position < 0 || settings.hide_on.includes(screenId) || (active < 0 && hideUnmapped));
    if (active < 0 && !allAssignmentsMissing) region.setAttribute("data-lg-no-step", "");
    else region.removeAttribute("data-lg-no-step");
    if (position < 0) return;

    if (centred) {
      centred.hidden = active < 0;
      if (active < 0) {
        centred.textContent = "";
        centred.removeAttribute("data-lg-step-on");
      }
    }
    const end = position + (settings.count_current ? 1 : 0);
    let done = 0;
    segments.forEach(({ positions, segment, label, fill }, i) => {
      const completed = positions.filter(p => p < end).length;
      const filled = bySteps ? Number(stepPassed(positions, end)) : completed;
      done += filled;
      fill(filled, bySteps ? 1 : positions.length, reduced);
      const earlier = completed > 0 && (active < 0 || i < active);
      for (const node of [fill.track, fill.fill, ...(centred && i !== active ? [] : [label])]) {
        if (i === active || earlier) node.setAttribute("data-lg-step-on", "");
        else node.removeAttribute("data-lg-step-on");
      }
      if (centred && i !== active) return;
      const raw = segment.label;
      const text = segment.spans ? window.__LG_DYN__.l6Text.fill(raw, segment.spans, window.__LG_DYN__, config) : raw;
      if (label.textContent !== text) label.textContent = text;
      label.style.fontWeight = i === active ? "700" : earlier ? "600" : "500";
      Object.assign(label.style, stepLabelColours(i === active || earlier, labels, colours));
    });
    host.setAttribute("aria-label", segments[active]?.label.textContent || "Progress");
    host.setAttribute("aria-valuenow", String(done));
  };
}

function counterProgress(
  host: HTMLElement, region: HTMLElement, screens: Screen[], settings: ProgressSettings | undefined, stepSettings: ProgressSettings["sections"],
  numbering: (position: number) => ReturnType<typeof headerCount>,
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
  const height = region.classList.contains("lg-frame-progress--th-s") ? "4px"
    : region.classList.contains("lg-frame-progress--th-l") ? "12px" : "6px";
  const fill = bar(host, height, progressFillColour(region));
  const header = settings?.counter?.place === "header" && (settings?.counter.bar_hide_on || settings?.sections)
    ? document.querySelector<HTMLElement>(".lg-frame-header-counter") : null;
  host.setAttribute("aria-valuemax", String(total));
  return (position, screenId, reduced) => {
    const { hideCount, hideBar, hideRow } = progressVisibility(settings, screenId);
    if (header) header.style.display = hideCount || position < 0 ? "none" : "inline";
    counter.hidden = hideCount;
    fill.track.hidden = hideBar;
    hide(region, position < 0 || hideRow);
    if (position < 0) return;
    const n = steps.length
      ? steps.filter(positions => stepPassed(positions, position + countCurrent)).length
      : position + 1;
    const value = numbering(position) ?? { current: n, total };
    current.textContent = String(value.current);
    suffix.textContent = ` / ${value.total}`;
    host.setAttribute("aria-valuemax", String(value.total));
    host.setAttribute("aria-valuenow", String(value.current));
    fill(value.current, value.total, reduced);
  };
}

function screenHeaderVisibility(header: HTMLElement | null, rows: HeaderScreen[]): Draw {
  // Both frame band names use this wrapper. Its logo and header extras are siblings.
  const logo = header?.querySelector<HTMLElement>("header.lg-header, .lg-frame-logo-fallback");
  // W2-J: the theme's Back button, wherever Page frame › Back button › Where puts it
  // (in the header, beside the progress, inside or below the card, in the footer).
  const backs = Array.from(document.querySelectorAll<HTMLElement>('[data-frame-region="back"]'));
  // Keep the engine's button (focus, history handler and hidden state) across screen changes.
  const arrow = rows.some(row => row.back_button === "arrow_only");
  const looks = arrow ? backs.flatMap(region => {
    const button = region.querySelector<HTMLElement>("[data-lg-back]");
    if (!button || region.classList.contains("lg-frame-back--arrow_only")) return [];
    const original = region.className;
    const children = Array.from(button.childNodes);
    const label = button.getAttribute("aria-label");
    return [(plain: boolean) => {
      region.className = plain ? original.replace(/lg-frame-back--[a-z_]+(?= |$)/, "lg-frame-back--arrow_only") : original;
      if (plain) {
        button.innerHTML = BACK_ARROW_SVG;
        if (!label?.trim()) button.setAttribute("aria-label", "Back");
      } else {
        button.textContent = "";
        children.forEach(child => button.appendChild(child));
        if (label === null) button.removeAttribute("aria-label");
        else button.setAttribute("aria-label", label);
      }
    }];
  }) : [];
  let plain = false;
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
  style.textContent = `[${attribute}]{display:none!important}` +
    (arrow ? "#lg-funnel-root .lg-frame-back--arrow_only .lg-back{min-width:44px;line-height:1}" : "");
  document.head.appendChild(style);
  let hidden: HTMLElement[] | undefined;
  return (_position, screenId) => {
    const row = rows.find(row => row.section === screenId);
    const align = row?.logo_align;
    if (plain !== (row?.back_button === "arrow_only")) {
      plain = !plain;
      looks.forEach(update => update(plain));
    }
    if (align) header?.setAttribute("data-lg-logo-align", align);
    else header?.removeAttribute("data-lg-logo-align");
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
// "Showing" counts the Back region's own hidden state too: with both hidden the row takes no space.
export const HIDDEN_PROGRESS_ROW_CSS =
  '[data-frame-region="progress"][hidden]>.lg-frame-progress-main{display:none}' +
  '[data-frame-region="progress"][hidden]:not(:has(.lg-back:not([hidden]):not([data-frame-region="back"]:is([hidden],[data-lg-screen-hidden]) .lg-back))){display:none!important}';

export function progressHooks(): Pick<LgDynHooks, "boot" | "screenEnter" | "progress"> {
  let draw: (() => void) | undefined;
  let stamp: ((el: HTMLElement) => boolean | undefined) | undefined;
  const refresh = () => draw?.();
  // L1 publishes answers, timer changes and newly resolved ready values here.
  window.addEventListener?.(EVENT_DYN_VARS, refresh);
  return {
    boot(engine) {
      const config: ProgressConfig = engine.config;
      const settings = config.dyn?.quote?.progress;
      const bySteps = settings?.fill?.fills === "steps_passed";
      const before = (config.preview_progress_before ?? []).map(section_public_id => ({ section_public_id }));
      const after = (config.preview_progress_after ?? []).map(section_public_id => ({ section_public_id }));
      let screens: Screen[] = [];
      const path = () => {
        const visible = engine.visible?.().map(i => config.sections[i]!) ?? config.sections;
        return [...before, ...visible.filter(section => section.display_mode !== "popup"), ...after];
      };
      const updates: Draw[] = [];
      const rows = config.dyn?.quote?.flow?.screens;
      const headerRows = rows?.filter(row =>
        row.header === "hide" || row.logo === "hide" || row.logo_align || row.back_button);
      if (headerRows?.length) {
        const header = document.querySelector<HTMLElement>(".lg-frame-header");
        // A Back hide still applies on a frame with no header band.
        if (header || headerRows.some(row => row.back_button)) updates.push(screenHeaderVisibility(header, headerRows));
      }
      const counter = settings?.counter;
      const numbering = (position: number) => headerCount(counter, position + 1, screens.length,
        rows?.find(row => row.section === screens[position]?.section_public_id)?.counter_number);
      // The engine stamps its visible total first. Only intercept the header mount
      // when the author supplied different numbers. The classic runtime stays intact.
      stamp = undefined;
      if (counter?.place === "header" && (counter.total || counter.start_offset !== undefined || rows?.some(r => r.counter_number))) {
        const label = document.querySelector<HTMLElement>(".lg-frame-header-counter");
        if (label) {
          stamp = el => {
            if (el !== label) return;
            const current = config.sections[engine.current()];
            const position = current ? screens.indexOf(current) : -1;
            const value = position < 0 ? undefined : numbering(position);
            if (!value) return;
            const words = `Step ${value.current} of ${value.total}`;
            el.setAttribute("data-lg-progress-current", String(value.current));
            el.setAttribute("data-lg-progress-total", String(value.total));
            el.setAttribute("aria-valuenow", String(value.current));
            el.setAttribute("aria-valuemax", String(value.total));
            el.setAttribute("aria-valuetext", words);
            (el.querySelector("[data-lg-progress-label]") ?? el).textContent = words;
            return true;
          };
          updates.push(() => stamp?.(label));
        }
      }
      const selector = '[data-lg-dyn-progress="dyn_sections"],[data-lg-dyn-progress="dyn_counter"]';
      const hosts = document.querySelectorAll<HTMLElement>(selector);
      // Only a row with Back beside it is a flex box (the frame's --with-back class); other
      // frames' [hidden] already hides the row, so their head keeps its sheets (R6-INT).
      const row = Array.from(hosts, host => host.closest<HTMLElement>(".lg-frame-progress--with-back")).find(Boolean);
      if (row) {
        const rowStyle = document.createElement("style");
        rowStyle.textContent = HIDDEN_PROGRESS_ROW_CSS;
        (document.head ?? document.documentElement).appendChild(rowStyle);
      }
      const fixed = updates.length;
      const rebuild = () => hosts.forEach(host => {
        const named = host.getAttribute("data-lg-dyn-progress") === "dyn_sections";
        // Never an empty progress box: unsaved styles draw their defaults, whoever loaded this pack.
        const region = host.closest<HTMLElement>('[data-frame-region="progress"]') ?? host;
        host.textContent = "";
        // One eligible step list for both drawings. Keep the missing-assignment
        // placeholder when no saved step belongs to this path.
        let steps = settings?.sections;
        if (bySteps && steps) {
          const segments = steps.segments.filter(segment => screenPositions(screens, segment.screens).length);
          if (segments.length) steps = { ...steps, segments };
        }
        if (named) {
          // No named steps saved yet: draw the editor's default (one "Progress" step over every screen).
          const sections = steps ?? {
            segments: [{ label: "Progress", screens: screens.map(screen => screen.section_public_id) }],
            hide_on: [], hide_unmapped: false,
          };
          updates.push(sectionsProgress(host, region, screens, sections, engine.config, bySteps));
        } else {
          const stepSettings = bySteps ? steps : undefined;
          updates.push(counterProgress(host, region, screens, settings, stepSettings, numbering));
        }
        // Auto side margins in the reordered mobile frame would otherwise shrink the bars to their labels.
        region.style.width = "100%";
        host.setAttribute("role", "progressbar");
        host.setAttribute("aria-label", "Progress");
        host.setAttribute("aria-valuemin", "0");
      });
      const motion = matchMedia("(prefers-reduced-motion: reduce)");
      draw = () => {
        // Answers and the resolved slot plan can both change the eligible screens.
        const next = path();
        if (updates.length === fixed || next.length !== screens.length || next.some((s, i) => screens[i] !== s)) {
          screens = next;
          updates.length = fixed;
          rebuild();
        }
        // A page may enter several sections. Only the engine's current one advances progress.
        const current = config.sections[engine.current()];
        const position = current ? screens.indexOf(current) : -1;
        for (const update of updates) update(position, current?.section_public_id ?? "", motion.matches);
      };
      engine.onRecheck?.(refresh);
      draw();
    },
    answer: refresh,
    screenEnter: refresh,
    progress(_index, _total, el) { return stamp?.(el); },
  };
}
