import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import themes from "./fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import {
  EDITOR, WIDTHS, canvas, closePreview, editor, go, go_on, openPart, openStage, play, preview,
  stored, tab, tapNext, text, title, unfold, type Frame, type Locator, type Obj, type Page, type Stage, type Tab,
} from "./helpers/t41-stage";
import { button, type Sent } from "./helpers/t39-stage";

const skip = "Skip this question", fit = "Fits the text", full = "Full width";
const email = "buyer@example.com";
const normalize = (s: string) => s.replace(/\s+/g, " ").trim();

async function setUpWalks(s: Stage) {
  await s.env.CACHE.put("lg-funnel-themes", JSON.stringify(themes));
  s.db.exec("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id IN (16,17)");
  const screen = (name: string, extra: Obj[] = []) => s.section(name, [
    title("q_bound_headline", name), text("t_line", "A walk in the park."), ...extra, go_on(),
  ], { activity: "Walk challenge", vertical: "Walking" });
  const start = await screen("Start");
  const date = await screen("Date", [
    { type: "DateQuestion", question_id: "q_date", question_key: "answer_a", internal_field: "answer_a",
      required: true, answer_type: "string", props: { label: "Date", format: "date" } },
    { type: "ContinueButton", question_id: "b_skip", props: { label: skip, dyn: { button_action: { do: "skip" } } } },
  ]);
  const app = s.db.prepare("SELECT public_id FROM leadgen_sections WHERE id=109").get().public_id as string;
  async function place(id: number, slug: string, section: string) {
    const quote = s.db.prepare("SELECT public_id FROM leadgen_quotes WHERE id=?").get(id).public_id as string;
    const funnel = s.db.prepare("SELECT public_id FROM leadgen_funnels WHERE quote_id=?").get(id).public_id as string;
    if (!(await s.send("GET", `/funnels/${funnel}/engine`)).dyn_engine)
      await markNewerEngine({ prepare: sql => s.db.prepare(sql) }, funnel);
    await s.send("PUT", `/quotes/${quote}/shared-page`, { slots: [{ kind: "fixed", section_id: start }] });
    const versions = s.db.prepare(`SELECT v.public_id FROM leadgen_funnel_variants v
      JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.quote_id=?`).all(id) as Obj[];
    expect(versions.length).toBeGreaterThan(0);
    for (const version of versions) await s.pages(version.public_id, [section]);
    s.link("one", quote, slug);
    return { section, quote, funnel, slug };
  }
  return { date: await place(17, "walk-fit", date), app: await place(16, "walk", app) };
}

type Target = Awaited<ReturnType<typeof setUpWalks>>["date"] & { label: string; qid: string };

function target(s: Stage, walks: Awaited<ReturnType<typeof setUpWalks>>, label: string): Target {
  const walk = label === skip ? walks.date : walks.app;
  const parts = (stored(s, walk.section).components as Obj[]).filter(c => c.type === "ContinueButton"
    && c.props.label === label && (label !== "Copy" || c.props.dyn.button_action.copy?.spans?.s1?.var === "ready:account_email"));
  expect(parts).toHaveLength(1);
  return { ...walk, label, qid: parts[0]!.question_id };
}

// A native menu or a row of toggle buttons. Read the selected names independently of the stored data.
async function choices(control: Locator) {
  return control.evaluate((root: any) => {
    const items = [...root.querySelectorAll("button[aria-pressed], [role=radio], select option")]
      .filter(b => (b.closest("select") || b).getClientRects().length);
    return items.map(b => ({
      name: String(b.innerText || b.textContent || b.getAttribute("aria-label") || "").replace(/\s+/g, " ").trim(),
      on: !!b.selected || b.getAttribute("aria-pressed") === "true" || b.getAttribute("aria-checked") === "true",
    }));
  });
}

async function showControl(p: Page, control: Locator) {
  const id = await control.getAttribute("data-insp-control");
  if (id) await unfold(p, id);
  await control.waitFor();
  return control;
}

