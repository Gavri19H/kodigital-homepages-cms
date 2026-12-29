// Run the editor's submitted form and retry against the real handlers and SQLite.
// openStage only launches Chromium when a tab is opened. No tabs in this file.
import { afterEach, beforeEach, expect, it } from "vitest";
import { API, next, openStage, words, type Obj, type Stage } from "./helpers/t39-stage";
import { mintPublicId } from "../src/leadgen/ids";
import { CHANGED_ELSEWHERE } from "../src/admin/leadgen/save-fetch";

let s: Stage;
beforeEach(async () => { s = await openStage({ seedOffers: false }); });
afterEach(async () => { await s.close(); });
const saved = "Saved.", lost = "Save not confirmed. Try again.", beside = "Saved. Another window made changes.";
const sectionPath = API + "/sections", quotes = API + "/quotes";
function between(html: string, from: string, to: string) {
  const start = html.indexOf(from), end = html.indexOf(to, start);
  if (start < 0 || end < 0) throw Error("Missing editor script between " + from + " and " + to);
  return html.slice(start, end);
}
function wire(cut = true) {
  const methods: string[] = [];
  const send = async (url: string, options: Obj) => {
    const method = options.method || "GET";
    methods.push(method);
    const reply = await s.ask(url, { ...options, method });
    if (method !== "GET" && cut && reply.ok) {
      cut = false;
      throw new TypeError("lost after storage");
    }
    return reply;
  };
  return { send, methods, loseNext: () => { cut = true; } };
}

// Supply just the controls and the surrounding inspector. Use the emitted Save,
// revision comparison, merge, acceptance and feedback functions unchanged.
async function section(fresh: boolean, rename = false, missed = false) {
  const parts = [words("Water"), next()];
  const id = fresh ? mintPublicId("section") : await s.section("Lake", parts);
  const path = sectionPath + "/" + id;
  const html = await (await s.ask("/admin/leadgen/sections/new", { method: "GET" })).text();
  const form = { section_name: "Lake", activity: "quote_funnel", vertical: "finance", headline_text: "Lake",
    subheadline_text: null, continue_mode: "button", address_validation_enabled: false, design_overrides: null,
    answer_maps: [], selected_offers: [], dyn: {}, display_mode: "screen", continue_timing: null,
    content_json: JSON.stringify({ components: parts }) };
  const opening = fresh ? null : await s.ask(path, { method: "GET" });
  const initial = opening ? await opening.json() as Obj : null;
  const state = { public_id: fresh ? null : id, creation_id: id, revision: opening?.headers.get("ETag"),
    content_version: initial?.content_version, updated_at: initial?.updated_at, content: { components: parts } };
  const w = wire(!missed);
  let drop = missed;
  let beforeReplay: (() => Promise<void>) | undefined;
  let fault: number | string | undefined;
  const fetch = async (url: string, options: Obj) => {
    if (options.method === "PATCH" && drop) {
      drop = false;
      throw new TypeError("lost before storage");
    }
    if (options.method === "PATCH" && beforeReplay) await beforeReplay();
    if (!fault || options.method && options.method !== "GET") return w.send(url, options);
    w.methods.push("GET");
    if (fault === "offline") return Promise.reject(new TypeError("offline"));
    return Promise.resolve(typeof fault === "string" ? new Response(fault) : Response.json({}, { status: fault }));
  };
  const press: () => Promise<string> = new Function("state", "form", "fetch", `
    const cloneJson = structuredClone, guardedSave = true, clearedSectionColumns = {dyn:{},display_mode:"screen",continue_timing:null};
    let savedSectionBody = cloneJson(form), showSaved, message, mapsWidgetTouched;
    const sectionKeys = Object.keys(form).filter(k => k !== "content_json");
    const document = {querySelector: () => null}, window = {history:{replaceState(){}},location:{search:"",hash:""}};
    const inspectorApi = {unread:()=>[],studio:{draftSection:()=>({...form, content:JSON.parse(form.content_json)})}};
    const pendingSectionEdit = () => null, inspectorMapsEdited = () => false, sectionInput = () => null;
    const inspectorFormValues = () => form, sectionSettings = () => ({}), collectSection = () => form;
    const emitStudioEvent = () => {}, feedback = text => { message = text; };
    const selectedQuestionId = null, hereWaiting = [], inlineEditing = false, typingHere = false;
    ${between(html, "function sectionRecordFields(", "function studioSectionState(")}
    ${between(html, "function mapPath(", "function inspectorMapsEdited(")}
    ${between(html, "function unchangedSectionReply(", "function makeInspectorNode(")}
    ${between(html, "function refusedLine(", "var saveBtn =")}
    ${between(html, "showSaved = function", "var resume;")}
    return async function press() {
      const method = state.public_id ? "PATCH" : "POST";
      const url = "${sectionPath}" + (state.public_id ? "/" + state.public_id : "");
      let r;
      try { r = await submitInspectorSection(url, {method,headers:{"Content-Type":"application/json"}}); }
      catch (e) { if (e.message === "Save not confirmed. Try again.") return e.message; throw e; }
      if (r.resumeSave) return press();
      if (!r.ok) return refusedLine(r.status === 412, r.status >= 400 && r.status < 500, false, {}, r.reading && r.status);
      showSaved();
      return message;
    }`)(state, form, fetch);
  const read = () => s.send("GET", "/sections/" + id);
  const other = (fields: Obj) => s.send("PATCH", "/sections/" + id, fields);
  function edit(index: number, value: string) {
    const tree = JSON.parse(form.content_json);
    tree.components[index].props[index ? "label" : "text"] = value;
    state.content = tree;
    form.content_json = JSON.stringify(tree);
  }
  if (rename) form.section_name = "Pond";
  else if (!fresh) edit(0, "River");
  expect(await press()).toBe(lost);
  if (missed) expect(await read()).toMatchObject({ section_name: "Lake", updated_at: initial!.updated_at, content_version: initial!.content_version });
  else if (rename) expect((await read()).section_name).toBe("Pond");
  else expect((await read()).content_json.components[0].props.text).toBe(fresh ? "Water" : "River");
  w.methods.length = 0;
  return { press, read, other, form, edit, id, initial, methods: w.methods, fail: (value?: typeof fault) => { fault = value; },
    missNext: () => { drop = true; }, onReplay: (fn: () => Promise<void>) => { beforeReplay = fn; } };
}

