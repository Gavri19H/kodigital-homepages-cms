import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { openCatalogue } from "./helpers/catalogue-store";

// WI-54, S0's rule (REQUESTS line 1908, as OM-14 line 1825): a refused save names the setting and the reason in the panel
// and keeps the page's values. Driven in a real browser on the Themes page; only what a person can see counts.
vi.setConfig({ testTimeout: 60000, hookTimeout: 60000 });
type Ui = Awaited<ReturnType<typeof adminBrowser>>;
type Body = { looks: Record<string, Record<string, unknown>> };
const KEY = "box.corners.all", SIZE = "text.size";
let db: CatalogueDb, ui: Ui, theme: string;

beforeAll(async () => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); db = await openCatalogue(); });
afterAll(() => vi.unstubAllGlobals());
beforeEach(async () => {
  ui = await adminBrowser(db);
  theme = (await db.request("POST", "/themes", {
    name: "Refusals",
    roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
    typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
    controls: { field_height: "large", button_size: "l", corners: "rounded" },
  })).item.id;
});
afterEach(() => ui.close());

const looks = async () => (await db.request("GET", "/themes/" + theme)).item.looks;
const card = () => ui.page.locator('[data-look-kind="answer_card"]');
const row = (key: string) => card().locator(`[data-look-key="${key}"]`);
const field = (key: string) => row(key).locator('input[type="number"]').first();
const name = async (key: string) => (await row(key).locator("span").first().innerText()).trim();
const saveButton = () => card().locator("[data-look-save]");
/** The panel's visible message that holds `text`. */
const message = (text: string) => ui.page.locator("[data-look-panel]")
  .locator("[data-look-status],[data-look-message],[role=alert],[role=status]").filter({ hasText: text }).filter({ visible: true });
const tab = async (group: string, key: string) => {
  if (!(await field(key).isVisible())) await card().locator(`[data-look-tab-toggle="${group}"]`).click();
};
async function type(group: string, key: string, value: string) {
  await tab(group, key);
  await field(key).fill(value);
  await field(key).press("Tab");
}
async function openCard() {
  await ui.visit("/themes?theme=" + theme);
  await ui.page.locator('[data-insp-screen="part-defaults"]').click();
  await ui.page.locator('[data-insp-tab-btn="Answers"]').locator("visible=true").first().click();
  await ui.page.locator('[data-look-kind-toggle="answer_card"]').click();
  await saveButton().waitFor({ state: "visible" });
}
/** Two edits and one Save, with the save request planted. */
async function editAndSave(plant: Parameters<Ui["page"]["route"]>[1]) {
  await openCard();
  await type("box", KEY, "12");
  await type("text", SIZE, "19");
  await ui.page.route("**/api/admin/leadgen/themes/*", plant);
  const reply = ui.page.waitForResponse(r => r.request().method() === "PATCH");
  await saveButton().click();
  return (await reply).json() as Promise<{ error: string; fields?: Record<string, string> }>;
}
const refuse = (body: unknown) => (route: { fulfill(o: { status: number; json: unknown }): Promise<void> }) => route.fulfill({ status: 400, json: body });

/** Nothing typed is lost, nothing is stored, and the same Save works once the cause is gone. */
async function keepsAndSaves() {
  await tab("box", KEY);
  expect(await field(KEY).inputValue()).toBe("12");
  await tab("text", SIZE);
  expect(await field(SIZE).inputValue()).toBe("19");
  expect(await looks()).toBeUndefined();
  await ui.page.unroute("**/api/admin/leadgen/themes/*");
  expect(await saveButton().isEnabled()).toBe(true);
  await saveButton().click();
  await message("Saved.").waitFor();
  expect(await looks()).toEqual({ answer_card: { [KEY]: 12, [SIZE]: 19 } });
}

it("shows the server's own reason when it refuses one setting, and keeps what was typed", async () => {
  // A setting the server really refuses rides along in the same save.
  const reply = await editAndSave(route => {
    const body = route.request().postDataJSON() as Body;
    return route.fallback({ postData: { ...body, looks: { ...body.looks, headline: { "text.size": 9999 } } } });
  });
  const reasons = Object.values(reply.fields ?? {});
  expect(reasons).toHaveLength(1);
  await expect.poll(() => message(reasons[0]!).count(), { timeout: 3000 }).toBe(1);
  await keepsAndSaves();
});

it("names the setting as the panel does when the reason alone does not", async () => {
  await editAndSave(refuse({ error: "Validation failed", fields: { [`looks.answer_card.${KEY}`]: "Use a whole number up to 9." } }));
  await expect.poll(() => message("Use a whole number up to 9.").count(), { timeout: 3000 }).toBe(1);
  const said = await message("Use a whole number up to 9.").innerText();
  expect(said).toContain(await tab("box", KEY).then(() => name(KEY)));
  expect(said).not.toContain(KEY);
  await keepsAndSaves();
});

it("shows every refused setting, not only the first", async () => {
  await editAndSave(refuse({ error: "Validation failed", fields: {
    [`looks.answer_card.${KEY}`]: "These corners are too round.", "button_style.fill": "Fill must be Solid or Outline.",
  } }));
  await expect.poll(() => message("These corners are too round.").count(), { timeout: 3000 }).toBe(1);
  expect(await message("Fill must be Solid or Outline.").count()).toBe(1);
  await keepsAndSaves();
});

it("still shows a refusal that names no setting", async () => {
  await editAndSave(refuse({ error: "This theme was changed by someone else." }));
  await expect.poll(() => message("This theme was changed by someone else.").count(), { timeout: 3000 }).toBe(1);
  await keepsAndSaves();
});
