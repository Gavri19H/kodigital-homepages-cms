// Throwaway hand check: two real editor windows of two browsers over one store, Look > Templates. Prints every press and what stood on the page after it.
import { mkdirSync } from "node:fs";
import { describe, it } from "vitest";
import { another, dot, enter, go, js, openFolds, press as pressControl, reads, says, scan, stored, startWorld, until, type World } from "./helpers/dyn-t127-page";
import { SETTINGS, control, use } from "./helpers/dyn-t355-2";
import { pressSave } from "./helpers/dyn-t355-3";

const ONLY = process.env.ZZ_ONLY ?? "", WIDTHS = [390, 1280], PICS = process.env.ZZ_PICS ?? "pics";
type List = "images" | "free_text"; type Shape = "html" | "text" | "panel";
const SAY = (o: object) => process.stdout.write("HAND " + JSON.stringify(o) + "\n");
const entry = (list: List, id: string, words: string, shape: Shape) => list === "images"
  ? { id: "img_" + id, url: `https://pictures.example/${id}.png`, alt: words, slot: "above_section", size: "m", align: "left" }
  : { id: "ft_" + id, slot: "above_section", align: "left", blocks: [{ type: "paragraph", [shape === "text" ? "text" : "html"]: words }] };
const place = (list: List) => list === "images" ? "Layout Images" : "Layout Free text";
const boxes = (w: World, list: List) => w.page.locator(list === "images" ? "[data-tplbox-list=images] [data-img-item-alt]" : "[data-tplbox-list=free_text] [data-ft-block-text]");
const kept = (w: World, list: List) => ((w.row().frame as any)[list] ?? []).map((e: any) => e.alt ?? e.blocks.map((b: any) => b.html !== undefined ? b.html : "plain:" + b.text).join("/"));
const width_ = (w: World) => Object.entries(stored(w)).filter(([p]) => /max_width_px$/.test(p)).map(([, v]) => v).join();
const bar = (w: World) => Object.entries(stored(w)).filter(([p]) => /progress/.test(p) && /width/.test(p)).map(([p, v]) => p + "=" + v).join();
const logo = (w: World) => Object.entries(stored(w)).filter(([p]) => /header_logo\.place\.variant$|header\.logo_size$/.test(p)).map(([, v]) => v).join();

class Hand {
  step = 0;
  constructor(public row: string, public width: number, public list: List, public A: World, public B: World) {}
  name(w: World) { return w === this.A ? "A" : "B"; }
  async show(w: World) { await go(w, place(this.list)); await openFolds(w.page); }
  async inBoxes(w: World) { return boxes(w, this.list).evaluateAll(all => all.map(e => (e as any).value)); }
  async note(w: World, pressed: string, picture = true) {
    const words = (await says(w.page)).filter(t => /saved|not confirmed|try again|changed|another|reload|somebody|compare/i.test(t));
    let shown: unknown = null; try { shown = await this.inBoxes(w); } catch (e) { shown = String(e).slice(0, 90); }
    const file = `${this.row}-${String(++this.step).padStart(2, "0")}-${this.name(w)}-${this.width}.png`;
    if (picture) { mkdirSync(PICS, { recursive: true }); await w.page.screenshot({ path: `${PICS}/${file}` }).catch(() => {}); }
    SAY({ row: this.row, width: this.width, n: this.step, window: this.name(w), pressed, says: words, dot: await dot(w), panel: shown, stored: kept(w, this.list), contentWidth: width_(w), logo: logo(w), progress: bar(w), sent: w.answers.splice(0).map(a => a.status), asked: w.asked.splice(0), pic: picture ? file : "" });
  }
  async type(w: World, at: number, words: string, leave = true) {
    const box = boxes(w, this.list).nth(at); await box.scrollIntoViewIfNeeded(); await box.click(); await w.page.keyboard.press("Control+A"); await w.page.keyboard.type(words, { delay: 15 });
    if (leave) await w.page.keyboard.press("Tab"); await w.page.waitForTimeout(350);
  }
  async save(w: World, what = "Save", picture = true) { await pressSave(w); await this.note(w, what, picture); }
  /** Save is pressed; while it reads again after the server's no, `during` is done; then the reading comes. */
  async saveWhile(w: World, what: string, during: () => Promise<unknown>) {
    let sent = false, held = false, open!: () => void; const gate = new Promise<void>(ok => { open = ok; }), at = /\/frame(\?.*)?$/;
    const wait = async (r: any) => { if (r.request().method() === "PUT") sent = true; else if (sent && !held && r.request().method() === "GET") { held = true; await gate; } await r.fallback(); };
    await w.page.route(at, wait); const saving = pressSave(w); saving.catch(() => {});
    try { if (!await until(w.page, () => held, Boolean, 6000)) SAY({ row: this.row, width: this.width, warning: "the Save never read again" }); await during(); } finally { open(); await saving; await w.page.unroute(at, wait); }
    await this.note(w, what);
  }
  async reload(w: World) { await enter(w); await this.show(w); await this.note(w, "reload, open the list again"); }
  async pick(w: World, s: any, v: string) { await use(w, await control(w, s), v); await this.show(w); }
}

