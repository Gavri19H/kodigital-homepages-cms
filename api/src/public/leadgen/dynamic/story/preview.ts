import type { ShowAsOptions } from "../l3/options";
import { roleColour, storyLookCss } from "./client/css";

type Slides = Extract<ShowAsOptions, { mode: "slides" }>;

// Studio's canvas runs without a visitor script. Put the preview pieces inside the slides so
// Play can hydrate exactly the same direct children and take over their timing and navigation.
export function storyPreview(times: number[], deck: Slides | undefined, loop: boolean, bars: boolean, looks = false, classicStudio = false) {
  const total = times.reduce((sum, time) => sum + time, 0);
  const effect = deck?.transition ?? "fade";
  const duration = deck?.transition_s ?? 0.5;
  const delay = deck?.start_s ?? 0;
  // Equal timing can still mean different grid rows. Classic keeps its original selectors.
  const rows = classicStudio ? [] : [Number(looks), Number(bars), deck?.nav ?? "dots", Number(deck?.tab_border === "none")];
  const key = [effect, duration, delay, Number(loop), ...rows, ...times].join("-");
  // Keep the scoped keyframe names short even with fifty independently timed slides.
  let hash = 0;
  for (let i = 0; i < key.length; i++) hash = (Math.imul(hash, 31) + key.charCodeAt(i)) >>> 0;
  const mark = hash.toString(36);
  const parent = `:is([data-lg-dyn="Story"],[data-lg-story-loop-deck]):has(>[data-lg-story-preview="${mark}"]):not([data-lg-show-as="slides"])`;
  const item = parent + ">[data-lg-story-slide]";
  let css = `${parent}{display:grid;grid-template-columns:minmax(0,1fr)}
${item}{grid-area:1/1;min-width:0}
${parent} [data-lg-story-bars],[data-lg-show-as="slides"] [data-lg-story-preview-only]{display:none!important}`;
  let elapsed = 0;
  const pct = (time: number) => (time * 100 / total).toFixed(5) + "%";
  const transform = effect === "across" ? "translateX" : effect === "up" ? "translateY" : undefined;
  const distance = effect === "across" ? "100%" : "2rem";
  const hidden = (sign: string) => "visibility:hidden;opacity:0;transform:" + (transform ? `${transform}(${sign}${distance})` : "none");
  const shown = "visibility:visible;opacity:1;transform:none";
  for (const [index, dwell] of times.entries()) {
    const stay = index === times.length - 1 && !loop;
    const name = `lg-story-preview-${mark}-${index}`;
    const transition = Math.min(duration, dwell / 2);
    const frames = [
      index ? `0%,${pct(elapsed)}{${hidden("")}}` : "",
      `${pct(elapsed + (index ? transition : 0))},${pct(elapsed + dwell - (stay ? 0 : transition))}{${shown}}`,
      stay ? "" : `${pct(elapsed + dwell)},100%{${hidden("-")}}`,
    ].join("");
    css += `@keyframes ${name}{${frames}}${item}:nth-child(${index + 1}){${hidden("")};animation:${name} ${total}s linear ${delay}s ${loop ? "infinite" : "1"} forwards}`;
    elapsed += dwell;
  }
  css += `@media(prefers-reduced-motion:reduce){${item}{animation-timing-function:step-end!important}}`;
  const nav = deck?.nav ?? "dots";
  // The room of the visitor's own bar (l3/client/slides.ts): tabs above the slide, the others below.
  const above = nav === "tabs" ? `calc(1.7em + 1lh + ${deck?.tab_border === "none" ? 0 : 2}px)` : "0px";
  const below = { dots: "2em", arrows: "calc(1.1em + 1lh)", dashes: "1.875em", tabs: "0px", swipe: "0px" }[nav];
  if (looks || bars || nav !== "dots") {
    // Bars and dots stand in rows of their own above and below the slides, outside their card or photo, as for a visitor.
    // Not in the slides' margins: the last part of a frame has none at the bottom, written inline.
    css += `${parent}{grid-template-rows:calc(${above} + ${bars ? "3px + var(--lg-space-xs,.25rem)" : "0px"}) auto ${below};row-gap:0}
${item}{position:relative;grid-area:2/1}
${item}>[data-lg-story-preview-only]{position:absolute;left:0;margin:0!important}
${item}>[data-lg-story-preview-bars]{bottom:calc(100% + var(--lg-space-xs,.25rem))}
${item}>[data-lg-story-preview-dots]{top:calc(100% + .5em)}`;
  }
  if (looks) {
    // The canvas's sheet carries the visitor's choice of shade and ink (photo-colours.ts).
    // The card can't clip its bars and dots, so its picture gets the corners. A visitor's screen is mostly 40rem high or more.
    css += `${storyLookCss}
${item}[data-lg-story-look]{overflow:visible;--lg-story-photo-shade:var(--lg-story-canvas-shade,${roleColour("text_primary")});--lg-story-photo-ink:var(--lg-story-canvas-ink,${roleColour("page_background")})}
${item}[data-lg-story-look="full_screen_photo"]{min-height:40rem}
${item}[data-lg-story-look="card"]>img{border-radius:var(--lg-radius-lg) var(--lg-radius-lg) 0 0}`;
  }
  const active = "var(--lg-dyn-role-brand_primary,currentColor)";
  const neutral = "var(--lg-dyn-role-border,#d8dde6)";
  function progress(index: number, type: "bars" | "dots") {
    const dots = type === "dots";
    if (dots ? nav !== "dots" : !bars) return "";
    // The visitor's dots are buttons 1.5em high, .5em below the slide (l3/client/slides.ts).
    const room = dots ? ";align-items:center;height:1.5em;margin-block-start:calc(.5em - var(--lg-space-sm,.75rem))" : "";
    return `<div data-lg-story-preview-${type} data-lg-story-preview-only aria-hidden="true" style="display:flex;width:100%;justify-content:center;gap:4px${room}">` +
      times.map((_, i) => {
        const current = i === index;
        const size = dots ? `height:6px;width:${current ? 16 : 6}px` : "flex:1 1 0;height:3px";
        return `<span${current ? ' aria-current="step"' : ""} style="${size};border-radius:5px;background:${(dots ? current : i <= index) ? active : neutral}"></span>`;
      }).join("") + "</div>";
  }
  return { mark, style: `<style>${css}</style>`, progress };
}
