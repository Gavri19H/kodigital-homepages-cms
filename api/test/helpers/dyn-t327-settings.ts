// T327 B: one draft quote with one funnel, "East", and its Settings open in two windows. Two windows are two pages of the stage.
import type { Page } from "playwright";
import { EDITOR, next, openStage, words } from "./t39-stage";
import { LINE, LOST } from "./dyn-t278";
import { THEME } from "./t41-stage";
export { LINE, LOST };
export const REFUSED = "Not saved. Try again.";
export type Obj = Record<string, any>;
export type Width = 390 | 1280;
export const TRIAL = { timeout: 80_000 };
export const PIXEL = "123456789012345", PIXEL2 = "543210987654321";

export interface Row { name: string; id: string; tick?: boolean; at: "version" | "funnel"; column: string; from: string | boolean; to: string | boolean; again: string | boolean }
/** Every setting the Settings panel saves, where it is stored, and what is put there. The two selects get their values from the page. */
export const ROWS: Row[] = [
  { name: "Base visual design", id: "lg-funnel-design", at: "version", column: "funnel_design_id", from: "", to: "", again: "" },
  { name: "Auction", id: "lg-auction-id", at: "version", column: "auction_id", from: "", to: "", again: "" },
  { name: "Show it", id: "lg-lander-enabled", tick: true, at: "version", column: "lander_enabled", from: false, to: true, again: false },
  { name: "As a pop-up", id: "lg-lander-popup", tick: true, at: "version", column: "lander_cta_json", from: false, to: true, again: false },
  { name: "Headline", id: "lg-lander-headline", at: "version", column: "lander_headline", from: "Good morning", to: "Here", again: "Later" },
  { name: "Subheadline", id: "lg-lander-sub", at: "version", column: "lander_subheadline", from: "", to: "Under it", again: "Under that" },
  { name: "Picture", id: "lg-lander-hero", at: "version", column: "lander_hero_media_url", from: "", to: "/media/t327.png", again: "/media/t327-b.png" },
  { name: "Facebook pixel ID", id: "lg-funnel-meta-pixel", at: "funnel", column: "meta_pixel_id", from: "", to: PIXEL, again: PIXEL2 },
  { name: "Check for bots", id: "lg-funnel-bot-check", tick: true, at: "funnel", column: "bot_check", from: false, to: true, again: false },
  { name: "Show earlier answers", id: "lg-show-prior-answers", tick: true, at: "funnel", column: "show_prior_answers", from: false, to: true, again: false },
];
/** The rows that go in pairs into two windows. Base visual design isn't among them: the product has one design, so its list has one entry and nothing else can be saved. */
export const PAIRS = ROWS.filter(r => r.name !== "Base visual design");
export const row = (name: string) => ROWS.find(r => r.name === name)!;

/** One case: every check prints its line, all run, then the case fails with the wrong ones. */
export function book(name: string, width: Width) {
  const wrong: string[] = [];
  const show = (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x) ?? String(x)).slice(0, 260);
  return {
    say(what: string, ok: unknown, wanted: unknown, saw: unknown) {
      const line = `T327 | ${name} | ${what} ${width} | wanted ${show(wanted)} | saw ${show(saw)} | `;
      process.stdout.write((ok ? line + "ok" : "WRONG: " + line + "WRONG") + "\n");
      if (!ok) wrong.push(`${what}: wanted ${show(wanted)}, saw ${show(saw)}`);
    },
    notHere(why: string) { process.stdout.write(`T327 | ${name} | NOT HERE: ${why} ${width}\n`); },
    end() { if (wrong.length) throw new Error(`${name} ${width}: ${wrong.length} wrong\n${wrong.join("\n")}`); },
  };
}

export async function open(width: Width) {
  const s = await openStage({ runtimeAssets: true, seedOffers: false, hasTouch: width === 390, usVisitor: true });
  const close = async () => { try { await s.close(); } finally { s.db.close(); } };
  try {
    const page1 = await s.section("Details", [words("Details", 1), next(1)], { activity: "Insurance", vertical: "Home" });
    const q = await s.send("POST", "/quotes", { quote_name: "Cover", funnel_name: "East", status: "draft", activity: "Insurance", verticals: ["Home"] }) as Obj;
    const funnel = q.funnels[0].public_id as string, version = q.funnels[0].variants[0].public_id as string;
    await s.pages(version, [page1]);
    await s.send("PUT", `/variants/${version}`, { lander_headline: "Good morning" });
    for (const auction_name of ["Local", "Wide"]) await s.send("POST", "/auctions", { auction_name, quote_id: q.id, auction_type: "static" });
    const stored = (v = version, f = funnel) => ({
      version: s.db.prepare("SELECT * FROM leadgen_funnel_variants WHERE public_id = ?").get(v) as Obj,
      funnel: s.db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(f) as Obj,
    });
    return { s, width, q, quote: q.public_id as string, funnel, version, stored, close };
  } catch (e) { await close(); throw e; }
}
export type Stage = Awaited<ReturnType<typeof open>>;

