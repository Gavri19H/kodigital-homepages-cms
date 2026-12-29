// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T343.1: Save in a section that live funnels use asks in the one question window. Each case runs at 390px and 1280px and collects all it finds.
import { afterEach, describe, expect, it } from "vitest";
import * as H from "./helpers/dyn-t343a";
let w: H.World | null = null; afterEach(async () => { await w?.s.close(); w = null; });
const T = 150_000, N = JSON.stringify, end = () => { w!.note(w!.wrong.length ? "RED " + w!.wrong.join(" || ") : "green"); expect(w!.wrong).toEqual([]); };

for (const width of [390, 1280]) describe(`T343.1 ${width}px`, () => {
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
    await s(`${how}: the next press`, async () => { const n = H.saves(w!), asked = !!await H.pressSave(p);
      if (asked) await press("Save for all"); const said = await H.stands(H.line(p, "Saved."), 12_000), more = H.saves(w!) - n; w!.note(`${how}: next press asked ${asked}, sent ${more}`);
      return [said, how !== "lost" && !asked ? "it didn't ask again" : "", H.has(w!, H.NEXT) ? "" : "the word isn't stored"].filter(Boolean).join("; "); });
    end();
  }, T);
  it("5 a button to a deleted screen", async () => {
    const { p, s } = await open("5", { before: H.deadButton }); await s("change", () => H.change(p)); const WARN = /delet|no longer|missing|gone|exist/i; let clean = "";
    await s("After 4, the warning in the window", async () => { const q = await H.askSave(p); w!.note("warning " + N(q.texts.map(t => t.says)) + " outside " + N(q.lines)); return clean = H.judge(q, 1, [], [WARN]); }); await H.photo(w!, "5-warning");
    await s("plant 4", async () => { await p.evaluate(`(() => { const q = document.querySelector("[data-t343-w]"), t = [...q.querySelectorAll("*")].filter(e => !e.closest("button") && e.checkVisibility() && /deleted/.test(e.innerText || "")).at(-1); t.style.cssText += ";display:block;width:40px;white-space:nowrap;overflow:hidden"; })()`); heard("T343.1 After 4", H.judge((await H.look(p))!, 1, [], [WARN]), /[^;]*its words are cut at the side/, clean); });
    end();
  }, T);
  it("6 two live funnels, every width", async () => {
    const { p, s } = await open("6", { funnels: 2 }); await s("change", () => H.change(p));
    await s("asks", async () => { await H.askSave(p); }); await s("both names on pressing", async () => { await (await H.key(p, "Used in 2 live funnels")).click(); });
    for (const x of width === 390 ? H.WIDE.slice(0, 3) : H.WIDE.slice(3)) await s(`${x} wide`, async () => { await p.setViewportSize({ width: x, height: x === 390 ? 844 : 900 }); await p.waitForTimeout(250); await H.settle(p); const q = await H.look(p); await H.photo(w!, "6-at" + x); return q ? H.judge(q, 2, ["Walk challenge", "Forest and garden club for the whole year"]) : "no question"; });
    end();
  }, T);
  for (const [row, refused] of [["7a", false], ["7b", true]]) it(`${row} Edit a copy${refused ? ", refused" : ""}`, async () => {
    const { p, s } = await open(row), sections = () => w!.s.db.prepare("SELECT public_id AS id, section_name AS name, content_json AS c FROM leadgen_sections ORDER BY id").all() as any[], before = sections().length;
    await s("change", () => H.change(p)); await s("asks", async () => { await H.askSave(p); });
    if (refused) await p.route((u: URL) => u.pathname.startsWith("/api/"), (r: any) => r.request().method() !== "GET" && !/preview|check/.test(r.request().url()) ? r.fulfill({ status: 422, contentType: "application/json", body: '{"error":"No copy today"}' }) : r.fallback());
    await s("the question closes", () => press("Edit a copy"));
    await s("it asks for which funnel", async () => {
      const dialog = p.locator("dialog[open]"), list = dialog.getByRole("combobox", { name: "Funnel", exact: true });
      const label = "Walk challenge · A", target = w!.funnels[0].variant;
      await list.selectOption({ label });
      const checkTarget = async () => await list.inputValue() === target ? "" : "wrong copy target";
      const clean = await checkTarget();
      if (clean) return clean;
      await H.photo(w!, row + "-which");
      await list.evaluate(e => { e.selectedOptions[0].value = "wrong"; });
      heard("T343.1 " + row, await checkTarget(), /wrong copy target/, clean);
      await list.evaluate((e, id) => { e.selectedOptions[0].value = id; }, target);
      const request = p.waitForRequest(r => r.method() === "POST" && new URL(r.url()).pathname.endsWith("/sections/" + w!.id + "/duplicate"));
      await dialog.getByRole("button", { name: "Copy", exact: true }).click();
      if ((await request).postDataJSON().for_variant !== target) return "wrong variant sent";
    });
    for (const till = Date.now() + (refused ? 2500 : 12_000); Date.now() < till && sections().length === before;) await p.waitForTimeout(100); await p.waitForTimeout(2000);
    const now = sections(), made = now.slice(before);
    w!.note(`COPY ${N({ made: made.map(x => [x.name, x.c.includes(H.NEXT)]), opened: made.some(x => p.url().includes(x.id)), used: made.length ? w!.s.db.prepare("SELECT count(*) AS n FROM leadgen_funnel_variant_sections v JOIN leadgen_sections x ON x.id = v.section_id WHERE x.public_id = ?").get(made[0].id).n : 0, says: (await p.locator("[role=alert], [role=status], .form-error").filter({ visible: true }).allInnerTexts()), focus: await H.focusOn(p, "Save", 100) })}`); await H.photo(w!, row);
    await s("the section itself", async () => H.has(w!, H.NEXT) ? "the change was stored in the section all funnels use" : "");
    await s("how many copies", async () => made.length === (refused ? 0 : 1) ? "" : `${made.length} new sections`); if (refused) await s("the change stays", keeps);
    end();
  }, T);
  it("8 no live funnel: not asked", async () => {
    const { p, s } = await open("8", { funnels: 0 }); await s("change", () => H.change(p));
    await s("Save", async () => await H.pressSave(p) ? "it asked" : await H.stands(H.line(p, "Saved.")) || (H.has(w!, H.NEXT) ? "" : "not stored"));
    end();
  }, T);
});
