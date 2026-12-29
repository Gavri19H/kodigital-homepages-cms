// B6 · REQUESTS 1878, 1879(a), 2330. Save must tell the person which settings still need work.
// Drive both editors through their own controls and compare the result with the router reply and the stored record.
import { headlineStyle, revealSetting, sizeRefusal, stoppedAt } from "./helpers/dyn-look-style-fields";
import { chromium } from "playwright";
import { expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { saveSection } from "./helpers/dyn-look-section-save";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { env } from "./helpers/x06-a2-sqlite";

const origin = "https://editor.invalid";
const api = "/api/admin/leadgen";
const theme = {
  id: "sample", name: "Sample",
  roles: { brand_primary: "#357", accent: "#568", page_bg: "#fff", card: "#eee", text: "#222", success: "#070", error: "#900" },
  typography: { headline_font: "Inter", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
};
const fill = { "box.fill.colour": "#7A2E9B" };
const wide = { "box.border.width": 99 };
const border = { "box.border.width": 3 };
// Corners: the save adds a line where a width had none (5757d3fd3), and the other numbers of the shadow there, Medium (S0 row 4344).
const line = { "box.border.style": "solid" }, medium = { "box.shadow.x": 0, "box.shadow.y": 4, "box.shadow.spread": 0, "box.shadow.colour": "#1B3A5C0F" };
const refresh = " Reload the section to refresh the canvas.";
type Changes = Record<string, string | number>;
type Reply = { refused?: { key: string; reason: string }[]; error?: string };

const widths = [390, 1280];
const unavailable = "This setting is unavailable here.";

async function openPanel(scope: "theme" | "part", width: number, borderReason?: string) {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const { kv, store } = makeKvStub();
  // Cache purges must list only their own prefix, or the shared stub also evicts the theme library.
  Object.assign(kv, {
    async list({ prefix = "" } = {}) {
      return { keys: [...store.keys()].filter(key => key.startsWith(prefix)).map(name => ({ name })), list_complete: true, cursor: "" };
    },
  });
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ [theme.id]: theme }));
  const bindings = { ...env(db), CACHE: kv };
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage({ viewport: { width, height: 1000 }, serviceWorkers: "block" });
  page.setDefaultTimeout(10_000);

  const part = scope === "part";
  const targetId = part ? SEC.a : theme.id;
  const role = part ? "headline" : "button";
  const destination = api + (part ? "/sections/" : "/themes/") + targetId;
  const plans: { sent: { changes: Changes }; status: number; reply: Reply }[] = [];
  const writes: { path: string; status: number; values: Changes }[] = [];
  await page.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== origin) return route.abort();
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const res = await admin.request(url.pathname + url.search, {
      method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
    }, bindings, ctx);
    await Promise.all(promises);
    let body = Buffer.from(await res.arrayBuffer());
    if (url.pathname === api + "/looks/plan" && req.method() === "POST") {
      const sent = req.postDataJSON();
      if (sent.changes) {
        const reply: Reply = JSON.parse(body.toString());
        const refusal = reply.refused?.find(r => r.key === "box.border.width");
        if (borderReason && refusal) {
          refusal.reason = borderReason;
          body = Buffer.from(JSON.stringify(reply));
        }
        plans.push({ sent, status: res.status, reply });
      }
    }
    if (req.method() === "PATCH") {
      const sent = req.postDataJSON();
      const values = part ? (typeof sent.content_json === "string" ? JSON.parse(sent.content_json) : sent.content_json)?.components[1]?.look?.headline : sent.looks?.button;
      writes.push({ path: url.pathname, status: res.status, values });
    }
    await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body });
  });

  const panel = part ? headlineStyle(page) : page.locator('[data-look-kind="button"]');
  if (part) {
    // The second headline starts without a look or a legacy size. The first has a size of its own.
    const url = origin + "/admin/leadgen/sections/" + SEC.a + "/edit?quote_id=61";
    expect((await page.goto(url))?.status()).toBe(200);
    await page.locator('[data-outline-path="components[1]"]:visible [data-outline-row="part"]').click();
    await page.locator('[data-insp-entry="part-headline"] [data-insp-tab-btn="Style"]').click();
    await revealSetting(panel.locator('[data-look-key="text.size"] [data-look-input] input'));
    expect(await panel.locator("[data-here-role]").inputValue()).toBe("headline");
  } else {
    const url = origin + "/admin/leadgen/themes?embed=1&theme=" + theme.id + "&screen=part-defaults";
    expect((await page.goto(url))?.status()).toBe(200);
    await page.locator('[data-insp-entry="part-defaults"] [data-insp-tab-btn="Answers"]').click();
    await panel.locator("[data-look-kind-toggle]").click();
    await panel.locator('[data-look-tab-toggle="box"]').click();
  }

  await panel.waitFor({ state: "visible" });

  async function stored() {
    if (!part) return (await getThemeRecord(kv, theme.id))?.looks?.button;
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
    return JSON.parse(row.content_json).components[1].look?.headline;
  }

  const field = (key: string) => {
    const row = panel.locator(`[data-look-key="${key}"]`);
    if (!part) return row.locator("input");
    // T115 puts a native colour picker beside the editable hex code.
    return row.locator(key === "text.colour" ? "[data-look-input] input[data-insp-hex]" : '[data-look-input] input[type="number"]');
  };
  const save = panel.locator("[data-look-save]");
  const status = panel.locator("[data-look-status]");
  async function edit(changes: Changes) {
    for (const [key, value] of Object.entries(changes)) {
      if (part) await revealSetting(field(key));
      await field(key).fill(String(value));
      await field(key).blur();
    }
  }

  // REQUESTS 2330 · Keep reply order and add the visible setting name only when missing.
  function expectedStatus(reply: Reply, names: Map<string, string>, partialSave: boolean) {
    const reasons = (reply.refused ?? []).map(({ key, reason }) => {
      expect(reason).toMatch(/\S/);
      const name = names.get(key)!;
      expect(name, key).toBeTruthy();
      return reason.toLowerCase().includes(name.toLowerCase()) ? reason : name + ": " + reason;
    }).join(" ");
    return partialSave ? "Not saved: " + reasons + " Your other changes are saved." + (part ? refresh : "") : reasons;
  }

  // The plan carries pending edits. A theme PATCH sends a delta, a section PATCH sends the whole updated part.
  async function submit(changes: Changes, patch: Changes | null) {
    plans.length = writes.length = 0;
    // Save may rebuild the rows. Read their names while the edits are still on screen.
    const names = new Map<string, string>();
    for (const key of Object.keys(changes)) {
      const row = panel.locator('[data-look-key="' + key.replace(/@desktop$/, "") + '"]');
      const label = await row.locator(":scope > span:not([data-here-dot]):not([data-look-input])").first().innerText();
      names.set(key, label + (key.endsWith("@desktop") ? " on desktop" : ""));
    }
    // Catch a success message even if the panel replaces it with a refusal before the next paint.
    const history = await status.evaluateHandle(node => {
      const messages: string[] = [];
      const observer = new node.ownerDocument.defaultView!.MutationObserver(() => messages.push(node.textContent ?? ""));
      observer.observe(node, { childList: true, characterData: true, subtree: true });
      return () => { observer.disconnect(); return messages; };
    });
    await save.click();
    await status.filter({ hasText: /^(?!Saving…|Loading…|Save before switching)\S/ }).waitFor({ state: "visible" });
    const messages = await history.evaluate(read => read());
    await history.dispose();
    expect(plans).toHaveLength(1);
    const plan = plans[0]!;
    expect(plan.sent).toMatchObject({ scope, targetId, role });
    expect(plan.sent.changes).toEqual(changes);
    expect(plan.status, plan.reply.error).toBe(patch ? 200 : 400);
    expect(writes).toEqual(patch ? [{ path: destination, status: 200, values: patch }] : []);
    if (plan.reply.refused?.length) expect.soft(messages).not.toContain("Saved.");
    return { reply: plan.reply, names, message: await status.innerText() };
  }

  async function retained(refused: Changes, save = panel.locator("[data-look-save]")) {
    for (const [key, value] of Object.entries(refused)) {
      expect(await field(key).isVisible(), key).toBe(true);
      expect.soft(await field(key).inputValue(), key).toBe(String(value));
    }
    expect(await save.isEnabled()).toBe(true);
  }

  async function partial(good: Changes, bad: Changes) {
    const changes = { ...good, ...bad };
    await edit(changes);
    const { reply, names, message } = await submit(changes, good);
    expect(await stored()).toEqual(good);
    const refused = reply.refused ?? [];
    expect(refused.map(r => r.key).sort()).toEqual(Object.keys(bad).sort());
    expect.soft(message).toBe(expectedStatus(reply, names, true));
    if (borderReason) expect(message).toContain("Border width: " + borderReason);
    await retained(bad);
  }

  async function refusedOnly(bad: Changes) {
    const before = await getThemeRecord(kv, theme.id);
    expect(before?.id).toBe(theme.id);
    const { reply, names, message } = await submit(bad, null);
    expect(reply.error).toMatch(/\S/);
    expect(reply.refused?.map(r => r.key).sort()).toEqual(Object.keys(bad).sort());
    expect.soft(message).toBe(expectedStatus(reply, names, false));
    expect(message).not.toContain("Saved.");
    expect(await getThemeRecord(kv, theme.id)).toEqual(before);
    await retained(bad);
  }

  async function succeed(changes: Changes, expected: Changes, beside: Changes = {}) {
    await edit(changes);
    const { message } = await submit(changes, part ? expected : { ...changes, ...beside });
    expect(await stored()).toEqual(expected);
    expect(message).toBe("Saved." + (part ? refresh : ""));
  }
  return { edit, partial, refusedOnly, succeed, retained, expectedStatus, plans, page, status, stored, writes };
}

