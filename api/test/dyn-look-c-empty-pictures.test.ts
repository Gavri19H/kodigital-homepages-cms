// O28: where nobody picked a picture a visitor sees nothing: no box "Image", "Logo" or "Site logo", and no space for it. The canvas and
// Preview go on showing the box. On the older engine a picture that follows the site's logo shows that logo, as on the newer one.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { markNewerEngine, markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { next, startBoth, text, WIDTHS, type Both, type Obj } from "./helpers/dyn-look-editor-page";
import { FUNNEL, SEC } from "./helpers/dyn-look-s6-apply";
import { call } from "./helpers/x06-a2-sqlite";

const PENDING = "__pending__";
const picture = (props: Obj): Obj => ({ type: "ImageBlock", question_id: "q_picture", props });
const cards: Obj = { type: "ImageCardAnswerGrid", question_id: "q_cards", internal_field: "cards", required: false, answer_type: "enum", props: { label: "Pick one" },
  choices: [{ label: "First", value: "first", analytics_id: "first", imageMediaId: PENDING, image_alt: "First" }, { label: "Second", value: "second", analytics_id: "second", imageMediaId: "second.png", image_alt: "Second" }] };
/** The editor's words that are seen, the pictures, and where the text under the part starts. */
const read = () => {
  const d = (globalThis as any).document, seen = (e: any) => e.getClientRects().length > 0, screen = [...d.querySelectorAll("[data-lg-section],.lg-preview")].find(seen) as any;
  const after = [...d.querySelectorAll('[data-question-id="q_after"]')].find(seen) as any, before = [...d.querySelectorAll('[data-question-id="q_before"]')].find(seen) as any;
  if (!screen || !after || !before) return null;
  return { words: [...screen.querySelectorAll("*")].filter((e: any) => seen(e) && !e.children.length && /^(Image|Logo|Site logo)$/.test(e.textContent.trim())).map((e: any) => e.textContent.trim()),
    logo: [...screen.querySelectorAll(".lg-image-block-logo img,.lg-image-block-logo .lg-logo")].filter(seen).length, answers: [...screen.querySelectorAll("[data-lg-choice]")].filter(seen).length,
    gap: Math.round(after.getBoundingClientRect().top - before.getBoundingClientRect().bottom) };
};

describe.each(["newer", "older"])("no picture chosen, the %s engine", engine => {
  let both: Both;
  const show = async (part?: Obj) => {
    const res = await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json: { components: [text("q_before", "Before"), ...(part ? [part] : []), text("q_after", "After"), next()] } });
    expect(res.status, JSON.stringify(res.json).slice(0, 500)).toBe(200);
  };
  const site = (logo: string | null) => {
    both.db.prepare("DELETE FROM site_settings WHERE site_id = 'visitor' AND key = 'site_logo_url'").run();
    if (logo) both.db.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('visitor', 'site_logo_url', ?)").run(logo);
  };
  beforeAll(async () => {
    both = await startBoth();
    await show(); // the kit's first screen has a setting only the newer engine draws
    for (const [i, id] of [SEC.b, SEC.c].entries()) await call(both.db, "PATCH", "/api/admin/leadgen/sections/" + id, { content_json: { components: [text("q_" + i, "Screen"), next("q_on_" + i)] } });
    both.db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 64").run(JSON.stringify({ components: [text("q_d", "Screen d"), next("q_on_d")] }));
    await (engine === "older" ? markOlderEngine : markNewerEngine)(both.db, FUNNEL);
    expect((await call(both.db, "GET", `/api/admin/leadgen/funnels/${FUNNEL}/engine`)).json.dyn_engine).toBe(engine === "newer");
  }, 120_000);
  afterAll(async () => { await both?.stop(); });

  it.each(WIDTHS)("a picture part: nothing on the page, the box in the canvas and in Preview, %s", async width => {
    await show();
    const without = (await both.measure("page", width, read, undefined))!;
    await show(picture({ source: "media", logoMediaId: PENDING, alt: "" }));
    const page = await both.measure("page", width, read, undefined);
    console.log("C pictures", engine, width, JSON.stringify({ without, page }));
    expect(page, "as if the part were not there").toEqual(without);
    for (const where of ["canvas", "preview"] as const) expect((await both.measure(where, width, read, undefined))!.words, where).toEqual(["Image"]);
  }, 120_000);
  it("an answer card without its picture: the answer stays, the word doesn't", async () => {
    await show(cards);
    const page = (await both.measure("page", 390, read, undefined))!;
    expect([page.words, page.answers]).toEqual([[], 2]);
    // The words stay inside the card, and the answer can be pressed.
    const inside = await both.page.evaluate(() => { const card = (globalThis as any).document.querySelector('[data-lg-choice="first"]'), a = card.getBoundingClientRect(), range = (globalThis as any).document.createRange();
      range.selectNodeContents(card); const b = range.getBoundingClientRect(); return { left: b.left - a.left, right: a.right - b.right, top: b.top - a.top, bottom: a.bottom - b.bottom, words: card.innerText.trim() }; });
    console.log("C pictures, card", engine, JSON.stringify(inside));
    expect(inside.words).toBe("First");
    for (const side of ["left", "right", "top", "bottom"] as const) expect(inside[side], `space ${side} of the words`).toBeGreaterThanOrEqual(4);
    await both.page.locator('[data-lg-choice="first"]:visible').click();
    expect(await both.page.locator('[data-lg-choice="first"]').getAttribute("aria-checked")).toBe("true");
    expect((await both.measure("canvas", 390, read, undefined))!.words).toEqual(["Image"]);
  }, 120_000);
  it.each(WIDTHS)("a picture that follows the site's logo: the logo where the site has one, never the editor's words, %s", async width => {
    site(null);
    await show(picture({ source: "auto_logo" }));
    const bare = (await both.measure("page", width, read, undefined))!;
    site("/media/logo.png");
    const page = (await both.measure("page", width, read, undefined))!;
    console.log("C pictures, logo", engine, width, JSON.stringify({ bare, page }));
    // Without a logo: nothing at all on the older engine; the newer one goes on drawing the site's name as it does today.
    expect([bare.words, bare.logo], "no logo stored").toEqual([[], engine === "older" ? 0 : 1]);
    expect([page.words, page.logo], "a logo stored").toEqual([[], 1]);
    expect(await both.page.locator('.lg-image-block-logo img[src*="logo.png"]').count()).toBe(1);
  }, 120_000);
});
