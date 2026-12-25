// SAVE-ROUTES-24, the pages' half: a window opened before someone else's save never puts their old values back.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Page } from "playwright";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { withOpened } from "./helpers/rule-opened";
import { env } from "./helpers/x06-a2-sqlite";

const ORIGIN = "https://studio.test/admin/leadgen", SHOTS = process.env.X1_SHOTS, RELOAD = /Reload/;
let editor: Editor, page: Page, quote: string;
beforeAll(async () => { editor = await startEditor(); ({ page } = editor); quote = editor.ids.quote; page.on("dialog", d => void d.accept()); }, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

async function api(method: string, path: string, body?: unknown): Promise<Obj> {
  const res = await editor.call(method, path, await withOpened(env(editor.db).DB, method, path, body));
  expect(res.status, `${method} ${path}: ${res.text}`).toBeLessThan(300);
  return JSON.parse(res.text);
}
async function open(tab: string, width = 1280) {
  await page.setViewportSize({ width, height: 1000 });
  await page.goto(`${ORIGIN}/quotes/${quote}/edit#tab=${tab}`);
  await page.reload();
}
const click = (selector: string) => page.locator(selector).first().evaluate(el => (el as unknown as { click(): void }).click());
const fill = (selector: string, value: string) => page.locator(selector).first().evaluate((el, v) => {
  const field = el as unknown as { value: string; dispatchEvent(e: unknown): void };
  field.value = v;
  for (const type of ["input", "change"]) field.dispatchEvent(new Event(type, { bubbles: true }));
}, value);
const shot = async (name: string) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/older-${name}.png` }); };

it.each([1280, 390])("Pop-ups at %i: an older window is refused in words, keeps its draft, and loses nothing", async width => {
  const path = `/dyn/l7/settings?quote=${quote}`, status = page.locator("[data-l7-status]");
  await open("dyn-popups", width);
  await page.locator('[data-l7-rows] select[name="once"]').first().waitFor({ state: "attached" });
  const { rules } = await api("GET", path) as { rules: Obj[] };
  const theirs = rules.map((rule, i) => i === 1 ? { ...rule, once: !rule.once } : rule);
  await api("PUT", path, { rules: theirs });
  const once = '[data-l7-rows] select[name="once"]';
  const other = await page.locator(once).first().evaluate(el => { const s = el as unknown as { value: string; options: { value: string }[] }; return Array.from(s.options).map(o => o.value).find(v => v !== s.value)!; });
  await fill(once, other);
  await click("[data-l7-save]");
  await expect.poll(() => status.innerText()).toMatch(RELOAD);
  await status.scrollIntoViewIfNeeded();
  await shot(`popups-${width}`);
  expect((await api("GET", path)).rules).toEqual(theirs);
  expect(await page.locator(once).first().inputValue()).toBe(other);
  // After a reload the same person saves twice in a row.
  await open("dyn-popups", width);
  await page.locator(once).first().waitFor({ state: "attached" });
  for (const value of [other, await page.locator(once).first().inputValue()]) {
    await fill(once, value);
    const [res] = await Promise.all([page.waitForResponse(r => r.request().method() === "PUT").catch(() => null), click("[data-l7-save]")]);
    if (res) expect(res.status()).toBe(200);
  }
}, 90_000);

it("Connections: an older window never wipes a connection added since", async () => {
  const path = `/dyn/l11/quotes/${quote}/connectors`, status = page.locator("[data-l11-status]");
  const area = await api("GET", path), ID: Obj = { hook_one: "11111111-1111-4111-8111-111111111111", hook_two: "22222222-2222-4222-8222-222222222222" };
  const names = async () => (await api("GET", path)).connectors.map((c: Obj) => c.name);
  const hook = (name: string) => ({ id: ID[name], name, kind: "web", web: { method: "POST", url: "https://example.com/" + name, headers: [], body: "json" } });
  await api("PUT", path, { ...area, connectors: [hook("hook_one")] });
  await open("dyn-connectors");
  await page.locator(`[data-l11-card="${ID.hook_one}"]`).waitFor({ state: "attached" });
  await api("PUT", path, { ...area, connectors: [hook("hook_one"), hook("hook_two")] });
  await click(`[data-l11-card="${ID.hook_one}"] [data-l11-remove]`);
  await click(".studio-confirm .is-main"); // the question before a removal
  await click("[data-l11-save]");
  await expect.poll(() => status.innerText()).toMatch(RELOAD);
  await shot("connections");
  expect(await names()).toEqual(["hook_one", "hook_two"]);
  await open("dyn-connectors");
  for (const id of ["hook_one", "hook_two"]) {
    await click(`[data-l11-card="${ID[id]}"] [data-l11-remove]`);
    await click(".studio-confirm .is-main"); // the question before a removal
    await click("[data-l11-save]");
    await expect.poll(names).not.toContain(id);
    await expect.poll(() => status.innerText()).toBe("Saved");
  }
}, 90_000);

it("routing rule: an older window saves its name and keeps the newer order and multiplier", async () => {
  const made = await api("POST", `/quotes/${quote}/routing-rules`, { rule_name: "Old name", priority: 50, conditions_json: { groups: [] }, value_multiplier: 2 });
  const rule = async () => (await api("GET", `/quotes/${quote}/routing-rules`)).items.find((r: Obj) => r.public_id === made.public_id);
  await open("builder");
  await click(`[data-rule-public-id="${made.public_id}"] [data-qr-edit]`);
  await api("PATCH", `/routing-rules/${made.public_id}`, { priority: 7, value_multiplier: 3 });
  await fill("[data-qr-modal-name]", "New name");
  await click("[data-qr-save]");
  await expect.poll(async () => (await rule()).rule_name).toBe("New name");
  expect(await rule()).toMatchObject({ priority: 7, value_multiplier: 3 });
}, 60_000);

it("routing rule and funnel rule, the same setting in two windows, both ways round: told once, then the save counts", async () => {
  const clash = (value: string) => `Someone else changed “Rule name” to “${value}”. Save again to use yours.`; // X86: by name and new value (before: "this setting")
  const other = await page.context().newPage();
  const press = (w: Page, selector: string) => w.locator(selector).first().evaluate(el => (el as unknown as { click(): void }).click());
  async function both(name: string, load: (w: Page) => Promise<void>, edit: string, modal: string, field: string, save: string, stored: () => Promise<string>) {
    for (const w of [page, other]) { await load(w); await w.locator(edit).first().waitFor({ state: "attached" }); await press(w, edit); await w.locator(field).waitFor(); }
    const put = async (w: Page, value: string) => { await w.locator(field).fill(value); await press(w, save); };
    await put(page, name + " A");
    await expect.poll(stored).toBe(name + " A");
    await put(other, name + " B");
    await expect.poll(() => other.locator(modal).innerText()).toContain(clash(name + " A"));
    if (SHOTS) await other.screenshot({ path: `${SHOTS}/older-${name.replace(" ", "-")}.png` });
    expect(await stored()).toBe(name + " A");
    expect(await other.locator(field).inputValue()).toBe(name + " B");
    // The first window opens the rule again as it showed it, before the second one's save lands.
    await page.waitForTimeout(300);
    await press(page, edit);
    await press(other, save);
    await expect.poll(stored).toBe(name + " B");
    await put(page, name + " C");
    await expect.poll(() => page.locator(modal).innerText()).toContain(clash(name + " B"));
    expect(await stored()).toBe(name + " B");
    await press(page, save);
    await expect.poll(stored).toBe(name + " C");
  }
  const routing = await api("POST", `/quotes/${quote}/routing-rules`, { rule_name: "Routing", priority: 60, conditions_json: { groups: [] }, value_multiplier: 2 });
  await both("Routing rule", async w => { await w.goto(`${ORIGIN}/quotes/${quote}/edit#tab=builder`); await w.reload(); },
    `[data-rule-public-id="${routing.public_id}"] [data-qr-edit]`, "#lg-qr-modal", "[data-qr-modal-name]", "[data-qr-save]",
    async () => (await api("GET", `/quotes/${quote}/routing-rules`)).items.find((r: Obj) => r.public_id === routing.public_id).rule_name);
  const variant = (editor.db.prepare("SELECT v.public_id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id = v.funnel_id JOIN leadgen_quotes q ON q.id = f.quote_id WHERE q.public_id = ? LIMIT 1").get(quote) as Obj).public_id as string;
  const auction = await api("POST", "/auctions", { auction_name: "Auction", quote_id: (editor.db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(quote) as Obj).id, activity: fixture().quote.activity, vertical: (fixture().quote.verticals as string[])[0] });
  const funnelRule = await api("POST", `/variants/${variant}/rules`, { rule_name: "Funnel", rule_type: "eligibility", priority: 60, conditions_json: { groups: [] } });
  await both("Funnel rule", async w => { await w.goto(`${ORIGIN}/auction/${auction.public_id}/edit?tab=rules&quote=${quote}&version=${variant}`); await w.getByText("Offer rules", { exact: true }).first().click(); },
    `[data-rule-public-id="${funnelRule.public_id}"] [data-frr-edit]`, "#lg-frr-modal", "#lg-frr-name", "[data-lg-frr-save]",
    async () => (await api("GET", `/variants/${variant}/rules`)).items.find((r: Obj) => r.public_id === funnelRule.public_id).rule_name);
  await other.close();
}, 90_000);

