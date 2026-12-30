// Throwaway cause proofs on release 2. Keep the saved page and change just the suspect CSS.
import { chromium, type Browser, type Page } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";
import { call, editorControlBinding, editorWrite, setup, type Check7Harness } from "./helpers/dyn-look-editor-save";
import { teardown } from "./helpers/dyn-look-check7-pages";
import { LEADGEN_FONT_FILES } from "../src/public/leadgen/designs/fonts.generated";
import { runtimeScript } from "./helpers/dyn-look-check7-charts";
import type { Data } from "./helpers/catalogue-edits";

const limit = 180_000;
const steps = ["Small", "Medium", "Large"] as const;
type Step = typeof steps[number];
type Kind = "badges" | "gradient" | "photo" | "story" | "slider" | "text" | "icons" | "buttons";

function choose(part: Data, control: string, value: Step) {
  const result = editorWrite(part, control, editorControlBinding(control)!, value);
  if (typeof result === "string") throw Error(control + " " + result);
  return result;
}

async function request(h: Check7Harness, method: string, path: string, body?: Data, headers?: Record<string, string>) {
  const response = await call(h, method, path, body, headers);
  if (response.status !== 200) throw Error(method + " " + path + " " + response.status + " " + response.text.slice(0, 500));
  return { data: JSON.parse(response.text), etag: response.etag };
}

async function fixture(kind: Kind, step: Step = "Large") {
  const h = await setup();
  const stage = h.everyPart!;
  const entry = { badges: "get-app", gradient: "button", photo: "picture", story: "story",
    slider: "slider", text: "text", icons: "choice", buttons: "choice" }[kind];
  const row = stage.sections.find(s => s.section_name === "part-" + entry)!;
  const path = "/sections/" + row.public_id;
  const opened = await request(h, "GET", path + "?look_view=1");
  const seed = (name: string): Data => JSON.parse(String(stage.sections.find(s => s.section_name === "part-" + name)!.content_json)).components[1];
  const part = seed(entry);
  async function panel(role: string, changes: Data): Promise<Data> {
    // Give the editor's draft to the real look panel. Only its subsequent section Save reaches the visitor.
    const plan = await request(h, "POST", "/looks/plan", { scope: "part", targetId: row.public_id,
      part: { partType: part.type, partIndex: 0, questionId: part.question_id },
      role, draft: { components: [part] }, changes });
    return plan.data.node;
  }
  let components = [part];
  switch (kind) {
    case "badges": {
      part.props = { badge_look: "store_badge", dyn: { button_action: {
        do: "link", links: { ios: "/ios", android: "/android", other: "/other" } } } };
      part.layout = { row: "stores", width: { custom_px: 200 } };
      components.push({ ...seed("text"), layout: { row: "stores" } });
      break;
    }
    case "gradient":
    case "photo": {
      const picture = kind === "photo";
      if (picture) part.props = { logoMediaId: "check7/left.webp" };
      components = [await panel(picture ? "picture" : "button", {
        "box.overlay.colour": "#f02040", "box.overlay.direction": "bottom",
        ...(!picture && { "box.fill.type": "gradient", "box.fill.angle": 90,
          "box.fill.colour": "#1070d0", "box.fill.colour2": "#10d070" }),
      })];
      break;
    }
    case "story":
    case "slider": {
      const story = kind === "story";
      const lines = (line: string) => Array(4).fill(line).join("\n");
      if (story) for (const slide of part.props.slides) slide.text = lines(slide.text);
      // Unlike Story's pre-line paragraph, a slider label collapses newlines.
      else part.props.label = lines(Array(5).fill(part.props.label).join("\u00a0"));
      components = [choose(part, story ? "part-story/style/more-placement/height" : "part-slider/style/more-style/height", step)];
      break;
    }
    case "text":
      components = ["heading", "body"].map(role => choose({ ...part, question_id: role,
        props: { text: part.props.text, role } }, "part-text/style/size", step));
      break;
    case "icons":
    case "buttons":
      part.props = {};
      if (kind === "icons") {
        part.type = "IconCardAnswerGrid";
        for (const choice of part.choices) choice.icon = "star";
        part.props.dyn = { answer_media: { place: "left", size: "s" } };
      }
      // Let the minimum determine the real box height, even on Small.
      const compact = await panel("answer_card", { "box.pad.top": 0, "box.pad.bottom": 0 });
      components = [choose(compact, "part-choice/style/answer-height", step)];
      break;
  }
  await request(h, "PATCH", path, { content_json: { components } }, {
    "If-Match": opened.etag!, "X-Lg-Look-Read-Back": "1",
  });
  const input = await h.today.resolve(h.env.DB, stage.input.site_quote, stage.funnel, stage.variant);
  const sections = input.sections.filter(s => s.section.public_id === row.public_id);
  expect(sections).toHaveLength(1);
  return h.today.page({ ...input, sections }, h.record);
}

