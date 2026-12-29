// T40.4: a connection's last sends, the moments nobody listens to, and shares that split visitors and stick. Written from
// the page alone, before any product code of it was read. visitor00/01/02 fall into 145, 7418 and 3259 of 10,000 (SETUP).
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { plan, unfold, cell, edit, post, POST, reads, say, split, startT40, type Page, type Quote } from "./helpers/dyn-t40-kit";

const T = 120_000, LONG = "event_with_a_name_of_exactly_sixty_letters_".padEnd(60, "x"), HEADS = ["Time (UTC)", "Moment", "Event", "Answer", "Reason", "Test"];
let t: Awaited<ReturnType<typeof startT40>>, page: Page, q: Quote, s: Awaited<ReturnType<typeof split>>;
const START = Date.UTC(2026, 11, 1, 10, 0, 0), name = (i: number) => i === 51 ? LONG : "try_" + String(i).padStart(2, "0");
beforeAll(async () => {
  t = await startT40(); q = await t.funnel(); t.put(q, [post], [cell("screen_seen", "look")]); s = await split(t, q);
  const put = t.db.prepare("INSERT INTO leadgen_dyn_send_log (quote_id, connector_id, moment, event, outcome, http_status, reason, attempt, test, created_at) VALUES (?,?,?,?,?,?,?,1,?,?)");
  for (let i = 1; i <= 51; i++) put.run(q.num, POST, "screen_seen", name(i), i === 51 ? "refused" : i === 50 ? "retrying" : "accepted", i === 51 ? 400 : i === 50 ? null : 200, i === 51 ? "HTTP 400" : i === 50 ? "timeout" : null, i === 51 ? 1 : 0, START + i * 61_007);
}, T);
afterAll(async () => { await t?.close(); }, 30_000);
beforeEach(async () => { await page?.context().close().catch(() => {}); page = await t.operator(); });
const open = async () => { await t.connectors(page, q); await edit(page, "Post"); await unfold(page, "Test"); await page.waitForTimeout(700); };
/** The rows of the sends table: cell text, or, on a phone, with the label that is drawn before it. */
const sends = () => page.evaluate(() => {
  const d = (globalThis as any).document, w = globalThis as any, table = [...d.querySelectorAll("[data-l11-send-log]")].filter((x: any) => /Last 50 sends/.test(x.innerText)).map((x: any) => x.querySelector("table")).find((x: any) => x?.checkVisibility());
  if (!table) return null;
  const heads = [...table.querySelectorAll("thead th")].filter((x: any) => x.checkVisibility() && x.getBoundingClientRect().width > 2 && x.getBoundingClientRect().height > 2).map((x: any) => x.textContent.trim());
  const rows = [...table.querySelectorAll(":scope > tbody > tr")].map((r: any) => [...r.children].map((c: any) => { const b = c.getBoundingClientRect(), before = w.getComputedStyle(c, "::before").content; return { label: /^"/.test(before) ? before.slice(1, -1) : "", text: c.innerText.replace(/\s+/g, " ").trim(), shown: c.checkVisibility() && b.width > 1, left: b.left, right: b.right, fits: c.scrollWidth <= c.clientWidth + 1 }; }));
  const wide: string[] = []; for (let e = table; e; e = e.parentElement) if (e.scrollWidth > e.clientWidth + 1 && e.clientWidth) wide.push(`${e.tagName} ${e.clientWidth} of ${e.scrollWidth}`);
  return { heads, rows, wide, page: d.documentElement.scrollWidth - w.innerWidth };
}) as Promise<any>;

describe("T40.4", () => {
  it("row 1: at 1280 Post's last 50 attempts stand in a table, newest first", async () => {
    await open(); const got = await sends(); say("4.1", { heads: got.heads, first: got.rows.slice(0, 3).map((r: any) => r.map((c: any) => c.text)), n: got.rows.length });
    expect(got.heads).toEqual(HEADS); expect(got.rows.map((r: any) => r[2].text)).toEqual(Array.from({ length: 50 }, (_, i) => name(51 - i)));
    const row = (i: number) => got.rows[i].map((c: any) => c.text).join(" | "); expect(row(0)).toMatch(/Refused.*HTTP 400.*Test|Refused.*HTTP 400.*Yes/); expect(row(1)).toMatch(/timeout|did not answer|no answer|timed out/i); expect(row(2)).toMatch(/Accepted/); // the page asks for no 200 beside it
  }, T);

  it("row 2: all moments but Screen seen are listed as not wired", async () => {
    await open(); const sum = page.locator("summary:visible", { hasText: /not wired/ }); const head = await sum.innerText(); await sum.click(); await page.waitForTimeout(300);
    const list = (await sum.locator("xpath=..").innerText()).split("\n").map((x) => x.trim()).filter((x) => x && x !== head.trim()); await page.locator("[data-l11-cancel]:visible").first().click(); await plan(page);
    const grid = (await page.locator('[aria-label^="Add cell for "][aria-label$=" and Post"]').evaluateAll((e) => e.map((x: any) => x.ariaLabel.slice(13, -9)))) as string[]; say("4.2", { head, list });
    expect(list).toContain("Checkout opened"); expect(list.filter((x) => /^Screen seen/.test(x))).toEqual([]); expect(list.filter((x) => /^Quote started/.test(x)), "Quote started").toHaveLength(1); expect(list.filter((x) => /^Funnel started/.test(x)), "Funnel started").toEqual([]);
    expect(list.length).toBe(grid.length - 1);
  }, T);

  for (const width of [390, 360]) it(`row 3 at ${width}: the same sends with their labels, nothing to scroll sideways`, async () => {
    await page.context().close(); page = await t.operator(width); await open(); const got = await sends(), first = got.rows[0].filter((c: any) => c.shown && c.text);
    say("4.3 " + width, { n: got.rows.length, first, second: got.rows[1].filter((c: any) => c.shown).map((c: any) => [c.label, c.text]), wide: got.wide, page: got.page });
    expect(got.rows.map((r: any) => r[2].text)).toEqual(Array.from({ length: 50 }, (_, i) => name(51 - i)));
    expect(first.map((c: any) => c.label.replace(/[:\s]+$/, ""))).toEqual(HEADS); expect(first.map((c: any) => c.text).join(" | ")).toMatch(/Refused.*HTTP 400/);
    for (const c of first) { expect(c.left).toBeGreaterThanOrEqual(0); expect(c.right).toBeLessThanOrEqual(width); expect(c.fits, c.text).toBe(true); } expect(got.wide).toEqual([]); expect(got.page).toBeLessThanOrEqual(0);
    for (const r of got.rows) for (const c of r) if (c.shown && !c.text) expect.soft(c.label, "a label without a value").toBe("");
  }, T);

  it("row 4: + Add bucket opens one share without rules, and says how to split offers", async () => {
    await page.goto(s.lead); await page.waitForTimeout(700); await page.locator('[data-insp-tab-btn="Who goes where"]:visible').click(); await page.locator("[data-bucket-add]:visible").click(); await page.waitForTimeout(500);
    const shares = await page.locator("[data-bk-share-pct]:visible").evaluateAll((e) => e.map((x: any) => x.value)), words = await reads(page, /own share|no conditions/i); say("4.4", { shares, words }); expect(shares).toEqual(["100"]);
    expect(words.join(" ")).toMatch(/no conditions/i); expect(words.join(" ")).toMatch(/give each offer its own share.*rule that shows only that offer/i);
    await page.locator("#lg-bk-cancel:visible").click(); await page.waitForTimeout(300); expect(await page.locator("[data-bk-share-pct]:visible").count()).toBe(0);
  }, T);

  const shares = () => page.locator("[data-l8-member] input[type=number]:visible");
  const openShares = async () => { await page.goto(s.shares); await page.waitForTimeout(800); };
  const setShares = async (v: Record<string, string>) => { for (const [n, x] of Object.entries(v)) await page.locator(`[data-l8-member="${n === "A" ? s.A : s.B}"] input[type=number]`).fill(x); await page.locator("button[type=submit]:visible", { hasText: "Save shares" }).click(); await page.waitForTimeout(900); };
  async function tryAll(keys: string[]) {
    await openShares(); await page.locator('[data-insp-tab-btn="Try a visitor"]:visible').click(); await page.waitForTimeout(300); const got: Record<string, string> = {};
    for (const k of keys) { await page.locator("#l8-visitor").fill(k); await page.locator("#l8-try-form button[type=submit]:visible").click(); await page.waitForTimeout(700); got[k] = (await reads(page, /\(Stripe\)|Selected/))[0]?.slice(0, 1) ?? "none"; }
    return got;
  }
  const KEYS = ["visitor00", "visitor01", "visitor02"];
  it("row 5: A and B at 50 each are stored; the help explains percentages and the same offer", async () => {
    await openShares(); for (const n of ["A", "B"]) { const box = page.locator("#l8-product-offer"); const at = await box.locator("option").allInnerTexts(); await box.selectOption({ index: at.findIndex((x) => x.trim().startsWith(n)) }); await page.locator("#l8-add").click(); await page.waitForTimeout(500); }
    await setShares({ A: "50", B: "50" }); await openShares(); const words = await reads(page, /Share %|same offer/i), now = await shares().evaluateAll((e) => e.map((x: any) => x.value)); say("4.5", { words, now });
    expect(now).toEqual(["50", "50"]); expect(words.join(" ")).toMatch(/Share % splits the visitors\./); expect(words.join(" ")).toMatch(/Each keeps the same offer until the shares change\./);
  }, T);
  it("row 6: at 50/50 visitor00 and 02 get the smaller offer ID, 01 the larger, also in reverse after a reload", async () => {
    const want = { visitor00: s.small, visitor01: s.large, visitor02: s.small }, one = await tryAll(KEYS), two = await tryAll([...KEYS].reverse()); say("4.6", { small: s.small, one, two }); expect(one).toEqual(want); expect(two).toEqual(want);
  }, T);
  const now = () => page.locator("[data-l8-member]").evaluateAll((e) => Object.fromEntries(e.map((x: any) => [x.querySelector("a").textContent.trim(), x.querySelector("input").value]))) as Promise<Record<string, string>>;
  it("row 7: with 1 and 3 the bar says 25 % and 75 % and only visitor00 gets the smaller ID", async () => {
    await openShares(); await setShares({ [s.small]: "1", [s.large]: "3" }); await openShares(); const bar = await page.locator("#l8-share-bar").innerText(), got = await tryAll(KEYS); say("4.7", { bar, got });
    expect(bar).toMatch(new RegExp(`${s.small} · 25 ?%`)); expect(bar).toMatch(new RegExp(`${s.large} · 75 ?%`)); expect(got).toEqual({ visitor00: s.small, visitor01: s.large, visitor02: s.large });
  }, T);
  it("row 8: 0 and 0 is refused and asks for a positive share; 1 and 3 stay", async () => {
    await openShares(); await setShares({ [s.small]: "1", [s.large]: "3" }); await setShares({ A: "0", B: "0" }); const words = await reads(page, /above 0|positive|at least one/i); say("4.8", words); expect(words.length).toBeGreaterThan(0);
    await openShares(); expect(await now()).toEqual({ [s.small]: "1", [s.large]: "3" });
  }, T);

  it("row 9: when the sends can't be loaded Post says so and the moments remain", async () => {
    await page.route(/\/sends(\?|$)/, (r) => r.fulfill({ status: 503, contentType: "application/json", body: "{}" })); await open(); const words = await reads(page, /could not load|sends/i), left = await reads(page, /not wired/); say("4.9", { words, left });
    expect(words.join(" ")).toContain("Could not load. Retry."); expect(left.length).toBeGreaterThan(0);
  }, T);
});
