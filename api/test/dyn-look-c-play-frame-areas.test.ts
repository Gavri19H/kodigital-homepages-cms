// Play and Preview draw every area of the page frame, with any header, on both engines. Expected: the visitor's page of the same
// funnel at the same screen (contract: Play equals the visitor page). A plain header used to lose every area on the older engine,
// and the words, checks, buttons and disclosures of the frame were lost on both.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

const words = (id: string, slot: string, pages?: Obj) => ({ id, slot, blocks: [{ type: "paragraph", text: "Words " + id }], ...(pages && { pages }) });
const FRAME = {
  version: 1, template: "centered", progress: { style: "bar", position: "under_header", show_label: true }, back: { position: "under_header_left" },
  background: { role: "brand_primary", style: "brand" },
  footer: { enabled: true, trust_text: "Footer words" },
  benefit_bar: { enabled: true, items: [{ icon: "lock", text: "Benefit words" }], placement: "bottom" },
  brand_logos: { enabled: true, layout: "row", slot: "above_section", items: [{ url: "/media/logo.png", alt: "Logo" }] },
  images: [{ id: "photo", slot: "below_section", url: "/media/photo.png", alt: "Photo" }],
  free_text: [words("top", "above_header"), words("low", "below_footer"), words("one", "above_section", { mode: "first" }), words("two", "above_section", { mode: "list", pages: [2] }),
    words("late", "above_section", { mode: "range", from: 2, to: 4 })],
  trust_rows: [{ id: "row", slot: "below_section", items: [{ icon: "shield", text: "Row words" }] }],
  cta_slots: [{ id: "call", slot: "under_header", label: "Call words", tel: "+15550100" }],
  disclosure: { enabled: true, location: "top_bar", text: "Longer words", link_label: "About this", entries: [{ location: "bottom", text: "Bottom words", mode: "full" }] },
};
/** Every area of the frame that is seen, from top to bottom, with its place, colours and words. */
const read = () => {
  const w = globalThis as any, d = w.document, n = Math.round, root = d.getElementById("lg-funnel-root");
  if (![...d.querySelectorAll("button")].some((e: any) => e.getClientRects().length)) return null;
  const areas: Record<string, unknown>[] = [];
  for (const el of root.querySelectorAll(".lg-frame-region, .lg-frame-background")) {
    const r = el.getBoundingClientRect(), css = w.getComputedStyle(el);
    if (r.width < 1 || r.height < 1 || css.visibility === "hidden") continue;
    const name = el.getAttribute("data-frame-region") ?? "background";
    const slot = name === "section_slot" || name === "background";
    areas.push({ name, words: slot ? "" : el.innerText.trim().replace(/\s+/g, " "), left: n(r.left), top: n(r.top + w.scrollY), width: n(r.width),
      ...(!slot && { height: n(r.height) }), colour: css.color, behind: css.backgroundColor,
      ...(name === "progress" && { step: ["current", "total"].map(what => el.querySelector("[data-lg-progress]").getAttribute("data-lg-progress-" + what)).join(" of "), filled: n(el.querySelector("[data-lg-progress-bar]").getBoundingClientRect().width) }) });
  }
  return areas;
};
type Area = Obj;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

