// P07 M3 (WI-37): a window that stands in a row of the panel gets the keyboard cursor when it opens. In the real editor, 1280 and 390.
// Source: S0's row "THE LOST KEYBOARD CURSOR" (REQUESTS). On 4192a550 (P07 M2) the cursor goes into all of these windows.
// Red on 9ba5c3df: inspector/layout.ts hides a row that holds only a closed window or form, and the page sets the cursor in the
// same step in which it opens it, before the row is shown again.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder"; // before the helpers, or the theme editor misses its groups
import { closePages } from "./helpers/dyn-look-p05-draw"; // registers every theme group the fixture uses
import { startEditor, type Editor } from "./helpers/dyn-look-p05-editor";
import { seedAuction, seedAuctionOffer } from "./helpers/leadgen-analytics-harness";

const ORIGIN = "https://studio.test/admin/leadgen";
const metrics = { id: "00000000-0000-4000-8000-000000000001", name: "Metrics", kind: "web", preset: "amplitude",
  web: { url: "https://metrics.invalid/events", method: "POST", headers: [], body: "json" } };
const area = { v: 1, connectors: [metrics], plan: [{ moment: "screen_seen", cells: [{ key: "seen", connector_id: metrics.id, event: "Seen", fields: [], rules: {} }] }] };

let editor: Editor, offer: string, auction: string;
beforeAll(async () => {
  editor = await startEditor();
  editor.page.setDefaultTimeout(20_000);
  const quote = editor.db.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(editor.ids.quote) as { id: number };
  editor.db.prepare("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id = ? AND area = 'connectors'").run(quote.id);
  editor.db.prepare("INSERT INTO leadgen_dyn_quote_settings (quote_id, area, json) VALUES (?, 'connectors', ?)").run(quote.id, JSON.stringify(area));
  seedAuctionOffer(editor.db as never);
  auction = seedAuction(editor.db as never).public_id;
  offer = (editor.db.prepare("SELECT public_id FROM leadgen_offers ORDER BY id DESC LIMIT 1").get() as { public_id: string }).public_id;
}, 200_000);
afterAll(async () => { await editor?.stop(); await closePages(); });

const entry = () => editor.page.locator("[data-insp-entry]:visible").first();
async function eventPlan() {
  await editor.page.goto(`${ORIGIN}/quotes/${editor.ids.quote}/edit`);
  // Pressed by script: at 390 the list of screens stands behind its own button, and this is not a test of that list.
  const link = editor.page.locator('[data-insp-screen="scr-event-plan"], [data-fo-screen-link="scr-event-plan"]').first();
  const shown = editor.page.locator('[data-insp-entry="scr-event-plan"]:visible');
  for (let i = 0; i < 30 && !(await shown.count()); i++) { await link.evaluate(el => (el as unknown as { click(): void }).click()); await editor.page.waitForTimeout(200); }
  await shown.locator("[data-l11-grid]").waitFor();
}
async function usedBy() {
  await editor.page.goto(`${ORIGIN}/offers/${offer}/edit`);
  // T303 moves secondary tabs to Offer ⋯ on phones.
  if (editor.page.viewportSize()?.width === 390) {
    const menu = editor.page.locator("details.builder-context").filter({has:editor.page.locator(".offer-menu-tabs")});
    await menu.locator("summary").click();
    await menu.getByRole("button", {name:"Used by", exact:true}).click();
  } else await entry().locator('[data-insp-tab-btn="Used by"]').click();
  // The groups a person can open are open; Delete and Duplicate stand in the menu at the top of the page.
  for (const closed = entry().locator("details:not([open]) > summary:visible"); await closed.count(); ) await closed.first().click();
  await editor.page.locator("details.builder-context:not([open]) > summary").first().click();
}
async function auctionTab(tab: string) {
  await editor.page.goto(`${ORIGIN}/auction/${auction}/edit`);
  await entry().locator(`[data-insp-tab-btn="${tab}"]`).click();
  // With its group closed the cursor stays outside on 4192a550 too (older; native-host.ts opens the group afterwards).
  for (const closed = entry().locator("details:not([open]) > summary:visible"); await closed.count(); ) await closed.first().click();
}
/** Each window: the way to its button, the button and the window. */
const WINDOWS: [string, () => Promise<void>, () => ReturnType<Editor["page"]["locator"]>, string][] = [
  ["Event plan: the cell editor", () => eventPlan(), () => entry().locator('td[data-l11-connector] button[data-l11-cell-key="seen"]').first(), "[data-l11-cell][open]"],
  ["Event plan: Copy from a saved funnel", () => eventPlan(), () => entry().locator("[data-l11-open-copy]").first(), "dialog[data-l11-copy]"],
  ["Lead offer: Delete", usedBy, () => editor.page.locator("details.builder-context button", { hasText: "Delete…" }).first(), "#lg-offer-delete-modal"],
  ["Lead offer: Duplicate", usedBy, () => editor.page.locator("details.builder-context button", { hasText: "Duplicate…" }).first(), "#lg-offer-duplicate-modal"],
  ["Auction: Delete", () => auctionTab("Used by"), () => editor.page.locator("button:visible", { hasText: /^\s*Delete…\s*$/ }).first(), "#lg-auction-delete-modal"],
  ["Auction: Add bucket", () => auctionTab("Who goes where"), () => entry().locator("button[data-bucket-add]:visible").first(), "#lg-bk-form"],
];

