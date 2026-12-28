// T320.2: after a number is typed no name stays picked or stored, and the other way round. Every row has its own funnel and is read at 390 and 1280.
import { afterAll, beforeAll, describe, it } from "vitest";
import { both, history, isName, isNumber, N, near, onCanvas, oneName, oneOwner, open, other, owners, PAIRS, part, pick, picsDir, plant, read, reset, rest, row, saveSection, screen, start, sure, turn, type, visitors, type World } from "./helpers/dyn-t320-2-size";
const T = 240_000;
describe("T320.2 one size, one value", () => {
  let w: World; beforeAll(async () => { w = await start(); }, 90_000); afterAll(async () => { await w?.close(); }, 15_000);
  for (const x of PAIRS) {
    const [A, B, C] = x.names, [n, m] = x.px, id = (r: string) => `T320.2-14 ${x.name} row ${r}`, title = (r: string) => `${id(r)} at 390 and 1280`;
    it.concurrent(title("1 and 2"), () => turn(() => row(id("1+2"), async (red, note) => {
      const one = await screen(w, x, "clean"), p = await open(w, one); try {
        const cv = () => both(v => onCanvas(p, one, x, v)), pg = () => visitors(w, one, x);
        await pick(p, x, B); const small = await cv(); await pick(p, x, A); const named = await cv(); note(`${B} draws ${N(small)}, ${A} ${N(named)}`);
        if (near(small, named)) note(`${A} and ${B} draw the same`);
        let last = "", was = await part(w, one); const check = async (when: string, name: string | null, want: number[], drawn: number[]) => { const why = await sure(p, async () => { const r = await read(p, x); last = r.number; return name ? isName(r, name, n) : isNumber(r, n); }); if (name && last) note(`${when}: box shows ${last}`); if (why) red(`${when}: ${why}`); if (!near(drawn, want)) { drawn = await cv(); if (!near(drawn, want)) red(`${when}: canvas draws ${N(drawn)}, not ${N(want)}`); } };
        const kept = async (when: string, name: string | null, want: number[]) => { await saveSection(p, one).catch(e => red(`${when}: ${e.message}`)); const c = await part(w, one), why = name ? oneName(was, c, x) : oneOwner(c, x); was = c; if (why) red(`${when} saved: ${why}`); else note(`${when} saved ${owners(c, x).join() || "no size"}`);
          await check(when + ", after a reload", name, want, await cv()); const v = await pg(); if (!near(v, want)) red(`${when}: the visitor sees ${N(v)}, not ${N(want)}`); return c; };
        await type(p, x, n); await check(`${A}, then ${n}`, null, [n, n], await cv());
        if (picsDir()) await p.screenshot({ path: `${picsDir()}/${x.name.replaceAll(" ", "-")}-typed.png` });
        await plant(p, x, await kept(`${A}, then ${n}`, null, [n, n]), n);
        await pick(p, x, A); await check(`${n}, then ${A}`, A, named, await cv()); await kept(`${n}, then ${A}`, A, named);
      } finally { await p.context().close(); }
    })), T);
    it.concurrent(`${id("3")} on the canvas at 390`, () => turn(() => row(id("3"), async (red, note) => {
      const one = await screen(w, x, "clean"), p = await open(w, one); try {
        const now = async () => { const r = await read(p, x); return N([r.picked, r.number, await onCanvas(p, one, x, 390)]); };
        const s0 = await now(), before = await part(w, one); await pick(p, x, A); const s1 = await now(); await type(p, x, m); const s2 = await now();
        const walk = async (what: "undo" | "redo", want: string, name: string) => { const met: string[] = []; for (let i = 0; i < 3; i++) { if (!await history(p, what)) { met.push("no more"); break; } let s = await now(); if (s !== want) { await p.waitForTimeout(1200); s = await now(); } if (s === want) { if (i) note(`${what} to ${name} took ${i + 1} presses`); return; } met.push(s); } red(`${what} did not come to ${name} ${want}: ${met.join(" > ")}`); };
        await walk("undo", s1, A); await walk("undo", s0, "the start"); await walk("redo", s1, A); await walk("redo", s2, String(m));
        if (!await reset(p, x)) { note(`no Reset beside ${m}`); return; }
        let end = await now(); if (![s0, s1].includes(end)) { await p.waitForTimeout(2500); end = await now(); } if (picsDir()) await p.screenshot({ path: `${picsDir()}/${x.name.replaceAll(" ", "-")}-reset.png` });
        if (![s0, s1].includes(end)) red(`Reset leaves ${end}, neither ${A} ${s1} nor the start ${s0}`); else note(`Reset goes back to ${end === s1 ? A : "the start"}`);
        await other(p); await saveSection(p, one); const c = await part(w, one); note(`after Reset stored ${owners(c, x).join(" + ") || "no size"}`); if (owners(c, x).length !== (end === s1 ? 1 : 0)) red(`after Reset stored ${owners(c, x).join(" + ") || "nothing"}`);
        const was = JSON.parse(rest(before, x)) as [string, unknown][], is = new Map(JSON.parse(rest(c, x)) as [string, unknown][]), lost = was.filter(([k, v]) => !/weight|emphasis/.test(k) && N(is.get(k)) !== N(v)).map(([k]) => k);
        if (lost.length) red("Reset changed more than the size: " + lost.join(", "));
      } finally { await p.context().close(); }
    }, [390])), T);
    it.concurrent(title("4"), () => turn(() => row(id("4"), async (red, note) => {
      const one = await screen(w, x, "both"), was = owners(await part(w, one), x); if (was.length !== 2) red("could not store both: " + was);
      const v0 = await visitors(w, one, x), p = await open(w, one); try {
        const cv = () => both(v => onCanvas(p, one, x, v)), c0 = await cv(); note(`holds ${was.join(" + ")}, draws ${N(v0)}`); if (!near(c0, v0)) red(`opened: canvas ${N(c0)}, the visitor ${N(v0)}`);
        const did = await other(p); await saveSection(p, one); const c1 = await cv(), v1 = await visitors(w, one, x); if (!near(c1, v0) || !near(v1, v0)) red(`after ${did}: canvas ${N(c1)}, the visitor ${N(v1)}, before ${N(v0)}`);
        const fresh = await screen(w, x, "clean"), f = await open(w, fresh); let want: number[]; try { await pick(f, x, C); want = await both(v => onCanvas(f, fresh, x, v)); } finally { await f.context().close(); }
        const r = await read(p, x), picked = isNumber(r, n), held = await part(w, one); if (picked && near(v0, [n, n])) note(`panel while both are stored: ${picked}`);
        await pick(p, x, C); await saveSection(p, one); const c = await part(w, one), why = oneName(held, c, x); if (why) red(`${C} picked over both: ${why}`); else note(`${C} saved ${owners(c, x).join() || "no size"}`);
        const s = await sure(p, async () => isName(await read(p, x), C, n)); if (s) red(`${C} picked over both, after a reload: ${s}`); const c2 = await cv(), v2 = await visitors(w, one, x); if (!near(c2, v2)) red(`${C} over both: canvas ${N(c2)}, the visitor ${N(v2)}`); if (near(v2, [n, n])) red(`${C} over both still draws ${n}`); else if (!near(v2, want)) red(`${C} over both draws ${N(v2)}, on a part without a size ${N(want)}`); else note(`${C} draws ${N(v2)}`);
      } finally { await p.context().close(); }
    })), T);
    if (x.look) it.concurrent(title("5"), () => turn(() => row(id("5"), async (red, note) => {
      const l = x.look!, one = await screen(w, x, "look"), v0 = await visitors(w, one, x), p = await open(w, one); try {
        const cv = () => both(v => onCanvas(p, one, x, v)), c0 = await cv(), r = await read(p, x); note(`look ${N(l.values)} draws ${N(v0)}`); if (!near(c0, v0)) red(`opened: canvas ${N(c0)}, the visitor ${N(v0)}`);
        const why = /^\d/.test(l.shows) ? isNumber(r, +l.shows) : isName(r, l.shows, null); if (why) red("opened: " + why);
        const had = await part(w, one), held = /^\d/.test(l.shows) ? +l.shows : null; await pick(p, x, l.other); const c1 = await cv(); await saveSection(p, one); const one1 = oneName(had, await part(w, one), x); if (one1) red(`${l.other} over the look: ${one1}`);
        const s = isName(await read(p, x), l.other, held); if (s) red(`${l.other} over the look: ${s}`); const v1 = await visitors(w, one, x); if (!near(c1, v1) || near(v1, v0)) red(`${l.other} over the look: canvas ${N(c1)} before Save, the visitor ${N(v1)}, before ${N(v0)}`);
        await type(p, x, m); await saveSection(p, one); const two = oneOwner(await part(w, one), x); if (two) red(`${m} over the look: ${two}`); const v2 = await visitors(w, one, x); if (!near(v2, [m, m])) red(`${m} over the look: the visitor sees ${N(v2)}`);
      } finally { await p.context().close(); }
    })), T);
    if (x.entry === "part-headline") for (const [form, seed] of [["number", { number: 23 }], ["look", { look: { "text.size": 23 } }]] as const)
      it.concurrent(`T320.2-13 ${x.name} stored 23 as a ${form} at 390 and 1280`, () => turn(() => row(`T320.2-13 stored as a ${form}`, async (red, note) => {
        const one = await screen(w, x, seed), p = await open(w, one); try {
          const cv = () => both(v => onCanvas(p, one, x, v)), c0 = await cv(); if (!near(c0, [23, 23])) red(`opened: canvas ${N(c0)}, not 23`);
          await pick(p, x, "Extra large"); const c1 = await cv(); if (!near(c1, [40, 40])) red(`before Save: canvas ${N(c1)}, not 40`); const s = isName(await read(p, x), "Extra large", 23); if (s) red("before Save: " + s);
          await saveSection(p, one); const c = await part(w, one), why = oneOwner(c, x); if (why) red("saved: " + why); else note("stored " + owners(c, x)); const v = await visitors(w, one, x); if (!near(v, [40, 40])) red(`the visitor sees ${N(v)}, not 40`);
        } finally { await p.context().close(); }
      })), T);
  }
});