async function inspect(p: Page, t: Target, checkContent = false) {
  await openPart(p, t.section, t.quote, t.qid);
  const panel = p.locator('[data-insp-entry="part-button"]:visible').first();
  await panel.waitFor();
  const control = (name: string) => panel.locator(`[data-insp-control$="/${name}"]`).first();
  if (checkContent) {
    await tab(p, "Content");
    const label = await showControl(p, control("label"));
    expect(await label.locator("input, textarea").first().inputValue()).toBe(t.label);
    if (t.label === skip) {
      const action = await showControl(p, panel.locator("[data-insp-control]").filter({ hasText: "Skip a screen" }).last());
      expect((await choices(action)).filter(x => x.on).map(x => x.name)).toContain("Skip a screen");
    }
    // Position can be in a fold on another inspector tab.
    const position = panel.locator("[data-insp-control]").filter({ hasText: "After the parts" }).last();
    if (!await position.count()) await tab(p, "Style");
    if (!await position.isVisible()) {
      const owner = position.locator("xpath=ancestor::*[@data-insp-tab][1]");
      if (await owner.count()) await tab(p, (await owner.getAttribute("data-insp-tab"))!);
    }
    const options = await choices(await showControl(p, position));
    expect(options.filter(x => x.on).map(x => x.name)).toContain("After the parts");
  }
  await tab(p, "Style");
  const width = await showControl(p, panel.locator("[data-insp-control]").filter({ hasText: fit }).filter({ hasText: full }).last());
  expect(await width.innerText()).toMatch(/\bWidth\b/);
  return { width, options: await choices(width) };
}

async function change(p: Page, t: Target, name: string) {
  const { width } = await inspect(p, t);
  // 7a1128786 shortens the caption and list value, keeping the button's original value.
  const list = width.locator("select:visible");
  const value = name === "Design default" ? "Design default (up to 320 px when unpinned)" : name;
  if (await list.count()) await list.selectOption({ value: name });
  else await width.locator(`button[data-insp-option="${value}"]:visible`).click();
  await p.locator("#lg-section-save").click();
  const all = p.locator("[data-insp-save-all]:visible").first();
  await all.waitFor();
  const [reply] = await Promise.all([
    p.waitForResponse(r => r.request().method() === "PATCH" && new URL(r.url()).pathname.endsWith("/sections/" + t.section)),
    waitForSectionSaved(p), all.click(),
  ]);
  expect(reply.ok(), `section PATCH ${reply.status()}`).toBe(true);
  // Reopen from the server even if the inspector kept a selection.
  return inspect(p, t);
}

async function measure(frame: Frame, t: Target) {
  const part = frame.locator(`[data-question-id="${t.qid}"]`);
  const kinds = "button,a,.lg-btn,[role=button]";
  const byId = part.and(frame.locator(kinds)).or(part.locator(kinds));
  const byName = frame.getByRole("button", { name: t.label, exact: true });
  const drawn = (t.label === "Copy" ? byId : byId.or(byName)).filter({ visible: true, hasText: t.label }).first();
  await drawn.waitFor();
  await frame.evaluate(async () => { await (globalThis as Obj).document.fonts.ready; });
  await frame.page().waitForTimeout(450);
  return drawn.evaluate(async (el: any) => {
    const win = el.ownerDocument.defaultView;
    const rect = () => el.getBoundingClientRect();
    const before = rect().width;
    await new Promise<void>(resolve => win.requestAnimationFrame(() => win.requestAnimationFrame(() => resolve())));
    const { width } = rect();
    // Find the shared column, outside any shrink-wrapped button or width-limiting wrapper.
    let column = el.parentElement;
    while (column.parentElement && !column.matches("[data-lg-section]") &&
      ![...column.querySelectorAll("[data-question-id],[data-lg-dyn-id]")].some((node: any) =>
        !node.contains(el) && !el.contains(node) && node.getClientRects().length)) column = column.parentElement;
    const style = win.getComputedStyle(column);
    const available = column.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
    // A max-content copy includes the real icon, gap, font, padding and borders. Never resize the measured button.
    const probe = el.cloneNode(true);
    probe.style.cssText += ";position:absolute!important;visibility:hidden!important;width:max-content!important;" +
      "min-width:0!important;max-width:none!important;transform:none!important;transition:none!important;animation:none!important";
    el.after(probe);
    const contents = probe.getBoundingClientRect().width;
    probe.remove();
    return { width, before, available, contents, viewport: Number(win.innerWidth), column: String(column.className) };
  });
}

