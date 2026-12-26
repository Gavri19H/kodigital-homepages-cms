// T36. Exercise the visitor with the worker in process. Only the transport is
// local to Playwright. Neither the HTML nor the price response is a fixture.
import { randomUUID } from "node:crypto";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import worker from "../src/index";
import { addSite, createDb, env } from "./helpers/x06-a2-sqlite";

const site = "North Walk";
const hostname = (id: string) => id + ".t36.test";
const siteId = (copy: Copy) => copy === "boot" ? "boot" : "walk";
const dark = "rgb(28, 31, 47)", white = "rgb(255, 255, 255)";
const boot = '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><path fill="#ffa437" d="M8 3h24v22l22 6q6 2 6 10H8Z"/><path fill="white" d="M8 41h52v4H8zM18 11h14v3H18zM18 18h14v3H18z"/></svg>';
const copies = ["dark", "light", "boot", "plans only", "white frame", "white screen", "dark frame"] as const;
type Copy = typeof copies[number];
type Quote = { public_id: string; funnels: [{ public_id: string; variants: [{ public_id: string }] }] };
const db = createDb();
const bindings = { ...env(db), LEADGEN_CONFIG_SIGNING_KEY: randomUUID() };
// The saved theme and the test visit must survive later worker requests.
const store = new Map<string, string>();
const get = async (key: string, options?: string | { type?: string }) => {
  const value = store.get(key);
  if (value === undefined) return null;
  const type = typeof options === "string" ? options : options?.type;
  return type === "json" ? JSON.parse(value) : type === "arrayBuffer" ? new TextEncoder().encode(value).buffer : value;
};
Object.assign(bindings.CACHE, {
  get, getWithMetadata: async (key: string) => ({ value: await get(key), metadata: null }),
  async put(key: string, value: string) { store.set(key, value); },
  async delete(key: string) { store.delete(key); },
});
let browser: Browser;
const previews = new Map<Copy, { funnel: string; variant: string; section: string; components: unknown[] }>();
const links = new Map<Copy, string>();

async function api<T>(method: string, path: string, data: unknown): Promise<T> {
  const reply = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(data),
  }, bindings);
  if (!reply.ok) throw new Error(`${method} ${path} ${reply.status}: ${(await reply.text()).slice(0, 800)}`);
  return await reply.json() as T;
}

async function make(copy: Copy, offer: string) {
  const light = copy === "light";
  const theme = await api<{ item: { id: string } }>("POST", "/themes", {
    name: "Walk " + copy,
    roles: { brand_primary: "#3157AB", accent: "#DD6611", page_bg: light ? "#FFFFFF" : "#1C1F2F",
      card: "#263543", text: light ? "#242424" : "#FFFFFF", success: "#007733", error: "#AA3322" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
  });
  const screen = (name: string, components: unknown[]) => api<{ id: number; public_id: string }>("POST", "/sections", {
    section_name: name + " " + copy, activity: "quote_funnel", vertical: "life", headline_text: name,
    status: "active", continue_mode: "button", content_json: { components },
  });
  const first = await screen("Destination", [
    { type: "FreeTextQuestion", question_id: "destination", question_key: "destination", internal_field: "destination",
      answer_type: "string", required: true, props: { label: "Where to?" } },
    { type: "ContinueButton", question_id: "next", props: { label: "Continue" } },
  ]);
  const components = [
    { type: "ImageBlock", question_id: "walk_logo", props: { source: "auto_logo" } },
    { type: "Checkout", question_id: "walk_checkout", props: { source: { offer }, mode: "buy",
      show: { plans: true, summary: copy !== "plans only", payment: false, guarantee: false },
      plans_look: "cards", price_shown: "total", plan_cards_look: { tap_action: "picks" } } },
  ];
  const paywall = await screen("Choose a plan", components);
  const last = await screen("Done", [{ type: "TextBlock", question_id: "finish", props: { role: "body", text: "Enjoy the walk." } }]);
  const quote = await api<Quote>("POST", "/quotes", { quote_name: "Walk " + copy, activity: "quote_funnel", verticals: ["life"] });
  const funnel = quote.funnels[0];
  await api("PUT", `/funnels/${funnel.public_id}/theme`, { theme_json: { theme_id: theme.item.id } });
  const role = copy === "white frame" ? "own_ffffff" : copy === "dark frame" ? "own_123456" : "page_background";
  await api("PUT", `/funnels/${funnel.public_id}/frame`, { frame_config_json: {
    version: 1, template: "centered", header: { enabled: false },
    background: { role, style: "flat", image_media_id: null },
    // With no phone margin the page hides the flat frame.
    ...(role !== "page_background" && { mobile: { side_margin_px: 16 } }),
    section_slot: { card: "bare" }, back: { position: "below_card" },
  } });
  await api("PUT", "/variants/" + funnel.variants[0].public_id, {
    sections: [paywall, last].map(({ id }, position) => ({ section_id: id, position })),
  });
  await api("PUT", `/quotes/${quote.public_id}/shared-page`, { name: "First", sections: [{ section_id: first.id, position: 0 }] });
  if (copy === "white screen") {
    await api("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, { v: 1, screens: [
      { section: paywall.public_id, background: "role", background_role: "own_ffffff" },
    ] });
  }
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled, slug) SELECT ?, id, 1, ? FROM leadgen_quotes WHERE public_id = ?")
    .run(siteId(copy), copy.replace(" ", "-"), quote.public_id);
  const link = new URL((await api<{ url: string }>("POST", "/dyn/l8/test-link", { quote: quote.public_id, mark: true })).url);
  previews.set(copy, { funnel: funnel.public_id, variant: funnel.variants[0].public_id, section: paywall.public_id, components });
  links.set(copy, "https://" + hostname(siteId(copy)) + link.pathname + link.search);
}

