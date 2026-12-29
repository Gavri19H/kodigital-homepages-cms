import type { Page } from "playwright";
import { describe, expect, it } from "vitest";
import { startT40 } from "./helpers/dyn-t40-kit";
import { openPlace } from "./helpers/quote-tabs";
import { judge } from "./helpers/cms-design";

const small = (p: Page, name: string) => p.locator('[data-insp-tab-btn]:visible').filter({ hasText: new RegExp("^" + name + "$") }).click();
const input = (p: Page, name: string) => p.getByLabel(name, { exact: true }).filter({ visible: true }).first();
const layout = async (p: Page, root: string) => {
  expect.soft(await judge(p, { root, content: "[data-l1-example], [data-l7-summary] small" })).toEqual([]);
  expect(await p.evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
};
const status = (p: Page, selector: string, line: string) =>
  expect.poll(() => p.locator(selector).innerText()).toContain(line);
const choose = async (p: Page, name: string, label: string) => {
  const list = p.locator('select[aria-label="' + name + '"]:visible');
  if (await list.count()) await list.selectOption({ label });
  else await p.getByRole("button", { name: label, exact: true }).click();
};

describe.each([390, 1280])("T354 Logic at %i", width => {
  for (const area of ["popups", "variables"] as const) {
    it(area + " • 4.1–4 top Save, double press, reload and two windows", async () => {
      const t = await startT40();
      try {
        const q = await t.funnel({ lists: true }), pop = area === "popups";
        const path = pop ? "/dyn/l7/settings" : "/dyn/l1/variables";
        if (pop) {
          const popup = await t.screen("Offer", [{ type: "ContinueButton", question_id: "next", props: { label: "Next" } }], { display_mode: "popup" });
          await t.send("PUT", path + "?quote=" + q.id, { rules: [{ id: "first", popup: popup.public_id,
            trigger: { kind: "back_press" }, where: [], once: true, if_another_open: "replace" }] });
        }
        const a = await t.operator(width), b = await t.operator(width);
        const enter = async (p: Page) => {
          await p.goto(q.at);
          await openPlace(p, pop ? "dyn-popups" : "dyn-variables");
          if (pop) {
            await p.locator("[data-l7-summary]").click();
            await small(p, "Where");
          } else await small(p, "Samples");
          const field = input(p, pop ? "How often" : "Sample value for Nickname");
          await field.waitFor();
          return field;
        };
        const first = await enter(a), second = await enter(b);
        const save = pop ? "[data-l7-save]" : "[data-l1-save]", line = pop ? "[data-l7-status]" : "[data-l1-status]";
        let writes = 0;
        a.on("request", r => { if (r.method() === "PUT" && r.url().includes(path)) writes++; });
        if (pop) {
          expect(await input(a, "If another opens").inputValue()).toBe("replace");
          await input(a, "If another opens").selectOption("wait_then_open");
          await first.selectOption("always"); await second.selectOption("screen_visit");
        } else { await first.fill("Mira"); await second.fill("Anne"); }
        await a.locator("#lg-variant-save").click();
        await status(a, "#lg-quote-error", pop ? "Pop-up rules" : "Variables");
        expect(writes).toBe(0);
        expect(await a.locator("#lg-quote-ok:visible").count()).toBe(0);
        await a.locator(save).evaluate((el: HTMLButtonElement) => { el.click(); el.click(); });
        await status(a, line, "Saved");
        expect(writes).toBe(1);
        await b.locator(save).click();
        await status(b, line, "Not saved. Try again.");
        expect(await second.inputValue()).toBe(pop ? "screen_visit" : "Anne");
        expect(await (await enter(a)).inputValue()).toBe(pop ? "always" : "Mira");
        if (pop) expect(await input(a, "If another opens").inputValue()).toBe("wait_then_open");
      } finally { await t.close(); }
    }, 120_000);
  }

  it.each([3, 43])("1.3 the list of %i screens scrolls independently and clears to Every screen", async count => {
    const t = await startT40();
    try {
      const q = await t.funnel(), p = await t.operator(width);
      const popup = await t.screen("Offer", [{ type: "ContinueButton", question_id: "next", props: { label: "Next" } }], { display_mode: "popup" });
      await t.send("PUT", "/dyn/l7/settings?quote=" + q.id, { rules: [{ id: "offer", popup: popup.public_id,
        trigger: { kind: "back_press" }, where: [], once: true }] });
      const settings = await t.send("GET", "/dyn/l7/settings?quote=" + q.id);
      const screens = Array.from({ length: count }, (_, i) => ({ section_public_id: "screen" + i, name: "Page " + i }));
      await p.route("**/dyn/l7/settings?*", r => r.fulfill({ json: { ...settings, screens } }));
      await p.goto(q.at); await openPlace(p, "dyn-popups");
      const summary = p.locator("[data-l7-summary]");
      await summary.click(); await small(p, "Where");
      const list = p.locator("[data-l7-screens]");
      await list.locator("summary").click();
      const checks = list.locator("input");
      expect(await checks.count()).toBe(count);
      if (count === 43) expect(await list.locator("div").evaluate(e =>
        e.scrollHeight > e.clientHeight && getComputedStyle(e).overflowY === "auto")).toBe(true);
      for (const checked of [true, false]) {
        for (const i of [0, count - 1]) await checks.nth(i).setChecked(checked);
        const names = await summary.innerText();
        if (checked) {
          expect(names).toContain("Page 0");
          expect(names).toContain("Page " + (count - 1));
        } else expect(names).toContain("Every screen");
      }
    } finally { await t.close(); }
  }, 120_000);

  it("1.1–4 Pop-up rules, Opens, When, Where, inline Set and removal", async () => {
    const t = await startT40();
    try {
      const q = await t.funnel({ lists: true }), p = await t.operator(width);
      const popup = await t.screen("Offer", [{ type: "ContinueButton", question_id: "next", props: { label: "Next" } }], { display_mode: "popup" });
      await p.goto(q.at); await openPlace(p, "dyn-popups");
      await p.locator("[data-l7-add]").click();
      await input(p, "Open").selectOption(String(popup.public_id));
      await input(p, "Shape").selectOption("sheet");
      const shown = () => p.locator("[data-l7-rule] select:visible").evaluateAll(els => els.map(e => e.getAttribute("name")));
      expect(await shown()).toEqual(["popup", "shape", "panel"]);
      await layout(p, "[data-l7-quote]");
      await small(p, "When");
      await input(p, "Question").selectOption("hobbies");
      await input(p, "Answer").selectOption({ index: 1 });
      await p.locator("[data-l7-show-set]").click();
      await p.locator("[data-l7-show-when] #lg-l7-cond:visible [data-l7-cond-cancel]").click();
      await small(p, "Where");
      expect(await shown()).toEqual(["once", "if_another_open"]);
      await p.getByText("Every screen", { exact: true }).filter({ visible: true }).last().click();
      const checks = p.locator('[name="where"]:visible');
      for (const i of [0, 1]) await checks.nth(i).check();
      const summary = p.locator("[data-l7-summary]");
      for (const i of [0, 1]) expect(await summary.innerText()).toContain((await checks.nth(i).locator("..").innerText()).trim());
      await input(p, "How often").selectOption("always");
      await layout(p, "[data-l7-quote]");
      await p.locator("[data-l7-save]").click(); await status(p, "[data-l7-status]", "Saved.");
      await p.reload(); await openPlace(p, "dyn-popups");
      await summary.click(); await small(p, "Opens");
      expect(await input(p, "Shape").inputValue()).toBe("sheet");
      await small(p, "When"); expect(await input(p, "Question").inputValue()).toBe("hobbies");
      await small(p, "Where"); expect(await input(p, "How often").inputValue()).toBe("always");
      expect(await p.locator('[name="where"]:checked').count()).toBe(2);
      await p.locator("[data-l7-add]").click(); await p.locator("[data-l7-remove]:visible").last().click();
      expect(await summary.count()).toBe(1);
    } finally { await t.close(); }
  }, 120_000);

  it("2.1–4 / 3.1–4 four kinds, timer, sample and Flow return", async () => {
    const t = await startT40();
    try {
      const q = await t.funnel({ lists: true }), p = await t.operator(width);
      await p.goto(q.at); await openPlace(p, "dyn-variables");
      const root = "[data-l1-vars]", calc = p.locator("[data-l1-calc-editor]");
      await p.locator("[data-l1-new-calc]:enabled").waitFor();
      expect(await p.locator("[data-l1-answers]:visible,[data-l1-new-timer]:visible").count()).toBe(0);
      for (const kind of ["Arithmetic", "If … then … else", "Words per answer", "Total of points"]) {
        await p.locator("[data-l1-new-calc]").click();
        await input(p, "Calculation name").fill("My " + kind);
        await choose(p, "Kind", kind);
        if (kind === "Arithmetic") {
          await input(p, "Value").selectOption("number"); await input(p, "Number").fill("9");
          await input(p, "Round to").selectOption("1");
        } else if (kind.startsWith("If")) {
          await calc.getByText("+ Add condition", { exact: true }).click();
          await calc.locator(".lg-rb-field").selectOption({ label: "Nickname" });
          await calc.locator(".lg-rb-op").selectOption("not_empty");
          for (const branch of ["then", "else"]) {
            const group = calc.locator("[data-l1-" + branch + "]");
            await group.locator("select").selectOption("text"); await group.locator("input").fill(branch);
          }
          expect(await calc.locator(".lg-rb-row .btn-danger").innerText()).toBe("Remove");
        } else if (kind.startsWith("Words")) {
          await input(p, "From").selectOption({ label: "Nickname" });
          await calc.getByText("+ Add answer", { exact: true }).click();
          await input(p, "Answer").fill("Mira"); await calc.locator("[data-p15-word]").fill("Hello");
          await input(p, "When empty").fill("Welcome");
        } else {
          await calc.getByText("Hobbies", { exact: true }).click();
          await calc.locator("[data-p15-point]").first().fill("4");
        }
        await layout(p, root);
        await calc.locator("[data-l1-save-calc]").click();
        await calc.waitFor({ state: "hidden" });
      }
      await small(p, "Samples"); await input(p, "Sample value for Nickname").fill("Mira");
      await openPlace(p, "dyn-flow"); await openPlace(p, "dyn-variables");
      const marked = await p.locator('[data-insp-tab-btn][aria-selected=true]:visible').first().innerText();
      expect(await p.locator(root).getAttribute("data-p15-values-tab")).toBe(marked);
      await small(p, "Timer");
      await p.locator("[data-l1-new-timer]").click();
      await input(p, "Timer name").fill("Sale"); await input(p, "Starts when").selectOption({ label: "Details first shows" });
      await input(p, "Seconds").fill("42"); await choose(p, "At zero, also", "Go to a screen");
      await input(p, "Destination screen").selectOption(q.screens.End!);
      await layout(p, root);
      await p.locator("[data-l1-save]").click(); await status(p, "[data-l1-status]", "Saved");
      await p.reload(); await openPlace(p, "dyn-variables"); await small(p, "Calculation");
      const rows = p.locator("[data-l1-calcs] [data-l1-row]");
      await rows.nth(3).waitFor();
      expect(await rows.nth(2).locator("[data-l1-example]").innerText()).toBe("Hello");
      for (const [i, field, value] of [[0, '[aria-label="Number"]', "9"], [1, "[data-l1-then] input", "then"],
        [2, "[data-p15-word]", "Hello"], [3, "[data-p15-point]", "4"]] as const) {
        await rows.nth(i).getByText("Edit", { exact: true }).click();
        expect(await rows.nth(i).locator(field).first().inputValue()).toBe(value);
        await calc.locator("[data-l1-cancel]").click();
      }
      await small(p, "Timer"); await p.locator("[data-l1-timers]").getByText("Edit", { exact: true }).click();
      expect(await input(p, "Destination screen").inputValue()).toBe(q.screens.End);
      expect(await input(p, "Seconds").inputValue()).toBe("42");
      await small(p, "Samples"); expect(await input(p, "Sample value for Nickname").inputValue()).toBe("Mira");
    } finally { await t.close(); }
  }, 120_000);
});
