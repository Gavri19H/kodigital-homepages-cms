// T129.2 rows 6 to 8: a key of a stored and of a new connection, every kind of answer, and two states at a time (PAIRS 3 and 11).
import { describe, expect, it } from "vitest";
import { C, LINES, add, controls, inWorld, isOpen, js, message, opened, openRow, plantText, press, proven, rowsOf, set, until, valueOf, type Reply, type World } from "./helpers/dyn-t129-page";
import type { Page } from "playwright";

const KEY = "local-key-1357", VAULT = /^PUT .*\/vault\//, ANY = /^(PUT|DELETE) .*\/vault\//, PINE = C.Pine!.id as string;
const puts = (w: World) => w.writes.filter(x => VAULT.test(x.method + " " + x.path)).length;
const typeKey = (page: Page, v = KEY) => set(page, /key/i, v);
const saveKey = (page: Page, how = {}) => press(page, "Save key", how, "T129.box()");
const shows = async (page: Page, end: string) => js<string>(page, `(() => { const b = T129.box(); if (!b) return "nothing is open"; const t = T129.text(b) + " " + T129.controls(b).map(c => c.value).join(" "); return new RegExp("[•*·]{2,} ?${end}").test(t) ? "" : "the key reads " + t.slice(0, 200); })()`);
const reset = async (w: World, page: Page) => { w.answer = null; w.hold = null; for (const h of w.held.splice(0)) h.go(); await page.waitForTimeout(100); };