beforeAll(async () => {
  vi.stubEnv("CLOUDFLARE_CF_FETCH_ENABLED", "false");
  vi.stubGlobal("fetch", async () => { throw new Error("Unexpected outbound server call"); });
  for (const id of ["walk", "boot"]) {
    addSite(db, id, site, "health");
    db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES (?, 'site_name', ?)").run(id, site);
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(id, hostname(id));
  }
  // Upload logo saves both fields for the selected media file.
  db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('boot', 'logo_media_id', ?), ('boot', 'site_logo_url', ?)")
    .run("walk/boot.svg", "/media/walk/boot.svg");
  const offer = await api<{ id: string }>("POST", "/dyn/l8/offers", {
    name: "Walk", provider: "stripe", mode: "test", status: "active",
    products: ["Short", "Long"].map((name, i) => ({
      key: "new_" + (i + 1), name, kind: "subscription", addon: false, regular_cents: i ? 2999 : 2499,
      interval: { unit: "week", count: 4 }, period: { unit: "week", count: 4 }, provider_ref: "price_" + name.toLowerCase(), labels: [],
    })),
    price_lists: [], codes: { from_link: false, items: [] },
    settings: { wallets: { apple_pay: false, google_pay: false, paypal: false }, currency: { code: "USD", show: "offer", rates: [] }, labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    payment_settings: { identity: "email", plan_source: "offer" },
  });
  for (const copy of copies) await make(copy, offer.id);
}, 60_000);

afterAll(async () => {
  await browser?.close();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  db.close();
});

for (const preview of ["Studio section", "quote"]) {
  it(`T36 ${preview} preview logo matches the visitor on white`, async () => {
    for (const copy of ["white frame", "white screen"] as const) {
      const { funnel, variant, section, components } = previews.get(copy)!;
      const url = new URL(links.get(copy)!);
      const request = new Request(url, { headers: { host: url.host, "CF-Connecting-IP": "192.0.2.36" } });
      const work: Promise<unknown>[] = [];
      const response = await worker.fetch(request as never, bindings, { waitUntil(p: Promise<unknown>) { work.push(p); },
        passThroughOnException() {}, props: {} } as never);
      expect(response.status).toBe(200);
      const html = await response.text();
      await Promise.allSettled(work);
      const result = await api<{ preview: { css: string } }>("POST",
        preview === "quote" ? `/variants/${variant}/preview` : "/sections/preview",
        preview === "quote" ? { mode: "frame" } : {
          section_public_id: section, content_json: { components }, continue_mode: "button",
          frame_context: { funnel_public_id: funnel, variant_public_id: variant, site_id: "walk" },
        });
      const rules = (css: string) => css.match(/\.lg-frame-slot--bare [^{}]*?\.lg-image-block-logo > \.lg-logo\{color:[^}]+\}/g) ?? [];
      // The white frame keeps the default navy. A white screen overrides the dark page ink.
      expect(html).toContain("--lg-dyn-ink-on-page_background");
      expect(rules(html)).toHaveLength(copy === "white frame" ? 0 : 2);
      expect(rules(result.preview.css), copy).toEqual(rules(html));
    }
  });
}

const cards = (p: Page) => p.locator("[data-l9-plan]:visible");
const summary = (p: Page) => p.locator("[data-l9-summary]:visible");
const firstRow = (p: Page) => p.locator("[data-l9-summary]:visible > *:visible").first();
const picture = (p: Page) => p.locator('.lg-image-block[data-source="auto_logo"]:visible');
const nameText = (p: Page) => picture(p).getByText(site, { exact: true });

