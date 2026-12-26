// What the P05 tests share: a map row's own values as stored writes, and a part measured element by element in the four
// places at 390 and 1280.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { chromium, type Browser, type Page, type Route } from "playwright";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import type { MapRow } from "../../src/public/leadgen/look/map/index";
import { inspectorBootstrapJson } from "../../src/admin/leadgen/inspector/engine";
import { writesOf } from "./dyn-look-behaviour-probe";
import { makePart, parts as prepare } from "./dyn-look-check7-inputs";
import { PLACES, teardown, type Place } from "./dyn-look-check7-pages";
import { drawFourPlaces, lookFixture } from "./dyn-look-places";

type Obj = Record<string, any>;
/** The option controls of PLAN-P05 W11 to W16 that sit on a part (the funnel's defaults have no part to ask for). */
export const OPTION_CONTROLS = `
  part-choice/style/look part-multi-select/style/look part-picture-answers/style/look part-picture-answers/style/label-style
  part-yes-no/style/look part-yes-no/style/yes-button/look part-yes-no/style/no-button/look part-car/style/look
  part-address/style/look part-amount/style/look part-contact/style/look part-create-account/style/field-look
  part-create-account/style/labels part-email/style/look part-free-text/style/look part-name/style/look part-number/style/look
  part-number/style/live-line-look part-phone/style/look part-zip/style/look part-dropdown/style/look part-slider/style/look
  part-slider/style/value-shown part-button/style/look part-popup/style/button-look part-exit-offer/style/decline-as
  part-addon-offer/style/skip-as part-foldout/style/look part-slides/style/move-between-slides-with part-story/style/look
  part-story/style/shows-progress-with part-iconlist/style/look part-trust/style/badges-look part-question-group/style/look
  part-table/style/look part-divider/style/line part-popup/style/close-button part-answer-toast/style/look
  part-highlight/style/look part-loading-steps/style/look part-ring-loader/style/look part-scale/style/marker
  part-rating/style/look part-reviews/style/more-style/star-style part-timer/style/digits-look part-plan-stages/style/tabs-look
  part-in-page-progress/style/look part-beforeafter/style/look part-scratch/style/cover-pattern part-get-app/style/badge-look
  part-addon-offer/style/price-lines-look part-plan-cards/style/price-look part-plan-cards/style/badge-look
  part-plan-cards/style/ribbon-look part-legal/style/links part-cycle/style/lines part-subheadline/style/look
  part-trust/style/logos part-checkout/style/summary-look part-checkout/style/card-fields part-cycle/animation/lines
  part-scale/animation/marker part-beforeafter/animation/handle-hint part-in-page-progress/animation/current-step
  part-slider/animation/while-dragging part-trust/animation/logos part-exit-offer/animation/new-price
`.trim().split(/\s+/);
export type Write = { owner: string; path: string; value: unknown };
export type Values = { option: string; writes: Write[] };

/** What a look can change: the browser properties the look writers set on 79239cb64, and what a chart's shapes are drawn
 *  with. The look's own motion values are not here: no old control writes them. */
export const PROPS = `
  --lg-dyn-visuals-fill --lg-dyn-visuals-labels --lg-dyn-visuals-line --lg-dyn-visuals-segment-corners
  --lg-dyn-visuals-segment-gap -webkit-font-smoothing align-content align-items align-self background-color
  background-image border-bottom-color border-bottom-left-radius border-bottom-right-radius border-bottom-style
  border-bottom-width border-left-color border-left-style border-left-width border-right-color border-right-style
  border-right-width border-top-color border-top-left-radius border-top-right-radius border-top-style
  border-top-width box-shadow box-sizing color column-gap display flex-basis flex-direction flex-shrink flex-wrap
  font-family font-size font-style font-weight grid-template-columns height justify-content justify-self
  letter-spacing line-height margin-bottom margin-left margin-right margin-top max-height max-width min-height
  min-width opacity order padding-bottom padding-left padding-right padding-top position row-gap text-align
  text-decoration-line text-transform transform transition-duration transition-timing-function translate width
  z-index fill stroke stroke-width
`.trim().split(/\s+/);
export const WIDTHS = [390, 1280] as const;
/** drawAtBase masks the visitor scripts of its reply. This puts today's back, so both drawings run the same ones. */
export function withScripts(base: string, today: string): string {
  const OPEN = /(<script data-lg-[^>]*>)([\s\S]*?)<\/script>/g, code = new Map([...today.matchAll(OPEN)].map(m => [m[1]!, m[2]!]));
  return base.replace(OPEN, (all, open: string, body: string) => body === "__CODE__" ? `${open}${code.get(open) ?? ""}</script>` : all);
}
export function put(o: Obj, path: string, value: unknown) {
  const keys = path.split("."), leaf = keys.pop()!;
  if (value === null || value === undefined) {
    // Taking a value away makes nothing: an empty group left behind can be refused as a whole (a frame's brand_logos).
    const parent = keys.reduce<any>((v, k) => v?.[k], o);
    if (parent && typeof parent === "object") delete parent[leaf];
    return;
  }
  keys.reduce<Obj>((v, k) => (v[k] !== null && typeof v[k] === "object" ? v[k] : (v[k] = {})), o)[leaf] = structuredClone(value);
}

