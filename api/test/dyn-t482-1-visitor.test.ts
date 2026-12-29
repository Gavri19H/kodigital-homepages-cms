import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, env, type SqliteDb } from "./helpers/x06-a2-sqlite";
type Part = Record<string, unknown>;
type Page = { html: string; css: string };
const site = "layout-test";
const kinds = ["card", "contact", "group", "columns", "grid"];
const role = (kind: string) => kind === "card" ? "info_card" : kind === "columns" || kind === "grid" ? "slot" : "group_box";
const target = (kind: string) => ({ info_card: ".lg-card-panel", slot: ".lg-el", group_box: ".lg-stack" })[role(kind)];
function layout(kind: string, values: Part | null, id = 1, children?: Part[]): Part {
  const part = makePart("part-" + kind, id);
  return { ...part, children: children ?? part.children ?? [makePart("part-text", id + 100)],
    ...(values && { look: { [role(kind)]: values } }) };
}
let db: SqliteDb;
beforeAll(async () => {
  db = seed();
  addSite(db, site, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
  db.prepare("UPDATE leadgen_funnels SET frame_config_json = ?").run(JSON.stringify({ version: 1, template: "centered" }));
  db.prepare("UPDATE leadgen_sections SET content_json = ?, status = 'active'").run('{"components":[]}');
  await markNewerEngine(db);
});
afterAll(() => db.close());

function screen(components: Part[], section: string = SEC.a) {
  db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify({ components }), section);
}
function documentPage(html: string): Page {
  return { html, css: /<style id="lg-dyn-theme">([\s\S]*?)<\/style>/.exec(html)?.[1] ?? "" };
}
async function visitor(components: Part[]) {
  screen(components);
  const { ctx, promises } = ctxCapture();
  const res = await leadgenPublicRouter.request("https://" + site + ".example/lg", { headers: { Cookie: "ko_sid=test" } },
    { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" }, ctx);
  expect(res.status).toBe(200);
  const html = await res.text();
  await Promise.all(promises);
  return documentPage(html);
}

import { beforeAll, afterAll, expect, it, describe } from "vitest";
import { chromium } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { load } from "../scripts/dyn-look/check7";

const browser = () => chromium.launch({ args: browserArgs });
let chrome: Awaited<ReturnType<typeof browser>>;
beforeAll(async () => { chrome = await browser(); });
afterAll(async () => { await chrome?.close(); });

const looks = (i: number) => ({
  "box.corners.all": 8 + i, "box.fill.colour": "#123456", "box.shadow.x": 3,
  "box.shadow.y": 5, "box.shadow.blur": 7, "box.shadow.spread": 1, "box.shadow.colour": "#654321",
  "box.pad.top": 11 + i, "place.above": 17 + i,
});

describe("piece 3", () => {
  for (const width of [390, 1280]) {
    const drawing = async (hidden: boolean) => {
      const components = kinds.map((kind, i) => {
        const child = { ...makePart("part-text", 70 + i), question_id: "child" + i,
          props: { text: "Conditional text " + i, role: "body" },
          ...(hidden && { conditional: { when: "age", op: "gte", value: 18 } }) };
        return layout(kind, looks(i), 10 + i, [layout("card", looks(i + 5), 30 + i, [child])]);
      });
      const { html } = await visitor(components);
      const page = await chrome.newPage({ viewport: { width, height: 900 } });
      try {
        await page.route("**/*", r => r.fulfill({ status: 404 }));
        await load(page, html, "headline");
        return await page.evaluate(({ names, targets }) => {
          const doc = (globalThis as any).document;
          return names.map((name, i) => {
            const child = [...doc.querySelectorAll("[data-question-id], p, span, div")]
              .filter(e => e.textContent.trim() === "Conditional text " + i).at(-1);
            const card = child?.closest(".lg-card-panel");
            const outer = card?.parentElement?.closest(targets[i] + "[data-lg-look]");
            const read = (node: any) => {
              if (!node) return null;
              const style = (globalThis as any).getComputedStyle(node);
              return { radius: style.borderTopLeftRadius, fill: style.backgroundColor, shadow: style.boxShadow,
                top: style.paddingTop, margin: style.marginTop, painted: node.getBoundingClientRect().width > 0 };
            };
            return { name, child: child ? child.getClientRects().length > 0 : null, outer: read(outer), nested: read(card) };
          });
        }, { names: kinds, targets: kinds.map(target) });
      } finally { await page.close(); }
    };
    let readings: Promise<Awaited<ReturnType<typeof drawing>>[]> | undefined;
    const both = () => readings ??= (async () => [await drawing(false), await drawing(true)])();
    const verify = async (which: string[]) => {
      for (const [mode, list] of (await both()).entries()) for (const [i, row] of list.entries()) {
        if (!which.includes(row.name)) continue;
        const what = row.name + (mode ? " after rule hides child" : " with visible child");
        expect.soft(row.child, what).toBe(!mode);
        for (const [box, n] of [[row.outer, i], [row.nested, i + 5]] as const) {
          expect.soft(box, what + (n === i ? " parent" : " nested Card")).toMatchObject({
            radius: 8 + n + "px", fill: "rgb(18, 52, 86)", top: 11 + n + "px", painted: true,
            shadow: expect.stringContaining("rgb(101, 67, 33) 3px 5px 7px 1px"),
          });
        }
      }
    };
    it("T482.1-9 P01:P01-LAYOUT-LOOK nested layouts retain paint and space " + width, () => verify(kinds));
    it("T482.1-10 order:157 saved Card and Columns land on visitor boxes " + width, () => verify(["card", "columns"]));
  }
});

import { drawPlace, saveLook, setup, teardown } from "./helpers/dyn-look-check7-pages";
import { drawFourPlaces, lookFixture } from "./helpers/dyn-look-places";
import { drawPlaces } from "./helpers/dyn-look-b1-progress";
import { parts as surfaces } from "./helpers/dyn-look-check7-surfaces";
import { type OfferAnswer, type OfferPriceList } from "../src/public/leadgen/dynamic/l9/client/price";

afterAll(() => teardown());
type BrowserPage = import("playwright").Page;
async function read<T>(width: number, html: string, role: string, measure: (page: BrowserPage) => Promise<T>,
  prices?: OfferAnswer) {
  const page = await chrome.newPage({ viewport: { width, height: 900 } });
  try {
    await page.route("**/*", r => r.fulfill({ status: 404 }));
    if (prices) await page.route("**/lg/dyn/l8/offer", r => r.fulfill({ json: prices }));
    await load(page, html, role);
    return await measure(page);
  } finally { await page.close(); }
}

async function stored(width: number, role: string, values: Part, trigger: string, surface = role) {
  const h = { ...await setup(), trigger };

  try {
    const saved = await saveLook(h, role, values);
    if (typeof saved === "string") throw Error(role + " save refused " + saved);
    const html = await drawPlace(h, "page", saved, role);
    return await read(width, html, surface, async page => page.evaluate(() => {
      const w = globalThis as any, doc = w.document;
      const visible = (s: string) => [...doc.querySelectorAll(s)].find(el => el.getBoundingClientRect().width > 0);
      const bar = visible(".lg-dyn-visual--bars");
      const timer = visible("[data-lg-timer-digits]");
      const toast = visible("[data-l2-toast]");
      const pin = visible("[data-lg-pin-fade]")?.closest("[data-lg-section]");
      const pseudo = pin && w.getComputedStyle(pin, "::before");
      return {
        colour: bar && w.getComputedStyle(bar).getPropertyValue("--lg-dyn-visuals-fill").trim(),
        bars: bar && [...bar.querySelectorAll("*")].filter(n => n.getBoundingClientRect().width > 0)
          .map(n => w.getComputedStyle(n).backgroundColor),
        timer: timer && w.getComputedStyle(timer.querySelector("[data-lg-timer-digit]") ?? timer).color,
        toast: toast && w.getComputedStyle(toast).paddingTop,
        fade: pseudo && { height: pseudo.height, gradient: pseudo.backgroundImage, content: pseudo.content },
      };
    }));
  } finally { /* The trigger belongs only to this draw. */ }
}

describe("piece 5", () => {
  for (const width of [390, 1280]) {
    it("T482.1-6 P02:CRA-012 saved chart colour reaches script-painted bars " + width, async () => {
      for (const [hex, rgb] of [["#134679", "rgb(19, 70, 121)"], ["#ae4210", "rgb(174, 66, 16)"]] as const) {
        const seen = await stored(width, "chart_drawing", { "box.fill.colour": hex }, "part-bars-chart");
        expect.soft(seen.colour?.toLowerCase(), "saved fill " + hex + " → --lg-dyn-visuals-fill").toBe(hex);
        expect.soft(seen.bars, "browser-painted bars for " + hex).toContain(rgb);
      }
    });
    it("T482.1-11 P06:TR-139 toast spacing and timer ink " + width, async () => {
      for (const [pad, ink, rgb] of [[13, "#134679", "rgb(19, 70, 121)"], [26, "#ae4210", "rgb(174, 66, 16)"]] as const) {
        const timer = await stored(width, "big_number", { "text.colour": ink }, "part-timer");
        expect.soft(timer.timer, "timer digit ink after save " + ink).toBe(rgb);
        const toast = await stored(width, "popup", { "box.pad.top": pad }, "part-group");
        expect.soft(toast.toast, "toast padding after answering").toBe(pad + "px");
      }
    }, 120_000);
  }
});
const walk = [
  { key: "1_week_trial", weeks: 1, regular: 1590, pay: 620, exit: 492, perDay: 0.89 },
  { key: "4_week", weeks: 4, regular: 2999, pay: 1299, exit: 929, perDay: 0.42 },
  { key: "12_week", weeks: 12, regular: 7790, pay: 2999, exit: 2399, perDay: 0.36 },
];
const usd = { code: "USD", display: "USD", rate: 1, decimals: 2 };
const sale: OfferPriceList = {
  id: "lgpr_bf", key: "bf", name: "Black Friday", kind: "sale", label: "SAVE {%}",
  items: walk.map(plan => ({ product: plan.key, price_cents: plan.pay })),
};
const exit: OfferPriceList = {
  id: "lgpr_exit", key: "exit", name: "Exit offer", kind: "extra", label: "{list} SAVE {%}",
  items: walk.map(plan => ({ product: plan.key, price_cents: plan.exit })),
};

function walkOffer(): OfferAnswer {
  return {
    offer: { id: "lgpo_walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: true, google_pay: true } },
    arm: "only_one", ticket: "fixture", currency: usd,
    products: walk.map(({ key, regular, weeks }) => ({
      id: "lgpi_" + key, key, name: key, kind: "subscription", addon: false,
      regular_cents: regular, interval: { unit: "week", count: weeks },
    })),
    price_lists: [sale, exit], applied: { sale: sale.key },
  };
}


describe("piece 7", () => {
  for (const width of [390, 1280]) {
    const fade = (height: number, stop: number, colour: string) => stored(width, "pinned_bar", {
      "box.overlay.height": height, "box.overlay.stop": stop, "box.overlay.colour": colour,
    }, "part-button", "fade").then(r => r.fade);
    let first: ReturnType<typeof fade> | undefined;
    const original = () => first ??= fade(52, 23, "#134679");
    function checkFade(value: Awaited<ReturnType<typeof fade>>, height: number, stop: number, colour: string) {
      const why = "pinned button ::before after saving " + height + "px, stop " + stop + "px, " + colour;
      expect.soft(value?.height, why).toBe(height + "px");
      expect.soft(value?.content, why).not.toBe("none");
      expect.soft(value?.gradient, why).toContain("linear-gradient(");
      expect.soft(value?.gradient, why).toContain(colour + " " + stop + "px");
    }
    it("T482.1-7 P06:ST-157 pinned fade height and stop " + width, async () => {
      checkFade(await original(), 52, 23, "rgb(19, 70, 121)");
      checkFade(await fade(72, 23, "#134679"), 72, 23, "rgb(19, 70, 121)");
      checkFade(await fade(72, 39, "#134679"), 72, 39, "rgb(19, 70, 121)");
    }, 120_000);
    it("T482.1-8 P06:CT-B2 pinned bar overlay colour " + width, async () => {
      checkFade(await original(), 52, 23, "rgb(19, 70, 121)");
      checkFade(await fade(52, 23, "#ae4210"), 52, 23, "rgb(174, 66, 16)");
    });
  }
});

describe("piece 8", () => {
  for (const width of [390, 1280]) {
    it("T482.1-4 P03:NT-03 clearing visibility preserves script hiding " + width, async () => {
      const h = await setup();
      const hidden = await saveLook(h, "headline", { "box.visible": false });
      if (typeof hidden === "string") throw Error(hidden);
      const clear = await drawPlace(h, "page", h.record, "headline");
      const off = await drawPlace(h, "page", hidden, "headline");
      await read(width, clear, "headline", async page => {
        const item = page.locator(".lg-headline:visible").first();
        expect(await item.count(), "headline painted before hiding").toBe(1);
        const sheet = (doc: string) => /<style id="lg-dyn-theme">([\s\S]*?)<\/style>/.exec(doc)?.[1] ?? "";
        const result = await item.evaluate((node, css) => {
          const w = globalThis as any, el = node as any, style = w.document.querySelector("#lg-dyn-theme");
          const shown = () => el.getClientRects().length > 0;
          const normal = style.textContent;
          style.textContent = css;
          const off = shown();
          el.hidden = true;
          style.textContent = normal;
          const script = shown();
          el.hidden = false;
          return [off, script, shown()];
        }, sheet(off));
        expect(result, "hide, clear while script-hidden, then show by script").toEqual([false, false, true]);
      });
    });
    it("T482.1-5 P06:TR-138 hidden progress reserves space only for Back " + width, async () => {
      const progress = { style: "bar", show_label: false };
      const { page: plain } = await drawPlaces({ progress });
      const docs = await drawFourPlaces(lookFixture({
        parts: [{ type: "ContinueButton", question_id: "q_b1", props: { label: "Continue" } }],
        frame: { version: 1, template: "centered", progress }, funnelLooks: { progress_row: { "box.visible": false } },
      }), width);
      const measure = (html: string) => read(width, html, "progress_row", page => page.evaluate(() => {
        const w = globalThis as any, d = w.document;
        const row = d.querySelector(".lg-frame-progress"), back = d.querySelector("button.lg-back");
        const body = [...d.querySelectorAll("[data-lg-section]")].find(el => el.getClientRects().length);
        const top = () => body.getBoundingClientRect().top;
        back.hidden = false;
        const withBack = top(), bottom = back.getBoundingClientRect().bottom;
        back.hidden = true;
        return { withBack, bottom, without: top(), row: row.getBoundingClientRect().height,
          marker: w.getComputedStyle(row).getPropertyValue("--lg-look-off").trim() };
      }));
      const normal = await measure(plain), off = await measure(docs.page);
      expect(normal.row).toBeGreaterThan(0);
      expect(off.marker, "saved hidden progress must carry look-off").toBe("1");
      expect(off.row).toBe(0);
      expect(off.withBack).toBeGreaterThanOrEqual(off.bottom - 1);
      expect(off.without, "hiding Back releases progress reservation").toBeLessThan(off.withBack);
      expect(off.without).toBeLessThan(normal.without);
    });
  }
});

import { startEditor } from "./helpers/dyn-look-p05-editor";
import { openParents } from "./helpers/part-style";

describe("piece 9", () => {
  let editor: Awaited<ReturnType<typeof startEditor>>;
  beforeAll(async () => { editor = await startEditor(); }, 120_000);
  afterAll(async () => { await editor?.stop(); });
  for (const width of [390, 1280]) {
    const title = ["Weekly membership with coaching", "Monthly membership with coaching", "Quarterly membership with coaching"];
    const answer = walkOffer();
    const plans = () => {
      const node = structuredClone(editor.part("part-plan-cards"));
      surfaces["part-plan-cards"]!(node);
      Object.assign(answer.offer, { id: node.props.source.offer });
      const products = answer.products.map(p => p.key);
      Object.assign(node.props, {
        products, picked_first: products[1], plans_look: "cards", price_shown: "total",
        items: Object.fromEntries(products.map((key, i) => [key, { name: title[i] }])),
      });
      return node;
    };
    const measure = async (html: string) => read(width, html, "answer_list", async page => {
      await page.locator("[data-l9-plan]").first().waitFor({ state: "visible" });
      return page.locator("[data-l9-plan]").evaluateAll(nodes => nodes.map((n: any) => {
        const w = globalThis as any, d = w.document;
        const price = n.querySelector(".l9-prices");
        const pieces = [...(price?.querySelectorAll("[data-l9-crossed], .l9-arrow, [data-l9-price]") ?? [])].map(el => {
          const rect = el.getBoundingClientRect();
          return { text: el.textContent.trim(), top: rect.top, bottom: rect.bottom, right: rect.right };
        });
        const broken: string[] = [], walk = d.createTreeWalker(n, w.NodeFilter.SHOW_TEXT);
        let text;
        while ((text = walk.nextNode())) for (const match of text.data.matchAll(/[a-zA-Z]{2,}/g)) {
          const range = d.createRange();
          range.setStart(text, match.index);
          range.setEnd(text, match.index + match[0].length);
          if (new Set([...range.getClientRects()].map(r => Math.round(r.top))).size > 1) broken.push(match[0]);
        }
        const rect = n.getBoundingClientRect();
        return { text: n.innerText, broken, pieces, top: rect.top, left: rect.left, right: rect.right, overflow: n.scrollWidth - n.clientWidth };
      }));
    }, answer);
    it("T482.1-1 S0:OLD-PRICE-WRAPS-390 crossed amount, arrow and total " + width, async () => {
      const docs = await drawFourPlaces(lookFixture({ parts: [plans()] }), width);
      const cards = await measure(docs.page);
      const price = cards.find(c => c.pieces.some(p => p.text.includes("29.99")))?.pieces ?? [];
      expect(price.map(p => p.text), "old price → new price").toEqual(["$29.99", "→", "$12.99"]);
      expect(Math.max(...price.map(p => p.top)), "all three price boxes must overlap vertically")
        .toBeLessThan(Math.min(...price.map(p => p.bottom)));
      expect(price.at(-1)!.right).toBeLessThanOrEqual(width);
    });
    it("T482.1-2 S0:PLANS-SIDE-BY-SIDE-DESKTOP three whole titles in Preview and visitor " + width, async () => {
      const entry = "part-plan-cards";
      editor.setPart(entry, plans());
      await editor.open(entry, width);
      await editor.tab("Style");
      const row = editor.page.locator('[data-insp-control]').filter({ has: editor.page.locator('option[value="side_side"]') }).last();
      await openParents(row);
      const select = row.locator("select");
      if (await select.isVisible()) await select.selectOption("side_side");
      else await row.getByText("Side by side", { exact: true }).last().click();
      expect(await select.inputValue()).toBe("side_side");
      await editor.save();
      const saved = editor.part(entry);
      expect(saved.props.plan_cards_look.columns_desktop).toBe("side_side");
      await editor.open(entry, width);
      await editor.tab("Style");
      expect(await select.inputValue(), "reopened Desktop setting").toBe("side_side");
      const docs = await drawFourPlaces(lookFixture({ parts: [saved] }), width);
      for (const place of ["canvas", "preview", "page"] as const) {
        const cards = await measure(docs[place]);
        expect.soft(cards.length, place + " three plans").toBe(3);
        for (const [i, card] of cards.entries()) {
          expect.soft(card.text, place + " complete title").toContain(title[i]);
          expect.soft(card.broken, place + " split words").toEqual([]);
          expect.soft(card.overflow, place + " overflow").toBeLessThanOrEqual(1);
          expect.soft(card.right, place + " stays in viewport").toBeLessThanOrEqual(width + 1);
          for (const earlier of cards.slice(0, i)) if (Math.abs(earlier.top - card.top) < 1)
            expect.soft(card.left, place + " distinct columns").toBeGreaterThanOrEqual(earlier.right - 1);
        }
      }
    }, 120_000);
  }
});
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { LG_BANNERS_MOUNT_HTML, renderQuoteFrame } from "../src/public/leadgen/designs/frame";
import { effectiveFrame } from "../src/public/leadgen/designs/frames";
import { resolveTokens } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
ensureDynamicRegistered();
import { declareElements, themeLookSheet } from "../src/public/leadgen/look";
import { lookKeyOffered } from "../src/public/leadgen/look/shape";
describe("piece 10", () => {
  for (const width of [390, 1280]) {
    it("T482.1-20 P06:TR-093 style header counter " + width, async () => {
      const format = "step_words" as const;
  const screens = ["a", "b", "c"];
  const counter = { place: "header" as const, format, total: 7, hide_on: ["b"], bar_hide_on: ["c"] };
  const frame = effectiveFrame("minimal", { progress: { style: "dyn_counter", show_label: false } }).frame;
  const draw = (section: string, step: number) => renderQuoteFrame({
    root: { funnelId: "f", funnelVariantId: "v", quoteId: "q", contentVersion: 1 },
    frame, effectiveTokens: resolveTokens(defaultFunnelDesign), progressCounter: counter,
    headerScreen: { section, step }, sectionCount: screens.length,
    sectionsHtml: "<section data-lg-section></section>", bannersMountHtml: LG_BANNERS_MOUNT_HTML,
  });
      const selector = ".lg-frame-header-counter";
      expect.soft(declareElements("frame").some(e => e.role === "header_counter" && e.selector.includes(selector)),
        "header counter must be offered on frame").toBe(true);
      for (const key of ["text.size", "text.colour"]) expect.soft(lookKeyOffered("header_counter", key), key).toBe(true);
      const css = themeLookSheet("#lg-funnel-root", { funnel: { header_counter: { "text.size": 23, "text.colour": "#134679" } } },
        defaultFunnelDesign.breakpoints);
      const page = await chrome.newPage({ viewport: { width, height: 900 } });
      try {
        await page.setContent(draw("a", 1));
        await page.addStyleTag({ content: css });
        const measured = await page.locator(selector).evaluate(el => {
          const s = (globalThis as any).getComputedStyle(el);
          return [s.fontSize, s.color];
        });
        expect(measured, "saved counter size and ink on Step 1 of 7").toEqual(["23px", "rgb(19, 70, 121)"]);
      } finally { await page.close(); }
    });
  }
});

import { roleById } from "../src/public/leadgen/look";
describe("piece 11", () => {
  for (const width of [390, 1280]) {
    it("T482.1-21 order:107 frame, footer, text and pilot elements " + width, async () => {
      const h = await setup();
      for (const role of ["header_row", "progress_row", "back_button", "footer_row", "headline", "body_text", "button"] as const) {
        const targets = roleById(role)?.elements ?? [];
        expect.soft(targets.length, role + " registered").toBeGreaterThan(0);
        const saved = await saveLook(h, role, { "box.pad.top": 13 });
        if (typeof saved === "string") { expect.soft(saved, role + " save").toBe(""); continue; }
        const html = await drawPlace(h, "page", saved, role);
        const seen = await read(width, html, role, page => page.evaluate(selectors => {
          const w = globalThis as any;
          return selectors.flatMap(selector => [...w.document.querySelectorAll(selector)]
            .filter(el => el.getClientRects().length).map(el => w.getComputedStyle(el).paddingTop));
        }, targets.map(t => t.selector)));
        expect.soft(seen, role + " projected padding on registered visitor element").toContain("13px");
      }
    }, 120_000);
  }
});
