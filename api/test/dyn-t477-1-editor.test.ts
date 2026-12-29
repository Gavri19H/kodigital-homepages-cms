import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { chromium, webkit, type Locator, type Page } from "playwright";
import { startWorld, enter } from "./helpers/dyn-t128-page";
import { EDITOR, WIDTHS } from "./helpers/t02-nothing-lost";
import { setUp, type SetUp, words, next } from "./helpers/t37-set-up";
import { operator } from "./helpers/t37-operator";
import { startT08, type Kind, type T08 } from "./helpers/dyn-t08-visit";

const op = (p: Page) => operator(p, EDITOR);
type Room = SetUp & { open(): Promise<Page> };
// T51's Classic entry and real offer, unchanged.
async function oak(r: Room, classic = false) {
  const { send } = r.kit;
  const offer = await send("POST", "/offers", { offer_name: "Oak", provider: "Oak", activity: "Insurance", vertical: "Home",
    conversion_tracking_method: "s2s_postback", offer_type: "cpl", placements: ["main"], calls_provider_api: false,
    bid_source: "static", static_bid_value: 5, static_bid_currency: "USD", cap_enabled: false, status: "active" });
  const path = "/offers/" + offer.id;
  const placement = (await send("GET", path)).placements[0].id;
  const q = await send("POST", "/quotes", { quote_name: "Home", funnel_name: "Home", activity: "Insurance", verticals: ["Home"], status: "active" });
  const funnel = q.funnels[0];
  const make = (name: string) => r.screen(name, [words(name), next], { activity: "Insurance", vertical: "Home" });
  const welcome = await make("Welcome");
  const shared = "/quotes/" + q.public_id + "/shared-page";
  await send((await send("GET", shared)).shared_page ? "PUT" : "POST", shared, { sections: [{ section_id: welcome.id }] });
  await r.pages(funnel.variants[0].public_id, [await make("Details")]);
  await r.newer(funnel.public_id);
  const split = await send("POST", "/auctions", { auction_name: "Split", quote_id: q.id, auction_type: "static", status: "active" });
  await send("PUT", "/auctions/" + split.id + "/offers", { offers: [{ offer_placement_id: placement, static_order: 0, enabled: true, static_bid_override: 7 }] });
  const editor = async (splitPage = false) => {
    const p = await r.open();
    await op(p).go(splitPage ? "/auction/" + split.public_id + "/edit" : "/offers/" + offer.public_id + "/edit" + (classic ? "?inspector=1" : ""));
    if (splitPage) await op(p).tab("Offers");
    else if (classic) await p.locator('[data-lg-tab-btn=static]').click();
    else await op(p).tab("Card");
    return p;
  };
  const price = (p: Page) => p.locator(classic ? "#lg-edit-bid-value" : '[data-insp-control="scr-lead-offer/card/fixed-price-bid"] input:visible');
  return { editor, price, path };
}

async function colour(save: Locator) {
  return save.evaluate(el => {
    const s = (globalThis as any).getComputedStyle(el);
    return { bg: String(s.backgroundColor), fg: String(s.color), alpha: Number(s.opacity) };
  });
}
function appearance({ bg, fg, alpha }: Awaited<ReturnType<typeof colour>>) {
  const channels = (color: string) => color.match(/[\d.]+/g)!.slice(0, 3).map(Number);
  const ink = (rgb: number[]) => rgb.map(v => (v * alpha + 255 * (1 - alpha)) / 255)
    .map(v => v < .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [.2126,.7152,.0722][i]!, .05);
  const a = ink(channels(bg)), b = ink(channels(fg));
  const [red,,blue] = channels(bg);
  return { bg, alpha, blue: (blue! - red!) * alpha, contrast: Math.max(a,b) / Math.min(a,b) };
}