const OLD = ["First old", "Second old"];
async function hands(row: string, width: number, list: List, shape: Shape, run: (h: Hand) => Promise<void>) {
  const A = await startWorld(width, {});
  try {
    const f = A.row().frame as object;
    if (shape !== "panel") await A.kit.send("PUT", `/funnels/${A.funnel}/frame`, { frame_config_json: { ...f, [list]: OLD.map((w, i) => entry(list, "p" + (i + 1), w, shape)) } });
    const B = await another(A, width), h = new Hand(row, width, list, A, B);
    if (shape === "panel") { // both entries are made by hand in window A first
      await enter(A); await h.show(A);
      for (const [i, words] of OLD.entries()) {
        const add = (await scan(A.page)).filter(c => c.kind === "button" && /^\+|^add\b/i.test(c.name) && !/theme|variable|block/i.test(c.name)).pop()!; await pressControl(A, add); await A.page.waitForTimeout(400); await openFolds(A.page);
        if (list === "images") { const url = A.page.locator("[data-tplbox-list=images] [data-img-item-url]").nth(i); await url.fill(`https://pictures.example/hand${i}.png`); await url.blur(); }
        await h.type(A, i, words);
      }
      await h.save(A, "made two entries in the panel, Save", false);
    }
    await enter(A); await h.show(A); await enter(B); await h.show(B); A.answers.length = B.answers.length = 0;
    try { await run(h); } catch (e) { await h.note(B, "STOPPED: " + String((e as Error).message).split("\n")[0]!.slice(0, 400)); await h.note(A, "the other window at the stop"); throw e; }
  } finally { await A.close(); }
}

