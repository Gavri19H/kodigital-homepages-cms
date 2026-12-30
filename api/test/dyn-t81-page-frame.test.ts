import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Locator, Page } from "playwright";
import { API, EDITOR, VISITOR, openKit } from "./helpers/t02-nothing-lost";
import { openPlace } from "./helpers/quote-tabs";
import { reads, readsFirst } from "./helpers/reads-first";

type Kit = Awaited<ReturnType<typeof openKit>>;
const pictures = "https://pictures.example";

async function publish(kit: Kit) {
  const { env, send, database } = kit;
  env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
  // The SQLite shim batches by calling run() on every statement. Return the
  // rows of batched reads as D1 does, including the active auction's buckets.
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql: string) => {
    const statement = prepare(sql);
    if (/^\s*SELECT\b/i.test(sql)) statement.run = statement.all;
    return statement;
  };
  const screen = (name: string) => ({ headline: name, parts: [
    { type: "TextBlock", question_id: name.toLowerCase(), props: { role: "body", text: name } },
    { type: "ContinueButton", question_id: "go_" + name.toLowerCase(), props: { label: "Continue" } },
  ] });
  const q = await kit.quote("Frame", ["Details", "Finish"].map(screen));
  const quote = database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id);
  const welcome = await send("POST", "/sections", {
    section_name: "Welcome", activity: "quote_funnel", vertical: "life", status: "active",
    headline_text: "Welcome", continue_mode: "button", content_json: { components: screen("Welcome").parts },
  });
  const shared = "/quotes/" + q.id + "/shared-page";
  await send((await send("GET", shared)).shared_page ? "PUT" : "POST", shared, { sections: [{ section_id: welcome.id }] });
  await send("PUT", "/quotes/" + q.id + "/default-funnel", { funnel_id: q.funnel });
  await send("PUT", "/funnels/" + q.funnel + "/frame", { frame_config_json: { version: 1, template: "centered" } });

  const oak = await send("POST", "/offers", {
    offer_name: "Oak", provider: "Oak", activity: "quote_funnel", vertical: "life", status: "active",
    conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["main"], cap_enabled: false,
    calls_provider_api: false, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD",
  });
  await send("PATCH", "/offers/" + oak.id, {
    banner_url_template: "https://oak.example/go", static_brand_name: "Oak", static_headline: "Oak",
  });
  const placement = (await send("GET", "/offers/" + oak.id)).placements[0].id;
  const auction = await send("POST", "/auctions", {
    auction_name: "Frame", quote_id: quote.id, auction_type: "static", status: "active",
  });
  await send("PUT", "/auctions/" + auction.id + "/offers", {
    offers: [{ offer_placement_id: placement, static_order: 1, enabled: true }],
  });
  await send("PUT", "/variants/" + q.variant, { auction_id: auction.id });
  await send("POST", "/variants/" + q.variant + "/rules", {
    rule_name: "Oak", rule_type: "redirect_direct_offer", status: "active", priority: 1,
    conditions_json: { groups: [] }, target_offer_id: oak.id, redirect_pct: 100,
    redirect_show_seconds: 10, redirect_display: "banner",
  });
  kit.live(q);
  // Centered has a zero-height header on an unbranded site. Give it the
  // kit's local image so "above the header" is a visible placement.
  database.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('sample', 'site_logo_url', '/media/hero.webp')").run();
  await send("PUT", "/quotes/" + q.id + "/activation/sample", { enabled: true, slug: "frame" });
  return q;
}