it.each(widths)("B6 · %i px · Button saves the fill, explains the border refusal and retries only the corrected width", async width => {
  const panel = await openPanel("theme", width);
  await panel.partial(fill, wide);
  await panel.succeed(border, { ...fill, ...border, ...line }, line);
}, 60_000);

it.each(widths)("B6 · %i px · Different here keeps the headline size for correction, and Save says why it stops", async width => {
  const panel = await openPanel("part", width);
  const colour = { "text.colour": "#7A2E9B" };
  // Every line that can say "Saved.", also one that stands there only for a moment.
  const said = await panel.page.evaluateHandle(() => {
    const doc = (globalThis as any).document, seen: string[] = [];
    new (globalThis as any).MutationObserver(() => {
      for (const line of doc.querySelectorAll('[data-insp-entry="part-headline"] [data-look-status], [data-insp-save-status], #lg-section-error')) seen.push(line.textContent ?? "");
    }).observe(doc.body, { childList: true, characterData: true, subtree: true });
    return seen;
  });
  await panel.edit(colour);
  await expect.poll(() => panel.plans.length).toBe(1);
  await expect.poll(() => panel.status.textContent()).toBe("");
  await panel.edit({ "text.size": 999 });
  await panel.status.filter({ hasText: /size/i }).waitFor({ state: "visible" });
  await panel.page.locator("#lg-section-save").click();
  await stoppedAt(panel.page, sizeRefusal);
  expect([await panel.stored(), panel.writes]).toEqual([undefined, []]);
  const names = new Map([["text.size", "Text size"]]), reasons = panel.expectedStatus(panel.plans.at(-1)!.reply, names, false);
  // T115 names the invalid field inline and suppresses the duplicate toolbar alert.
  expect(reasons).toMatch(/Text size/i);
  expect(await panel.status.innerText()).toBe(sizeRefusal);
  expect(await panel.page.locator("#lg-section-error").isHidden()).toBe(true);
  await panel.retained({ "text.size": 999 }, panel.page.locator("#lg-section-save"));
  // When typed, and once more at Save: only what is refused goes again.
  const sent = () => panel.plans.map(p => [p.sent.changes, p.status, (p.reply.refused ?? []).map(r => r.key)]);
  const refusal = [{ "text.size": 999 }, 400, ["text.size"]], stopped = [[colour, 200, []], refusal, refusal];
  expect(sent()).toEqual(stopped);
  for (const plan of panel.plans) expect(plan.sent).toMatchObject({ scope: "part", targetId: SEC.a, role: "headline" });
  expect(await said.evaluate(lines => lines.filter(line => /^Saved/.test(line)))).toEqual([]);
  await panel.edit({ "text.size": 28 });
  await saveSection(panel.page);
  await panel.page.locator("[data-insp-save-status]").filter({ hasText: /^Saved\.$/ }).waitFor({ state: "visible" });
  expect(await panel.stored()).toEqual({ ...colour, "text.size": 28 });
  expect(sent()).toEqual([...stopped, [{ "text.size": 28 }, 200, []]]);
  expect(panel.writes).toEqual([{ path: api + "/sections/" + SEC.a, status: 200, values: { ...colour, "text.size": 28 } }]);
}, 60_000);