describe("piece 7", () => {
  for (const width of WIDTHS) {
    it(`T477.1-17 S0:CLASSIC-SAVE-BLUE compares Classic Save during PATCH and at rest ${width}`, async () => {
      const setup = await setUp({ seedOffers: false, usVisitor: true });
      setup.kit.env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
      let release!: () => void;
      const gate = new Promise<void>(resolve => { release = resolve; });
      try {
        const { editor, price, path } = await oak({ ...setup, open: () => setup.kit.open(width, width === 390 ? 844 : 950) }, true);
        const p = await editor();
        const save = p.locator("#lg-editor-save");
        await price(p).fill("9");
        if (!await save.isEnabled()) throw Error("typed 9, expected enabled Save");
        const on = appearance(await colour(save));
        let writes = 0;
        await p.route("**/offers/*", async route => {
          if (route.request().method() === "PATCH") { writes++; await gate; }
          await route.fallback();
        });
        const reply = p.waitForResponse(r => r.request().method() === "PATCH" && r.url().includes("/offers/"));
        await save.click();
        await p.locator("#lg-editor-save:disabled").waitFor();
        const off = appearance(await colour(save));
        await save.evaluate(el => (el as any).click());
        release();
        const response = await reply;
        if (!response.ok() || writes !== 1) throw Error(`pressed twice while saving, saw ${writes} PATCH, HTTP ${response.status()}, expected one success`);
        await p.reload();
        await p.locator('[data-lg-tab-btn=static]').click();
        const stored = await setup.kit.send("GET", path);
        if (Number(await price(p).inputValue()) !== 9 || Number(stored.offer?.static_bid_value ?? stored.static_bid_value) !== 9)
          throw Error("saved 9, expected 9 in stored offer and reopened Classic bid");
        if (!(off.blue < 25 && off.contrast < on.contrast))
          throw Error(`pressed Save, saw ${JSON.stringify({ on, off })}, expected muted non-blue disabled background with lower contrast`);
      } finally { release(); await setup.close(); }
    }, 90_000);

    it(`T477.1-18 S0:BOARD-LONG-NAME-OPENS hover and focus keep row and next chip fixed ${width}`, async () => {
      const w = await startWorld(width);
      try {
        const name = "A long name for the home insurance section with every detail ".repeat(3).trim();
        const sections = [];
        for (const section_name of [name, "Below"]) {
          const s = await w.kit.send("POST", "/sections", { section_name, headline_text: "Home", activity: "Insurance",
            vertical: "Home", status: "active", continue_mode: "button", content_json: { components: [words("Home"), next] } });
          sections.push({ section_id: s.id });
        }
        const path = "/quotes/" + w.quote + "/shared-page";
        await w.kit.send((await w.kit.send("GET", path)).shared_page ? "PUT" : "POST", path, { sections });
        await enter(w);
        const label = w.page.locator(".lg-sc-name:visible").filter({ hasText: name }).first();
        const chip = label.locator("..");
        const below = w.page.getByText("Below", { exact: true }).first();
        await label.scrollIntoViewIfNeeded();
        const read = async () => {
          const style = await label.evaluate(e => {
            const s = (globalThis as any).getComputedStyle(e);
            return [s.whiteSpace, s.textOverflow, e.scrollWidth > e.clientWidth, e.getAttribute("title")];
          });
          const a = (await chip.boundingBox())!, b = (await below.boundingBox())!;
          return { h: a.height, dy: b.y - a.y, style };
        };
        await w.page.mouse.move(0, 0);
        const before = await read();
        await label.hover();
        const hover = await read();
        await w.page.mouse.move(0, 0);
        await chip.locator("[data-chip-kebab]").focus();
        const focus = await read();
        for (const [action, seen] of Object.entries({ before, hover, focus })) {
          if (seen.h !== before.h || seen.dy !== before.dy ||
            JSON.stringify(seen.style) !== JSON.stringify(["nowrap", "ellipsis", true, name]))
            throw Error(`${action} saw ${JSON.stringify(seen)}, expected height ${before.h}, next offset ${before.dy}, one ellipsized line and full title`);
        }
      } finally { await w.close(); }
    }, 90_000);
  }
});

// T08 otherwise hardwires Chromium and a 390px context. Delegate to the real WebKit engine.
for (const [i, width] of [360, 768, ...WIDTHS].entries()) describe("piece " + (8 + i), () => {
  let rig: T08;
  beforeAll(async () => {
    const launch = vi.spyOn(chromium, "launch").mockImplementation(async () => {
      const browser = await webkit.launch();
      const context = browser.newContext.bind(browser);
      vi.spyOn(browser, "newContext").mockImplementation(options => context({ ...options, viewport: { width, height: 844 } }));
      return browser;
    });
    try { rig = await startT08(); } finally { launch.mockRestore(); }
  }, 120_000);
  afterAll(async () => { await rig?.stop(); vi.restoreAllMocks(); });
  const cards: Kind[] = ["single choice", "several choices", "slider", "tick box", "drop-down"];
  for (const kind of cards) it(`T477.1-5 P10:CP-R06 WebKit ${kind} Back and refresh ${width}`, async () => {
    const v = await rig.visit({ kind });
    try {
      const blank = await v.shown();
      await v.pick("first");
      const chosen = await v.shown();
      if (chosen === blank) throw Error(`picked ${kind}, saw unchanged ${blank}, expected a selection`);
      await v.press("Continue");
      await v.arrives("2");
      await v.reload();
      await v.arrives("2");
      await v.press("Back");
      await v.arrives("1");
      for (const step of ["Back", "refresh"]) {
        if (step === "refresh") { await v.reload(); await v.arrives("1"); }
        await v.settled();
        const seen = await v.shown();
        if (seen !== chosen) throw Error(`${step} on ${kind} saw ${seen}, expected ${chosen}`);
      }
    } finally { await v.close(); }
  }, 90_000);
});
