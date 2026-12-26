// T39.3: videos that play and two hidden parts of one kind. Written from the page alone, before product code was read.
// What moves is read from pictures of the page (where the red or the blue stands), never from a player's own word alone.
// Readings: "repeats" = still moving after more than two lengths of the 1.5 s video; "silently" = every player on the page is muted.
import { afterAll, beforeAll, describe, it } from "vitest";
import { button, editSection, go, next, openStage, press, put, run, unfold, until, yesNo, type Case, type Locator, type Obj, type Page, type Stage } from "./helpers/t39-stage";
import { defaultVisualProps } from "../src/public/leadgen/dynamic/l6/visual-model";
import { saveSection } from "./helpers/dyn-look-section-save";

let s: Stage, q: Awaited<ReturnType<Stage["funnel"]>>, first: string, other: string;
const T = 150_000;
const VIDEOS = ["red-ball", "blue-ball"] as const, PICTURE = "still-picture";

/** Where the ball of a colour stands in a picture of this place: 0..1 from the left, null when there is none. */
async function ball(p: Page, at: Locator, colour: "red" | "blue"): Promise<number | null> {
  const shot = (await at.screenshot({ animations: "allow", timeout: 5000 })).toString("base64");
  return p.evaluate(async ([b64, col]) => {
    const g = globalThis as any, bits = Uint8Array.from(g.atob(b64), (x: string) => x.charCodeAt(0)), im = await g.createImageBitmap(new g.Blob([bits], { type: "image/png" }));
    const can = new g.OffscreenCanvas(im.width, im.height), x2 = can.getContext("2d"); x2.drawImage(im, 0, 0);
    const d = x2.getImageData(0, 0, im.width, im.height).data; let n = 0, sum = 0;
    for (let i = 0; i < d.length; i += 4) { const [r, gr, b] = [d[i], d[i + 1], d[i + 2]]; if (col === "red" ? r > 190 && gr < 90 && b < 90 : b > 190 && r < 90 && gr < 90) { n++; sum += (i / 4) % im.width; } }
    return n > 30 ? Math.round(sum / n / im.width * 100) / 100 : null;
  }, [shot, colour] as const);
}
async function watch(p: Page, at: Locator, colour: "red" | "blue", ms: number) {
  const out: Array<number | null> = [], end = Date.now() + ms;
  while (Date.now() < end) { out.push(await ball(p, at, colour)); await p.waitForTimeout(120); }
  return out;
}
const moves = (l: Array<number | null>) => { const n = l.filter((x): x is number => x !== null); return n.length > 2 && Math.max(...n) - Math.min(...n) > 0.15; };
const still = (l: Array<number | null>) => { const n = l.filter((x): x is number => x !== null); return !n.length || Math.max(...n) - Math.min(...n) < 0.03; };
const loud = (p: Page) => p.evaluate(() => [...(globalThis as any).document.querySelectorAll("video,audio")].filter((v: any) => !v.paused && !v.muted && v.volume > 0).length);

/** The library's tile of one file: the button that carries its name. */
const tile = (p: Page, name: string) => p.getByRole("button").or(p.getByRole("option")).or(p.locator("label, [tabindex='0']")).filter({ hasText: name }).or(p.getByRole("button", { name: new RegExp(name) })).filter({ visible: true }).last();
async function pickPart(p: Page, name: string | RegExp) { await p.locator("[data-outline-row]").filter({ hasText: name }).filter({ visible: true }).first().click(); await p.waitForTimeout(300); }
async function library(p: Page, show: "Video" | "Picture") {
  await go(p, editSection(first, q.id));
  await until(p, p.locator('[data-insp-control="part-picture/content/show"]').filter({ visible: true }), () => pickPart(p, "Picture"));
  await put(p, "Show", show);
  if (show === "Video") { await unfold(p, "part-picture/content/video-and-moving-picture/video-file"); await put(p, "Sound off, plays by itself", true); await press(p, "Choose video"); await press(p, "Upload and library"); }
  else { await until(p, p.locator("#lg-media-picker-grid, [data-media-pick]").or(button(p, /^library$/i)), () => button(p, /choose|change|replace|picture/i).click(), 5); await button(p, /^library$/i).click(); }
  await p.waitForTimeout(1200);
}
async function plays(c: Case, p: Page, name: typeof VIDEOS[number], leave: () => Promise<unknown>) {
  const colour = name === "red-ball" ? "red" : "blue", foreign = colour === "red" ? "blue" : "red", t = tile(p, name);
  await p.waitForTimeout(300);
  const at = await watch(p, t, colour, 1600), later = (await p.waitForTimeout(1500), await watch(p, t, colour, 1600));
  c.is(`${name}: players with sound`, await loud(p), 0);
  c.is(`${name}: the other ball in it`, await ball(p, t, foreign), null);
  await leave();
  await p.waitForTimeout(400);
  const gone = await watch(p, t, colour, 1200);
  c.note(`${name}: ${JSON.stringify(at)}, later ${JSON.stringify(later)}, after leaving ${JSON.stringify(gone)}`);
  c.ok(`${name}: doesn't move`, moves(at), at);
  c.ok(`${name}: doesn't repeat`, moves(later), later);
  c.ok(`${name}: doesn't stop on leaving`, still(gone), gone);
}
/** The names of the rows in Layers, as they stand there. */
const layers = (p: Page) => p.locator("[data-outline-row]").filter({ visible: true }).evaluateAll((l: any[]) => l.map(e => (e.innerText ?? e.textContent).replace(/\s+/g, " ").trim() as string));