afterEach(teardown, limit);
let browser: Browser;
beforeAll(async () => { browser = await chromium.launch({ args: browserArgs }); }, limit);
afterAll(async () => { await browser?.close(); }, limit);

const card = "#lg-funnel-root[data-lg-ready] [data-lg-section-id] .lg-question-card";
const origin = "https://pixels.invalid/";
const photo = '<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200">' +
  '<path fill="#1070d0" d="M0 0h160v200H0z"/><path fill="#10d070" d="M160 0h160v200H160z"/></svg>';

async function visit(kind: Kind, width: number, run: (page: Page) => Promise<void>, step?: Step) {
  const html = await fixture(kind, step);
  const page = await browser.newPage({ viewport: { width, height: 900 }, deviceScaleFactor: 1,
    reducedMotion: "reduce", serviceWorkers: "block" });
  try {
    page.setDefaultTimeout(limit);
    await page.route("**/*", route => {
      const url = route.request().url();
      if (url === origin) return route.fulfill({ contentType: "text/html", body: html });
      const path = new URL(url).pathname;
      if (path === "/lg/attempt") return route.fulfill({ json: { funnel_attempt_id: "pixels" } });
      const js = runtimeScript(path);
      if (js) return route.fulfill({ contentType: "text/javascript", body: js });
      const font = LEADGEN_FONT_FILES.get(path);
      if (font) return route.fulfill({ contentType: "font/woff2", body: Buffer.from(font, "base64") });
      if (path.endsWith("/media/check7/left.webp")) return route.fulfill({ contentType: "image/svg+xml", body: photo });
      return route.abort();
    });
    await page.goto(origin);
    await page.locator('#lg-funnel-root[data-lg-ready="1"] .lg-question-card').waitFor();
    await page.evaluate(async () => { await (globalThis as any).document.fonts.ready; });
    await run(page);
  } finally { await page.close(); }
}

async function pair<T>(page: Page, name: string, read: () => Promise<T>, css: string) {
  const on = await read();
  await page.addStyleTag({ content: css });
  const off = await read();
  console.log(name, JSON.stringify({ on, off }));
  return { on, off };
}

it("get-app-too-narrow-beside-next-part", () => visit("badges", 1280, async page => {
  const names = page.locator(".lg-el-row[data-row-cols='2'] .lg-get-app-name");
  const read = () => names.evaluateAll(nodes => nodes.map((el: any) => {
    const text = el.firstChild;
    const range = el.ownerDocument.createRange();
    // Legal wrapping at the space between words must not count.
    const words = Array.from((text.data as string).matchAll(/\S+/g), match => {
      range.setStart(text, match.index!);
      range.setEnd(text, match.index! + match[0].length);
      return { word: match[0], lines: new Set(Array.from(range.getClientRects(), (r: any) => r.top)).size };
    });
    return { width: el.closest(".lg-get-app-badge").getBoundingClientRect().width, words };
  }));
  const { on, off } = await pair(page, "badges 1280", read,
    `${card} .lg-get-app{grid-template-columns:minmax(0,1fr)}`);
  expect(on).toHaveLength(2);
  expect(off).toHaveLength(2);
  expect(on.some(b => b.words.some(w => w.lines > 1))).toBe(true);
  expect(off.flatMap(b => b.words.map(w => w.lines))).toEqual([1, 1, 1, 1]);
}), limit);

for (const kind of ["story", "slider"] as const) {
  it(kind + " Large, four lines at 390", () => visit(kind, 390, async page => {
    const story = kind === "story";
    const selector = story ? "[data-lg-slide-active] [data-lg-story-text]" : ".lg-label";
    await page.locator(selector).waitFor();
    const read = () => page.locator(selector).evaluate((el: any, story) => {
      const slot = el.closest(".lg-el");
      const box = slot.getBoundingClientRect();
      const range = el.ownerDocument.createRange();
      range.selectNodeContents(el);
      const lines = new Set(Array.from(range.getClientRects(), (r: any) => r.top)).size;
      const text = range.getBoundingClientRect();
      const end = story ? text : slot.querySelector(".lg-range-minmax").getBoundingClientRect();
      return { lines, height: box.height, text: text.height, textOver: text.bottom - box.bottom,
        endOver: end.bottom - box.bottom };
    }, story);
    // The same slot mapping targets the wrapper and the component inside it.
    const inner = story ? '[data-lg-dyn="Story"]' : ".lg-range";
    const { on, off } = await pair(page, kind + " 390", read,
      `${card} .lg-el[data-lg-look],${card} .lg-el[data-lg-look] ${inner}{
        box-sizing:border-box;height:auto!important;min-height:60px!important}`);
    expect([on.lines, off.lines]).toEqual([4, 4]);
    expect(on.height).toBe(60);
    expect(on.textOver).toBeGreaterThan(1);
    expect(on.endOver).toBeGreaterThan(1);
    expect(off.height).toBeGreaterThan(60);
    expect(off.textOver).toBeLessThanOrEqual(1);
    expect(off.endOver).toBeLessThanOrEqual(1);
  }), limit);
}

