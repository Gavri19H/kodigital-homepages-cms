// T312, repair 1: what waits after a half Save and after Archive, the dot, the fields from an example, a second rename, the line of 'Save the reading'. Written blind, from the order.
import { afterEach, describe, it, vi } from "vitest";
import { run } from "./helpers/dyn-t03-rows";
import { picture } from "./helpers/cms-design";
import { hasSqlite } from "./helpers/x06-a2-sqlite";
import { atDesk, calm, fill, hear, kept, LINE, N, nap, NOT, offer, own, placement, plant, press, said, T, tab, type, WIDTHS } from "./helpers/dyn-t312";
import { archive, css, dot, dots, generate, lie, listen, mapped, mapQuestion, messages, nameBox, newest, place, remap, rename, rest, stageLine, topSave, typed, underButton, waits, ways, window2 } from "./helpers/dyn-t312r";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;
const READ = "Save the reading" as const, MINE = "result.here";

describe.skipIf(!hasSqlite)("T312 repair 1", () => {
  afterEach(() => { vi.restoreAllMocks(); });
  for (const width of WIDTHS) describe(`${width}px`, () => {
    it(`R1: the offer is stored, its version isn't: the reading still waits at ${width}px`, () => run(`R1 ${width}`, async c => {
      for (const how of ["lost", "refused"] as const) await atDesk(width, null, async d => {
        const w = await ways(d); await fill(d, "Placement label", "Zip code"); await type(d, READ, MINE);
        if (how === "lost") await plant(c, d, "R1", "the dot hidden", () => waits(d, MINE), () => css(d, "head", `const s = document.createElement("style"); s.id = "t312r-hide"; s.textContent = '[title="Unsaved changes"]{display:none!important}'; e.append(s)`), () => css(d, "#t312r-hide", "e.remove()"), /no orange dot/);
        const n = kept(d.w).count, was = d.loads(); w.next = how; const sent = await press(d, "Save");
        c.note(`${how}: ${sent.join(" > ")}; said ${N(await said(d))}; page loaded anew ${d.loads() - was} times`);
        c.is(`${how}: set-up, the version's request`, w.seen, [`version ${how}`]); c.is(`${how}: the offer is stored, no version`, [placement(d.w), kept(d.w).count, kept(d.w).reading], ["Zip code", n, "result.a"]);
        c.is(`${how}: what waits`, await waits(d, MINE), []);
        const asks = await d.asks(); c.is(`${how}: a reload asks`, asks, true); if (!asks) { c.note(`${how}: the reload took the reading away, no second Save`); return; }
        c.is(`${how}: after 'stay' the box`, await typed(d), MINE);
        c.note(`${how}, Save again: ${(await press(d, "Save")).join(" > ")}`);
        c.is(`${how}, Save again: stored once`, [kept(d.w).reading, kept(d.w).count, kept(d.w).used, placement(d.w)], [MINE, n + 1, true, "Zip code"]);
        c.is(`${how}, Save again: the dot`, await dot(d, false), []); c.is(`${how}, Save again: the box`, await typed(d), MINE);
      });
    }), T);

    it(`R2: Archive doesn't take a typed reading away at ${width}px`, () => run(`R2 ${width}`, async c => {
      await atDesk(width, null, async d => {
        await type(d, READ, MINE); const was = d.loads(), still = async () => [...d.loads() === was ? [] : ["the page loaded itself anew"], ...await typed(d) === MINE ? [] : [`the typed reading is gone, its box holds ${N(await typed(d))}`]];
        const it = await own(d, READ); await plant(c, d, "R2", "the box emptied", still, () => it.evaluate((e: any) => { e.value = ""; }), () => it.evaluate((e: any, v) => { e.value = v; }, MINE), /the typed reading is gone/);
        const { asked, leaving } = await archive(d); c.note(`Archive asked ${N(asked)}, leaving asked ${leaving} times, loaded anew ${d.loads() - was} times, status ${offer(d.w).status}, dot ${N(await dots(d))}`);
        c.ok("Archive asks first", asked.length > 0, asked); c.is("the offer in the database", offer(d.w).status, "archived"); c.is("after Archive", await still(), []);
      });
    }), T);

    it(`R3: no dot on a page nobody touched at ${width}px`, () => run(`R3 ${width}`, async c => {
      await atDesk(width, null, async d => {
        await nap(2500); c.is("untouched", await dot(d, false), []);
        await plant(c, d, "R3", "a dot beside the name", () => dot(d, false), () => css(d, "body", `const s = document.createElement("i"); s.id = "t312r-dot"; s.title = "Unsaved changes"; s.style.cssText = "position:fixed;left:200px;top:80px;width:6px;height:6px;border-radius:50%;background:#B87300"; e.append(s)`), () => css(d, "#t312r-dot", "e.remove()"), /the orange dot is there/);
        await own(d, "Save"); await own(d, READ); await tab(d.p, "Card"); await nap(1500); c.is("only looked at What it sends, the reading and Card", await dot(d, false), []);
        c.is("untouched: a reload asks", await d.asks(), false);
      });
      await atDesk(width, null, async d => { await type(d, READ, MINE); await nap(1500); const s = await dots(d), asks = await d.asks(); c.note(`only a reading typed: dot ${s.length ? `there ${N(s)}` : "not there"}, a reload asks ${asks}`); });
    }), T);

    it(`R4: the fields from an example, the answer lost at ${width}px`, () => run(`R4 ${width}`, async c => {
      for (const how of ["stored", "lost"] as const) await atDesk(width, null, async d => {
        const w = await ways(d), ear = await listen(d), n = kept(d.w).count;
        if (how === "stored") await plant(c, d, "R4", "a line that nothing was generated", async () => { const t = await d.p.locator("body").innerText(); return lie(t.split("\n")); }, () => css(d, "body", `const s = document.createElement("p"); s.id = "t312r-lie"; s.setAttribute("role", "alert"); s.textContent = "Nothing was generated."; e.prepend(s)`), () => css(d, "#t312r-lie", "e.remove()"), /nothing was generated/);
        const own1 = (all: string[]) => all.filter(s => s !== "Nothing was generated.");
        w.next = how; const words = await generate(d, { zip: "10001", city: "Austin", email: "ann@example.com" }, ear.calm); let all = own1(await ear.said());
        c.note(`${how}: '${words}' sent ${N(w.seen)}; versions ${n} > ${kept(d.w).count}; said ${N(messages(all))}`);
        c.is(`${how}: set-up, the request`, [w.seen[0], kept(d.w).count], [`example ${how}`, how === "stored" ? n + 1 : n]);
        if (how === "stored") c.is(`${how}: said`, lie(all), []); else c.note(`${how}, nothing is stored: ${lie(all)[0] ?? "no sentence says that nothing was generated"}`);
        await type(d, "Save", "After"); const mine = kept(d.w).count; let i = 0;
        while (i < 2 && kept(d.w).zip !== "After") { i++; const sent = await press(d, "Save"); all = own1(await ear.said()); c.note(`${how}, Save ${i}: ${sent.join(" > ")}; versions ${kept(d.w).count}; said ${N(messages(all))}`); c.is(`${how}, Save ${i}: said`, window2(all), []); }
        c.is(`${how}: the change is stored`, [kept(d.w).zip, kept(d.w).used], ["After", true]); c.note(`${how}: ${kept(d.w).count - mine} version(s) by Save, the example's 'email' ${/"email"/.test(newest(d)) ? "is" : "isn't"} in the newest`);
        c.is(`${how}, at the end: said`, window2(own1(await ear.said())), []);
      });
    }), T);

    it(`R5: a field renamed again while its Save runs at ${width}px`, () => run(`R5 ${width}`, async c => {
      await atDesk(width, null, async d => {
        await mapQuestion(d, "zip"); await d.go(); await own(d, "Save"); const w = await ways(d);
        await plant(c, d, "R5", "the question left at the old name", async () => mapped(d, "zip"), () => remap(d, "old"), () => remap(d, "zip"), /the question fills \["old"\]/);
        await rename(d, "zip", "postcode"); w.next = "held"; const from = d.log.length; await topSave(d).click({ timeout: 4000 });
        for (const end = Date.now() + 8000; Date.now() < end && !w.seen.length;) await nap(50);
        c.is("set-up, Save is held", w.seen, ["version held"]); await rename(d, "postcode", "zipcode"); w.release(); await rest(d);
        c.note(`first Save: ${d.log.slice(from).map(e => `${e.method} ${e.status}`).join(" > ")}; ${mapped(d, "postcode")[0] ?? "the question fills 'postcode'"}; said ${N(await said(d))}`);
        c.is("after the first Save: the box Name", await (await nameBox(d).catch(async () => { await own(d, "Save"); return nameBox(d); })).inputValue(), "zipcode"); c.is("after the first Save: the dot", await dot(d, true), []);
        const before = await said(d), sent = await press(d, "Save"), names = (JSON.parse(newest(d)).root.children as { name: string }[]).map(k => k.name); c.note(`second Save: ${sent.join(" > ")}; fields ${N(names)}; said ${N(await said(d))}`);
        c.is("second Save: the fields stored", names, ["zipcode", "city"]); c.is("second Save: the question", mapped(d, "zipcode"), []);
        c.is("second Save: red words", calm(await hear(d, "", "Save"), before), []); c.is("second Save: the dot", await dot(d, false), []); c.is("second Save: a reload asks", await d.asks(), false);
      });
    }), T);

    it(`R7: a renamed field and a reading, stored by 'Save the reading', answer and check lost at ${width}px`, () => run(`R7 ${width}`, async c => {
      await atDesk(width, null, async d => {
        await mapQuestion(d, "zip"); await d.go(); await own(d, "Save"); const w = await ways(d), ear = await listen(d), before = await said(d), n = kept(d.w).count;
        await plant(c, d, "R7", "the question left at the old name", async () => mapped(d, "zip"), () => remap(d, "old"), () => remap(d, "zip"), /the question fills \["old"\]/);
        await rename(d, "zip", "postcode"); await type(d, READ, MINE); await ear.calm();
        w.next = "stored"; d.fate.check = true; const lost = await press(d, READ); d.fate.check = false;
        c.note(`Save the reading: ${lost.join(" > ")}; checks lost ${N(d.fate.lostChecks)}; versions ${n} > ${kept(d.w).count}; ${mapped(d, "postcode")[0] ?? "the question fills 'postcode'"}; said ${N(messages(await ear.said()))}`);
        c.is("set-up, stored and its answer lost", [w.seen, kept(d.w).count, kept(d.w).reading], [["version stored"], n + 1, MINE]); c.ok("set-up, the check after it is lost too", d.fate.lostChecks.length > 0, d.fate.lostChecks);
        for (let i = 1; i <= 2; i++) { const sent = await press(d, "Save"), now = await said(d); c.note(`Save ${i}: ${sent.join(" > ") || "nothing sent"}; versions ${kept(d.w).count}; said ${N(now)}`); c.ok(`Save ${i}: ${sent[0]}`, !/can't be pressed/.test(sent[0] ?? "")); if (!now.some(s => /Save not confirmed/.test(s))) break; }
        const names = (JSON.parse(newest(d)).root.children as { name: string }[]).map(k => k.name);
        c.is("the question", mapped(d, "postcode"), []); c.is("the fields and the reading stored, in use", [names, kept(d.w).reading, kept(d.w).used], [["postcode", "city"], MINE, true]);
        c.is("another window", window2(await ear.said()), []); c.is("red words at the end", calm(await hear(d, "", "Save"), before).filter(s => !/^No question maps this field yet/.test(s)), []); c.is("the dot at the end", await dot(d, false), []);
        c.is("a reload asks", await d.asks(), false); await d.go(); c.is("reloaded: the reading in its box", await typed(d), MINE);
      });
    }), T);

    it(`R6: the red line of 'Save the reading' at ${width}px`, () => run(`R6 ${width}`, async c => {
      await atDesk(width, null, async d => {
        await stageLine(d, LINE); await plant(c, d, "R6", "the line 12 px to the left", () => underButton(d, LINE), () => css(d, "#t312r-line", 'e.style.transform = "translateX(-12px)"'), () => css(d, "#t312r-line", 'e.style.transform = ""'), /right end is/);
        await css(d, "#t312r-line", "e.remove()");
      });
      for (const [words, screen] of [[NOT, "lead-offer-reply"], [LINE, "lead-offer-reply-changed"]] as const) await atDesk(width, null, async d => {
        await own(d, READ); if (words === LINE) { await d.w.there(); d.w.swapNewest({ city: "There" }); } await type(d, READ, MINE);
        if (words === NOT) d.fate.version = "not"; c.note(`${screen}: ${(await press(d, READ)).join(" > ")}; ${await place(d, words)}`);
        c.is(`${screen}`, await underButton(d, words), []); await picture(d.p, screen).catch(e => c.ok(`${screen}: picture`, false, String((e as Error).message).split("\n")[0]));
      });
    }), T);
  });
});