describe("T39.3: videos that play and two hidden parts of one kind", () => {
  beforeAll(async () => {
    s = await openStage();
    s.site("films"); s.library("films");
    first = await s.section("Film", [{ type: "ImageBlock", question_id: "i_film", props: {} }, next(1)]);
    const when = (value: boolean): Obj => ({ conditional: { when: "ready", op: "eq", value } });
    const bars = (n: number): Obj => ({ type: "Visual", question_id: `c_bars${n}`, props: { ...defaultVisualProps("bars"), bars: { direction: "across", shares: false, items: [{ label: "Miles", value: { num: 10 } }] } } as Obj, ...when(n === 1) });
    const stars = (n: number): Obj => ({ type: "Rating", question_id: `r_stars${n}`, props: { stars: 5, show: "stars" }, ...when(n === 1) });
    other = await s.section("Ready", [yesNo("Ready?", "ready"), bars(1), bars(2), stars(1), stars(2), next(2)]);
    q = await s.funnel("Films", first, [other]);
    s.link("films", q.id, null);
  }, 180_000);
  afterAll(async () => { await s?.close(); });

  it("row 1: Choose video, Upload and library", () => run("3.1", async c => {
    const p = await s.open(); c.look(p);
    await library(p, "Video");
    for (const n of VIDEOS) c.ok(`no tile with the name ${n}`, await tile(p, n).count() > 0);
    c.is("tiles of the picture", await p.getByText(PICTURE).or(p.locator(`img[src*="${PICTURE}"]`)).filter({ visible: true }).count(), 0);
    c.note(`tiles read ${JSON.stringify(await Promise.all(VIDEOS.map(n => tile(p, n).innerText())))}`);
    await p.context().close();
  }), T);
  it("row 2: the pointer held over each tile", () => run("3.2", async c => {
    const p = await s.open(); c.look(p);
    await library(p, "Video");
    for (const n of VIDEOS) {
      c.ok(`${n} moves before the pointer comes`, still(await watch(p, tile(p, n), n === "red-ball" ? "red" : "blue", 700)));
      await tile(p, n).hover();
      await plays(c, p, n, () => p.mouse.move(2, 2));
    }
    await p.context().close();
  }), T);
  it("row 3: Tab pressed to reach each tile", () => run("3.3", async c => {
    const p = await s.open(); c.look(p);
    await library(p, "Video");
    await p.mouse.move(2, 2);
    for (const n of VIDEOS) {
      const on = () => tile(p, n).evaluate((e: any) => e.contains((globalThis as any).document.activeElement));
      for (let i = 0; i < 80 && !await on(); i++) await p.keyboard.press("Tab");
      c.ok(`${n} can't be reached with Tab`, await on());
      await plays(c, p, n, async () => { for (let i = 0; i < 5 && await on(); i++) await p.keyboard.press("Tab"); });
    }
    await p.context().close();
  }), T);
  it("row 4: Blue picked, Save confirmed, the visitor's page", () => run("3.4", async c => {
    const p = await s.open(); c.look(p);
    await library(p, "Video");
    await tile(p, "blue-ball").click();
    await p.waitForTimeout(600);
    await saveSection(p);
    c.note(`stored ${JSON.stringify(s.stored(first)[0]!.props).slice(0, 200)}`);
    const v = await s.open(390, 800); c.look(v);
    await v.goto("https://films.test/lg");
    const film = v.locator("video").first();
    await film.waitFor();
    await v.waitForTimeout(500);
    const got = await watch(v, film, "blue", 2500);
    c.note(`the visitor sees ${JSON.stringify(got)}`);
    c.ok("the blue ball doesn't play", moves(got), got);
    c.is("a red ball", await ball(v, film, "red"), null);
    await v.context().close(); await p.context().close();
  }), T);
  it("row 5: Show Picture, Library", () => run("3.5", async c => {
    const p = await s.open(); c.look(p);
    await library(p, "Picture");
    c.ok("no picture", await p.getByText(PICTURE).or(p.locator(`img[src*="${PICTURE}"], img[alt*="${PICTURE}"]`)).filter({ visible: true }).count() > 0);
    c.is("videos", await p.getByText(/(red|blue)-ball/).or(p.locator(`[src*="-ball"]`)).filter({ visible: true }).count(), 0);
    await p.context().close();
  }), T);
  it("row 6: both pairs in Layers", () => run("3.6", async c => {
    const p = await s.open(); c.look(p);
    await go(p, editSection(other, q.id));
    const all = await layers(p), kind = (w: RegExp) => all.filter(x => w.test(x));
    c.note(`Layers ${JSON.stringify(all)}`);
    for (const [what, w] of [["bar charts", /bar chart/i], ["stars", /\bstars?\b/i]] as const) {
      const pair = kind(w); // a row may show what the part holds as well, "Stars 5": the second one's is the same with a 2 behind it
      c.is(`rows of ${what}`, pair.length, 2);
      c.is(`the second of the ${what}`, pair[1], `${pair[0]} · no. 2`);
    }
    await p.context().close();
  }), T);
  it("row 7: each of the four pressed", () => run("3.7", async c => {
    const p = await s.open(); c.look(p);
    await go(p, editSection(other, q.id));
    const all = await layers(p), four = all.filter(x => /bar chart|\bstars?\b/i.test(x));
    c.is("rows", four.length, 4);
    const from = p.sent.length, row = () => JSON.stringify(s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(other)), before = row();
    for (const [i, name] of four.entries()) {
      const kind = i < 2 ? "c_bars" : "r_stars", want = `${kind}${i % 2 + 1}`;
      await p.locator("[data-outline-row]").filter({ visible: true }).nth(all.indexOf(name)).click();
      await p.waitForTimeout(500);
      const on = await p.locator("[data-outline-qid]").evaluateAll((l: any[]) => l.filter(e => e.matches(".is-selected, [aria-selected=true], [data-selected=true], .selected") || e.querySelector(":scope > [aria-current=true], :scope > [aria-pressed=true], :scope > [aria-selected=true]")).map(e => e.getAttribute("data-outline-qid")));
      await p.locator('[data-insp-tab-btn="Show when"], [data-insp-tab-btn="Action"]').filter({ visible: true }).first().click();
      await p.waitForTimeout(300);
      const rule = await p.locator('[data-insp-control$="/show-when"]').filter({ visible: true }).first().evaluate((e: any) => [...e.querySelectorAll("select, input")].filter((x: any) => x.checkVisibility()).map((x: any) => x.tagName === "SELECT" ? x.selectedOptions[0]?.textContent.trim() : x.value).join(" ") || e.innerText);
      c.note(`${name}: selected ${on}, rule "${rule}"`);
      c.is(`${name}: the part`, on, [want]);
      c.ok(`${name}: the rule`, (i % 2 ? /\bNo$/ : /\bYes$/).test(rule.trim()) && /Ready\?/.test(rule), rule);
    }
    c.is("changes sent", p.sent.slice(from).filter(x => !/preview|check-save|\/plan$/.test(x.path)).map(x => `${x.method} ${x.path}`), []); // a drawing or a question what a change would do stores nothing
    c.is("the stored section", row(), before);
    await p.context().close();
  }), T);
  // The canvas has a list of its own under the page, "Not on the page at the start": four buttons as well.
  // Only that each opens its own part is judged here; what they are called is written down (row 6 speaks of Layers).
  it("row 7, the list under the canvas: each of its four buttons pressed", () => run("3.7 under the canvas", async c => {
    const p = await s.open(); c.look(p);
    await go(p, editSection(other, q.id));
    const list = p.locator("[data-canvas-hidden-pick]").filter({ visible: true });
    await list.first().waitFor();
    const names = await list.allInnerTexts(), sent = p.sent.length;
    c.note(`buttons ${JSON.stringify(names)}`);
    c.is("buttons", names.length, 4);
    for (const [i, want] of ["c_bars1", "c_bars2", "r_stars1", "r_stars2"].entries()) {
      await list.nth(i).click();
      await p.waitForTimeout(600);
      const on = await p.locator("[data-outline-qid]:has(> .studio-outline-line [aria-pressed=true]), [data-outline-qid]:has(> [aria-pressed=true])").evaluateAll((l: any[]) => l.map(e => e.getAttribute("data-outline-qid")));
      c.ok(`button ${i + 1} opens another part`, on.includes(want), on);
    }
    c.is("changes sent", p.sent.slice(sent).filter(x => !/preview|check-save|\/plan$/.test(x.path)).map(x => `${x.method} ${x.path}`), []);
    await p.context().close();
  }), T);
});
