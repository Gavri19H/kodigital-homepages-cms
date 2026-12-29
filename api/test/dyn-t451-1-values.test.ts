import { describe, expect, it } from "vitest";
import { add, cell, done, post, press, reads, save, say, split, startT40, value, type Obj } from "./helpers/dyn-t40-kit";
import { openPlace } from "./helpers/quote-tabs";
const T = 120_000;
import { design } from "./helpers/dyn-t451-design";
import { open, pick, prepare, reload, reopen, save as saveField, trial, checkChip } from "./dyn-t211-page";
import { showGrid, openStart, frame } from "./helpers/dyn-t142-page";
import { SAVE_TIMEOUT } from "../src/admin/leadgen/save-fetch";
import { VALUE_NAMES } from "../src/admin/leadgen/dynamic/value-names";
const panel = '[data-panel="dyn-variables"]';
const calc = (label: string) => ({ id: "c1", label, tree: { op: "div", args: [{ num: 10 }, { num: 2 }] } });
const settings = (label: string) => ({ v: 1, calcs: [calc(label)], timers: [], samples: {} });
const loadCase = "T451.2-5 S0:VARIABLES-LOAD-AND-ROW ";
const namesCase = "T451.2-11 S0:VALUE-NAMES-OTHER-PLACES ";
const short = ["ready:device_type", "ready:visitor_region"].map(k => VALUE_NAMES[k]!);
const verbose = /Device \(mobile or desktop\)|Region \/ state \(code\)/i;
const widths = [390, 1280];

