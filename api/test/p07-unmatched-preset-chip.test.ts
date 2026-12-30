import { waitForSectionSaved } from "./helpers/dyn-look-section-save";
import { Script } from "node:vm";
import type { Page, Request } from "playwright";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { adminBrowser, type CatalogueDb } from "./helpers/catalogue-admin";
import { sample } from "./helpers/catalogue-edits";
import { openCatalogue } from "./helpers/catalogue-store";
import { todayRenderer } from "./helpers/dyn-look-base";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { miniDocument } from "./helpers/mini-dom";

// W28, P07's half (S0, REQUESTS line 1962; the flag's shape, line 1969): the read-back names in a part's unmatched_presets the
// preset controls whose stored look value none of their options means. The editor then marks no chip for them: today it marks
// the default one ("Funnel default", "Theme") although the part has a value of its own.
// The real panel and the real controls: the six of S0's list.
type Part = Record<string, unknown> & { type: string; question_id: string; unmatched_presets?: string[] };
interface Client {
  populate(entry: string, record: Part): void;
  collect(record: Part): { record: Part; changed: boolean };
}
const cases: Array<{ id: string; node: Partial<Part>; none: string; pick: string; path: string; stored: string }> = [
  { id: "part-choice/style/corners", node: { type: "ButtonAnswerGroup" }, none: "Funnel default", pick: "Pill", path: "design_overrides.corners", stored: "pill" },
  { id: "part-picture-answers/style/corners", node: { type: "ImageCardAnswerGrid" }, none: "Funnel default", pick: "Pill", path: "design_overrides.corners", stored: "pill" },
  { id: "part-multi-select/style/corners", node: { type: "MultiChoiceCardGroup" }, none: "Funnel default", pick: "Pill", path: "design_overrides.corners", stored: "pill" },
  { id: "part-headline/style/size", node: { type: "QuestionHeadline" }, none: "Theme", pick: "Large", path: "props.dyn.title_appearance.size", stored: "large" },
  { id: "part-subheadline/style/size", node: { type: "Subheadline" }, none: "Theme", pick: "Large", path: "props.dyn.title_appearance.size", stored: "large" },
  { id: "part-trust/style/size", node: { type: "TextBlock", props: { role: "reassurance", text: "Safe" } }, none: "Role", pick: "Large", path: "props.dyn.text_look.size", stored: "large" },
];

function panel(id: string, first: Part) {
  const entry = id.split("/")[0]!;
  const document = miniDocument(renderInspectorV2({ live: false, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_INSPECTOR__: Client };
  let selected = first;
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => selected });
  const client = window.__LG_INSPECTOR__;
  const open = (node: Part) => { selected = node; client.populate(entry, node); };
  open(first);
  const chips = () => document.querySelector(`[data-insp-control="${id}"]`)!.querySelectorAll("[data-insp-option]");
  const marked = () => chips().filter(el => el.getAttribute("aria-pressed") === "true").map(el => el.getAttribute("data-insp-option"));
  const pick = (label: string) => chips().find(el => el.getAttribute("data-insp-option") === label)!.click();
  return { client, open, chips, marked, pick };
}
const at = (o: unknown, path: string) => path.split(".").reduce<unknown>((x, k) => (x as Record<string, unknown> | undefined)?.[k], o);

describe.each(cases)("$id", ({ id, node, none, pick, path, stored }) => {
  const part = (unmatched?: string[], name = "q_one") =>
    ({ ...structuredClone(node), question_id: name, ...(unmatched && { unmatched_presets: unmatched }) }) as Part;

  it("marks no chip when the read-back says that no option means the stored value", () => {
    const record = part([id]), ui = panel(id, record);
    expect(ui.chips().length).toBeGreaterThan(2);
    expect(ui.marked()).toEqual([]);
    expect(ui.client.collect(record), "opening a part changes nothing").toEqual({ record: part([id]), changed: false });
  });

  it("marks the default as today without the flag, also right after a part that has it", () => {
    const ui = panel(id, part());
    expect(ui.marked()).toEqual([none]);
    ui.open(part([id], "q_two"));
    ui.open(part(["part-other/style/size"], "q_three"));
    expect(ui.marked()).toEqual([none]);
  });

  it("marks the option a person picks, and keeps it when the part is drawn again", () => {
    const record = part([id]), ui = panel(id, record);
    ui.pick(pick);
    expect(ui.marked()).toEqual([pick]);
    const saved = ui.client.collect(record);
    expect(saved.changed).toBe(true);
    expect(at(saved.record, path)).toBe(stored);
    ui.open(saved.record);
    expect(ui.marked()).toEqual([pick]);
  });
});