async function visit(width: number, copy: Copy, check: (page: Page) => Promise<void>, hold = false) {
  browser ??= await chromium.launch();
  const context = await browser.newContext({
    viewport: { width, height: width === 390 ? 844 : 900 }, hasTouch: true, locale: "en-US",
    userAgent: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const address = links.get(copy)!;
  const local = new URL(address).origin;
  let release!: () => void;
  const gate = new Promise<void>(done => { release = done; });
  let waiting = false;
  const work: Promise<unknown>[] = [];
  try {
    await context.route("**/*", async route => {
      const r = route.request(), url = new URL(r.url());
      if (url.origin !== local) return route.abort();
      if (url.pathname.endsWith("/media/walk/boot.svg")) return route.fulfill({ contentType: "image/svg+xml", body: boot });
      const headers = new Headers(await r.allHeaders());
      headers.set("host", url.host);
      headers.set("CF-Connecting-IP", "192.0.2.36");
      const request = new Request(url, { method: r.method(), headers, body: r.postDataBuffer() });
      Object.defineProperty(request, "cf", { value: { country: "US", regionCode: "NY", region: "New York" } });
      const reply = await worker.fetch(request as never, bindings, { waitUntil(p: Promise<unknown>) { work.push(p); },
        passThroughOnException() {}, props: {} } as never);
      // The test-visit receipt (?reached=1) is a different POST.
      if (hold && r.method() === "POST" && url.pathname === "/lg/dyn/l8/offer" && !url.search) {
        waiting = true;
        await gate;
      }
      await route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body: Buffer.from(await reply.arrayBuffer()) });
    });
    const response = await page.goto(address);
    expect(response?.status(), "visitor link").toBe(200);
    expect(page.viewportSize()?.width).toBe(width);
    const answer = page.getByRole("textbox").first();
    await answer.fill("Hills");
    await answer.press("Tab");
    await proceed(page);
    if (hold) {
      await nameText(page).waitFor();
      await expect.poll(() => waiting, { timeout: 8000 }).toBe(true);
      expect(await cards(page).count()).toBe(0);
      release();
    }
    await check(page);
  } finally {
    release();
    await context.close();
    await Promise.allSettled(work);
  }
}

async function proceed(page: Page) {
  await page.getByRole("button", { name: "Continue", exact: true }).tap();
}

function luminance(rgb: string) {
  const [r, g, b] = rgb.match(/\d+/g)!.map(n => Number(n) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4);
  return .2126 * r! + .7152 * g! + .0722 * b!;
}

