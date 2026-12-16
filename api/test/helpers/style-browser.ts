// Exercise public packs against an actual saved record. The test supplies the
// quote services a single-section Studio preview lacks. No remote requests.
import { buildSync } from "esbuild";
import type { Page } from "playwright";
import type { StyleRow } from "../../src/admin/leadgen/inspector/style-matrix";
import { projectSectionComponents, type LeadgenPublicConfig } from "../../src/public/leadgen/config-dto";
import { packsFor } from "../../src/public/leadgen/dynamic/registry";
import { LG_DYN_ENGINE_JS } from "../../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { ACTION_OPEN_POPUP } from "../../src/public/leadgen/dynamic/shared/actions";
import { rankBarWidth, rankBarCss } from "../../src/public/leadgen/dynamic/l3/rank-bar";
import { paintLayoutCanvas } from "../../src/public/leadgen/dynamic/r6-p07/canvas";
import type { Data } from "./catalogue-edits";
import { exitPlan } from "./style-records";

type Output = { visitor: string; canvas: string; play: string };

// The provider would normally mount these real payment controls after
// receiving its configuration. Keep the whole probe offline, before payment.
const paymentUI = buildSync({
  stdin: {
    resolveDir: process.cwd(), contents: `
    import { createPayUI } from "./src/public/leadgen/dynamic/l10/client/ui";
    import { methodChoice } from "./src/public/leadgen/dynamic/l10/client/choice";
    window.drawMethods = (slot, look) => methodChoice(createPayUI(slot, key => key, look), key => key);
  ` },
  bundle: true, write: false,
}).outputFiles[0]!.text;

