import { defaultFunnelDesign } from "../../designs/default-funnel/tokens";
import { registerLookRoleExtra, type LookRoleExtra } from "../../look/extras";

// The visitor and framed canvas have a section inside a slot. Play may have
// the section alone, and the standalone canvas puts the card directly in main.
function activeRoot(...paths: string[]): string {
  const host = ':is(.lg-content>[data-lg-section]:not([hidden]),.lg-preview>.lg-content)';
  return `:is(#lg-funnel-root,.lg-preview):has(${paths.map(path => host + ">" + path).join(",")})`;
}

const plainFrame = ':not(:has(>[data-frame-region]:not([hidden],[data-lg-screen-hidden],.lg-frame-background,.lg-frame-progress,.lg-frame-slot)))';
const center = '.lg-question-card[data-lg-vertical="center"]';
const centeredRoot = activeRoot(center);
const grid = centeredRoot + plainFrame;
const schedule = ':is([data-lg-motion="pending"][data-lg-motion-armed=""],[data-lg-reveal="wait"])';
const visiblePin = '[data-lg-pin="bottom"]:not([hidden],[data-lg-motion-armed][data-lg-motion="pending"])';
const pin = visiblePin + ":not([data-lg-stick-fixed])";
const reserved = center + '[style*="--lg-preview-pin-room"]';
const pinnedGrid = activeRoot(`${reserved} ${visiblePin}`, `${reserved}+.lg-continue-slot ${visiblePin}`) + plainFrame;

// Stick already pads the live section by the measured button + bottom inset.
// Equal free tracks above and below that padded section keep the progress row
// at the top. Its minimum height still pushes long content below the bar.
const layoutCss = (layout: string, inCard: string) =>
  `${centeredRoot}{display:flex;flex-direction:column;min-height:100vh;min-height:100dvh;box-sizing:border-box}` +
  `${centeredRoot}>:is(.lg-frame-slot,.lg-content){width:100%;margin-block:auto}` +
  // The row's automatic side margins would shrink it to its label in this column (no label: to nothing).
  `${centeredRoot}>.lg-frame-progress{width:100%}` +
  `${layout}{display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:1fr auto 1fr}` +
  `${layout}>.lg-frame-progress{grid-row:1;align-self:start;width:100%}` +
  `${layout}>:is(.lg-frame-slot,.lg-content){grid-row:2;margin-block:0}` +
  // Balance the desktop card's trailing space above the reserved footer.
  // The two equal tracks share this margin, moving the contents down 11px.
  `@media(min-width:640px){${pinnedGrid}>:is(.lg-frame-slot,.lg-content){margin-block-start:22px}}` +
  `${grid}::after{display:none!important}` +
  `${grid} .lg-content>.lg-frame-progress${inCard}{position:absolute;inset:0 0 auto;width:100%}` +
  // A script-free preview has no stick measurements. Reserve one button until hydration.
  `${center}:has(${pin},+.lg-continue-slot ${pin})::after{content:"";display:block;height:var(--lg-preview-pin-room,0px)}` +
  `${center}+.lg-continue-slot:has([data-lg-pin="bottom"]){margin-top:0}` +
  `${center}>:is(.lg-headline,.lg-subheadline):empty{display:none}` +
  `${center}>:is(.lg-headline,.lg-subheadline):empty:first-child+*{margin-top:0}` +
  `${center} ${schedule},${center}+.lg-continue-slot ${schedule}{display:none!important}` +
  `${center}>.lg-el:has(>${schedule}:only-child){display:none!important}`;

export const centerSectionCss = layoutCss(grid, "");
// A sticky item cannot scroll beyond its own grid area. Keep the flex
// layout and auto margins when the progress row needs the whole page.
export const dynamicCenterSectionCss = layoutCss(
  grid + ":not(:has(>.lg-frame-progress--sticky))", ":not(.lg-frame-progress--sticky)",
);

// Moving children between cards can leave a shell with padding and a border.
// Keep it in the document so conditional content can become visible again.
export const emptyCardCss = ".lg-card-panel:empty{display:none!important}" +
  ".lg-card-panel:has(>[hidden]):not(:has(>:not([hidden],style,script))){display:none!important}";

const desktop = ".lg-image-block[data-lg-picture-desktop]";
export const desktopPictureCss =
  `@media(min-width:640px){${desktop},${desktop} :is(img,video):not([hidden]){height:var(--lg-picture-desktop-height)!important;max-height:var(--lg-picture-desktop-height)!important}` +
  `${desktop} :is(img,video){object-fit:cover}}`;

const edge = '.lg-image-block[data-lg-picture-edge]';
const empty = ':is(.lg-headline,.lg-subheadline):empty';
const first = `:nth-child(1 of :not(${empty},[hidden],style))`;
const top = activeRoot(`.lg-question-card>${edge}${first}`, `.lg-question-card>.lg-el${first}>${edge}`) + plainFrame;
const bleed = edge + "[data-lg-picture-bleed]";
const exact = ".lg-image-block[data-lg-picture-width]";
const local = ":not(:is(.lg-el-row,.lg-columns,.lg-grid-container,.lg-stack[data-direction=horizontal],[data-lg-slide-track=peek]) *)";
const frameColumn = ":is(.lg-frame-slot,.lg-preview:not(:has(>.lg-frame-slot)),#lg-funnel-root:not(:has(>.lg-frame-slot)))";
const picture = `.lg-question-card ${exact}${local}`;
const inset = "calc(50% - min(50cqi,var(--lg-picture-width) / 2))";