describe.each([1280, 390])("at %i", width => {
  it.each(WINDOWS)("%s, opened with the keyboard, has the cursor inside", async (_, go, button, window) => {
    await editor.page.setViewportSize({ width, height: 1000 });
    await go();
    const box = editor.page.locator(window);
    expect(await box.isVisible(), "closed before").toBe(false);
    await button().press("Enter");
    await box.waitFor();
    expect(await box.evaluate(el => (el as any).contains((globalThis as any).document.activeElement)), "the cursor is inside").toBe(true);
    expect(editor.errors).toEqual([]);
  }, 90_000);
});

/** Every row and group that is hidden as empty and holds a field, in every panel of the page: closed, it shows nothing and takes no
 *  room; each closed box in it can take the cursor in the same step in which it is shown. Returns what is wrong. */
const emptyRows = () => editor.page.evaluate(async () => {
  const page = globalThis as any, doc = page.document, FIELD = 'input:not([type="hidden"]), select, textarea, button, dialog, [role="dialog"]';
  const drawn = (el: any) => el.getClientRects().length > 0, off = (el: any) => page.getComputedStyle(el).display === "none", rest = () => new Promise(done => setTimeout(done, 60));
  const root = doc.querySelector("[data-insp-root]"), wrong: string[] = []; let looked = 0;
  const put = (el: any, was: string | null) => { if (was === null) el.removeAttribute("style"); else el.setAttribute("style", was); };
  for (const entry of root.querySelectorAll("[data-insp-entry]")) for (const tab of entry.querySelectorAll("[data-insp-tab]")) {
    for (const el of root.querySelectorAll("[data-insp-entry]")) el.hidden = el !== entry;
    for (const el of entry.querySelectorAll("[data-insp-tab]")) el.hidden = el !== tab;
    for (const el of tab.querySelectorAll("details:not([data-insp-empty])")) el.open = true;
    await rest();
    for (const row of tab.querySelectorAll("[data-insp-empty]:not([hidden])")) {
      if (!row.querySelector(FIELD)) continue;
      looked++;
      const name = `${row.getAttribute("data-insp-control") ?? row.getAttribute("data-insp-group")}`, tall = () => tab.getBoundingClientRect().height;
      const before = tall(), style = row.getAttribute("style");
      // On a display:none subtree innerText returns even the hidden textContent.
      const says = drawn(row) ? row.innerText.trim() : "";
      row.style.setProperty("display", "none", "important");
      if (before !== tall()) wrong.push(`${name} takes ${before - tall()} px`);
      put(row, style);
      if ([...row.querySelectorAll(FIELD)].some((el: any) => drawn(el) && page.getComputedStyle(el).visibility === "visible")) wrong.push(`${name} holds a field that Tab reaches and nobody sees`);
      if (says) wrong.push(`${name} shows "${says.slice(0, 40)}"`);
      await rest();
      for (const box of [...row.querySelectorAll("*")].filter((el: any) => off(el) && el.matches(`dialog, :has(${FIELD})`) && !el.parentElement.closest("dialog") && ![...row.querySelectorAll("*")].some((up: any) => up !== el && up.contains(el) && off(up)))) {
        const was = { hidden: box.hidden, style: box.getAttribute("style"), cls: box.className };
        if (box.tagName === "DIALOG") box.showModal();
        else { box.hidden = false; if (box.style.display === "none") box.style.display = "block"; box.classList.remove("hidden", "lg-hidden"); }
        if (!off(box)) {
          const field = [...box.querySelectorAll("input:not([type=hidden]), select, textarea, button")].find((f: any) => drawn(f) && !f.disabled) as any;
          field?.focus();
          if (!drawn(box) || (field && doc.activeElement !== field)) wrong.push(`${name}: ${box.id || Object.keys(box.dataset).join("+") || box.className} can't take the cursor when it opens`);
        }
        if (box.tagName === "DIALOG") box.close();
        box.hidden = was.hidden; box.className = was.cls; put(box, was.style);
        await rest();
      }
    }
  }
  return { looked, wrong };
});

it.each([
  ["the quote editor", () => eventPlan()], // the event plan is on the page once it was opened
  ["a lead offer", usedBy],
  ["an auction", () => auctionTab("Used by")],
  ["the Section editor", () => editor.open("part-number", 1280)],
] as [string, () => Promise<void>][])("%s: a row hidden as empty shows nothing, takes no room, and what opens in it can take the cursor at once", async (_, go) => {
  await editor.page.setViewportSize({ width: 1280, height: 1000 });
  await go();
  await editor.page.waitForTimeout(500);
  const { looked, wrong } = await emptyRows();
  console.log(`rows looked at: ${looked}`);
  expect(wrong, wrong.join("\n")).toEqual([]);
}, 170_000);

it("a field that appears beside a closed window brings its row back", async () => {
  await editor.page.setViewportSize({ width: 1280, height: 1000 });
  await eventPlan();
  const row = editor.page.locator("[data-insp-control]", { has: editor.page.locator("dialog[data-l11-copy]") }).last();
  await row.evaluate(el => { const field = (globalThis as any).document.createElement("input"); field.id = "late"; (el as any).querySelector("dialog").before(field); });
  await editor.page.locator("#late").fill("typed", { timeout: 5_000 });
  expect(await row.locator(".form-label").first().isVisible(), "its heading is back").toBe(true);
}, 90_000);
