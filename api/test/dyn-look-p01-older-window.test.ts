// SAVE-ROUTES-24, the pages' half: a window opened before someone else's save never puts their old values back.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { Page } from "playwright";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { fixture, startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";

const ORIGIN = "https://studio.test/admin/leadgen", SHOTS = process.env.X1_SHOTS, RELOAD = /Reload/;
let editor: Editor, page: Page, quote: string;
beforeAll(async () => { editor = await startEditor(); ({ page } = editor); quote = editor.ids.quote; page.on("dialog", d => void d.accept()); }, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

async function api(method: string, path: string, body?: unknown): Promise<Obj> {
  const res = await editor.call(method, path, body);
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
  const area = await api("GET", path);
  const hook = (id: string) => ({ id, name: id, kind: "web", web: { method: "POST", url: "https://example.com/" + id, headers: [], body: "json" } });
  await api("PUT", path, { ...area, connectors: [hook("hook_one")] });
  await open("dyn-connectors");
  await page.locator('[data-l11-card="hook_one"]').waitFor({ state: "attached" });
  await api("PUT", path, { ...area, connectors: [hook("hook_one"), hook("hook_two")] });
  await click('[data-l11-card="hook_one"] [data-l11-remove]');
  await click("[data-l11-save]");
  await expect.poll(() => status.innerText()).toMatch(RELOAD);
  await shot("connections");
  expect((await api("GET", path)).connectors.map((c: Obj) => c.id)).toEqual(["hook_one", "hook_two"]);
  await open("dyn-connectors");
  for (const id of ["hook_one", "hook_two"]) {
    await click(`[data-l11-card="${id}"] [data-l11-remove]`);
    await click("[data-l11-save]");
    await expect.poll(async () => (await api("GET", path)).connectors.map((c: Obj) => c.id)).not.toContain(id);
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

it("site address: an older window is told, and never undoes the newer address", async () => {
  const site = (editor.db.prepare("SELECT id FROM sites LIMIT 1").get() as Obj | undefined)?.id ?? "older-site";
  if (site === "older-site") editor.db.prepare("INSERT INTO sites (id, name, domain, vertical_slug, status) VALUES (?, 'Older', 'older.example', 'health', 'active')").run(site);
  const path = `/quotes/${quote}/activation`, slug = `[data-site-id="${site}"] [data-site-slug]`;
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
}, 60_000);

it("shared first page: an older board is told, and never removes a section added since", async () => {
  const text = (name: string) => api("POST", "/sections", { activity: fixture().quote.activity, vertical: (fixture().quote.verticals as string[])[0],
    section_name: name, headline_text: name, content_json: { components: [{ type: "TextBlock", question_id: "q_" + name, props: { text: name } }] } });
  const ids: string[] = [];
  for (const name of ["one", "two", "three"]) ids.push((await text(name)).public_id);
  const slots = (list: string[]) => ({ slots: list.map(id => ({ kind: "fixed", section_id: id })) });
  const path = `/quotes/${quote}/shared-page`, stored = async () => (await api("GET", path)).shared_page.sections.map((s: Obj) => s.section_public_id);
  if (!(await api("GET", path)).shared_page) await api("POST", path, {});
  await api("PUT", path, slots([ids[0], ids[1]]));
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
}, 90_000);