/** What is stored for one setting, in the words of the panel. */
export function kept(st: Stage, r: Row, v?: string, f?: string): string | boolean {
  const all = st.stored(v, f), x = (r.at === "version" ? all.version : all.funnel)?.[r.column];
  if (r.name === "As a pop-up") return JSON.parse(x || "{}")?.dynamic_popup === true;
  return r.tick ? x === 1 : x == null ? "" : String(x);
}

export interface Win { page: Page; writes: { method: string; path: string; body: string; match?: string; status: number }[] }
export async function win(st: Stage): Promise<Win> {
  const page = await st.s.open(st.width, st.width === 390 ? 844 : 900) as Page;
  page.setDefaultTimeout(6000);
  const writes: Win["writes"] = [];
  const own = (u: string) => /\/api\/admin\/leadgen\/(variants|funnels)\/[^/]+(\/theme)?$/.test(new URL(u).pathname);
  page.on("request", r => { if (r.method() !== "GET" && own(r.url())) writes.push({ method: r.method(), path: new URL(r.url()).pathname, body: r.postData() ?? "", match: r.headers()["if-match"], status: 0 }); });
  page.on("response", r => { const w = r.request().method() !== "GET" && writes.filter(x => x.body === (r.request().postData() ?? "")).at(-1); if (w) w.status = r.status(); });
  // The question about other Facebook tracking is asked at Conversions, which this stage does not have.
  await page.route(/double-count-check/, r => r.fulfill({ status: 200, contentType: "application/json", body: '{"warnings":[]}' }));
  await page.goto(`${EDITOR}/admin/leadgen/quotes/${st.quote}/edit`, { timeout: 15000 });
  await settings(page);
  return { page, writes };
}
export const PANEL = "[data-funnel-settings]", SAVE = `${PANEL} [data-funnel-settings-save]`;
export async function settings(page: Page) {
  const tab = (n: string) => page.locator("[data-insp-tab-btn]").filter({ hasText: new RegExp(`^\\s*${n}\\s*$`) }).filter({ visible: true }).first();
  await tab("Settings").click({ timeout: 10000 });
  if (!await page.locator(SAVE).waitFor({ state: "visible", timeout: 2000 }).then(() => true, () => false)) { await tab("Pages").click(); await tab("Settings").click(); }
  if (!await page.locator(SAVE).waitFor({ state: "visible" }).then(() => true, () => false)) throw new Error("FINDING: the tab Settings shows no panel, also after Pages and back");
  for (const fold of ["lander", "tracking"]) {
    const d = page.locator(`${PANEL} [data-fs-fold="${fold}"]`);
    if (await d.getAttribute("open") === null) await d.locator("summary").click();
  }
}
export async function reload(w: Win) { await w.page.reload({ timeout: 15000 }); await settings(w.page); }
export const put = async (page: Page, r: Row, v: string | boolean) => {
  const at = page.locator("#" + r.id);
  if (r.tick) return at.setChecked(v as boolean);
  if (r.name === "Picture") return at.evaluate((e: any, x) => { e.value = x; e.dispatchEvent(new Event("input", { bubbles: true })); e.dispatchEvent(new Event("change", { bubbles: true })); }, v);
  return (await at.evaluate((e: any) => e.tagName)) === "SELECT" ? void await at.selectOption(v as string) : at.fill(v as string);
};
export const get = (page: Page, r: Row): Promise<string | boolean> => page.locator("#" + r.id).evaluate((e: any, tick) => tick ? e.checked : e.value, !!r.tick);
export const says = (page: Page) => page.evaluate("document.body.innerText") as Promise<string>;
export const lineIn = async (page: Page) => (await says(page)).includes(LINE);
/** Press Save in the panel, say Use or Clear when the pixel is asked, and wait until the page rests.
 *  After a stored Save the page isn't loaded again: it draws the funnel anew, the panel is a new one and its folds are closed. The way back is the operator's: the tab Settings, then the fold.
 *  true = drawn anew and open again, false = a line stands and the panel is the old one. */
