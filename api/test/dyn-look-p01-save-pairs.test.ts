// B1c · REQUESTS 1829 and 1856 (2). Each property has one active choice,
// whether the editor last used a size chip or entered an exact size.
import { chromium } from "playwright";
import { describe, expect, it, onTestFinished, vi } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import * as vehicles from "../src/leadgen/vehicles/store";
import { saveLooks } from "../src/public/leadgen/look/save";
import { checkLookKeys, LOOK_ROLES, LOOK_SHAPE, lookKeyOffered, type Looks } from "../src/public/leadgen/look/shape";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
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

// S0 1902 · Button answers use the Box corner choices alongside the shared card corner.
it("answer_card offers the button-answer corners key", async () => {
  const key = "box.corners.button";
  const shared = "box.corners.all";
  for (const role of LOOK_ROLES) {
    expect(lookKeyOffered(role, key), `${role} · ${key}`).toBe(role === "answer_card");
  }
  const forms = (path: string) => {
    const spec = LOOK_SHAPE.values[path];
    return typeof spec === "object" ? spec.oneOf : undefined;
  };
  expect(forms(key)).toEqual(forms(shared));
  const boxControl = (role: string, path: string) => lookPanelRole(role).tabs
    .find(tab => tab.group === "box")?.keys.find(item => item.key === path)?.control;
  const corners = boxControl("button", shared);
  expect(corners).toBeDefined();
  expect(boxControl("answer_card", key)).toEqual(corners);

  const changes = { [shared]: 12, [key]: "md" };
  const { kept, refused } = checkLookKeys({ answer_card: changes, button: { [key]: "md" } }, "theme");
  expect(kept).toEqual({ answer_card: changes });
  expect(refused).toEqual([{ role: "button", key, reason: expect.stringMatching(/corner/i) }]);

  const db = seed();
  onTestFinished(() => db.close());
  await markNewerEngine(db, FUNNEL);
  const node = makePart("part-choice", 1);
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?")
    .run(JSON.stringify({ components: [node] }), SEC.a);
  const result = await saveLooks([{
    scope: "part", targetId: SEC.a, part: { partType: String(node.type), partIndex: 0 },
    role: "answer_card", changes,
  }], { scope: "part", admin: ADMIN, fetch: routerFetch(db) });
  expect(result).toMatchObject({ ok: true, refused: [] });
  expect(result.written).toHaveLength(1);
  expect(reload(db)[0]!.answer_card).toMatchObject({ [shared]: 12, [key]: "md" });
});
