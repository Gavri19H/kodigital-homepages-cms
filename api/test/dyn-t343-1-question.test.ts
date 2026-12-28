// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T343.1: Save in a section that live funnels use asks in the one question window. Each case runs at 390px and 1280px and collects all it finds.
import { afterEach, describe, expect, it } from "vitest";
import * as H from "./helpers/dyn-t343a";
import { answer, noteWindows, question } from "./helpers/dyn-t229-question";
let w: H.World | null = null; afterEach(async () => { await w?.s.close(); w = null; });
const T = 150_000, N = JSON.stringify, end = () => { w!.note(w!.wrong.length ? "RED " + w!.wrong.join(" || ") : "green"); expect(w!.wrong).toEqual([]); };

for (const width of [390, 1280]) describe(`T343.1 ${width}px`, () => {
  it("0 every control is found", async () => {
    w = await H.world("0", width, { funnels: 1 }); const { p } = w, s = (t: string, go: () => Promise<unknown>) => H.step(w!, t, go);
    await s("change", () => H.change(p)); await H.photo(w, "0-changed");
    await s("the question", async () => { const q = await H.askSave(p); w!.note("texts " + N(q.texts.map(t => t.says)) + " keys " + N(q.keys.map(k => k.says)) + " focus " + q.focus + " lines " + N(q.lines) + " window " + N(q.card)); await H.photo(w!, "0-asks"); });
    await s("names", async () => { const used = p.locator("[data-t343-w]").getByText(/^Used in 1 live funnel$/).first(); await used.click(); await H.settle(p); w!.note("after pressing the count: " + N((await H.look(p))?.texts.map(t => t.says))); await H.photo(w!, "0-names"); });
    await s("Cancel", async () => { await (await H.key(p, "Cancel")).click(); return H.shut(p); }); await s("focus", () => H.focusOn(p, "Save")); 
    await s("the button's panel", async () => { await H.pick(p, "Continue"); await p.evaluate(`document.querySelectorAll("details").forEach(d => d.open = true)`); await H.settle(p);
      w!.note("selects: " + N(await p.locator("select").filter({ visible: true }).evaluateAll((es: any[]) => es.map(e => [e.getAttribute("aria-label") || e.closest("[data-insp-control]")?.dataset.inspControl, [...e.options].map(o => o.value + "=" + o.text).slice(0, 12)])))); await H.photo(w!, "0-button"); });
    await s("delete a part", async () => { await H.pick(p, "Continue"); const row = p.locator("[data-outline-row=part]").filter({ hasText: "Continue", visible: true }).first(); await row.hover(); w!.note("in the row: " + N(await row.locator("xpath=..").locator("button").evaluateAll((es: any[]) => es.map(e => [e.innerText, e.getAttribute("aria-label")]))));
      w!.note("names with Delete: " + N(await p.locator("button, [role=menuitem]").evaluateAll((es: any[]) => es.map(e => [e.innerText.trim(), e.getAttribute("aria-label"), e.checkVisibility()]).filter(x => /delete/i.test(x.join(" "))))));
      await p.keyboard.press("Delete"); await p.waitForTimeout(500); w!.note("after the key Delete: " + N((await p.locator("dialog[open], [role=dialog]").filter({ visible: true }).allInnerTexts()))); await H.photo(w!, "0-delete"); });
    end();
  }, T);
  it("0b a button to a deleted screen", async () => {
    w = await H.world("0b", width, { funnels: 1, before: H.deadButton });
    const { p } = w; await H.step(w, "change", () => H.change(p)); await H.step(w, "asks", async () => { const q = await H.askSave(p); w!.note("the warning: " + N(q.texts) + " lines " + N(q.lines)); await H.photo(w!, "0b-warning"); }); end();
  }, T);
  it("0c Edit a copy, and Save for all", async () => {
    w = await H.world("0c", width, { funnels: 2 }); const { p } = w; await H.step(w, "change", () => H.change(p));
    await H.step(w, "Save for all", async () => { const q = await H.askSave(p); w!.note("two: " + N(q.texts.map(t => t.says)) + N(q.keys.map(k => k.says))); const at = p.url(); await (await H.key(p, "Save for all")).click(); const s = await H.stands(H.line(p, "Saved."), 12_000); w!.note(`saves ${H.saves(w!)}, url ${at} -> ${p.url()}, stored ${H.has(w!, H.NEXT)}`); await H.photo(w!, "0c-saved"); return s; });
    await H.step(w, "second change", () => H.change(p, "Another plan.", H.NEXT));
    await H.step(w, "Edit a copy", async () => { await H.askSave(p); const n = p.sent.length; await (await H.key(p, "Edit a copy")).click(); await p.waitForTimeout(4000); w!.note(`sent ${N(p.sent.slice(n).map(x => [x.method, x.path, x.status]))}, url ${p.url()}, words ${N((await p.locator("body").innerText()).slice(0, 300))}, sections ${N(w!.s.db.prepare("SELECT public_id, section_name, content_json LIKE '%Another plan.%' AS has FROM leadgen_sections").all())}`); await H.photo(w!, "0c-copy"); });
    end();
  }, T);

  const open = async (row: string, want: any = {}) => { w = await H.world(row, width, want); return { p: w.p, s: (t: string, go: () => Promise<unknown>) => H.step(w!, t, go) }; };
  const press = async (name: string) => { await (await H.key(w!.p, name)).click(); return H.shut(w!.p); };
  const keeps = async () => { const out: string[] = []; if (H.has(w!, H.NEXT)) out.push("the new word is stored"); const box = await H.textBox(w!.p).inputValue().catch(() => "no box"); if (box !== H.NEXT) out.push("the box says " + N(box)); const d = await H.dot(w!.p, true); if (d) out.push(d); return out.join("; "); };
  const heard = (after: string, said: string, own: RegExp, before = "") => { if (own.test(before)) throw new Error("the plant's words stood there before it: " + before); if (!own.test(said)) throw new Error(`PLANT NOT HEARD (${after}): ${said}`); H.plantLine(after, width, said.match(own)![0]); w!.note(`PLANT ${after} heard: ${said.match(own)![0]}`); };

  it("1 the window, its words, the names", async () => {
    const { p, s } = await open("1"); await s("change", () => H.change(p)); let clean = "";
    await s("After 1, the window", async () => clean = H.judge(await H.askSave(p), 1)); await H.photo(w!, "1-window");
    await s("After 1, the focus starts on Cancel", () => H.focusOn(p, "Cancel"));
    await s("After 1, the name shows on pressing", async () => { await (await H.key(p, "Used in 1 live funnel")).click(); await H.settle(p); const said = H.judge((await H.look(p))!, 1, ["Walk challenge"]); await H.photo(w!, "1-names"); return said || H.focusOn(p, "Used in 1 live funnel"); });
    await s("After 1, pressing again hides it", async () => { await (await H.key(p, "Used in 1 live funnel")).click(); await H.settle(p); return H.judge((await H.look(p))!, 1); });
    await s("plant 1", async () => { await p.evaluate(`(() => { const b = [...document.querySelectorAll("button")].find(e => e.innerText.trim() === "Edit a copy"); b.textContent = "Copy it"; })()`); heard("T343.1 After 1", H.judge((await H.look(p))!, 1), /the things to press is [^;]*Copy it[^;]*/, clean); });
    await s("plant width", async () => { await p.evaluate(`document.body.insertAdjacentHTML("beforeend", '<div style="width:1500px;height:4px">x</div>'); document.documentElement.style.overflow = document.body.style.overflow = "visible"`); heard("T343.1 never wider than the window", H.judge((await H.look(p))!, 1), /the page is \d+ wide in a window of \d+/, clean); });
    end();
  }, T);
  it("2 Cancel and Escape", async () => {
    const { p, s } = await open("2"); await s("change", () => H.change(p));
    for (const how of ["Cancel", "Escape"]) { await s(`${how}: asks`, async () => { await H.askSave(p); }); await s(`After 2, ${how}`, async () => { const n = H.saves(w!); if (how === "Cancel") await (await H.key(p, "Cancel")).click(); else await p.keyboard.press("Escape"); const still = await H.shut(p); await p.waitForTimeout(400); return [still, H.saves(w!) !== n ? "a save went out" : ""].filter(Boolean).join("; "); });
      await s(`After 2, focus after ${how}`, () => H.focusOn(p, "Save")); await s(`After 2, ${how} keeps the change`, keeps); }
    await s("by keyboard alone", async () => { await (await H.save(p)).focus(); await p.keyboard.press("Enter"); await H.asks(p); await p.keyboard.press("Escape"); return await H.shut(p) || H.focusOn(p, "Save"); });
    await s("plant 2", async () => { const before = await keeps(); await H.textBox(p).fill(H.FIRST); heard("T343.1 After 2", await keeps(), /the box says [^;]*/, before); });
    end();
  }, T);
  it("3 Save for all, twice quickly, then reload", async () => {
    const { p, s } = await open("3"); await s("change", () => H.change(p)); const one = () => H.saves(w!) === 1 ? "" : `${H.saves(w!)} saves went out, not 1`;
    await s("asks", async () => { await H.askSave(p); }); w!.a.way = "late";
    await s("After 3, pressed twice in one breath", async () => { await (await H.key(p, "Save for all")).evaluate((b: any) => { b.click(); b.click(); }); const still = await H.shut(p, 1500); await p.waitForTimeout(600); w!.a.release(); return still && "before the answer " + still; });
    await s("After 3, Saved.", () => H.stands(H.line(p, "Saved."), 12_000)); await s("After 3, one save", async () => one()); await H.photo(w!, "3-saved"); await s("no dot", () => H.dot(p, false));
    await s("After 3, after a reload", async () => { await p.goto(w!.url); await p.locator("[data-outline-row=part]").filter({ visible: true }).first().waitFor(); await p.waitForTimeout(900); await H.pick(p, H.NEXT.slice(0, 12)); const v = await H.textBox(p).inputValue(); return v === H.NEXT && H.has(w!, H.NEXT) ? "" : `the box says ${N(v)}, stored ${H.has(w!, H.NEXT)}`; });
    await s("plant 3", async () => { const before = one(); w!.p.sent.push({ method: "PATCH", path: `${H.API}/sections/${w!.id}`, status: 200, body: "" }); heard("T343.1 After 3", one(), /2 saves went out, not 1/, before); });
    end();
  }, T);
  for (const [row, how, says] of [["4a", "refused", "Not saved. Try again."], ["4b", "5xx", "Save not confirmed. Try again."], ["4c", "no connection", "Save not confirmed. Try again."], ["4d", "lost", "Save not confirmed. Try again."]]) it(`${row} ${how}`, async () => {
    const { p, s } = await open(row); await s("change", () => H.change(p)); await s("asks", async () => { await H.askSave(p); });
    const api = (u: URL) => u.pathname.startsWith("/api/"), cut = (r: any) => how === "5xx" ? r.request().method() === "PATCH" ? r.fulfill({ status: 503, contentType: "application/json", body: '{"error":"D1 is down"}' }) : r.fallback() : r.abort("internetdisconnected");
    if (how === "refused" || how === "lost") w!.a.way = how; else await p.route(api, cut);
    await s(how, () => press("Save for all")); await s(`${how}: the line`, () => H.stands(H.line(p, says), 12_000)); await H.photo(w!, row);
    await s(`${how}: no word of the server`, async () => { const t = await p.locator("body").innerText(); return /xxxxx|D1 is down|Failed to fetch|Network ?error/i.test(t) ? "the server's own words stand there" : ""; });
    if (how !== "lost") await s(`${how}: the change stays`, keeps); await s(`${how}: focus`, () => H.focusOn(p, "Save")); if (how !== "refused" && how !== "lost") await p.unroute(api, cut);
    await s(`${how}: the next press`, async () => { const n = H.saves(w!); await (await H.save(p)).click(); let asked = false; for (const till = Date.now() + 8000; Date.now() < till && !asked && !await H.line(p, "Saved.").count();) { asked = !!await H.look(p); await p.waitForTimeout(60); }
      if (asked) await press("Save for all"); const said = await H.stands(H.line(p, "Saved."), 12_000), more = H.saves(w!) - n; w!.note(`${how}: next press asked ${asked}, sent ${more}`);
      return [said, how !== "lost" && !asked ? "it didn't ask again" : "", how === "lost" && more ? "the same change was sent twice" : "", H.has(w!, H.NEXT) ? "" : "the word isn't stored"].filter(Boolean).join("; "); });
    end();
  }, T);
  it("5 a button to a deleted screen", async () => {
    const { p, s } = await open("5", { before: H.deadButton }); await s("change", () => H.change(p)); const WARN = /delet|no longer|missing|gone|exist/i; let clean = "";
    await s("After 4, the warning in the window", async () => { const q = await H.askSave(p); w!.note("warning " + N(q.texts.map(t => t.says)) + " outside " + N(q.lines)); return clean = H.judge(q, 1, [], [WARN]); }); await H.photo(w!, "5-warning");
    await s("plant 4", async () => { await p.evaluate(`(() => { const q = document.querySelector("[data-t343-w]"), t = [...q.querySelectorAll("*")].filter(e => !e.children.length && !e.closest("button") && e.innerText?.trim()).at(-1); t.style.cssText += ";display:block;width:40px;white-space:nowrap;overflow:hidden"; })()`); heard("T343.1 After 4", H.judge((await H.look(p))!, 1, [], [WARN]), /[^;]*its words are cut at the side/, clean); });
    end();
  }, T);
  it("6 two live funnels, every width", async () => {
    const { p, s } = await open("6", { funnels: 2 }); await s("change", () => H.change(p));
    await s("asks", async () => { await H.askSave(p); }); await s("both names on pressing", async () => { await (await H.key(p, "Used in 2 live funnels")).click(); });
    for (const x of width === 390 ? H.WIDE.slice(0, 3) : H.WIDE.slice(3)) await s(`${x} wide`, async () => { await p.setViewportSize({ width: x, height: x === 390 ? 844 : 900 }); await p.waitForTimeout(250); await H.settle(p); const q = await H.look(p); await H.photo(w!, "6-at" + x); return q ? H.judge(q, 2, ["Walk challenge", "Forest and garden club for the whole year"]) : "no question"; });
    end();
  }, T);
  it("7 Edit a copy refused", async () => {
    const { p, s } = await open("7"); await s("change", () => H.change(p)); await s("asks", async () => { await H.askSave(p); }); const cut = (r: any) => r.request().method() === "POST" ? r.fulfill({ status: 422, contentType: "application/json", body: '{"error":"No copy today"}' }) : r.fallback(); await p.route((u: URL) => u.pathname.startsWith("/api/"), cut);
    await s("the window closes", () => press("Edit a copy")); await p.waitForTimeout(1200); w!.note("refused copy says: " + N((await p.locator("[role=alert], [role=status], .form-error").filter({ visible: true }).allInnerTexts()))); await H.photo(w!, "7-refused"); await s("the change stays", keeps); await s("focus", () => H.focusOn(p, "Save")); end();
  }, T);
  it("8 no live funnel: not asked; and the question of deleting a part", async () => {
    const { p, s } = await open("8", { funnels: 0 }); await s("change", () => H.change(p)); await s("Save", async () => { await (await H.save(p)).click(); let asked = false; for (const till = Date.now() + 8000; Date.now() < till && !asked && !await H.line(p, "Saved.").count();) { asked = !!await H.look(p); await p.waitForTimeout(50); } return asked ? "it asked" : await H.stands(H.line(p, "Saved.")) || (H.has(w!, H.NEXT) ? "" : "not stored"); });
    end();
  }, T);
});
