import { expect, it } from "vitest";
import { board, stage, visible } from "./helpers/dyn-t255-page";
import { settle } from "./helpers/dyn-t255-pieces";
import { hold, isHeld } from "./helpers/dyn-t260";
import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { ready } from "./helpers/page-ready";
import { button, editSection, next, words } from "./helpers/t39-stage";
import { editor, go_on, openStage, text, visitor, WIDTHS, type Locator } from "./helpers/t41-stage";

const canvas = "#lg-studio-canvas-frame";
const busy = "The board is still loading. Try again in a moment.";

async function rows(values: Locator) {
  await values.last().waitFor();
  return values.evaluateAll(async (tips: any[]) => {
    await tips[0].ownerDocument.fonts.ready;
    return tips.map(tip => {
      const item = tip.closest("[data-lg-dyn-bars] > div");
      const box = tip.getBoundingClientRect(), bounds = item.getBoundingClientRect();
      const siblings = [...item.children].filter(el => el !== tip);
      return {
        value: tip.innerText, visible: tip.checkVisibility({ checkVisibilityCSS: true }) && box.height > 0,
        inside: box.top >= bounds.top - 1 && box.bottom <= bounds.bottom + 1,
        separate: siblings.every(el => {
          const other = el.getBoundingClientRect();
          return other.bottom <= box.top + 1 || box.bottom <= other.top + 1;
        }),
      };
    });
  });
}

