import { existsSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { projectSectionComponents, type LeadgenPublicConfig } from "../src/public/leadgen/config-dto";
import { screenLayoutStyle } from "../src/public/leadgen/designs/exact-frame";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { paintLayoutCanvas } from "../src/public/leadgen/dynamic/r6-p07/canvas";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { renderVariantSectionsHtml } from "../src/public/leadgen/serve";
import { parts, sample, type Data } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";

const ink = { hex: "#345678", alpha: 100 };
const path = "props.dyn.exact_style";
function part(entry: string, roles: Data, props: Data = {}) {
  const node = sample(parts(entry, {})[0]!, entry);
  node.props = { ...node.props, ...props, dyn: { ...node.props.dyn, ...props.dyn, exact_style: { [entry]: roles } } };
  return node;
}
function visitor(...components: Data[]) {
  const section = { content_json: JSON.stringify({ components }), continue_mode: "button", public_id: "test" };
  return renderVariantSectionsHtml([{ section, position: 0 }] as any, getFunnelDesign(), null);
}

it("ignores malformed legacy children and never imports styles from non-containers", () => {
  const text = sample("TextBlock", "part-text");
  expect(visitor({ ...text, children: [null, "old", part("part-text", { root: { size: 99 } })] })).toBe(visitor(text));
});

it("does not load scripts for literal author copy or quoted attributes", () => {
  const words = '@layer lg- data-lg-exact-cover="paint"';
  const text = sample("TextBlock", "part-text");
  text.props.text = words;
  const photo = sample("ImageBlock", "part-picture");
  photo.props.alt = words;
  expect(screenLayoutStyle(visitor(text, photo))).toBe("");
  expect(screenLayoutStyle(visitor(text, part("part-text", { root: { size: 24 } })))).toBe("");
});

it("retains the editable styles of older drafts with an unavailable role", () => {
  const node = part("part-headline", { root: { size: 31 }, link: { size: 23 } });
  expect(visitor(node)).toContain("font-size:31px!important");
});

it("retains screen sizing when a part contributes its own responsive sheet", () => {
  const answers = part("part-choice", { answer: { width: "50%", widthDesktop: "35%", motion: "fade", opacity: 70 } });
  const section = {
    public_id: "screen", continue_mode: "button", content_json: JSON.stringify({ components: [answers] }),
    design_overrides_json: JSON.stringify({ exactStyle: { "screen-settings": { page: { height: "75%" } } } }),
  };
  const html = renderVariantSectionsHtml([{ section, position: 0 }] as any, getFunnelDesign(), null);
  expect(html).toContain("data-lg-row-share");
  expect(screenLayoutStyle(html)).toContain("height:75dvh");
});

it("honours the picture frame on the real projected classic path", () => {
  const photo = part("part-picture", { root: { width: "206px", height: "124px" }, picture: { fit: "cover" } }, { image_fit: "contain" });
  const components = projectSectionComponents([photo] as any, true);
  expect(usesDynamic({ sections: [{ components }] } as LeadgenPublicConfig)).toBe(false);
  const html = visitor(photo);
  expect(html).not.toContain("object-fit:contain!important");
  expect(html).toMatch(/<img [^>]*height:100%/);
  expect(html).toContain("object-fit:cover!important");
});

describe.skipIf(!existsSync(chromium.executablePath()))("exact settings on saved records", () => {
  let browser: Browser, page: Page, db: Awaited<ReturnType<typeof openCatalogue>>;
  let documentHtml = "";
  beforeAll(async () => {
    db = await openCatalogue();
    browser = await chromium.launch({ args: ["--single-process"] });
    page = await browser.newPage({ reducedMotion: "reduce" });
    page.setDefaultTimeout(2500);
    const sources = new Map(Object.values(LG_DYN_PACKS).map(p => [p.file, p.js]));
    sources.set(LG_DYN_ENGINE_FILE, LG_DYN_ENGINE_JS);
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (url.pathname === "/") return route.fulfill({ contentType: "text/html", body: documentHtml });
      const js = sources.get(url.pathname.split("/").at(-1)!);
      if (js) return route.fulfill({ contentType: "text/javascript", body: js });
      if (route.request().resourceType() === "image") return route.fulfill({ contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="red"/></svg>' });
      return route.abort();
    });
  });
  afterAll(async () => { await browser?.close(); db?.close(); });

  async function show(node: Data, canvas = false) {
    const saved = await db.save("part", node, path);
    const body = { content_json: { components: [saved] }, viewport: "mobile",
      ...(canvas ? { studio_canvas: true } : { studio_play: true, runtime: true }) };
    const result = (await db.request("POST", "/sections/preview", body)).preview;
    documentHtml = canvas ? "<!doctype html><style>" + result.css + "</style>" + result.html : result.events_html;
    await page.goto("https://visitor.invalid/");
    if (canvas) await page.evaluate(({ fn, saved }) => {
      const w = globalThis as Data;
      w.cleanup = w.eval("(" + fn + ")")(w.document, [saved], {}, () => "", "");
    }, { fn: paintLayoutCanvas.toString(), saved });
  }

  it("counts authored slides only, including parts with inline and media styles", async () => {
    const deck = sample("Stack?props.dyn.show_as.mode=slides", "part-slides");
    const first = part("part-text", { number: { size: 32 }, quote: { weight: 600 } }, { text: "“First” 23" });
    const second = part("part-choice", { answer: { width: "50%" }, answerImage: { fit: "contain" } });
    deck.children = [{ ...first, question_id: "first" }, { ...second, question_id: "second" }];
    expect(visitor(deck)).not.toMatch(/<div class="lg-stack"[^>]*>[\s\S]*?<style>\[data-lg-exact/);
    await show(deck);
    expect(await page.locator("[data-lg-slide-dot]").count()).toBe(2);
    expect(await page.locator("[data-lg-slide-track] > style").count()).toBe(0);
    expect(await page.locator("[data-lg-number]").evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).fontSize)).toBe("32px");
  });

  it("preserves live stroke length for a quarter ring and a plotted line, including pattern changes", async () => {
    for (const borderStyle of ["solid", "dashed", "dotted"]) {
      const node = part("part-ring-loader", { arc: { borderStyle } }, { end: { num: 25 }, fill: { mode: "value", seconds: 1, show: "percent" } });
      await show(node);
      const result = await page.locator(".lg-dyn-visual > svg > :nth-child(2)").evaluate((el: any) => {
        const s = el.ownerDocument.defaultView.getComputedStyle(el);
        return { length: parseFloat(s.strokeDasharray), offset: parseFloat(s.strokeDashoffset), mask: s.maskImage };
      });
      expect(result.offset / result.length, borderStyle).toBeCloseTo(.75, 3);
      if (borderStyle !== "solid") expect(result.mask).not.toBe("none");
    }
    await show(part("part-line-chart", { line: { borderStyle: "dotted" } }));
    expect(await page.locator("[data-lg-dyn-plot] > path[fill=none]").evaluate((el: any) =>
      el.ownerDocument.defaultView.getComputedStyle(el).strokeDasharray)).toBe("1px");
  }, 15000);

  it("draws both radial colours and moves the arc with the handle", async () => {
    const node = part("part-slider", { track: { background: ink }, fill: { background: { hex: "#aabbcc", alpha: 100 } } },
      { slider_type: "radial", default: 25, step: 1 });
    await show(node);
    const read = () => page.locator(".lg-range-radial-outer").evaluate((el: any) => {
      const win = el.ownerDocument.defaultView, fill = el.querySelector(".lg-range-radial-fill");
      const arc = fill && win.getComputedStyle(fill);
      return [win.getComputedStyle(el).backgroundColor, arc?.backgroundColor, arc?.maskImage];
    });
    expect(await read()).toEqual(["rgb(52, 86, 120)", "rgb(170, 187, 204)", expect.stringContaining("90deg")]);
    await page.locator("input[type=range]").evaluate((el: any) => {
      el.value = "75";
      el.dispatchEvent(new el.ownerDocument.defaultView.Event("input", { bubbles: true }));
    });
    expect((await read())[2]).toContain("270deg");
  });

  it("lays out an exact Card gap on the unit canvas as well as Play", async () => {
    const card = part("part-card", { root: { gap: 37 } });
    for (const child of card.children) child.props.role = "body";
    for (const canvas of [true, false]) {
      await show(card, canvas);
      expect(await page.locator(".lg-card-panel > p").evaluateAll(([a, b]) =>
        b!.getBoundingClientRect().top - a!.getBoundingClientRect().bottom)).toBeCloseTo(37);
    }
  });

  it("fades to the authored opacity and respects reduced motion", async () => {
    const node = part("part-headline", { root: { opacity: 60, motion: "fade", duration: 900, easing: "linear" } });
    await page.emulateMedia({ reducedMotion: "no-preference" });
    try {
      await show(node);
      const heading = page.locator("[data-lg-exact]").first();
      const opacity = () => heading.evaluate((el: any) => Number(el.ownerDocument.defaultView.getComputedStyle(el).opacity));
      await heading.evaluate((el: any) => { const a = el.getAnimations()[0]; a.pause(); a.currentTime = 450; });
      expect(await opacity()).toBeCloseTo(.3, 2);
      await heading.evaluate((el: any) => el.getAnimations()[0].finish());
      expect(await opacity()).toBe(.6);
      await page.emulateMedia({ reducedMotion: "reduce" });
      expect(await opacity()).toBe(.6);
    } finally { await page.emulateMedia({ reducedMotion: "reduce" }); }
  });

  it("fades to the chosen opacity even on a chart label with inline opacity", async () => {
    const node = part("part-scale", { mark: { opacity: 40, motion: "fade", duration: 900, easing: "linear" } });
    node.props.scale.reference_mark = "Reference";
    await page.emulateMedia({ reducedMotion: "no-preference" });
    try {
      await show(node);
      const mark = page.locator("[data-lg-dyn-scale-reference-mark]");
      const values = await mark.evaluate((el: any) => {
        const anim = el.getAnimations().find((a: any) => a.animationName?.startsWith("lg-exact-fade"));
        const opacity = () => Number(el.ownerDocument.defaultView.getComputedStyle(el).opacity);
        anim.pause();
        anim.currentTime = 450;
        const mid = opacity();
        anim.finish();
        return [mid, opacity()];
      });
      expect(values).toEqual([.2, .4]);
      await page.emulateMedia({ reducedMotion: "reduce" });
      expect(await mark.evaluate((el: any) => el.ownerDocument.defaultView.getComputedStyle(el).opacity)).toBe("0.4");
    } finally { await page.emulateMedia({ reducedMotion: "reduce" }); }
  });

  it("keeps the editable track separate from navigation and restores authored children on cleanup", async () => {
    const node = part("part-slides", { track: { padding: 17, background: ink } });
    for (const child of node.children) child.props.role = "body";
    for (const canvas of [true, false]) {
      await show(node, canvas);
      const track = page.locator("[data-lg-slide-track]");
      expect(await track.count()).toBe(1);
      expect(await track.evaluate((el: any) => {
        const style = el.ownerDocument.defaultView.getComputedStyle(el);
        return [style.padding, style.backgroundColor, el.children.length];
      })).toEqual(["17px", "rgb(52, 86, 120)", 2]);
      if (canvas) {
        await page.evaluate(() => (globalThis as Data).cleanup());
        expect(await page.locator(".lg-stack > p").count()).toBe(2);
      }
    }
  });

  it("sizes and crops the actual icon-list picture in Play and the canvas", async () => {
    const icon = { kind: "picture", media: "sample.webp" };
    const node = part("part-iconlist", { icon: { fit: "cover", ratio: 2, place: { x: 21, y: 82 }, width: "50px" } },
      { role: "body", text: "First", dyn: { icon_list: { items: [{ title: "First", icon }] } } });
    for (const canvas of [true, false]) {
      await show(node, canvas);
      expect(await page.locator(".lg-text-li img").first().evaluate((el: any) => {
        const s = el.ownerDocument.defaultView.getComputedStyle(el);
        return [s.objectFit, s.objectPosition, s.width, s.height];
      })).toEqual(["cover", "21% 82%", "50px", "25px"]);
    }
  });

  it("uses cover typography and picture fit in the scratch bitmap and the editable cover", async () => {
    const cover = { weight: 400, size: 20, lineHeight: 26, spacing: 2, colour: ink, capitals: "uppercase", align: "left",
      fit: "contain", ratio: 1, place: { x: 0, y: 100 }, width: "200px" };
    const node = part("part-scratch", { root: { width: "200px", height: "200px" }, cover },
      { dyn: { scratch: { cover: "picture", text: "test" } } });
    node.children.push({ ...sample("ImageBlock", "part-picture"), question_id: "photo" });
    expect(screenLayoutStyle(visitor(node))).toContain(LG_DYN_PACKS["l3-exact-frame"]!.file);
    await show(node, true);
    expect(await page.locator("[data-studio-layout-cover] > img").evaluate((el: any) => {
      const s = el.ownerDocument.defaultView.getComputedStyle(el);
      return [s.objectFit, s.objectPosition];
    })).toEqual(["contain", "0% 100%"]);
    await show(node);
    const result = await page.locator("canvas[data-lg-scratch-cover]").evaluate((el: any) => {
      const ctx = el.getContext("2d");
      const pixel = (y: number) => Array.from(ctx.getImageData(20, y, 1, 1).data);
      return [el.width, el.height, ctx.font, ctx.letterSpacing, pixel(20), pixel(180), ctx.fillStyle, ctx.textAlign];
    });
    expect(result.slice(0, 4)).toEqual([200, 200, expect.stringContaining("20px"), "2px"]);
    expect(result[4]).not.toEqual([255, 0, 0, 255]);
    expect(result[5]).toEqual([255, 0, 0, 255]);
    expect(result.slice(6)).toEqual(["#345678", "left"]);
  });

  it("keeps scratched pixels clear on late image loads and repaints after a full size reset", async () => {
    const dimensions = { width: "200px", widthDesktop: "240px", height: "200px" };
    const node = part("part-scratch", { root: dimensions, cover: { ...dimensions, size: 21, fit: "cover" } },
      { dyn: { scratch: { cover: "picture", text: "Reveal" } } });
    node.children.push({ ...sample("ImageBlock", "part-picture"), question_id: "photo" });
    await page.setViewportSize({ width: 390, height: 920 });
    try {
      await show(node);
      const bitmap = page.locator("canvas[data-lg-scratch-cover]");
      const pixel = () => bitmap.evaluate((el: any) => Array.from(el.getContext("2d").getImageData(30, 30, 1, 1).data));
      expect(await pixel()).toEqual([255, 0, 0, 255]);
      await bitmap.click({ position: { x: 30, y: 30 } });
      await page.locator("[data-lg-exact-cover] img").first().dispatchEvent("load");
      expect((await pixel())[3]).toBe(0);
      await page.setViewportSize({ width: 1280, height: 920 });
      await expect.poll(() => bitmap.getAttribute("width")).toBe("240");
      expect(await pixel()).toEqual([255, 0, 0, 255]);
      expect(await bitmap.evaluate((el: any) => el.getContext("2d").font)).toContain("21px");
    } finally { await page.setViewportSize({ width: 1280, height: 920 }); }
  });

  it("applies corners to the point bubble rectangle", async () => {
    const node = part("part-line-chart", { bubble: { corners: 7 } });
    node.props.line.point_labels = "bubble";
    await show(node);
    expect(await page.locator("[data-lg-dyn-line-point-bubble] rect").first().evaluate((el: any) =>
      el.ownerDocument.defaultView.getComputedStyle(el).rx)).toBe("7px");
  });
});
