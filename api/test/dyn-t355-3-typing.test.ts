// T355, typing in Templates > Layout around a Save: another window's picture or text and my own words are both kept,
// and an ordinary Save rebuilds no list: scroll, cursor, folds and a begun entry stay.
import { describe, expect, it } from "vitest";
import { dot, enter, go, inWorld, openFolds, press, reads, scan, until, type World } from "./helpers/dyn-t127-page";
import { SETTINGS, control, use, type Setting } from "./helpers/dyn-t355-2";
import { lines, pressSave } from "./helpers/dyn-t355-3";
const T = { timeout: 120_000 }, FRAME = /\/(frame|progress)(\?.*)?$/, CHANGED = /changed in another tab/;
type Place = "Images" | "Free text";
const KEY = { Images: "images", "Free text": "free_text" } as const;
const entry = (p: Place, id: string, v = id) => p === "Images"
  ? { id: "img_" + id, url: `https://pictures.example/${id}.png`, alt: "Word " + v, slot: "above_section", size: "m", align: "left" }
  : { id: "ft_" + id, slot: "above_section", align: "left", blocks: [{ type: "paragraph", text: "Word " + v }] };
const end = (row: string, out: string[]) => { if (out.length) console.log(`${row} WRONG\n${out.join("\n")}`); expect(out).toEqual([]); };
const other = async (w: World, s: Setting) => { const c = await control(w, s); await use(w, c, c.kind === "number" ? (reads(c) === "820" ? "840" : "820") : c.opts.find(o => o !== reads(c) && !/theme|template|own/i.test(o))!); };
const show = async (w: World, place: string) => { await go(w, "Layout " + place); await openFolds(w.page); };
/** The other window: it reads the frame, changes it and stores the whole of it. */
const send = async (w: World, change: (f: any) => void) => {
  const f = await w.page.evaluate(`fetch("/api/admin/leadgen/funnels/${w.funnel}/frame").then(r => r.json()).then(r => r.frame_config || {})`) as any;
  change(f); await w.kit.send("PUT", `/funnels/${w.funnel}/frame`, { frame_config_json: f });
};
const seed = async (w: World, p: Place) => { await send(w, f => { f[KEY[p]] = [entry(p, "p1"), entry(p, "p2")]; }); await enter(w); };
/** What is stored, as id:words. */
const kept = (w: World, p: Place) => ((w.row().frame as any)[KEY[p]] ?? []).map((e: any) => e.id.replace(/^(img|ft)_/, "") + ":" + (p === "Images" ? e.alt : [...JSON.stringify(e.blocks).matchAll(/"([^"]*Word[^"]*)"/g)].map(m => m[1]!.replace(/<[^>]*>/g, ""))[0])).join(", ");
/** The same of the panel. */
const panel = (w: World, p: Place) => w.page.evaluate(`[...document.querySelector('[data-tplbox-list="${KEY[p]}"]').children].map(r => { const f = r.querySelector('[data-img-item-alt]') || [...r.querySelectorAll('textarea,input:not([type=hidden])')].find(e => /^Word/.test(e.value)); return r.querySelector('[data-img-item-id],[data-ft-entry-id]').value.replace(/^(img|ft)_/, '') + ':' + (f ? f.value : ''); }).join(', ')`) as Promise<string>;
/** The words of an entry, found by the entry's own id. */
const field = async (w: World, p: Place, id: string) => {
  await w.page.evaluate(`(() => { document.querySelectorAll('[data-t6]').forEach(e => e.removeAttribute('data-t6'));
    const r = [...document.querySelector('[data-tplbox-list="${KEY[p]}"]').children].find(r => r.querySelector('[data-img-item-id],[data-ft-entry-id]').value.endsWith('_${id}'));
    (r.querySelector('[data-img-item-alt]') || [...r.querySelectorAll('textarea,input:not([type=hidden])')].find(e => /^Word/.test(e.value))).setAttribute('data-t6', ''); })()`);
  return w.page.locator("[data-t6]");
};
/** Presses Save and does something while the request that fits is held back. */
async function during(w: World, fits: (method: string, puts: number) => boolean, act: () => Promise<void>) {
  let open = () => {}, held = false, puts = 0; const gate = new Promise<void>(ok => { open = ok; });
  const wait = async (r: any) => { const m = r.request().method(); if (!held && fits(m, puts)) { held = true; await gate; } if (m === "PUT") puts++; await r.fallback(); };
  await w.page.route(FRAME, wait); const saved = pressSave(w);
  try { if (!await until(w.page, () => held, Boolean, 5000)) throw new Error("the request to hold back never came"); await act(); } finally { open(); await saved; }
  await until(w.page, () => w.busy, x => x === 0); await w.page.waitForTimeout(900); await w.page.unroute(FRAME, wait);
}