export async function press(w: Win, how: { yes?: boolean; twice?: boolean } = {}) {
  const { page } = w, origin = await page.evaluate("performance.timeOrigin");
  await page.evaluate(`document.querySelector('${PANEL}').t327Old = true`);
  await page.locator(SAVE).click(how.twice ? { clickCount: 2 } : {});
  const ask = page.locator("dialog[open]").getByRole("button", { name: /^(Use|Clear)$/ });
  const end = Date.now() + 20_000; let busy = Date.now();
  for (;;) {
    if (how.yes !== false && await ask.isVisible().catch(() => false)) await ask.click().catch(() => {});
    const now = await page.evaluate(`(() => { const p = document.querySelector('${PANEL}'); return { origin: performance.timeOrigin, ready: document.readyState === "complete", fresh: !!p && !p.t327Old, off: !!document.querySelector('${SAVE}')?.disabled,
      line: document.querySelector('${PANEL} [data-fs-error]:not([hidden])')?.textContent || (document.body.innerText.includes(${JSON.stringify(LINE)}) ? "line" : "") }; })()`).catch(() => null) as Obj | null;
    const asked = await ask.isVisible().catch(() => false);
    if (now && now.ready && (now.origin !== origin || now.fresh) && !asked) { await settings(page); return true; }
    if (now && now.line && !now.off && !asked) return false;
    if (!now || now.off || asked) busy = Date.now();
    // Nothing runs, no line, and nothing was drawn anew for 3 s: there was nothing to save.
    if (Date.now() - busy > 3000 || Date.now() > end) { await settings(page); return false; }
    await page.waitForTimeout(80);
  }
}
/** Hold one window's Save between its read and its write; the other one runs whole in between. */
export function between(st: Stage, path: RegExp, other: () => Promise<unknown>) {
  const seen = { held: false };
  st.s.hook.gate = async ({ method, path: at, sql }) => {
    if (method === "GET" || !path.test(at) || !/^\s*(INSERT|UPDATE|REPLACE|DELETE)\b/i.test(sql)) return;
    st.s.hook.gate = null; seen.held = true;
    await other();
  };
  return seen;
}
/** The line that stands in the panel or in a message of the page, "" when none does. */
export const look = (page: Page) => page.evaluate(`[...new Set([...document.querySelectorAll('${PANEL} [data-fs-error], [role=alert], #lg-quote-error')].filter(e => e.checkVisibility() && e.innerText.trim()).map(e => e.innerText.trim()))].join(" | ")`) as Promise<string>;

/** East's version B with a theme of its own (the page lets only a version that isn't the first have one), open at Look, Theme. The version's switch stands on "for this variant" because it has overrides. */
export async function openTheme(st: Stage) {
  const themes: string[] = [];
  for (const name of ["Harbour", "Meadow", "Night"]) themes.push(String((await st.s.send("POST", "/themes", { name, ...THEME }) as Obj).item.id));
  const version = await versionB(st);
  await st.s.send("PUT", `/variants/${version}`, { frame_overrides_json: { theme_id: themes[0] } });
  const page = await st.s.open(st.width, st.width === 390 ? 844 : 900) as Page;
  page.setDefaultTimeout(6000);
  await page.goto(`${EDITOR}/admin/leadgen/quotes/${st.quote}/edit?variant=${version}`, { timeout: 15000 });
  const tab = (n: RegExp) => page.locator("[data-insp-tab-btn], [role=tab]").filter({ hasText: n }).filter({ visible: true }).first();
  await tab(/^\s*Look\s*$/).click({ timeout: 10000 });
  const select = page.locator("#lg-theme-preset-select");
  if (await tab(/^\s*Themes?\s*$/).isVisible().catch(() => false)) await tab(/^\s*Themes?\s*$/).click();
  const unfold = (css: string) => page.evaluate(`(() => { for (let d = document.querySelector('${css}')?.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; })()`);
  await unfold("#lg-theme-preset-select");
  await page.waitForFunction(`document.querySelector('#lg-theme-preset-select option[value="${themes[1]}"]')`);
  const own = page.locator('[data-override-group="theme"][value="override"]');
  await unfold('[data-override-group="theme"][value="override"]');
  if (await own.count() && !await own.isChecked()) await own.evaluate((e: any) => e.click());
  /** Pick a theme and press Apply; back when the page rests. */
  const apply = async (id: string) => {
    const before = await page.evaluate("performance.timeOrigin");
    await select.selectOption(id); await page.locator("#lg-theme-preset-apply").click();
    await page.waitForFunction(`(performance.timeOrigin !== ${before} && document.readyState === "complete") || !document.getElementById("lg-theme-preset-apply").disabled`, undefined, { timeout: 9000 }).catch(() => {});
    await page.waitForTimeout(300);
  };
  return { page, version, themes, apply };
}

/** The newest version of another funnel than East: the copy's. */
export const copied = (st: Stage) => String((st.s.db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id WHERE f.public_id <> ? ORDER BY v.id DESC LIMIT 1").get(st.funnel) as Obj | undefined)?.public_id);
/** East's version B, as the A/B tab makes it: a running test with half of the visitors each. */
export async function versionB(st: Stage) {
  const b = await st.s.send("POST", `/variants/${st.version}/fork`, { arm: { share_bp: 5000, start: true } }) as Obj;
  return String(b.public_id ?? b.variant?.public_id);
}

/** The funnel live at one.test with its lander as a pop-up (a page of the new engine shows the Headline only there), and what a visitor's first page says there. */
export async function visitor(st: Stage) {
  await st.s.send("PUT", `/variants/${st.version}`, { lander_enabled: true, lander_cta_json: { dynamic_popup: true } });
  st.s.db.prepare("UPDATE leadgen_quotes SET status = 'active' WHERE public_id = ?").run(st.quote);
  st.s.db.prepare("UPDATE leadgen_funnels SET status = 'active' WHERE public_id = ?").run(st.funnel);
  st.s.link("one", st.quote, "cover");
  return async () => {
    const page = await st.s.open(st.width, st.width === 390 ? 844 : 900) as Page;
    try { await page.goto("https://one.test/lg/cover", { timeout: 15000 }); await page.waitForTimeout(500); return await says(page); } finally { await page.close(); }
  };
}
