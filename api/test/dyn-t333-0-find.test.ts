// Records what the version before draws (fixtures/dyn-t333-before.json). Runs only with T333_RECORD=1.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import { world } from "./helpers/dyn-t226-page";
import { carrier, setup } from "./helpers/dyn-t309-table";
import { editor } from "./helpers/t41-stage";
import { cars, drawn, IconRow, OLDER, PARTS17, pick, picked, put, say, setting, stored } from "./helpers/dyn-t333";
const FILE = new URL("./fixtures/dyn-t333-before.json", import.meta.url);
it.runIf(process.env.T333_RECORD)("T333.0 record", async () => {
  const table: any = existsSync(FILE) ? JSON.parse(readFileSync(FILE, "utf8")) : {};
  const list = PARTS17.filter(p => !table[p]?.done), w = await world([...new Set(list.map(carrier))]); cars(w);
  const lane = async () => { for (let part; (part = list.shift());) {
    const p = await editor(w.s, 1280); let r: IconRow | undefined, step = "start"; const t: any = table[part] = { kinds: {} };
    try {
      r = new IconRow(w, part, setting(), await setup(w, part), p); await r.start();
      if (part === "answer-toast") r.body = await r.f.read();
      step = "none"; t.kinds.none = { ...await drawn(r, [390,1280], [1280]), picked: await picked(r) };
      step = "press"; await pick(r, "accent"); await r.save(); t.place = Object.keys(await stored(r)); t.pressed = await drawn(r, [390], [1280]);
      for (const where of [...new Set([t.place[0], OLDER])]) for (const kind of ["error", "#2244aa", "own_2244aa"]) {
        if (/^look/.test(where) && kind.startsWith("own_")) continue; // the look keeps an own colour as "#", never as own_
        step = where + " " + kind; await put(r, { [where]: kind }); await r.reload();
        t.kinds[(where === t.place[0] ? "own " : "older ") + kind] = { ...await drawn(r, [390], [1280]), picked: await picked(r) };
      }
      t.done = true;
    } catch (e) { t.failed = step + ": " + String(e).slice(0,300); }
    finally { for (const v of r?.visitors.values() ?? []) await v.context().close().catch(() => {}); await p.context().close(); writeFileSync(FILE, JSON.stringify(table, null, 1)); }
    say("R | " + part + " | " + (t.failed ?? "done") + " | " + t.place + " | " + Object.entries(t.kinds).map(([k, v]: any) => k + ": c " + v["canvas 1280"] + " v " + v["visitor 390"] + " p " + v.picked).join(" ; ").replace(/rgb/g, ""));
  } };
  try { await Promise.all([lane(), lane(), lane(), lane()]); } finally { await w.close(); }
}, 270000);
