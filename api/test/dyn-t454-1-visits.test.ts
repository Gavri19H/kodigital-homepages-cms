import { afterAll, beforeAll, describe, expect } from "vitest";
import { check, widths } from "./helpers/dyn-t454-cases";
import { design } from "./helpers/dyn-t454-design";
import { setUp, type SetUp, next, words } from "./helpers/t37-set-up";
import { VISITOR } from "./helpers/t02-nothing-lost";
import { open, win, press, reload, versionB, visitor, PANEL } from "./helpers/dyn-t327-settings";
import type { Page } from "playwright";

const number = (key: string, label: string, min: number, max: number, pair: string, follow?: string) => ({
  type: "NumberInputQuestion", question_id: "q_" + key, question_key: key, internal_field: key,
  answer_type: "number", required: true, props: { label, min, max, step: 1,
    dyn: { units: { pair, start: "a", ...(follow && {follow}) } } },
});
const answer = (key: string, label: string, format?: string) => ({
  type: "TextBlock", question_id: "t_" + key, props: { role: "body", text: label + " {{v:n}}",
    dyn: { vars: { spans: { n: { var: "answer:" + key, ...(format && {format}) } } } } },
});
const weight = number("weight", "Your current weight", 30, 250, "kg_lbs");
const goal = number("goal", "Your target weight", 30, 250, "kg_lbs", "weight");
const height = number("height", "Your height", 90, 243, "cm_ftin");
const skip = { type: "ContinueButton", question_id: "b_skip", props: { label: "Skip", dyn: { button_action: { do: "skip" } } } };
const hidden = { when: "height", op: "lt", value: 1 };
const unit = (p: Page, u: string) => p.locator('[data-l2-unit="' + u + '"]:visible').first();
const digits = (p: Page) => p.locator("input[data-l2-proxy]:visible, input[data-lg-input]:visible").first();
const body = (p: Page) => p.locator("body").innerText();