it.each(widths)("B6 · %i px · Different here, colour and 999 in one request: the colour is taken, the size is named and kept", async width => {
  const panel = await openPanel("part", width), colour = { "text.colour": "#7A2E9B" };
  let go = () => {}, first = true;
  const gate = new Promise<void>(done => { go = done; });
  await panel.page.route("**/looks/plan", async route => { if (route.request().postDataJSON().changes && first) { first = false; await gate; } return route.fallback(); });
  await panel.edit({ ...colour, "text.size": 999 });
  go();
  await panel.status.filter({ hasText: sizeRefusal }).waitFor({ state: "visible" });
  const both = panel.plans.at(-1)!, names = new Map([["text.size", "Text size"]]);
  expect([both.sent.changes, both.status, both.reply.refused?.map(r => r.key)]).toEqual([{ ...colour, "text.size": 999 }, 200, ["text.size"]]);
  expect(panel.expectedStatus(both.reply, names, false)).toMatch(/Text size/i);
  expect(await panel.status.innerText()).toBe(sizeRefusal);
  await panel.page.locator("#lg-section-save").click();
  await stoppedAt(panel.page, sizeRefusal);
  expect([panel.plans.at(-1)!.sent.changes, panel.writes]).toEqual([{ "text.size": 999 }, []]);
  await panel.retained({ "text.size": 999 }, panel.page.locator("#lg-section-save"));
  await panel.edit({ "text.size": 28 });
  await saveSection(panel.page);
  expect(await panel.stored()).toEqual({ ...colour, "text.size": 28 });
}, 60_000);