// Decode Chromium's screenshot locally. The most common colour is the flat
// backdrop. A computed text colour alone can't rule out invisible letters.
async function pixels(page: Page, png: Buffer) {
  return page.locator("body").evaluate(async (el, data) => {
    const doc = el.ownerDocument, win = doc.defaultView!;
    const bytes = Uint8Array.from(win.atob(data) as string, c => c.charCodeAt(0));
    const bitmap = await win.createImageBitmap(new win.Blob([bytes], { type: "image/png" }));
    const canvas = doc.createElement("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext("2d")!;
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close();
    const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
    const colours = new Map<string, number>();
    for (let i = 0; i < rgba.length; i += 4) {
      const colour = `rgb(${rgba[i]}, ${rgba[i + 1]}, ${rgba[i + 2]})`;
      colours.set(colour, (colours.get(colour) ?? 0) + 1);
    }
    return Array.from(colours).sort((a, b) => b[1] - a[1]);
  }, png.toString("base64"));
}

async function readable(page: Page, expected = dark) {
  const name = nameText(page);
  const colours = await pixels(page, await name.screenshot({ animations: "disabled" }));
  const ink = await name.evaluate(el => el.ownerDocument.defaultView!.getComputedStyle(el).color);
  const background = colours[0]![0];
  const contrast = (colour: string) => {
    const a = luminance(colour), b = luminance(background);
    return (Math.max(a, b) + .05) / (Math.min(a, b) + .05);
  };
  console.log(site, page.viewportSize()?.width, { ink, background, contrast: contrast(ink) });
  expect(background).toBe(expected);
  if (expected === white) {
    // 1f9698ac4, the unmodified text mark on white.
    expect(ink).toBe("rgb(27, 58, 92)");
    expect(colours.some(([colour]) => colour === ink)).toBe(true);
  }
  expect(contrast(ink), `${ink} on ${background}`).toBeGreaterThanOrEqual(4.5);
  expect(colours.some(([colour]) => contrast(colour) >= 4.5), "visible ink").toBe(true);
}

async function plans(page: Page) {
  const both = cards(page);
  await both.nth(1).waitFor();
  expect(await both.allInnerTexts()).toEqual([expect.stringMatching(/Short[\s\S]*24\.99/), expect.stringMatching(/Long[\s\S]*29\.99/)]);
}

async function selected(page: Page, plan: string | RegExp) {
  await firstRow(page).filter({ hasText: plan }).waitFor();
}

async function pickLong(page: Page) {
  await plans(page);
  await selected(page, "Short");
  await cards(page).filter({ hasText: "Long" }).tap();
  await selected(page, "Long");
}

async function gap(page: Page, plan: string | RegExp) {
  await plans(page);
  await selected(page, plan);
  expect(await summary(page).count()).toBe(1);
  expect(await summary(page).locator("[data-l9-line]:visible").count()).toBe(1);
  const row = firstRow(page);
  await row.scrollIntoViewIfNeeded();
  const { bottom, top, left, right } = await row.evaluate(el => {
    const checkout = el.closest('[data-lg-dyn="Checkout"]')!;
    const boxes = Array.from(checkout.querySelectorAll("[data-l9-plan]") as ArrayLike<typeof el>, card => card.getBoundingClientRect());
    const { top, left, right } = el.getBoundingClientRect();
    return { bottom: Math.max(...boxes.map(box => box.bottom)), top, left, right };
  });
  expect(top - bottom, `${plan} card bottom ${bottom}, first row top ${top}`).toBeGreaterThan(0);
  // A border or intervening content must not count as empty page space.
  const y = Math.round((top + bottom) / 2 - .5);
  const strip = await page.screenshot({
    animations: "disabled", clip: { x: Math.ceil(left), y, width: Math.floor(right) - Math.ceil(left), height: 1 },
  });
  expect((await pixels(page, strip)).map(([colour]) => colour)).toEqual([dark]);
}

for (const width of [390, 1280]) {
  function row(id: string, check: (p: Page) => Promise<void>, copy: Copy = "dark", hold = false) {
    it(`T36.${id} at ${width}`, () => visit(width, copy, check, hold), 30_000);
  }
  row("1.1 dark name", p => readable(p));
  row("1.2 dark name after reload", async p => { await nameText(p).waitFor(); await plans(p); await p.reload(); await readable(p); });
  row("1.3 original light name", p => readable(p, white), "light");
  row("1.4 boot alone", async p => {
    const img = picture(p).locator("img:visible");
    await img.scrollIntoViewIfNeeded();
    await img.evaluate(el => el.decode());
    expect(await img.evaluate(el => el.currentSrc)).toContain("/media/walk/boot.svg");
    expect(await picture(p).innerText()).toBe("");
    const colours = await pixels(p, await img.screenshot({ animations: "disabled" }));
    expect(colours.some(([colour]) => colour === "rgb(255, 164, 55)")).toBe(true);
  }, "boot");
  row("1.5 white frame", p => readable(p, white), "white frame");
  row("1.6 white paywall screen", p => readable(p, white), "white screen");
  row("1.7 dark frame", p => readable(p, "rgb(18, 52, 86)"), "dark frame");
  row("2.1 first choice", p => gap(p, "Short"));
  row("2.2 choose Long", async p => { await pickLong(p); await gap(p, "Long"); });
  row("2.3 choose Long twice", async p => {
    await pickLong(p);
    await cards(p).filter({ hasText: "Long" }).tap();
    await gap(p, "Long");
  });
  row("2.4 reload Long", async p => { await pickLong(p); await p.reload(); await gap(p, "Long"); });
  row("2.5 Back and Continue", async p => {
    await pickLong(p);
    await p.locator("[data-lg-back]:visible").first().tap();
    await p.getByRole("textbox").first().waitFor();
    await proceed(p);
    await gap(p, /Short|Long/);
  });
  row("2.6 late offer", p => gap(p, "Short"), "dark", true);
  row("2.7 original space below plans alone", async p => {
    await plans(p);
    expect(await summary(p).count()).toBe(0);
    const space = await cards(p).evaluateAll(els => {
      const group = els[0]!.parentElement!;
      const checkout = group.closest('[data-lg-dyn="Checkout"]')!;
      const win = group.ownerDocument.defaultView!;
      return {
        below: checkout.getBoundingClientRect().bottom - Math.max(...els.map(el => el.getBoundingClientRect().bottom)),
        margin: win.getComputedStyle(group).marginBottom,
      };
    });
    // 1f9698ac4 ends at the bottom edge of the last card.
    expect(space).toEqual({ below: 0, margin: "0px" });
  }, "plans only");
}
