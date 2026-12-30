// The questions before something is deleted, replaced or unlocked say what goes and what stays (S0-1120, S0-1149).
// Each handler runs as it stands in the page's script, with the page's own question window; No changes nothing, Yes does it once.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { messagesScript } from "../src/admin/leadgen/studio/messages";
import { dialogs } from "./helpers/answer-dialog";
import { miniDocument } from "./helpers/mini-dom";

type Obj = Record<string, any>;
const RELEASE_1_RAW = "Edit the raw component JSON? Invalid structures are rejected on Apply, but raw edits bypass the guided controls.";
const r6 = "admin/leadgen/inspector/widgets/r6/";
const settle = () => new Promise(resolve => setTimeout(resolve, 5));

/** The function that begins at or after `anchor`, as the page gets it. */
function code(file: string, anchor: string, inspector = true): string {
  const text = readFileSync(new URL("../src/" + file, import.meta.url), "utf8");
  const at = text.indexOf(anchor);
  expect(at, file + ": " + anchor).toBeGreaterThan(-1);
  expect(text.indexOf(anchor, at + 1), "one " + anchor).toBe(-1);
  const from = text.indexOf("function", at);
  let end = text.indexOf("{", from), depth = 0;
  do { depth += text[end] === "{" ? 1 : text[end] === "}" ? -1 : 0; end++; } while (depth);
  return new Function("inspector", "return `" + text.slice(from, end) + "`")(inspector);
}

function page() {
  const doc: Obj = miniDocument("<html><body></body></html>");
  doc.addEventListener ??= () => {};
  const questions = dialogs(doc as never), browser: string[] = [];
  const window: Obj = { addEventListener() {}, confirm: (words: string) => { browser.push(words); return false; } };
  new Function("window", "document", messagesScript)(window, doc);
  const run = (source: string, names: Obj) => new Function("window", "document", ...Object.keys(names), "return (" + source + ")")(window, doc, ...Object.values(names));
  return { doc, window, questions, browser, run };
}

/** Presses twice (once No, once Yes, the Yes button double) and gives the words. `done` counts what was done. */
async function asks(p: ReturnType<typeof page>, press: () => unknown, done: () => number) {
  const press1 = async (yes: boolean) => {
    press();
    await settle();
    expect(p.browser, "the browser's own window").toEqual([]);
    expect(p.questions.open.length, "one question").toBe(1);
    const parts = p.questions.open[0].children as Obj[], buttons = parts.filter(el => /^button$/i.test(el.tagName));
    const words = parts.map(el => String(el.textContent)).filter(Boolean);
    const button = buttons[yes ? 1 : 0]!;
    button.click();
    if (yes) button.click();
    await settle();
    return words;
  };
  const words = await press1(false);
  expect(done(), "after No").toBe(0);
  expect(await press1(true)).toEqual(words);
  expect(done(), "after Yes").toBe(1);
  return words;
}

it("a changed new pop-up: where it goes, and that no button opens it", async () => {
  const p = page();
  let gone = 0;
  const ask = p.run(code("admin/leadgen/studio/new-popup.ts", "    function ask() {"), { popup: { name: "Scratch card" }, takeAway: () => { gone++; }, say() {}, host: {} });
  expect(await asks(p, ask, () => gone)).toEqual(["Remove “Scratch card”?", "It goes to the archived sections. No button opens it.", "Cancel", "Remove"]);
});

it("raw data of a part, new page: the guided controls are bypassed", async () => {
  const p = page();
  let shown = 0;
  const arm = p.run("(function () { var rawEditArmed = false; return " + code("admin/leadgen/ui-section-studio.ts", "  function armRawEdit() {") + "; })()", { syncRawJsonMode: () => { shown++; } });
  expect(await asks(p, arm, () => shown)).toEqual(["Edit raw data?", "It bypasses the guided controls. Apply checks it.", "Cancel", "Edit"]);
});

it("raw data of a part, old page: release 1's browser window, letter for letter", () => {
  const p = page();
  let shown = 0, answer = false;
  delete p.window.__studio;
  p.window.confirm = (words: string) => { p.browser.push(words); return answer; };
  const arm = p.run("(function () { var rawEditArmed = false; return " + code("admin/leadgen/ui-section-studio.ts", "  function armRawEdit() {", false) + "; })()", { syncRawJsonMode: () => { shown++; } });
  expect([arm(), shown]).toEqual([false, 0]);
  answer = true;
  expect([arm(), shown, arm(), shown]).toEqual([true, 1, false, 1]);
  expect(p.browser).toEqual([RELEASE_1_RAW, RELEASE_1_RAW]);
});

