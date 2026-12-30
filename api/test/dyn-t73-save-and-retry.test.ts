import type { Locator, Page, Request as BrowserRequest } from "playwright";
import { afterAll, describe, expect, it, vi } from "vitest";
import { API, EDITOR, openKit } from "./helpers/t02-nothing-lost";
import { closeBrowser, openClub, THANKS, type Club } from "./helpers/dyn-t64-club";
import { DAY } from "./helpers/t20-card-company";
import { reads } from "./helpers/reads-first";

// Scroll once, let layout settle, then tap the physical spot even if something else covers it.
async function centre(button: Locator) {
  await button.waitFor();
  await button.page().evaluate("document.fonts.ready.then(() => true)");
  await button.scrollIntoViewIfNeeded();
  await button.page().evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
  // The bar is laid out anew when the button grows; a thumb needs the whole button, not a corner of it.
  await button.page().waitForTimeout(1500);
  const box = await button.boundingBox();
  if (!box) throw new Error("Button disappeared before the tap");
  const x = box.x + box.width / 2, y = box.y + box.height / 2;
  const viewport = button.page().viewportSize()!;
  const free = await button.evaluate((e: any) => {
    const d = e.ownerDocument, r = e.getBoundingClientRect(); let n = 0, over = "";
    for (let i = 1; i < 10; i++) for (let k = 1; k < 10; k++) {
      const t = d.elementFromPoint(r.x + r.width * i / 10, r.y + r.height * k / 10);
      if (t && e.contains(t)) n++; else over = String(t?.closest("a,nav,aside,button")?.textContent ?? t?.tagName).trim().slice(0, 40);
    }
    return { share: Math.round(n / 0.81), over };
  });
  expect(free.share, "per cent of Save that is free; over it: " + free.over).toBeGreaterThanOrEqual(90);
  expect(x >= 0 && x < viewport.width && y >= 0 && y < viewport.height, "button centre in viewport").toBe(true);
  return () => button.page().touchscreen.tap(x, y);
}

type Kit = Awaited<ReturnType<typeof openKit>>;
const messages = ["part-defaults", "Short messages"] as const;
type View = readonly [string, string?];
function tabs(id: string, ...names: string[]): View[] {
  return names.map(name => [id, name]);
}
const otherViews: View[] = [
  ...tabs("theme-colours", "Main", "Readable", "Links"),
  ...tabs("theme-fonts", "Fonts", "Sizes"),
  ...tabs("theme-header", "Header", "Extras"),
  ...tabs("theme-progress", "Style", "Look"),
  ...tabs("theme-frame", "Background", "Disclosure", "Logos", "Footer", "Buttons", "Redirect"),
  ["theme-templates"], ["theme-popups"], ["theme-charts"],
  ...tabs("theme-library", "This funnel", "Library", "Preview"),
  ...tabs("part-defaults", "Buttons", "Answers", "Cards", "Fields", "Shapes", "Checkout plans", "Motion"),
];
const panel = (p: Page, id: string) => p.locator(`[data-insp-screen="${id}"]:visible`).first();
const choice = (p: Page, field: string, value: string) =>
  p.locator(`[data-insp-control$="short-messages/${field}"]:visible [data-insp-option="${value}"]`).first();

async function switchTo(p: Page, [id, name]: View) {
  const entry = p.locator(`[data-insp-entry="${id}"]:visible`);
  if (!await entry.isVisible()) await panel(p, id).tap();
  await entry.waitFor();
  if (name) {
    const tab = entry.locator(`[data-insp-tab-btn="${name}"]`);
    await tab.tap();
    expect(await tab.getAttribute("aria-selected"), name).toBe("true");
    await entry.locator(`[data-insp-tab="${name}"]:not([hidden])`).waitFor({ state: "attached" });
  }
}

async function checkMessages(p: Page, corner: string) {
  await p.locator('[data-insp-screen][aria-pressed="true"]').first().waitFor();
  expect(await p.locator('[data-builder-device="mobile"]').getAttribute("aria-pressed")).toBe("true");
  await switchTo(p, messages);
  for (const [field, value] of Object.entries({ style: "Solid", position: "Top of the screen", corners: corner })) {
    const option = choice(p, field, value);
    await expect.poll(() => option.getAttribute("aria-pressed"), { message: field, timeout: 4000 }).toBe("true");
  }
}

async function theme(kit: Kit) {
  const { item } = await kit.send("POST", "/themes", {
    name: "Shared 390",
    roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
    typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
    controls: { field_height: "medium", button_size: "m", corners: "rounded" },
    dyn: { toast: { style: "solid", place: "top", corner: "pill" } },
  }, { "X-Look-Version": "1" });
  // An unused theme hides the funnel's header, progress and page frame settings.
  const { funnel } = await kit.quote("Sample", [{ headline: "Welcome", parts: [
    { type: "TextBlock", question_id: "intro", props: { role: "body", text: "Welcome." } },
    { type: "ContinueButton", question_id: "go", props: { label: "Continue" } },
  ] }]);
  await kit.send("PUT", `/funnels/${funnel}/theme`, { theme_json: { theme_id: item.id } });
  return String(item.id);
}

