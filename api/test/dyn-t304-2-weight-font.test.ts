// T304.2: ‘Weight’ and ‘Font’ of a Text are one list each, and they show what counts.
process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
import { expect, it } from "vitest";
import { canvas, drawn, FONTS, inWorld, one, pick, place, reload, reset, row, save, says, SLOW, stored, text, undo, wait, WEIGHTS, WIDTHS, type Given } from "./helpers/dyn-t304-rows";

const BOTH: Given = { old: { weight: "bold", font: "system_sans" }, look: { "text.weight": 300, "text.font": "Poppins" } };
const PLAIN = "The same text with nothing set", SYSTEM = "The same text stored as system sans";
const NEIGHBOURS = [text("p_plain", PLAIN), text("p_system", SYSTEM, { old: { font: "system_sans" } })];
const first = (family: string) => family.split(",")[0]!.replace(/["']/g, "").trim();

for (const width of WIDTHS) {
  for (const [name, key, value, label] of [["Weight", "text.weight", 900, "Black"], ["Letter case", "text.case", "upper", "Upper"]] as const) {
    it(`T304.2 at ${width}: the first computer press on Font holds after Reset on ${name}`, SLOW, () => inWorld(width, {
      look: { "text.weight": 700, "text.font": "Inter", "text.font@desktop": "Roboto", [key + "@desktop"]: value },
    }, [], async (w, p) => {
      await place(p, name, "computer");
      expect(says(await row(p, name))).toBe(label);
      await reset(p, name);
      if (name === "Weight") await p.locator('select[aria-label="Weight"]:focus').waitFor();
      expect((await row(p, name)).tools).not.toContain("Reset");
      expect((await row(p, "Font")).computer).toBe(false);
      await place(p, "Font", "computer");
      // Allow the redraw released by blur to finish before checking the first press.
      await p.waitForTimeout(1500);
      const font = await row(p, "Font");
      expect(font.computer).toBe(true);
      expect(says(font)).toBe("Roboto");
      await undo(p);
      await place(p, name, "computer");
      expect(says(await row(p, name))).toBe(label);
    }));
  }
  it(`T304.2 line 1 at ${width}: ‘Bold’ and 300 stored, one list says ‘Light’`, SLOW, () => inWorld(width, BOTH, [], async (w, p) => {
    const r = await row(p, "Weight"); expect(one(r)).toBe(""); expect(r.all[0]!.kind).toBe("list"); expect(r.choices).toEqual(WEIGHTS); expect(says(r)).toBe("Light"); expect(r.boxes, "no box beside it").toBe(0);
    expect((await drawn(p)).weight).toBe(300);
  }));
  it(`T304.2 line 1 at ${width}: only the older ‘Bold’ stored`, SLOW, () => inWorld(width, { old: { weight: "bold" } }, [], async (w, p) => {
    const r = await row(p, "Weight"); expect(one(r)).toBe(""); expect(r.choices).toEqual(WEIGHTS); expect(says(r)).toBe("Bold"); expect((await drawn(p)).weight).toBe(700); expect(r.grey && r.tools.includes("Reset"), "dot and Reset").toBe(true);
  }));
  it(`T304.2 line 1 at ${width}: only 300 stored`, SLOW, () => inWorld(width, { look: { "text.weight": 300 } }, [], async (w, p) => {
    const r = await row(p, "Weight"); expect(one(r)).toBe(""); expect(r.choices).toEqual(WEIGHTS); expect(says(r)).toBe("Light"); expect((await drawn(p)).weight).toBe(300); expect(r.grey && r.tools.includes("Reset"), "dot and Reset").toBe(true);
  }));
  it(`T304.2 line 2 at ${width}: ‘Font’ is one list, the drawn text follows ‘System sans’ and ‘Inter’`, SLOW, () => inWorld(width, {}, NEIGHBOURS, async (w, p) => {
    const r = await row(p, "Font"); expect(one(r)).toBe(""); expect(r.all[0]!.kind).toBe("list"); expect(r.choices.slice(0, 2)).toEqual(["Theme", "System sans"]); expect(r.choices.slice(2).sort()).toEqual([...FONTS].sort()); expect(says(r)).toBe("Theme");
    const system = (await drawn(p, SYSTEM)).family; expect(system, "System sans is drawn otherwise than the theme").not.toBe((await drawn(p, PLAIN)).family);
    await pick(p, "Font", "System sans"); expect(says(await row(p, "Font"))).toBe("System sans"); expect((await wait(() => drawn(p), d => d.family === system)).family).toBe(system);
    await pick(p, "Font", "Inter"); const now = await row(p, "Font"); expect(one(now)).toBe(""); expect(says(now)).toBe("Inter"); expect(first((await wait(() => drawn(p), d => first(d.family) === "Inter")).family)).toBe("Inter");
    await undo(p); expect(says(await wait(() => row(p, "Font"), v => says(v) === "System sans"))).toBe("System sans"); expect((await wait(() => drawn(p), d => d.family === system)).family).toBe(system);
    expect(await save(w)).toBe(200); expect(stored(w.part(), "Font"), "stored in one place").toEqual({ old: "system_sans", look: null, computer: null });
  }));
  it(`T304.2 line 3 at ${width}: phone and computer each keep their own weight and font`, SLOW, () => inWorld(width, { old: { weight: "light", font: "system_sans" } }, [], async (w, p) => {
    await pick(p, "Weight", "Bold"); await pick(p, "Font", "Inter");
    await place(p, "Weight", "computer"); await pick(p, "Weight", "Black"); await place(p, "Font", "computer"); await pick(p, "Font", "Roboto");
    expect(await save(w)).toBe(200); expect(stored(w.part(), "Weight")).toEqual({ old: null, look: 700, computer: 900 }); expect(stored(w.part(), "Font")).toEqual({ old: null, look: "Inter", computer: "Roboto" });
    await reload(w); for (const [name, phone, computer] of [["Weight", "Bold", "Black"], ["Font", "Inter", "Roboto"]] as const) {
      await place(p, name, "phone"); const a = await row(p, name); expect(one(a)).toBe(""); expect(says(a), name + " on the phone").toBe(phone);
      await place(p, name, "computer"); const b = await row(p, name); expect(one(b)).toBe(""); expect(says(b), name + " on the computer").toBe(computer); await place(p, name, "phone"); }
    await canvas(p, "Phone"); const phone = await drawn(p); expect([phone.weight, first(phone.family)]).toEqual([700, "Inter"]);
    await canvas(p, "Desktop"); const desk = await wait(() => drawn(p), d => d.weight === 900); expect([desk.weight, first(desk.family)]).toEqual([900, "Roboto"]);
  }));
  it(`T304.2 line 4 at ${width}: ‘Role’ and ‘Theme’ give the text back as it was`, SLOW, () => inWorld(width, BOTH, NEIGHBOURS, async (w, p) => {
    await pick(p, "Weight", "Role"); await pick(p, "Font", "Theme"); const plain = await drawn(p, PLAIN), now = await wait(() => drawn(p), d => d.weight === plain.weight && d.family === plain.family);
    expect([now.weight, now.family, now.size, now.line]).toEqual([plain.weight, plain.family, plain.size, plain.line]);
    for (const [name, word] of [["Weight", "Role"], ["Font", "Theme"]] as const) { const r = await row(p, name); expect(one(r)).toBe(""); expect(says(r)).toBe(word); expect(r.grey || r.tools.includes("Reset"), name + ": no dot, no Reset").toBe(false); }
    expect(await save(w)).toBe(200); for (const name of ["Weight", "Font"]) expect(stored(w.part(), name)).toEqual({ old: null, look: null, computer: null });
  }));
}