it.each([
  [["Offer A · contact.first", "Offer B · name"], ["Changing keys can break these connections:", "Offer A · contact.first\nOffer B · name"]],
  [[], ["No offer fields or routing rules use these answer keys."]],
])("the answer keys of Name: which connections can break (%j)", async (feeds, body) => {
  const p = page(), slot = p.doc.createElement("div");
  slot.closest = () => p.doc.createElement("div");
  const element = (parent: Obj, tag: string, label: string) => { const el = p.doc.createElement(tag); el.setAttribute("aria-label", label); parent.appendChild(el); return el; };
  p.run(code(r6 + "p04.ts", "  function nameKeys("), { element, nameReferences: async () => feeds })(slot, { live: true }, { props: {} });
  const unlock = slot.querySelector("button"), inputs = slot.querySelectorAll("input");
  expect(inputs.length).toBe(2);
  const words = await asks(p, () => unlock.click(), () => inputs.filter((el: Obj) => !el.hasAttribute("disabled")).length / 2);
  expect(words).toEqual(["Unlock both name keys?", ...body, "Cancel", "Unlock"]);
});

it("raw data of a toast: its settings are replaced", async () => {
  const p = page(), view: Obj = { toast: { look: "soft" } };
  let edits = 0;
  const apply = p.run(code(r6 + "p11.ts", "tButton(box, 'Apply', 'Apply the raw toast data', "), {
    area: { value: '{"answer_toast":{"look":"solid"}}' }, view, tSay() {}, toastShow() {}, toastEdit: () => { edits++; } });
  expect(await asks(p, apply, () => edits)).toEqual(["Replace this toast’s settings with the raw data?", "Save checks it before writing.", "Cancel", "Replace"]);
  expect(view.toast).toEqual({ look: "solid" });
});

it("a toast's look for the whole funnel: release 1's words stand", () => {
  expect(readFileSync(new URL("../src/" + r6 + "p11.ts", import.meta.url), "utf8"))
    .toMatch(/title: 'Use this look for every answer toast in ' \+ name \+ '\?',\s*body: 'Parts with their own look keep it\.', confirm: 'Use'/);
});

it.each([
  [1, { shape: "round" }, "1 other exit pop-up loses its shape."],
  [2, { shape: "round", panel: "#fff" }, "2 other exit pop-ups lose their shape and panel colour."],
])("an exit pop-up's look for all: how many lose what (%i)", async (others, look, body) => {
  const p = page(), waits: unknown[] = [], rules = [look, ...Array.from({ length: others }, () => ({}))];
  const press = p.run(code(r6 + "p13.ts", "'data-insp-option': pair[0] }, pair[0]);\n          button.addEventListener('click', "), {
    pair: ["All", "all"], view: { rules }, ctx: { row: 0 }, slot: {}, wait: (kind: unknown) => { waits.push(kind); },
    p13Api: { collectOwners: () => [] }, p13OnLeave: () => true, p13Note() {} });
  expect(await asks(p, press, () => waits.length)).toEqual(["Use this look on exit?", body, "Cancel", "Use look"]);
  expect(waits).toEqual(["all"]);
});

it("raw data of a pop-up: it can break the pop-up", async () => {
  const p = page(), editor = { value: "", hidden: true };
  const edit = p.run(code(r6 + "p13.ts", "edit.addEventListener('click', "), { editor, apply: { hidden: true }, view: { rule: { id: "r1" } } });
  expect(await asks(p, edit, () => editor.hidden ? 0 : 1)).toEqual(["Edit raw data?", "It can break this pop-up. Save checks it.", "Cancel", "Edit"]);
});

it("Add a version: the page's own question with release 1's words", async () => {
  const p = page(), slot = p.doc.createElement("div");
  let reads = 0;
  const element = (parent: Obj, tag: string) => { const el = p.doc.createElement(tag); parent.appendChild(el); return el; };
  const button = (parent: Obj, label: string, press: () => void) => { const el = element(parent, "button"); el.textContent = label; el.addEventListener("click", press); return el; };
  p.run(code("public/leadgen/dynamic/r6-p15/board-ab-editor.ts", "function addVersion("), { element, button, selectedFunnel: () => { reads++; return new Promise(() => {}); } })(slot, () => {});
  const add = slot.querySelector("button");
  expect(await asks(p, () => add.click(), () => reads)).toEqual(["Start or use this funnel’s A/B test and split traffic equally with a new version B?", "Cancel", "Add version B"]);
  expect(add.disabled).toBe(true);
});
