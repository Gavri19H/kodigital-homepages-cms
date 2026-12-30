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
/** The page script's number moved from 23 to 24 with release 2, to 25 with T24 and to 26 with T455; recorded pages hold 23. Nothing else in the page may move with it. */
export const withNumber23 = (html: string): string => html.replaceAll("/lg/runtime/26.js", "/lg/runtime/23.js");
/** The page with the script names of 3d404339, by the script's own name. */
export const withRecordedNames = (html: string): string =>
  withoutFirstMoment(withoutNameInk(withNumber23(html))).replace(/(\/lg\/runtime\/dyn\/)([\w-]+)\.[0-9a-f]{8}\.js/g, (all, path: string, name: string) => NAMES.has(name) ? path + NAMES.get(name) : all);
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
// T455.2-10 and T455.2-11: a line behind Back hides it before the first paint where the page script will, and Continue pressed before that script
// runs keeps its sign and counts once. Pages recorded before hold no such line and the older inline script. Exactly these pieces, nothing else.
const EARLY_CONTINUE = '((d,b,r)=>{try{CSS.supports("(-webkit-touch-callout:none) or (font:-apple-system-body)")||(r=requestAnimationFrame)&&l((x,e,n=x.closest("section[data-lg-section]"),a=x.dataset,v=a.loading)=>{if(e.isTrusted&&a.lgContinue!=null&&o()&&!/text|email|tel|number|search|url|password/.test(n&&(n=n.nextElementSibling)&&n.tagName=="SECTION"&&(n=n.querySelector("[data-lg-input]"))&&n.type))e.stopImmediatePropagation(),b||(b=1,v=="true"&&(a={}),a.loading="true",r(()=>setTimeout(()=>{b=0;v==null?delete a.loading:a.loading=v;x.click()})))})}catch(_){}var k=0,o=r=>(r=d.getElementById("lg-funnel-root"))&&r.getAttribute("data-lg-ready")=="1",q=window.__LG_PREHYDRATE_QUEUE__=[];l((x,e)=>{if(o())return x.w&&e.stopImmediatePropagation();let a=x.dataset,t=e.timeStamp;if(a.lgContinue!=null&&(q.map((r,i)=>r.el==x&&q.splice(i,1)),a.loading=="false"))a.loading="true",x.w=setInterval(()=>{if(performance.now()-t>3e4||(o()?x.closest("[hidden]")||d.querySelector(".lg-error:not(p):not([data-lg-error-for])")||window.__LG_ENGINE__.getState().funnel_attempt_id:d.readyState<"i"&&++k>30))a.loading="false",x.w=clearInterval(x.w)},100);q.push({el:x,t})});function l(f){d.addEventListener("click",(e,x=e.target)=>x&&typeof x.closest<"g"&&(x=x.closest("[data-lg-choice]:not(option),[data-lg-continue]"))&&f(x,e),!0)}})(document);';
const EARLY_CONTINUE_THEN = '(function(d,b){try{if(!CSS.supports("(-webkit-touch-callout:none) or (font:-apple-system-body)")&&requestAnimationFrame)l(function(x,e){var a=x.dataset;if(a.lgContinue==null)return;var n=x.closest("section[data-lg-section]"),f=n&&(n=n.nextElementSibling)&&n.tagName=="SECTION"&&n.querySelector("[data-lg-input]");if(f&&/^(text(area)?|email|tel|number|search|url|password)$/.test(f.type))return;e.stopImmediatePropagation();if(b)return;b=1;var v=a.loading,p=v!="true";if(p)a.loading="true";requestAnimationFrame(function(){setTimeout(function(){b=0;if(p){if(v==null)delete a.loading;else a.loading=v}x.click()},0)})},1)}catch(_){}var q=window.__LG_PREHYDRATE_QUEUE__=[];l(function(x){var r=d.getElementById("lg-funnel-root");if(!r||r.getAttribute("data-lg-ready")!="1")q.push({el:x,t:Date.now()})});function l(f,t){d.addEventListener("click",function(e){var x=e.target;if((!t||e.isTrusted)&&x&&typeof x.closest=="function"&&(x=x.closest("[data-lg-choice]:not(option),[data-lg-continue]")))f(x,e)},true)}})(document);';
const BACK_FIRST_PAINT = String.raw`<script>{let s=document.currentScript,v;try{v=document.referrer.startsWith(location.origin+"/")||Object.values(sessionStorage).some(x=>x.includes('"funnel_variant_id":"'+s.closest("#lg-funnel-root").dataset.funnelVariantId+'"')&&/"back_stack":\[\d/.test(x))}catch{}s.previousSibling.hidden=!v;s.remove()}</script>`;
const ID_ON_ROOT = String.raw`'+s.closest("#lg-funnel-root").dataset.funnelVariantId+'`;
// A funnel that remembers its visitors names its order of screens on the tag and also looks at the visit saved in this browser.
const BACK_REMEMBERED = String.raw`try{let d=s.closest("#lg-funnel-root").dataset,o='"section_order_hash":"'+s.dataset.order+'"',e=localStorage.getItem("lgd:p:"+d.quoteId);v=v||!Object.values(sessionStorage).some(x=>x.includes(o))&&e.includes(o)&&(e=JSON.parse(e)).exp>Date.now()&&e.v.tuple.content_version==d.contentVersion&&e.v.back_stack.length>0}catch{}`;
const REMEMBERED_TAG = /<script data-order="[0-9a-f]{64}">(?=\{let s=document\.currentScript,v;)/;
// A funnel that also has links to a screen (?lg_screen=) names them on the tag, and such a link gives Back a screen to go to (designs/frame.ts backLinked).
const BACK_LINKED = String.raw`try{let d=s.closest("#lg-funnel-root").dataset,o='"section_order_hash":"'+s.dataset.order+'"',e,k=JSON.parse(s.dataset.links)[new URLSearchParams(location.search).get("lg_screen")];v=v||!Object.values(sessionStorage).some(x=>x.includes(o))&&(k===1||(e=localStorage.getItem("lgd:p:"+d.quoteId)).includes(o)&&(e=JSON.parse(e)).exp>Date.now()&&e.v.tuple.content_version==d.contentVersion&&(k===0||e.v.back_stack.length>0))}catch{}`;
const LINKED_TAG = /<script data-order="[0-9a-f]{64}" data-links="\{&quot;lgs_[0-9A-Z]{26}&quot;:[01](?:,&quot;lgs_[0-9A-Z]{26}&quot;:[01])*\}">(?=\{let s=document\.currentScript,v;)/;
/** The tag this page must have by its own config (serve.ts savedVisitFor); nothing for a piece of a page, which carries no config. */
function tagByConfig(html: string): string | undefined {
  const words = /<script type="application\/json" id="lg-config">([\s\S]*?)<\/script>/.exec(html)?.[1];
  if (words === undefined) return undefined;
  const config = JSON.parse(words), flow = config.dyn?.quote?.flow, here = new Set(config.sections?.map((s: { section_public_id: string }) => s.section_public_id));
  const links = (flow?.links ?? []).filter((l: { section: string }) => here.has(l.section)) as { section: string; who: string }[];
  if (!flow?.remember && !links.some((l) => l.who === "anyone")) return "<script>";
  const by = JSON.stringify(Object.fromEntries(links.map((l) => [l.section, l.who === "anyone" ? 1 : 0]))).replaceAll('"', "&quot;");
  return `<script data-order="${config.section_order_hash}"${links.length ? ` data-links="${by}"` : ""}>`;
}
/** The order of screens and the number of each link on the tag are those of the page's own config, or it throws. */
function rightTag(html: string): string {
  const tag = /<script[^>]*>(?=\{let s=document\.currentScript,v;)/.exec(html)?.[0], want = tagByConfig(html);
  if (tag !== undefined && tag !== (want ?? "<script>")) throw new Error(`the tag behind Back is ${tag}, by the page's config it is ${want ?? "one without a visit"}`);
  return html;
}
const withoutSavedVisit = (page: string): string => takenOut(rightTag(page));
const takenOut = (html: string): string => LINKED_TAG.test(html) ? html.replace(LINKED_TAG, "<script>").replace(BACK_LINKED, "")
  : REMEMBERED_TAG.test(html) ? html.replace(REMEMBERED_TAG, "<script>").replace(BACK_REMEMBERED, "") : html;
/** The line this page must have: with the id on the page's own root, and the visitor's way here only where Back may lead out of the funnel. */
function backLine(html: string): string {
  const id = /<[^>]* id="lg-funnel-root"[^>]* data-funnel-variant-id="([A-Za-z0-9_-]+)"/.exec(html)?.[1];
  const line = id === undefined ? BACK_FIRST_PAINT : BACK_FIRST_PAINT.replace(ID_ON_ROOT, id);
  return html.includes('data-history-fallback="false"') ? line.replace('document.referrer.startsWith(location.origin+"/")||', "") : line;
}
export const withoutFirstMoment = (html: string): string => withoutSavedVisit(html)
  .replace(backLine(html), "")
  .replace(EARLY_CONTINUE, () => EARLY_CONTINUE_THEN);
