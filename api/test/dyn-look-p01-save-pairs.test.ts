// B1c · REQUESTS 1829 and 1856 (2). Each property has one active choice,
// whether the editor last used a size chip or entered an exact size.
import { chromium } from "playwright";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import * as vehicles from "../src/leadgen/vehicles/store";
import { saveLooks } from "../src/public/leadgen/look/save";
import type { Looks } from "../src/public/leadgen/look/shape";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { chooseElement, studioControl } from "./helpers/part-style";
import { makePart } from "./helpers/dyn-look-check7-inputs";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { ADMIN, FUNNEL, SEC, routerFetch, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const text = {
  role: "answer_text",
  chip: { control: "answer-text-size", value: "l", key: "text.scale", stored: 1.1 },
  exact: { control: "exact-answer-text-size", value: 27, key: "text.size", stored: 27 },
};
const pairs = [
  { entry: "part-picture-answers", ...text },
  { entry: "part-multi-select", ...text },
  { entry: "part-car", ...text },
  {
    entry: "part-car", role: "answer_card",
    chip: { control: "answer-height", value: "large", key: "size.min_height", stored: 96 },
    exact: { control: "exact-card-height", value: 120, key: "size.height", stored: "120px" },
  },
  {
    entry: "part-free-text", role: "input",
    chip: { control: "box-height", value: "large", key: "size.min_height", stored: 60 },
    exact: { control: "exact-box-height", value: 88, key: "size.height", stored: "88px" },
  },
];
type Pair = typeof pairs[number];

function reload(db: SqliteDb): Looks[] {
  const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
    .get(SEC.a) as { content_json: string };
  return JSON.parse(row.content_json).components.map((part: { look: Looks }) => part.look);
}

async function fixture({ entry, role, chip, exact }: Pair) {
  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  // Use the vehicle buttons, since the default vehicle dropdown has no answer cards.
  if (entry === "part-car") {
    const list = vi.spyOn(vehicles, "loadVehicleRenderData").mockResolvedValue({
      snapshot: "2026-01-01", makes: [{ make_id: 1, name: "Example", slug: "example" }],
      logos: {}, default_featured: [1], sample: null,
    });
    onTestFinished(() => { list.mockRestore(); });
  }
  const node = entry === "part-car" ? {
    type: "ButtonAnswerGroup", question_id: "maker", internal_field: "maker",
    props: { choice_source: "vehicle", vehicle_asks: "make", vehicle_featured_makes: [1] },
  } : makePart(entry, 1);
  const look = {
    // Keep the field's line and chip padding below its minimum height.
    [role]: { "text.weight": 600, ...(role === "input" && { "text.size": 12, "text.line_height": "16px" }) },
    field_label: { [chip.key]: chip.stored },
  };
  const sibling = makePart(role === "input" ? "part-number" : "part-choice", 2);
  sibling.look = { [role]: { [exact.key]: exact.stored } };
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [{ ...node, look }, sibling] }), SEC.a);

  async function pick(choice: Pair["chip"] | Pair["exact"]) {
    const result = await saveLooks([{
      scope: "part", targetId: SEC.a, part: { partType: String(node.type), partIndex: 0 },
      role, changes: {}, control: { id: `${entry}/style/${choice.control}`, value: choice.value },
    }], { scope: "part", admin: ADMIN, fetch: routerFetch(db) });
    expect(result).toMatchObject({ ok: true, refused: [] });
    expect(result.written).toHaveLength(1);
  }
  return { db, pick };
}

async function visitor(db: SqliteDb, { entry, role }: Pair) {
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor', 'visitor.example', 'active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor', 61, 1)").run();
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const page = await browser.newPage();
  page.setDefaultTimeout(8000);
  await page.route("**/*", async route => {
    const url = new URL(route.request().url());
    if (url.origin !== "https://visitor.example" ||
        (url.pathname !== "/lg" && !url.pathname.startsWith("/lg/runtime/"))) return route.abort();
    const { ctx, promises } = ctxCapture();
    const bindings = { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" };
    const response = await leadgenPublicRouter.request(url.href, { headers: { Cookie: "ko_sid=test" } }, bindings, ctx);
    await Promise.all(promises);
    await route.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? "text/plain",
      body: Buffer.from(await response.arrayBuffer()) });
  });
  const selector = entry === "part-car" ? '[data-lg-vehicle="make"] > .lg-btn-answer[data-lg-choice]'
    : role === "input" ? 'input[data-component-type="FreeTextQuestion"]' : ".lg-card-grid .lg-card-title";
  const target = page.locator('#lg-funnel-root [data-lg-section-id="' + SEC.a + '"]').locator(selector).first();
  return async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    expect((await page.goto("https://visitor.example/lg"))?.status()).toBe(200);
    await target.waitFor({ state: "visible" });
    return target.evaluate((el, property) => {
      const style = el.ownerDocument.defaultView!.getComputedStyle(el);
      return parseFloat(style.getPropertyValue(property));
    }, role === "answer_text" ? "font-size" : "height");
  };
}