// Use the same visible controls for the edit and the independent read on reload.
// Never select or fill a control in the second pass.
// T127: the page's elements have their settings in Layout, one place each. The values asked for are the same as before.
async function pageFrame(page: Page, edit: boolean) {
  await openPlace(page, "templates");
  let panel = page.locator("[data-tplbox-panel]");
  const pick = async (name: string) => {
    await page.locator(`[data-tplbox-pick="${name}"]:visible`).click();
    panel = page.locator(`[data-tplbox-panel="${name}"]:visible`);
    await panel.waitFor();
  };
  const open = () => panel.evaluate(el => { for (const fold of el.querySelectorAll("details")) (fold as any).open = true; });
  /** A box, a list, or a list drawn as a bar: pressed the way a person does, read back by what is shown as chosen. */
  const set = async (box: Locator, value: string) => {
    await open();
    if (await box.evaluate(el => el.matches("select[data-bar]"))) {
      const chip = box.locator(`xpath=following-sibling::*[1]//button[@data-value="${value}"]`);
      if (edit) await chip.click();
      else expect([await chip.isEnabled(), await chip.getAttribute("aria-pressed")], box.toString()).toEqual([true, "true"]);
    } else if (edit) {
      if (await box.evaluate(el => el.tagName === "SELECT")) await box.selectOption(value);
      else { await box.fill(value); await box.blur(); }
    } else {
      await box.waitFor();
      expect(await box.isEditable(), box.toString()).toBe(true);
      expect(await box.inputValue(), box.toString()).toBe(value);
    }
  };
  const key = (path: string) => panel.locator(`[data-frame-key="${path}"]`);
  const chip = async (path: string, value: string) => {
    await open();
    const radio = panel.locator(`input[type=radio][data-frame-key="${path}"][value="${value}"]`);
    if (edit) await radio.locator("xpath=..").click();
    else expect([await radio.isEnabled(), await radio.isChecked()], path).toEqual([true, true]);
  };
  const on = async (box: Locator) => {
    if (edit) await box.check();
    else expect([await box.isEnabled(), await box.isChecked()], box.toString()).toEqual([true, true]);
  };
  const add = async (path: string) => {
    if (edit) { await open(); await panel.locator(`[data-tplbox-add="${path}"]:visible`).click(); }
    await open();
  };

  await pick("background");
  await chip("background.style", "brand_gradient");
  await pick("back");
  await set(key("back.style"), "icon_text");
  await set(key("back.label"), "Earlier");

  await pick("disclosure");
  await on(key("disclosure.enabled"));
  await set(key("disclosure.location"), "top_bar");
  await set(key("disclosure.link_label"), "Terms");
  await set(key("disclosure.text"), "Our terms");

  await pick("brand_logos");
  await on(panel.locator("[data-bl-enabled]"));
  await set(panel.locator("[data-bl-layout]"), "grid");
  await set(panel.locator("[data-bl-slot]"), "below_section");
  for (const [alt, size, index] of [["A", "s", 0], ["B", "l", 1], ["C", "l", 0]] as const) {
    const image = alt === "C", prefix = image ? "img" : "bl";
    if (image) await pick("images");
    await add(image ? "images" : "brand_logos.items");
    const item = (part: string) => panel.locator(`[data-${prefix}-item-${part}]`).nth(index);
    await set(item("url"), pictures + "/" + alt.toLowerCase());
    await set(item("alt"), alt);
    await set(item("size"), size);
    if (image) await set(item("slot"), "above_section");
  }

  await pick("free_text");
  await add("free_text");
  await set(panel.locator("[data-ft-slot]"), "above_section");
  if (edit && !await panel.locator("[data-ft-block-row]").count()) await panel.locator("[data-ft-block-add]:visible").click();
  await set(panel.locator("[data-ft-block-type]").first(), "paragraph");
  await set(panel.locator("[data-ft-block-text]").first(), "North");
  await set(panel.locator("[data-ft-align]"), "right");

  await pick("footer");
  await on(key("footer.enabled"));
  await add("footer.blocks");
  await set(panel.locator("[data-footer-block-type]").last(), "list");
  await set(panel.locator("[data-footer-block-items]").last(), "Oak\nAsh");
  await set(panel.locator("[data-footer-block-liststyle]").last(), "ordered");
  await pick("redirect");
  await chip("redirect.corners", "square");
}

type Quote = Awaited<ReturnType<typeof publish>>;

function stored(kit: Kit, q: Quote) {
  const row = kit.database.prepare(`SELECT f.frame_config_json, f.theme_json, v.frame_overrides_json
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE f.public_id = ? AND v.public_id = ?`).get(q.funnel, q.variant);
  const { looks = {}, ...theme } = JSON.parse(row.theme_json ?? "{}");
  return { looks, other: { theme, frame: JSON.parse(row.frame_config_json ?? "{}"),
    overrides: JSON.parse(row.frame_overrides_json ?? "{}") } };
}