async function readings(s: Stage, p: Tab, t: Target, width: number) {
  const result: Record<string, Awaited<ReturnType<typeof measure>>> = {};
  const v = await s.open(width, 844);
  try {
    await v.clock.setFixedTime(new Date("2026-05-01T12:00:00Z"));
    await v.emulateMedia({ reducedMotion: "reduce" });
    await v.addInitScript(value => {
      (globalThis as Obj).__LG_DYN_READY__ = { "ready:account_email": value };
    }, email);
    await v.goto(`https://one.test/lg/${t.slug}`);
    await v.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
    await v.getByText("Start", { exact: true }).filter({ visible: true }).first().waitFor();
    await tapNext(v);
    result.visitor = await measure(v.mainFrame(), t);
  } finally { await v.context().close(); }
  if (t.label === skip) {
    result.canvas = await measure(await canvas(p, width), t);
    result.preview = await measure(await preview(p, width), t);
    await closePreview(p);
    const playing = await play(p, t.section, t.quote, t.funnel, width);
    try { result.play = await measure(playing.frame, t); } finally { playing.stop(); }
  }
  return result;
}

function checkDrawings(values: Awaited<ReturnType<typeof readings>>, mode: string, untouched?: number) {
  console.log("T83.1", mode, values);
  for (const [where, m] of Object.entries(values)) {
    const wanted = mode === fit ? m.contents : mode === full ? m.available : Math.min(m.available, 320);
    expect.soft(m.available, where).toBeGreaterThan(0);
    expect.soft(m.contents, where + " intrinsic width").toBeGreaterThan(0);
    expect.soft(Math.abs(m.before - m.width), where + " still").toBeLessThan(0.1);
    expect.soft(Math.abs(m.width - wanted), `${where}: ${m.width} vs ${wanted}`).toBeLessThanOrEqual(1);
    if (mode === fit) expect.soft(m.width, where).toBeLessThan(m.available);
    if (where === "visitor" && untouched !== undefined)
      expect.soft(Math.abs(m.width - untouched), "visitor restored").toBeLessThanOrEqual(0.5);
  }
}

for (const width of WIDTHS) for (const label of [skip, "App Store", "Google Play", "Copy"]) {
  describe.sequential(`T83.1 ${width} ${label}`, () => {
    let s: Stage, p: Tab, t: Target, original: string | undefined, untouched: number;
    beforeAll(async () => {
      s = await openStage({ usVisitor: true, runtimeAssets: true });
      t = target(s, await setUpWalks(s), label);
      p = await editor(s, width);
      const { options } = await inspect(p, t, true);
      baselineOptions = options;
      baseline = await readings(s, p, t, width);
      untouched = baseline.visitor!.width;
      const other = options.filter(o => o.name && o.name !== fit && o.name !== full);
      expect(other).toHaveLength(1);
      original = other[0]!.name;
      expect(original).toBe("Design default");
    }, process.env.CI ? 180_000 : 60_000);
    afterAll(async () => { await s?.close(); }, 20_000);
    let baselineOptions: Awaited<ReturnType<typeof choices>>, baseline: Awaited<ReturnType<typeof readings>>;

    it("1. The original choice names the untouched width", async () => {
      const options = baselineOptions;
      const other = options.filter(o => o.name && o.name !== fit && o.name !== full);
      original = other.length === 1 ? other[0]!.name : undefined;
      console.log("T83.1 Width", width, label, options);
      const first = baseline;
      untouched = first.visitor!.width;
      checkDrawings(first, "original");
      expect.soft(other, JSON.stringify(options)).toHaveLength(1);
      expect.soft(original).toMatch(/\bdefault\b/i);
      expect.soft(original).toBe("Design default"); // checkDrawings measures the 320 px cap.
      expect(options.filter(o => o.on).map(o => o.name)).toEqual([original]);
    }, process.env.CI ? 180_000 : 60_000);

    for (const [row, name] of [[2, fit], [3, full]] as const) {
      it(`${row}. Save ${name} and reopen Width`, async () => {
        const { options } = await change(p, t, name);
        const picked = options.filter(o => o.on).map(o => o.name);
        expect.soft(picked).toEqual([name]);
        checkDrawings(await readings(s, p, t, width), name);
      }, process.env.CI ? 180_000 : 60_000);

      it(`4. Restore from ${name}`, async () => {
        expect(original, "no named original Width choice").toBeTruthy();
        // A focused restore run must also save and reopen its own starting choice.
        const current = await inspect(p, t);
        const start = current.options.some(o => o.on && o.name === name) ? current : await change(p, t, name);
        expect(start.options.filter(o => o.on).map(o => o.name), "starting selection after reload").toEqual([name]);
        expect(untouched).toBeGreaterThan(0);
        const { options } = await change(p, t, original!);
        expect.soft(options.filter(o => o.on).map(o => o.name)).toEqual([original]);
        checkDrawings(await readings(s, p, t, width), "restored", untouched);
      }, process.env.CI ? 180_000 : 60_000);
    }
  });
}