const rows: [string, List, Shape, (h: Hand) => Promise<void>][] = [];
for (const list of ["images", "free_text"] as const) {
  const t = list === "images" ? "images" : "text";
  // 1. Both typed before; A saves first; B: Save, Save again, then (when still refused) old words back, Save; then Logo size, Save; reload.
  for (const shape of ["panel", "html"] as const) rows.push([`${t}-same-${shape}-again`, list, shape, async h => {
    const { A, B } = h; await h.type(A, 0, "Red house"); await h.type(B, 0, "Blue house"); await h.save(A, "typed Red house in the first, Save", false); await h.save(B, "typed Blue house in the same one, Save after A");
    await h.save(B, "Save again, nothing changed");
    await h.pick(B, SETTINGS.size, "Large"); await h.save(B, "Logo size Large, Save");
    if (await dot(B)) { await h.type(B, 0, OLD[0]!); await h.save(B, "own old words back, Save"); await h.save(B, "Save once more"); }
    await h.reload(B); await h.reload(A);
  }]);
  // 2. The other order: B saves first; A is refused, puts the old words back at once, saves; then types in the second and saves; reload.
  rows.push([`${t}-same-panel-back`, list, "panel", async h => {
    const { A, B } = h; await h.type(A, 0, "Red house"); await h.type(B, 0, "Blue house"); await h.save(B, "typed Blue house in the first, Save", false); await h.save(A, "typed Red house in the same one, Save after B");
    await h.type(A, 0, OLD[0]!); await h.save(A, "own old words back, Save"); await h.type(A, 1, "Second by A"); await h.save(A, "typed Second by A in the second, Save"); await h.reload(A); await h.reload(B);
  }]);
  // 3. Typed while the own Save runs (r4 F1), taken back, saved.
  rows.push([`${t}-during-back`, list, "panel", async h => {
    const { A, B } = h; await h.pick(B, SETTINGS.content, "820"); await h.type(A, 0, "Red house"); await h.save(A, "typed Red house in the first, Save", false);
    await h.saveWhile(B, "Content width 820, Save; while it runs typed Blue house in the first", () => h.type(B, 0, "Blue house", false)); await B.page.keyboard.press("Tab"); await B.page.waitForTimeout(400); await h.save(B, "left the box, Save");
    await h.type(B, 0, OLD[0]!); await h.pick(B, SETTINGS.content, "840"); await h.save(B, "own old words back, Content width 840, Save"); await h.reload(B);
  }]);
  // 4. The same with the windows swapped, and Save again instead of taking back.
  rows.push([`${t}-during-again`, list, "panel", async h => {
    const { A, B } = h; await h.pick(A, SETTINGS.content, "820"); await h.type(B, 0, "Blue house"); await h.save(B, "typed Blue house in the first, Save", false);
    await h.saveWhile(A, "Content width 820, Save; while it runs typed Red house in the first and left the box", () => h.type(A, 0, "Red house")); await h.save(A, "Save again, nothing changed"); await h.save(A, "Save a third time"); await h.reload(A); await h.reload(B);
  }]);
  // 5. Two different entries, both typed before.
  rows.push([`${t}-different-panel`, list, "panel", async h => {
    const { A, B } = h; await h.type(A, 0, "Red house"); await h.type(B, 1, "Blue garden"); await h.save(A, "typed Red house in the first, Save", false); await h.save(B, "typed Blue garden in the second, Save after A");
    if (await dot(B)) { await h.save(B, "Save again, nothing changed"); await h.type(B, 1, OLD[1]!); await h.save(B, "own old words back in the second, Save"); await h.type(B, 1, "Blue garden"); await h.save(B, "typed Blue garden again, Save"); } await h.reload(B);
  }]);
}
// 6. Entries stored as plain text (r4 F2).
rows.push(["plain-different", "free_text", "text", async h => {
  const { A, B } = h; await h.type(A, 0, "Red house"); await h.type(B, 1, "Blue garden"); await h.save(A, "typed Red house in the first, Save", false); await h.save(B, "typed Blue garden in the second, Save after A");
  if (await dot(B)) { await h.save(B, "Save again, nothing changed"); await h.type(B, 1, OLD[1]!); await h.save(B, "own old words back in the second, Save"); await h.type(B, 1, "Blue garden"); await h.save(B, "typed Blue garden again, Save"); } await h.reload(B);
}]);
for (const swap of [false, true]) rows.push([`plain-different-during${swap ? "-swapped" : ""}`, "free_text", "text", async h => {
  const [A, B] = swap ? [h.B, h.A] : [h.A, h.B], [a, b] = swap ? [1, 0] : [0, 1]; await h.pick(B, SETTINGS.content, "820"); // the other one is written behind the page in its stored, plain form too
  await h.type(A, a, "Red house"); await h.save(A, `typed Red house in entry ${a + 1}, Save`, false);
  await h.saveWhile(B, `Content width 820, Save; while it runs typed Blue garden in entry ${b + 1}`, () => h.type(B, b, "Blue garden")); await h.save(B, "Save again"); await h.reload(B);
}]);
rows.push(["plain-both-stay-plain", "free_text", "text", async h => { // the other window's Save leaves every entry plain (an older page, or a copy)
  const { A, B } = h; await h.pick(B, SETTINGS.content, "820");
  await A.kit.send("PUT", `/funnels/${A.funnel}/frame`, { frame_config_json: { ...A.row().frame as object, free_text: [entry("free_text", "p1", "Red house", "text"), entry("free_text", "p2", OLD[1]!, "text"), entry("free_text", "p3", "Third by A", "text")] } });
  await h.saveWhile(B, "Content width 820, Save; while it runs typed Blue garden in the second", () => h.type(B, 1, "Blue garden")); await h.save(B, "Save again"); await h.reload(B);
}]);
rows.push(["plain-only-read", "free_text", "text", async h => {
  const { A, B } = h; await h.type(A, 0, "Red house"); await h.save(A, "typed Red house in the first, Save", false); await h.pick(B, SETTINGS.size, "Large"); await h.save(B, "opened Free text, typed nothing; Logo size Large, Save after A"); await h.reload(B);
}]);
rows.push(["plain-same", "free_text", "text", async h => {
  const { A, B } = h; await h.type(A, 0, "Red house"); await h.type(B, 0, "Blue house"); await h.save(A, "typed Red house in the first, Save", false); await h.save(B, "typed Blue house in the same one, Save after A"); await h.save(B, "Save again, nothing changed");
  if (await dot(B)) { await h.type(B, 0, OLD[0]!); await h.save(B, "own old words back, Save"); } await h.reload(B);
}]);