// Count leaves, including indexed items. B and C are two different large
// pictures. Don't assume names for new look keys, or use the editor's merged GET.
function occurrences(root: unknown, choices: string[]) {
  const found: Record<string, string[]> = {};
  function walk(value: unknown, path: string) {
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) walk(child, path ? path + "/" + key : key);
    } else if (typeof value === "string" && choices.includes(value)) (found[value] ??= []).push(path);
  }
  walk(root, "");
  return found;
}

async function save(page: Page, kit: Kit, q: Quote) {
  const button = page.locator("#lg-variant-save");
  const path = API + "/funnels/" + q.funnel + "/frame";
  let waited = false, saves = 0, waiting = false, stayedDisabled = false;
  // Record even a brief re-enable between the retry and the reply.
  const watch = await button.evaluateHandle((el: any) => {
    let seenDisabled = false, enabledAgain = false;
    const observer = new el.ownerDocument.defaultView.MutationObserver((changes: { oldValue: string | null }[]) => {
      for (const change of changes) {
        if (seenDisabled && change.oldValue === null) enabledAgain = true;
        seenDisabled = true;
      }
      if (!el.disabled) enabledAgain = true;
    });
    observer.observe(el, { attributes: true, attributeFilter: ["disabled"], attributeOldValue: true });
    return () => { observer.disconnect(); return el.disabled && !enabledAgain; };
  });
  await page.route(url => url.pathname === path, async route => {
    const r = route.request();
    if (r.method() !== "PUT") return route.fallback();
    // One Save sends the older panel's state first, then the choices: the retry may not send the choices again.
    const first = !waited;
    waited = true;
    if (r.postData()?.includes("brand_gradient")) saves++;
    const response = await kit.ask(path, { method: "PUT", headers: await r.allHeaders(), body: r.postData() });
    const body = Buffer.from(await response.arrayBuffer());
    if (first) {
      waiting = true;
      await page.waitForTimeout(3000);
      stayedDisabled = await watch.evaluate(stop => stop());
      waiting = false;
    }
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body });
  });
  const [request] = await Promise.all([
    page.waitForRequest(r => new URL(r.url()).pathname === path && r.method() === "PUT"),
    button.click(),
  ]);
  // This runs in beforeAll, where expect.poll isn't allowed.
  for (let i = 0; i < 100 && !waiting; i++) await page.waitForTimeout(50);
  const disabled = await button.isDisabled();
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  if (!box) throw new Error("Funnel Save disappeared");
  // A locator.click() would wait until the button was enabled again.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const retried = waiting && await button.isDisabled();
  const response = await request.response();
  await watch.dispose();
  if (!response?.ok()) throw new Error("Save failed: " + await response?.text());
  await page.locator("#lg-variant-save:enabled").waitFor();
  return { saves, locked: disabled && retried && stayedDisabled, ...stored(kit, q) };
}

async function screen(page: Page, name: string) {
  const line = page.locator(`[data-question-id="${name.toLowerCase()}"]:visible`, { hasText: name });
  await line.waitFor();
  // Let the frame settle after a screen change before comparing positions.
  await page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
}