for (const width of [390, 1280]) {
  it("Large heading and body at " + width, () => visit("text", width, async page => {
    const read = () => page.locator(card).evaluate((el: any) => {
      const px = (node: any) => parseFloat((globalThis as any).getComputedStyle(node).fontSize);
      return { root: px(el.ownerDocument.documentElement), parent: px(el),
        heading: px(el.querySelector(".lg-text-heading")), body: px(el.querySelector(".lg-text-body")) };
    });
    const { on, off } = await pair(page, "Large " + width, read,
      `${card} h2.lg-text-heading{font-size:max(1.25rem,1.5em)!important}
       ${card} p.lg-text-body{font-size:1.25rem!important}`);
    expect([on.heading, on.body]).toEqual([18, 18]);
    expect(off.body).toBeCloseTo(1.25 * on.root);
    expect(off.heading).toBeCloseTo(Math.max(1.25 * on.root, 1.5 * on.parent));
    expect(off.body).toBeGreaterThan(on.body);
  }), limit);
}

for (const kind of ["icons", "buttons"] as const) {
  for (const [i, step] of steps.entries()) {
    const name = kind + " " + step;
    it(name, () => visit(kind, 390, async page => {
      const selector = kind === "icons" ? ".lg-card-grid > .lg-card" : ".lg-answer-group > .lg-btn-answer";
      const target = `${card} ${selector}[data-lg-choice]`;
      const read = () => page.locator(target).evaluateAll(nodes => nodes.map((el: any) => ({
        min: parseFloat((globalThis as any).getComputedStyle(el).minHeight),
        height: el.getBoundingClientRect().height,
      })));
      const before = kind === "icons" ? 60 : [44, 52, 60][i]!;
      const live = [52, 68, 96][i]!;
      const { on, off } = await pair(page, name + " 390", read, `${target}{min-height:${live}px!important}`);
      const both = (px: number) => Array(2).fill({ min: px, height: px });
      expect(on).toEqual(both(before));
      expect(off).toEqual(both(live));
    }, step), limit);
  }
}

// Sample both sides near the top and bottom, clear of the label and rounded corners.
async function pixels(page: Page, selector: string) {
  const png = await page.locator(selector).screenshot({ animations: "disabled" });
  return page.evaluate(async data => {
    const w = globalThis as any;
    const image = new w.Image();
    image.src = "data:image/png;base64," + data;
    await image.decode();
    const canvas = w.document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(image, 0, 0);
    return [0.2, 0.8].flatMap(x => [0.12, 0.88].map(y => ({
      x, y, rgb: Array.from(ctx.getImageData(Math.floor(x * image.width), Math.floor(y * image.height), 1, 1).data)
        .slice(0, 3) as number[],
    })));
  }, png.toString("base64"));
}

for (const kind of ["gradient", "photo"] as const) {
  it("layer over " + kind, () => visit(kind, 390, async page => {
    const picture = kind === "photo";
    const target = picture ? ".lg-image-block-img" : ".lg-btn.lg-continue";
    const selector = card + " " + target;
    if (picture) await page.locator(selector).evaluate((image: any) => image.decode());
    // A background on the img is behind the opaque photo. Paint that same image on top.
    // On the button the second background-image replaces the first. Stack the two instead.
    const css = picture
      ? `${card} .lg-image-block{position:relative}
         ${card} .lg-image-block::after{content:"";position:absolute;inset:0;background-image:inherit;pointer-events:none}`
      : await page.locator(selector).evaluate((el: any, selector) => {
        const layer = (globalThis as any).getComputedStyle(el).backgroundImage;
        const rules = Array.from(el.ownerDocument.styleSheets).flatMap((sheet: any) => Array.from(sheet.cssRules));
        const fill = rules.find((rule: any) => rule.selectorText && el.matches(rule.selectorText)
          && rule.style.backgroundImage.startsWith("linear-gradient(90deg")) as any;
        return `${selector}{background-image:${layer},${fill.style.backgroundImage}!important}`;
      }, selector);
    const { on, off } = await pair(page, kind + " 390", () => pixels(page, selector), css);
    for (const [state, samples] of [["on", on], ["off", off]] as const) {
      for (const { x, y, rgb } of samples) {
        // R2 leaves a solid blue base under the button's fade and hides the photo's fade.
        const mix = picture ? Number(x > 0.5) : state === "on" ? 0 : x;
        const base = [16, 112 + 96 * mix, 208 - 96 * mix];
        const alpha = picture && state === "on" ? 0 : y;
        const expected = [240, 32, 64].map((v, i) => Math.round(base[i]! * (1 - alpha) + v * alpha));
        expected.forEach((v, i) => expect(Math.abs(v - rgb[i]!), `${kind} ${state} ${x},${y} channel ${i}`).toBeLessThan(16));
      }
    }
  }), limit);
}