describe.each(["newer", "older"])("the areas of the page frame, a plain header, the %s engine", engine => {
  let both: Both;
  beforeAll(async () => {
    both = await startBoth();
    // Pictures load in every place, so none is measured as a broken one.
    await both.page.context().route("**/media/**", route => route.fulfill({ status: 200, contentType: "image/png", body: PNG }));
    await both.show([text("q_words", "Some words"), next()]);
    for (const [id, name] of [[SEC.b, "b"], [SEC.c, "c"]] as const) {
      const res = await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + id, { content_json: { components: [text("q_" + name, "Screen " + name), next("q_on_" + name)] } });
      expect(res.status, JSON.stringify(res.json)).toBe(200);
    }
    both.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 64").run(JSON.stringify({ components: [text("q_d", "Screen d"), next("q_on_d")] }));
    // The site has a logo: without one a visitor sees nothing there, and the case would say nothing about that area.
    both.db.prepare("DELETE FROM site_settings WHERE key = 'site_logo_url'").run();
    both.db.prepare("INSERT INTO site_settings (site_id, key, value) SELECT DISTINCT site_id, 'site_logo_url', '/media/site-logo.png' FROM leadgen_site_quotes").run();
    const saved = await call(both.db, "PUT", `/api/admin/leadgen/funnels/${FUNNEL}/frame`, { frame_config_json: FRAME });
    expect(saved.status, JSON.stringify(saved.json)).toBe(200);
    await (engine === "older" ? markOlderEngine : markNewerEngine)(both.db, FUNNEL);
    const now = await call(both.db, "GET", `/api/admin/leadgen/funnels/${FUNNEL}/engine`);
    expect(now.json.dyn_engine).toBe(engine === "newer");
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  const same = (page: Area[], drawn: Area[], where: string) => {
    expect.soft(drawn.map(a => a.name), `${where}: the areas from top to bottom`).toEqual(page.map(a => a.name));
    page.forEach((a, i) => {
      const b = drawn[i];
      if (!b || b.name !== a.name) return;
      const name = `${where}, ${a.name} "${a.words}"`;
      expect.soft([b.words, b.step, b.colour, b.behind], name).toEqual([a.words, a.step, a.colour, a.behind]);
      for (const what of ["left", "top", "width", "height", "filled"].filter(what => a[what] !== undefined)) {
        expect.soft(Math.abs(a[what] - b[what]), `${name}, ${what}: page ${a[what]}, here ${b[what]}`).toBeLessThanOrEqual(2);
      }
    });
  };
  it.each(WIDTHS)("the first screen in Play and Preview, %s", async width => {
    const page = await both.measure("page", width, read, undefined);
    console.log("C frame areas", engine, width, JSON.stringify(page));
    for (const name of ["background", "free_text", "disclosure", "logo", "progress", "cta", "brand_logos", "section_slot", "trust_row", "image", "footer", "benefit_bar"]) {
      expect(page.map(a => a.name), "the page shows it, or this case says nothing").toContain(name);
    }
    expect(page.filter(a => a.name === "free_text").map(a => a.words)).toEqual(["Words top", "Words one", "Words low"]);
    for (const where of ["play", "preview"] as const) same(page, await both.measure(where, width, read, undefined, false, SEC.a, "visitor"), where);
  }, 180_000);
  it.each(WIDTHS)("Play and Preview started on the second screen: its own areas, its progress step and Back, %s", async width => {
    await both.measure("page", width, read, undefined);
    await both.page.locator('[data-question-id="q_next"]:visible').click();
    await both.page.locator('[data-question-id="q_on_b"]:visible').waitFor();
    await both.page.waitForTimeout(800);
    // This stand-in has no server for the visit, so the page adds its own "something went wrong" line no visitor has.
    await both.page.addStyleTag({ content: ".lg-runtime-notice{display:none!important}" });
    const page = (await both.page.evaluate(read))! as Area[];
    expect(page.filter(a => a.name === "free_text").map(a => a.words)).toEqual(["Words top", "Words two", "Words late", "Words low"]);
    expect(page.find(a => a.name === "progress")!.step).toBe("2 of 4");
    for (const where of ["play", "preview"] as const) same(page, await both.measure(where, width, read, undefined, false, SEC.b, "visitor"), where);
  }, 180_000);

  // The visitor's page counts pages, not questions: two questions on page 1, a place with two candidates on page 2, one question on page 3.
  describe("two questions on one page and a place with an A/B test", () => {
    const NAMES = { a: "q_next", b: "q_on_b", c: "q_on_c", d: "q_on_d", e: "q_on_e" }, D = "lgs_" + "64".padStart(26, "0");
    let last = "";
    const seen = (areas: Area[]) => ({ step: areas.find(a => a.name === "progress")!.step, filled: areas.find(a => a.name === "progress")!.filled,
      words: areas.filter(a => a.name === "free_text").map(a => a.words), footer: areas.some(a => a.name === "footer") });
    const shown = async () => { await both.page.waitForTimeout(800); return seen((await both.page.evaluate(read))! as Area[]); };
    beforeAll(async () => {
      const made = await call(both.db, "POST", "/api/admin/leadgen/sections", { section_name: "Last", activity: "quote_funnel", vertical: "life", headline_text: "Last", status: "active", content_json: { components: [text("q_e", "Screen e"), next("q_on_e")] } });
      expect(made.status, JSON.stringify(made.json)).toBeLessThan(300);
      last = String(made.json.public_id);
      const row = (id: string) => Number((both.db.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).id);
      // The four screens of the kit are stored one by one; as pages they are written anew.
      both.db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE variant_id = 61").run();
      const saved = await call(both.db, "PUT", "/api/admin/leadgen/variants/lgn_" + "61".padStart(26, "0"), { pages: [
        { name: "Two", slots: [{ kind: "fixed", section_id: row(SEC.a) }, { kind: "fixed", section_id: row(SEC.b) }] },
        { name: "Test", slots: [{ kind: "ab", allocations: [{ section_id: row(SEC.c), bp: 5000 }, { section_id: row(D), bp: 5000 }] }] },
        { name: "End", slots: [{ kind: "fixed", section_id: row(last) }] }] });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      const frame = await call(both.db, "PUT", `/api/admin/leadgen/funnels/${FUNNEL}/frame`, { frame_config_json: { ...FRAME, footer: { ...FRAME.footer, show_on: "final" } } });
      expect(frame.status, JSON.stringify(frame.json)).toBe(200);
      if (engine === "older") await markOlderEngine(both.db, FUNNEL);
    }, 60_000);

    it.each(WIDTHS)("each screen in Play and Preview has the areas and the step of its page, %s", async width => {
      await both.measure("page", width, read, undefined);
      await both.page.addStyleTag({ content: ".lg-runtime-notice{display:none!important}" });
      const button = (name: string) => both.page.locator(`[data-question-id="${name}"]:visible`);
      const first = await shown();
      expect([first.step, first.words, first.footer], "page 1").toEqual(["1 of 3", ["Words top", "Words one", "Words low"], false]);
      expect(await button(NAMES.b).count(), "both questions stand on page 1").toBe(1);
      await button(NAMES.b).click();
      await button(NAMES.c).or(button(NAMES.d)).waitFor();
      const second = await shown(), winner = await button(NAMES.c).count() ? "c" : "d";
      expect([second.step, second.words, second.footer], "page 2").toEqual(["2 of 3", ["Words top", "Words two", "Words late", "Words low"], false]);
      await button(NAMES[winner]).click();
      await button(NAMES.e).waitFor();
      const third = await shown();
      expect([third.step, third.words, third.footer], "page 3").toEqual(["3 of 3", ["Words top", "Words late", "Words low"], true]);
      console.log("C pages", engine, width, JSON.stringify({ first, second, third, winner }));
      for (const where of ["play", "preview"] as const) for (const [name, id, page] of [["a", SEC.a, first], ["b", SEC.b, first], ["c", SEC.c, second], ["d", D, second], ["e", last, third]] as const) {
        expect.soft(seen(await both.measure(where, width, read, undefined, false, id) as Area[]), `${where} started on question ${name}`).toEqual(page);
      }
    }, 240_000);
    it.each(WIDTHS)("a footer for the last page only stays under the offers behind it, two questions on that page, %s", async width => {
      const row = (id: string) => Number((both.db.prepare("SELECT id FROM leadgen_sections WHERE public_id = ?").get(id) as Obj).id);
      const saved = await call(both.db, "PUT", "/api/admin/leadgen/variants/lgn_" + "61".padStart(26, "0"), { pages: [
        { name: "First", slots: [{ kind: "fixed", section_id: row(SEC.c) }] }, { name: "Last", slots: [{ kind: "fixed", section_id: row(SEC.a) }, { kind: "fixed", section_id: row(SEC.b) }] }] });
      expect(saved.status, JSON.stringify(saved.json)).toBe(200);
      expect(seen(await both.measure("play", width, read, undefined, false, SEC.a) as Area[]).footer, "on the last page").toBe(true);
      const frame = (await (await (await both.editor.waitForSelector(".studio-play-surface iframe")).contentFrame())!.waitForSelector("iframe[srcdoc]")).contentFrame();
      const played = (await frame)!;
      await played.locator('[data-question-id="q_next"]:visible').click();
      await played.locator('[data-question-id="q_on_b"]:visible').click();
      await played.locator('#lg-funnel-root[data-lg-complete="1"]').waitFor({ state: "attached", timeout: 8_000 });
      // The engine shows the last-page areas there (runtime/render.ts showCompletionState).
      expect(await played.locator('[data-frame-region="footer"]').isVisible()).toBe(true);
    }, 120_000);
  });
});