// Keep request identity across the editor -> visitor transition, including requests already in flight.
function observeVisitor(page: Page, refused: Set<Request>, reports: unknown[]) {
  const requests = new Map<Request, { start: number; end?: number; failure?: string; status?: number }>();
  page.on("request", r => requests.set(r, { start: performance.now() }));
  page.on("response", response => {
    const req = requests.get(response.request());
    if (req) req.status = response.status();
  });
  const ended = (r: Request, failure?: string) => {
    const req = requests.get(r);
    if (req) {
      req.end = performance.now();
      req.failure = failure;
    }
  };
  page.on("requestfinished", r => ended(r));
  page.on("requestfailed", r => ended(r, r.failure()?.errorText ?? "requestfailed"));

  let start = 0;
  const ms = (time = performance.now()) => Math.round(time - start);
  const domcontentloaded: number[] = [], load: number[] = [], errors: unknown[] = [];
  page.on("domcontentloaded", () => domcontentloaded.push(ms()));
  page.on("load", () => load.push(ms()));
  page.on("console", msg => {
    if (msg.type() === "error") errors.push({ ms: ms(), message: msg.text(), ...msg.location() });
  });
  page.on("pageerror", error => errors.push({ ms: ms(), pageError: error.message }));

  return async (html: string, phase: string) => {
    domcontentloaded.length = load.length = errors.length = 0;
    start = performance.now();
    let loaded = false;
    try {
      await page.setContent(html);
      loaded = true;
    } finally {
      const at = performance.now();
      const network = [...requests].filter(([, req]) => !req.end || req.end >= start).map(([r, req]) => ({
        url: r.url(), type: r.resourceType(), startMs: ms(req.start), ageMs: Math.round((req.end ?? at) - req.start),
        open: !req.end, refused: refused.has(r), failure: req.failure, status: req.status,
      }));
      const scripts = network.filter(r => r.type === "script");
      const trace = { phase, width: page.viewportSize()?.width, loaded, elapsedMs: ms(at),
        domcontentloadedMs: [...domcontentloaded], loadMs: [...load], errors: [...errors],
        open: network.filter(r => r.open), refused: network.filter(r => r.refused),
        failed: network.filter(r => r.failure || (r.status ?? 0) >= 400),
        incompleteScripts: scripts.filter(r => r.open || r.refused || r.failure || (r.status ?? 0) >= 400) };
      // Preserve the network evidence even if the renderer cannot answer a DOM read.
      if (!loaded) console.log("[headline setContent failed]", JSON.stringify(trace));
      const dom = await page.evaluate(requestedScripts => {
        const doc = (globalThis as any).document;
        return { url: doc.URL, readyState: doc.readyState,
          incompleteImages: [...doc.images].filter(img => !img.complete).map(img => img.currentSrc || img.src),
          // No script.complete in Chromium. Keep scripts without an observed request separate.
          unobservedScripts: [...doc.scripts].filter(s => s.src && !requestedScripts.includes(s.src)).map(s => ({ src: s.src,
            type: s.type, async: s.async, defer: s.defer })) };
      }, scripts.map(r => r.url)).catch(error => ({ unavailable: String(error) }));
      reports.push(loaded ? { ...trace, dom } : { phase, dom });
    }
  };
}