async function saveFrom(width: number, view: View, twice = false) {
  const kit = await openKit({ seedOffers: false, hasTouch: true });
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  try {
    const id = await theme(kit), target = API + "/themes/" + id;
    const p = await kit.open(width, width === 390 ? 844 : 900);
    p.setDefaultTimeout(6000);
    const writes: { path: string; status?: number; stored?: string }[] = [];
    await p.route(url => url.pathname.startsWith(API + "/"), async route => {
      const r = route.request(), method = r.method();
      const url = new URL(r.url()), path = url.pathname;
      if (method === "GET" || /preview|check-save|double-count|\/plan\b|\/compare\b/.test(path)) return route.fallback();
      const write: typeof writes[number] = { path };
      writes.push(write);
      const res = await kit.ask(path + url.search, { method, headers: await r.allHeaders(), body: r.postData() });
      const body = Buffer.from(await res.arrayBuffer());
      write.status = res.status;
      write.stored = (await kit.send("GET", "/themes/" + id)).item?.dyn?.toast?.corner;
      if (twice && write === writes[0] && res.ok) await held;
      await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body }).catch(() => {});
    });
    await p.goto(EDITOR + "/admin/leadgen/themes?theme=" + id, { timeout: 15_000 });
    await checkMessages(p, "Pill");
    await choice(p, "corners", "Square").tap();
    const save = p.locator("[data-insp-host-save]:visible");
    const one = save.filter({ hasText: /^Save 1 change$/ });
    await one.waitFor();
    if (view !== messages) await switchTo(p, view);
    const tap = await centre(one);
    expect(writes, "no write on editing or switching").toEqual([]);
    await tap();
    const wanted = [{ path: target, status: 200, stored: "square" }];
    if (twice) {
      await expect.poll(() => writes, { timeout: 3000 }).toEqual(wanted);
      await choice(p, "corners", "Rounded").tap();
      expect(await choice(p, "corners", "Rounded").getAttribute("aria-pressed")).toBe("true");
      expect(await save.isEnabled()).toBe(true);
      await (await centre(save))();
      release();
      wanted.push({ path: target, status: 200, stored: "rounded" });
    }
    await expect.poll(() => writes, { timeout: 3000, message: "theme writes after tapping Save from " + view.join(" / ") }).toEqual(wanted);
    await p.locator("[data-insp-host-status]").filter({ hasText: /^Saved\.$/ }).waitFor();
    await p.locator('.tm-library-nav [aria-current="page"]').filter({ hasText: /^Library$/ }).waitFor();
    await p.reload({ timeout: 15_000 });
    await checkMessages(p, twice ? "Rounded" : "Square");
    expect(writes).toEqual(wanted);
  } finally {
    release();
    await kit.close();
    kit.database.close();
  }
}

describe("T73.1 Library", () => {
  it("1 + 4 · Short messages at 390, then reload", () => saveFrom(390, messages), 30_000);
  for (const view of otherViews) {
    it(`2 + 4 · ${view.join(" / ")} at 390, then reload`, () => saveFrom(390, view), 30_000);
  }
  it("3 + 4 · Short messages at 1280, then reload", () => saveFrom(1280, messages), 30_000);
  it("5 · press again before the first answer", () => saveFrom(1280, messages, true), 30_000);
});

type Fault = "none" | "fail" | "made" | "cut";
type Next = "stop" | "retry" | "twice" | "reload";

// T20 caches successful writes. For this shop the first failed creation also
// reserves its key, even if the failure happened before a schedule existed.
function schedules({ side, page }: Club, fault: Fault) {
  const answer = side.answer.bind(side);
  const attempts: { key: string; status: number; paid: boolean; body: string }[] = [];
  const browser: BrowserRequest[] = [];
  page.context().on("request", r => browser.push(r));
  let delay = false, delayed: Promise<void> | undefined, expires = 0;
  const error = () => Response.json({ error: { type: "api_error", message: "An unknown error occurred" } }, { status: 500 });
  if (fault === "cut") side.cut = /^POST \/v1\/subscription_schedules$/;
  vi.spyOn(side, "answer").mockImplementation(async request => {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/v1/subscription_schedules") return answer(request);
    const key = request.headers.get("Idempotency-Key") ?? "", first = !attempts.length;
    const attempt = { key, status: 0, paid: !!side.paidAt, body: "" };
    attempts.push(attempt);
    const wait = delay;
    delay = false;
    const fail = fault === "fail" || fault === "made";
    if (first && fail) expires = Date.now() + DAY * 1000;
    const replay = !first && key && key === attempts[0]!.key && Date.now() < expires;
    attempt.body = await request.clone().text();
    let response = replay || (first && fault === "fail") ? error() : await answer(request);
    if (first && fault === "made" && response.ok) response = error();
    attempt.status = response.status;
    if (wait) {
      delayed = new Promise<void>(done => setTimeout(done, 2000));
      await delayed;
    }
    return response;
  });
  function serverOnly() {
    const keys = attempts.map(a => a.key).filter(Boolean);
    return !browser.some(r => {
      const url = r.url();
      if (new URL(url).pathname.includes("/subscription_schedules")) return true;
      const sent = [url, ...Object.values(r.headers()), r.postData() ?? ""];
      return keys.some(key => sent.some(value => value.includes(key) || value.includes(encodeURIComponent(key))));
    });
  }
  // Identify replays in failures without printing keys or card data.
  const replies = () => attempts.map(a => `key #${attempts.findIndex(b => b.key === a.key) + 1} → ${a.status}`).join(", ");
  return { attempts, holdNext() { delay = true; }, delayed: () => delayed, serverOnly, replies };
}