async function details(page: Page) {
  await screen(page, "Details");
  // The strip is lazy. Bring it within reach before judging image sizes.
  const strip = page.locator(".lg-frame-brand-logos:visible");
  if (await strip.count()) await strip.first().scrollIntoViewIfNeeded();
  await page.waitForFunction(`[...document.querySelectorAll('.lg-frame-brand-logos img, .lg-frame-image img')]
    .every(img => img.complete)`, undefined, { timeout: 3000 });
  return page.locator("#lg-funnel-root").evaluate((root: any) => {
    const win = root.ownerDocument.defaultView;
    const css = (el: any) => win.getComputedStyle(el);
    const rect = (el: any) => el.getBoundingClientRect();
    const visible = (el: any) => el && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      && rect(el).width > 0 && rect(el).height > 0;
    const all = (selector: string): any[] => [...root.querySelectorAll(selector)].filter(visible);
    const one = (selector: string) => all(selector)[0];
    const slot = one(".lg-frame-slot");
    const above = (el: any) => !!slot && !!el && rect(el).bottom <= rect(slot).top + 1;
    const bg = one(".lg-frame-background");
    const gradient = bg && css(bg).backgroundImage;
    const brand = (name: string) => {
      const hex = css(bg).getPropertyValue("--lg-dyn-role-brand_" + name).trim();
      return /^#[0-9a-f]{6}$/i.test(hex) ? "rgb(" + hex.slice(1).match(/../g).map((v: string) => parseInt(v, 16)).join(", ") + ")" : hex;
    };
    const logos = all(".lg-frame-brand-logos img");
    const grid = one(".lg-frame-brand-logos .lg-logo-strip");
    const loaded = (img: any) => img.naturalWidth === 300 && img.naturalHeight === 300
      && img.src === "https://pictures.example/" + img.alt.toLowerCase();
    const text = one(".lg-frame-freetext p");
    const image = one('.lg-frame-image img[alt="C"]');
    const list = one(".lg-frame-footer :is(ol,ul)");
    const items = list ? [...list.children].filter(visible) : [];
    const terms = one(".lg-disclosure");
    const header = one(".lg-frame-header");
    return {
      gradient: !!bg && rect(bg).width >= root.ownerDocument.documentElement.clientWidth
        && rect(bg).height >= root.ownerDocument.documentElement.clientHeight
        && gradient.startsWith("linear-gradient(") && ["primary", "secondary"].every(k => brand(k) && gradient.includes(brand(k))),
      terms: terms?.innerText.trim(),
      aboveHeader: !!terms && !!header && rect(terms).bottom <= rect(header).top + 1,
      logos: {
        below: !!slot && logos.every(img => rect(img).top >= rect(slot).bottom - 1),
        grid: !!grid && css(grid).display === "grid" && logos.length === 2 && rect(logos[0]).right <= rect(logos[1]).left,
        images: logos.map(img => [img.alt, loaded(img) ? css(img).maxHeight : "missing"]),
      },
      text: text && { words: text.innerText.trim(), above: above(text), alignment: css(text).textAlign },
      image: image && loaded(image) && { above: above(image), width: rect(image).width, height: rect(image).height },
      footer: {
        numbered: list?.tagName === "OL" && list.start === 1 && !list.reversed &&
          items.every(li => !li.hasAttribute("value") && css(li).display === "list-item" && css(li).listStyleType === "decimal"),
        items: items.map(li => li.innerText.trim()),
      },
    };
  });
}

async function disclosure(page: Page) {
  const link = page.locator(".lg-disclosure:visible", { hasText: /^Terms$/ });
  const panel = page.locator(".lg-disclosure-panel:visible");
  if (!await link.count() || await panel.count()) return;
  await link.click();
  try {
    await panel.waitFor({ timeout: 2000 });
    return (await panel.innerText()).trim();
  } finally {
    await link.click();
  }
}

