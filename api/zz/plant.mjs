// T455: one planted fault per condition of the two inline pieces.
// node plant.mjs <name> [folder with src, default .]   edits src in place; node plant.mjs --list
// A piece that is not found as often as it must be stops with exit 1 and leaves the file alone.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
const FRAME = "src/public/leadgen/designs/frame.ts", SERVE = "src/public/leadgen/serve.ts";
// J: a string of the source may be broken into two lines at this place ("' +\n  '").
const J = String.raw`(?:' \+\s*')?`;
const re = (...parts) => new RegExp(parts.join(J), "g");
const r = String.raw;
// [file, [what is looked for, what stands there then, how often at least]...]
export const FAULTS = {
  // Row 10, Back's first moment
  "back-missing": [FRAME, [/if \(visitorPage\) btn \+= backFirstPaint/g, "if (visitorPage && Date.now() < 0) btn += backFirstPaint"]],
  "back-always-hidden": [FRAME, [/\.hidden=!v/g, ".hidden=!0"]],
  "back-always-shown": [FRAME, [/\.hidden=!v/g, ".hidden=!1"]],
  "back-referrer-ignored": [FRAME, [/document\.referrer\.startsWith\(location\.origin\+"\/"\)/g, "0"]],
  "back-own-site-dropped": [FRAME, [/document\.referrer\.startsWith\(location\.origin\+"\/"\)/g, 'document.referrer>""']],
  "back-own-visit-ignored": [FRAME, [/\/"back_stack":\\\\\[\\\\d\/\.test\(x\)/g, "0"]],
  "back-other-funnel-counted": [FRAME, [/x\.includes\(\\'"funnel_variant_id":"[^&]*?&&/g, ""]],
  "back-empty-stack-counted": [FRAME, [/\/"back_stack":\\\\\[\\\\d\/\.test\(x\)/g, '/"back_stack":/.test(x)']],
  "back-remembered-ignored": [FRAME, [/\(links \? backLinked\([^)]*\) : BACK_REMEMBERED\) \+ /g, '"" + ']],
  "back-order-dropped": [FRAME, [re(r`&&`, r`e\.includes\(o\)`), ""]],
  "back-age-dropped": [FRAME, [/\(e=JSON\.parse\(e\)\)\.exp>Date\.now\(\)/g, "(e=JSON.parse(e))"]],
  "back-version-dropped": [FRAME, [/e\.v\.tuple\.content_version==d\.contentVersion/g, "1"]],
  "back-tab-first-dropped": [FRAME, [/!Object\.values\(sessionStorage\)\.some\(x=>x\.includes\(o\)\)/g, "1"]],
  "back-link-anyone-dropped": [FRAME, [/k===1/g, "0"]],
  "back-link-returning-dropped": [FRAME, [/k===0/g, "0"]],
  "back-storage-throws": [FRAME, [/try\{v=/g, "{v="], [/catch\{\}((?:' \+\s*')?s\.previousSibling\.hidden)/g, "$1"]],
  // Row 11, the early Continue
  "ring-none": [SERVE, [re(r`a\.loading="true",`, r`x\.w=setInterval`), "x.w=setInterval"]],
  "ring-ends-at-once": [SERVE, [/performance\.now\(\)-t>3e4/g, "1"]],
  "ring-stays-screen-went": [SERVE, [/x\.closest\("\[hidden\]"\)\|\|/g, ""]],
  "ring-stays-answer-missing": [SERVE, [/d\.querySelector\("\.lg-error[^|]*\|\|/g, ""]],
  "ring-stays-first-request": [SERVE, [/window\.__LG_ENGINE__\.getState\(\)\.funnel_attempt_id/g, "0"]],
  "ring-stays-no-engine": [SERVE, [/\+\+k>30/g, "0"]],
  "ring-stays-30-s": [SERVE, [/performance\.now\(\)-t>3e4\|\|/g, ""]],
  "press-counted-twice": [SERVE, [/r\.el==x&&q\.splice\(i,1\)/g, "0"]],
  "press-let-through": [SERVE, [/x\.w&&e\.stopImmediatePropagation\(\)/g, "0"]],
  "press-time-not-carried": [SERVE, [/q\.push\(\{el:x,t\}\)/g, "q.push({el:x,t:Date.now()})"]],
  "paint-no-spinner": [SERVE, [/CSS\.supports\("[^"]*"\)/g, "1"]],
  "paint-on-apple": [SERVE, [/CSS\.supports\("[^"]*"\)/g, "0"]],
  "paint-before-typing-box": [SERVE, [/\/[^/\n]*text(?:\(area\)\?)?\|email\|tel[^/\n]*\/(?=\.test\()/g, "/(?!)/"]],
};
export function plant(name, src) {
  const [, ...edits] = FAULTS[name];
  for (const [from, to] of edits) {
    if (!src.match(from)) throw new Error(`PLANT ${name}: not found: ${from}`);
    src = src.replace(from, to);
  }
  return src;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [name, root = "."] = process.argv.slice(2);
  if (name === "--list") console.log(Object.keys(FAULTS).join("\n"));
  else if (!FAULTS[name]) { console.error("PLANT: no fault named " + name); process.exit(1); }
  else {
    const file = root + "/" + FAULTS[name][0];
    try { const was = fs.readFileSync(file, "utf8"), now = plant(name, was); if (now === was) throw new Error(`PLANT ${name}: nothing changed`); fs.writeFileSync(file, now); }
    catch (e) { console.error(String(e.message)); process.exit(1); }
    console.log("PLANTED " + name);
  }
}