it("site address: an older window is told, and never undoes the newer address", async () => {
  const site = "older-site";
  editor.db.prepare("INSERT INTO sites (id, name, domain, vertical_slug, status) VALUES (?, 'Older', 'older.example', 'health', 'active')").run(site);
  const path = `/quotes/${quote}/activation`, slug = `[data-site-slug][aria-label="Address for Older"]`;
  const stored = async () => (await api("GET", path)).sites.find((s: Obj) => s.site_id === site).slug;
  await open("activation");
  await page.locator(slug).waitFor({ state: "attached" });
  await api("PUT", `${path}/${site}`, { enabled: false, slug: "newer" });
  await fill(slug, "older");
  await click(`[data-site-id="${site}"] [data-save-activation]`);
  await expect.poll(() => page.locator("#lg-quote-error").innerText()).toMatch(RELOAD);
  await shot("site");
  expect(await stored()).toBe("newer");
  await open("activation");
  for (const value of ["mine", "mine-too"]) {
    await fill(slug, value);
    await click(`[data-site-id="${site}"] [data-save-activation]`);
    await expect.poll(stored).toBe(value);
    await page.waitForTimeout(200);
  }
  // Deactivate on a site that is off does nothing, and the next address still saves.
  await click(`[data-site-id="${site}"] [data-deactivate]`);
  await page.waitForTimeout(300);
  await fill(slug, "after-off");
  await click(`[data-site-id="${site}"] [data-save-activation]`);
  await expect.poll(stored).toBe("after-off");
}, 60_000);