const CAPTURE = new URL("../fixtures/dyn-look-p05-oldside.json", import.meta.url);
export const captures = (): Record<string, Record<string, Write[]>> => {
  const dir = process.env.P05_STATE;
  if (!dir) return JSON.parse(readFileSync(CAPTURE, "utf8")); // the capture kept with the tests; without it every reader fails
  if (!existsSync(dir)) return {};
  return Object.assign({}, ...readdirSync(dir).filter(f => /^oldside-.*\.json$/.test(f)).sort().map(f => JSON.parse(readFileSync(join(dir, f), "utf8"))));
};
export const WORDS = "other words";
const EDITOR = (JSON.parse(inspectorBootstrapJson()) as { bindings: Record<string, unknown> }).bindings;
/** The values to draw for a row, or why there are none. */
export function valuesOf(row: MapRow, captured = captures()): Values[] | string {
  if (row.binding.kind === "readonly") return [];
  const own = captured[row.control];
  // The capture hides the stored picture's name; the harness draws hero.webp, and a frame with "<media key>" is refused.
  if (own) return Object.entries(own).map(([option, writes]) => ({ option, writes: JSON.parse(JSON.stringify(writes).replaceAll("<media key>", "hero.webp")) as Write[] }));
  const writes = writesOf(row);
  if (typeof writes === "string") {
    // A field the maker types into: other words must not change a look either.
    if (/^a "text(area)?" control/.test(writes)) return [{ option: WORDS, writes: [{ owner: row.binding.owner, path: row.binding.path, value: "Sample words {n}" }] }]; // {n}: the redirect line is refused without it
    return `${writes}; no captured save`;
  }
  // The probe's sample number can stand outside the control's own limits, where the editor lets nobody go: then the middle of them.
  const limits = (EDITOR[row.control] as { number?: { min?: number; max?: number } } | undefined)?.number ?? {}, { min = -Infinity, max = Infinity } = limits;
  const within = (value: unknown) => typeof value === "number" && (value < min || value > max) ? Math.round((min + max) / 2) : value;
  return writes.map(w => ({ option: within(w.value) === w.value ? w.option : `sample ${within(w.value)}`, writes: [...w.remove.map(path => ({ owner: w.owner, path, value: null })),
    ...(w.path === null ? [] : [{ owner: w.owner, path: w.path, value: within(w.value) }])] as Write[] }));
}

let browser: Browser | undefined;
const packs = new Map([...Object.values(LG_DYN_PACKS).map(p => [p.file, p.js] as const), [LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS] as const]);
/** The page's own script of this name; a "__HASH__" name is answered with the built one. */
export const scriptOf = (name: string) => packs.get(name) ?? [...packs].find(([file]) => name.endsWith(".__HASH__.js") && file.startsWith(name.replace("__HASH__.js", "")))?.[1];
/** A page's own requests stay open, as in dyn-look-p05-asold.ts. Answered with "not found", a visitor page gives up on its visit
 *  after 3.2 seconds, shows its error notice and enters the screen again: a slow machine measured that, a fast one the page before. */
const open = (route: Route) => /^(fetch|xhr|ping)$/.test(route.request().resourceType());
const noNotice = async (page: Page, where: string) => {
  if (await page.locator(".lg-runtime-notice").count()) throw new Error(`${where}: the page shows its error notice, so this is no drawing of the value`);
};
/** Opens the document. All of it is answered from memory within a second. In a full run one opening out of thousands got stuck for
 *  30 seconds (26 Dec); such a one is opened again and says so. A page that can't be opened three times is red. */
async function load(page: Page) {
  for (let turn = 1; ; turn++) {
    try { return void await page.goto("https://p05.invalid/", { waitUntil: "load", timeout: turn < 3 ? 15_000 : 30_000 }); }
    catch (error) {
      if (turn === 3 || !/Timeout \d+ms exceeded/.test(String(error))) throw error;
      console.warn(`OPENED AGAIN, turn ${turn}: ${String(error).split("\n")[0]}`);
    }
  }
}
/** One page for each place and width, so a drawing is measured in all of them at the same time. */
const pages = new Map<string, { page: Page; html: string }>();

