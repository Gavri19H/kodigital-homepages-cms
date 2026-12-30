// Walk 38 paywall, 30 Dec: the canvas draws the funnel's own page style too (serve.ts, timerBarCss). Its timer rule sizes the chips with one id
// and !important, so the variable's name stood on top of the timer's digits and ran under the button. Both rules here are the real ones.
import { chromium } from "playwright";
import { existsSync } from "node:fs";
import { expect, it } from "vitest";
import { timerBarCss, timerBarRules } from "../src/public/leadgen/dynamic/l3/timer-bar";
import { paintLayoutCanvas } from "../src/public/leadgen/dynamic/r6-p07/canvas";
import { browserArgs } from "./helpers/browser-args";

const digit = (id: string, ref: string) => ({ type: "TextBlock", question_id: id, props: { text: "{{v:s1}}", dyn: { vars: { spans: { s1: { var: ref, format: "two_digits" } } } } } });
const area = { type: "Stack", question_id: "bar", props: { dyn: { stick: { to: "top" } } }, dyn: { stick: { to: "top" } }, children: [{ type: "Columns", question_id: "row", props: {}, children: [digit("min", "calc:m"), digit("sec", "calc:s")] }] };
const page = timerBarCss({ sections: [{ section_public_id: "lgs_1", components: [area] }], dyn: { quote: { flow: { screens: [{ section: "lgs_1", keep_on_top: "timer_bar" }] } } } });
const chip = (id: string, words: string) => `<h2 class="lg-text-heading" data-question-id="${id}"><span data-l1-chip="s1" style="display:inline-block">${words}</span></h2>`;

it.skipIf(!existsSync(chromium.executablePath())).each([["the funnel's page style on the canvas", page], ["the canvas alone", ""]])("the timer bar shows its digits and never the variable's name: %s", async (_, css) => {
  const browser = await chromium.launch({ args: browserArgs });
  try {
    const tab = await browser.newPage({ viewport: { width: 375, height: 600 } });
    await tab.setContent(`<div id="lg-studio-canvas-render"><div id="lg-funnel-root"><style>${css}</style><section data-lg-section-id="lgs_1"><div data-question-id="bar">
      <div class="lg-columns" data-question-id="row">${chip("min", "Timer minutes · Two digits (07)")}${chip("sec", "Timer seconds · Two digits (07)")}</div></div></section></div></div>`);
    await tab.evaluate(`void (${paintLayoutCanvas})(document, ${JSON.stringify([area])}, {}, function () { return ""; }, "",
      { timer: "bar", css: ${JSON.stringify(timerBarRules('[data-question-id="bar"]'))}, sample: function (span) { return span.var === "calc:m" ? "10" : "00"; } })`);
    if (css) expect(css).toContain("#lg-funnel-root"); // else this row proves nothing
    const seen = await tab.evaluate(() => [...(globalThis as any).document.querySelectorAll("[data-l1-chip]")].map((el: any) => {
      const w = globalThis as any; return [w.getComputedStyle(el).fontSize, w.getComputedStyle(el, "::after").content, el.getBoundingClientRect().width < 60];
    }));
    expect(seen).toEqual([["0px", '"10"', true], ["0px", '"00"', true]]);
  } finally { await browser.close(); }
}, 60_000);