// S0's answer to the question in REQUESTS line 2000: who picks "Theme" for a part whose exact 17 px no chip means clears that
// value. The editor sends the clear, the save removes it. Driven in the real Studio, stored in the real database, drawn by
// the visitor's page. The theme's own headline size (37 px) is a value no chip and no default has. Needs P01's read-back flag too.
describe("a stored exact headline size and the chip Theme, in the Studio", () => {
  const SIZE = "part-headline/style/size";
  let db: CatalogueDb, ui: Awaited<ReturnType<typeof adminBrowser>>;
  let setContent: ReturnType<typeof observeVisitor>;
  const reports: unknown[] = [];
  beforeEach(async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    db = await openCatalogue();
    const refused = new Set<Request>();
    ui = await adminBrowser(db, request => refused.add(request));
    setContent = observeVisitor(ui.page, refused, reports);
    const funnel = db.quote.funnels[0].public_id;
    await markNewerEngine(db.db, funnel);
    db.db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ engine: "dyn", looks: { headline: { "text.size": 37 } } }), funnel);
    await db.request("PATCH", db.routes.section!, { answer_maps: [], content_json: { components: [
      { type: "QuestionHeadline", question_id: "heading", bind: "section_headline", look: { headline: { "text.size": 17 } } }, sample("ButtonAnswerGroup", "part-choice")] } });
    await db.request("PUT", "/variants/" + db.variant.public_id, { pages: [{ slots: [{ kind: "fixed", section_id: db.section.id }] }] });
  }, 60000);
  afterEach(async () => {
    console.log("[headline setContent]", JSON.stringify(reports.splice(0)));
    await ui.close(); vi.unstubAllGlobals();
  });

  const storedLook = async () => (await db.request("GET", db.routes.section!)).content_json.components[0].look?.headline ?? {};
  /** The size the visitor's page draws the headline "Sample" in: the real page of the stored funnel, not the admin's preview. */
  async function drawn(phase: string): Promise<string> {
    const row = (sql: string, id: unknown) => db.db.prepare(sql).get(id) as any;
    const variant = row("SELECT * FROM leadgen_funnel_variants WHERE public_id = ?", db.variant.public_id);
    const funnel = row("SELECT * FROM leadgen_funnels WHERE id = ?", variant.funnel_id);
    const today = await todayRenderer();
    const site = { site_id: "offline", settings_overrides_json: null, quote_id: funnel.quote_id };
    await setContent(today.page(await today.resolve(db.environment.DB, site, funnel, variant), null), phase);
    return ui.page.getByText("Sample", { exact: true }).filter({ visible: true }).first().evaluate(el => (globalThis as any).getComputedStyle(el).fontSize);
  }
  async function openSize() {
    await ui.visit(db.routes.section + "/edit");
    await ui.page.locator('[data-outline-row="part"]').filter({ visible: true }).first().click({ timeout: 10000 });
    await ui.page.locator('[data-insp-tab-btn="Style"]').filter({ visible: true }).first().click({ timeout: 10000 });
    const row = ui.page.locator(`[data-look-preset="${SIZE}"]`).filter({ visible: true }).first();
    await row.waitFor({ timeout: 10000 });
    const choices = row.locator('[data-look-control="chips"]');
    return { chip: (name: string) => choices.getByRole("button", { name, exact: true }),
      marked: () => choices.locator('button[aria-pressed="true"]').allInnerTexts() };
  }

  it.each([390, 1280])("clears the stored size, marks Theme after a reload and draws the theme's size, at %i", async width => {
    await ui.page.setViewportSize({ width, height: 900 });
    expect([await storedLook(), await drawn("before")], "before").toEqual([{ "text.size": 17 }, "17px"]);
    const size = await openSize(), before = await size.marked(), save = ui.page.locator("#lg-section-save");
    await size.chip("Theme").click();
    if (await save.isEnabled()) {
      const loaded = waitForSectionSaved(ui.page, 30_000);
      loaded.catch(() => {});
      await save.click();
      const all = ui.page.getByRole("button", { name: "Save for all", exact: true }).filter({ visible: true });
      const saved = () => ui.requests.some(r => r.method === "PATCH" && r.path.includes(db.routes.section!));
      await expect.poll(async () => { if (!saved() && await all.count()) await all.first().click(); return saved(); }, { timeout: 5000 }).toBe(true);
      await loaded;
    }
    const look = await storedLook(), after = await openSize();
    expect({ "marked before": before, stored: look, "marked after a reload": await after.marked(), drawn: await drawn("after reload") })
      .toEqual({ "marked before": [], stored: {}, "marked after a reload": ["Theme"], drawn: "37px" });
  }, 120000);
});
