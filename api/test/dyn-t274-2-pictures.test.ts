// T274, the design half: the pictures S0 looks at, and what the design rules find there, printed and never judged. A state that this version of the
// page doesn't reach is taken as it is and named.
import { describe, it } from "vitest";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { judge } from "./helpers/cms-design";
import { LONG, WINDOW, inWindow, nameBox, picture, row, settle, withEvidence, world } from "./helpers/dyn-t249";
import { addCondition, newRule, rest, tell, view } from "./helpers/dyn-t257";
import { open } from "./helpers/dyn-t262";
import { go, inSight, late, net, press, send, stands } from "./helpers/dyn-t274";

const N = JSON.stringify;
const SCREENS = ["offer-rule-stored", "offer-rules-late", "offer-rule-unsure", "offer-rules", "states/state-window-full", "states/state-list-full"] as const;

async function shot(screen: typeof SCREENS[number], width: number) {
  const w = await world({ full: screen === "states/state-list-full" });
  try {
    const o = await open(w, width), { p, h } = o, n = await net(o);
    await withEvidence(p, screen.replace("states/", ""), async () => {
      const missing: string[] = [];
      if (screen === "offer-rule-stored") { await press(o, n, "Spring", "well", true); await nameBox(p).fill("Spring two"); await go(o, n); }
      if (screen === "offer-rule-unsure") { await press(o, n, "Spring", "none"); await rest(h); }
      if (screen === "states/state-window-full") { await newRule(p); await nameBox(p).fill("Spring"); await addCondition(p); await send(o, n, "well", true); await nameBox(p).fill(LONG); await go(o, n); }
      if (screen === "offer-rules-late" || screen === "states/state-list-full") { await late(o, n, "Spring", "lost"); if (!await row(p, "Spring").count()) missing.push("Spring isn't in the list"); await inSight(p, "Spring"); }
      const v = await view(p), inside = screen === "offer-rule-stored" || screen === "offer-rule-unsure" || screen === "states/state-window-full";
      if (inside !== v.open) missing.push(inside ? "the window is closed" : "a window is open");
      if (inside && v.open && screen !== "offer-rule-unsure" && v.title !== "Edit rule") missing.push(`the title is "${v.title}"`);
      if (!inside && v.outside.length) missing.push(`red words: ${N(v.outside.map(x => x.text))}`);
      if (screen === "states/state-window-full" && v.open) await inWindow(p, "Save rule").scrollIntoViewIfNeeded();
      await p.mouse.move(1, 1); await settle(p); await picture(p, screen);
      // the part that is judged: the window, or the smallest box with the pickers and the list; the rules' own names are the person's words
      await p.evaluate(`(() => { const names = ${N(["Winter", "No renters", "Spring", LONG])}, rows = [...document.querySelectorAll("[data-frr-row]")].filter(r => r.checkVisibility());
        for (const r of rows) for (const e of r.querySelectorAll("*")) if (!e.children.length && names.includes(e.textContent.trim())) e.setAttribute("data-t274-name", "");
        let e = document.querySelector("#lg-frr-variant"); while (e.parentElement && !rows.every(r => e.contains(r))) e = e.parentElement; e.setAttribute("data-t274-root", ""); })()`);
      const found = await judge(p, v.open ? { root: WINDOW, content: "#lg-frr-name" } : { root: "[data-t274-root]", content: "[data-t274-name]", tables: true });
      for (const f of found.slice(0, 25)) tell(`T274 OLD LOOK | ${screen} | ${width} | ${f.rule}: ${f.says.replace(/\s+/g, " ").slice(0, 260)}`);
      tell(`T274 | picture ${screen} | ${width} | ${missing.length ? "NOT REACHED: " + missing.join("; ") : "as asked"} | order: ${o.log()} | ${await stands(o)} | ${found.length} findings`);
    });
  } finally { await w.close(); }
}

for (const width of [390, 1280]) describe.skipIf(!hasSqlite)(`T274 the pictures at ${width}px`, () => {
  for (const screen of SCREENS) it(`T274 picture ${screen} at ${width}`, () => shot(screen, width), 115_000);
});