const offers = ["Oak", "Pine"] as const;
type Offer = typeof offers[number];
async function makePair(s: Stage) {
  const quote = await s.send("POST", "/quotes", {
    quote_name: "Trees", funnel_name: "Trees", activity: "quote_funnel", verticals: ["life"], status: "active",
  });
  const pair = await s.send("POST", "/auctions", {
    auction_name: "Pair", quote_id: s.rowId("leadgen_quotes", quote.public_id), status: "active",
  });
  const ids = {} as Record<Offer, string>;
  for (const name of offers) {
    const period = { count: 4, unit: "week" };
    const product = { key: "new_1", kind: "subscription", addon: false, name: name === "Oak" ? "Basic" : "Plus",
      regular_cents: name === "Oak" ? 2499 : 1999, interval: period, period, provider_ref: "price_" + name, labels: [] };
    const made = await s.send("POST", "/dyn/l8/offers", {
      name, provider: "stripe", mode: "live", status: "active", products: [product], price_lists: [],
      codes: { from_link: false, items: [] }, payment_settings: { identity: "email", plan_source: "offer", ltv: { enabled: false } },
      settings: { currency: { code: "USD", show: "offer", rates: [] }, wallets: { apple_pay: false, google_pay: false, paypal: false },
        labels: [], ltv: { enabled: false, cache_seconds: 0, timeout_ms: 2000 } },
    });
    ids[name] = String(made.id);
  }
  return { id: String(pair.public_id), ids };
}

const saveShares = (p: Page) => button(p, "Save shares");
const saved = (p: Page) => p.getByText(/^\s*[✓✔]?\s*Saved\b/i).filter({ visible: true }).first().waitFor();
const offerLink = (p: Page, name: Offer) => p.getByRole("link", { name, exact: true });
const group = (p: Page, name: Offer) => offerLink(p, name).locator(
  'xpath=ancestor::*[.//input[not(@type="hidden")] and .//button[contains(normalize-space(.),"Remove")]][1]');
const share = (p: Page, name: Offer) => group(p, name).locator('input:not([type=hidden]):visible');

async function enter(p: Page, oak: string, pine: string) {
  await share(p, "Oak").fill(oak);
  await share(p, "Pine").fill(pine);
  await share(p, "Pine").press("Tab");
}
async function numbers(p: Page) {
  return Promise.all(offers.map(name => share(p, name).inputValue()));
}
async function setupShares(p: Tab, id: string) {
  await go(p, `${EDITOR}/admin/leadgen/auction/${id}/edit`);
  await p.locator("button:visible").filter({ hasText: /^\s*Offers\s*$/ }).first().click(); // the split's own tab, not the menu's link
  await button(p, /^Product offers in this split/).click();
  await p.waitForURL(url => url.pathname.endsWith(`/dyn/l8/auctions/${id}`));
  await button(p, "Save shares").waitFor();
  async function commit(press: () => Promise<unknown>) {
    const [reply] = await Promise.all([
      p.waitForResponse(r => r.request().method() !== "GET" && new URL(r.url()).pathname.endsWith("/members")),
      press(),
    ]);
    expect(reply.ok(), `setup save ${reply.status()}`).toBe(true);
    await saved(p);
  }
  for (const name of offers) {
    const picker = p.locator("select:visible").filter({ has: p.locator("option").filter({ hasText: name }) }).first();
    const value = await picker.locator("option").filter({ hasText: name }).first().getAttribute("value");
    await picker.selectOption(value!);
    await commit(() => button(p, /^\+?\s*Add\b/i).click());
    await offerLink(p, name).waitFor();
  }
  await enter(p, "0", "100");
  await commit(() => saveShares(p).click());
  await p.reload();
  await offerLink(p, "Pine").waitFor();
}

