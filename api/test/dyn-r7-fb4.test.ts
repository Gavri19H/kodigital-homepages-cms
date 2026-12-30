import { studioControl } from "./helpers/part-style";
import { plant, savedPart } from "./helpers/t118-repair";
import { picture } from "./helpers/cms-design";
import { existsSync, readFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { chromium, type Browser, type Page } from "playwright";
import { browserArgs } from "./helpers/browser-args";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { loadProductOffer } from "../src/public/leadgen/dynamic/l8/store";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { todayRenderer } from "./helpers/dyn-look-base";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

// Run the whole served editor (including the palette disclosure and cached widgets).
// Every browser request stays local, using the redacted CMS fixture and the actual routes.
describe.skipIf(!existsSync(chromium.executablePath()))("FB4 hand build in Chromium", () => {
  let db: SqliteDb & Pick<DatabaseSync, "exec">;
  let bindings: ReturnType<typeof env>;
  const errors: string[] = [];
  const { kv, store } = makeKvStub();
  const writes: string[] = [];
  const replies = new Map<string, Buffer>();
  let browser: Browser, page: Page;
  function id(table: "sections" | "quotes" | "dyn_product_offers", n: number) {
    const row = db.prepare("SELECT public_id FROM leadgen_" + table + " WHERE id=?").get(n) as { public_id: string };
    return row.public_id;
  }
  beforeEach(() => {
    db = createDb() as typeof db;
    db.exec(snapshotToSql(PROD_CONFIG_DIR));
    store.clear();
    store.set("lg-funnel-themes", readFileSync(PROD_CONFIG_DIR + "/kv/lg-funnel-themes.json", "utf8"));
    bindings = { ...env(db), CACHE: kv };
    writes.length = 0;
    replies.clear();
  });
  beforeAll(async () => {
    // A live theme save evicts per-site cache prefixes. Keep the theme record outside those sweeps.
    kv.list = async ({ prefix } = {}) => ({
      keys: [...store.keys()].filter(name => name.startsWith(prefix ?? "")).map(name => ({ name })),
      list_complete: true, cacheStatus: null,
    });
    browser = await chromium.launch({ args: browserArgs });
    page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
    // Save still loads the page again; on a busy machine that alone took 5.0 s (measured 12-29).
    page.setDefaultTimeout(20000);
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url());
      if (url.origin === "https://studio.test" && url.pathname.startsWith("/lg/runtime/lgfonts/")) {
        const { ctx, promises } = ctxCapture();
        const reply = await leadgenPublicRouter.request(req.url(), undefined, { ...bindings, EDGE_INNER: "1" }, ctx);
        await Promise.all(promises);
        return route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body: Buffer.from(await reply.arrayBuffer()) });
      }
      if (url.origin !== "https://studio.test" || !url.pathname.includes("/admin/leadgen/")) return route.abort();
      if (["PATCH", "PUT", "DELETE"].includes(req.method())) writes.push(url.pathname);
      const background: Promise<unknown>[] = [];
      const response = await admin.request(url.pathname + url.search, {
        method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
      }, bindings, {
        waitUntil: promise => { background.push(promise); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
      });
      await Promise.all(background);
      // Keep the exact PATCH reply for comparison. Chromium can discard
      // response bodies as soon as the success navigation starts.
      const body = Buffer.from(await response.arrayBuffer());
      if (req.method() === "PATCH") replies.set(url.pathname, body);
      await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body });
    });
  });
  afterEach(async () => {
    await page.goto("about:blank");
    db.close();
    expect(errors.splice(0)).toEqual([]);
  });
  afterAll(async () => { await browser?.close(); });
  function stored(section: number): LeadgenComponentNode[] {
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE id=?").get(section) as { content_json: string };
    return JSON.parse(row.content_json).components;
  }
  const row = (index: number, child?: number) => {
    const path = `components[${index}]` + (child === undefined ? "" : `.children[${child}]`);
    return page.locator(`[data-outline-path="${path}"]:visible`).first();
  };
  const tile = (part: string) => page.locator('[data-part-group] [data-part-id="part-' + part + '"]');
  // Design: approved prototype #v-studio, Layers (tools/p10/checklists/D-02-layers.json): the rail's tabs are Layers | Add; the Add tab holds
  // the part picker that stood behind "+ Add part". Undo stands in the top bar's ⋯ (D-01-topbar.json; PLAN-P07 WI-05, WI-01).
  const rail = (name: "Layers" | "Add") => page.locator(".studio-cell-library").getByText(name, { exact: true }).first().click({ timeout: 3000 });
  const undo = async () => {
    await page.locator("[data-studio-topbar]").getByText("⋯", { exact: true }).click({ timeout: 3000 });
    await page.locator("[data-studio-topbar]").getByRole("button", { name: "Undo", exact: true }).click({ timeout: 3000 });
  };
  const control = (key: string) => page.locator('[data-insp-control="' + key + '"]');
  const tab = (name: string) => page.locator('[data-insp-tab-btn="' + name + '"]:visible').first().click();
  async function open(n: number) {
    await page.goto("https://studio.test/admin/leadgen/sections/" + id("sections", n) + "/edit?quote_id=" + id("quotes", 16));
    await row(0).waitFor();
    expect(writes).toEqual([]);
    expect(await page.locator("#lg-section-save").isDisabled()).toBe(true);
  }
  async function save() {
    await page.locator("#lg-section-save").click();
    const [result] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "PATCH"), page.waitForEvent("load"),
      page.locator("[data-insp-save-all]").click(),
    ]);
    expect(result.status()).toBe(200);
    expect(writes).toHaveLength(1);
    expect(await page.locator("#lg-section-save").isDisabled()).toBe(true);
  }

  // The snapshot predates WF 05 goals and WF 17. Keep quote 17's live placements
  // and overlay the later parts in memory, with their stored props.dyn groups.
  async function walkFitStyle(section: number, part: object) {
    const components = [...stored(123).slice(0, 2), part, stored(127).at(-1)];
    db.prepare("UPDATE leadgen_sections SET content_json=?, continue_mode='button' WHERE id=?")
      .run(JSON.stringify({ components }), section);
    const path = "/admin/leadgen/sections/" + id("sections", section);
    await page.goto("https://studio.test" + path + "/edit?inspector=2&quote_id=17");
    const select = async () => {
      await row(2).locator("[data-outline-row]").first().click();
      await tab("Style");
      expect(await page.locator("#lg-section-save").isDisabled()).toBe(true);
    };
    await select();
    const before = stored(section);
    expect(writes).toEqual([]);
    return async () => {
      await page.locator("#lg-section-save").click();
      const confirm = page.locator("[data-insp-save-all]");
      await confirm.waitFor();
      expect(await page.locator("[data-insp-live-text]").innerText()).toBe("Used in 1 live funnel");
      expect.soft(await confirm.innerText()).toBe("Save for all");
      expect.soft(await page.locator("dialog.studio-confirm[open]").innerText()).toContain("Save for every funnel?");
      expect.soft((await page.locator("body").innerText()).slice(0, 600)).toContain("Unsaved changes");
      expect(writes).toEqual([]);
      expect(stored(section)).toEqual(before);
      const [result] = await Promise.all([
        page.waitForResponse(r => r.request().method() === "PATCH"), page.waitForEvent("load"), confirm.click(),
      ]);
      expect(result.status()).toBe(200);
      expect(writes).toEqual(["/api" + path]);
      await select();
      expect(stored(section).at(-1)).toEqual(before.at(-1));
      return stored(section)[2]!;
    };
  }

  // Use the whole section catalogue, not only fixed slots. The snapshot also
  // has pop-ups and screens which are not in the default variant.
  describe("1280px", () => {
    const groups = Array.from({ length: 8 }, (_, i) => i + 1);
    async function showWhenFits(group: number) {
      const button = page.locator('.studio-cell-inspector [data-insp-tab-btn="Show when"]:visible');
      await button.waitFor();
      await page.evaluate("document.fonts.ready.then(() => new Promise(resolve => requestAnimationFrame(resolve)))");
      const read = () => button.evaluate((el: any) => {
        const doc = el.ownerDocument, win = doc.defaultView, style = win.getComputedStyle(el);
        const issues: string[] = [];
        const inter = (name: string) => name.replace(/["']/g, "").trim() === "Inter";
        if (!inter(style.fontFamily.split(",")[0]) ||
            ![...doc.fonts].some(face => inter(face.family) && face.status === "loaded" && face.weight === style.fontWeight))
          issues.push("Walk needs the CMS Inter face at weight " + style.fontWeight);
        const range = doc.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        if (el.innerText.trim() !== "Show when" || range.getClientRects().length !== 1 || !text.width ||
            [...el.parentElement.querySelectorAll("[data-insp-tab-btn]")].some(tab =>
              Math.abs(tab.getBoundingClientRect().top - el.getBoundingClientRect().top) > 1))
          issues.push("Show when must share one row with the other tabs");
        const y = text.top + text.height / 2;
        if (![text.left + 1, text.right - 1].every(x => el.contains(doc.elementFromPoint(x, y))) ||
            text.right > win.innerWidth || text.bottom > win.innerHeight || text.top < 0)
          issues.push("Show when is clipped or covered " + JSON.stringify(text));
        return issues;
      });
      return plant(page, button, "Phone and computer", "Walk clipped Show when group " + group,
        { css: "max-width:18px;min-width:0;overflow:hidden" }, read);
    }

    function screenGroups() {
      const catalogue = db.prepare("SELECT id FROM leadgen_sections WHERE lower(section_name) LIKE 'walk%' OR lower(section_name) LIKE 'wf%' ORDER BY id")
        .all() as { id: number }[];
      return groups.map((_, i) => catalogue.slice(
        Math.floor(i * catalogue.length / groups.length), Math.floor((i + 1) * catalogue.length / groups.length)));
    }

    it("T118.2 row 4 — the eight groups cover all 66 Walk and WalkFit screens exactly once", () => {
      const ids = screenGroups().flat().map(screen => screen.id);
      expect(ids).toEqual(Array.from({ length: 66 }, (_, i) => 71 + i));
    }, 300_000);

    it.each(groups)("T118.2 row 4 — every Walk and WalkFit screen confirms and stores a text edit, screens group %i", async group => {
      const catalogue = screenGroups()[group - 1]!;
      const failures: unknown[] = [], shapes: unknown[] = [];
      // A stored screen with something to check says so instead: "Saved — with 1 thing worth checking:" (screen 79).
      const saved = page.getByText("Saved.", { exact: true }).or(page.locator("[data-save-problems-summary]", { hasText: /^Saved — with \d+ things? worth checking:$/ }))
        .filter({ visible: true }).first();
      const viewport = page.viewportSize()!;
      await page.setViewportSize({ width: 1280, height: 900 });
      const confirmed = new Set<number>();
      await page.addInitScript(() => { const w = globalThis as any, L: any[] = w.__log = []; let last = "";
      for (const t of ["mousedown", "pointerdown", "keydown", "wheel", "touchstart"]) w.addEventListener(t, (e: any) => L.push([Math.round(w.performance.now()), "EVENT", t, e.target?.tagName]), true);
      const tick = () => { const d = w.document, f = d.querySelector("#lg-studio-canvas-frame"), c = f?.contentDocument, g = c?.getElementById("lg-studio-canvas-render"), pane = f?.closest(".studio-cell-canvas"), e = c?.querySelector(".studio-selected-node[data-question-id]");
        if (pane && !pane.__hooked) { pane.__hooked = 1; const D = Object.getOwnPropertyDescriptor(w.Element.prototype, "scrollTop")!; Object.defineProperty(pane, "scrollTop", { configurable: true, get() { return D.get!.call(pane); }, set(v) { const b = D.get!.call(pane); D.set!.call(pane, v); L.push([Math.round(w.performance.now()), "SET", Math.round(b), "ask", Math.round(v), "got", Math.round(D.get!.call(pane)), "max", pane.scrollHeight - pane.clientHeight]); } }); }
        const hold = g?.studioReopenedPart, r = e?.getBoundingClientRect(); const now = [pane && Math.round(pane.scrollTop), pane && pane.scrollHeight, f?.offsetHeight, r && Math.round(r.top), hold ? (hold.isConnected ? (hold === e ? "hold" : "hold-other") : "hold-gone") : "no-hold", !!g?.studioScheduleNames, c?.readyState, c?.fonts?.status].join(" ");
        if (now !== last) { last = now; L.push([Math.round(w.performance.now()), now]); } w.requestAnimationFrame(tick); }; w.requestAnimationFrame(tick); });
      try {
        for (const { id: n } of catalogue) {
          const path = "/admin/leadgen/sections/" + id("sections", n);
          try {
            await page.goto("https://studio.test" + path + "/edit?quote_id=" + id("quotes", n < 117 ? 16 : 17));
            await page.waitForFunction(`[...document.querySelectorAll("[data-studio-usage]")].some(e=>/used in \\d+ funnel/i.test(e.textContent))`);
            const parts = stored(n);
            const index = parts.findIndex(c => c.type === "TextBlock" && c.props?.text);
            const target = parts[Math.max(index, 0)]!;
            const textControl = index >= 0 ? control("part-text/content/text").or(control("part-trust/content/text"))
              : control(target.type === "Subheadline" ? "part-subheadline/content/subheadline" : "part-headline/content/headline");
            const field = textControl.locator(":is(textarea,input):visible").first();
            await page.locator(`[data-outline-qid="${target.question_id}"] > [data-outline-row]`).first().click();
            if (!await field.isVisible() && await page.locator('[data-insp-tab-btn="Content"]:visible').count()) await tab("Content");
            const words = "Morning walk " + n;
            await field.fill(words);
            await field.press("Tab");
            // Preserve transitory failures across the editor's own reload.
            await page.evaluate(() => {
              const win = globalThis as any;
              win.walkEditingDocument = true;
              win.sessionStorage.removeItem("walkRefusal");
              new win.MutationObserver(() => {
                if (win.document.body?.innerText.includes("Save not confirmed")) win.sessionStorage.walkRefusal = "yes";
              }).observe(win.document.body, { childList: true, subtree: true, characterData: true });
            });
            const response = page.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname === "/api" + path, { timeout: 20_000 })
              .catch(() => null);
            const confirm = page.locator("[data-insp-save-all]");
            await page.locator("#lg-section-save").click();
            if (await Promise.race([confirm.waitFor({ timeout: 20_000 }).then(() => true, () => false), response.then(() => false)])) await confirm.click();
            const reply = await response;
            if (!reply) throw Error("No section PATCH");
            const sent = reply.request().postDataJSON();
            const result = JSON.parse(replies.get("/api" + path)!.toString());
            const diff = (before: any, after: any, key: string) => {
              if (before === after) return;
              if (key === "section.content_json") {
                if (typeof before === "string") before = JSON.parse(before);
                if (typeof after === "string") after = JSON.parse(after);
              }
              if (before && after && typeof before === "object" && typeof after === "object" && Array.isArray(before) === Array.isArray(after)) {
                for (const k of Object.keys(before)) diff(before[k], after[k], key + "." + k);
                if (!Array.isArray(before)) return;
                if (before.length === after.length) return;
              }
              const shape = (v: unknown) => v === "" ? "empty string" : v === null ? "null" : Array.isArray(v) ? "array " + v.length : typeof v;
              shapes.push({ screen: n, key, sent: shape(before), received: shape(after) });
            };
            diff(sent, result, "section");
            if (reply.status() !== 200 || !reply.headers().etag || result.public_id !== id("sections", n))
              throw Error("Bad acknowledgement " + JSON.stringify({ status: reply.status(), etag: !!reply.headers().etag, error: result.error }));
            const record = db.prepare("SELECT headline_text,subheadline_text FROM leadgen_sections WHERE id=?").get(n) as Record<string,string>;
            const value = index >= 0 ? stored(n).find(p => p.question_id === parts[index]?.question_id)?.props?.text : record[parts[0]?.type === "Subheadline" ? "subheadline_text" : "headline_text"];
            // T337 acknowledges in place. The PATCH, stored text and visible status all have to agree.
            await page.waitForFunction(() => {
              const win = globalThis as any, doc = win.document;
              return win.sessionStorage.walkRefusal || (doc.readyState === "complete" &&
                [...doc.querySelectorAll("[data-insp-save-status],[data-save-problems-summary]")].some(el =>
                  el.checkVisibility() && /^Saved(\.| — with \d+ things? worth checking:)$/.test(el.innerText.trim())));
            }, undefined, { timeout: 20_000 });
            const refreshed = await page.evaluate(() => !(globalThis as any).walkEditingDocument);
            const visible = await saved.isVisible();
            const refused = await page.evaluate(() => !!(globalThis as any).sessionStorage.walkRefusal);
            if (!visible || refused || value !== words || (await page.locator("body").innerText()).includes("Save not confirmed"))
              throw Error(JSON.stringify({ refreshed, visible, refused, stored: value === words, expected: words }));
            expect(await page.locator("#lg-section-save").isDisabled()).toBe(true);
            const zz = await savedPart(page, target.question_id, "Walk screen " + n, !confirmed.size); failures.push(...zz);
            { const look = () => page.evaluate(() => { const w = globalThis as any, f = w.document.querySelector("#lg-studio-canvas-frame"), p = f.closest(".studio-cell-canvas"), e = f.contentDocument.querySelector(".studio-selected-node[data-question-id]"), fr = f.getBoundingClientRect(), b = p.getBoundingClientRect(); const top = Math.round(fr.top + e.getBoundingClientRect().top * fr.width / f.offsetWidth - b.top); return { at: Math.round(w.performance.now()), last: w.__log.at(-1)?.[0], st: Math.round(p.scrollTop), sh: p.scrollHeight, top, seen: top >= 0 && top < p.clientHeight }; });
              const now = await look(); await page.waitForTimeout(1000); const later = await look();
              console.log("ZZ " + (zz.length ? "RED" : "ok") + " " + n + " now " + JSON.stringify(now) + " a second later " + JSON.stringify(later)); }
            if (!confirmed.size) {
              failures.push(...await showWhenFits(group));
              const measure = async () => await saved.isVisible() ? [] : ["Words missing Saved. on screen " + n];
              failures.push(...await plant(page, saved, "Words", "Walk missing confirmation group " + group, { text: "Save not confirmed. Try again." }, measure));
              const screen = group === 1 ? "section-layers-walk-saved" : "section-layers-walk-saved-" + group;
              await picture(page, screen);
              try {
                await page.setViewportSize({ width: 390, height: 844 });
                failures.push(...await savedPart(page, target.question_id, "Walk screen " + n + " at 390"));
                await picture(page, screen);
              } finally {
                await page.setViewportSize({ width: 1280, height: 900 });
              }
            }
            confirmed.add(n);
          } catch (error) { failures.push({ screen: n, error: String(error) }); }
        }
      } finally { await page.setViewportSize(viewport); }
      if (shapes.length) console.info("Walk save shape changes " + JSON.stringify(shapes));
      for (const { id: n } of catalogue) if (!confirmed.has(n)) failures.push({ unconfirmed: n });
      expect(failures, JSON.stringify({ failures, shapes })).toEqual([]);
    }, 300_000);
  });

  it("WF 17 keeps the citation above Continue after the confirmed live save and reload", async () => {
    const legal = { type: "LegalNote", question_id: "notice", props: { html: "Citation",
      dyn: { stick: { to: "bottom" }, text_look: { align: "center" } } } };
    const confirm = await walkFitStyle(126, legal);
    const position = studioControl(control("part-legal/style/position"));
    expect(await position.selected()).toEqual(["At the bottom of the screen"]);
    await position.pick("After the parts");
    const saved = await confirm();
    expect(saved.props).toEqual({ html: "Citation", dyn: { text_look: { align: "center" } } });
    expect(await position.selected()).toEqual(["After the parts"]);
  }, 120000);

  async function walkFitGoals(legacy = false) {
    const choices = ["Lose weight", "Get firm and toned", "Relieve stress", "Lower biological age", "Improve heart health"]
      .map(label => { const value = label.toLowerCase().replaceAll(" ", "_"); return { label, value, analytics_id: value }; });
    const items = Object.fromEntries(choices.map(({ label, value }) => [value, { kind: "picture", media: value + ".png", alt: label }]));
    const look = { look: "list_circles", no_border: true, shadow: "none", corner_radius: 12, circle_size: 26,
      ...(legacy && { min_height: 96 }) };
    const dyn = { answer_order: { order: "as_listed" }, answer_motion: { picked: "tick_draws" }, choice_look: look,
      answer_media: { place: "right", size: "xl", bleed: true, items } };
    const confirm = await walkFitStyle(123, {
      type: "MultiChoiceCardGroup", question_id: "goals", internal_field: "goals", answer_type: "array", required: true, choices,
      design_overrides: { ...(!legacy && { size: { height: "large" } }), columns: 1 }, props: { choice_text: { align: "left", emphasis: "strong" }, dyn },
    });
    const style = "part-multi-select/style/";
    const height = page.locator(`[data-look-preset="${style}answer-height"]`);
    const picture = (side: "width" | "height") => control(style + "side-picture-" + side).locator("input");
    return { confirm, dyn, height, picture };
  }

  it("WF 05 keeps circle list picture sizes and minimum height after the confirmed live save and reload", async () => {
    const { confirm, dyn, height, picture } = await walkFitGoals();
    // Picking the pixel unit exposes the empty exact box beside the height presets.
    const dimension = height.locator("[data-look-input]");
    await studioControl(dimension).pick("px");
    const exact = dimension.locator('input[type="number"]');
    const fields = [[exact, "96"], [picture("width"), "100"], [picture("height"), "92"]] as const;
    for (const [field, value] of fields) {
      const box = await studioControl(field).reveal();
      expect(await box.inputValue()).toBe("");
      await box.fill(value);
      await box.press("Tab");
    }
    const saved = await confirm();
    expect(saved.look?.answer_card).toEqual({ "size.height": "96px", "size.min_height": 0 });
    expect(saved.design_overrides?.size?.height).toBeUndefined();
    expect(saved.props?.dyn).toEqual({ ...dyn, choice_look: { ...dyn.choice_look, picture_width: 100, picture_height: 92 } });
    for (const [field, value] of fields) {
      const box = await studioControl(field).reveal();
      expect(await box.inputValue()).toBe(value);
    }
  }, 120000);

  it("WF 05 shows and keeps a stored Walk-fit minimum height through a picture edit and reload", async () => {
    const { confirm, dyn, height, picture } = await walkFitGoals(true);
    const minimum = height.locator('[data-insp-control$="/minimum-answer-height"][data-part-shortcut="original"] input[type="number"]');
    await studioControl(minimum).reveal();
    expect(await minimum.inputValue()).toBe("96");
    await studioControl(picture("width")).fill("100");
    const saved = await confirm();
    expect(saved.props?.dyn).toEqual({ ...dyn, choice_look: { ...dyn.choice_look, min_height: 96, picture_width: 100 } });
    expect(saved.look?.answer_card).toBeUndefined();
    await studioControl(minimum).reveal();
    expect(await minimum.inputValue()).toBe("96");
  }, 120000);

  it.each(["palette", "group"])("shows the live Walk P1 Card confirmation from %s", async source => {
    await open(103);
    await row(7).locator("[data-outline-row]").first().click();
    const before = await page.locator("[data-outline-qid]").count();
    const add = async () => {
      if (source === "palette") {
        await rail("Add");
        await tile("card").click();
      } else {
        await page.locator('[aria-label="Part actions"]').click();
        const group = page.locator("[data-outline-group]");
        if (await group.getAttribute("open") === null) await group.locator("summary").click();
        await page.locator('[data-outline-wrap="CardPanel"]').click();
      }
      const modal = page.locator("[data-part-card-confirm]");
      await page.locator("[data-part-card-confirm][open]").waitFor({ state: "attached" });
      expect(await modal.locator("#lg-add-card-notice").innerText()).toBe("Live in 1 funnel. Visitors see it once you save.");
      expect(await modal.isVisible()).toBe(true);
      expect(await page.locator("[data-outline-qid]").count()).toBe(before);
    };
    await add();
    await page.locator("[data-part-card-cancel]").click();
    expect(await page.locator("#lg-section-save").isDisabled()).toBe(true);
    await add();
    await page.locator("[data-part-card-accept]").click();
    await rail("Layers");
    expect(await page.locator("[data-outline-qid]").count()).toBe(before + 1);
    const index = source === "palette" ? 8 : 7;
    // D-02 draws a row as its name and, in grey, its first words: a new Card is bare, a Card around a part shows that part's words.
    const name = await row(index).locator("[data-outline-row]").first().textContent();
    if (source === "palette") expect(name).toBe("Card"); else expect(name).toMatch(/^Card \S/);
    await save();
    expect(stored(103)[index]?.type).toBe("CardPanel");
  }, 120000);

  it.each(["keyboard", "pointer", "pointer without native drag"])("reorders a Picture with %s", async kind => {
    await open(86);
    const picture = row(1).locator("[data-outline-row]").first();
    const name = await picture.textContent();
    expect(name).toBe("Picture");
    if (kind === "keyboard") await picture.press("Alt+ArrowUp");
    else {
      if (kind === "pointer without native drag") {
        await page.evaluate("document.addEventListener('dragstart', e => e.preventDefault())");
      }
      const grip = row(1).locator("[data-outline-handle]").first();
      await grip.scrollIntoViewIfNeeded();
      const from = (await grip.boundingBox())!, to = (await row(0).boundingBox())!;
      const drag = async () => {
        const x = from.x + from.width / 2, y = from.y + from.height / 2;
        await page.mouse.move(x, y);
        await page.mouse.down();
        await page.mouse.move(x + 3, y - 6, { steps: 3 });
        await page.mouse.move(to.x + 60, to.y + 3, { steps: 10 });
        expect(await row(0).getAttribute("data-outline-drop")).toBe("before");
      };
      if (kind === "pointer without native drag") {
        await drag();
        await page.keyboard.press("Escape");
        await page.mouse.up();
        expect(await row(0).getAttribute("data-outline-drop")).toBeNull();
        expect(await picture.textContent()).toBe(name);
      }
      await drag();
      await page.mouse.up();
    }
    expect(await row(0).locator("[data-outline-row]").first().textContent()).toBe(name);
    await undo();
    expect(await picture.textContent()).toBe(name);
    if (kind === "keyboard") {
      await picture.press("Alt+ArrowUp");
      await page.keyboard.press("Alt+ArrowDown");
      expect(await picture.textContent()).toBe(name);
    }
  }, 120000);

  it("offers alignment on a new Text", async () => {
    await open(86);
    await row(0).locator("[data-outline-row]").first().click();
    await rail("Add");
    await tile("text").click();
    await tab("Style");
    const field = page.locator('[data-look-preset="part-text/style/alignment"] [data-look-control="chips"]');
    const alignment = studioControl(field);
    await alignment.reveal();
    expect(await field.isVisible()).toBe(true);
    expect(await alignment.selected()).toEqual(["Inherit"]);
    await alignment.pick("Centre");
    expect(await alignment.selected()).toEqual(["Centre"]);
    await save();
    // "Each value is stored once" (CONTRACT section 6 rule 2; look/write-through.ts): Save moves the choice to the
    // part's look and empties the old field.
    const text = stored(86)[1]!;
    expect(text).toMatchObject({ type: "TextBlock", look: { body_text: { "text.align": "center" } } });
    expect(text.props?.dyn ?? {}).toEqual({});
    // Reopened after the reload, the panel still shows the choice and nothing waits to be saved.
    await row(1).locator("[data-outline-row]").first().click();
    await tab("Style");
    expect(await alignment.selected()).toEqual(["Centre"]);
    expect(await page.locator("#lg-section-save").isDisabled()).toBe(true);
    // The visitor page of quote 16's funnel, from the saved rows. Its scripts are left out: only the drawing counts.
    const one = (sql: string, ...args: number[]) => db.prepare(sql).get(...args) as Record<string, unknown>;
    const funnel = one("SELECT * FROM leadgen_funnels WHERE quote_id=?", 16);
    const today = await todayRenderer();
    const resolved = await today.resolve(bindings.DB, one("SELECT * FROM leadgen_site_quotes WHERE quote_id=? ORDER BY enabled DESC", 16),
      funnel, one("SELECT * FROM leadgen_funnel_variants WHERE funnel_id=? ORDER BY status='active' DESC, id", Number(funnel.id)));
    const theme = JSON.parse(store.get("lg-funnel-themes")!)[JSON.parse(String(funnel.theme_json)).theme_id];
    await page.setContent(today.page(resolved, theme).replace(/<script\b[\s\S]*?<\/script>/g, ""), { waitUntil: "domcontentloaded" });
    const drawn = page.locator(`[data-question-id="${text.question_id}"]`);
    expect(await drawn.count()).toBe(1);
    expect(await drawn.evaluate(node => (globalThis as any).getComputedStyle(node).textAlign)).toBe("center");
  }, 120000);

  // The Outline settings panel (⋯, Funnel screens, Screen settings, Part): its own Undo and Redo, now that the rail's two buttons are gone.
  it("takes a change back and brings it again from the History row", async () => {
    await open(86);
    const parts = () => page.evaluate(() => (globalThis as any).__LG_INSPECTOR__.studio.state().content.components.map((node: any) => node.question_id) as string[]);
    const press = async (word: "Undo" | "Redo") => {
      const history = control("fn-outline/part/history");
      if (!await history.isVisible()) {
        await rail("Layers");
        const settings = page.locator("[data-outline-settings]");
        if (!await settings.isVisible()) {
          await page.locator("[data-studio-topbar]").getByText("⋯", { exact: true }).click({ timeout: 3000 });
          await page.locator("[data-studio-topbar]").getByRole("button", { name: "Funnel screens", exact: true }).click({ timeout: 3000 });
        }
        await settings.click();
        await tab("Part");
      }
      await history.getByRole("button", { name: word }).click();
      return { said: (await history.locator("[data-fl-note]").allTextContents()).join(" "), parts: await parts() };
    };
    const before = await parts();
    expect(await press("Undo")).toEqual({ said: "Nothing to undo.", parts: before });
    expect(await press("Redo")).toEqual({ said: "Nothing to redo.", parts: before });
    await rail("Add");
    await tile("text").click();
    const after = await parts();
    expect(after).toHaveLength(before.length + 1);
    expect(await press("Undo")).toEqual({ said: "", parts: before });
    expect(await press("Redo")).toEqual({ said: "", parts: after });
    expect(await press("Redo")).toEqual({ said: "Nothing to redo.", parts: after });
    expect(await press("Undo")).toEqual({ said: "", parts: before });
    expect(await press("Undo")).toEqual({ said: "Nothing to undo.", parts: before });
  }, 120000);

  it("lists multi-choice answers for the saved Walk 24 tap order", async () => {
    await open(114);
    await row(4, 1).locator("[data-outline-row]").first().click();
    // It stands in the closed group "After" (WI-37; S0, REQUESTS line 2099).
    const after = page.locator('[data-insp-group="part-card/content/after"]');
    if (await after.getAttribute("open") === null) await after.locator("summary").first().click();
    const group = page.locator('[data-insp-group="part-card/content/settings-for-the-chosen-way"]');
    if (await group.getAttribute("open") === null) await group.locator("summary").first().click();
    const pick = control("part-card/content/settings-for-the-chosen-way/ranked-list-multi-choice-answer")
      .locator('select[aria-label="Ranked list · multi-choice answer"]');
    expect(await pick.isVisible()).toBe(true);
    await pick.getByRole("option", { name: "Stress symptoms" }).waitFor({ state: "attached" });
    expect(await pick.inputValue()).toBe("answer:q_q_mxdxjicx_k7om");
    await group.locator('[data-insp-tap-choice="As built"]').click();
    expect(await pick.isVisible()).toBe(false);
    await group.locator('[data-insp-tap-choice="By the tap order of an answer"]').click();
    expect(await pick.isVisible()).toBe(true);
    expect(await page.locator("#lg-section-save").isDisabled()).toBe(true);
    const [value] = await pick.selectOption({ label: "Physical barriers" });
    await save();
    await row(4, 1).locator("[data-outline-row]").first().click();
    expect(await pick.inputValue()).toBe(value);
  }, 120000);

  it("exposes an own star colour directly on Walk 38", async () => {
    await open(82);
    // The Stars stand in Card > Columns, and D-02 draws Columns closed: open the arrows above the row first.
    const pressStars = async () => {
      const item = page.locator('[data-outline-qid="q_mxehg1qn_6904"]');
      const closed = page.locator("li", { has: item }).locator("> * > [data-outline-toggle], > [data-outline-toggle]").filter({ hasText: "▸" });
      await item.waitFor({ state: "attached" });
      while (await closed.count()) await closed.first().click();
      await item.locator("[data-outline-row]").first().click();
    };
    await pressStars();
    await tab("Style");
    const field = control("part-rating/style/star-colour");
    const mode = studioControl(field.locator('[role="group"]:has([data-p10-mode="custom"])'));
    await mode.pick("Pick a theme colour");
    const hex = field.locator("[data-insp-hex]");
    await studioControl(hex).reveal();
    expect(await hex.isVisible()).toBe(true);
    await hex.fill("#FFCC00");
    expect(await field.locator("[data-p10-rating-colour]").inputValue()).toBe("own_ffcc00");
    await save();
    await pressStars();
    await tab("Style");
    await studioControl(hex).reveal();
    expect(await hex.inputValue()).toBe("#FFCC00");
  }, 120000);

  it("offers both exercise icons on a new icon list", async () => {
    await open(103);
    await rail("Add");
    await tile("iconlist").click();
    const items = control("part-iconlist/content/items");
    for (const [i, name] of ["armchair", "dumbbell"].entries()) {
      if (await items.locator("[data-p05-item]").count() <= i) await items.locator("[data-p05-add-item]").click();
      const item = items.locator("[data-p05-item]").nth(i);
      await item.getByLabel("Title", { exact: true }).fill(name);
      await studioControl(item.locator('select[aria-label="Icon type"]')).select("icon");
      const icons = item.locator('select[aria-label="Icon"]');
      expect(await icons.locator("option").allTextContents()).toContain(name);
      await studioControl(icons).select(name);
    }
    await save();
    const list = stored(103).find(node => node.type === "TextBlock" && toPublicComponent(node).dyn?.icon_list)!;
    expect(toPublicComponent(list)).toMatchObject({ dyn: { icon_list: { items: [
      { title: "armchair", icon: { kind: "icon", svg: expect.stringContaining("<svg") } },
      { title: "dumbbell", icon: { kind: "icon", svg: expect.stringContaining("<svg") } },
      { title: "Sleep tips", icon: { kind: "emoji" } }, { title: "Rewards", icon: { kind: "emoji" } },
    ] } } });
  }, 120000);

  it("saves the theme's sheet defaults and reopens without pending changes", async () => {
    const url = "https://studio.test/admin/leadgen/themes?theme=thm_new-theme-2";
    const sheet = (key: string) => control("theme-popups/pop-up-frame/" + key);
    const saveTheme = page.locator("[data-insp-host-save]");
    const lexend = sheet("sheet-font").locator('[data-insp-option="Lexend"]');
    const times = { "sheet-slides-up": "350", "sheet-slides-down": "280", "backdrop-fade": "200" };
    async function openTheme() {
      await page.goto(url);
      await page.locator('[data-insp-screen="theme-popups"]').click();
      await lexend.waitFor();
      expect(await saveTheme.isDisabled()).toBe(true);
    }
    await openTheme();
    expect(writes).toEqual([]);
    await lexend.click();
    for (const [key, time] of Object.entries(times)) await sheet(key).locator("input").fill(time);
    const [response] = await Promise.all([page.waitForResponse(r => r.request().method() === "PATCH"), saveTheme.click()]);
    expect(response.status()).toBe(200);
    await openTheme();
    expect(await lexend.getAttribute("aria-pressed")).toBe("true");
    for (const [key, time] of Object.entries(times)) expect(await sheet(key).locator("input").inputValue()).toBe(time);
    expect(writes).toHaveLength(1);
  }, 120000);

  it("selects the final predicted value on the product offer", async () => {
    await page.goto("https://studio.test/admin/leadgen/dyn/l8/offers/" + id("dyn_product_offers", 1));
    await tab("Payment");
    const saveOffer = page.locator("[data-insp-host-save]");
    expect(await saveOffer.isDisabled()).toBe(true);
    await page.locator('[data-l8-issue-path="payment_settings"] > details:not([open]) > summary').click();
    const pick = page.locator('[data-dyn-var-target="l8-predicted_value_var"]');
    await pick.click();
    await page.getByPlaceholder("Search values").fill("final_predicted_value");
    await page.getByRole("button", { name: /Final predicted value after add-ons/ }).click();
    expect(await page.locator("#l8-predicted_value_var").inputValue()).toBe("ready:final_predicted_value");
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === "PUT"), saveOffer.click(),
    ]);
    expect(response.status()).toBe(200);
    const offer = await loadProductOffer(bindings.DB, id("dyn_product_offers", 1));
    expect(offer?.payment_settings?.predicted_value_var).toBe("ready:final_predicted_value");
  }, 120000);
});
