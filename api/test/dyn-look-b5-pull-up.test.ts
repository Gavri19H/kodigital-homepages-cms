// B5, card 009 (REQUESTS rows 2908, 2933, 2934, 2995, 2999): "Pull up over the part above" beside "Space above and below" of the part before.
// The editor's phone and the visitor page, side by side, at 390 and 1280.
// Expected values, from: S0, row 2933: the editor shows what the page shows; the control's own words, l3/container.ts "Pull up
// over the part above": the part lies over the one before it by the picked step (l3/options.ts: --lg-space-<step>).
import { mkdirSync } from "node:fs";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, expect, it } from "vitest";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { closePages, part, WIDTHS } from "./helpers/dyn-look-p05-draw";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";

type Obj = Record<string, any>;
const packs = new Map<string, string>([...Object.values(LG_DYN_PACKS).map(p => [p.file, p.js] as const), [LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS]]);
const HOOK = "window.__LG_DYN__ && window.__LG_DYN__.register('b5', { boot(engine) { window.b5Engine = engine; } });";
let browser: Browser;
beforeAll(async () => { browser = await chromium.launch(); });
afterAll(async () => { await browser?.close(); await closePages(); });

const withDyn = (node: Obj, dyn: Obj): Obj => ({ ...node, props: { ...node.props, dyn: { ...node.props?.dyn, ...dyn } } });
const ABOVE = "Words above the card", INSIDE = "Words inside the card";

/** The test funnel opens this screen for returning visitors only; that rule is taken off, as in helpers/dyn-look-p05-draw.ts. */
const visitorPage = (html: string) => html.replace(/(<script[^>]*id="lg-config"[^>]*>)([\s\S]*?)(<\/script>)/, (_all, open: string, json: string, close: string) => {
  const config = JSON.parse(json);
  for (const screen of config.dyn?.quote?.flow?.screens ?? []) if (screen.show_when) {
    const rule = JSON.stringify(screen.show_when);
    for (const part of config.sections.find((s: Obj) => s.section_public_id === screen.section)?.components ?? []) if (JSON.stringify(part.conditional) === rule) delete part.conditional;
    delete screen.show_when;
  }
  return open + JSON.stringify(config).replaceAll("<", "\\u003c") + close;
}).replace("</body>", '<script defer src="/b5-hook.js"></script></body>');

/** How far the second part lies over the first one in px (negative = a gap). */
async function overlap(html: string, visitor: boolean, width: number, picture: string) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  try {
    await page.route("**/*", route => {
      const name = new URL(route.request().url()).pathname, file = name.split("/").pop()!;
      if (name === "/") return route.fulfill({ contentType: "text/html", body: visitor ? visitorPage(html) : html });
      const script = file === "b5-hook.js" ? HOOK : packs.get(file) ?? [...packs].find(([f]) => file.endsWith(".__HASH__.js") && f.startsWith(file.replace("__HASH__.js", "")))?.[1];
      if (script !== undefined) return route.fulfill({ contentType: "text/javascript", body: script });
      return /^(fetch|xhr|ping)$/.test(route.request().resourceType()) ? undefined : route.fulfill({ status: 404, body: "" });
    });
    await page.goto("https://b5.invalid/", { waitUntil: "load" });
    if (visitor) await page.evaluate(words => {
      const e = (globalThis as any).b5Engine;
      const index = e.config.sections.findIndex((_: unknown, i: number) => e.sectionEl(i)?.textContent.includes(words));
      if (index < 0) throw new Error("the screen with the card is not on the visitor page");
      e.goTo(index);
    }, INSIDE);
    await page.waitForTimeout(1_200);
    const out = await page.evaluate(([above, inside]) => {
      const d = (globalThis as any).document;
      const leaf = (words: string) => [...d.querySelectorAll("p,div,span")].filter((el: any) => el.textContent.trim() === words && el.getClientRects().length).at(-1) as any;
      const one = leaf(above), words = leaf(inside), two = words?.closest(".lg-card-panel");
      if (!one || !two) return null;
      two.scrollIntoView({ block: "center" });
      const box = two.getBoundingClientRect();
      // `inside`: from the nearest box around both parts, for a pulled part that has nothing above it.
      let around = two.parentElement; while (!around.contains(one)) around = around.parentElement;
      return { over: Math.round(one.getBoundingClientRect().bottom - box.top), inside: Math.round(box.top - around.getBoundingClientRect().top) };
    }, [ABOVE, INSIDE] as const);
    if (process.env.B5_PICTURES) { mkdirSync(process.env.B5_PICTURES, { recursive: true }); await page.screenshot({ path: `${process.env.B5_PICTURES}/${picture}-${width}-${visitor ? "page" : "editor"}.png` }); }
    return out;
  } finally { await page.close(); }
}

const text = (serial: number, words: string): Obj => { const node = part("part-text", serial) as Obj; return { ...node, props: { ...node.props, text: words } }; };
const words = text(1, ABOVE), card: Obj = { ...part("part-card", 2) as Obj, children: [text(3, INSIDE)] };
const space = (node: Obj, step: string) => withDyn(node, { spacing: { space_above_below: step } });
const pull = (step: string, node = card) => withDyn(node, { pull_up: { step } });
const group = (serial: number, children: Obj[], props: Obj = {}): Obj => { const node = part("part-group", serial) as Obj; return { ...node, props: { ...node.props, ...props }, children }; };
const row = (node: Obj) => ({ ...node, layout: { ...node.layout, row: "row_b5" } });
const last = text(9, "Words after it");
const cases: [string, Obj[]][] = [
  ["nothing set above", [words, pull("lg")]],
  ...["sm", "md", "lg"].flatMap((step): [string, Obj[]][] => [
    [`Space above and below None above, pull-up ${step}`, [space(words, "none"), pull(step)]],
    [`Space above and below Medium above, pull-up ${step}`, [space(words, "m"), pull(step)]]]),
  // P01's points (row 2995) and S0's extra cases (row 2999).
  ["own space None on the pulled part", [words, space(pull("lg"), "none")]],
  ["own space Large on the pulled part", [space(words, "m"), space(pull("lg"), "l")]],
  ["pulled part first, space below it", [pull("lg"), space(words, "m")]],
  ["pulled card in a Group", [group(4, [space(words, "none"), pull("lg"), last])]],
  ["pulled card first in a Group, space above the Group", [space(words, "none"), group(4, [pull("lg"), last])]],
  ["pulled card in a row, space above the row", [space(words, "none"), row(pull("lg")), row(last)]],
  ["pulled card in a Group with other spaced joints", [group(4, [words, pull("lg"), space(last, "none")])]],
];
for (const [name, parts] of cases) for (const width of WIDTHS) {
  it(`${name}: editor and page show the same, ${width}`, async () => {
    const docs = await drawFourPlaces(lookFixture({ parts }), width);
    const file = name.replace(/\W+/g, "-");
    const editor = await overlap(docs.canvas, false, width, file), page = await overlap(docs.page, true, width, file);
    console.log("B5", name, width, JSON.stringify({ editor, page }));
    expect(editor, "both parts are drawn in the editor").not.toBeNull();
    expect(page, "both parts are drawn on the page").not.toBeNull();
    expect(page, "page as the editor").toEqual(editor);
  }, 240_000);
}
