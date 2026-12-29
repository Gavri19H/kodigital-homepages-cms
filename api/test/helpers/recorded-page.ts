import { withLogoChip } from "./no-logo-chip";

// A recorded fingerprint is of a whole page. Two things moved in the page and say nothing about it: the editor's hint in an empty header
// (no-logo-chip.ts) and the file names of the page scripts, which carry the scripts' content. recordedPage gives the page of then.
const NAMES = new Map(`
engine.fd5d3bb2 f-history.8c8ad29d get-app.e6b2891a highlight.5b7a116d iconlist.00c78c7f inpage-progress.46b4a809 l1-calc.26157d97 l1-inputs.1136e84f
l1-maps.8f44f7eb l1-phone.d5812590 l1-prior.8f48bae6 l1-slider.bfb6f9fb l1-stepper.e520a419 l1-text.6264e851 l1.b1592b52 l10-addons.b042b6cd
l10-checkout.929736d6 l10-form.6bbc4825 l10-paypro-addons.00ef608b l10-paypro.058b39ff l10-stripe.2fb68a21 l10.9e27b8c8 l11-account.69215867
l11-pixels.285069c6 l11.ba3beb0e l12-nav.a94caddd l12.4c617857 l2-choice.0a4a2ded l2-media.29419b19 l2-secret-guard.9ca2fc71 l2-secret.254969a3
l2-units.61ee7d80 l2.97cab499 l3-compare.c416f229 l3-containers.afabc8dd l3-fold.5df7b469 l3-layout.76b0b917 l3-picture.6b51d095 l3-place.eb666516
l3-prefetch.f5e6508b l3-scratch.b44edb24 l3-stick.afd79e49 l3.0a81cf2a l4-secret.6193fb85 l4-timing.fa030e0d l4.ac8e0270 l5.d0ad4e5e l6-bars.59f391c5
l6-charts.a4a88512 l6-cycle.8b5fa737 l6-progress.2559b91a l6-rating.fb43c225 l6-text.50d6625f l6.9defb8af l7-triggers.c61e478d l7.e1442eab
l9-guards.38ce3464 l9-layout.44da06f4 l9-memory.857d4f5c l9-onetap.4728aacf l9-payment.b1946cb7 l9.bb5bc3a9 legal.ad779fd2 loading-steps.8b573329
plan-stages.c88a5dac r6-m08.3789095d r6-p01.e7a61d4c r6-p02-answers.149a75c1 r6-p02-binary.ba07b7b5 r6-p02-multi.b085995a r6-p03.0ff6140b
r6-p04.0970b0a3 r6-p05-highlight.a346f129 r6-p05-iconlist.58613264 r6-p05-picture.a86fb86f r6-p06-trust.35f6a274 r6-p06.64dd3613 r6-p07.fb925783
r6-p08-stages.9eebca6a r6-p08-story.8734ff48 r6-p08.193d2497 r6-p09.cac582a3 r6-p10.11584b32 r6-p11.cdfc46ce r6-p12.7ffbb6ac r6-p13.923c4776
r6-p14.5e128f50 reviews.5b0519ce story.94208c92 table.c44fa73a timer.41c23ad7 trust.6679db4f
`.trim().split(/\s+/).map(name => [name.slice(0, name.lastIndexOf(".")), name + ".js"]));
/** The page script's number moved from 23 to 24 with release 2 and to 25 with T24; recorded pages hold 23. Nothing else in the page may move with it. */
export const withNumber23 = (html: string): string => html.replaceAll("/lg/runtime/25.js", "/lg/runtime/23.js");
/** The page with the script names of 3d404339, by the script's own name. */
export const withRecordedNames = (html: string): string =>
  withoutNameInk(withNumber23(html)).replace(/(\/lg\/runtime\/dyn\/)([\w-]+)\.[0-9a-f]{8}\.js/g, (all, path: string, name: string) => NAMES.has(name) ? path + NAMES.get(name) : all);
export const recordedPage = (html: string): string => withLogoChip(withRecordedNames(html));
// T36: on a dark page the site's name gets a colour that can be read (designs/theme-dyn.ts logoInkCss). Pages recorded before hold no such rule;
// dyn-t36-paywall.test.ts proves the rule itself.
const NAME_RULE = String.raw`\.lg-frame-slot--bare [^{}]*\.lg-question-card > \.lg-image-block-logo > \.lg-logo\{color:[^{}]*!important\}`;
export const withoutNameInk = (html: string): string =>
  html.replace(new RegExp(String.raw`@media \([^{}]*\)\{${NAME_RULE}\}|${NAME_RULE}`, "g"), "");
// T36: space between the plan cards and the order summary (dynamic/l9/plan-css.ts checkoutLayoutCss). Plans recorded before hold no such line.
// Exactly this line, once: a page without it, or with it twice, throws.
const PLAN_SPACE = ".l9-cards + [data-l9-summary]{margin-block-start:var(--lg-space-sm)}\n";
export const withoutPlanSpace = (html: string): string => {
  const pieces = html.split(PLAN_SPACE);
  if (pieces.length !== 2) throw new Error(`T36's space between plans and summary stands ${pieces.length - 1} times, not once`);
  return pieces.join("");
};

// T424 reduced each column's maximum share by its share of the gap. Preserve
// the historical byte comparisons everywhere else, including the mobile rule.
export function beforeFrameAndColumnChanges(html: string): string {
  const row = '[data-funnel-design="default-funnel"] .lg-el-row';
  const cell = ' > .lg-el[data-el-basis]';
  const old = row + cell + "{flex-grow:0;flex-basis:var(--lg-el-basis)}";
  const current = row + cell + "{flex-grow:0;flex-basis:min(var(--lg-el-basis), calc((100% - 24px) / 2))}\n" +
    row + ":has(> .lg-el:nth-child(3))" + cell + "{flex-basis:min(var(--lg-el-basis), calc((100% - 2 * 24px) / 3))}";
  if (!html.includes(current)) throw new Error("Missing T424 column limits");
  let page = html.replaceAll(current, old);
  // T435 uses a real image instead of painting the marker on a pseudo-element.
  const scope = '[data-funnel-design="default-funnel"]';
  const size = "width:calc(var(--lg-progress-marker) * 0.7);height:calc(var(--lg-progress-marker) * 0.7)";
  for (const id of ["site_logo", "custom"]) {
    const icon = ".lg-frame-progress--icon-" + id;
    const fill = scope + " .lg-frame-region.lg-frame-progress--icon_on_track" + icon + " .lg-progress-fill::before{";
    if (!page.includes(fill)) continue;
    const image = fill + "content:none}\n" + scope + " " + icon + " .lg-progress-mark{" +
      "position:absolute;top:50%;right:0;transform:translate(50%,-50%);z-index:2;object-fit:scale-down;max-width:none;" + size + "}";
    if (!page.includes(image)) throw new Error("Missing T435 progress image rules for " + id);
    page = page.replaceAll(image, fill + size + ";background:transparent;-webkit-mask-image:none;mask-image:none;" +
      "background-image:var(--lg-progress-icon-url);background-repeat:no-repeat;background-position:center;background-size:contain}");
  }
  return page;
}