for (const [i, width] of widths.entries()) describe("piece " + (4 + i), () => {
  let t: SetUp, screen: string, quote: string, page: Page;
  beforeAll(async () => {
    t = await setUp({ seedOffers: false, usVisitor: true, hasTouch: true });
    t.kit.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
    const first = await t.screen("Weight", [weight, next]);
    const target = await t.screen("Goal", [answer("weight", "Sample", "unit_value"), goal, next]);
    const stature = await t.screen("Height", [height, next, skip]);
    const last = await t.screen("Hidden", [{ ...words("Hidden screen"), conditional: hidden }, { ...next, conditional: hidden }]);
    const f = await t.funnel("T454 Units", first, [target, stature, last]);
    screen = target.public_id;
    quote = f.id;
    t.kit.live(f);
    page = await t.kit.open(width, 900);
    await page.goto(VISITOR + "/lg");
    await page.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  }, 60_000);
  afterAll(async () => { await t?.close(); }, 30_000);
  const advance = async (name: string) => {
    await page.getByRole("button", { name, exact: true }).last().click();
  };
  check(13, "Switch kg to lbs → range and error change units", width, async () => {
    await unit(page, "a").click();
    const kg = await body(page);
    await unit(page, "b").click();
    const lb = await body(page);
    await digits(page).fill("12");
    await advance("Continue");
    const error = await body(page);
    await unit(page, "a").click();
    const corrected = await body(page);
    expect(kg).toMatch(/30 (?:kg )?to 250 kg/i);
    expect(lb).toMatch(/66(?:\.\d+)? (?:lbs? )?to 551(?:\.\d+)? lbs?/i);
    expect(error).toMatch(/(?:enter|between|at least|minimum|must).{0,80}lbs?/i);
    expect(corrected).not.toMatch(/(?:enter|between|at least|minimum|must).{0,80}lbs?/i);
  });
  check(12, "Choose lbs → next weight, answer text and Back retain lbs", width, async () => {
    await unit(page, "b").click();
    await digits(page).fill("154");
    await advance("Continue");
    await page.getByText("Your target weight", {exact:false}).filter({visible:true}).first().waitFor();
    const chosen = await unit(page, "b").getAttribute("aria-pressed");
    const words = await body(page);
    await advance("Back");
    const back = await unit(page, "b").getAttribute("aria-pressed");
    await advance("Continue");
    await page.getByText("Your target weight", {exact:false}).filter({visible:true}).first().waitFor();
    expect([chosen, back, await unit(page, "b").getAttribute("aria-pressed")]).toEqual(["true", "true", "true"]);
    expect(words).toMatch(/Sample 154(?:\.\d+)?\b/);
  });
  check(10, "Open Number on canvas → sample resolves to visitor digits", width, async () => {
    const editor = t.page;
    await editor.setViewportSize({width, height:900});
    await t.op.screen(screen, quote);
    await editor.locator('[data-canvas-switch="' + (width === 390 ? "mobile" : "desktop") + '"]').click();
    const canvas = editor.frameLocator("#lg-studio-canvas-frame");
    const sample = canvas.getByText(/Sample/, { exact:false }).first();
    await sample.waitFor();
    const shown = await sample.innerText();
    expect(shown).toMatch(/Sample\s+\d+(?:\.\d+)?\b/);
    expect(shown).not.toMatch(/\{(?:\{v:)?n\}/);
    await design(editor, "number");
  });
  const reachHeight = async () => {
    if (await page.getByText("Your current weight", { exact:false }).first().isVisible()) {
      await digits(page).fill("150");
      await advance("Continue");
    }
    if (await page.getByText("Your target weight", {exact:false}).first().isVisible()) {
      await digits(page).fill("140");
      await advance("Continue");
    }
    await page.getByText("Your height", {exact:false}).filter({visible:true}).first().waitFor();
  };
  check(13, "Switch cm to ft and inches → height hint and error follow", width, async () => {
    await reachHeight();
    await unit(page,"a").click();
    const cm = await body(page);
    await unit(page,"b").click();
    const ft = await body(page);
    await digits(page).fill("1");
    await advance("Continue");
    const error = await body(page);
    await unit(page, "a").click();
    expect(cm).toContain("90 cm to 243 cm");
    expect(ft).toMatch(/(?:ft|′|').{0,16}to.{0,16}(?:in|″|")/i);
    expect(error).toMatch(/(?:enter|between|at least|minimum|must).{0,80}(?:ft|feet|inches)/i);
  });
  check(21, "Skip with only hidden later screens → answer required and 175 restored", width, async () => {
    await reachHeight();
    await unit(page, "a").click();
    await digits(page).fill("175");
    await advance("Skip");
    expect(await digits(page).inputValue()).toBe("175");
    const notice = await body(page);
    expect(notice).not.toContain("There isn't another screen to skip to.");
    expect(notice).toMatch(/answer (?:is )?required|please answer|must answer|answer this question/i);
  });
});

for (const [i,width] of widths.entries()) describe("piece " + (6 + i), () => {
  check(9, "Save one year → 31-minute return keeps assigned A/B version", width, async () => {
    const st = await open(width);
    try {
      const b = await versionB(st);
      const w = await win(st);
      const period = w.page.locator(PANEL + " select").filter({has:w.page.locator("option",{hasText:/^(1 year|365 days)$/i})});
      expect(await period.count(), "Settings needs a version lifetime list with 1 year").toBe(1);
      const year = await period.locator("option").filter({hasText:/^(1 year|365 days)$/i}).first().innerText();
      await period.selectOption({label:year});
      await press(w, {twice:true});
      await reload(w);
      expect(await period.locator("option:checked").innerText()).toBe(year);
      await design(w.page, "version", false);
      const second = await st.s.section("Version B", [{type:"TextBlock",question_id:"t_b",props:{text:"Variant Bravo"}},next],
        {activity:"Insurance",vertical:"Home"});
      await st.s.send("PUT", "/variants/" + b, {sections:[{section_id:second,position:0}]});
      await visitor(st);
      const p = await st.s.open(width,900);
      await p.goto("https://one.test/lg/cover");
      const arm = async () => (await body(p)).match(/Variant Bravo|Details/)?.[0];
      const first = await arm();
      expect(first).toBeDefined();
      const context = p.context();
      const cookies = await context.cookies();
      const at = Date.now()/1000 + 31*60;
      for (const c of cookies) if (c.expires > 0 && c.expires < at)
        await context.clearCookies({name:c.name, domain:c.domain, path:c.path});
      await p.clock.setFixedTime(new Date(at*1000));
      await p.reload();
      expect(await arm()).toBe(first);
    } finally { await st.close(); }
  });
});
