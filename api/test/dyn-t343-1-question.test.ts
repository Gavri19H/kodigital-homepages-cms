// @ts-nocheck -- parts of it run inside the page, and this build has no DOM types
// T343.1: Save in a section that live funnels use asks in the one question window. Each case runs at 390px and 1280px and collects all it finds.
import { afterEach, describe, expect, it } from "vitest";
import * as H from "./helpers/dyn-t343a";
let w: H.World | null = null; afterEach(async () => { await w?.s.close(); w = null; });
const T = 150_000, N = JSON.stringify, end = () => { w!.note(w!.wrong.length ? "RED " + w!.wrong.join(" || ") : "green"); expect(w!.wrong).toEqual([]); };
const DEAD = (popup: string) => [{ type: "TextBlock", question_id: "t_head", props: { role: "title", text: "Walk off the weight" } }, { type: "TextBlock", question_id: "t_words1", props: { role: "body", text: H.FIRST } }, H.button("Continue", { dyn: { button_action: { do: "popup_open", popup } } })];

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
    w = await H.world("0b", width, { funnels: 1, before: async (s, id) => { const gone = await s.section("Old screen", [{ type: "TextBlock", question_id: "x", props: { role: "body", text: "Old" } }, H.button("Next")]);
      await s.send("PATCH", `/sections/${id}`, { content_json: JSON.stringify({ components: DEAD(gone) }) }); await s.send("DELETE", `/sections/${gone}`); } });
    const { p } = w; await H.step(w, "change", () => H.change(p)); await H.step(w, "asks", async () => { const q = await H.askSave(p); w!.note("the warning: " + N(q.texts) + " lines " + N(q.lines)); await H.photo(w!, "0b-warning"); }); end();
  }, T);
  it("0c Edit a copy, and Save for all", async () => {
    w = await H.world("0c", width, { funnels: 2 }); const { p } = w; await H.step(w, "change", () => H.change(p));
    await H.step(w, "Save for all", async () => { const q = await H.askSave(p); w!.note("two: " + N(q.texts.map(t => t.says)) + N(q.keys.map(k => k.says))); const at = p.url(); await (await H.key(p, "Save for all")).click(); const s = await H.stands(H.line(p, "Saved."), 12_000); w!.note(`saves ${H.saves(w!)}, url ${at} -> ${p.url()}, stored ${H.has(w!, H.NEXT)}`); await H.photo(w!, "0c-saved"); return s; });
    await H.step(w, "second change", () => H.change(p, "Another plan.", H.NEXT));
    await H.step(w, "Edit a copy", async () => { await H.askSave(p); const n = p.sent.length; await (await H.key(p, "Edit a copy")).click(); await p.waitForTimeout(4000); w!.note(`sent ${N(p.sent.slice(n).map(x => [x.method, x.path, x.status]))}, url ${p.url()}, words ${N((await p.locator("body").innerText()).slice(0, 300))}, sections ${N(w!.s.db.prepare("SELECT public_id, section_name, content_json LIKE '%Another plan.%' AS has FROM leadgen_sections").all())}`); await H.photo(w!, "0c-copy"); });
    end();
  }, T);
});