export async function openPages() {
  if (browser) return;
  browser = await chromium.launch();
  for (const place of PLACES) for (const width of WIDTHS) {
    const page = await browser.newPage({ viewport: { width, height: 900 } }), shown = { page, html: "" };
    await page.route("**/*", route => {
      const { pathname } = new URL(route.request().url()), script = scriptOf(pathname.split("/").pop()!);
      if (open(route)) return;
      return pathname === "/" ? route.fulfill({ contentType: "text/html", body: shown.html })
        : script === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: script });
    });
    pages.set(`${place} ${width}`, shown);
  }
}

/** Per root: every element of the part, by tag and class, with its look properties as computed (`auto` stays `auto`, so a
 *  longer text is no change) and those of its ::before and ::after. */
export type Drawing = Record<string, string[][]>;
function measureInPage({ roots, props }: { roots: string[]; props: string[] }): (Drawing | null)[] {
  const w = globalThis as any, used = /^(width|height|top|left|right|bottom|(min|max)-(width|height)|transform-origin|perspective-origin)$/;
  const box = /^(inline-size|block-size|inset-.*)$/;
  const read = (el: any) => {
    const map = el.computedStyleMap(), css = w.getComputedStyle(el), own = props.map(p => { let v; try { v = map.get(p); } catch {} return v ? String(v) : css.getPropertyValue(p); });
    // What draws nothing is no difference: the width and colour of a side without a border, and how a box without
    // padding, border or size of its own counts them.
    const none = (side: string) => css.getPropertyValue(`border-${side}-style`) === "none", sides = ["top", "right", "bottom", "left"];
    const sized = ["width", "height", "min-width", "min-height", "max-width", "max-height"].some(p => !/^(auto|none|0px|100%)$/.test(own[props.indexOf(p)]!));
    const bare = !sized || sides.every(side => none(side) && parseFloat(css.getPropertyValue(`padding-${side}`)) === 0);
    props.forEach((p, i) => {
      const side = /^border-(top|right|bottom|left)-(width|color)$/.exec(p)?.[1];
      if (p === "box-shadow" && /^rgba\(\d+, \d+, \d+, 0\) [^,]*$/.test(own[i])) own[i] = "none";
      if (side ? none(side) : p === "box-sizing" && bare) own[i] = "";
    });
    for (const pseudo of ["::before", "::after"]) {
      const s = w.getComputedStyle(el, pseudo), drawn = s.content !== "none" && s.content !== "normal";
      own.push(...props.map(p => !drawn || used.test(p) || box.test(p) ? "" : s.getPropertyValue(p)));
    }
    return own;
  };
  const all = roots.map(root => w.document.querySelector(root));
  return all.map(own => {
    if (!own || own.closest("[data-lg-section]")?.hidden) return null; // on a screen that is not reached a part is not measured
    // A part's spacing and motion sit on the boxes around it: up to the last one that holds no other part.
    let found = own;
    while (all.length > 1 && found.parentElement && !all.some(o => o && o !== own && found.parentElement.contains(o))) found = found.parentElement;
    const out: Drawing = {};
    for (const el of [found, ...found.querySelectorAll("*")]) {
      if (/^(SCRIPT|STYLE|TEMPLATE|TITLE|META|LINK|HEAD)$/.test(el.tagName)) continue;
      // The Story part's loop wrapper has no class of its own: named here, so another new DIV is not taken for it.
      const deck = el.hasAttribute("data-lg-story-loop-deck") ? "[loop deck]" : "";
      (out[`${el.tagName} ${[...el.classList].sort().join(".")}${deck}`] ??= []).push(read(el));
    }
    return out;
  });
}
/** Two readings of one page a moment apart: a value that is still moving (a bar that fills) is no look at rest, and is
 *  given as MOVING. Moving in both drawings is no difference; moving in one of them is. */