it.each([
  ["T366.1-1 stored", undefined, saved],
  ["T366.1-2 offline", "offline", lost],
  ["T366.1-2 unavailable", 503, lost],
  ["T366.1-2 incomplete", "{", lost],
  ["T366.1-4 deleted", 404, "This section was deleted."],
  ["T366.1-4 signed out", 401, "You are signed out."],
] as const)("%s", async (_, fault, expected) => {
  const t = await section(false);
  if (fault === 404) await s.send("DELETE", "/sections/" + t.id);
  else t.fail(fault);
  expect([await t.press(), t.methods]).toEqual([expected, ["GET"]]);
  expect(JSON.parse(t.form.content_json).components[0].props.text).toBe("River");
  if (fault && fault !== 404) {
    t.fail();
    expect(await t.press()).toBe(saved);
    expect(t.methods).toEqual(["GET", "GET"]);
  }
});

it.each(["text", "name"])("T366.1-3 another window restores the original %s", async kind => {
  const second = Math.floor(Date.now() / 1000);
  s.db.function("unixepoch", () => second);
  const t = await section(false, kind === "name");
  const first = await t.read(), tree = first.content_json;
  tree.components[0].props.text = "Water";
  await t.other(kind === "name" ? { section_name: "Lake" } : { content_json: tree });
  const message = await t.press(), stored = await t.read();
  expect([message, t.methods, stored.section_name, stored.content_json.components[0].props.text])
    .toEqual([CHANGED_ELSEWHERE, ["GET"], "Lake", "Water"]);
  expect(kind === "name" ? t.form.section_name : JSON.parse(t.form.content_json).components[0].props.text)
    .toBe(kind === "name" ? "Pond" : "River");
  expect([t.initial!.updated_at, first.updated_at, stored.updated_at]).toEqual([second, second + 1, second + 2]);
  expect(stored.content_version - t.initial!.content_version).toBe(kind === "name" ? 0 : 2);
});

it.each(["unchanged", "different field", "changed during replay"])("T366.1 missed write, %s", async kind => {
  const t = await section(false, false, true);
  const change = async () => { await t.other({ section_name: "Pond" }); };
  if (kind === "different field") await change();
  if (kind === "changed during replay") t.onReplay(change);
  const message = await t.press(), stored = await t.read();
  const clear = kind === "unchanged";
  expect([message, t.methods]).toEqual([clear ? saved : CHANGED_ELSEWHERE,
    kind === "different field" ? ["GET"] : ["GET", "PATCH"]]);
  expect([stored.section_name, stored.content_json.components[0].props.text]).toEqual(clear ? ["Lake", "River"] : ["Pond", "Water"]);
  expect(JSON.parse(t.form.content_json).components[0].props.text).toBe("River");
  if (!clear) {
    t.methods.length = 0;
    expect([await t.press(), t.methods]).toEqual([CHANGED_ELSEWHERE, []]);
  }
});