it("shared first page: an older board is told, and never removes a section added since", async () => {
  const text = (name: string) => api("POST", "/sections", { activity: fixture().quote.activity, vertical: (fixture().quote.verticals as string[])[0],
    section_name: name, headline_text: name, content_json: { components: [{ type: "TextBlock", question_id: "q_" + name, props: { text: name } }] } });
  const ids: string[] = [];
  for (const name of ["one", "two", "three"]) ids.push((await text(name)).public_id);
  const slots = (list: string[]) => ({ slots: list.map(id => ({ kind: "fixed", section_id: id })) });
  const path = `/quotes/${quote}/shared-page`, stored = async () => (await api("GET", path)).shared_page.sections.map((s: Obj) => s.section_public_id);
  if (!(await api("GET", path)).shared_page) await api("POST", path, {});
  await api("PUT", path, slots(ids.slice(0, 2)));
  const remove = async () => {
    await click(`[data-chip-scope="shared"][data-section-public-id="${ids[0]}"] [data-chip-kebab]`);
    await click('[data-board-menu]:not(.lg-hidden) [data-menu-action="remove"]');
  };
  await open("builder");
  await page.locator(`[data-chip-scope="shared"][data-section-public-id="${ids[0]}"]`).waitFor({ state: "attached" });
  await api("PUT", path, slots(ids));
  await remove();
  await expect.poll(() => page.locator("body").innerText()).toContain("The pages changed. Reload the board and try again.");
  await shot("shared-page");
  expect(await stored()).toEqual(ids);
  await open("builder");
  await remove();
  await expect.poll(stored).toEqual(ids.slice(1));
  // One person, a second edit while the first is still being saved: never told about somebody else, and it works right after.
  await page.waitForTimeout(500);
  const answers: number[] = [];
  const watch = (r: { url(): string; request(): { method(): string }; status(): number }) => { if (r.request().method() === "PUT" && r.url().endsWith("/shared-page")) answers.push(r.status()); };
  page.on("response", watch);
  await page.evaluate(`['${ids[1]}', '${ids[2]}'].forEach(id => {
    document.querySelector('[data-chip-scope="shared"][data-section-public-id="' + id + '"] [data-chip-kebab]').click();
    document.querySelector('[data-board-menu]:not(.lg-hidden) [data-menu-action="remove"]').click();
  })`);
  await expect.poll(stored).toEqual([ids[2]]);
  await page.waitForTimeout(500);
  expect(answers).toEqual([200]);
  page.off("response", watch);
}, 90_000);