function offer(addon: boolean) {
  return {
    offer: { id: "walk", name: "Walk", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
    currency: { code: "USD", display: "USD", decimals: 2, rate: 1 },
    products: ["four_week", "guide"].map((key, i) => ({
      key, id: key, name: key, kind: "subscription", addon, interval: { unit: "week", count: i + 4 }, regular_cents: 2999,
    })),
    price_lists: [
      { key: "extra", id: "extra", kind: "extra", name: "Extra", items: [{ product: "four_week", price_cents: 799 }] },
      {
        key: "winter", id: "winter", kind: "sale", name: "Winter", label: "Save {%}",
        items: [{ product: "four_week", price_cents: 1169 }, { product: "guide", price_cents: 999 }]
      },
    ],
    applied: { sale: "winter" }, arm: "fixed", ticket: "fixture",
  };
}

export async function openRenderer(page: Page) {
  let addon = false;
  await page.route("**/*", route => {
    const url = route.request().url();
    if (url === "https://matrix.invalid/") return route.fulfill({ contentType: "text/html", body: "<!doctype html>" });
    if (url === "https://matrix.invalid/lg/dyn/l8/offer") return route.fulfill({ json: offer(addon) });
    return route.abort();
  });
  return async function render(row: StyleRow, saved: Data, markup: string, selector: string, name: "visitor" | "play") {
    const { entry, owner, role } = row;
    const exit = entry === "part-exit-offer" && role === "price";
    const popup = ["part-popup", "part-exit-offer", "theme-popups"].includes(entry);
    const pack = entry === "part-timer" ? "timer" : entry === "part-story" && role === "logo" ? "story" : popup ? "l7" : undefined;
    addon = entry === "part-addon-offer";
    await page.goto("https://matrix.invalid/");
    if (name === "visitor" && (pack || entry === "part-car")) {
      // Supply the vehicle list, frame logo, timer definitions, or second screen and
      // checkout that the corresponding pack reads in a real funnel.
      await page.setContent(markup);
      await page.addScriptTag({ content: LG_DYN_ENGINE_JS });
      const parts = owner === "part" ? [saved] : saved.content?.components ?? [];
      const components = projectSectionComponents(parts, true);
      const lanes = pack ? [pack, ...(role === "decline" ? ["l4"] : []), ...(exit ? ["l9-payment", "l9"] : [])]
        : packsFor({ sections: [{ components }] } as LeadgenPublicConfig).first;
      for (const lane of lanes) await page.addScriptTag({ content: LG_DYN_PACKS[lane]!.js });
      await page.evaluate(({ components, popup, paywall, open }) => {
        const w = globalThis as Data, runtime = w.__LG_DYN__, doc = w.document;
        const sections = doc.querySelectorAll("[data-lg-section]");
        const unit = sections[sections.length - 1];
        const id = unit.getAttribute("data-lg-section-id");
        const section = { section_public_id: id, components, display_mode: popup ? "popup" : "screen" };
        const before = { section_public_id: "before", components: paywall };
        const variables = { timers: [{ id: "t1", seconds: 65, start: id }] };
        runtime.c("boot", {
          config: { quote_id: "q", variant_label: "A", sections: paywall.length ? [before, section] : [section], dyn: { quote: { variables } } },
          sectionEl: (i: number) => sections[i], current: () => 0, answers: () => ({}), next: () => {},
        });
        if (popup) runtime.actions[open]({ section: id, via: "link" });
      }, {
        components, popup, open: ACTION_OPEN_POPUP,
        paywall: projectSectionComponents(exit ? [exitPlan()] : [], true)
      });
    } else if (name === "visitor") {
      const url = "https://matrix.invalid/visitor";
      await page.route(url, route => route.fulfill({ contentType: "text/html", body: markup }), { times: 1 });
      await page.goto(url);
    } else await page.setContent(markup, { waitUntil: "domcontentloaded" });
    if (saved.type === "Checkout" || exit) {
      await page.locator("[data-l9-state=ready]").first().waitFor({ state: "attached", timeout: 3000 });
      await page.addScriptTag({ content: paymentUI });
      await page.evaluate(look => {
        const w = globalThis as Data;
        const slot = w.document.querySelector("[data-l9-pay]");
        if (slot) w.drawMethods(slot, look);
      }, saved.props?.pay_look);
    }
    if (entry === "part-answer-toast") await page.evaluate(() => (globalThis as Data).document.querySelector("[data-lg-choice]").click());
    if (role === "picked") await page.evaluate(() => (globalThis as Data).document.querySelector("[data-lg-choice]")?.setAttribute("aria-checked", "true"));
    if (role === "cover") await page.locator("canvas[data-lg-scratch-cover]").first().waitFor({ state: "attached", timeout: 3500 });
    if (!row.absent) await page.waitForFunction(query => !!(globalThis as Data).document.querySelector(query),
      selector.replace(/::(after|before)/g, ""), { timeout: 3500 });
    return page.evaluate(query => {
      const doc = (globalThis as Data).document;
      return (doc.querySelector(query) ?? doc.querySelector(query.replace(/::(after|before)/g, "")))?.outerHTML as string | undefined;
    }, selector);
  };
}

export async function staticMatches(page: Page, row: StyleRow, saved: Data, output: Output, selector: string) {
  return page.evaluate(({ pages, selector, role, paint, saved, owner, width, css }) => {
    const w = globalThis as Data;
    const results: Record<string, string> = {};
    for (const [name, text] of Object.entries(pages)) {
      const doc = new w.DOMParser().parseFromString(text, "text/html");
      if (name === "canvas" && owner === "part") w.eval("(" + paint + ")")(doc, [saved], {}, w.eval("(" + width + ")"), css);
      if (role === "disabled") doc.querySelector("[data-lg-continue]")?.setAttribute("disabled", "");
      if (role === "picked") doc.querySelector("[data-lg-choice]")?.setAttribute("aria-checked", "true");
      const el = doc.querySelector(selector) ?? doc.querySelector(selector.replace(/::(after|before)/g, ""));
      if (el) results[name] = el.outerHTML;
    }
    return results;
  }, { pages: output, selector, role: row.role, paint: paintLayoutCanvas.toString(), width: rankBarWidth.toString(), css: rankBarCss, saved, owner: row.owner });
}
