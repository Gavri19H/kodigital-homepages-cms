// T67. Exercise the worker's actual scripts, including native range input before hydration.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Page } from "playwright";
import { BUYER, closeBrowser, GO, hasBrowser, openShop, type Setup, type Shop } from "./helpers/t28-shop";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { readsFirst } from "./helpers/reads-first";

beforeAll(() => { vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false"); });
afterAll(async () => { vi.unstubAllEnvs(); await closeBrowser(); }, 30_000);

const main = { older: /^\/lg\/runtime\/\d+\.js$/, newer: /^\/lg\/runtime\/dyn\/engine\.[^/]+\.js$/ };
type Engine = keyof typeof main;
type Report = {
  event_type: string; page_view_id: string; internal_field?: string;
  answer_value_normalized?: string; answer_source?: string;
};

function buildSlider(engine: Engine, start: number, both: boolean): NonNullable<Setup["buildQuote"]> {
  return async (sqlite, api) => {
    const screen = (name: string, parts: unknown[]) => api("POST", "/sections", {
      section_name: name, activity: "quote_funnel", vertical: "life", headline_text: name,
      status: "active", continue_mode: "button", content_json: { components: [
        { type: "TextBlock", question_id: "line", props: { role: "body", text: name + " page" } },
        ...parts, { type: "ContinueButton", question_id: "go", props: { label: GO } },
      ] },
    });
    const first = await screen("First", [{
      type: "NumberRangeQuestion", question_id: "amount", question_key: "amount", internal_field: "amount",
      answer_type: "number", required: false,
      props: { label: "Amount", min: 0, max: 100, step: 10, default: start, ...(both && { defaultValue: start }) },
    }]);
    const saved = await api("GET", "/sections/" + first.id);
    const slider = saved.content_json.components[1].props;
    expect(slider.default).toBe(start);
    expect(slider.defaultValue).toBe(both ? start : undefined);
    const second = await screen("Second", []);
    const quote = await api("POST", "/quotes", { quote_name: "Slider", activity: "quote_funnel", verticals: ["life"] });
    const funnel = quote.funnels[0];
    await api("PUT", "/variants/" + funnel.variants[0].public_id, { sections: [{ section_id: second.id, position: 0 }] });
    await api("PUT", "/quotes/" + quote.public_id + "/shared-page", { name: "First", sections: [{ section_id: first.id, position: 0 }] });
    await api("PUT", "/funnels/" + funnel.public_id + "/frame", {
      frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" },
        back: { style: "text", position: "in_card", label: "Back", history_fallback: false } },
    });
    if (engine === "older") await markOlderEngine(sqlite, funnel.public_id);
    return quote.public_id;
  };
}

// A native range can store "70" and an authored default can store 50.
async function stored(page: Page): Promise<string[]> {
  return page.evaluate(`(() => {
    const answers = [];
    for (const key of Object.keys(sessionStorage)) {
      if (!key.startsWith("lg:")) continue;
      let snapshot;
      try { snapshot = JSON.parse(sessionStorage.getItem(key)); } catch { continue; }
      const entry = snapshot?.answers?.amount;
      if (entry) answers.push(String(entry.value) + " " + entry.answer_source);
    }
    return answers;
  })()`);
}

function servedScripts(page: Page) {
  const paths: string[] = [];
  page.on("response", response => {
    const path = new URL(response.url()).pathname;
    if (response.ok() && (main.older.test(path) || main.newer.test(path))) paths.push(path);
  });
  return paths;
}

const selected = "70 user_selected";
async function sliderCase(engine: Engine, both: boolean, row: number) {
  const start = row === 2 ? 50 : 45;
  const reports: Report[] = [], errors: string[] = [];
  let scripts: string[] = [], held = false;
  let release!: () => void;
  const hold = () => new Promise<void>(resolve => { release = resolve; });
  let gate = hold();
  const shop = await openShop({
    width: 390, moments: {}, buildQuote: buildSlider(engine, start, both),
    async beforeVisit(page) {
      scripts = servedScripts(page);
      await page.route("**/lg/runtime/**", async route => {
        const path = new URL(route.request().url()).pathname;
        if (main.older.test(path) || main.newer.test(path)) {
          held = true;
          await gate;
        }
        await route.fallback();
      });
      page.on("request", request => {
        if (new URL(request.url()).pathname !== "/lg/track" || request.method() !== "POST") return;
        const body = request.postData();
        if (body === null) return; // Chromium keeps the body of a report sent while the page is leaving to itself.
        try { reports.push(...JSON.parse(body).events); }
        catch { errors.push("Unreadable tracking request"); }
      });
      await page.exposeFunction("t67Error", (message: string) => errors.push(message));
      await page.addInitScript(`(() => {
        addEventListener("invalid", e => window.t67Error(e.target.validationMessage), true);
        const inspect = () => {
          if (/Nearest valid value|Use steps of/.test(document.body?.innerText)) window.t67Error("Step error");
          else requestAnimationFrame(inspect);
        };
        requestAnimationFrame(inspect);
      })()`);
    },
  });
  try {
    const { page } = shop;
    const changes = () => reports.filter(r => r.event_type === "answer_change")
      .map(r => r.internal_field + " " + r.answer_value_normalized + " " + r.answer_source);
    // A delayed Back report belongs to the previous document.
    const views = () => new Set(reports.filter(r => r.event_type === "section_view").map(r => r.page_view_id)).size;
    const visit = async (reload: boolean) => {
      if (reload) {
        held = false;
        scripts.length = 0;
        gate = hold();
        await page.reload({ waitUntil: "commit" });
      }
      await shop.sees("Amount");
      await expect.poll(() => held, { timeout: 5000 }).toBe(true);
      expect(views()).toBe(reload ? 1 : 0);
      const slider = page.locator('input[type="range"]:visible');
      await slider.waitFor();
      if (!reload && row >= 3) {
        await slider.press("Home");
        for (let n = 0; n < 7; n++) await slider.press("ArrowRight");
        expect(await slider.inputValue()).toBe("70");
      }
      if (reload) expect(await stored(page)).toEqual([selected]);
      release();
      await expect.poll(views, { timeout: 8000 }).toBe(reload ? 2 : 1);
      expect([...new Set(scripts)]).toEqual([expect.stringMatching(main[engine])]);
      await shop.press(GO);
      const body = page.locator("body");
      await expect.poll(() => body.innerText(), { timeout: 4000 }).toMatch(/Second page|Nearest valid value|Use steps of/);
      await shop.quiet(1200);
      const saved = await stored(page);
      const messages = reports.map(r => [r.event_type, r.internal_field, r.answer_value_normalized, r.answer_source].filter(Boolean).join(" "));
      expect(await body.innerText(), JSON.stringify({ messages, saved })).toContain("Second page");
      expect(saved).toEqual(row === 1 ? [] : [row === 2 ? "50 default_applied" : selected]);
    };
    await visit(false);
    if (row >= 3) await expect.poll(changes, { timeout: 5000 }).toContain("amount " + selected);
    if (row === 4) {
      await page.locator("[data-lg-back]:visible").first().tap();
      await shop.sees("Amount");
      await visit(true);
    }
    expect(errors).toEqual([]);
    expect(reports.filter(r => r.event_type === "validation_error")).toEqual([]);
    if (row === 1) expect(reports.filter(r => r.event_type.startsWith("answer_") || r.answer_source)).toEqual([]);
    if (row >= 3) expect([...new Set(changes())]).toEqual(["amount " + selected]);
  } finally { release(); await shop.close(); }
}

describe.skipIf(!hasBrowser)("T67.1 optional slider", () => {
  for (const engine of ["older", "newer"] as const) {
    for (const both of [false, true]) {
      describe(engine + (both ? " defaultValue and default" : " default"), () => {
        it("1 · untouched 45 gives no answer", () => sliderCase(engine, both, 1), 45_000);
        it("2 · untouched 50 stays a default", () => sliderCase(engine, both, 2), 45_000);
        it("3 · 70 before the script", () => sliderCase(engine, both, 3), 45_000);
        it("4 · 70 survives Back and reload", () => sliderCase(engine, both, 4), 45_000);
      });
    }
  }
});

const secret = "Orchard77";
// T455.2-7: a refusal is told at once with its reason. The sentence of a long wait is only for an answer that does not come (row 5).
const retry = "This is taking longer than usual. Please try again.";
const reason = "Something went wrong on our side and your password wasn't saved. Please try again.";

async function watchAccount(page: Page) {
  await page.evaluate(`(() => {
    window.t67History = [];
    const record = () => {
      const text = document.body.innerText;
      for (const screen of ["Account page", "Next page", "Done page", ${JSON.stringify(retry)}, ${JSON.stringify(reason)}]) {
        if (text.includes(screen) && !window.t67History.some(entry => entry.screen === screen)) {
          window.t67History.push({screen, at: Date.now()});
        }
      }
    };
    new MutationObserver(record).observe(document.body, {subtree:true, attributes:true, childList:true, characterData:true});
    const frame = () => { record(); requestAnimationFrame(frame); };
    frame();
  })()`);
  return (): Promise<Array<{ screen: string; at: number }>> => page.evaluate("window.t67History");
}

function checkPassword(shop: Shop, count: number) {
  const puts = shop.side.app28.filter(call => call.method === "PUT");
  expect(puts).toHaveLength(count);
  expect(shop.side.passwords()).toEqual(puts);
  for (const put of puts) {
    expect(put.path).toBe("/users/profile");
    expect(JSON.parse(put.body).password).toBe(secret);
  }
  expect(shop.side.charges.map(charge => charge.cents)).toEqual([2499]);
}

describe.skipIf(!hasBrowser)("T67.2 explicit account destination", () => {
  for (const row of [1, 2, 3, 4, 5]) {
    it(`${row} · ${["", "500", "retry after the refusal", "two taps, slow acceptance", "500 with Repeat", "no answer, retry after timeout"][row]}`, async () => {
      const repeat = row === 4;
      let scripts: string[] = [], reads!: () => Promise<unknown>;
      const shop = await openShop({ width: 390, registers: true, account: true, destination: { repeat },
        moments: { account_made: ["email"] },
        async beforeVisit(page) { scripts = servedScripts(page); reads = await readsFirst(page); },
      });
      try {
        const { page, side } = shop;
        expect([...new Set(scripts)]).toEqual([expect.stringMatching(main.newer)]);
        const leaks: string[] = [], replies: number[] = [];
        page.on("response", response => {
          if (response.request().method() === "PUT" && response.url() === side.home + "/users/profile") replies.push(response.status());
        });
        const forms = [secret, Buffer.from(secret).toString("base64")];
        page.on("request", request => {
          if (new URL(request.url()).origin === side.home) return;
          const raw = [request.url(), request.postData(), JSON.stringify(request.headers())].join(" ");
          if (forms.some(form => raw.includes(form))) {
            leaks.push(new URL(request.url()).origin);
          }
        });
        // Timestamp the actual reply, independent of the order the stand-ins receive requests.
        let accepted = Infinity, refusedAt = Infinity;
        const answer = side.answer.bind(side);
        side.answer = async request => {
          if (new URL(request.url).origin !== side.home || request.method !== "PUT") return answer(request);
          const response = await answer(request);
          if (row === 3) await new Promise(resolve => setTimeout(resolve, 5000));
          if (row === 5 && !response.ok) await new Promise(() => {}); // the first answer never comes
          if (response.ok) accepted = Math.min(accepted, Date.now());
          else refusedAt = Math.min(refusedAt, Date.now());
          return response;
        };
        side.refusals = row === 3 ? 0 : 1;
        await shop.toCheckout();
        await shop.buy();
        await shop.sees("Account page");
        const registrations = side.app28.filter(call => call.path === "/auth/register");
        expect(registrations).toHaveLength(1);
        expect(JSON.parse(registrations[0]!.body).email).toBe(BUYER);
        checkPassword(shop, 0);
        expect(side.partner).toEqual([]);
        const boxes = page.locator("input[type=password]:visible");
        expect(await boxes.count()).toBe(repeat ? 2 : 1);
        for (const box of await boxes.all()) await box.pressSequentially(secret, { delay: 10 });
        const seen = await watchAccount(page);
        await reads(); // the press that opened this screen is less than 400 ms old
        const start = Date.now();
        await shop.press(GO);
        if (row === 3) {
          await page.waitForTimeout(1000);
          expect(await page.locator("body").innerText()).toContain("Account page");
          // Use a real second tap even if the pending button is disabled.
          const box = await page.locator('[data-lg-continue][data-question-id="shop_make"]:visible').boundingBox();
          if (!box) throw new Error("Continue disappeared");
          await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
          await page.waitForTimeout(3000);
          expect(await page.locator("body").innerText()).toContain("Account page");
          expect(accepted).toBe(Infinity);
          expect(side.partner).toEqual([]);
        } else {
          await expect.poll(async () => (await seen()).length, { timeout: 19_000 }).toBeGreaterThan(1);
          const history = await seen();
          const told = row === 5 ? retry : reason;
          expect(history.map(entry => entry.screen)).toEqual(["Account page", told]);
          const at = history.find(entry => entry.screen === told)!.at;
          if (row === 5) {
            expect(at - start).toBeGreaterThanOrEqual(13_000);
            expect(at - start).toBeLessThan(19_000);
          } else {
            expect(at).toBeGreaterThanOrEqual(refusedAt);
            expect(at - refusedAt, "ms from the refusal to its reason").toBeLessThan(2000);
          }
          expect(await page.locator("body").innerText()).toContain("Account page");
          checkPassword(shop, 1);
          expect(side.partner).toEqual([]);
          expect(accepted).toBe(Infinity);
          await expect.poll(() => replies).toEqual(row === 5 ? [] : [500]);
          if (row === 2 || row === 5) await shop.press(GO);
          // The sentence of a long wait does not follow a refusal later either.
          else await page.waitForTimeout(Math.max(0, start + 19_000 - Date.now()));
        }
        const success = row === 2 || row === 3 || row === 5;
        if (success) await shop.sees("Done page");
        await shop.quiet(1500);
        checkPassword(shop, row === 2 || row === 5 ? 2 : 1);
        expect(replies).toEqual(row === 3 || row === 5 ? [200] : row === 2 ? [500, 200] : [500]);
        expect(leaks).toEqual([]);
        for (const raw of shop.raw()) for (const form of forms) expect(raw).not.toContain(form);
        const history = await seen();
        expect(history.map(entry => entry.screen)).not.toContain("Next page");
        if (row !== 5) expect(history.map(entry => entry.screen)).not.toContain(retry);
        if (success) {
          expect(await page.locator("body").innerText()).toContain("Done page");
          expect(history.find(entry => entry.screen === "Done page")!.at).toBeGreaterThanOrEqual(accepted);
          for (const { body, at } of side.partner) {
            expect(at).toBeGreaterThanOrEqual(accepted);
            expect(body).toMatchObject({ moment: "account_made", email: BUYER, number: expect.stringMatching(/\S/) });
          }
          expect(new Set(side.partner.map(one => one.body.number)).size).toBe(1);
        } else {
          expect(await page.locator("body").innerText()).toContain("Account page");
          expect(history.map(entry => entry.screen)).not.toContain("Done page");
          expect(side.partner).toEqual([]);
        }
      } finally { await shop.close(); }
    }, 60_000);
  }
});