it.each(["strong", "weak"])("Pop-ups, one person: the settings panel and the table save in turn, both count (%s version tags)", async kind => {
  const path = `/dyn/l7/settings?quote=${quote}`, status = page.locator("[data-l7-status]"), once = '[data-l7-rows] select[name="once"]';
  const rule = async () => (await api("GET", path)).rules[0] as Obj;
  const panel = '[data-insp-control="fn-popups/where-and-how-often/if-another-pop-up-is-open"]';
  const choose = async (label: string) => {
    await page.locator(panel).getByText(label, { exact: true }).first().evaluate(el => (el as unknown as { click(): void }).click());
    await click("[data-insp-host-save]");
  };
  await open("dyn-popups");
  await page.locator(once).first().waitFor({ state: "attached" });
  await page.locator(panel).waitFor({ state: "attached" });
  // A server on the way may mark the tag of an answer as weak; here it does so for the saves only.
  if (kind === "weak") await page.evaluate(`(function () { var real = window.fetch; window.fetch = function (url, init) { return real.apply(this, arguments).then(function (reply) {
    var tag = reply.headers.get('ETag'); if (!tag || !init || init.method !== 'PUT') return reply;
    var headers = new Headers(reply.headers); headers.set('ETag', 'W/' + tag);
    return reply.text().then(function (text) { return new Response(text, { status: reply.status, headers: headers }); }); }); }; }())`);
  const table = async (value: string, stored: unknown) => {
    await fill(once, value);
    await click("[data-l7-save]");
    await expect.poll(() => status.innerText()).toBe("Saved");
    expect((await rule()).once).toBe(stored);
  };
  await choose("Skip this time");
  await expect.poll(async () => (await rule()).if_another_open).toBe("skip_time");
  await table("always", false);
  expect((await rule()).if_another_open).toBe("skip_time");
  await choose("Wait, then open");
  await expect.poll(async () => (await rule()).if_another_open).toBe("wait_then_open");
  expect((await rule()).once).toBe(false);
  await table("visitor", true);
  expect((await rule()).if_another_open).toBe("wait_then_open");
}, 90_000);

it("one person pressing twice quickly: one new rule, one move, no word about somebody else", async () => {
  const rules = async () => (await api("GET", `/quotes/${quote}/routing-rules`)).items.length;
  const before = await rules();
  await open("builder");
  const twice = (selector: string) => page.locator(selector).first().evaluate(el => { const b = el as unknown as { click(): void }; b.click(); b.click(); });
  await click("[data-qr-new]");
  await fill("[data-qr-modal-name]", "Twice");
  await page.locator("[data-qr-modal-name]").waitFor();
  const tag = page.locator('[data-qr-action="feed_name"] [data-qr-action-toggle]');
  if (await tag.getAttribute("aria-checked") !== "true") await tag.click();
  await fill("[data-qr-feed-name]", "twice");
  await twice("[data-qr-save]");
  await expect.poll(rules).toBe(before + 1);
  await page.waitForTimeout(300);
  expect(await rules()).toBe(before + 1);
}, 60_000);

