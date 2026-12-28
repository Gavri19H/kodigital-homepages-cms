// T304.3: ‘Line height’, ‘Minimum height’ and ‘Maximum width’ of a Text have one control each.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { expect, it } from "vitest";
import { drawn, inWorld, one, pick, reload, row, save, says, SLOW, stored, text, type, undo, wait, WIDTHS, WORDS, type Given } from "./helpers/dyn-t304-rows";

const THREE = ["Line height", "Minimum height", "Maximum width"] as const;
// the neighbours have the same words and one full stop more, so that they break into the same lines
const PLAIN = WORDS + ".", MEDIUM = WORDS + "..", near = (a: number, b: number) => Math.abs(a - b) <= 1.5;
const NEIGHBOURS = [text("p_plain", PLAIN), text("p_medium", MEDIUM, { size: { height: "large", width: "s" } })];

for (const width of WIDTHS) {
  it(`T304.3 line 1 at ${width}: nothing set, one control each with every choice of today once`, SLOW, () => inWorld(width, {}, [], async (w, p) => {
    const saw = []; for (const name of THREE) { const r = await row(p, name); saw.push([name, one(r), says(r)]); process.stdout.write(`T304 CHOICES | ${width} | ${name} | ${r.choices.join(" / ")}\n`); }
    expect(saw).toEqual([["Line height", "", "Not set"], ["Minimum height", "", "Auto"], ["Maximum width", "", "Full"]]);
    expect((await row(p, "Line height")).choices).toEqual(["Not set", "px", "×"]); expect((await row(p, "Minimum height")).choices).toEqual(["Auto", "Small", "Medium", "Large", "px"]);
    const wide = (await row(p, "Maximum width")).choices; expect(wide.slice(0, 5)).toEqual(["Full", "Small", "Medium", "Large", "Content"]); expect(wide.slice(-2)).toEqual(["px", "%"]);
    expect(wide.filter(c => !["Full", "Small", "Medium", "Large", "Content", "None", "px", "%"].includes(c)), "no other word").toEqual([]); expect(new Set(wide).size).toBe(wide.length);
  }));
  for (const [what, given, line, wide] of [
    ["older fields only", { old: { line_height_pct: 180 }, size: { width: "m" } }, "× 1.8", "Medium"],
    ["look only", { look: { "text.line_height": "1.8x", "size.max_width": 200 } }, "× 1.8", "px 200"],
    ["both stores", { old: { line_height_pct: 120 }, size: { width: "m" }, look: { "text.line_height": "1.8x", "size.max_width": "50%" } }, "× 1.8", "% 50"],
  ] as [string, Given, string, string][]) it(`T304.3 line 2 at ${width}: ${what}`, SLOW, () => inWorld(width, given, [], async (w, p) => {
    const a = await row(p, "Line height"), b = await row(p, "Maximum width"); expect([one(a), says(a), one(b), says(b)]).toEqual(["", line, "", wide]);
    const d = await drawn(p); expect(near(d.line, d.size * 1.8), `drawn line ${d.line} at ${d.size} px`).toBe(true); for (const r of [a, b]) expect(r.grey && r.tools.includes("Reset"), "dot and Reset").toBe(true);
  }));
  it(`T304.3 line 3 at ${width}: words and numbers, the control and the drawn text follow`, SLOW, () => inWorld(width, {}, NEIGHBOURS, async (w, p) => {
    const ref = await drawn(p, MEDIUM), plain = await drawn(p, PLAIN);
    const step = async (name: string, choice: string, value: string | null, right: (d: Awaited<ReturnType<typeof drawn>>) => boolean) => { await pick(p, name, choice); if (value !== null) await type(p, name, value);
      const r = await row(p, name); expect([name, one(r), says(r)]).toEqual([name, "", value === null ? choice : `${choice} ${value}`]); const d = await wait(() => drawn(p), right); expect(right(d), `${name} ${choice} ${value ?? ""} is drawn: ${JSON.stringify(d)}, beside it ${JSON.stringify(ref)}`).toBe(true); };
    await step("Minimum height", "Large", null, d => near(d.height, ref.height)); await step("Minimum height", "px", "230", d => near(d.height, 230)); await step("Minimum height", "Auto", null, d => near(d.height, plain.height));
    await step("Maximum width", "Small", null, d => near(d.width, ref.width)); await step("Maximum width", "px", "200", d => near(d.width, 200)); await undo(p);
    await step("Maximum width", "%", "50", d => d.width < plain.width * .56 && d.width > plain.width * .44); await step("Maximum width", "Full", null, d => near(d.width, plain.width));
    await step("Line height", "px", "40", d => near(d.line, 40)); await step("Line height", "×", "2", d => near(d.line, d.size * 2)); await step("Line height", "Not set", null, d => near(d.line, plain.line));
  }));
  it(`T304.3 line 4 at ${width}: 1.5, 70 and 200 come back after Save and reload`, SLOW, () => inWorld(width, { old: { line_height_pct: 120 }, size: { height: "medium", width: "m" } }, [], async (w, p) => {
    await pick(p, "Line height", "×"); await type(p, "Line height", "1.5"); await pick(p, "Minimum height", "px"); await type(p, "Minimum height", "70"); await pick(p, "Maximum width", "px"); await type(p, "Maximum width", "200");
    expect(await save(w)).toBe(200); expect(THREE.map(n => stored(w.part(), n)), "each in one place").toEqual([{ old: null, look: "1.5x", computer: null }, { old: null, look: 70, computer: null }, { old: null, look: 200, computer: null }]);
    await reload(w); const now = []; for (const n of THREE) { const r = await row(p, n); now.push([one(r), says(r)]); } expect(now).toEqual([["", "× 1.5"], ["", "px 70"], ["", "px 200"]]);
    const d = await drawn(p); expect(near(d.width, 200) && d.height >= 69 && near(d.line, d.size * 1.5), JSON.stringify(d)).toBe(true);
  }));
}
it("T304.3 at 1280: a saved word comes back as that word, and another word takes its place", SLOW, () => inWorld(1280, {}, [], async (w, p) => {
  const saw: unknown[] = []; for (const [tall, wide] of [["Large", "Medium"], ["Small", "Small"], ["Auto", "Full"]] as const) {
    await pick(p, "Minimum height", tall); await pick(p, "Maximum width", wide); expect(await save(w)).toBe(200); await reload(w);
    const a = await row(p, "Minimum height"), b = await row(p, "Maximum width"); saw.push([one(a), says(a), one(b), says(b)]);
    if (tall === "Auto") expect([stored(w.part(), "Minimum height"), a.grey || a.tools.includes("Reset")]).toEqual([{ old: null, look: null, computer: null }, false]); }
  expect(saw).toEqual([["", "Large", "", "Medium"], ["", "Small", "", "Small"], ["", "Auto", "", "Full"]]);
}));