async function buy(fault: Fault, next: Next, trialDays = 0) {
  const text = (trialDays ? "7 days free, then " : "") + "$6.99 for one week, then $24.99 every four weeks.";
  const shop = await openClub({ spring: false, text, trialDays, hasTouch: true, fullScreens: true });
  const { page, side } = shop, company = side.cardCompany;
  const log = schedules(shop, fault);
  const thanks = page.getByText(THANKS, { exact: true });
  const retry = page.getByRole("button", { name: "Try again", exact: true });
  try {
    await page.getByRole("textbox").fill(shop.email);
    await page.getByRole("button", { name: "Continue", exact: true }).tap();
    await page.getByText(text, { exact: true }).waitFor();
    await page.getByText("Test card", { exact: true }).waitFor();
    await reads(page);
    await page.getByRole("button", { name: trialDays ? "Pay $0.00" : "Pay $6.99", exact: true }).tap();
    if (fault !== "none") await retry.waitFor();
    else await thanks.waitFor();
    const original = company.subs[0]!;
    expect(company.subs).toHaveLength(1);
    expect(original.card).toBe(true);
    const bills = () => company.charges.map(b => [Math.floor((b.at - original.start) / DAY), b.cents, b.currency, b.price]);
    const first = [trialDays, 699, "usd", "price_A"];
    expect(bills()).toEqual(trialDays ? [] : [first]);
    const made = fault === "made" || fault === "cut";
    const initialSchedule = company.schedules[0];
    if (fault !== "none") {
      expect(await thanks.isVisible()).toBe(false);
      expect(log.attempts[0]?.status).toBe(fault === "cut" ? 200 : 500);
      if (fault === "cut") expect(side.cutAt).toBe("POST /v1/subscription_schedules");
      expect(company.schedules).toHaveLength(made ? 1 : 0);
      if (next === "stop") return;
      if (next === "reload") await page.reload();
      else if (next === "twice") {
        const tap = await centre(retry);
        log.holdNext();
        await tap();
        await page.waitForTimeout(80);
        await tap();
      } else await retry.tap();
      await expect.poll(async () => await thanks.isVisible() || "Schedule creation replies: " + log.replies(),
        { timeout: 8000, message: "Thanks after " + next }).toBe(true);
    }
    if (next === "twice") {
      expect(log.delayed(), "a second creation was held").toBeDefined();
      await log.delayed();
    }
    expect(await thanks.isVisible()).toBe(true);
    expect(company.subs).toHaveLength(1);
    expect(company.subs[0]).toBe(original);
    expect(company.schedules).toHaveLength(1);
    expect(company.schedules[0]!.sub).toBe(original);
    if (made) expect(company.schedules[0]).toBe(initialSchedule);
    company.settle(original.start + 46 * DAY - 1);
    expect(bills()).toEqual([first, [7 + trialDays, 2499, "usd", "price_B"], [35 + trialDays, 2499, "usd", "price_B"]]);
    expect(original.state).toBe("running");
  } finally {
    await log.delayed();
    await shop.close();
    expect(company.beyond).toEqual([]);
    expect(side.unknown).toEqual([]);
    expect(log.serverOnly(), "only the server sends schedule requests and keys").toBe(true);
    expect(log.attempts.every(a => a.paid), "creation follows card confirmation").toBe(true);
    expect(log.attempts.every(a => a.key), "every creation carries a key").toBe(true);
    if (fault === "fail" && log.attempts.length > 1) expect(log.attempts[1]!.key, "a new key after the kept 500").not.toBe(log.attempts[0]!.key);
  }
}

describe("T73.2 Club", () => {
  afterAll(closeBrowser);
  it("1 · ordinary purchase", () => buy("none", "stop"), 30_000);
  it("2 · failed creation offers Try again", () => buy("fail", "stop"), 30_000);
  it("3 · retry after cached 500", () => buy("fail", "retry"), 30_000);
  it("4 · double tap while creation takes two seconds", () => buy("fail", "twice"), 30_000);
  it("5 · retry after seven free days were promised", () => buy("fail", "retry", 7), 30_000);
  it("6 · retry after creation returned 500", () => buy("made", "retry"), 30_000);
  it("7 · reload after creation reply broke off", () => buy("cut", "reload"), 30_000);
});