// Playwright visibility alone accepts a box outside the window and a number with its first digit clipped.
// Inspect the whole offer before focusing anything. Scroll down only, never bring an x coordinate into view.
async function inSight(p: Page, wanted: string[]) {
  expect.soft(await numbers(p)).toEqual(wanted);
  for (const name of offers) {
    const row = group(p, name);
    expect.soft(await row.getByRole("link", { name: /^(Oak|Pine)$/ }).count(), name).toBe(1);
    const report = await row.evaluate(async (root: any, name) => {
      const doc = root.ownerDocument, w = doc.defaultView;
      const visible = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getClientRects().length;
      const field = [...root.querySelectorAll("input")].find(visible);
      const link = [...root.querySelectorAll("a")].find(e => visible(e) && e.innerText.trim() === name);
      const remove = [...root.querySelectorAll("button")].find(e => visible(e) && /Remove/i.test(e.innerText));
      const parts: [string, any][] = [["offer", link], ["share", field], ["remove", remove]];
      for (const word of ["Stripe", "Live"]) {
        const re = new RegExp("\\b" + word + "\\b", "i");
        const at = [...root.querySelectorAll("*")].reverse().find(e => visible(e) && re.test(e.innerText));
        parts.push([word, at]);
      }
      const issues: string[] = [], boxes: Record<string, number[]> = {};
      // Desktop uses the matching column heading. On phones the heading is clipped
      // and the input cell draws its own label. Check its box along with the input.
      const cell = field.closest("td");
      const heading = cell?.closest("table")?.tHead?.rows[0]?.cells[cell.cellIndex];
      const before = cell && w.getComputedStyle(cell, "::before");
      const shareText = /^Share\s*%$/i;
      const drawn = (css: any) => css.display !== "none" && css.visibility === "visible"
        && Number(css.opacity) > 0 && parseFloat(css.fontSize) > 0 && css.color !== "rgba(0, 0, 0, 0)";
      const hasText = (e: any) => e && visible(e) && drawn(w.getComputedStyle(e)) && shareText.test(e.innerText.trim());
      if (before && drawn(before) && shareText.test(before.content.replace(/^["']|["']$/g, "")))
        parts.push(["Share %", cell]);
      else if (hasText(cell)) parts.push(["Share %", cell]);
      else if (hasText(heading)) parts.push(["Share %", heading]);
      else issues.push("missing visible Share % label");
      const bottom = Math.max(...parts.filter(([, e]) => e).map(([, e]) => e.getBoundingClientRect().bottom));
      if (bottom > w.innerHeight) {
        w.scrollBy({ top: Math.ceil(bottom - w.innerHeight + 12), behavior: "instant" });
        await new Promise<void>(resolve => w.requestAnimationFrame(() => resolve()));
      }
      for (const [what, e] of parts) {
        if (!e || !visible(e)) { issues.push(what + " missing"); continue; }
        const r = e.getBoundingClientRect();
        boxes[what] = [r.left, r.top, r.right, r.bottom];
        if (r.left < -0.5 || r.top < -0.5 || r.right > w.innerWidth + 0.5 || r.bottom > w.innerHeight + 0.5)
          issues.push(what + " outside viewport");
        for (let a = e.parentElement; a && a !== doc.body; a = a.parentElement) {
          const css = w.getComputedStyle(a), b = a.getBoundingClientRect();
          if (css.overflowX !== "visible" && (r.left < b.left - 0.5 || r.right > b.right + 0.5))
            issues.push(what + " clipped horizontally");
          if (css.overflowY !== "visible" && (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5))
            issues.push(what + " clipped vertically");
          if (a.scrollLeft) issues.push("horizontal scroll");
        }
        const front = doc.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        if (!e.contains(front)) issues.push(what + " covered");
        if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth) issues.push(what + " overflows");
      }
      if (w.scrollX) issues.push("window scrolled sideways");
      const ctx = doc.createElement("canvas").getContext("2d"), css = w.getComputedStyle(field);
      ctx.font = css.font || css.fontSize + " " + css.fontFamily;
      const room = field.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight);
      const digits = ctx.measureText(field.value).width;
      if (room < digits || field.scrollLeft) issues.push("digits clipped");
      return { boxes, room, digits, issues };
    }, name);
    console.log("T83.2", name, report);
    expect.soft(report.issues, name).toEqual([]);
    expect.soft(await share(p, name).isEditable(), name).toBe(true);
    expect.soft(await button(row, /Remove/i).isEnabled(), name).toBe(true);
  }
}

for (const width of WIDTHS) describe.sequential(`T83.2 ${width}`, () => {
  let s: Stage, p: Tab, pair: Awaited<ReturnType<typeof makePair>>;
  const replies: { status: number; body: string }[] = [];
  const writes = () => p.sent.filter(r => /\/members(?:\?|$)/.test(r.path));
  beforeAll(async () => {
    s = await openStage({ seedOffers: false, hasTouch: true });
    pair = await makePair(s);
    p = await editor(s, width);
    await p.addInitScript(() => { (globalThis as Obj).history.scrollRestoration = "manual"; });
    await setupShares(p, pair.id);
    p.sent.length = 0;
    s.hook.beforeReply = async (request, response) => {
      if (writes().includes(request)) replies.push({ status: response.status, body: await response.text() });
    };
  }, process.env.CI ? 180_000 : 60_000);
  afterAll(async () => {
    if (p) console.log("T83.2", width, writes(), replies);
    await s?.close();
  }, 20_000);

  it(`${width === 390 ? 1 : 2}. The initial 0 and 100 are in sight before focus`, async () => {
    await inSight(p, ["0", "100"]);
  }, 20_000);

  it("3. Swapping the shares does not save", async () => {
    await enter(p, "100", "0");
    expect(await numbers(p)).toEqual(["100", "0"]);
    await p.waitForTimeout(300);
    expect(writes()).toHaveLength(0);
  }, 20_000);

  it("4. Two taps at the same spot send exactly one save", async () => {
    const record = s.hook.beforeReply!;
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    s.hook.beforeReply = async (request: Sent, response) => {
      await record(request, response);
      if (writes().includes(request)) await held;
    };
    try {
      const save = saveShares(p);
      await save.scrollIntoViewIfNeeded();
      const rect = (await save.boundingBox())!;
      const tap = () => p.touchscreen.tap(rect.x + rect.width / 2, rect.y + rect.height / 2);
      await tap();
      await expect.poll(() => replies.length, { timeout: 5000 }).toBeGreaterThan(0);
      expect.soft(await save.isDisabled()).toBe(true);
      await tap();
      await p.waitForTimeout(200);
      expect(writes()).toHaveLength(1);
      const [one] = writes();
      expect(one!.path.split("?")[0]).toBe(`/api/admin/leadgen/dyn/l8/auctions/${pair.id}/members`);
      const body = JSON.parse(one!.body);
      expect(body.members).toHaveLength(2);
      expect(body.members.map((m: Obj) => [m.offer, m.share])).toEqual(
        expect.arrayContaining([[pair.ids.Oak, 100], [pair.ids.Pine, 0]]));
    } finally {
      release();
      s.hook.beforeReply = record;
    }
  }, 20_000);

  it("5. The reply says Saved and both new numbers are in sight", async () => {
    await saved(p);
    expect.soft(writes()).toHaveLength(1);
    expect.soft(replies.map(r => r.status)).toEqual([expect.any(Number)]);
    expect.soft(replies[0]?.status).toBeGreaterThanOrEqual(200);
    expect.soft(replies[0]?.status).toBeLessThan(300);
    await inSight(p, ["100", "0"]);
  }, 20_000);

  it("6. Reload keeps 100 and 0", async () => {
    await p.reload();
    await offerLink(p, "Pine").waitFor();
    expect(await numbers(p)).toEqual(["100", "0"]);
    expect(writes()).toHaveLength(1);
  }, 20_000);

  it("7. Two zeros explain the error once and cannot replace the saved split", async () => {
    await enter(p, "0", "0");
    expect(await numbers(p)).toEqual(["0", "0"]);
    await saveShares(p).click();
    const positive = /(?:above|over|greater than|more than|higher than|>)\s*(?:0|zero)|positive|non[- ]?zero|at least (?:1|one)\s*%/i;
    const message = p.getByText(positive).filter({ visible: true });
    await message.first().waitFor();
    const messages = (await message.allInnerTexts()).map(normalize);
    expect.soft(messages).toHaveLength(1);
    expect.soft(messages[0]).toMatch(/share/i);
    expect.soft(messages[0]!.split(/[.!?]+(?:\s+|$)/).filter(Boolean)).toHaveLength(1);
    await p.reload();
    await offerLink(p, "Pine").waitFor();
    expect(await numbers(p)).toEqual(["100", "0"]);
  }, 20_000);
});
