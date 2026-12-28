import type { ShowAsOptions } from "../l3/options";

type Slides = Extract<ShowAsOptions, { mode: "slides" }>;

// Studio's canvas runs without a visitor script. Put the preview pieces inside the slides so
// Play can hydrate exactly the same direct children and take over their timing and navigation.
export function storyPreview(times: number[], deck: Slides | undefined, loop: boolean, bars: boolean) {
  const total = times.reduce((sum, time) => sum + time, 0);
  const effect = deck?.transition ?? "fade";
  const duration = deck?.transition_s ?? 0.5;
  const delay = deck?.start_s ?? 0;
  const key = [effect, duration, delay, Number(loop), ...times].join("-");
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
  const active = "var(--lg-dyn-role-brand_primary,currentColor)";
  const neutral = "var(--lg-dyn-role-border,#d8dde6)";
  function progress(index: number, type: "bars" | "dots") {
    const dots = type === "dots";
    if (dots ? (deck?.nav ?? "dots") !== "dots" : !bars) return "";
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
