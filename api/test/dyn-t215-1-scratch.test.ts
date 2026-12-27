// @ts-nocheck
// T215.1: in one screen's Preview the button Gift opens its own new scratch card. Written from the order page alone.
import { afterEach, describe, it } from "vitest";
import { asksFor, closeCard, LINE, lines, look, overlay, pageIn, press, pressGift, shot, stage, tell, verdict } from "./helpers/dyn-t215-rig";

const T = 150_000, NAMES = ["Phone", "Desktop"];
let me;
afterEach(async () => { await me?.s.close(); me = undefined; }, 60_000);
const card = (bad, what, v) => {
  if (v.covers !== 1) bad.push(`${what}: the press ${v.landed ? "reached" : "never reached"} Gift, ${v.covers} covers named Scratch to reveal, words ${JSON.stringify(v.words)}`);
  else if (!v.shape.includes("sheet") || v.shape.length !== 1) bad.push(`${what}: shape ${JSON.stringify(v.shape)}, not one bottom sheet`);
  if (v.covers && !v.inside) bad.push(`${what}: the cover is cut ${JSON.stringify(v.cover)}`);
};
const plain = (bad, what, v) => { if (v.pops || v.covers || !v.words.includes("Welcome") || !v.words.includes("Gift") || v.words.includes("Next")) bad.push(`${what}: not Welcome with Gift alone: ${JSON.stringify([v.words, v.pops])}`); };

for (const width of [390, 1280]) describe(`${width}px`, () => {
  it("T215.1 row 1 Gift opens its own card, only in the page pressed", async () => {
    me = await stage(width); await me.load(); await me.make();
    const { p, s } = me, bad = [], act = await me.action();
    if (width > 390 && !/Open scratch card|Scratch card|pop-up/i.test(act)) throw new Error(`set-up: Action says ${act}`);
    console.log(`T215TELL Action before Preview: ${act}; card ${me.card}; rules ${JSON.stringify(await me.rules(me.f.id))}`);
    await me.preview(); console.log(`T215TELL SENT ${me.w.sent.join("\nT215TELL SENT ")}`);
    await overlay(p).getByRole("button", { name: "Both", exact: true }).click(); await me.stands("Welcome");
    await tell(p, me.w, `row 1 ${width} opened`);
    const got = [];
    for (const i of [0, 1]) {
      const at = pageIn(p, i), other = pageIn(p, 1 - i);
      plain(bad, `${NAMES[i]} before`, await look(at));
      for (const time of ["first", "again"]) {
        const v = await pressGift(p, at); card(bad, `${NAMES[i]} ${time}`, v);
        if (time === "first") { got[i] = v; await shot(p, `row1-${NAMES[i]}-${width}`); }
        plain(bad, `the other page, ${NAMES[i]} ${time}`, await look(other));
        if (v.covers) plain(bad, `${NAMES[i]} ${time} after Close`, await closeCard(p, at));
      }
    }
    console.log(`T215TELL row 1 ${width} after the presses ASKED ${me.w.all.join(" | ")}`);
    if (me.w.refused.length) bad.push(`Help was read: ${me.w.refused.join(" | ")}`);
    const list = await me.rules(me.f.id), n = s.db.prepare("SELECT COUNT(*) AS n FROM leadgen_sections WHERE display_mode='popup'").get().n, stored = s.db.prepare("SELECT content_json AS j FROM leadgen_sections WHERE public_id=?").get(me.first).j;
    if (list.length !== 2 || n !== 2) bad.push(`${list.length} rules and ${n} pop-ups stand, not 2 and 2`);
    if (!/"do":\s*"skip"/.test(stored) || stored.includes(me.card)) bad.push(`stored Gift: ${stored}`);
    for (const i of [0, 1]) { // the visitor's page in a window of the same size
      const v = await me.visitor(...got[i].window);
      const seen = await pressGift(v, v); await shot(v, `row1-visitor-${NAMES[i]}-${width}`);
      if (seen.covers !== 1 || !seen.shape.includes("sheet")) throw new Error(`set-up: the visitor's page shows ${JSON.stringify(seen)}`);
      if (got[i].covers && ["fromBottom", "left", "width", "height"].some(k => Math.abs(seen.cover[k] - got[i].cover[k]) > 3)) bad.push(`${NAMES[i]}: the cover stands ${JSON.stringify(got[i].cover)}, on the visitor's page ${JSON.stringify(seen.cover)}`);
      await v.close();
    }
    verdict(bad);
  }, T);

  it("T215.1 probe: nothing stored by the test", async () => {
    me = await stage(width); await me.load(); await me.make(true);
    console.log(`T215TELL probe Action ${await me.action()}; rules ${JSON.stringify(await me.rules(me.f.id))}`);
    await me.preview(); console.log(`T215TELL probe SENT ${me.w.sent.join("\nT215TELL probe SENT ")}`);
    const v = await pressGift(me.p, pageIn(me.p, 0)); console.log(`T215TELL probe saw ${JSON.stringify(v)} ASKED ${me.w.all.length}`);
    await shot(me.p, `probe-${width}`); if (!v.covers) throw new Error("probe: no cover");
  }, T);

  it("T215.1 row 2 the card refused: one line, then it opens", async () => {
    me = await stage(width); await me.load(); await me.make(); await me.preview(); await me.close();
    const { p, w, s } = me, bad = [], help = w.rule, ids = [me.card, s.rowId("leadgen_sections", me.card)];
    w.rule = q => help(q) ?? (asksFor(q, ids) ? { status: 404, body: '{"error":"not found"}' } : null);
    await me.preview(false);
    for (let i = 0; i < 24 && !(await lines(p)).includes(LINE); i++) await p.waitForTimeout(250);
    await tell(p, w, `row 2 ${width} refused`);
    const said = await lines(p); await shot(p, `row2-refused-${width}`);
    if (said.filter(x => x === LINE).length !== 1) bad.push(`the line stands ${said.filter(x => x === LINE).length} times; it says ${JSON.stringify(said)}; refused were ${JSON.stringify(w.refused)}; asked ${JSON.stringify(w.log)}`);
    await me.close();
    w.rule = help; await me.preview();
    if ((await lines(p)).includes(LINE)) bad.push("the line stands after recovery");
    for (const i of [0, 1]) { const v = await pressGift(p, pageIn(p, i)); card(bad, `${NAMES[i]} after recovery`, v); if (v.covers) await closeCard(p, pageIn(p, i)); }
    await me.close();
    verdict(bad);
  }, T);

  it("T215.1 row 3 Continue stays on Welcome", async () => {
    me = await stage(width); await me.load(); await me.make(); await me.preview();
    const { p } = me, bad = [];
    for (const i of [0, 1]) {
      const at = pageIn(p, i); if (!await press(at, "Continue")) bad.push(`${NAMES[i]}: the press never reached Continue`); await p.waitForTimeout(1500);
      for (const k of [0, 1]) plain(bad, `${NAMES[i]} pressed, ${NAMES[k]}`, await look(pageIn(p, k)));
    }
    await shot(p, `row3-${width}`);
    verdict(bad);
  }, T);
});