async function servePictures(page: Page) {
  const requests = new Set<string>();
  await page.route(pictures + "/**", route => {
    requests.add(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="teal"/></svg>' });
  });
  return requests;
}

/** Every screen here has Continue at the same place, so the visitor reads a new screen before the next press. */
const next = async (page: Page) => {
  await reads(page);
  await page.locator("[data-lg-continue]:visible", { hasText: /^Continue$/ }).click();
};

describe.each([390, 1280])("T81 page frame at %i", width => {
  let kit: Kit, editor: Page, saved: Awaited<ReturnType<typeof save>>;
  beforeAll(async () => {
    kit = await openKit({ seedOffers: false, usVisitor: true, ordinaryBrowser: true });
    const q = await publish(kit);
    editor = await kit.open(width);
    await servePictures(editor);
    await editor.goto(EDITOR + "/admin/leadgen/quotes/" + q.id + "/edit?funnel=" + q.funnel + "#tab=templates");
    await pageFrame(editor, true);
    saved = await save(editor, kit, q);
  }, 60_000);
  afterAll(async () => { await kit?.close(); kit?.database.close(); }, 20_000);

  it("1 stores the eight looks once in funnel looks", () => {
    const choices = ["brand_gradient", "icon_text", "top_bar", "s", "l", "right", "square"];
    expect.soft(occurrences(saved.other, choices)).toEqual({});
    const paths = occurrences(saved.looks, choices);
    for (const value of choices) expect.soft(paths[value] ?? [], value).toHaveLength(value === "l" ? 2 : 1);
    // The two logos occupy rows 0 and 1 of the same look. Image C is independent.
    const small = paths.s?.[0] ?? "";
    expect.soft(small).toMatch(/\/0$/);
    expect.soft(paths.l).toEqual(expect.arrayContaining([small.replace(/0$/, "1"), expect.stringMatching(/\/0$/)]));
  });

  it("2 stores Grid and Numbered there once", () => {
    const choices = ["grid", "ordered"];
    expect(occurrences(saved.other, choices)).toEqual({});
    expect(occurrences(saved.looks, choices)).toEqual({
      grid: ["brand_strip/place.variant"], ordered: ["footer_row/text.list_style/items/0"],
    });
  });

  it("3 keeps saved choices editable after reload", async () => {
    await editor.reload();
    await pageFrame(editor, false);
  }, 30_000);

  it("13 disables Save through the delayed reply and ignores the retry", () => {
    expect(saved.locked).toBe(true);
    expect(saved.saves).toBe(1);
  });

  describe("visitor", () => {
    let page: Page, requests: Set<string>, first: Awaited<ReturnType<typeof details>>;
    let back: Locator;
    beforeAll(async () => {
      page = await kit.open(width);
      await readsFirst(page);
      requests = await servePictures(page);
      await page.goto(VISITOR + "/lg/frame");
      await screen(page, "Welcome");
      await next(page);
      first = await details(page);
    }, 25_000);
    afterAll(async () => { await page?.context().close(); });

    it("4 paints the brand gradient behind Details", () => {
      expect(first.gradient).toBe(true);
    });
    it("5 opens Our terms from Terms above the header", async () => {
      const opened = await disclosure(page);
      expect([first.aboveHeader, first.terms, opened]).toEqual([true, "Terms", "Our terms"]);
    });
    it("6 places A then B in a grid below Details", () => {
      expect(first.logos).toEqual({ below: true, grid: true, images: [["A", "24px"], ["B", "48px"]] });
    });
    it("7 aligns North right above Details", () => {
      expect(first.text).toEqual({ words: "North", above: true, alignment: "right" });
    });
    it("8 shows C above Details at 240px square", () => {
      expect(first.image).toEqual({ above: true, width: 240, height: 240 });
      expect([...requests].sort()).toEqual(["/a", "/b", "/c"]);
    });
    it("9 numbers Oak and Ash in the footer", () => {
      expect(first.footer).toEqual({ numbered: true, items: ["Oak", "Ash"] });
    });

    describe("Finish", () => {
      beforeAll(async () => {
        await next(page);
        await screen(page, "Finish");
        back = page.locator("[data-lg-back]:visible");
      }, 15_000);
      it("10 labels the back arrow Earlier", async () => {
        expect((await back.innerText()).replace(/\s+/g, " ").trim()).toBe("← Earlier");
        expect(await back.locator('[aria-hidden="true"]').isVisible()).toBe(true);
      });
      it("11 returns to Details with the same frame", async () => {
        await back.filter({ hasText: "Earlier" }).click();
        const again = await details(page);
        expect(again).toEqual(first);
        expect(await disclosure(page)).toBe("Our terms");
      }, 20_000);
      it("12 squares all four outer corners during the Oak countdown", async () => {
        if (await page.locator('[data-question-id="details"]').isVisible()) await next(page);
        await screen(page, "Finish");
        await next(page);
        try {
          const banner = page.locator('[data-lg-rd-display="banner"][data-lg-rd-run="countdown"][data-lg-rd-seconds="10"]');
          const box = banner.locator(".lg-rd-box:visible");
          await box.waitFor({ timeout: 5000 });
          expect(await box.locator("a[data-lg-rd-chosen]").isVisible()).toBe(true);
          expect(await box.innerText()).toContain("Oak");
          expect(await box.evaluate((el: any) => {
            const css = el.ownerDocument.defaultView.getComputedStyle(el);
            return [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius];
          })).toEqual(["0px", "0px", "0px", "0px"]);
        } finally {
          await page.context().close();
        }
      }, 20_000);
    });
  });
});
