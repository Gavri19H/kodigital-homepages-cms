// P07 WI-14a, finding 2 of the review of M2 (42d1b4d6): Preview draws the quote that is PICKED, in that quote's own theme.
// Two saved quotes with two saved themes use the same screen. The real Studio in Chromium over a fresh in-memory database is
// opened from the first quote; the person picks the second quote, a library theme and the first quote again. After every pick
// the header and the screen of both pages must have the colours of that theme. The colours are this file's own.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";

type Drawn = { header: string; screen: string; headline: string };
const THEMES: Record<string, Drawn> = {
  "Harbour theme": { header: "#B00020", screen: "#FDE8E8", headline: "#5A0010" },
  "Meadow theme": { header: "#0B7A2A", screen: "#E6F6E6", headline: "#033D12" },
  "Lilac theme": { header: "#6A1BD1", screen: "#EDE4FB", headline: "#2E0A60" },
};
const FIRST = "Harbour quote · Harbour theme", SECOND = "Meadow quote · Meadow theme", LIBRARY = "Lilac theme";
const rgb = (hex: string) => `rgb(${[1, 3, 5].map(at => parseInt(hex.slice(at, at + 2), 16)).join(", ")})`;
const themed = (name: string): Drawn => ({ header: rgb(THEMES[name]!.header), screen: rgb(THEMES[name]!.screen), headline: rgb(THEMES[name]!.headline) });

describe("Preview: another saved quote is drawn in its own theme", () => {
  let db: CatalogueDb, ui: Awaited<ReturnType<typeof adminBrowser>>, screen = "", firstQuote = "";
  beforeEach(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    db = await openCatalogue();
    ui = await adminBrowser(db);
    ui.page.setDefaultTimeout(8000);
    const themes: Record<string, string> = {};
    for (const [name, { header, screen: page, headline }] of Object.entries(THEMES)) themes[name] = (await db.request("POST", "/themes", { name,
      roles: { brand_primary: header, accent: header, page_bg: page, card: page, text: headline, success: "#4ADE80", error: "#E8604A" },
      typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 }, controls: { field_height: "large", button_size: "l", corners: "rounded" } })).item.id;
    screen = (await db.request("POST", "/sections", { section_name: "Shared screen", activity: "quote_funnel", vertical: "finance", headline_text: "Sample headline",
      status: "active", continue_mode: "button", content_json: { components: [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" },
        { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } }] } })).public_id;
    for (const label of [FIRST, SECOND]) {
      const [quote_name, theme] = label.split(" · ") as [string, string];
      const quote = await db.request("POST", "/quotes", { quote_name, activity: "quote_funnel", verticals: ["finance"], status: "active" });
      const funnel = "/funnels/" + quote.funnels[0].public_id;
      await db.request("PUT", funnel + "/theme", { theme_json: { theme_id: themes[theme] } });
      await db.request("PUT", funnel + "/frame", { frame_config_json: { version: 1, template: "centered", header: { background_role: "accent", brand_name: "Sample brand", brand_name_mode: "show" } } });
      await db.request("PUT", "/variants/" + quote.funnels[0].variants[0].public_id, { pages: [{ slots: [{ kind: "fixed", section_id: screen }] }] });
      if (label === FIRST) firstQuote = quote.public_id;
    }
  }, 60000);
  afterEach(async () => { await ui.close(); vi.unstubAllGlobals(); });

  const overlay = () => ui.page.getByRole("dialog", { name: "Preview" });
  /** The colours a visitor would see in one of the two pages: the fill behind the brand name, behind the headline, and the headline. */
  async function page(title: string): Promise<Drawn> {
    const inside = overlay().locator(`iframe[title="${title}"]`).contentFrame();
    const seen = (text: string) => inside.getByText(text, { exact: true }).filter({ visible: true }).first().evaluate((el: any) => {
      const style = (globalThis as any).getComputedStyle;
      let box = el;
      while (box.parentElement && /, 0\)$|^transparent$/.test(style(box).backgroundColor)) box = box.parentElement;
      return { fill: style(box).backgroundColor as string, ink: style(el).color as string };
    });
    const brand = await seen("Sample brand"), headline = await seen("Sample headline");
    return { header: brand.fill, screen: headline.fill, headline: headline.ink };
  }
  async function pages() {
    await expect.poll(() => overlay().getAttribute("aria-busy"), { timeout: 15000 }).toBeNull();
    await ui.page.waitForTimeout(300); // the new pages have replaced the old ones
    return { phone: await page("Phone page"), desktop: await page("Desktop page") };
  }

  it.each([390, 1280])("the second quote, a library theme and the first quote again, at %i", async width => {
    await ui.page.setViewportSize({ width, height: 900 });
    await ui.visit("/sections/" + screen + "/edit?quote_id=" + firstQuote);
    await ui.page.locator("[data-studio-topbar]").getByRole("button", { name: /Preview/ }).filter({ visible: true }).first().click();
    const list = overlay().getByLabel("Theme", { exact: true });
    await overlay().locator("iframe").nth(1).waitFor();
    const chosen = () => list.evaluate((el: any) => el.selectedOptions[0].textContent.trim() as string);
    const seen: unknown[] = [["opened", await chosen(), await pages()]];
    for (const label of [SECOND, LIBRARY, FIRST]) {
      await list.selectOption({ label });
      seen.push(["picked", await chosen(), await pages()]);
    }
    const both = (theme: string) => ({ phone: themed(theme), desktop: themed(theme) });
    expect(seen).toEqual([["opened", FIRST, both("Harbour theme")], ["picked", SECOND, both("Meadow theme")],
      ["picked", LIBRARY, both("Lilac theme")], ["picked", FIRST, both("Harbour theme")]]);
  }, 120000);
});