it("funnel order: two quick presses make one move and never a refusal; an older board is told", async () => {
  await api("POST", `/quotes/${quote}/funnels`, { funnel_name: "Second" });
  await api("POST", `/quotes/${quote}/funnels`, { funnel_name: "Third" });
  const order = () => (editor.db.prepare("SELECT f.public_id FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id = f.quote_id WHERE q.public_id = ? ORDER BY f.display_order, f.id").all(quote) as Obj[]).map(f => f.public_id as string);
  await open("builder");
  const [a, b, c] = order() as [string, string, string];
  const answers: number[] = [];
  const watch = (r: { url(): string; status(): number }) => { if (r.url().endsWith("/funnel-order")) answers.push(r.status()); };
  page.on("response", watch);
  const menu = (id: string) => click(`[data-funnel-col][data-funnel-public-id="${id}"] [data-funnel-kebab]`);
  await menu(a);
  await page.locator('[data-board-menu]:not(.lg-hidden) [data-menu-action="move-right"]').evaluate(el => { const x = el as unknown as { click(): void }; x.click(); x.click(); });
  await expect.poll(order).toEqual([b, a, c]);
  await page.waitForTimeout(500);
  expect(answers).toEqual([200]);
  // Once the new board is there, the next move works.
  await menu(a);
  await click('[data-board-menu]:not(.lg-hidden) [data-menu-action="move-right"]');
  await expect.poll(order).toEqual([b, c, a]);
  await page.waitForTimeout(500);
  await api("PUT", `/quotes/${quote}/funnel-order`, { order: [c, b, a] });
  await menu(b);
  await click('[data-board-menu]:not(.lg-hidden) [data-menu-action="move-right"]');
  await expect.poll(() => page.locator("body").innerText()).toMatch(RELOAD);
  await shot("order");
  expect(order()).toEqual([c, b, a]);
  page.off("response", watch);
}, 90_000);

