import { afterAll, beforeAll, describe, expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { hasSqlite } from "./helpers/x06-a2-sqlite";

const V = ["a_one", "middle_one", "c_three", "d_four"];
describe.skipIf(!hasSqlite)("probe", () => {
  let e: Editor, S: string[];
  beforeAll(async () => { e = await startEditor(); const s = e.ids.sections; S = ["part-slider", "part-zip", "part-number", "part-email"].map(n => s[n]!); }, 120_000);
  afterAll(async () => { await e?.stop(); });
  const goTo = () => ({ a_one: S[0], middle_one: S[1], c_three: S[2] }) as Obj;
  const put = (entry: string, extra: Obj = {}) => {
    const part = e.part(entry);
    part.choices = V.map(value => ({ label: "L " + value, value, analytics_id: "id_" + value }));
    part.props = { ...part.props, dyn: { after_answer: { then: "go_to", go_to: goTo() }, ...extra } };
    delete part.look; e.setPart(entry, part);
  };
  const click = (l: any) => l.first().evaluate((el: any) => el.click());
  const row = (v: string) => e.page.locator(`[data-insp-entry]:visible [data-choice-row]`).nth(V.indexOf(v));
  const screenOf = async (v: string, id: string) => {
    const l = e.page.locator(`select[data-m06-key="${v}"]:visible`).first();
    await l.locator(`option[value="${id}"]`).waitFor({ state: "attached" });
    await l.selectOption(id);
  };
  const remove = async (route: string, v: string) => {
    const frame = e.page.frameLocator("#lg-studio-canvas-frame"), card = frame.locator(`[data-lg-choice="${v}"]`).first();
    if (route === "row") return click(row(v).locator("[data-choice-remove]"));
    if (route === "tools") { await click(row(v)); return click(e.page.locator('[data-insp-entry="part-answers-table"] [data-insp-control$="/row-tools"] button', { hasText: "Remove" })); }
    if (route === "x") return click(frame.locator(`[data-choice-x="${v}"]`));
    await card.click();
    if (route === "key") { await card.click(); return e.page.keyboard.press("Delete"); }
    return click(e.page.locator('[data-choice-act="delete"]'));
  };
  const outcome = async (entry: string) => {
    let saved = "saved"; const n = e.writes.length;
    await e.save().catch(err => { saved = String(err.message).slice(0, 230); });
    const sent = e.writes.slice(n).filter(w => w.method === "PATCH").at(-1);
    const c = sent ? JSON.parse(sent.body).content_json : null, body = (typeof c === "string" ? JSON.parse(c) : c)?.components?.[1];
    return { saved, sent: body && { choices: body.choices.map((x: Obj) => x.value), dyn: body.props?.dyn }, part: e.part(entry) };
  };
  const good = (r: any, v: string, target: Obj) => {
    console.log("SEEN", JSON.stringify({ test: expect.getState().currentTestName, saved: r.saved, sent: r.sent }));
    expect(r.saved).toBe("saved");
    expect(r.part.choices).toEqual(V.filter(x => x !== v).map(value => ({ label: "L " + value, value, analytics_id: "id_" + value })));
    delete target[v];
    expect(JSON.stringify(r.part.props.dyn)).toBe(JSON.stringify({ after_answer: { then: "go_to", go_to: target } }));
  };
  // the part's own panel, and the answers table's entry (a view of the same part)
  for (const [entry, routes] of [["part-choice", ["row", "x", "key", "choice"]], ["part-dropdown", ["row"]], ["part-picture-answers", ["row"]], ["part-answers-table", ["row", "tools"]]] as const)
    for (const route of routes) for (const v of route === "row" || route === "tools" ? V : ["middle_one"])
      it(`${entry} ${route} ${v}`, async () => {
        put(entry); await e.open(entry, 1280); await remove(route, v);
        good(await outcome(entry), v, goTo());
        expect(e.errors).toEqual([]);
      }, 60_000);
  for (const route of ["row", "x"]) for (const order of ["change first", "remove first"])
    it(`row 4: ${route}, ${order}`, async () => {
      put("part-choice"); await e.open("part-choice", 1280);
      if (order === "change first") await screenOf("c_three", S[3]!);
      await remove(route, "middle_one");
      if (order === "remove first") await screenOf("c_three", S[3]!);
      good(await outcome("part-choice"), "middle_one", { ...goTo(), c_three: S[3] });
    }, 60_000);
  it("undo after a row's Remove brings the answer and its screen back at once", async () => {
    put("part-choice"); await e.open("part-choice", 1280);
    const draft = async () => { const p = JSON.parse(await e.page.evaluate("JSON.stringify(window.__LG_INSPECTOR__.studio.draftSection().content.components[1])") as string); return [p.choices.length, Object.keys(p.props.dyn.after_answer.go_to).length]; };
    await remove("row", "middle_one"); await expect.poll(draft).toEqual([3, 2]);
    await click(e.page.locator('[data-studio-act="undo"]')); await expect.poll(draft).toEqual([4, 3]);
  }, 60_000);
  const left: Record<string, () => Obj> = {
    messages: () => ({ after_answer: { then: "message_stay", messages: { middle_one: { text: "Hi" }, a_one: { text: "Ho" } } } }),
    popup_for: () => ({ after_answer: { then: "popup", popup: S[0], popup_for: ["middle_one", "a_one"] } }),
    pictures: () => ({ after_answer: undefined, answer_media: { place: "left", size: "s", items: { middle_one: { kind: "emoji", emoji: "🍎" }, a_one: { kind: "emoji", emoji: "🍐" } } } }),
    units: () => ({ after_answer: undefined, choice_units: { labels: { middle_one: "kg", a_one: "lb" } } }),
  };
  for (const [name, dyn] of Object.entries(left)) it(`left behind: ${name}`, async () => {
    put("part-choice", dyn()); await e.open("part-choice", 1280); await remove("row", "middle_one");
    const r = await outcome("part-choice");
    console.log("LEFT", name, JSON.stringify({ saved: r.saved, dyn: r.part.props.dyn, n: r.part.choices.length }));
    expect(r.saved).toBe("saved"); expect(JSON.stringify(r.part.props.dyn)).not.toContain("middle_one");
  }, 60_000);
  it("left behind: only this answer", async () => {
    put("part-multi-select", { after_answer: undefined, only_this: { values: ["middle_one", "a_one"] } }); await e.open("part-multi-select", 1280); await remove("row", "middle_one");
    const r = await outcome("part-multi-select"); console.log("LEFT only_this", JSON.stringify({ saved: r.saved, dyn: r.part.props.dyn }));
    expect(r.saved).toBe("saved"); expect(JSON.stringify(r.part.props.dyn)).not.toContain("middle_one");
  }, 60_000);
  it("row 6: a screen for an unknown saved value is refused", async () => {
    put("part-choice"); const id = e.ids.sections["part-choice"], c = JSON.parse((await e.call("GET", `/sections/${id}`)).text).content_json;
    c.components[1].props.dyn.after_answer.go_to.nobody = S[0];
    const r = await e.call("PATCH", `/sections/${id}`, { content_json: c });
    console.log("ROW6", r.status, r.text.slice(0, 200)); expect(r.status).toBe(400); expect(r.text).toContain("nobody");
  });
});
