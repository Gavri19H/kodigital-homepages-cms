import { afterAll, beforeAll, describe, it } from "vitest";
import { frame, press, reload, same, save, stageAt, standing, stored, there, typeOver, visible,
  type Obj, type Page, type Stage } from "./helpers/dyn-t181-page";
import { addValue, check, design, focusMore, inspect, limit, more, otherFields, selectChoice, switchBox, toggle, trial, unfold } from "./helpers/dyn-t213-page";

async function switches(p: Page, state: string) {
  const on = state === "on";
  await focusMore(p);
  await inspect(p, "other-" + state);
  const text = (await more(p).innerText()).split(/\n/).map(x => x.trim()).filter(Boolean);
  const switches = await visible(more(p), "input[type=checkbox]").evaluateAll((l: any[]) =>
    l.map(e => e.getAttribute("aria-label") || e.closest("label")?.innerText.trim()));
  check(state + " switches", switches.filter(x => /other/i.test(x)), ["Other answers"]);
  check(state + " Other answers", await switchBox(p).isChecked(), on);
  check(state + " extra words", text.filter(x => /Enable.*Other|Other values/i.test(x)), []);
  check(state + " order in " + JSON.stringify(text), text.filter(x => /Other answers|Other list|Other.*label|\+ Add value/.test(x)),
    on ? ["Other answers", '"Other" label', "Other list", "+ Add value"] : ["Other answers"]);
  for (const name of ["Other answers", "Keep exceptions last"]) {
    const row = await switchBox(p, name).evaluate((el: any) => {
      const w = el.ownerDocument.defaultView, label = el.closest("[data-insp-control]"), b = label.getBoundingClientRect(), k = el.getBoundingClientRect();
      const lines = [];
      for (let e = el.parentElement; e && e.tagName !== "DETAILS"; e = e.parentElement) {
        const r = e.getBoundingClientRect(), s = w.getComputedStyle(e);
        if (r.width && Math.abs(r.bottom - b.bottom) < 10 && parseFloat(s.borderBottomWidth)) lines.push([s.borderBottomWidth, s.borderBottomColor, Math.round(r.width)]);
      }
      return { lines, width: Math.round(b.width), right: Math.round(b.right - k.right), size: [k.width, k.height] };
    });
    check(state + " " + name + " row", row, { lines: [["1px", "rgb(238, 241, 246)", row.width]], width: row.width, right: 0, size: [26, 15] });
  }
  if (on) {
    const fields = await otherFields(p).evaluateAll((l: any[]) => l.map(e => e.value));
    check("Other label and one answer in " + JSON.stringify(fields), fields.slice(1), ["Other option"]);
    const places = await Promise.all([switchBox(p), otherFields(p).first(), more(p).getByText("Other list", { exact: true }).filter({ visible: true }).first(),
      otherFields(p).nth(1), addValue(p).first()].map(l => l.evaluate((e: any) => e.getBoundingClientRect().top)));
    check("Other list order", places, [...places].sort((a, b) => a - b));
  }
}

for (const width of [390, 1280]) describe(width + "px", () => {
  let s: Stage;
  beforeAll(async () => {
    s = await stageAt(width);
    // Trace the real refusal and retry without intercepting either response.
    const open = s.open;
    s.open = async (...args) => {
      const page = await open(...args);
      const attempts: string[] = [];
      page.on("response", async response => {
        const request = response.request();
        const section = new URL(response.url()).pathname.match(/\/sections\/([^/]+)$/)?.[1];
        if (!section || request.method() !== "PATCH") return;
        const body = request.postData() ?? "";
        if (!/Try again|Corrected answer/.test(body) && !attempts.length) return;
        attempts.push(body);
        const storedLabel = s.stored(section)[0]?.props.other?.label;
        const reply = await response.text().catch(error => String(error));
        console.log("T213 Other", JSON.stringify({width, section, bodies:attempts, status:response.status(), reply, storedLabel}));
      });
      return page;
    };
  }, limit);
  afterAll(async () => { await s?.close(); });
  it("T213.2 row 1 one Other switch and its list", () => trial(s, width, "ALONE", async p => {
    await unfold(p);
    await switches(p, "before");
    await toggle(p);
    await switches(p, "on");
    await toggle(p);
    await switches(p, "off");
  }), limit);
  it("T213.2 row 2 three confirmed saves keep both Other answers", () => trial(s, width, "ALONE", async (p, at) => {
    const labels = ["Something else", "Other option", "Purple one"];
    let first: Obj | undefined;
    async function confirmSave(step: number) {
      const status = visible(p, "[data-insp-save-status]").filter({ hasText: /^\s*Saved\.\s*$/ });
      await status.waitFor({ state: "hidden" });
      const result = await save(s, p, at);
      check("Save " + step, result.replies, ["200"]);
      if (!result.ok) throw new Error("Save " + step + " " + await standing(p));
      const said = await status.allInnerTexts();
      check("confirmation " + step + " " + await standing(p), said, ["Saved."]);
      const other = stored(s, at)[0]!.props.other;
      check("stored " + step + " " + JSON.stringify(other), [other?.enabled, other?.label, other?.choices?.map((x: Obj) => x.label)],
        [step !== 2, labels[0], labels.slice(1)]);
      if (step === 1) first = other;
      else check("retained " + step, same(other), same({ ...first, enabled: step !== 2 }));
      await selectChoice(p);
      await unfold(p);
    }
    await unfold(p);
    await toggle(p);
    const fields = otherFields(p);
    await focusMore(p);
    await inspect(p, "other-start");
    await typeOver(p, fields.first(), labels[0]!);
    await press(p, await there("+ Add value", addValue(p)));
    await frame(p);
    const answers = visible(more(p), '[data-other-field=label]');
    check("answers after Add", await answers.count(), 2);
    await typeOver(p, answers.last(), labels[2]!);
    await p.keyboard.press("Tab");
    await frame(p);
    await focusMore(p);
    await inspect(p, "other-typed");
    await confirmSave(1);
    await toggle(p);
    await confirmSave(2);
    await reload(p);
    await unfold(p);
    check("off after reload", await switchBox(p).isChecked(), false);
    await toggle(p);
    await confirmSave(3);
    check("on after Save", await switchBox(p).isChecked(), true);
    check("panel", await fields.evaluateAll((l: any[]) => l.map(e => e.value)), labels);
    await focusMore(p);
    await inspect(p, "other-saved");
  }), limit);
  design(() => s, width, "panel-other");
});