for (const [i, width] of widths.entries()) {
  describe("piece " + (9 + i), () => {
    it(loadCase + "pick a timer beside Spring " + width, async () => {
      const t = await startT40();
      try {
  const q = await t.funnel({ lists: true });
  t.put(q, [post], [cell("email_given", "join", [value("goal", "answer:nick")])]);
  await t.live(q); const s = await split(t, q);
  const page = await t.operator(width); await t.connectors(page, q); await add(page, "amplitude"); await done(page); await save(page);
  await t.send("PUT", `/dyn/l8/auctions/${s.auction}/members`, { members: [{ offer: s.A, share: 50 }, { offer: s.B, share: 50 }] });
  await t.send("PATCH", "/variants/" + q.variant, { auction_id: s.id }).catch(() => t.send("PUT", "/variants/" + q.variant, { auction_id: s.id }));
const section = async () => {
  await page.goto(`https://editor.test/admin/leadgen/sections/${q.screens.End}/edit?quote_id=${q.id}`); await page.waitForTimeout(1200);
  await page.locator('[data-outline-qid="q_pay"] [data-outline-row]').first().click(); await page.waitForTimeout(700);
  // T238: Checkout puts Price list and Timer under More.
  const more = page.locator("summary:visible").filter({ hasText: /^\s*More\s*$/ }).first();
  if (!await more.evaluate((e: any) => e.parentElement.open)) await more.click();
};
const field = (label: string) => page.getByLabel(label, { exact: true }).filter({ visible: true }).first();
// T263: a short list may be drawn as one bar of buttons, the pressed one being what is picked.
const picked = (label: string) => field(label).evaluate((e: any) => {
  const list = e.tagName === "SELECT", all = [...(list ? e.options : e.querySelectorAll("button"))];
  const chosen: any = list ? e.selectedOptions[0] : all.find((b: any) => b.getAttribute("aria-pressed") === "true");
  return { picked: (chosen?.textContent ?? "").trim() as string, options: all.map((o: any) => o.textContent.trim() as string) };
});
const checkout = () => t.send("PATCH", "/sections/" + q.screens.End, { content_json: { components: [{ type: "QuestionHeadline", question_id: "t_end", bind: "section_headline" }, { type: "TextBlock", question_id: "e1", props: { role: "body", text: "That is all." } },
  { type: "Checkout", question_id: "q_pay", props: { source: { offer: s.A }, mode: "buy", show: { plans: true, summary: false, payment: false, guarantee: false } } }, { type: "ContinueButton", question_id: "e2", props: { label: "Continue" } }] } });
// A saved section opens itself again (?quote_id=…&q=q_pay&tab=content); the next page is opened only after that has loaded.
const saveForAll = async () => {
  const again = page.waitForEvent("load"), all = page.getByRole("button", { name: /^Save for all/ }).filter({ visible: true }).first();
  await page.locator("#lg-section-save").click();
  if (await Promise.race([again.then(() => false), all.waitFor().then(() => true)])) await all.click();
  await again;
};
const storedCheckout = () => t.partsOf(q.screens.End!).find((p) => p.question_id === "q_pay") as Obj;
    await checkout(); await section(); const from = await picked("Offer from"); await field("Price list").selectOption({ label: "Spring" }); await page.waitForTimeout(500); say("3.10 before Save", { from: from.picked, words: await reads(page, /timer/i) });
    await saveForAll(); await section(); const kept = await picked("Price list"), words = await reads(page, /pick a timer/i); say("3.10", { kept, words, stored: storedCheckout().props }); expect(kept.picked).toBe("Spring"); expect(words.length).toBeGreaterThan(0);
    await page.goto(q.at); await openPlace(page, "dyn-variables"); await page.waitForTimeout(600); await page.locator('[data-insp-tab-btn="Timer"]:visible').click(); await page.locator("[data-l1-new-timer]:visible").click(); await page.waitForTimeout(300);
    await field("Timer name").fill("Sale"); const starts = (await picked("Starts when")).options.find((o) => /^Details.*first shows/.test(o))!; await field("Starts when").selectOption({ label: starts }); await field("Minutes").fill("5"); await field("Seconds").fill("0"); await page.locator("[data-l1-save-timer]:visible").click(); await page.waitForTimeout(300);
    await page.locator("[data-l1-save]:visible").click(); await page.waitForTimeout(1200); await section(); const timer = await picked("Timer"), list = await picked("Price list"); say("3.11", { timer, list }); expect(timer.options.some((o) => /Sale/.test(o))).toBe(true); expect(list.picked).toBe("Spring");
      } finally { await t.close(); }
    }, T);
  });
  describe("piece " + (11 + i), () => {
    for (const fault of ["unreadable", "invalid", "offline", "stored"]) it(loadCase + fault + " " + width, async () => {
      const t = await startT40();
      try {
        const q = await t.funnel({ lists: true }), p = await t.operator(width);
        const path = "/dyn/l1/variables?quote_id=" + q.id;
        const longest = "Sales " + "W".repeat(54);
        await t.send("PUT", path, settings(longest));
        let requests = 0, fixed = false;
        await p.route("**/dyn/l1/variables?*", async r => {
          if (r.request().method() !== "GET" || fixed || fault === "stored") return r.fallback();
          requests++;
          if (fault === "offline") return r.abort();
          if (fault === "unreadable") return r.fulfill({ contentType: "application/json", body: "{D1_ERROR" });
          return r.fulfill({ json: { settings: { ...settings("Broken"), calcs: "D1_ERROR" }, answers: [], ready: [], screens: [], rule_fields: [] } });
        });
        await p.goto(q.at);
        await openPlace(p, "dyn-variables");
        const root = p.locator(panel);
        const tab = p.locator('[data-insp-tab-btn="Calculation"]:visible');
        if (await tab.count()) await tab.first().click();
        if (fault !== "stored") {
          await expect.poll(() => requests).toBeGreaterThan(0);
          await expect.poll(() => root.innerText(), { message: "Open Calculations → expected Could not load. Retry." }).toContain("Could not load. Retry.").catch(() => {});
          expect.soft(await root.innerText(), "Open Calculations → expected Could not load. Retry.").toContain("Could not load. Retry.");
          expect.soft(await root.innerText()).not.toMatch(/D1_ERROR|Unexpected|JSON/);
          expect.soft(await root.locator("[data-l1-save]:enabled:visible").count()).toBe(0);
          fixed = true;
          const retry = root.getByRole("button", {name: /^Retry\.?$/i});
          if (await retry.count()) await retry.click();
          else { await p.reload(); await openPlace(p, "dyn-variables"); }
        }
        const row = root.locator('[data-l1-row="calc:c1"]:visible');
        await row.waitFor({ timeout: 5000 });
        expect.soft(await row.innerText()).toContain(longest);
        expect.soft(await row.innerText()).toMatch(/Arithmetic|Calculation/i);
        expect.soft(await row.locator("[data-l1-example]").innerText()).toMatch(/^5(?:\.0+)?$/);
        const lines = await row.evaluate((r: any) => [...r.children].filter(e => e.offsetWidth).map(e => {
          const b = e.getBoundingClientRect();
          return { middle: b.top + b.height / 2, outside: b.left < 0 || b.right > r.ownerDocument.documentElement.clientWidth + 1 };
        }));
        expect.soft(lines.some(l => l.outside), "Reopen → all columns inside the page").toBe(false);
        expect.soft(Math.max(...lines.map(l => l.middle)) - Math.min(...lines.map(l => l.middle)), "Name, kind and example on one line").toBeLessThan(5);
        if (fault === "stored") {
          for (const size of [641, 768, 900, 1024, width]) {
            await p.setViewportSize({ width: size, height: size === 390 ? 844 : 900 });
            await frame(p);
            expect.soft(await p.evaluate("document.documentElement.scrollWidth <= innerWidth"), "Longest calculation " + size).toBe(true);
          }
          await design(p, panel, "calculations");
        }
      } finally { await t.close(); }
    }, T);
  });
  describe("piece " + (13 + i), () => {
    it(namesCase + "Values, calculations and rule choices " + width, async () => {
      const t = await startT40();
      try {
        const q = await t.funnel({ lists: true }), p = await t.operator(width);
        await p.goto(q.at);
        await openPlace(p, "dyn-variables");
        const root = p.locator(panel);
        const measure = (where: string, text: string) => {
          expect.soft(text, where + " → no old labels").not.toMatch(verbose);
          for (const name of short) expect.soft(text, where + " → " + name).toContain(name);
        };
        const values = root.locator("[data-insp-tab-btn]").filter({hasText: /^(Values|Ready-made)$/i}).first();
        if (await values.isVisible()) await values.click();
        measure("Values", await root.locator("[data-l1-ready]").textContent() ?? "");
        await p.locator('[data-insp-tab-btn="Calculation"]:visible').first().click();
        await root.locator("[data-l1-new-calc]:visible").click();
        await root.getByLabel("Calculation name", {exact:true}).fill("W".repeat(60));
        await root.locator("[data-l1-kind=arith]:visible").click();
        measure("Calculation operands", await root.locator("[data-l1-operand] select:visible").first().textContent() ?? "");
        await root.locator("[data-l1-kind=ifelse]:visible").click();
        await press(p, /\+ Add condition/);
        for (const label of ["Field", "Value"]) {
          const list = root.locator('select[aria-label="' + label + '"]:visible').first();
          measure("Rule " + label, await list.textContent() ?? "");
        }
        await design(p, panel, "value-names");
      } finally { await t.close(); }
    }, T);
    trial(width, "T451.2-8 S0:EVENT-PICKER-FIRST-NAME Answers and stored event marks " + width, async (w, c) => {
      const p = w.p, db = w.stage.db;
      const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id=?").get(w.details) as Obj;
      const content = JSON.parse(row.content_json);
      content.components.splice(1, 0, { type: "NameFieldsGroup", question_id: "name", props: { fields: ["first_name", "last_name"] } });
      db.prepare("UPDATE leadgen_sections SET content_json=? WHERE public_id=?").run(JSON.stringify(content), w.details);
      const list = await open(await prepare(w, "PLAN"));
      for (const name of ["First name", "Last name"]) c.is("+ Variable → Answers " + name, list.rows.filter(r => r.name === name).length, 1);
      await design(p, '[data-panel="dyn-connectors"]', "name-fields");
      await pick(p, "Last name", list);
      await saveField(w, c, "answer:last_name");
      await reopen(p);
      await checkChip(p, c, "Reopen", "Last name");
    });
    trial(width, namesCase + "saved row and side panel " + width, async (w,c) => {
      const p = w.p, list = await open(await prepare(w, "PLAN"));
      await pick(p, short[0]!, list);
      await saveField(w,c,"ready:device_type");
      await reopen(p);
      await checkChip(p,c,"saved field",short[0]!);
      const text = await p.locator('[data-panel="dyn-connectors"]').innerText();
      c.ok("Side panel → no long program names", !verbose.test(text), text);
    });
  });

  describe("piece " + (15 + i), () => {
    trial(width, "T451.2-9 S0:PLAN-MARKS-NO-LIMIT reopen with no reply " + width, async (w,c) => {
      const p = w.p, list = await open(await prepare(w,"PLAN"));
      await pick(p, short[0]!, list);
      await saveField(w,c,"ready:device_type");
      // Keep the real fetch and the house deadline, trigger the timeout without a 15s sleep.
      await p.addInitScript(`(() => {
        const timeout = AbortSignal.timeout.bind(AbortSignal);
        const fetch = window.fetch.bind(window);
        const deadlines = new WeakMap();
        AbortSignal.timeout = ms => {
          const control = new AbortController();
          timeout(ms).addEventListener("abort", () => control.abort(new DOMException("Timeout","TimeoutError")));
          deadlines.set(control.signal, {ms, control});
          return control.signal;
        };
        window.fetch = (url, opts) => {
          if (!String(url).includes('/dyn/variables?quote_id=') || !opts?.signal) return fetch(url,opts);
          const deadline = deadlines.get(opts.signal);
          window.t451deadline = deadline?.ms;
          window.t451expire = () => deadline?.control.abort(new DOMException('Timeout','TimeoutError'));
          return fetch(url, opts);
        };
      })()`);
      let stalled = 0;
      const url = /\/dyn\/variables\?quote_id=/;

      let unblock!: () => void;
      const barrier = new Promise<void>(done => { unblock = done; });
      await p.route(url, async route => { stalled++; await barrier; await route.abort().catch(() => {}); });
      try {
        await reload(p);
        await showGrid(p);
        await openStart(p);
        await expect.poll(() => stalled).toBeGreaterThan(0);
        const deadline = await p.evaluate("window.t451deadline");
        expect.soft(deadline, "Reopen Start → expected the house deadline on the labels read").toBe(15000);
        await p.evaluate("window.t451expire?.()");
        await frame(p);
        const text = await p.locator('[data-panel="dyn-connectors"]').innerText();
        c.ok("Missing marks → expected the house timeout sentence", text.includes(SAVE_TIMEOUT), text);
      } finally { unblock(); await p.unroute(url); }
      await reopen(p);
      await checkChip(p,c,"after recovery",short[0]!);
    });
  });
}
