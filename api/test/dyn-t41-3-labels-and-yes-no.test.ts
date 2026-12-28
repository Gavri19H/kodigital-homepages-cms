// T41.3 Picture labels and Yes / No: where the words stand under a picture, and the Look that is shown against what is drawn.
// Written from the page tasks/T41-tester.md and from the screen alone, before any product code was opened.
// Readings: Answer layout Card, List and Grid = the saved theme's own answer layout, sent by request (the screen only shows it, and
// lets no one change it); 'fits the words' = at most 60 px wider than them; 'spans the card' = its whole inner width.
import { afterAll, beforeAll, describe, it } from "vitest";
import { png } from "./helpers/media-browser";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { option } from "./helpers/t41-controls";
import { THEME, WIDTHS, canvas, chosen, closePreview, editor, eyes, files, go_on, openPart, openStage, preview, run, save, stored, tab, tapNext, text, visitor, type Case, type Frame, type Obj, type Page, type Stage, type Tab } from "./helpers/t41-stage";

const T = 170_000, PIC = "part-picture-answers/style", YN = "part-yes-no";
let s: Stage;

// T115: Look stands as a list. A list can't pick its own entry twice, so pressing the chosen Look again is its entry 'Plain tile'.
const lookList = (p: Tab, id: string) => eyes(p, `[data-insp-control="${id}"] select`);
const lookNow = async (p: Tab, id: string) => { await chosen(p, id); return await lookList(p, id).count() ? lookList(p, id).evaluate((e: any) => e.selectedOptions[0].label as string) : chosen(p, id); };
async function lookAgain(p: Tab, id: string, name: string) {
  if (!await lookList(p, id).count()) return option(p, id, name);
  await lookList(p, id).selectOption({ label: "Plain tile" }); await p.waitForTimeout(200);
}

interface Card { words: number[]; pic: number[]; card: number[]; pill: number[] | null }
const cards = () => {
  const g = globalThis as any, d = g.document, box = (r: any) => [r.left, r.right, r.top, r.bottom].map((n: number) => Math.round(n * 10) / 10);
  const out = ["One", "Two"].map(name => {
    const leaf = [...d.querySelectorAll("body *")].find((e: any) => !e.children.length && e.textContent.trim() === name && e.checkVisibility()) as any; if (!leaf) return null;
    const range = d.createRange(); range.selectNodeContents(leaf);
    const card = leaf.closest("button,label,[role=radio]"), img = card && [...card.querySelectorAll("img")].find((i: any) => i.checkVisibility()); if (!card || !img || !img.naturalWidth) return null;
    let pill = null; for (let e = leaf; e && e !== card; e = e.parentElement) { const c = g.getComputedStyle(e); if (c.backgroundColor !== "rgba(0, 0, 0, 0)" || c.backgroundImage !== "none") { pill = box(e.getBoundingClientRect()); break; } }
    return { words: box(range.getBoundingClientRect()), pic: box(img.getBoundingClientRect()), card: box(card.getBoundingClientRect()), pill };
  });
  return out.every(Boolean) ? out : null;
};
const mid = (b: number[]) => (b[0]! + b[1]!) / 2, wide = (b: number[]) => b[1]! - b[0]!;
async function rest<A>(at: Frame | Page, read: () => A | null, ms = 8000): Promise<A> {
  let last = "", fault = ""; for (const end = Date.now() + ms; Date.now() < end; await at.waitForTimeout(300)) { const now = await at.evaluate(read).catch(e => { fault = String(e).slice(0, 200); return null; }), j = JSON.stringify(now); if (now && j === last) return now as A; last = j; }
  throw new Error(`not drawn or not at rest: ${last} ${fault} ${(await at.evaluate(() => [...(globalThis as any).document.querySelectorAll("[data-lg-choice]")].map((e: any) => e.outerHTML.slice(0, 260)).join(" ")).catch(() => ""))}`);
}
/** The same reading on the canvas, in Preview and on the visitor's page. */
async function everywhere<A>(ed: Tab, sec: string, quote: string, slug: string, width: number, read: () => A | null, qid = "t"): Promise<[string, A][]> {
  await openPart(ed, sec, quote, qid); const out: [string, A][] = [["canvas", await rest(await canvas(ed, width), read)]];
  out.push(["Preview", await rest(await preview(ed, width), read)]); await closePreview(ed);
  const p = await visitor(s, slug, width); await tapNext(p); await p.getByText("Page words").filter({ visible: true }).waitFor(); out.push(["page", await rest(p, read)]); await p.context().close(); return out;
}

