import * as S941 from "./helpers/s941";
// T335.1. The canvas keeps the size before: Button, Create account, Free text, Choice, Dropdown.
import { exactWait } from "./helpers/page-ready";
import { createHash } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { answers } from "./helpers/dyn-t308-pieces";
import { js, style } from "./helpers/dyn-t308-page";
import { boxes, changes, choose, closeAll, dot, HEIGHT, heights, look, mine, N, near, note, open, order, part, press, pull, put, readRow, reload, save, seen, stored, tell, toStyle, WITH, type Width } from "./helpers/dyn-t335-late";

const PARTS = ["button", "create-account", "free-text", "choice", "dropdown"];
afterAll(closeAll, 60_000);
for (const width of [390, 1280] as Width[]) describe(width + "px", () => {
  const row = (n: string, name: string, body: (red: string[]) => Promise<void>) => it(`T335.1 ${n} ${name} ${width}`, () => tell(`T335.1 ${n} ${name} ${width}`, body), 190_000);

  for (const name of PARTS) {
    row("line 0", name, async () => { // the way: part, tab, row, both canvases, visitor
      const { w, one } = await part("part-" + name), p = await open(w, one);
      try {
        const h = await readRow(p, "h");
        expect(h.names.filter(x => !x.startsWith("Custom")).sort()).toEqual(["Auto", "Large", "Medium", "Small"]);
        expect(h.names.some(x => x.startsWith("Custom")), N(h)).toBe(true);
        const c = await look(p, one, width), v = await seen(w, one, width);
        console.log(name, width, h.label, h.picked, "canvas", c.height, "visitor", v.height);
        expect(c.height).toBeGreaterThan(0); expect(v.height).toBeGreaterThan(0);
        if (name === "choice" || name === "create-account") { await choose(p, "h", h.names.find(x => x.startsWith("Custom"))!); await look(p, one, width);
          await p.frameLocator("#lg-studio-canvas-frame").locator("[data-m04-height-handle],[data-account-height-handle]").filter({ visible: true }).first().waitFor(); }
      } finally { await p.context().close(); }
    });
    row("line 1", name, async red => {
      const { w, one } = await part("part-" + name), p = await open(w, one);
      try {
        const v: Record<string, number> = {};
        for (const pick of order((await readRow(p, "h")).picked)) {
          await toStyle(p, one); await choose(p, "h", pick);
          const c = await look(p, one, width), r = await readRow(p, "h"); // BEFORE Save
          if (r.picked !== pick) red.push(pick + " picked, the row shows " + r.picked);
          await save(p); const s = await seen(w, one, width); v[pick] = s.height;
          if (!near(c.height, s.height)) red.push(`${pick}: canvas before Save ${c.height}, visitor ${s.height}`);
        }
        if (!(v.Small! < v.Large! && v.Small! <= v.Medium! + 1 && v.Medium! <= v.Large! + 1)) red.push("the visitor sees no order in the sizes " + N(v));
      } finally { await p.context().close(); }
    });
    row("line 4", name, async red => {
      const { w, one } = await part("part-" + name), p = await open(w, one);
      try {
        const pick = (await readRow(p, "h")).picked === "Medium" ? "Small" : "Medium";
        await choose(p, "h", pick); await look(p, one, width); await save(p); const v = await seen(w, one, width);
        await toStyle(p, one); const before = await look(p, one, width);
        await reload(p); await style(p, name === "create-account" ? one.entry : one.q);
        const r = await readRow(p, "h"), after = await look(p, one, width);
        if (r.picked !== pick) red.push(`${pick} saved, after the reload ${r.picked}`);
        if (!near(before.height, after.height)) red.push(`canvas after Save ${before.height}, after the reload ${after.height}`);
        if (!near(after.height, v.height)) red.push(`canvas after the reload ${after.height}, visitor ${v.height}`);
      } finally { await p.context().close(); }
    });
  }

  row("line 2", "free-text", async red => {
    const { w, one } = await part("part-free-text"); await put(w, one, await stored(w, one)); // in the form the server keeps after any save
    const was = await stored(w, one);
    if (!heights(was).some(x => /→("56px"|56)$/.test(x))) throw Error("the older exact height is not there " + N(heights(was)));
    const p = await open(w, one);
    try {
      await choose(p, "h", "Small"); const c = await look(p, one, width); await save(p);
      const is = await stored(w, one), delta = changes(was, is), other = delta.filter(x => !HEIGHT.test(x.split(" ")[0]!) && !WITH.test(x.split(" ")[0]!));
      if (other.length) red.push("more than the height changed " + N(other));
      const left = heights(is).filter(x => !x.endsWith("→0")); // the 0 under it is no height
      if (left.length !== 1 || !/→"?(small|44|44px)"?$/.test(left[0]!)) red.push("not only the new height is stored " + N(left));
      const v = await seen(w, one, width); if (!near(c.height, v.height)) red.push(`canvas before Save ${c.height}, visitor ${v.height}`);
    } finally { await p.context().close(); }
  });

  for (const name of ["choice", "create-account"]) row("line 3", name, async red => {
    const { w, one } = await part("part-" + name), was = await stored(w, one), p = await open(w, one), account = name === "create-account";
    try {
      const d = await pull(p, one, width), h = d.held.height;
      if (!(h > d.before.height + 10)) red.push(`stays as it is while its edge is dragged: ${d.before.height} before, ${h} under the hand, ${d.after.height} let go`);
      if (!(d.after.height > d.before.height + 10)) red.push(`the drag is not kept on the canvas: ${d.before.height} before, ${d.after.height} after`);
      if (h > d.before.height + 10 && !near(h, d.after.height)) red.push(`${h} under the hand, ${d.after.height} after letting go`);
      const all = account ? await boxes(p, true) : [];
      const o = await dot(p, true); if (o) red.push("after the drag " + o);
      await save(p); await toStyle(p, one);
      const kept = changes(was, await stored(w, one)).filter(x => HEIGHT.test(x.split(" ")[0]!)); if (!kept.length) red.push("no height stored"); else note(`line 3 ${name} ${width} stored ${N(kept)}`);
      const c = await look(p, one, width), after = account ? await boxes(p, true) : []; let there: number[] = [];
      const v = await seen(w, one, width, async t => { if (account) there = await boxes(t, false); });
      if (!near(c.height, d.after.height)) red.push(`canvas ${d.after.height} before Save, ${c.height} after`);
      if (!near(v.height, d.after.height)) red.push(`visitor ${v.height}, dragged ${d.after.height}`);
      if (account) {
        if (there.length < 2 || all.length !== there.length) red.push("boxes on canvas and visitor " + N([all, there]));
        for (const [where, list] of [["canvas before Save", all], ["canvas after Save", after], ["visitor", there]] as const)
          if (list.some(x => !near(x, d.after.height))) red.push(`not in all its boxes, ${where} ${N(list)}, dragged ${d.after.height}`);
      }
    } finally { await p.context().close(); }
  });

  row("leave alone name height", "create-account", async red => {
    const { w, one } = await part("part-create-account"), p = await open(w, one);
    try {
      await choose(p, "h", "Large"); await look(p, one, width); await save(p);
      const at = (o: any) => N(o.content_json.components.slice(1, 5).map((c: unknown) => heights(c)));
      const was = await stored(w, one), before = await seen(w, one, width), button = (o: any) => o.content_json.components.find((c: any) => c.type === "ContinueButton"), next = button(was).question_id as string; // the text after it has no Height
      if (!heights(was.content_json.components[1]).length) throw Error("no height stored on the name boxes " + at(was));
      await style(p, next); await pull(p, { ...one, entry: "part-button", q: next }, width, next); await save(p);
      const is = await stored(w, one), after = await seen(w, one, width);
      if (!heights(button(is)).some(x => !N(was).includes(x) && /\d+(px)?"?$/.test(x))) red.push("the drag elsewhere was not stored " + N(changes(was, is)).slice(0, 600));
      if (at(was) !== at(is)) red.push("the stored heights changed " + at(was) + " " + at(is));
      if (!near(before.height, after.height)) red.push(`the name box was ${before.height}, is ${after.height}`);
    } finally { await p.context().close(); }
  });

  row("leave alone typing", "button", async red => {
    const { w, one } = await part("part-button"); let a!: Awaited<ReturnType<typeof answers>>;
    const p = await open(w, one, 1280, async t => { a = await answers(w.s, t, mine(one)); });
    try {
      await look(p, one, width); await choose(p, "h", "Small"); await look(p, one, width);
      a.way = "late"; await press(p, () => a.asked.length);
      for (let i = 0; i < 150 && !a.asked[0]?.status; i++) await p.waitForTimeout(40);
      if (a.asked[0]?.status !== 200) throw Error("the Save did not arrive " + N(a.asked.map(x => x.status)));
      try {
        await p.locator('.studio-cell-inspector [data-insp-tab-btn="Content"]').filter({ visible: true }).first().click();
        const all = p.locator(".studio-cell-inspector :is(input,textarea)").filter({ visible: true });
        const n = (await all.evaluateAll((es: any[]) => es.map(e => e.value))).indexOf("Continue"); if (n < 0) throw Error("no box holds the label");
        await all.nth(n).fill("Go on now"); await p.keyboard.press("ArrowLeft"); await p.keyboard.press("ArrowLeft"); await p.keyboard.press("ArrowLeft"); await p.keyboard.type("x");
        await S941.slow("late");
        a.alive();
      } finally { S941.said("late"); a.release(); }
      const hand = () => js<unknown[]>(p, "(()=>{const e=document.activeElement;return [e.value,e.selectionStart,e.selectionEnd]})()");
      for (const ms of [50, 1500, 1500]) { await exactWait(p, ms); const s = await hand(); if (N(s) !== N(["Go on xnow", 7, 7])) red.push("the box holds " + N(s)); }
      const o = await dot(p, true); if (o) red.push(o);
      if (a.asked.length !== 1) red.push("saves sent " + a.asked.length);
    } finally { a?.release(); await p.context().close(); }
  });
});

/** An older section with stored heights: a Save that touches only its name changes nothing the visitor gets. The sums in the log lay the start beside the build. */
for (const name of PARTS) it(`T335.1 leave alone older section ${name} 390 1280`, () => tell(`T335.1 leave alone older section ${name}`, async red => {
  const { w, one } = await part("part-" + name), old = structuredClone(await stored(w, one)) as any, account = name === "create-account";
  if (!heights(old).length) for (const c of old.content_json.components.slice(1, 5)) c.design_overrides = { size: { height: "large" } };
  await put(w, one, old);
  const ids = old.content_json.components.slice(1, account ? 5 : 2).map((c: any) => c.question_id);
  const drawn = async (width: Width) => { let html = ""; await seen(w, one, width, async t => { html = await js<string>(t, `(()=>${N(ids)}.flatMap(id=>[...document.querySelectorAll('[data-question-id="'+id+'"],[data-question-id="'+id+'"] *')])
      .map(e=>[e.tagName,e.getAttribute("class"),e.getAttribute("style"),e.getBoundingClientRect().height].join(" ")).join("\\n"))()`); }); if (html.length < 40) throw Error("nothing drawn " + html); return html; };
  const before = [await drawn(390), await drawn(1280)]; note(name + " draws " + before.map(h => createHash("sha256").update(h).digest("hex").slice(0, 16)).join(" "));
  const p = await open(w, one);
  try { await p.locator("#lg-section-name").fill("Older " + name); const o = await dot(p, true); if (o) red.push(o); await save(p); } finally { await p.context().close(); }
  for (const [i, width] of ([390, 1280] as Width[]).entries()) { const a = before[i]!.split("\n"), b = (await drawn(width)).split("\n"), n = a.findIndex((x, j) => x !== b[j]);
    if (n >= 0 || a.length !== b.length) red.push(`${width}: ${N([a[n], b[n]])}`); }
}), 190_000);
