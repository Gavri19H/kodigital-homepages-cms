import { existsSync } from "node:fs";
import { buildSync } from "esbuild";
import { chromium } from "playwright";
import { expect, it } from "vitest";
import { register } from "../src/public/leadgen/dynamic/looks-css";
import { funnelLooksOf, LOOK_SCOPE, themeLookSheet } from "../src/public/leadgen/look/css";

const hasBrowser = existsSync(chromium.executablePath());

it.skipIf(!hasBrowser).each([
  // 2ef357bdc uses max(1rem, safe area) and currentColor at 16% opacity.
  { name: "keeps the base drawing without a look", styled: false, inset: 18, marker: "", colour: "rgb(222, 250, 188)", opacity: "0.16" },
  { name: "uses the look inset and tint", styled: true, inset: 37, marker: "tint", colour: "rgba(55, 107, 165, 0.2)", opacity: "1" },
])("loan pre-qualification quiz $name", async ({ styled, inset, marker, colour, opacity }) => {
  register();
  const funnel = funnelLooksOf({ looks: { custom_styling:
    ":root{--lg-look-toast-bottom:37px}.lg-continue{--lg-look-timer-fill:#376ba533}" } });
  const sheet = themeLookSheet(LOOK_SCOPE, { funnel }, { desktopMin: "760px" });
  // Exercise the edited sources without regenerating the checked-in packs.
  const runtime = buildSync({
    stdin: { resolveDir: process.cwd(), contents: `
      import "./src/public/leadgen/dynamic/client/registry";
      import "./src/public/leadgen/dynamic/l2/client/pack";
      import "./src/public/leadgen/dynamic/l4/client/pack-timing";
    ` }, bundle: true, write: false, platform: "browser",
  }).outputFiles[0]!.text;
  const message = "Your loan term is saved. Compare monthly payments and interest before choosing a lender.";
  const browser = await chromium.launch({ args: ["--single-process"] });
  try {
    const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
    await page.clock.install({ time: 1000 });
    await page.clock.pauseAt(2000);
    const cdp = await page.context().newCDPSession(page);
    const safeArea = (bottom: number) => cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom, top: 0 } });
    await page.setContent(`<!doctype html><style>
      html{font-size:18px} #lg-funnel-root{--lg-transition-step:0s;--lg-dyn-toast-place:bottom}
      .lg-content{width:225px} .lg-continue{background:#132435;color:#defabc}
      ${styled ? sheet : ""}
      </style><main id="lg-funnel-root">
        <section class="lg-content"><div data-question-id="term"><button data-lg-choice="annual">One year</button></div></section>
        <section hidden><button class="lg-continue" data-lg-continue aria-disabled="true">Continue</button></section>
      </main>`);
    await page.addScriptTag({ content: runtime });
    const packStyles = page.locator("#lg-dyn-l2, #lg-dyn-l4-timing");
    const mounted = await packStyles.allTextContents();
    expect(mounted).toEqual([expect.stringContaining("--lg-look-toast-bottom"), expect.stringContaining("--lg-look-timer-fill")]);
    await page.evaluate(`(() => {
      const dyn = window.__LG_DYN__, sections = document.querySelectorAll("section");
      const term = {type:"ButtonAnswerGroup", question_id:"term", question_key:"term",
        dyn:{after_answer:{then:"message_stay", messages:{annual:{text:${JSON.stringify(message)}}}}}};
      dyn.c("boot", {config:{sections:[{components:[term]}, {components:[]}]},
        sectionEl:i=>sections[i], current:()=>0, answers:()=>({})});
      document.querySelector("[data-lg-choice]").onclick = () => dyn.c("answer", "term", "annual");
    })()`);

    const term = page.locator("[data-lg-choice]");
    const toast = page.locator("[data-l2-toast]");
    const action = await term.boundingBox();
    await safeArea(5);
    await term.click();
    expect(await toast.textContent()).toBe(message);
    const feedback = () => page.evaluate(`(() => {
      const node = document.querySelector("[data-l2-toast]"), text = document.createRange();
      text.selectNodeContents(node);
      return {bottom:innerHeight-node.getBoundingClientRect().bottom, computed:getComputedStyle(node).bottom, lines:text.getClientRects().length,
        textTop:text.getBoundingClientRect().top, tick:getComputedStyle(node,"::before").width};
    })()`) as Promise<{ bottom: number; computed: string; lines: number; textTop: number; tick: string }>;
    const first = await feedback();
    expect(first.lines).toBeGreaterThan(1);
    expect(first).toMatchObject({ bottom: inset, computed: `${inset}px` });
    await safeArea(53);
    const raised = await feedback();
    expect(raised).toEqual({ ...first, bottom: 53, computed: "53px", textTop: first.textTop - (53 - first.bottom) });
    expect(await term.boundingBox()).toEqual(action);
    await page.clock.fastForward(2999);
    expect(await toast.count()).toBe(1);
    await page.clock.fastForward(1);
    expect(await toast.count()).toBe(0);
    for (const place of ["top", "inline"]) {
      await page.evaluate(`document.querySelector("main").style.setProperty("--lg-dyn-toast-place", "${place}")`);
      await term.click();
      expect(await toast.getAttribute("data-l2-toast")).toBe(place);
      if (place === "top") expect((await toast.boundingBox())?.y).toBe(18);
      else expect(await page.locator("[data-question-id] + [data-l2-toast=inline]").count()).toBe(1);
    }

    for (const seconds of [4, 9]) {
      const reduced = seconds === 9;
      await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
      const fill = await page.evaluate(`(async () => {
        const section = document.querySelectorAll("section")[1], button = section.querySelector("button");
        section.hidden = false;
        window.__LG_DYN__.c("screenEnter", 1, {continue_timing:{mode:"timer",seconds:${seconds}}}, section);
        await Promise.resolve(); await Promise.resolve();
        const layer = button.querySelector("[data-l4-fill]");
        for (const a of layer.getAnimations()) a.finish();
        const css = getComputedStyle(layer);
        return {marker:layer.getAttribute("data-l4-fill"), fullWidth:layer.offsetWidth === button.clientWidth,
          colour:css.backgroundColor, opacity:css.opacity, duration:css.transitionDuration,
          clock:css.getPropertyValue("--lg-l4-fill-time"), background:getComputedStyle(button).backgroundColor,
          text:button.textContent, disabled:button.getAttribute("aria-disabled")};
      })()`);
      expect.soft(fill).toEqual({
        marker, fullWidth: true, colour, opacity,
        duration: reduced ? "0s" : `${seconds}s, 0.3s`, clock: `${seconds}s`,
        background: "rgb(19, 36, 53)", text: "Continue", disabled: "true",
      });
    }
    expect(await packStyles.allTextContents()).toEqual(mounted);
  } finally { await browser.close(); }
}, 20_000);
