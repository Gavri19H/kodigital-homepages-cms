// T327 design of the funnel's Settings, at rest and with the sentence standing. The marks, pictures and planted breaks are T229's.
import { describe, it } from "vitest";
import { withEvidence } from "./helpers/dyn-t228";
import { design } from "./helpers/dyn-t229-design";
import { LINE, PANEL, SAVE, TRIAL, book, lineIn, look, open, press, put, row, win } from "./helpers/dyn-t327-settings";

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  for (const state of ["at rest", "with the sentence"] as const) it(`Design screens-settings ${state} ${width}`, TRIAL, async () => {
    const st = await open(width), b = book("Design screens-settings", width);
    try {
      const w = await win(st), { page } = w;
      await withEvidence(page, "design-settings", async () => {
        if (state === "with the sentence") {
          await st.s.send("PUT", `/variants/${st.version}`, { lander_headline: "There" });
          await put(page, row("Headline"), "Here"); await press(w);
          b.say("the sentence stands", await lineIn(page), LINE, (await look(page)) || "no line");
          // One place: once, in the panel, beside its Save, whole and not cut off.
          const at = await page.evaluate(`(() => { const all = [...document.querySelectorAll("body *")].filter(e => e.checkVisibility() && [...e.childNodes].some(n => n.nodeType === 3 && n.data.includes(${JSON.stringify(LINE)})));
            const e = all[0], r = e && e.getBoundingClientRect(), s = document.querySelector(${JSON.stringify(SAVE)}).getBoundingClientRect();
            return { times: all.length, inside: !!e && !!e.closest(${JSON.stringify(PANEL)}), cut: !!e && (e.scrollWidth > e.clientWidth + 1 || r.left < 0 || r.right > innerWidth), away: e ? Math.round(Math.max(0, r.top - s.bottom, s.top - r.bottom)) : -1 }; })()`) as Record<string, any>;
          b.say("once, in the panel, by its Save, not cut", at.times === 1 && at.inside && !at.cut && at.away >= 0 && at.away <= 40, "1, inside, whole, within 40", at);
        }
        const wrong = await design(page, `screens-settings${state === "at rest" ? "" : "-line"}`, width, { root: PANEL, tabs: true, fits: false, names: ["East"] });
        b.say(`the design rules ${state}`, !wrong.length, "nothing", wrong.length ? wrong.join(" ; ") : "nothing");
        for (const line of wrong) process.stdout.write(`T327 | Design screens-settings | ${line.slice(0, 300)}\n`);
      });
      b.end();
    } finally { await st.close(); }
  });
});