// Exact answer cards may need part of the screen padding to keep their authored
// gap. Let grid compute the row width, including partial rows and phone overrides.
// A multi-part row stays within its own cell. Wider grids shrink at the frame.
export function answerGridWidthCss(root: string): string {
  const grid = root + local;
  return `${frameColumn}:has(${grid}){container-type:inline-size}` +
    `${grid}{width:max-content!important;max-width:100cqi!important;place-self:unsafe center;margin-inline:0!important}` +
    // A picked side (presets.ts answerSide). Too wide for its place, the part shrinks to it. The margins place it where a
    // browser doesn't know justify-self in a plain block.
    `${grid}[data-lg-side]{justify-self:start;margin-inline:0 auto!important;max-width:100%!important}` +
    `${grid}[data-lg-side=end]{justify-self:end;margin-inline:auto 0!important}`;
}

// Only full-column pictures can borrow padding. The frame slot (or standalone
// preview) provides the outer limit. Narrower aligned photos stay at their edge.
export const pictureWidthCss =
  `${frameColumn}:has(:is(${bleed},${exact})${local}){container-type:inline-size}` +
  `${picture}{max-width:100cqi!important;min-width:0;margin-inline:${inset}!important}` +
  `${picture}[data-lg-picture-width=start]{margin-inline:min(0px,${inset}) auto!important}` +
  `${picture}[data-lg-picture-width=end]{margin-inline:auto min(0px,${inset})!important}` +
  `.lg-question-card ${bleed}${local}{width:100cqi!important;max-width:none!important;margin-inline:calc(50% - 50cqi)!important}`;

// Column sizing supersedes a parked width preset or exact value. It is independent
// of the first-picture layout, which can move the header and progress strip.
const column = ".lg-image-block[data-lg-picture-column]";
const fullColumn = '.lg-image-block[data-lg-picture-column="edge"]' + local;
const sideSpace = "var(--lg-picture-inset,0px)";
const halfColumn = `max(0px,50cqi - ${sideSpace})`;
export const columnPictureCss =
  `${column}{box-sizing:border-box;width:100%!important;max-width:100%!important;min-width:0}` +
  `${column} > :is(img,video,[data-lg-compare],[data-p06-compare-preview]){width:100%!important;max-width:100%;box-sizing:border-box}` +
  `${frameColumn}:has(${fullColumn}){container-type:inline-size}` +
  `${column}[data-lg-picture-column=edge]{width:max(0px,100% - 2 * ${sideSpace})!important;margin-inline:auto!important}` +
  `.lg-question-card ${fullColumn}{width:calc(2 * ${halfColumn})!important;max-width:none!important;margin-inline:calc(50% - ${halfColumn})!important}`;

const edgeRoot = activeRoot(`.lg-question-card>${edge}`, `.lg-question-card>.lg-el>${edge}`);

// Measure the column, including the padding cancelled by the question card.
// Nested pictures in a group or a multi-part row stay inside their own box.
export const edgePictureCss =
  `${edgeRoot}>.lg-frame-slot,${edgeRoot}:not(:has(>.lg-frame-slot)){container-type:inline-size}` +
  // The default medium slot is 420px. An explicit frame width (an ID rule) takes precedence.
  `@media(min-width:640px){:where(${edgeRoot})>.lg-frame-slot.lg-frame-slot--w-m[data-frame-region]{max-width:430px}}` +
  `.lg-question-card>${edge},.lg-question-card>.lg-el>${edge}{width:100cqi!important;max-width:none!important;margin-inline:calc(50% - 50cqi)!important}` +
  `${top} :is(.lg-frame-slot,.lg-content,.lg-question-card){margin-top:0;padding-top:0;border-top-width:0}` +
  `${top} .lg-question-card>${empty}{display:none}` +
  `${top} .lg-question-card>${first}{margin-top:0}` +
  `${top} .lg-frame-progress{position:absolute;inset:0 0 auto;width:100%;z-index:30;background:transparent}` +
  `${top} .lg-frame-progress--sticky{position:fixed}`;

// cqi measures the slot's content box. Borrow each saved gutter once on a
// full-column picture. Auto width fills between those edges, and :where keeps
// a picture's own dimensions and margins ahead of the column's defaults.
const realm = globalThis as typeof globalThis & { __lgEdgePictureExtra?: LookRoleExtra };
registerLookRoleExtra(realm.__lgEdgePictureExtra ??= {
  role: "column",
  css(values, selectors) {
    const slot = '.lg-frame-region[data-frame-region="section_slot"]';
    const frame = selectors.find(s => s.endsWith(slot));
    if (!frame) return "";
    const outer = `:is(.lg-question-card,.lg-question-card>.lg-el)>:is(${edge},.lg-image-block[data-lg-picture-column=edge])`;
    const boxes = `${frame.slice(0, -slot.length)}:where(${slot} ${outer})`;
    const { desktopMin, mobileMax } = defaultFunnelDesign.breakpoints;
    let css = "";
    for (const suffix of ["", "@desktop", "@phone"]) {
      let margins = "";
      for (const side of ["left", "right"]) {
        const pad = values[`box.pad.${side}${suffix}`];
        if (pad === undefined) continue;
        const gutter = typeof pad === "number" ? `${pad}px` : `var(--lg-space-${pad})`;
        margins += `margin-${side}:calc(50% - 50cqi - ${gutter} + ${sideSpace})!important;`;
      }
      if (!margins) continue;
      const rule = `${boxes}{${margins}width:auto!important}`;
      const query = suffix === "@phone" ? `max-width: ${mobileMax}` : `min-width: ${desktopMin}`;
      css += suffix ? `@container lg-page (${query}){${rule}}` : rule;
    }
    return css;
  },
});
