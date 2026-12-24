import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";

// Typing over what the panel fills in when leaving the previous field. Read the focused
// input before blur, then the part written by the Studio's own Save.
vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
let db: CatalogueDb, ui: Awaited<ReturnType<typeof adminBrowser>>;
const x = "box.shadow.x", y = "box.shadow.y", blur = "box.shadow.blur";
const spread = "box.shadow.spread", colour = "box.shadow.colour";
const panel = () => ui.page.locator('[data-studio-module="different-here"]');
const row = (key: string) => panel().locator(`[data-look-key="${key}"]`);
const box = (key: string) => row(key).locator(key === colour ? 'input[type="text"]' : 'input[type="number"]');
const focused = (key: string) => box(key).evaluate(node => node === (node as any).ownerDocument.activeElement);
// Let the release (scheduled after click) run before reading or typing the next digit.
const released = () => ui.page.evaluate(() => new Promise<void>(resolve => setTimeout(resolve, 0)));

beforeEach(async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = await openCatalogue();
  await markNewerEngine(db.db, db.quote.funnels[0].public_id);
  await db.request("PUT", "/variants/" + db.variant.public_id, { pages: [{ slots: [{ kind: "fixed", section_id: db.section.id }] }] });
  ui = await adminBrowser(db);
});
afterEach(async () => {
  await ui?.close();
  db?.db.close();
  vi.unstubAllGlobals();
});

async function openPanel(width: number, large = true) {
  const answer_card = large ? { "box.shadow.step": "lg" } : {};
  db.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ engine: "dyn", looks: { answer_card } }), db.quote.funnels[0].public_id);
  await ui.page.setViewportSize({ width, height: 900 });
  await ui.visit(db.routes.section + "/edit");
  await ui.page.locator('[data-outline-row="part"]').filter({ visible: true }).first().click({ timeout: 10000 });
  await ui.page.locator('[data-insp-tab-btn="Style"]').filter({ visible: true }).first().click({ timeout: 10000 });
  await panel().locator("[data-here-role]").selectOption("answer_card", { timeout: 10000 });
  await panel().locator("[data-look-tab-toggle]").first().waitFor({ state: "visible", timeout: 10000 });
  if (!(await box(x).isVisible())) await panel().locator('[data-look-tab-toggle="box"]').click();
}

async function type(key: string, value: string) {
  expect(await focused(key), key).toBe(true);
  await ui.page.keyboard.type(value);
  await released();
  expect(await box(key).inputValue(), key).toBe(value);
}

// Hold Tab through the intervening Desktop, Reset and colour choice stops. Releasing
// on a button would run the redraw there, before the empty input ever had focus.
async function tabTo(key: string, how = "Tab") {
  const keyboard = ui.page.keyboard;
  if (how === "Shift+Tab") await keyboard.down("Shift");
  for (let i = 0; i < 5 && !(await focused(key)); i++) await keyboard.down("Tab");
  expect(await focused(key), "Tab reached " + key).toBe(true);
  if (how === "fast") await keyboard.down("6");
  await keyboard.up("Tab");
  if (how === "Shift+Tab") await keyboard.up("Shift");
  if (how === "fast") await keyboard.up("6");
  await released();
}

async function save(expected: Record<string, string | number>, { desktop = false, straight = false } = {}) {
  for (const [key, value] of Object.entries(expected)) expect(await box(key).inputValue(), key).toBe(String(value));
  // Leave the field first; pressing Save straight after a number has its own cases below.
  if (!straight) for (const key of Object.keys(expected)) await box(key).blur();
  await panel().locator("[data-look-save]").click();
  await expect.poll(() => panel().locator("[data-look-status]").innerText(), { timeout: straight ? 3000 : 10000 }).toMatch(/^Saved/);
  const record = db.db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
    .get(db.section.public_id) as { content_json: string };
  const saved = JSON.parse(record.content_json).components[0].look.answer_card;
  for (const [key, value] of Object.entries(expected)) {
    expect(saved[key + (desktop ? "@desktop" : "")], key).toBe(value);
    if (desktop) expect(saved[key], key).toBeUndefined();
  }
  // The canvas frame is sandboxed: its script may not ask for a service worker. Nothing else is let through.
  expect(ui.failures.filter(failure => !/^Failed to read the 'serviceWorker' property from 'Navigator': Service worker is disabled/.test(String(failure)))).toEqual([]);
}

describe.each([390, 1280])("typing in neighbouring look fields at %i", width => {
  it.each(["mouse", "Tab", "Shift+Tab", "fast", "without a step"])("5 then 6 by %s", async how => {
    await openPanel(width, how !== "without a step");
    const [first, next] = how === "Shift+Tab" ? [y, x] as const : [x, y] as const;
    await box(first).click();
    await type(first, "5");
    expect(await box(next).inputValue()).toBe("");
    if (how === "mouse" || how === "without a step") {
      await box(next).click();
      await released();
    } else await tabTo(next, how);
    if (how !== "fast") {
      expect(await box(next).inputValue()).toBe("");
      await type(next, "6");
    }
    await save({ [first]: 5, [next]: 6 });
  });

  // REQUESTS 3402: the lines a number brings appear after the release, so the button stays under the mouse.
  it.each(width === 390 ? ["fast", "without a step"] : ["fast"])("Save pressed straight after a number, 5 then 6 by %s", async how => {
    await openPanel(width, how === "fast");
    await box(x).click();
    await type(x, "5");
    if (how === "fast") await tabTo(y, how);
    else { await box(y).click(); await released(); await type(y, "6"); }
    await save({ [x]: 5, [y]: 6 }, { straight: true });
  });

  it.each([false, true])("all five shadow fields by Tab, desktop = %s", async desktop => {
    await openPanel(width);
    const values = { [x]: 5, [y]: 6, [blur]: 7, [spread]: 3, [colour]: "#123456" };
    if (desktop) for (const key of Object.keys(values)) await row(key).locator("[data-look-desktop]").click();
    for (const [key, value] of Object.entries(values)) {
      if (key === x) await box(key).click();
      else await tabTo(key);
      await type(key, String(value));
    }
    await save(values, { desktop });
  });

  it("keeps a click's caret for a one-digit correction when no redraw is due", async () => {
    await openPanel(width);
    for (const [key, value] of [[blur, "24"], [x, "5"]] as const) {
      await box(key).click();
      await type(key, value);
      await box(key).blur();
    }
    expect(await box(blur).inputValue()).toBe("24");
    await box(blur).click();
    await released();
    await box(blur).click();
    await released();
    await ui.page.keyboard.press("Backspace");
    expect(await box(blur).inputValue()).toBe("2");
    await ui.page.keyboard.type("7");
    await save({ [x]: 5, [blur]: 27 });
  });

  it("replaces 24 with 7 on the first click when no redraw is due", async () => {
    await openPanel(width);
    for (const [key, value] of [[blur, "24"], [x, "5"]] as const) {
      await box(key).click();
      await type(key, value);
      await box(key).blur();
    }
    expect(await box(blur).inputValue()).toBe("24");
    await box(blur).click();
    await released();
    await type(blur, "7");
    await save({ [x]: 5, [blur]: 7 });
  });

  it.each([["box.corners.tl", "box.corners.tr"], ["box.pad.top", "box.pad.right"]] as const)(
    "replaces a filled neighbour of %s", async (first, next) => {
      await openPanel(width);
      await box(next).click();
      await type(next, "12");
      await box(next).blur();
      await box(first).click();
      await type(first, "5");
      await box(next).click();
      await released();
      await type(next, "6");
      await save({ [first]: 5, [next]: 6 });
    });
});