for (const width of WIDTHS) {
  it(`unused section stays unframed until a funnel is picked at ${width}`, async () => {
    const s = await openStage({ seedOffers: false });
    try {
      const other = await s.quote("Other", [{ headline: "Elsewhere", parts: [words("Other"), next()] }]);
      await s.send("PUT", `/funnels/${other.funnel}/frame`, { frame_config_json: { version: 1, template: "centered" } });
      const id = await s.section("Unused", [words("Unplaced"), next()]);
      const p = await editor(s, width);
      const frames: string[] = [];
      p.on("request", r => {
        if (!r.url().endsWith("/sections/preview")) return;
        const body = r.postDataJSON();
        if (body.picture_editor && body.frame_context) frames.push(body.frame_context.funnel_public_id);
      });
      await p.goto(editSection(id));
      const picker = p.locator("[data-preview-in]"), status = p.locator("[data-preview-status]");
      await picker.locator(`option[value="${other.funnel}"]`).waitFor({ state: "attached" });
      await p.locator("[data-preview-open]:enabled").waitFor({ state: "attached" });
      const frame = p.frameLocator(canvas);
      await frame.getByText("Unplaced", { exact: true }).first().waitFor();
      expect(await picker.inputValue()).toBe("");
      expect(frames).toEqual([]);
      expect(await frame.locator(".lg-frame-slot").count()).toBe(0);
      expect(await status.isVisible()).toBe(true);
      expect(await status.innerText()).toMatch(/section only|without a page frame/i);
      expect(await p.locator("[data-preview-retry]").isHidden()).toBe(true);
      await p.locator(".builder-context summary").click();
      await picker.selectOption(other.funnel);
      await frame.locator(".lg-frame-slot").getByText("Unplaced", { exact: true }).first().waitFor();
      expect(frames).toContain(other.funnel);
      expect(await status.textContent()).toBe("");
    } finally { await s.close(); }
  }, 40_000);

  it(`a failed activity save returns the original board controls at ${width}`, async () => {
    const v = await stage(width), { p } = v;
    try {
      await v.s.section("Loan", [words("Loan"), next()], { activity: "Loans", vertical: "Home" });
      await v.load();
      await visible(p, board + ' [data-insp-tab-btn="Name"]').click();
      await visible(p, '[data-insp-control$="name/activity"] select').first().selectOption({ label: "Loans" });
      const patch = await hold(p, r => r.method() === "PATCH" && r.url().endsWith("/header"));
      await button(p, "Save").click();
      await isHeld(patch, "activity save");
      await visible(p, board + ' [data-insp-tab-btn="Funnel"]').click();
      const name = visible(p, "[data-funnel-name]").first();
      await name.press("Enter");
      expect(await p.getByText(busy, { exact: true }).isVisible()).toBe(true);
      await patch.drop();
      await p.getByText(busy, { exact: true }).waitFor({ state: "hidden" });
      await name.click();
      expect(await name.getAttribute("data-editing")).toBe("1");
      await p.keyboard.press("Escape");
      expect(await p.locator(".lg-board-shell [aria-disabled=true],.lg-board-shell[inert]").count()).toBe(0);
    } finally { await v.close(); }
  }, 40_000);

  for (const failure of [false, true]) it(`activity renewal ${failure ? "refused" : "accepted"} answers presses at ${width}`, async () => {
    const v = await stage(width), { p } = v;
    try {
      await v.s.section("Loan", [words("Loan"), next()], { activity: "Loans", vertical: "Home" });
      // A page PUT revalidates every section against the saved activity. Use two
      // empty pages so an Insurance placement cannot invalidate a Loans save.
      const plan = await v.s.send("POST", "/quotes/" + v.row(v.east).quote_id + "/funnels", { funnel_name: "North" });
      await v.s.send("PUT", "/variants/" + plan.variants[0].public_id, { pages: [
        { name: "First", slots: [] }, { name: "Second", slots: [] },
      ] });
      await v.load();
      const tab = (name: string) => visible(p, board + ` [data-insp-tab-btn="${name}"]`).click();
      await tab("Name");
      await visible(p, '[data-insp-control$="name/activity"] select').first().selectOption({ label: "Loans" });
      const path = new URL(p.url()).pathname;
      let release!: () => void;
      const held = new Promise<void>(resolve => { release = resolve; });
      const started = p.waitForRequest(r => r.method() === "GET" && new URL(r.url()).pathname === path);
      await p.route(url => url.pathname === path, async route => {
        const r = route.request(), url = new URL(r.url());
        const res = await v.s.ask(url.pathname + url.search, { method: "GET", headers: r.headers() });
        const body = Buffer.from(await res.arrayBuffer());
        await held;
        if (failure) return route.abort();
        await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
      }, { times: 1 });
      await button(p, "Save").click();
      await started;
      await tab("Funnel");
      await settle(p);
      const column = visible(p, `[data-funnel-col][data-funnel-public-id="${plan.public_id}"]`);
      const add = column.locator("[data-add-page]");
      await add.press("Enter");
      expect.soft(await column.getByRole("alert").filter({ hasText: busy }).count()).toBe(1);
      expect(await column.locator("[data-page-card]").count()).toBe(2);
      if (failure) {
        release();
        await button(p, "Reload").waitFor();
      } else {
        const reply = p.waitForResponse(r => new URL(r.url()).pathname === path && r.request().method() === "GET");
        release();
        const response = await reply;
        expect(response.status()).toBe(200);
        expect((await response.text()).includes('data-section-name="Loan"')).toBe(true);
      }
      await p.locator("[data-board-held]").waitFor({ state: failure ? "visible" : "hidden" });
      if (!failure) {
        await expect.poll(async () => ({
          cards: await p.locator("#lg-screen-library [data-lib-card]").evaluateAll(els => els.map(el => el.getAttribute("data-section-name"))),
          errors: p.said, notice: await p.locator("[data-board-held]").allInnerTexts(),
        })).toMatchObject({ cards: expect.arrayContaining(["Loan"]), errors: [], notice: [] });
      }
      expect(await p.getByText(busy, { exact: true }).count()).toBe(0);
      await column.locator("[data-funnel-kebab]").click();
      await visible(p, '[data-board-menu="funnel"]').waitFor();
      await p.keyboard.press("Escape");
      if (failure) await button(p, "Reload").click();
      const card = column.locator("[data-page-card]").first();
      if (width === 390) await card.locator(".lg-page-num").tap();
      else await card.locator(".lg-page-num").hover();
      await card.locator("[data-add-section]").click();
      await visible(p, "[data-template-menu]").getByText("Loan", { exact: true }).waitFor();
      await p.keyboard.press("Escape");
      await add.click();
      await expect.poll(async () => ({
        pages: await column.locator("[data-page-card]").count(),
        writes: p.sent.filter(r => r.method === "PUT").map(r => r.status),
        errors: await visible(p, '[role="alert"]').allInnerTexts(),
      })).toEqual({ pages: 3, writes: [200], errors: [] });
    } finally { await v.close(); }
  }, 40_000);

  it(`ordinary bar numbers have the visitor's own row at ${width}`, async () => {
    const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
    try {
      const charts = [{}, { value_position: "above_bar" }, { value_position: "above_bar", tick: false }].map((extra, i) => ({
        type: "Visual", question_id: "bars_" + i,
        props: { kind: "bars", fill: { mode: "value", seconds: 0.3, show: "number" },
          bars: { direction: "across", shares: false, ...extra, items: [{ label: "Walk", value: { num: 50 + i } }] } },
      }));
      const q = await s.quote("Walking", [
        { headline: "Daily", parts: [...charts, go_on()] },
        { headline: "End", parts: [text("done", "Done"), go_on("finish")] },
      ]);
      s.link("one", q.id, "walk");
      const live = await visitor(s, "walk", width, { still: true });
      const tips = "[data-lg-dyn-bar-value]";
      const expected = await rows(live.locator("[data-lg-section]:not([hidden]) " + tips));
      expect(expected).toEqual(["50", "51", "52"].map(value => ({ value, visible: true, inside: true, separate: true })));
      const p = await editor(s, width);
      await p.emulateMedia({ reducedMotion: "reduce" });
      await p.goto(editSection(q.sections[0]!, q.id));
      await p.locator(canvas).waitFor();
      const drawn = p.frameLocator(canvas).locator(tips);
      await expect.poll(() => rows(drawn), { timeout: 10_000 }).toEqual(expected);
    } finally { await s.close(); }
  }, 40_000);

  it(`a tick replaces an ordinary number without losing its row at ${width}`, async () => {
    const s = await openStage({ seedOffers: false, usVisitor: true, runtimeAssets: true, ordinaryBrowser: true });
    try {
      const charts = ["across", "up"].map(direction => ({
        type: "Visual", question_id: "bars_" + direction,
        props: { kind: "bars", fill: { mode: "value", seconds: 5, show: "number" },
          bars: { direction, tick: true, shares: false, items: [{ label: "Walk", value: { num: 80 } }] } },
      }));
      const q = await s.quote("Steps", [
        { headline: "Today", parts: [...charts, go_on()] },
        { headline: "End", parts: [text("done", "Done"), go_on("finish")] },
      ]);
      s.link("one", q.id, "steps");
      await s.send("PUT", `/funnels/${q.funnel}/frame`, { frame_config_json: { version: 1, template: "centered" } });
      const live = await visitor(s, "steps", width, { still: true });
      const chartsIn = "[data-lg-dyn-bars]";
      const layout = async (list: Locator) => {
        await list.nth(1).waitFor({ state: "attached" });
        return list.evaluateAll(async (els: any[]) => {
          await els[0].ownerDocument.fonts.ready;
          return els.map(el => {
            const shown = (key: string) => el.querySelector(key).checkVisibility({ checkVisibilityCSS: true });
            return { number: shown("[data-lg-dyn-bar-value]"), tick: shown("[data-lg-dyn-bar-tick]"),
              height: el.getBoundingClientRect().height };
          });
        });
      };
      const end = await layout(live.locator("[data-lg-section]:not([hidden]) " + chartsIn));
      expect(end.map(({ number, tick }) => [number, tick])).toEqual([[false, true], [false, true]]);
      const p = await editor(s, width);
      await p.clock.install();
      await p.goto(editSection(q.sections[0]!, q.id));
      const list = p.frameLocator(canvas).locator(".lg-frame-slot " + chartsIn);
      await list.nth(1).waitFor();
      const before = await layout(list);
      expect(before.map(({ number, tick }) => [number, tick])).toEqual([[true, false], [true, false]]);
      await p.clock.fastForward(5500);
      expect(await layout(list)).toEqual(before.map(({ height }) => ({ number: false, tick: true, height })));
    } finally { await s.close(); }
  }, 40_000);

  for (const placeholder of [false, true]) it(`first canvas ${placeholder ? "placeholder" : "text"} edit clears Saved at ${width}`, async () => {
    const s = await openStage({ seedOffers: false });
    try {
      const part = placeholder ? { type: "FreeTextQuestion", question_id: "nickname", question_key: "nickname",
        internal_field: "nickname", answer_type: "string", props: { placeholder: "Hello" } } : words("Hello");
      const id = await s.section("Before", [part, next()]);
      const p = await editor(s, width);
      await p.goto(editSection(id));
      const save = p.locator("#lg-section-save"), status = p.locator("[data-insp-save-status]");
      await p.locator("#lg-section-name").fill("After");
      await Promise.all([waitForSectionSaved(p, 15000, true), save.click()]);
      const frame = p.frameLocator(canvas);
      const field = frame.locator(placeholder ? 'input[placeholder="Hello"]' : '[data-question-id="t_words1"]').first();
      await field.waitFor();
      expect(await ready(p)).toBe(true);
      await field.dblclick();
      if (!placeholder) await frame.locator('[contenteditable="true"]').waitFor();
      expect(await status.innerText()).toBe("Saved.");
      await p.keyboard.type("X");
      expect(await status.isVisible()).toBe(false);
      expect(await save.isEnabled()).toBe(true);
      expect(await save.getAttribute("aria-disabled")).toBe("false");
      await p.keyboard.press("Escape");
      expect(await save.isDisabled()).toBe(true);
      expect(await field.evaluate((el: any) => el.placeholder || el.innerText)).toContain("Hello");
    } finally { await s.close(); }
  }, 40_000);
}