// 7. T355.2: both windows change the same single setting.
for (const [name, s, first, second] of [["logo", SETTINGS.size, "Large", "Small"], ["content", SETTINGS.content, "820", "860"], ["desktop", SETTINGS.desktop, "500", "600"], ["logostored", SETTINGS.size, "Large", "Medium"]] as const) for (const swap of [false, true]) rows.push([`one-${name}-same${swap ? "-swapped" : ""}`, "images", "html", async h => {
  const [A, B] = swap ? [h.B, h.A] : [h.A, h.B], c0 = 0; if (name === "logostored") { await h.pick(A, s, "Small"); await h.save(A, "Logo size Small first, Save", false); await enter(A); await enter(B); } const was = reads(await control(B, s)); SAY({ row: h.row, width: h.width, was });
  await h.pick(A, s, first); await h.pick(B, s, second);
  await h.save(A, `${s.name.source} ${first}, Save`, false); await h.save(B, `${s.name.source} ${second}, Save after ${h.name(A)}`); await h.save(B, "Save again, nothing changed");
  if (await dot(B)) { await use(B, await control(B, s), was); await h.note(B, `picked the old one back (${was || "empty"})`); await h.save(B, "Save"); }
  await h.reload(B); SAY({ row: h.row, width: h.width, shown: reads(await control(B, s)) });
}]);
// 8. The words typed during the Save are changed once more after the line; and two different pictures during a Save.
for (const list of ["images", "free_text"] as const) rows.push([`more-${list}-during-edited`, list, "panel", async h => {
  const { A, B } = h; await h.pick(B, SETTINGS.content, "820"); await h.type(A, 0, "Red house"); await h.save(A, "typed Red house in the first, Save", false);
  await h.saveWhile(B, "Content width 820, Save; while it runs typed Blue house in the first and left the box", () => h.type(B, 0, "Blue house")); await h.type(B, 0, "Blue house by the sea"); await h.save(B, "typed Blue house by the sea, Save"); await h.save(B, "Save again, nothing changed"); await h.reload(B);
}], [`more-${list}-during-different`, list, "panel", async h => {
  const { A, B } = h; await h.pick(B, SETTINGS.content, "820"); await h.type(A, 0, "Red house"); await h.save(A, "typed Red house in the first, Save", false);
  await h.saveWhile(B, "Content width 820, Save; while it runs typed Blue garden in the second", () => h.type(B, 1, "Blue garden")); await h.save(B, "Save again"); await h.reload(B);
}]);

for (const width of WIDTHS) describe(width + "px", () => { for (const [row, list, shape, run] of rows) if (new RegExp(ONLY).test(row)) it(row, { timeout: 180_000 }, () => hands(row, width, list, shape, run)); });
