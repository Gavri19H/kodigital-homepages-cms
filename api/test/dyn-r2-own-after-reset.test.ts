// Release 2, the find "T41.3 set-up": Reset beside Look puts the list back on the theme's value 'Plain tile', not on 'Own'.
// Written from the find alone, before any product code of it was read. Every case ends with a planted fault.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { until, WIDTHS } from "./helpers/dyn-r2-sight";
import { png } from "./helpers/media-browser";
import { saveSection } from "./helpers/dyn-look-section-save";
import { pressIn, seenRow } from "./helpers/dyn-r2-ways";
import { editor, files, go_on, openPart, openStage, stored, tab, text, THEME, type Obj, type Stage, type Tab } from "./helpers/t41-stage";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

// The row Look is the one a person sees under that name on Style, with its list and its Reset; it has no name of the code here.
const T = 90_000, LOOK = "Look";

describe.skipIf(!hasSqlite)("release 2: Look after Reset", () => {
  let s: Stage;
  beforeAll(async () => {
    s = await openStage();
    for (const [n, c] of [["square-one.png", 60], ["square-two.png", 170]] as const) { const b = png(300, 300, c); files.set(n, Buffer.from(b)); await s.env.MEDIA.put(n, new Blob([new Uint8Array(b)]), { httpMetadata: { contentType: "image/png" } }); s.db.prepare("INSERT INTO media (filename, storage_key, mime_type, size_bytes, width, height) VALUES (?, ?, 'image/png', ?, 300, 300)").run(n, n, b.length); }
  }, 120_000);
  afterAll(async () => { await s?.close(); }, 60_000);

  /** Picture cards with the look 'Photo and bar' stored, as the Add list makes them, open at Style. */
  async function open(slug: string, width: number) {
    const cards = { type: "ImageCardAnswerGrid", question_id: "q_p", question_key: "p", internal_field: "p", answer_type: "enum", required: false,
      props: { dyn: { answer_order: { order: "as_listed" }, answer_media: { tile_size: "fill_row" }, answer_motion: { picked: "zoom_the_photo", wrong: "shake" }, motion: { enter: "fade_up" }, answer_style: { look: "photo_band" } } },
      choices: [["One", "square-one.png"], ["Two", "square-two.png"]].map(([l, m]) => ({ label: l, value: l, analytics_id: `p_${l}`, imageMediaId: m, image_alt: l })) };
    const sec = await s.section(`Look ${slug}`, [text("t", "Page words"), cards, go_on()]), f = await s.funnel(slug, await s.section(`Welcome ${slug}`, [text("w", "Welcome"), go_on("w_go")]), [sec]);
    await s.send("PUT", `/funnels/${f.funnel}/theme`, { theme_json: { theme_id: (await s.send("POST", "/themes", { name: slug, ...THEME, button_style: { fill: "fill", layout: "grid" } })).item.id } });
    const p = await editor(s, width), at = async () => { await openPart(p, sec, f.id, "q_p"); await tab(p, "Style"); await seenRow(p, LOOK); };
    await at(); return { p, at, look: () => stored(s, sec).components[1].props.dyn?.answer_style?.look as string | undefined };
  }
  /** What the control shows as picked: the entry of its list, or the pressed button of its bar. */
  const now = async (p: Tab) => (await seenRow(p, LOOK)).evaluate((e: any) => {
    const list = [...e.querySelectorAll("select")].find((x: any) => x.checkVisibility()) as any;
    return (list ? [list.selectedOptions[0]?.label ?? ""] : [...e.querySelectorAll('button[aria-pressed="true"]')].filter((x: any) => x.checkVisibility()).map((x: any) => x.textContent)).map((x: string) => x.trim()) as string[];
  });
  const shows = async (p: Tab, name: string) => { const got = await now(p); return JSON.stringify(got) === JSON.stringify([name]) ? "" : `Look should show ${name}, saw ${JSON.stringify(got)}`; };
  // The fault of the find, planted: the picked entry the check reads says 'Own'. An entry added to the list doesn't hold: the page puts its own pick back at once.
  const own = async (p: Tab) => (await seenRow(p, LOOK)).evaluate((e: any) => {
    const list = [...e.querySelectorAll("select")].find((x: any) => x.checkVisibility()) as any;
    if (list) { const o = list.selectedOptions[0]; o.textContent = "Own"; o.removeAttribute("label"); } else [...e.querySelectorAll('button[aria-pressed="true"]')].find((x: any) => x.checkVisibility()).textContent = "Own";
  });
  const reset = async (p: Tab) => { await pressIn(p, LOOK, "Reset"); };
  const saved = async (look: () => string | undefined, wanted: string | undefined) => expect.poll(() => look() ?? "nothing", { message: "the stored look", timeout: 10_000 }).toBe(wanted ?? "nothing");

  describe.each(WIDTHS)("%s", (_, width) => {
    it("T41.3 set-up: Reset beside Look: the list shows 'Plain tile'", async () => {
      const { p } = await open(`reset${width}`, width);
      try {
        expect(await until(() => shows(p, "Photo and bar")), "before Reset").toBe(""); await reset(p);
        expect(await until(() => shows(p, "Plain tile")), "after Reset").toBe("");
        await own(p); expect(await shows(p, "Plain tile"), "planted: the list on Own").not.toBe("");
      } finally { await p.context().close(); }
    }, T);

    it("T41.3 set-up: Reset, Save, opened again: 'Plain tile' and nothing stored", async () => {
      const { p, at, look } = await open(`again${width}`, width);
      try {
        await reset(p); await expect.poll(async () => (await now(p)).join(), { message: "the pick has gone" }).not.toBe("Photo and bar");
        await saveSection(p); await saved(look, undefined); await at();
        expect(await until(() => shows(p, "Plain tile")), "opened again").toBe("");
        await own(p); expect(await shows(p, "Plain tile"), "planted: the list on Own").not.toBe("");
      } finally { await p.context().close(); }
    }, T);

    it("T41.3 set-up: a picked look still shows itself, also after Reset, Save and opening again", async () => {
      const { p, at, look } = await open(`pick${width}`, width);
      try {
        expect(await until(() => shows(p, "Photo and bar")), "stored").toBe(""); await reset(p);
        await expect.poll(async () => (await now(p)).join(), { message: "the pick has gone" }).not.toBe("Photo and bar");
        await pressIn(p, LOOK, "Photo and bar"); expect(await until(() => shows(p, "Photo and bar")), "picked").toBe("");
        await saveSection(p); await saved(look, "photo_band"); await at();
        expect(await until(() => shows(p, "Photo and bar")), "opened again").toBe("");
        await own(p); expect(await shows(p, "Photo and bar"), "planted: the list on Own").not.toBe("");
      } finally { await p.context().close(); }
    }, T);
  });
});