it.each(widths)("B6 · %i px · Button shows both reasons in reply order and an unchanged retry sends both refused settings only", async width => {
  const panel = await openPanel("theme", width);
  const bad = { ...wide, "box.shadow.blur": 999 };
  await panel.partial(fill, bad);
  await panel.refusedOnly(bad);
  const corrected = { ...border, "box.shadow.blur": 8 };
  await panel.succeed(corrected, { ...fill, ...corrected, ...line, ...medium }, { ...line, ...medium });
}, 60_000);

it.each(widths)("B6 · %i px · Button shows a full refusal, keeps the entries and leaves the theme untouched", async width => {
  const panel = await openPanel("theme", width);
  const bad = { ...wide, "box.shadow.blur": 999 };
  await panel.edit(bad);
  await panel.refusedOnly(bad);
}, 60_000);

it.each(widths)("B6 · %i px · Button stores both valid settings and reports Saved.", async width => {
  const panel = await openPanel("theme", width);
  const changes = { ...fill, ...border };
  await panel.succeed(changes, { ...changes, ...line }, line);
}, 60_000);

it.each(widths)("B6 · %i px · Button names an unnamed border refusal without repeating the shadow name", async width => {
  const panel = await openPanel("theme", width, unavailable);
  await panel.partial(fill, { ...wide, "box.shadow.blur": 999 });
}, 60_000);
