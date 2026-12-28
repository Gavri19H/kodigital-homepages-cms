// T304.1: ‘Size’ of a Text has one control, and it shows what counts.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { expect, it } from "vitest";
import { dot, gone, line, pressAndHear } from "./helpers/dyn-t304-pieces";
import { clean, drawn, inWorld, js, one, pick, place, reload, reset, row, save, says, SLOW, stored, text, type, undo, wait, WIDTHS, type Given } from "./helpers/dyn-t304-rows";

const BOTH: Given = { old: { size: "large" }, look: { "text.size": 20 } };
const SMALL = "The same text stored as small", PLAIN = "The same text with nothing set", LARGE = "The same text stored as large";
const NEIGHBOURS = [text("p_small", SMALL, { old: { size: "small" } }), text("p_plain", PLAIN), text("p_large", LARGE, { old: { size: "large" } })];
const BAR = ["Role", "Small", "Medium", "Large", "px"];

for (const width of WIDTHS) {
  it(`T304.1 line 1 at ${width}: ‘Large’ and 20 stored, one bar says px 20`, SLOW, () => inWorld(width, BOTH, [], async (w, p) => {
    const r = await row(p, "Size"); expect(one(r)).toBe(""); expect(r.choices).toEqual(BAR); expect(says(r)).toBe("px 20"); expect((await drawn(p)).size).toBe(20);
    await pick(p, "Size", "Medium"); expect((await row(p, "Size")).box, "the box while a word is picked").toBeNull();
  }));
  it(`T304.1 line 1 at ${width}: only the older ‘Large’ stored`, SLOW, () => inWorld(width, { old: { size: "large" } }, [], async (w, p) => {
    const r = await row(p, "Size"); expect(one(r)).toBe(""); expect(r.choices).toEqual(BAR); expect(says(r)).toBe("Large"); expect(r.grey && r.tools.includes("Reset"), "dot and Reset").toBe(true);
  }));
  it(`T304.1 line 1 at ${width}: only 20 stored`, SLOW, () => inWorld(width, { look: { "text.size": 20 } }, [], async (w, p) => {
    const r = await row(p, "Size"); expect(one(r)).toBe(""); expect(r.choices).toEqual(BAR); expect(says(r)).toBe("px 20"); expect((await drawn(p)).size).toBe(20); expect(r.grey && r.tools.includes("Reset"), "dot and Reset").toBe(true);
  }));
  it(`T304.1 line 2 at ${width}: ‘Small’ alone counts, one Undo brings px 20 back`, SLOW, () => inWorld(width, BOTH, NEIGHBOURS, async (w, p) => {
    const small = (await drawn(p, SMALL)).size; expect(small).not.toBe(20);
    await pick(p, "Size", "Small"); const r = await row(p, "Size"); expect(one(r)).toBe(""); expect(says(r)).toBe("Small");
    expect((await wait(() => drawn(p), d => d.size === small)).size).toBe(small);
    await undo(p); expect(says(await wait(() => row(p, "Size"), v => says(v) === "px 20"))).toBe("px 20"); expect((await wait(() => drawn(p), d => d.size === 20)).size).toBe(20);
    await pick(p, "Size", "Small"); expect(await save(w)).toBe(200); expect(stored(w.part(), "Size"), "stored in one place").toEqual({ old: "small", look: null, computer: null });
  }));
  it(`T304.1 line 3 at ${width}: 5 is refused and not stored, ‘Large’ is saved and comes back`, SLOW, () => inWorld(width, {}, NEIGHBOURS, async (w, p) => {
    const before = JSON.stringify(w.part()), large = (await drawn(p, LARGE)).size;
    await pick(p, "Size", "Large"); await pick(p, "Size", "px"); await type(p, "Size", "5");
    await p.locator("#lg-section-save").click(); await p.waitForTimeout(1500);
    const r = await row(p, "Size"); process.stdout.write(`T304 REFUSED | ${width} | ${says(r)} | ${r.refused}\n`);
    expect(JSON.stringify(w.part()), "nothing stored").toBe(before); expect(w.wire.asked.filter(a => a.status === 200)).toEqual([]);
    expect(one(r)).toBe(""); expect(says(r)).toBe("px 5"); expect(r.refused, "red words under the box").not.toBe("");
    await pick(p, "Size", "Large"); const after = await row(p, "Size"); expect(says(after)).toBe("Large"); expect(after.refused, "the refusal is cleared").toBe("");
    expect(await save(w)).toBe(200); expect(stored(w.part(), "Size")).toEqual({ old: "large", look: null, computer: null });
    await reload(w); expect(says(await row(p, "Size"))).toBe("Large"); expect((await drawn(p)).size).toBe(large);
  }));
  it(`T304.1 line 4 at ${width}: Reset gives ‘Role’ and no box`, SLOW, () => inWorld(width, BOTH, NEIGHBOURS, async (w, p) => {
    const plain = (await drawn(p, PLAIN)).size; await reset(p, "Size"); const r = await wait(() => row(p, "Size"), v => says(v) === "Role");
    expect(one(r)).toBe(""); expect(says(r)).toBe("Role"); expect(r.grey || r.tools.includes("Reset"), "no dot and no Reset with nothing stored").toBe(false);
    expect((await wait(() => drawn(p), d => d.size === plain)).size).toBe(plain);
    expect(await save(w)).toBe(200); expect(stored(w.part(), "Size"), "both stores are given back").toEqual({ old: null, look: null, computer: null });
  }));
}
it("T304.1 at 1280: ‘px’ with an empty box never blocks Save and stores nothing nobody typed", SLOW, () => inWorld(1280, {}, [], async (w, p) => {
  await pick(p, "Size", "px"); const r = await row(p, "Size"); expect(one(r)).toBe("");
  const n = r.box; process.stdout.write(`T304 EMPTY BOX | ${says(r)}\n`); await p.locator("#lg-section-name").fill("Lake"); expect(await save(w)).toBe(200);
  const s = stored(w.part(), "Size"); expect(s.old).toBeNull(); expect(s.look).toBe(n ? Number(n) : null);
}));
it("T304.1 at 1280: a refused Save keeps the choice", SLOW, () => inWorld(1280, { old: { size: "large" } }, [], async (w, p) => {
  await pick(p, "Size", "px"); await type(p, "Size", "22"); const before = JSON.stringify(w.part()); w.wire.way = "refused";
  expect(await pressAndHear(p, p.locator("#lg-section-save"), w.mine, line(p, "Not saved. Try again."))).toBe("");
  expect(JSON.stringify(w.part())).toBe(before); const r = await row(p, "Size"); expect(one(r)).toBe(""); expect(says(r)).toBe("px 22"); expect(await dot(p, true)).toBe("");
  expect(await save(w)).toBe(200); expect(stored(w.part(), "Size")).toEqual({ old: null, look: 22, computer: null });
}));
it("T304.1 at 1280: a lost answer keeps the choice, a second press confirms the single write", SLOW, () => inWorld(1280, { old: { size: "large" } }, [], async (w, p) => {
  await pick(p, "Size", "px"); await type(p, "Size", "22"); w.wire.way = "lost"; const lost = line(p, "Save not confirmed. Try again.");
  expect(await pressAndHear(p, p.locator("#lg-section-save"), w.mine, lost)).toBe(""); const r = await row(p, "Size"); expect(one(r)).toBe(""); expect(says(r)).toBe("px 22");
  // T337 reads back the section first. The cut response hid a successful PATCH.
  expect(w.wire.asked).toMatchObject([{ way: "lost", status: 200 }]);
  const [confirmation] = await Promise.all([
    p.waitForResponse(reply => {
      const url = new URL(reply.url());
      return reply.request().method() === "GET" && url.pathname === w.wire.asked[0]!.path && url.searchParams.get("look_view") === "1";
    }, { timeout: 10_000 }),
    p.locator("#lg-section-save").click(),
  ]);
  expect(confirmation.status()).toBe(200); expect(await clean(w)).toBe("");
  expect(await gone(lost)).toBe(""); expect(await dot(p, false)).toBe(""); expect(w.wire.asked.length).toBe(1);
  expect(stored(w.part(), "Size")).toEqual({ old: null, look: 22, computer: null }); await reload(w); expect(says(await row(p, "Size"))).toBe("px 22");
}));
it("T304.1 at 1280: a double press on Save stores it once and right", SLOW, () => inWorld(1280, BOTH, [], async (w, p) => {
  await pick(p, "Size", "Small"); w.wire.way = "late"; await p.locator("#lg-section-save").click(); await wait(async () => w.wire.asked.length, n => n > 0); expect(w.wire.asked.length).toBe(1);
  await p.locator("#lg-section-save").click({ force: true, timeout: 2000 }).catch(e => process.stdout.write("T304 SECOND PRESS not taken: " + String(e).slice(0, 90) + "\n"));
  w.wire.release(); expect(await clean(w)).toBe(""); process.stdout.write(`T304 SECOND PRESS | ${w.wire.asked.length} saves\n`);
  expect(w.wire.asked.every(a => a.status === 200), JSON.stringify(w.wire.asked.map(a => a.status))).toBe(true); expect(stored(w.part(), "Size")).toEqual({ old: "small", look: null, computer: null }); expect(says(await row(p, "Size"))).toBe("Small");
}));
it("T304.1 at 1280: after each press the focus stays in the row the hand was in", SLOW, () => inWorld(1280, BOTH, [], async (_w, p) => {
  const saw: string[] = [], where = async (what: string) => { await p.waitForTimeout(700); const at = await js<string>(p, `(() => { const e = document.activeElement, T = T304; if (!e || !T.side().contains(e)) return "outside the panel: " + (e ? e.tagName : "none");
    const y = (T.box(e).top + T.box(e).bottom) / 2; for (const n of ["Size", "Weight", "Font", "Minimum height"]) { const at = T.named(n)[0]; if (!at) continue; const a = T.area(at), y = (T.box(e).top + T.box(e).bottom) / 2; if (y > a.top && y < a.bottom) return n; } return "another row: " + e.tagName; })()`);
    process.stdout.write(`T304 FOCUS | ${what} | ${at}\n`); if (at !== what.split(",")[0]) saw.push(`${what}: ${at}`); };
  await pick(p, "Size", "Small"); await where("Size, a word by the mouse"); await p.keyboard.press("Space"); await where("Size, the word again by Space");
  await pick(p, "Size", "px"); await where("Size, px"); await p.keyboard.type("24"); await p.keyboard.press("Enter"); await where("Size, a number and Enter");
  await reset(p, "Size"); await where("Size, Reset");
  await place(p, "Size", "computer"); await where("Size, the screen button"); await place(p, "Size", "phone"); await where("Size, the screen button back");
  await pick(p, "Minimum height", "Large"); await where("Minimum height, a word"); await pick(p, "Minimum height", "Auto"); await where("Minimum height, the first word");
  for (const [name, word] of [["Weight", "Bold"], ["Font", "Inter"]] as const) { const list = (await row(p, name)).all.find(c => c.kind === "list")!; const at = p.locator(`[data-t304-at="${list.id}"]`); await at.focus(); await at.selectOption({ label: word }); await where(name + ", a word of the list"); }
  expect(saw).toEqual([]);
}));
for (const width of WIDTHS) it(`T304.1 at ${width}: a computer value typed over an older word leaves the phone's word as it is`, SLOW, () => inWorld(width, { old: { size: "large" } }, [], async (w, p) => {
  await place(p, "Size", "computer"); await pick(p, "Size", "px"); await type(p, "Size", "30"); const wide = await row(p, "Size"); await place(p, "Size", "phone"); const r = await row(p, "Size");
  expect([says(wide), one(r), says(r)]).toEqual(["px 30", "", "Large"]); expect(await save(w)).toBe(200); expect(stored(w.part(), "Size").computer).toBe(30); await reload(w); expect(says(await row(p, "Size"))).toBe("Large");
}));