export const MOVING = "still moving";
export function still(first: (Drawing | null)[], second: (Drawing | null)[]): (Drawing | null)[] {
  return second.map((now, r) => now && Object.fromEntries(Object.entries(now).map(([key, list]) => {
    const was = first[r]?.[key];
    return [key, was?.length === list.length ? list.map((css, i) => css.map((v, n) => same(v, was[i]![n]!) ? v : MOVING)) : list];
  })));
}
/** On a busy machine an entrance can still run: wait for what ends by itself, two seconds at most. A loop never ends. */
const settled = (page: Page) => page.evaluate(() => {
  const w = globalThis as any, ends = w.document.getAnimations().filter((a: any) => a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime));
  return Promise.race([Promise.allSettled(ends.map((a: any) => a.finished)).then(() => 0), new Promise(go => { w.setTimeout(() => go(0), 2_000); })]);
});
/** The parts at `roots` on a whole visitor page, with the parts on its first screen: what the page's own scripts draw only
 *  on a screen that is reached is there too. `prices` answers the price request of a checkout; nothing else is answered. */
export async function measureVisitor(roots: string[], html: string, prices: (body: string) => Promise<Response>) {
  await openPages();
  return Object.fromEntries(await Promise.all(WIDTHS.map(async width => {
    const page = await browser!.newPage({ viewport: { width, height: 900 } }), look = () => page.evaluate(measureInPage, { roots, props: PROPS });
    try {
      await page.route("**/*", async route => {
        const request = route.request(), { pathname } = new URL(request.url()), script = scriptOf(pathname.split("/").pop()!);
        if (pathname === "/") return route.fulfill({ contentType: "text/html", body: html });
        if (pathname === "/lg/dyn/l8/offer") { const res = await prices(request.postData() ?? ""); return route.fulfill({ status: res.status, contentType: "application/json", body: await res.text() }); }
        if (open(route)) return;
        return script === undefined ? route.fulfill({ status: 404, body: "" }) : route.fulfill({ contentType: "text/javascript", body: script });
      });
      await load(page);
      await page.waitForTimeout(1_500); // the sample charts fill within a second
      await settled(page);
      const before = await look();
      await page.waitForTimeout(100);
      const after = await look();
      await noNotice(page, `page ${width}`);
      return [`page ${width}`, still(before, after)] as const;
    } finally { await page.close(); }
  }))) as Record<string, (Drawing | null)[]>;
}
export const ROOT = (id: string) => `[data-question-id="${id}"], [data-lg-dyn-id="${id}"]`;
/** The page's own engine, handed to the test as window.p05Engine. */
const HOOK = '<script defer src="/p05-hook.js"></script>';
packs.set("p05-hook.js", 'window.__LG_DYN__ && window.__LG_DYN__.register("p05", { boot(engine) { window.p05Engine = engine; } });');
/** Set by a planted case only: every visitor page stays on its first screen. */
export const planted = { stay: false };
const idOf = (root: string) => root === "body" ? "q_check7_1" : /"([^"]+)"/.exec(root)![1]!;
/** The visitor page with the hook. The harness's screen of the parts opens for returning visitors only (a rule of its flow);
 *  that one rule is taken off here, or nobody could reach the screen. */
export const visitorPage = (html: string, roots: string[]) => html.replace(/(<script[^>]*id="lg-config"[^>]*>)([\s\S]*?)(<\/script>)/, (_all, open: string, json: string, close: string) => {
  const config = JSON.parse(json), id = idOf(roots[0]!);
  // Read off the page: the config does not name a layout part (Card, Group), and holds one that sticks with the screen's rule.
  const before = html.slice(0, html.search(new RegExp(`<[a-z][^<>]*\\bdata-(question|lg-dyn)-id="${id}"`))), name = [...before.matchAll(/<section\b[^>]*\bdata-lg-section-id="([^"]+)"/g)].at(-1)?.[1];
  const section = config.sections.find((s: Obj) => s.section_public_id === name);
  if (!section) throw new Error(`the screen that holds ${id} is not on the visitor page`);
  for (const s of config.dyn?.quote?.flow?.screens ?? []) if (s.section === section?.section_public_id && s.show_when) {
    // The server copies the screen's rule onto each of its parts; a part's own rule stays.
    const rule = JSON.stringify(s.show_when);
    for (const c of section.components) if (JSON.stringify(c.conditional) === rule) delete c.conditional;
    delete s.show_when;
  }
  return open + JSON.stringify(config).replaceAll("<", "\\u003c") + close;
}).replace("</body>", `${HOOK}</body>`);
/** Goes to the screen that holds the parts: the page's scripts draw some parts only when their screen is reached. */
async function reach(page: Page, roots: string[]) {
  const there = await page.evaluate(([root, parts]) => {
    const w = globalThis as any, e = w.p05Engine, part = w.document.querySelector(root === "body" ? parts : root);
    const index = part ? e?.config.sections.findIndex((_: unknown, i: number) => e.sectionEl(i)?.contains(part)) ?? -1 : -1;
    if (index < 0 || !e.sectionEl(index).hidden) return false;
    e.goTo(index);
    return !e.sectionEl(index).hidden;
  }, [roots[0]!, ROOT(idOf(roots[0]!))] as const);
  if (there) { await page.waitForTimeout(1_100); await settled(page); } // a chart fills within a second
  return there;
}
/** The parts at `roots`, measured in every document given, at 390 and 1280. A part of the visitor page is measured on its own
 *  screen, a whole page on its first screen and on the screen of the parts. `inPage` reads something else than the look properties. */
