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
});