for (const width of [1280, 390]) describe(`${width}px`, () => {
  it("T129.2 row 6 (15) Save key pressed twice before the reply: one write; an empty 204 is saved", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    await opened(w, "Pine"); await typeKey(page); w.hold = VAULT; w.answer = { to: VAULT, as: "204", times: 9 };
    await saveKey(page, { twice: true, force: true }); await until(page, () => w.held.length, n => n > 0); await js(page, "T129.pressable(/^save key$/i, T129.box()).forEach(e => e.click())"); await page.waitForTimeout(600);
    expect(puts(w), "one write").toBe(1); await reset(w, page); await until(page, () => shows(page, "1357"), t => !t);
    const read = async () => [...[await shows(page, "1357")].filter(Boolean), ...w.keys(PINE).map(k => k.last4).join() === "1357" ? [] : ["the vault holds " + JSON.stringify(w.keys(PINE))], ...puts(w) === 1 ? [] : [puts(w) + " writes"], ...(await js<number>(page, "T129.pressable(/^replace$/i, T129.box()).length")) === 1 ? [] : ["no Replace"], ...(await controls(page)).some(c => c.value === KEY) ? ["the key can still be read"] : []];
    await proven("T129.2 row 6 one write " + width, read, "the key gone from the store", () => w.kit.database.prepare("DELETE FROM leadgen_dyn_vault").run());
  }));
  const kinds: [Reply, string][] = width === 1280 ? [["400", LINES.keyRefused], ["412", LINES.keyRefused], ["500", LINES.keyUnsure], ["503", LINES.keyUnsure], ["letters", LINES.keyUnsure], ["cut", LINES.keyUnsure], ["lost", LINES.keyUnsure], ["silence", LINES.keyUnsure]] : [["400", LINES.keyRefused], ["503", LINES.keyUnsure]];
  for (const [as, line] of kinds) it(`T129.2 row 6 (15) Save key answered with ${as}: ${line}`, { timeout: 90_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    await opened(w, "Pine"); await typeKey(page); w.answer = { to: VAULT, as, times: 1 }; await saveKey(page);
    const read = async () => [...await message(page, line, as === "silence" ? 22_000 : 6000), ...[await js<string>(page, `T129.beside(${JSON.stringify(line)}, "key")`)].filter(Boolean), ...await valueOf(page, /key/i) === KEY ? [] : ["the typed key is gone"]];
    await proven(`T129.2 row 6 ${as} ${width}`, read, "the server's words shown", () => plantText(page, "Zebra row 7 broke"));
    await reset(w, page); await saveKey(page); await until(page, () => shows(page, "1357"), t => !t); expect(await shows(page, "1357")).toBe(""); expect(await js<number>(page, `T129.lines(${JSON.stringify(line)}).length`), "the line goes").toBe(0); expect(w.keys(PINE).length).toBe(1);
  }));
  it("T129.2 row 7 Cancel after the key of a stored connection: it stays, Pine opens again with 1357 and is On", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"] }, async (w, page) => {
    await opened(w, "Pine"); await typeKey(page); w.answer = { to: VAULT, as: "204", times: 1 }; await saveKey(page); await until(page, () => shows(page, "1357"), t => !t); await press(page, "Cancel", {}, "T129.box()"); await until(page, () => isOpen(page), x => !x);
    expect((await rowsOf(page, w.names))[0]!.text).toMatch(/\bOn$/); await opened(w, "Pine");
    const read = async () => [...[await shows(page, "1357")].filter(Boolean), ...w.keys(PINE).length === 1 ? [] : ["the vault holds " + w.keys(PINE).length]];
    await proven("T129.2 row 7 " + width, read, "the ending of another key", () => js(page, `T129.q("*", T129.box()).filter(e => /1357/.test(T129.own(e))).forEach(e => { e.textContent = "none"; })`));
  }));
  it("T129.2 row 8 Cancel after the key of a new Amplitude: the key goes with it; both writes take an empty 204", { timeout: 60_000 }, () => inWorld(width, {}, async (w, page) => {
    await add(page, "Amplitude"); await typeKey(page); w.answer = { to: ANY, as: "204", times: 9 }; await saveKey(page); await until(page, () => shows(page, "1357"), t => !t); expect(w.keys().length, "the key is stored first").toBe(1);
    await press(page, "Cancel", {}, "T129.box()"); await until(page, () => w.keys().length, n => n === 0);
    const read = async () => [...w.keys().map(k => "a key stays: " + k.key_name), ...w.raw().includes("Amplitude") ? ["the connection is stored"] : [], ...await js<string[]>(page, "T129.says().filter(t => /not (saved|confirmed)|try again/i.test(t))")];
    await proven("T129.2 row 8 " + width, read, "a key left behind", () => w.kit.database.prepare("INSERT INTO leadgen_dyn_vault (owner_kind, owner_id, key_name, cipher, key_id, last4) VALUES ('connector', 'x', 'api_key', 'x', 'x', '1357')").run());
  }));
  it("T129 pair 3 Save key running and Cancel or another row pressed: a stored key stays, a new one leaves nothing behind", { timeout: 90_000 }, () => inWorld(width, { have: ["Pine", "Fern"] }, async (w, page) => {
    await opened(w, "Pine"); await typeKey(page); w.hold = VAULT; await saveKey(page); await until(page, () => w.held.length, n => n > 0); await openRow(w, "Fern").catch(() => {}); await page.waitForTimeout(300);
    expect((await js<number>(page, `T129.q("input").filter(e => /^name$/i.test(T129.nameOf(e))).length`)), "one row open at most").toBeLessThanOrEqual(1); await reset(w, page); await page.waitForTimeout(500); expect(w.keys(PINE).map(k => k.last4)).toEqual(["1357"]);
    await page.reload({ waitUntil: "domcontentloaded" }); await until(page, () => js<boolean>(page, "!!T129.plus()"), Boolean, 9000); await page.waitForTimeout(500); await opened(w, "Pine"); expect(await shows(page, "1357")).toBe(""); await press(page, "Cancel", {}, "T129.box()");
    await add(page, "Loops"); await typeKey(page, "local-key-2468"); w.hold = VAULT; await saveKey(page); await until(page, () => w.held.length, n => n > 0); await press(page, "Cancel", {}, "T129.box()").catch(() => {}); await reset(w, page); if (await isOpen(page)) await press(page, "Cancel", {}, "T129.box()");
    await until(page, () => w.keys().length, n => n === 1); expect(w.keys().map(k => k.last4), "the new connection's key goes").toEqual(["1357"]);
  }));
  it("T129 pair 11 Replace on a stored key and the new one refused: the line, the old key stays", { timeout: 60_000 }, () => inWorld(width, { have: ["Pine"], keys: { Pine: KEY } }, async (w, page) => {
    await opened(w, "Pine"); expect(await shows(page, "1357")).toBe(""); await press(page, "Replace", {}, "T129.box()"); await typeKey(page, "local-key-2468"); w.answer = { to: VAULT, as: "400", times: 1 }; await saveKey(page);
    await proven("T129 pair 11 " + width, async () => [...await message(page, LINES.keyRefused), ...w.keys(PINE).map(k => k.last4).join() === "1357" ? [] : ["the old key is gone"]], "a second message", () => plantText(page, LINES.keyUnsure));
    await press(page, "Cancel", {}, "T129.box()"); await opened(w, "Pine"); expect(await shows(page, "1357")).toBe("");
  }));
});
