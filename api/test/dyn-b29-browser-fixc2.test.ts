import { readFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import type { Both } from "./helpers/dyn-look-editor-page";

const browser = it.runIf(process.env.B29_BROWSER === "1");
const widths = [390, 1280] as const;
const drawings = ["page", "canvas", "preview"] as const;
async function together(run: (both: Both) => Promise<void>) {
  const both = await (await import("./helpers/dyn-look-editor-page")).startBoth();
  try { await run(both); } finally { await both.stop(); }
}

for (const width of widths) {
  browser("ST-137 saved stagger reveals three real rows at " + width, async () => {
    const { openStage, words, next } = await import("./helpers/t39-stage");
    const s = await openStage({ seedOffers: false, runtimeAssets: true, ordinaryBrowser: true });
    try {
      const start = await s.section("Start", [words("Begin"), next()]);
      const group = { type: "Stack", question_id: "tips", props: { gap: "m", dyn: {
        limit: { reveal: "one_by_one", gap_s: 0.75 },
      } }, look: { group_box: { "motion.in.stagger_ms": 240 } },
        children: ["Walk", "Rest", "Repeat"].map((label, i) => words(label, i + 1)) };
      const tips = await s.section("Tips", [group, next(2)]);
      const q = await s.funnel("Steps", start, [tips]);
      s.link("one", q.id, "steps");
      const p = await s.open(width, 844);
      await p.emulateMedia({ reducedMotion: "no-preference" });
      await p.goto("https://one.test/lg/steps");
      await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor();
      await p.evaluate(() => {
        const w = globalThis as any, times = w.reveals = [] as number[];
        const frame = () => {
          const rows = w.document.querySelectorAll('[data-question-id="tips"] [data-lg-reveal]');
          rows.forEach((row: any, i: number) => {
            if (times[i] == null && row.getAttribute("data-lg-reveal") === "shown" && row.getClientRects().length &&
                row.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) times[i] = performance.now();
          });
          if (!times[2]) w.requestAnimationFrame(frame);
        };
        frame();
      });
      await p.getByRole("button", { name: "Continue" }).first().click();
      await p.waitForFunction(() => (globalThis as any).reveals.filter(Number).length === 3);
      const times: number[] = await p.evaluate(() => (globalThis as any).reveals);
      for (const i of [1, 2]) expect(Math.abs(times[i]! - times[i - 1]! - 240), String(times)).toBeLessThan(65);
    } finally { await s.close(); }
  }, 120000);

  for (const place of ["page", "canvas", "preview", "play"] as const) {
    browser("ST-225 slide control width, bleed and scale in " + place + " at " + width, async () => {
      const { setup, saveLook, drawPlace, teardown } = await import("./helpers/dyn-look-check7-pages");
      const { checkLoad } = await import("../scripts/dyn-look/check7");
      const { role } = await import("../src/public/leadgen/look/roles/slide_control");
      const instance = await (await import("playwright")).chromium.launch();
      try {
        const page = await instance.newPage({ viewport: { width, height: 844 } });
        await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
        const h = await setup();
        const keys = ["size.width", "place.bleed", "text.scale"];
        const result = await checkLoad({ page, role, exact: { keys, suffix: "", inactive: false },
          async draw(look) {
            const record = look ? await saveLook(h, role.id, look) : h.record;
            if (typeof record === "string") throw new Error(record);
            return drawPlace(h, place, record, role.id);
          },
        });
        expect(result.elements).toBeGreaterThan(0);
        for (const key of keys) {
          const seen = result.results.get(key);
          expect.soft(seen?.ok, key + " " + seen?.message).toBe(true);
        }
      } finally { await instance.close(); await teardown(); }
    }, 300000);
  }

  browser("HO-157 Walk emoji choice boxes on eight screens at " + width, () => together(async both => {
    const { next } = await import("./helpers/dyn-look-editor-page");
    const sections = JSON.parse(readFileSync(new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
    for (const id of [72, 73, 74, 77, 81, 83, 84, 93]) {
      const row = sections.find((s: any) => s.id === id);
      const part = JSON.parse(row.content_json).components.find((n: any) => n.type === "IconCardAnswerGrid");
      await both.stored([part, next()]);
      for (const where of drawings) {
        const seen = await both.measure(where, width, qid => {
          const d = (globalThis as any).document;
          const boxes = Array.from<any>(d.querySelectorAll('[data-question-id="' + qid + '"] button[data-lg-choice]'))
            .map(button => {
              const icon = button.querySelector(".lg-l2-media,.lg-card-icon"), b = button.getBoundingClientRect(), r = icon?.getBoundingClientRect();
              if (!r?.width) return null;
              return [icon.textContent.trim(), Math.round(r.width), Math.round(r.height),
                r.left >= b.left && r.right <= b.right && r.top >= b.top && r.bottom <= b.bottom];
            });
          return boxes.length && boxes.every(Boolean) ? boxes : null;
        }, part.question_id);
        expect.soft(seen, row.section_name + " " + where).toEqual(part.choices.map((c: any) => [c.icon, 32, 32, true]));
      }
    }
  }), 480000);

  browser("order 80 two adjacent card grids keep the saved spacing at " + width, () => together(async both => {
    const { next } = await import("./helpers/dyn-look-editor-page");
    const grid = (id: string) => ({ type: "ImageCardAnswerGrid", question_id: id, internal_field: id,
      answer_type: "enum", choices: ["City", "Country"].map(label => ({ label, analytics_id: label, value: label,
        imageMediaId: "a.png", image_alt: label })), props: { columns: 2, dyn: { answer_style: { subtitles: false } } } });
    for (const gap of [12, 26]) {
      await both.stored([grid("first"), { ...grid("second"), look: { answer_list: { "place.above": gap } } }, next()]);
      for (const where of drawings) {
        const pixels = await both.measure(where, width, () => {
          const d = (globalThis as any).document;
          const grids = d.querySelectorAll('.lg-card-grid[data-component-type="ImageCardAnswerGrid"]');
          if (grids.length !== 2 || !grids[1].offsetHeight) return null;
          return grids[1].getBoundingClientRect().top - grids[0].getBoundingClientRect().bottom;
        }, null);
        expect.soft(Math.abs(pixels - gap), where + " measured " + pixels).toBeLessThanOrEqual(1);
      }
    }
  }), 180000);

  browser("order 84 country and phone outer border and square join at " + width, () => together(async both => {
    const { next } = await import("./helpers/dyn-look-editor-page");
    for (const corner of [8, 22]) {
      await both.stored([{ type: "PhoneInputQuestion", question_id: "tel", internal_field: "phone", answer_type: "string",
        props: { label: "Phone", dyn: { phone_country: { country: { picker: "flag_and_code", starts_in: "united_states",
          countries_offered: [{ iso: "IL", pattern: "il" }, { iso: "US", pattern: "nanp" }] } } } },
        look: { input: { "box.corners.all": corner, "box.border.width": 3, "box.border.style": "solid", "box.border.colour": "#123456" } } }, next()]);
      for (const where of drawings) {
        const edges = await both.measure(where, width, () => {
          const w = globalThis as any, box = w.document.querySelector(".l1-phone-country");
          const parts = [box?.querySelector("select"), box?.querySelector("input")];
          if (!parts.every(n => n?.offsetWidth)) return null;
          return { gap: parts[1].getBoundingClientRect().left - parts[0].getBoundingClientRect().right,
            sides: parts.map((node, i) => {
              const c = w.getComputedStyle(node), edge = i ? "Right" : "Left";
              return [c["border" + edge + "Width"], c["border" + edge + "Color"], c["border" + edge + "Style"],
                c.borderTopLeftRadius, c.borderTopRightRadius, c.borderBottomLeftRadius, c.borderBottomRightRadius];
            }) };
        }, null);
        const border = ["3px", "rgb(18, 52, 86)", "solid"], r = corner + "px";
        expect.soft(edges, where).toEqual({ gap: 0, sides: [[...border, r, "0px", r, "0px"], [...border, "0px", r, "0px", r]] });
      }
    }
  }), 180000);
}

for (const width of [375, ...widths] as const) {
  browser("R5-47 oversized plain ImageBlock fits its container at " + width, () => together(async both => {
    const { next } = await import("./helpers/dyn-look-editor-page");
    const { png } = await import("./helpers/media-browser");
    await both.page.route(/wide\.png/, route => route.fulfill({ contentType: "image/png", body: png(2400, 480) }));
    await both.show([{ type: "ImageBlock", question_id: "wide", props: { source: "media", logoMediaId: "wide.png", alt: "Wide hills" } }, next()]);
    const overflow = await both.measure("page", width as 390 | 1280, () => {
      const w = globalThis as any, d = w.document, img = d.querySelector('img[alt="Wide hills"]');
      if (!img?.naturalWidth || !img.offsetWidth) return null;
      const r = img.getBoundingClientRect(), parent = img.parentElement.getBoundingClientRect();
      return { natural: img.naturalWidth, over: Math.max(parent.left - r.left, r.right - parent.right, d.documentElement.scrollWidth - w.innerWidth) };
    }, null);
    expect(overflow.natural).toBe(2400);
    expect(overflow.over).toBeLessThanOrEqual(1);
  }), 90000);
}

for (const width of widths) {
  browser("R6A-18 arm B is the first painted choice through delayed assignment at " + width, async () => {
    const { openStage, words, next } = await import("./helpers/t39-stage");
    const s = await openStage({ seedOffers: false, runtimeAssets: true, ordinaryBrowser: true });
    let release!: () => void;
    const delayed = new Promise<void>(resolve => { release = resolve; });
    try {
      // Give each real section a distinctive text colour so the filmstrip
      // can catch a one-frame flash independently of the DOM samples.
      const arm = (label: string, index: number, colour: string) => ({ ...words(label, index),
        look: { body_text: { "text.colour": colour, "text.size": 32, "text.weight": 700 } } });
      const a = await s.section("First variant", [arm("Only arm A", 1, "#FE00CD"), next()]);
      const b = await s.section("Second variant", [arm("Only arm B", 2, "#00AD31"), next(2)]);
      const end = await s.section("End", [words("Done", 3), next(3)]);
      const q = await s.funnel("Arrival", a, [end]);
      await s.send("PUT", "/quotes/" + q.id + "/shared-page", { slots: [{ kind: "ab", allocations: [
        { section_id: a, bp: 0 }, { section_id: b, bp: 10000 },
      ] }] });
      s.link("one", q.id, "arrival");
      const p = await s.open(width, 844);
      await p.route("**/lg/attempt?*", async route => { await delayed; await route.fallback(); });
      await p.addInitScript(() => {
        const w = globalThis as any, frames: string[][] = w.paints = [];
        function sample() {
          const rows = Array.from<any>(w.document.querySelectorAll("[data-lg-section]"));
          if (rows.length) frames.push(rows.filter(el => el.getClientRects().length &&
            el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })).map(el => el.getAttribute("data-lg-section-id")));
          if (frames.length < 600) w.requestAnimationFrame(sample);
        }
        w.requestAnimationFrame(sample);
      });
      const film: string[] = [];
      const capture = await p.context().newCDPSession(p);
      capture.on("Page.screencastFrame", ({ data, sessionId }) => {
        film.push(data);
        void capture.send("Page.screencastFrameAck", { sessionId });
      });
      await capture.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
      const answer = p.waitForResponse(r => r.url().includes("/lg/attempt?"));
      await p.goto("https://one.test/lg/arrival", { waitUntil: "commit" });
      await p.waitForFunction(() => (globalThis as any).paints.length >= 12);
      release();
      expect((await (await answer).json()).page_plan[0].section_public_id).toBe(b);
      await p.locator('[data-lg-section-id="' + b + '"]').waitFor();
      await p.waitForFunction(() => (globalThis as any).paints.filter((ids: string[]) => ids.length).length >= 8);
      await capture.send("Page.stopScreencast");
      await capture.detach();
      const visibleArms = await p.evaluate(async shots => {
        const w = globalThis as any, ctx = w.document.createElement("canvas").getContext("2d", { willReadFrequently: true });
        const seen: string[] = [];
        for (const shot of shots) {
          const bytes = Uint8Array.from(w.atob(shot) as string, c => c.charCodeAt(0));
          const image = await w.createImageBitmap(new w.Blob([bytes], { type: "image/png" }));
          ctx.canvas.width = image.width;
          ctx.canvas.height = image.height;
          ctx.drawImage(image, 0, 0);
          const pixels = ctx.getImageData(0, 0, image.width, image.height).data;
          image.close();
          let a = 0, b = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            const r = pixels[i], g = pixels[i + 1], blue = pixels[i + 2];
            if (r >= 249 && g <= 5 && Math.abs(blue - 205) <= 5) a++;
            if (r <= 5 && Math.abs(g - 173) <= 5 && Math.abs(blue - 49) <= 5) b++;
          }
          if (a >= 10) seen.push("A");
          if (b >= 10) seen.push("B");
        }
        return seen;
      }, film);
      expect([...new Set(visibleArms)]).toEqual(["B"]);
      const painted: string[][] = await p.evaluate(() => (globalThis as any).paints);
      expect(painted.slice(0, 12).flat()).toEqual([]);
      expect([...new Set(painted.flat())]).toEqual([b]);
    } finally { release(); await s.close(); }
  }, 120000);

  browser("OM-20 a UK buyer returns from the bank with both countries restored at " + width, async () => {
    const dbs = await import("./helpers/x06-a2-sqlite");
    const { openShop, closeBrowsers, GO, PLAN, THANKS, BUYERS } = await import("./helpers/t17-new-browser");
    const created = vi.spyOn(dbs, "createDb");
    const shop = await openShop({ way: "bank check", who: "email only", width });
    try {
      const db = created.mock.results[0]!.value;
      const row = db.prepare("SELECT id,content_json FROM leadgen_sections WHERE section_name='Welcome'").get();
      const content = JSON.parse(row.content_json);
      const uk = ["visitor_country", "price_country"].map(key => ({ var: "ready:" + key, value: "GB" }));
      content.components.splice(1, 0, { type: "ButtonAnswerGroup", question_id: "region", question_key: "region",
        internal_field: "region", answer_type: "enum", required: true,
        choices: ["UK", "USA"].map(label => ({ value: label, label, analytics_id: label })),
        props: { label: "Your country", dyn: { answer_sets: { UK: uk } } } });
      db.prepare("UPDATE leadgen_sections SET content_json=? WHERE id=?").run(JSON.stringify(content), row.id);
      const { page } = await shop.browser();
      await page.goto(shop.address);
      await page.getByText("UK", { exact: true }).first().click();
      await page.locator("input[type=email]:visible").first().fill(BUYERS[0]!.email);
      const country = () => page.evaluate(() => {
        const w = globalThis as any;
        return ["visitor_country", "price_country"].map(k => w.__LG_DYN_READY__?.["ready:" + k]);
      });
      await expect.poll(country).toEqual(["GB", "GB"]);
      await page.getByRole("button", { name: GO }).click();
      await page.getByText(PLAN, { exact: true }).filter({ visible: true }).first().click();
      await page.getByRole("button", { name: /\bpay\b/i }).filter({ visible: true }).first().click();
      await page.waitForURL(/bank\.example\.com/);
      const payment = new URL(page.url()).searchParams.get("id")!;
      await page.goto(shop.side.decide(payment, true));
      await page.getByText(THANKS).waitFor();
      await expect.poll(country).toEqual(["GB", "GB"]);
      expect(shop.side.charges).toHaveLength(1);
    } finally { created.mockRestore(); await shop.close(); await closeBrowsers(); }
  }, 180000);

  browser("R8-174 activity, Checks, Analytics and two timer destinations at " + width, async () => {
    const { startShop, closeBrowser, EDITOR, EARLY, FOUR_PLAN, plansOnly, go, text, emailQuestion } = await import("./helpers/dyn-t74-shop");
    const { timerActions } = await import("./helpers/shop-panel");
    const shop = await startShop();
    try {
      const q = await shop.quote("North"), offer = await shop.offer("Club", [FOUR_PLAN], [EARLY]);
      const welcome = await shop.screen("Address", [emailQuestion, go("welcome_next")]);
      const clock = await shop.screen("Clock", [text("sale_words", "Sale"), go("sale_next")]);
      const pay = await shop.screen("Plans", [text("pick", "Choose"), go("buy")]);
      const popup = await shop.screen("Snow", [text("over", "Sale ended"), go("close", "Close", { do: "popup_close" })], { display_mode: "popup" });
      await shop.lay(q, welcome, [clock, pay]);
      await shop.timers(q, [{ id: "t1", label: "Sale", start: clock.ref, seconds: 600 }]);
      await shop.popupRules(q, [{ id: "ended", popup: popup.ref, trigger: { kind: "timer_end", timer: "timer:t1" }, where: [], once: true }]);
      await shop.send("PATCH", "/sections/" + pay.id, { content_json: { components: [
        { type: "Checkout", question_id: "checkout", props: { mode: "buy", source: { offer: offer.id },
          show: plansOnly, plans_look: "theme", price_shown: "total", timed_list: { list: shop.listKey(offer, "Early"), timer: "t1" } } }, go("buy")] } });
      await shop.send("PATCH", "/sections/" + clock.id, { content_json: { components: [
        { type: "Timer", question_id: "clock", props: { timer_id: "t1" } }, go("sale_next")] } });
      shop.live(q);
      const db = shop.db;
      db.prepare("INSERT INTO leadgen_offers(public_id,offer_name,activity,vertical,conversion_tracking_method,offer_type) VALUES ('lgo_only','North','from_offer','life','s2s_postback','cpl')").run();
      const other = await shop.screen("Unplaced", [text("extra", "Other"), go("extra_next")]);
      db.prepare("UPDATE leadgen_sections SET activity='from_section' WHERE id=?").run(other.id);
      db.prepare("UPDATE leadgen_funnels SET theme_json=json_set(coalesce(theme_json,'{}'),'$.palette.text_primary','#FFFFFF','$.palette.page_background','#FFFFFF') WHERE public_id=?").run(q.funnel);
      const op = await shop.editor(width), p = op.page;
      const edit = EDITOR + "/admin/leadgen/quotes/" + q.ref + "/edit?funnel=" + q.funnel;
      await p.goto(edit);
      await p.locator("[data-quote-activity]").first().click();
      await expect.poll(() => p.locator("#lg-quote-activity-select option").evaluateAll((els: any[]) => els.map(o => o.value)))
        .toEqual(expect.arrayContaining(["from_offer", "from_section"]));
      await p.goto(edit + "#tab=activation");
      await p.locator("[data-site-analytics]").first().waitFor({ state: "attached" });
      expect(await p.locator("[data-site-analytics]").count()).toBe(1);
      expect(await p.locator('input[placeholder*="G-"],input[data-site-analytics],input[name*=ga4]').count()).toBe(1);
      await op.open(clock.ref, q.ref);
      await p.locator("[data-studio-validation-chip]").first().click();
      const checks = p.locator("[data-studio-check-panel]");
      await checks.locator("[data-check-again]").click();
      await checks.locator('[data-level=warning]').filter({ hasText: /Text on the page background is hard to read/i }).first().waitFor();
      expect(await p.getByText(/check (on|when) sav/i).count()).toBe(0);
      for (const [label, path, chosen] of [["Club", /l8\/offers\/.*#l8-pricelists=/, "Early"], ["Snow", /popup=.*#tab=dyn-popups/, "Snow"]] as const) {
        await op.open(clock.ref, q.ref);
        await op.layer(/Timer/);
        await op.tab("Content");
        await op.unfold(/^\s*After\s*$/);
        const uses = timerActions(p);
        expect(await uses.locator("input,textarea,select").count()).toBe(0);
        const [tab] = await Promise.all([p.context().waitForEvent("page", { timeout: 4000 }).catch(() => null),
          uses.getByRole("link").filter({ hasText: label }).first().click()]);
        const target = tab ?? p;
        await target.waitForURL(path);
        await expect.poll(() => target.evaluate(() => {
          const d = (globalThis as any).document;
          return Array.from<any>(d.querySelectorAll("input, select")).filter(e => e.checkVisibility())
            .map(e => e.selectedOptions?.[0]?.text ?? e.value);
        })).toContain(chosen);
        await tab?.close();
      }
    } finally { await shop.close(); await closeBrowser(); }
  }, 240000);
}

for (const width of widths) browser("R6A-05 no ruled Visual or Stack before the engine decides at " + width, async () => {
  const { openStage, words, next } = await import("./helpers/t39-stage");
  const { defaultVisualProps } = await import("../src/public/leadgen/dynamic/l6/visual-model");
  const s = await openStage({ seedOffers: false, runtimeAssets: true, ordinaryBrowser: true });
  let release!: () => void;
  const paused = new Promise<void>(resolve => { release = resolve; });
  try {
    const conditional = { when: "country_f", op: "eq", value: "es" };
    const screen = await s.section("Country", [
      { type: "ButtonAnswerGroup", question_id: "q_country", question_key: "country", internal_field: "country_f",
        answer_type: "enum", required: false, props: { label: "Country" },
        choices: [{ label: "France", value: "fr", analytics_id: "fr" }, { label: "Spain", value: "es", analytics_id: "es" }] },
      { type: "Visual", question_id: "bars", conditional, props: defaultVisualProps("bars") },
      { type: "Stack", question_id: "offers", conditional, props: {}, children: [words("Spanish offer")] }, next(),
    ]);
    const end = await s.section("End", [words("Done", 2), next(2)]);
    const q = await s.funnel("Country", screen, [end]);
    s.db.prepare("UPDATE leadgen_funnels SET theme_json=? WHERE public_id=?")
      .run(JSON.stringify({ dyn: { motion: { enter: "fade" } } }), q.funnel);
    s.link("one", q.id, "country");
    const p = await s.open(width, 844);
    await p.route(/engine\.[^/]+\.js/, async route => { await paused; await route.fallback(); });
    await p.addInitScript(() => {
      const w = globalThis as any, frames = w.beforeDecision = [] as boolean[][];
      const sample = () => {
        const d = w.document;
        if (d.querySelector('#lg-funnel-root[data-lg-ready="1"]')) return;
        const nodes = [d.querySelector(".lg-dyn-visual"), d.querySelector(".lg-stack")];
        if (nodes.every(Boolean)) frames.push(nodes.map(n => !!n.getClientRects().length &&
          n.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })));
        w.requestAnimationFrame(sample);
      };
      sample();
    });
    await p.goto("https://one.test/lg/country", { waitUntil: "commit" });
    await p.waitForFunction(() => (globalThis as any).beforeDecision.length >= 8);
    release();
    await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor();
    const frames: boolean[][] = await p.evaluate(() => (globalThis as any).beforeDecision);
    expect(frames.flat().some(Boolean)).toBe(false);
    await p.getByText("Spain", { exact: true }).first().click();
    await p.locator(".lg-dyn-visual").first().waitFor();
    await p.getByText("Spanish offer").first().waitFor();
  } finally { release(); await s.close(); }
}, 120000);