export async function measureDocs(roots: string[], docs: Partial<Record<Place, string>>, inPage = measureInPage) {
  await openPages();
  const read = async (where: string, html: string) => {
    const shown = pages.get(where)!, { page } = shown, look = () => page.evaluate(inPage, { roots, props: PROPS });
    const visitor = where.startsWith("page ");
    shown.html = visitor ? visitorPage(html, roots) : html;
    await load(page);
    await page.waitForTimeout(400);
    await settled(page);
    const twice = async () => {
      const first = await look();
      await page.waitForTimeout(100);
      const second = await look();
      await noNotice(page, where);
      return still(first, second);
    };
    if (!visitor || planted.stay) return [[where, await twice()]] as const;
    const whole = roots[0] === "body" ? await twice() : null, there = await reach(page, roots);
    return whole ? [[where, whole], ...(there ? [[`${where}, the screen of the parts`, await twice()] as const] : [])] as const : [[where, await twice()]] as const;
  };
  return Object.fromEntries((await Promise.all(PLACES.flatMap(place => docs[place] === undefined ? [] : WIDTHS.map(width => read(`${place} ${width}`, docs[place]!))))).flat());
}
/** The visitor page on the screen of the parts, with its scripts, for a case that types or clicks or needs real positions. */
export async function onPage<T>(roots: string[], fixture: ReturnType<typeof lookFixture>, width: (typeof WIDTHS)[number], run: (page: Page) => Promise<T>, place: "page" | "play" = "page"): Promise<T> {
  await openPages();
  const shown = pages.get(`${place} ${width}`)!, { page } = shown, html = (await drawFourPlaces(fixture, 390))[place]!;
  shown.html = place === "page" ? visitorPage(html, roots) : html;
  await load(page);
  await page.waitForTimeout(400);
  await settled(page);
  if (place === "page") await reach(page, roots);
  return run(page);
}
export const measure = async (roots: string[], fixture: ReturnType<typeof lookFixture>, inPage = measureInPage) => measureDocs(roots, await drawFourPlaces(fixture, 390), inPage);
export async function closePages(): Promise<void> { await browser?.close(); browser = undefined; pages.clear(); await teardown(); }
/** The same value, apart from the browser's rounding: a number may differ by a hundredth. */
const NUMBER = /-?\d*\.?\d+(?:e-?\d+)?/g;
export function same(a: string, b: string) {
  if (a === b) return true;
  const x = a.match(NUMBER) ?? [], y = b.match(NUMBER) ?? [];
  // "0px" and "0%" name the same nothing, so the units are compared only on numbers that are not zero.
  const words = (v: string) => v.replace(/(-?\d*\.?\d+(?:e-?\d+)?)(px|%)?/g, (_m, n: string, unit = "") => Math.abs(Number(n)) < 0.01 ? "0" : `n${unit}`);
  return x.length === y.length && words(a) === words(b) && x.every((n, i) => Math.abs(Number(n) - Number(y[i])) < 0.01);
}
export const NAMES = [...PROPS, ...PROPS.map(p => `::before ${p}`), ...PROPS.map(p => `::after ${p}`)];
/** Look properties that differ between two drawings, on the elements both have the same number of. */
export function differences(a: Drawing, b: Drawing): Map<string, string> {
  const out = new Map<string, string>();
  for (const [key, list] of Object.entries(a)) if (b[key]?.length === list.length) list.forEach((css, i) => css.forEach((v, n) => {
    if (!same(v, b[key]![i]![n]!)) out.set(`${NAMES[n]} on ${key}#${i}`, `${v} → ${b[key]![i]![n]}`);
  }));
  return out;
}

/** Kinds of element one drawing has more or fewer of; differences() leaves these out. */
export const counts = (a: Drawing, b: Drawing) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter(key => a[key]?.length !== b[key]?.length)
  .map(key => `${key}: ${a[key]?.length ?? 0} → ${b[key]?.length ?? 0} elements`);

export const part = (entry: string, serial: number): Obj => { const node = makePart(entry, serial) as Obj; prepare[entry]?.(node); return node; };