// Two open product faults; true runs their cases.
const PILL_FILLS = true, LIST_SIDE_BY_SIDE = true;
describe.skipIf(!hasSqlite)("T41.3", () => {
  beforeAll(async () => {
    s = await openStage();
    for (const [n, c] of [["square-one.png", 60], ["square-two.png", 170]] as const) { const b = png(300, 300, c); files.set(n, Buffer.from(b)); await s.env.MEDIA.put(n, new Blob([new Uint8Array(b)]), { httpMetadata: { contentType: "image/png" } }); s.db.prepare("INSERT INTO media (filename, storage_key, mime_type, size_bytes, width, height) VALUES (?, ?, 'image/png', ?, 300, 300)").run(n, n, b.length); }
  }, 120_000);
  afterAll(async () => { await s?.close(); }, 60_000);
  async function place(slug: string, parts: Obj[], theme: Obj = {}) {
    const sec = await s.section(`Labels ${slug}`, [text("t", "Page words"), ...parts, go_on()]), f = await s.funnel(slug, await s.section(`Welcome ${slug}`, [text("w", "Welcome"), go_on("w_go")]), [sec]); s.link("one", f.id, slug);
    if (theme.button_style) await s.send("PUT", `/funnels/${f.funnel}/theme`, { theme_json: { theme_id: (await s.send("POST", "/themes", { name: slug, ...THEME, ...theme })).item.id } }); return { sec, id: f.id, funnel: f.funnel };
  }

  describe.each(WIDTHS)("at %i", width => {
    // Two starts: as the Add list makes the part (Tile size 'Fill the row'), and a part that has no Tile size.
    // Open fault: with 'Fill the row' the pill is as wide as the card. Take PILL_FILLS out with its repair.
    it.each([["Pill", "Fill the row"], ["Band", "Fill the row"], ["Pill", "none"], ["Band", "none"]].filter(([style, tile]) => PILL_FILLS || style !== "Pill" || tile === "none"))("rows 1 to 3, %s, Tile size %s", (style, tile) => run(`3 rows 1 to 3 ${style}, Tile size ${tile} at ${width}`, async c => {
      const slug = `${style.toLowerCase()}${tile === "none" ? "x" : ""}${width}`, f = await place(slug, [{ type: "ImageCardAnswerGrid", question_id: "q_p", question_key: "p", internal_field: "p", answer_type: "enum", required: false,
        props: { dyn: { answer_order: { order: "as_listed" }, ...(tile === "none" ? {} : { answer_media: { tile_size: "fill_row" } }), answer_motion: { picked: "zoom_the_photo", wrong: "shake" }, motion: { enter: "fade_up" }, answer_style: { look: "photo_band" } } }, // as the Add list makes it
        choices: [["One", "square-one.png"], ["Two", "square-two.png"]].map(([l, m]) => ({ label: l, value: l, analytics_id: `p_${l}`, imageMediaId: m, image_alt: l })) }], { button_style: { fill: "fill", layout: "grid" } }); // Label style is stored in the saved theme
      const ed = await editor(s, width); c.look(ed); await openPart(ed, f.sec, f.id, "q_p"); await tab(ed, "Style");
      const look = await lookNow(ed, `${PIC}/look`); if (look && look !== "Plain tile") { await lookAgain(ed, `${PIC}/look`, look); c.note(`Look ${look} pressed again, now '${await lookNow(ed, `${PIC}/look`)}'`); }
      await option(ed, `${PIC}/answers-per-row`, "2"); await option(ed, `${PIC}/label-style`, style); await save(ed); c.note(`stored ${JSON.stringify(stored(s, f.sec).components[1])}`.replace(/"choices".*?\],/, ""));
      const centred = (at: string, l: Card[]) => l.forEach((k, i) => { const w = `${at}, ${["One", "Two"][i]}`;
        c.ok(`${w}: words under the picture`, k.words[2]! >= k.pic[3]! - 2, k); c.ok(`${w}: centred`, Math.abs(mid(k.words) - mid(k.pic)) <= 2 && Math.abs(mid(k.words) - mid(k.card)) <= 2, k); c.ok(`${w}: a ${style}`, !!k.pill, k);
        if (k.pill && style === "Pill") c.ok(`${w}: the pill fits the words`, wide(k.pill) - wide(k.words) <= 60 && wide(k.pill) < wide(k.card) - 20 && Math.abs(mid(k.pill) - mid(k.words)) <= 2, k); if (k.pill && style === "Band") c.ok(`${w}: the band spans the card`, wide(k.pill) >= wide(k.card) - 6, k); });
      const one = await everywhere(ed, f.sec, f.id, slug, width, cards) as [string, Card[]][]; for (const [at, l] of one) centred(`row 1 ${at}`, l); c.note(`page ${JSON.stringify(one[2]![1][0])}`);
      // Preview draws the words in a font up to 4 px wider than the page's here, so places may differ by 5 px.
      const places = (k: Card) => [mid(k.words) - k.card[0]!, k.card[1]! - k.words[1]!, k.pill ? k.pill[0]! - k.card[0]! : -99, k.pill ? k.card[1]! - k.pill[1]! : -99], same = (l: [string, Card[]][]) => { for (const v of [0, 1]) l[2]![1].forEach((k, i) => {
        const at = places(k), there = places(l[v]![1][i]!); c.ok(`${l[v]![0]} as the page, ${["One", "Two"][i]}`, at.every((n, m) => Math.abs(n - there[m]!) <= 5), [there, at]); }); }; same(one);
      await openPart(ed, f.sec, f.id, "q_p"); await tab(ed, "Style"); await option(ed, `${PIC}/answer-text`, "Right"); await save(ed); c.is("row 2: stored", (stored(s, f.sec).components as Obj[])[1]!.props.choice_text?.align, "right");
      const two = await everywhere(ed, f.sec, f.id, slug, width, cards) as [string, Card[]][]; same(two); c.note(`Right ${JSON.stringify(two[2]![1][0])}`);
      two.forEach(([at, l], v) => l.forEach((k, i) => { const w = `row 2 ${at}, ${["One", "Two"][i]}`, was = one[v]![1][i]!, off = (b: number[], q: number[]) => b[0]! - q[0]!;
        c.ok(`${w}: the words moved right`, mid(k.words) - k.card[0]! - (mid(was.words) - was.card[0]!) > 8, [was, k]); if (!k.pill) return c.ok(`${w}: a ${style}`, false, k);
        if (style === "Pill") c.ok(`${w}: the pill moved right with them`, off(k.pill, k.card) - off(was.pill!, was.card) > 8 && k.card[1]! - k.pill[1]! < 24 && Math.abs(wide(k.pill) - wide(was.pill!)) <= 1 && Math.abs(mid(k.pill) - mid(k.words)) <= 2, [was, k]);
        else c.ok(`${w}: the band stayed`, Math.abs(off(k.pill, k.card) - off(was.pill!, was.card)) <= 1 && Math.abs(wide(k.pill) - wide(was.pill!)) <= 1 && k.pill[1]! - k.words[1]! < 24, [was, k]); }));
      await openPart(ed, f.sec, f.id, "q_p"); await tab(ed, "Style"); await option(ed, `${PIC}/answer-text`, "Centre"); await save(ed);
      const three = await everywhere(ed, f.sec, f.id, slug, width, cards) as [string, Card[]][]; for (const [at, l] of three) centred(`row 3 ${at}`, l); c.is("row 3 page as in row 1", three[2]![1], one[2]![1]); await ed.context().close();
    }), T);

    // List has row 5 as a case of its own: it is WRONG on bd06efc68 (Side by side stores nothing there, all three draw Stacked).
    it.each([["rows 4 and 5, Card", "Card"], ["rows 4 and 5, Grid", "Grid"], ["row 4, List", "List"], ["row 5, List: Side by side stays after Stacked", "List"]].filter(([rows]) => LIST_SIDE_BY_SIDE || !rows!.startsWith("row 5")))("%s", (rows, name) => run(`3 ${rows} at ${width}`, async c => {
      const layout = name.toLowerCase(), four = !rows.startsWith("row 5"), five = !rows.startsWith("row 4,"), slug = `yn${layout}${four ? "" : "five"}${width}`, f = await place(slug, [], { button_style: { fill: "fill", layout } }), ed = await editor(s, width); c.look(ed); await openPart(ed, f.sec, f.id, "t");
      for (const sel of ['[data-rail-tab="add"]', '[data-part-id="part-yes-no"]']) { await ed.locator(sel).first().evaluate((e: any) => e.click()); await ed.waitForTimeout(500); } await save(ed);
      const part = () => (stored(s, f.sec).components as Obj[]).find(x => x.type === "TwoButtonYesNo")!, qid = part().question_id as string, own = () => part().props?.dyn?.choice_look?.look ?? part().props?.look ?? null;
      const drawn = () => { const g = globalThis as any, [y, n] = ["Yes", "No"].map(w => [...g.document.querySelectorAll("button,label,[role=radio]")].find((e: any) => e.innerText.trim() === w && e.checkVisibility())?.getBoundingClientRect()) as any[]; if (!y || !n) return null;
        return Math.abs(y.top - n.top) < 4 && (y.right <= n.left + 1 || n.right <= y.left + 1) ? "Side by side" : y.bottom <= n.top + 1 || n.bottom <= y.top + 1 ? "Stacked" : "one over the other"; };
      const shown = async () => { await openPart(ed, f.sec, f.id, qid); await tab(ed, "Style"); return chosen(ed, `${YN}/style/look`); }, want = name === "Grid" ? "Side by side" : "Stacked";
      if (four) {
      c.is("row 4: fresh, no Look stored", own(), null); for (const [at, d] of await everywhere(ed, f.sec, f.id, slug, width, drawn)) c.is(`row 4 ${at}`, d, want);
      const look = await shown(); c.note(`Look shown '${look}' on ${name}`); if (name !== "List") c.is("row 4: the Look shown", look, want);
      await tab(ed, "Content"); const q = eyes(ed, `[data-insp-control="${YN}/content/question-label"] input`); await q.fill("Do you agree?"); await q.press("Tab"); await save(ed); c.is("row 4: the text is saved", part().props.label, "Do you agree?"); c.is("row 4: the Look after it", own(), null);
      }
      if (!five) return ed.context().close();
      await shown(); if (await chosen(ed, `${YN}/style/look`) !== "Stacked") { await option(ed, `${YN}/style/look`, "Stacked"); await save(ed); } c.note(`Stacked stored as ${own()}`);
      await shown(); await option(ed, `${YN}/style/look`, "Side by side"); await save(ed); c.is("row 5: after the reload", await shown(), "Side by side"); if (name !== "Grid") c.ok("row 5: stored", own() !== null, part().props); c.note(`stored ${own()}`);
      for (const [at, d] of await everywhere(ed, f.sec, f.id, slug, width, drawn)) c.is(`row 5 ${at}`, d, "Side by side"); await ed.context().close();
    }), T);
  });
});
