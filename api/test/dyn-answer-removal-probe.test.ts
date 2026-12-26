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
  const screenOf = async (v: string, id: string, entry = "part-choice") => {
    const l = e.page.locator(`[data-insp-entry="${entry}"] select[data-m06-key="${v}"]`).first();
    const at = await l.evaluate((el: any) => { const t = el.closest("[data-insp-tab]"), p = el.closest("[data-insp-entry]"), name = t && t.getAttribute("data-insp-tab");
      const b = name && p.querySelector(`[data-insp-tab-btn="${name}"]`); if (b) b.click();
      for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true;
      el.scrollIntoView(); const hidden = []; for (let x = el; x; x = x.parentElement) if (x.hidden) hidden.push(x.outerHTML.slice(0, 120)); return { name, button: !!b, hidden }; });
    console.log("LEFT where", JSON.stringify(at));
    await l.locator(`option[value="${id}"]`).waitFor({ state: "attached" });
    await l.evaluate((el: any, to: string) => { el.value = to; el.dispatchEvent(new el.ownerDocument.defaultView.Event("change", { bubbles: true })); }, id);
  };
  const tableScreen = async (v: string, id: string) => {
    const list = () => e.page.locator('[data-insp-entry="part-answers-table"] [data-choice-row]');
    const at = await list().evaluateAll((all: any[], want: string) => all.findIndex(r => r.querySelector('[data-choice-field="value"]').value === want), v);
    await click(list().nth(at));
    const l = e.page.locator('[data-insp-entry="part-answers-table"] select[aria-label="Next screen after this answer"]').first();
    await l.locator(`option[value="${id}"]`).waitFor({ state: "attached" });
    await l.evaluate((el: any, to: string) => { el.value = to; el.dispatchEvent(new el.ownerDocument.defaultView.Event("change", { bubbles: true })); }, id);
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
  const all: [string, string][] = [];
  for (const entry of ["part-choice", "part-dropdown", "part-answers-table"]) for (const route of entry === "part-answers-table" ? ["row", "tools"] : entry === "part-choice" ? ["row", "x", "key", "choice"] : ["row"]) all.push([entry, route]);
  for (const [entry, route] of all) for (const v of V.slice(0, 3)) it(`rows 1-2: ${entry} ${route} ${v}`, async () => {
    put(entry); await e.open(entry, 1280); await remove(route, v); good(await outcome(entry), v, goTo()); expect(e.errors).toEqual([]);
  }, 60_000);
  it("row 3: the one without a screen", async () => { put("part-choice"); await e.open("part-choice", 1280); await remove("row", "d_four"); good(await outcome("part-choice"), "d_four", goTo()); }, 60_000);
  for (const change of [false, true]) it(`undo and redo, a screen changed before: ${change}`, async () => {
    put("part-choice"); await e.open("part-choice", 1280); if (change) await screenOf("c_three", S[3]!);
    const draft = async () => { const p = JSON.parse(await e.page.evaluate("JSON.stringify(window.__LG_INSPECTOR__.studio.draftSection().content.components[1])") as string); return [p.choices.length, Object.keys(p.props.dyn.after_answer.go_to).length, p.props.dyn.after_answer.go_to.c_three === S[3]]; };
    await remove("row", "middle_one"); await expect.poll(draft).toEqual([3, 2, change]);
    await click(e.page.locator('[data-studio-act="undo"]')); await expect.poll(async () => (await draft()).slice(0, 2)).toEqual([4, 3]); console.log("LEFT undo", change, JSON.stringify(await draft()));
    await click(e.page.locator('[data-studio-act="redo"]')); await expect.poll(draft).toEqual([3, 2, change]);
  }, 60_000);
  for (const [entry, route] of [["part-choice", "row"], ["part-choice", "x"], ["part-choice", "key"], ["part-answers-table", "row"], ["part-answers-table", "tools"]] as const) for (const order of ["change first", "remove first"])
    it(`row 4: ${entry} ${route}, ${order}`, async () => {
      const set = entry === "part-choice" ? screenOf : tableScreen;
      put(entry); await e.open(entry, 1280);
      S[3] = e.ids.sections["part-email"]!;
      if (order === "change first") await set("c_three", S[3]!);
      await remove(route, "middle_one");
      if (order === "remove first") await set("c_three", S[3]!);
      good(await outcome(entry), "middle_one", { ...goTo(), c_three: S[3] });
    }, 60_000);
  for (const route of ["row", "x"]) it(`own screen changed, then removed: ${route}`, async () => {
    put("part-choice"); await e.open("part-choice", 1280);
    await screenOf("middle_one", S[3]!); await remove(route, "middle_one");
    good(await outcome("part-choice"), "middle_one", goTo());
  }, 60_000);
  it("the only answer with a screen", async () => {
    put("part-choice"); const p = e.part("part-choice"); p.props.dyn.after_answer.go_to = { middle_one: S[1] }; e.setPart("part-choice", p);
    await e.open("part-choice", 1280); await remove("row", "middle_one");
    const r = await outcome("part-choice"); console.log("LEFT only", JSON.stringify({ saved: r.saved, dyn: r.part.props.dyn })); expect(r.saved).toBe("saved");
  }, 60_000);
  it("two answers removed one after the other", async () => {
    put("part-choice"); await e.open("part-choice", 1280); await remove("row", "middle_one");
    await click(e.page.locator("[data-insp-entry]:visible [data-choice-row]").nth(0).locator("[data-choice-remove]"));
    const r = await outcome("part-choice"); console.log("LEFT two", JSON.stringify({ saved: r.saved, dyn: r.part.props.dyn, n: r.part.choices.length }));
    expect(r.part.props.dyn.after_answer.go_to).toEqual({ c_three: S[2] }); expect(r.part.choices.length).toBe(2);
  }, 60_000);
  it("picture answers keep all of the others", async () => {
    put("part-picture-answers"); const p = e.part("part-picture-answers");
    p.choices.forEach((c: Obj) => { c.imageMediaId = "media/" + c.value + ".png"; c.image_alt = "Alt"; }); e.setPart("part-picture-answers", p);
    await e.open("part-picture-answers", 1280); await remove("row", "middle_one"); const r = await outcome("part-picture-answers");
    console.log("LEFT pictures-part", r.saved); expect(r.part.choices).toEqual(p.choices.filter((c: Obj) => c.value !== "middle_one"));
  }, 60_000);
  it("left behind: units", async () => {
    put("part-choice", { after_answer: undefined, choice_units: { pair: "kg_lbs", start: "a", labels: { middle_one: "kg", a_one: "lb" } } }); await e.open("part-choice", 1280); await remove("row", "middle_one");
    const r = await outcome("part-choice"); console.log("LEFT units", JSON.stringify({ saved: r.saved, dyn: r.part.props.dyn }));
    expect(r.saved).toBe("saved"); expect(JSON.stringify(r.part.props.dyn)).not.toContain("middle_one");
  }, 60_000);
  for (const [entry, route] of [["part-choice", "row"], ["part-choice", "x"], ["part-answers-table", "row"], ["part-dropdown", "row"]] as const) for (const first of ["middle_one", "c_three"]) it(`note 1: ${entry} ${route}, ${first} picked, after a save that lost its connection`, async () => {
    put(entry); await e.open(entry, 1280); const set = (v: string, id: string) => entry === "part-answers-table" ? tableScreen(v, id) : screenOf(v, id, entry);
    await set(first, S[3]!);
    // The connection is lost once; the answer is removed right behind it, before the page draws anything again.
    await e.page.evaluate(`(() => { const real = window.fetch; window.__removed = 0;
      const api = window.__LG_INSPECTOR__, collect = api.collect, log = window.__log = []; let copy = null;
      api.collect = function (node) { const got = collect.apply(this, arguments); log.push((node === copy ? "copy taken" : "other node") + (got.changed ? ", new copy" : "")); if (got.changed) copy = got.record; return got; };
      window.fetch = function (url, init) { if (!init || init.method !== "PATCH") return real.apply(this, arguments);
        window.fetch = real; setTimeout(() => {
          const x = ${JSON.stringify(route)} === "x" ? document.getElementById("lg-studio-canvas-frame").contentDocument.querySelector('[data-choice-x="middle_one"]')
            : Array.from(document.querySelectorAll('[data-insp-entry="${entry}"] [data-choice-row]')).find(r => r.querySelector('[data-choice-field="value"]').value === "middle_one").querySelector("[data-choice-remove]");
          log.push("REMOVE, part is the untaken copy: " + (api.studio.selected() === copy)); x.click(); window.__removed = 1; }, 0);
        return Promise.reject(new TypeError("Failed to fetch")); }; })()`);
    await e.page.locator("#lg-section-save").click();
    const ask = e.page.locator("[data-insp-save-all]");
    await expect.poll(async () => { if (await ask.isVisible()) await ask.click(); return e.page.evaluate("window.__removed"); }).toBe(1);
    console.log("LEFT note1", entry, route, first, await e.page.evaluate("JSON.stringify(window.__log.slice(0, 14))"));
    await set("a_one", S[2]!);
    good(await outcome(entry), "middle_one", { ...goTo(), a_one: S[2], ...(first === "c_three" && { c_three: S[3] }) });
  }, 60_000);
  it("note 2: the selected answer's own row", async () => {
    put("part-choice"); await e.open("part-choice", 1280);
    const says = async () => { const t = await e.page.evaluate(`JSON.stringify({ crumb: (document.querySelector("[data-studio-breadcrumb]") || {}).textContent, header: (document.querySelector("[data-scope-affects]") || {}).textContent })`) as string; seen.push(t); return t.includes("L middle_one") || t.includes("this card only"); };
    const seen: string[] = [];
    const card = e.page.frameLocator("#lg-studio-canvas-frame").locator('[data-lg-choice="middle_one"]').first();
    await card.click(); await card.click();
    await expect.poll(says).toBe(true);
    await remove("row", "middle_one");
    await e.page.waitForTimeout(700); const still = await says(); console.log("LEFT note2", seen[0], seen.at(-1)); expect(still).toBe(false);
    good(await outcome("part-choice"), "middle_one", goTo());
  }, 60_000);
  it("row 6: a screen for an unknown saved value is refused", async () => {
    put("part-choice"); const id = e.ids.sections["part-choice"], c = JSON.parse((await e.call("GET", `/sections/${id}`)).text).content_json;
    c.components[1].props.dyn.after_answer.go_to.nobody = S[0];
    const r = await e.call("PATCH", `/sections/${id}`, { content_json: c });
    console.log("ROW6", r.status, r.text.slice(0, 200)); expect(r.status).toBe(400); expect(r.text).toContain("nobody");
  });
});
