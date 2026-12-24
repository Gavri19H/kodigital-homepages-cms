// A restore (the undo of a batch) sends both stored texts of a funnel at once. It refuses in a sentence what the theme
// save refuses, and what is stored stays as it was, byte for byte. A fault that was stored already never stops an undo.
import { describe, expect, it } from "vitest";
import { bytes, call, db, funnelTheme, pair, putTheme, restore, sentences } from "./helpers/dyn-look-d2-saves";
import { FUNNEL } from "./helpers/dyn-look-s6-apply";

// P01-REG-RESTORE-CHECKS: "the restore route refuses what the theme route refuses".
describe("a restore is checked like the theme save", () => {
  const ref = (more: object = {}) => ({ theme_id: "sample", engine: "dyn", ...more });
  const bad: [name: string, theme: object | string, names: RegExp][] = [
    ["a saved theme that does not exist", ref({ theme_id: "thm_gone" }), /thm_gone.*does not exist/],
    ["a settings group that does not exist", { engine: "dyn", dyn: { no_such_group: { a: 1 } } }, /no_such_group/],
    ["a wrong motion group", { engine: "dyn", dyn: { motion: { enter: "fly" } } }, /motion/],
    ["a wrong motion group beside a saved theme", ref({ dyn: { motion: { enter: "fly" } } }), /motion/],
    ["a text size outside its range beside a saved theme", ref({ typography: { base_px: 99 } }), /base text size.*between 10 and 24/],
    ["a colour that is none beside a saved theme", ref({ roles: { accent: "junk" } }), /Accent/],
    ["another page engine", ref({ engine: "other" }), /page engine can't be changed/],
    ["a look outside its range", { engine: "dyn", looks: { headline: { "text.size": 999 } } }, /Text size/],
  ];
  it.each(bad)("%s: refused by both routes, nothing stored", async (_name, theme, names) => {
    putTheme(ref());
    const before = bytes();
    for (const reply of [await call("PUT", funnelTheme, { theme_json: theme }), await restore(theme)]) {
      expect.soft(reply.status).toBe(400);
      expect.soft(sentences(reply)).toMatch(names);
    }
    expect(bytes()).toEqual(before);
  });

  it("puts valid texts back byte for byte, with a saved theme, own values and own looks", async () => {
    putTheme({ engine: "dyn" });
    for (const theme of [ref(), ref({ roles: { accent: "#123456" }, looks: { headline: { "text.size": 30 } } })]) {
      const text = JSON.stringify(theme, null, 2);
      const reply = await restore(text);
      expect([reply.status, sentences(reply)]).toEqual([200, ""]);
      expect(pair().theme_json).toBe(text);
    }
  });

  it("puts back a text without the engine mark a save added", async () => {
    putTheme(ref({ looks: { headline: { "text.size": 30 } } }));
    const text = JSON.stringify({ theme_id: "sample" });
    expect((await restore(text)).status).toBe(200);
    expect(pair().theme_json).toBe(text);
  });

  // A refusal here would leave a half-stored save behind: these faults were stored before the save it takes back.
  it.each([
    ["a saved theme deleted since", { theme_id: "thm_gone", engine: "dyn" }],
    ["an unknown settings group", { engine: "dyn", dyn: { no_such_group: { a: 1 } } }],
    ["an own value outside its range", { theme_id: "sample", engine: "dyn", typography: { base_px: 99 } }],
    ["a look outside its range", { engine: "dyn", looks: { headline: { "text.size": 999 } } }],
  ])("%s, stored already, doesn't stop the undo of another edit", async (_name, theme) => {
    const text = JSON.stringify(theme);
    putTheme(text);
    expect((await call("PUT", funnelTheme, { looks: { sub_line: { "text.size": 18 } } })).status).toBe(200);
    expect(pair().theme_json).not.toBe(text);
    const reply = await restore(text);
    expect([reply.status, sentences(reply)]).toEqual([200, ""]);
    expect(pair().theme_json).toBe(text);
  });

  it("a frame or theme text that stays as stored is not judged again", async () => {
    db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run('{"template":"no_such_template"}', FUNNEL);
    const text = JSON.stringify({ engine: "dyn", controls: { button_size: "l" } });
    putTheme(text);
    const reply = await restore(text);
    expect([reply.status, sentences(reply)]).toEqual([200, ""]);
    expect(pair()).toEqual({ frame_config_json: '{"template":"no_such_template"}', theme_json: text });
  });
});