it("T366.1 a confirmed read becomes the opening version for the next save", async () => {
  const t = await section(false);
  expect(await t.press()).toBe(saved);
  t.edit(0, "Ocean");
  t.missNext();
  expect(await t.press()).toBe(lost);
  expect((await t.read()).content_json.components[0].props.text).toBe("River");
  t.methods.length = 0;
  expect([await t.press(), t.methods]).toEqual([saved, ["GET", "PATCH"]]);
  expect((await t.read()).content_json.components[0].props.text).toBe("Ocean");
});

it.each(["same", "other part", "other column"])("T366.1-3 %s", async kind => {
  const t = await section(false);
  const tree = (await t.read()).content_json;
  if (kind === "same") tree.components[0].props.text = "Forest";
  else tree.components[1].props.label = "Start";
  await t.other(kind === "other column" ? { headline_text: "Dawn" } : { content_json: tree });
  expect([await t.press(), t.methods]).toEqual([kind === "same" ? CHANGED_ELSEWHERE : beside, ["GET"]]);
  const stored = await t.read();
  expect(stored.content_json.components[0].props.text).toBe(kind === "same" ? "Forest" : "River");
  if (kind === "other part") expect(stored.content_json.components[1].props.label).toBe("Start");
  if (kind === "other column") expect(stored.headline_text).toBe("Dawn");
});

it.each(["unchanged", "label here", "title elsewhere", "title elsewhere and label here"])("T366.2-5 %s", async kind => {
  const t = await section(true);
  const conflict = kind.includes("elsewhere");
  if (conflict) await t.other({ headline_text: "Dawn" });
  if (kind.includes("label")) t.edit(1, "Start");
  expect([await t.press(), t.methods]).toEqual([conflict ? CHANGED_ELSEWHERE : saved,
    kind === "label here" ? ["GET", "PATCH"] : ["GET"]]);
  const stored = await t.read();
  expect(stored.headline_text).toBe(conflict ? "Dawn" : "Lake");
  expect(stored.content_json.components[1].props.label).toBe(kind === "label here" ? "Start" : "Continue");
  expect(t.form.headline_text).toBe("Lake");
  expect(s.db.prepare("SELECT id FROM leadgen_sections").all()).toHaveLength(1);
});

it.each(["same", "rename", "typed first name", "archived", "archived and rename", "twin", "lost correction"])("T366.2-6 %s", async kind => {
  const html = await (await s.ask("/admin/leadgen/quotes/new", { method: "GET" })).text();
  const w = wire();
  const send = new Function("fetch", "window", `
    ${between(html, "var api = '/api/admin/leadgen/quotes', busy", "function all(selector)")}
    ${between(html, "function call(path, method, body", "chips.addEventListener('click'")}
    return send;`)(w.send, { AbortSignal });
  const first = { quote_name: "Lake", activity: "quote_funnel", verticals: ["finance"] };
  await expect(send(first)).rejects.toThrow("lost after storage");
  const id = s.db.prepare("SELECT public_id FROM leadgen_quotes").get().public_id;
  const original = await s.send("GET", "/quotes/" + id);
  if (kind === "typed first name") await s.send("PATCH", "/funnels/" + original.funnels[0].public_id, { funnel_name: "My route" });
  if (kind === "twin") await s.send("POST", "/quotes", first);
  const archived = kind.startsWith("archived");
  if (archived) await s.send("DELETE", "/quotes/" + id);
  if (kind === "lost correction") {
    w.loseNext();
    await expect(send({ ...first, quote_name: "River" })).rejects.toThrow("lost after storage");
    expect((await s.send("GET", "/quotes/" + id)).quote_name).toBe("River");
  }
  const rename = kind.includes("rename") || kind === "typed first name";
  const quote_name = rename ? "River" : "Lake";
  w.methods.length = 0;
  const opened = await send({ ...first, quote_name });
  const current = await s.send("GET", "/quotes/" + opened.public_id);
  expect.soft(opened.public_id !== id).toBe(archived);
  expect.soft(current.status).not.toBe("archived");
  expect.soft(current.quote_name).toBe(quote_name);
  expect.soft(current.funnels[0].funnel_name).toBe(kind === "typed first name" ? "My route" : quote_name + " — Funnel A");
  expect.soft(w.methods[0]).toBe("GET");
  expect.soft(w.methods.filter(m => m !== "GET")).toEqual(archived ? ["POST"] : rename || kind === "lost correction" ? ["PATCH"] : []);
  expect(s.db.prepare("SELECT id FROM leadgen_quotes").all()).toHaveLength(archived || kind === "twin" ? 2 : 1);
});