it("one person: a theme for this version only, then the version's own colours: all count, and somebody else's change is not lost", async () => {
  const version = "lgn_01MAAAAAAAAAAAAAAAAAAAAAAA";
  const columns = (editor.db.prepare("SELECT name FROM pragma_table_info('leadgen_funnel_variants') WHERE name NOT IN ('id', 'public_id', 'variant_label', 'frame_overrides_json')").all() as Obj[]).map(c => c.name).join(", ");
  editor.db.prepare(`INSERT INTO leadgen_funnel_variants (public_id, variant_label, ${columns}) SELECT ?, 'B', ${columns} FROM leadgen_funnel_variants WHERE funnel_id = (SELECT f.id FROM leadgen_funnels f JOIN leadgen_quotes q ON q.id = f.quote_id WHERE q.public_id = ? LIMIT 1) LIMIT 1`).run(version, quote);
  const look = () => JSON.parse((editor.db.prepare("SELECT frame_overrides_json AS o FROM leadgen_funnel_variants WHERE public_id = ?").get(version) as Obj).o as string ?? "null");
  const theme = (await api("GET", "/themes")).items[0].id as string;
  const colour = async (role: string) => {
    await click(`[data-harmony-role="${role}"][data-harmony-step]:nth-of-type(2)`);
    await click("#lg-variant-save");
    const ok = page.locator("#lg-quote-ok:visible"), error = page.locator("#lg-quote-error:visible");
    await ok.or(error).first().waitFor();
    expect(await ok.or(error).first().innerText()).toMatch(/^Saved/);
  };
  await page.goto(`${ORIGIN}/quotes/${quote}/edit?variant=${version}#tab=themes`);
  const box = page.locator('[data-insp-entry="theme-library"]');
  await box.waitFor({ state: "attached" });
  const control = page.locator('[data-insp-control="theme-library/this-funnel/theme"] select');
  await click('[data-insp-screen="theme-library"]');
  await expect.poll(() => control.locator(`option[value="${theme}"]`).count()).toBe(1);
  await page.locator('[data-insp-control="theme-library/this-funnel/applies-to"]').getByText("This version only").evaluate(el => (el as unknown as { click(): void }).click());
  await control.evaluate((el, id) => { const field = el as unknown as { value: string; dispatchEvent(e: unknown): void }; field.value = id; field.dispatchEvent(new Event("change", { bubbles: true })); }, theme);
  await expect.poll(look).toEqual({ theme_id: theme });
  await box.getByText("Theme applied.").waitFor({ state: "attached" });
  await click('[data-override-group="theme"][value="override"]');
  await colour("brand_primary");
  const first = look();
  expect(first).toMatchObject({ theme_id: theme, theme: { palette: { brand_primary: expect.any(String) } } });
  await colour("accent"); // and once more, straight away
  expect(look()).toMatchObject({ theme_id: theme, theme: { palette: { brand_primary: first.theme.palette.brand_primary, accent: expect.any(String) } } });
  await shot("version-theme");
  // Somebody else changes the version, then this person picks another theme: their colour is kept and the save says so.
  await api("PUT", `/variants/${version}`, { frame_overrides_json: { ...look(), progress: { thickness: "l" } } });
  await control.evaluate(el => { const field = el as unknown as { value: string; dispatchEvent(e: unknown): void }; field.value = ""; field.dispatchEvent(new Event("change", { bubbles: true })); });
  await expect.poll(() => look().theme_id).toBeUndefined();
  await click('[data-harmony-role="accent"][data-harmony-step]:nth-of-type(3)');
  await click("#lg-variant-save");
  await expect.poll(() => page.locator("#lg-quote-error").innerText()).toMatch(/Someone else/);
  expect(look().progress).toEqual({ thickness: "l" });
}, 90_000);

it("one person: a theme for this version and its Undo, then the version's own colour: not refused", async () => {
  const version = "lgn_01MAAAAAAAAAAAAAAAAAAAAAAA", theme = (await api("GET", "/themes")).items[0].id as string;
  editor.db.prepare("UPDATE leadgen_funnel_variants SET frame_overrides_json = NULL WHERE public_id = ?").run(version);
  const look = () => JSON.parse((editor.db.prepare("SELECT frame_overrides_json AS o FROM leadgen_funnel_variants WHERE public_id = ?").get(version) as Obj).o as string ?? "null");
  await page.goto(`${ORIGIN}/quotes/${quote}/edit?variant=${version}#tab=themes`);
  await page.reload();
  const box = page.locator('[data-insp-entry="theme-library"]'), control = page.locator('[data-insp-control="theme-library/this-funnel/theme"] select');
  await click('[data-insp-screen="theme-library"]');
  await expect.poll(() => control.locator(`option[value="${theme}"]`).count()).toBe(1);
  await page.locator('[data-insp-control="theme-library/this-funnel/applies-to"]').getByText("This version only").evaluate(el => (el as unknown as { click(): void }).click());
  await control.evaluate((el, id) => { const field = el as unknown as { value: string; dispatchEvent(e: unknown): void }; field.value = id; field.dispatchEvent(new Event("change", { bubbles: true })); }, theme);
  await box.locator("[data-lg-theme-undo]").waitFor({ state: "attached" });
  await page.waitForTimeout(300);
  await box.locator("[data-lg-theme-undo]").evaluate(el => (el as unknown as { click(): void }).click());
  await box.getByText("Undone.").waitFor({ state: "attached" });
  expect(look()).toBeNull();
  await click('[data-override-group="theme"][value="override"]');
  await click('[data-harmony-role="accent"][data-harmony-step]:nth-of-type(2)');
  await click("#lg-variant-save");
  await expect.poll(() => look()?.theme?.palette?.accent).toEqual(expect.any(String));
  expect(look().theme_id).toBeUndefined();
}, 90_000);