for (const width of [1280, 390]) describe(width + "px", () => {
  for (const p of ["Images", "Free text"] as const) {
    it(`T355-typing-1 ${width}: another window adds one under ${p}, I type in the first while my Save reads that: both are stored`, T, () => inWorld(width, {}, async w => {
      const out: string[] = []; await seed(w, p); await other(w, SETTINGS.content); await show(w, p);
      await send(w, f => { f[KEY[p]].push(entry(p, "t3")); });
      await during(w, (m, puts) => m === "GET" && puts > 0, async () => { const f = await field(w, p, "p1"); await f.click(); await f.press("End"); await f.pressSequentially(" mine"); });
      if ((await lines(w)).length) out.push("the first Save says " + await lines(w));
      await w.page.keyboard.press("Tab"); await w.page.waitForTimeout(500);
      const both = "p1:Word p1 mine, p2:Word p2, t3:Word t3"; let now = await panel(w, p); if (now !== both) out.push("the field left, the panel shows " + now);
      await pressSave(w); if ((await lines(w)).length) out.push("the next Save says " + await lines(w)); if (await dot(w)) out.push("the dot stays on");
      if (kept(w, p) !== both) out.push("stored is " + kept(w, p)); now = await panel(w, p); if (now !== both) out.push("after the next Save the panel shows " + now);
      end(`typing-1 ${p} ${width}`, out);
    }));
    it(`T355-typing-5 ${width}: another window adds one under ${p}, I change the first and leave the field while my Save reads that: the next Save stores both`, T, () => inWorld(width, {}, async w => {
      const out: string[] = [], both = "p1:Word p1 mine, p2:Word p2, t3:Word t3"; await seed(w, p); await other(w, SETTINGS.content); await show(w, p);
      await send(w, f => { f[KEY[p]].push(entry(p, "t3")); });
      await during(w, (m, puts) => m === "GET" && puts > 0, async () => { const f = await field(w, p, "p1"); await f.click(); await f.press("End"); await f.pressSequentially(" mine"); await f.press("Tab"); });
      if (await panel(w, p) !== both) out.push("the panel shows " + await panel(w, p)); if (!await dot(w)) out.push("the dot is off");
      await pressSave(w); if ((await lines(w)).length) out.push("the next Save says " + await lines(w)); if (kept(w, p) !== both) out.push("stored is " + kept(w, p));
      end(`typing-5 ${p} ${width}`, out);
    }));
    it(`T355-typing-2 ${width}: Progress > Width saved while I stand in the second under ${p}: scroll, cursor and folds stay`, T, () => inWorld(width, {}, async w => {
      const out: string[] = []; await seed(w, p); await other(w, SETTINGS.width); await show(w, p);
      const look = () => w.page.evaluate(`(() => { const list = document.querySelector('[data-tplbox-list="${KEY[p]}"]'), a = document.activeElement; return {
        scroll: [...document.querySelectorAll('*')].filter(e => e.scrollTop > 0).map(e => Math.round(e.scrollTop)).join(' '), place: 'the field at ' + Math.round(document.querySelector('[data-t6]') ? document.querySelector('[data-t6]').getBoundingClientRect().top / 4 : -1), cursor: a.hasAttribute('data-t6') ? 'in the field at ' + a.selectionStart : a.tagName,
        folds: [...list.querySelectorAll('details')].map(d => +d.open).join(''), rows: [...list.children].map(r => r.t6 ? 'same' : 'new').join(' ') }; })()`) as Promise<Record<string, string>>;
      let was: Record<string, string> = {};
      await during(w, m => m === "PUT", async () => {
        await w.page.evaluate(`[...document.querySelector('[data-tplbox-list="${KEY[p]}"]').children].forEach(r => { r.t6 = true; })`);
        const f = await field(w, p, "p2"); await f.click(); await f.press("Home"); if (!await w.page.evaluate(`[...document.querySelectorAll('*')].some(e => e.scrollTop > 100)`)) throw new Error("nothing is scrolled: the row proves nothing"); was = await look();
      });
      const now = await look();
      // The line of the Save takes room above: either the scroll or the place of the field on the screen is as before.
      const still = now.scroll === was.scroll || now.place === was.place;
      for (const k of Object.keys(was)) if (now[k] !== was[k] && !(still && /scroll|place/.test(k))) out.push(`${k}: ${was[k]} became ${now[k]}`);
      if ((await lines(w)).length) out.push("the Save says " + await lines(w));
      end(`typing-2 ${p} ${width}`, out);
    }));
  }
  it(`T355-typing-3 ${width}: a block begun under Footer stays when Progress > Width is saved`, T, () => inWorld(width, {}, async w => {
    const out: string[] = [], rows = () => w.page.evaluate(`document.querySelector('[data-tplbox-list="footer.blocks"]').children.length`) as Promise<number>;
    await other(w, SETTINGS.width); await show(w, "Footer"); const before = await rows();
    const c = (await scan(w.page)).find(c => c.kind === "button" && /add block/i.test(c.name)); if (!c) throw new Error("no Add block"); await press(w, c); await w.page.waitForTimeout(300);
    if (await rows() !== before + 1) throw new Error("no block begun"); await pressSave(w); await w.page.waitForTimeout(900);
    if (await rows() !== before + 1) out.push(`${before + 1} blocks became ${await rows()}`);
    end("typing-3 " + width, out);
  }));
  it(`T355-typing-4 ${width}: both windows changed the same picture: the line says so, neither is dropped`, T, () => inWorld(width, {}, async w => {
    const p = "Images", out: string[] = []; await seed(w, p); await other(w, SETTINGS.content); await show(w, p);
    await send(w, f => { f.images[0].alt = "Word theirs"; });
    await during(w, (m, puts) => m === "GET" && puts > 0, async () => { const f = await field(w, p, "p1"); await f.click(); await f.press("End"); await f.pressSequentially(" mine"); });
    await w.page.keyboard.press("Tab"); await w.page.waitForTimeout(500); await pressSave(w);
    if (!(await lines(w)).some(t => CHANGED.test(t))) out.push("the next Save says " + JSON.stringify(await lines(w))); if (!await dot(w)) out.push("the dot is off");
    if (kept(w, p) !== "p1:Word theirs, p2:Word p2") out.push("stored is " + kept(w, p)); if (await panel(w, p) !== "p1:Word p1 mine, p2:Word p2") out.push("the panel shows " + await panel(w, p));
    end("typing-4 " + width, out);
  }));
});