// Reopen Studio after each save so the Style tab reads the section's saved look.
// Use the outline and part controls from dyn-r7-livefix-14, with the same DB as the visitor.
async function heightEditor(db: SqliteDb, { entry, role, chip, exact }: Pair) {
  const browser = await chromium.launch();
  onTestFinished(() => browser.close());
  const editor = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  editor.setDefaultTimeout(8000);
  const request = routerFetch(db);
  await editor.route("**/*", async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.origin !== "https://editor.invalid" || !url.pathname.includes("/admin/leadgen/")) return route.abort();
    const response = await request(ADMIN + url.pathname + url.search, {
      method: req.method(), headers: req.headers(), body: req.postData() ?? undefined,
    });
    await route.fulfill({ status: response.status, contentType: response.headers.get("content-type") ?? "text/plain",
      body: Buffer.from(await response.arrayBuffer()) });
  });
  const panel = editor.locator(`[data-insp-entry="${entry}"]`);
  const style = panel.locator('[data-insp-tab="Style"]');
  const row = style.locator(`[data-look-preset="${entry}/style/${chip.control}"][data-look-key="${exact.key}"]`);
  return async () => {
    expect((await editor.goto(`https://editor.invalid/admin/leadgen/sections/${SEC.a}/edit?quote_id=61`))?.status()).toBe(200);
    await editor.locator('[data-outline-path="components[0]"]:visible [data-outline-row="part"]').first().click();
    await panel.locator('[data-insp-tab-btn="Style"]').click();
    await chooseElement(style, role);
    await studioControl(row).reveal();
    return { height: row.locator('[data-look-input] input[type="number"]'), minimum: row.locator('[data-look-control="chips"]') };
  };
}

for (const pair of pairs) describe(`B1c · ${pair.entry} · ${pair.role}`, () => {
  const { role, chip, exact } = pair;
  for (const [label, first, last] of [["a", chip, exact], ["b", exact, chip]] as const) {
    it(`(${label}) ${last.key} removes ${first.key} after reload`, async () => {
      const { db, pick } = await fixture(pair);
      await pick(first);
      expect(reload(db)[0]![role]).toMatchObject({ [first.key]: first.stored });
      await pick(last);
      const saved = reload(db)[0]![role]!;
      expect(saved).toMatchObject({ [last.key]: last.stored });
      // X64: exact height writes a zero minimum over the chip's minimum.
      if (label === "a" && first.key === "size.min_height") expect(saved[first.key]).toBe(0);
      else expect(Object.hasOwn(saved, first.key)).toBe(false);
    });

    if (label === "a" && first.key === "size.min_height") {
      // S0 1952: the zero minimum must leave the exact height set in Studio and drawn on the page.
      it("shows the saved exact height in Style and draws it at 390 and 1280", async () => {
        const { db, pick } = await fixture(pair);
        await pick(chip);
        expect(reload(db)[0]![role]).toMatchObject({ [chip.key]: chip.stored });
        await pick(exact);
        const open = await heightEditor(db, pair);
        const { height } = await open();
        await height.waitFor({ state: "visible" });
        expect.soft(await height.inputValue(), exact.control).toBe(String(exact.value));
        const measure = await visitor(db, pair);
        for (const width of [390, 1280]) {
          expect.soft(await measure(width), "height at " + width).toBe(exact.value);
        }
      }, 45_000);

      it("B1e · exact height leaves no chip picked", async () => {
        const { db, pick } = await fixture(pair);
        const open = await heightEditor(db, pair);
        async function picked() {
          const { minimum } = await open();
          const list = minimum.locator("select[data-insp-list]:visible");
          const large = minimum.getByRole("button", { name: "Large", exact: true });
          await list.or(large).waitFor({ state: "visible" });
          const pressed = await minimum.locator('button[aria-pressed="true"]').allTextContents();
          if (await list.isVisible()) {
            expect(await list.locator("option").allTextContents()).toContain("Large");
            // The list mirrors an empty chip selection with its disabled Own option.
            expect(await studioControl(minimum).selected()).toEqual(pressed.length ? pressed : ["Own"]);
            if (!pressed.length) expect(await list.locator("option:checked").isDisabled()).toBe(true);
          }
          return pressed;
        }
        await pick(chip);
        expect(await picked()).toEqual(["Large"]);
        await pick(exact);
        expect(await picked()).toEqual([]);
      }, 45_000);
    }
  }

  it("(c) draws the last pick at 390 and 1280", async () => {
    const { db, pick } = await fixture(pair);
    const measure = await visitor(db, pair);
    const widths = [390, 1280];
    // Large scales the theme at this width. A height chip sets the minimum
    // for a short item, deliberately smaller than the previous exact height.
    const expected = new Map<number, number>();
    for (const width of widths) {
      expected.set(width, role === "answer_text" ? await measure(width) * chip.stored : chip.stored);
    }
    await pick(chip);
    await pick(exact);
    for (const width of widths) {
      expect.soft(await measure(width), "exact at " + width).toBe(exact.value);
    }
    await pick(chip);
    for (const width of widths) {
      // The theme rounds scaled rem lengths to three decimal places.
      expect.soft(await measure(width), "chip at " + width).toBeCloseTo(expected.get(width)!, 1);
    }
  }, 45_000);

  it("(d) keeps unrelated weight and leaves the other role and entry alone", async () => {
    const { db, pick } = await fixture(pair);
    for (const choice of [chip, exact, chip]) {
      await pick(choice);
      const [edited, sibling] = reload(db);
      expect(edited![role]).toMatchObject({ "text.weight": 600, [choice.key]: choice.stored });
      expect(edited!.field_label).toMatchObject({ [chip.key]: chip.stored });
      expect(sibling![role]).toMatchObject({ [exact.key]: exact.stored });
    }
  });
});
