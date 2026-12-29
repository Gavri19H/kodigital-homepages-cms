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
function wire() {
  const methods: string[] = [];
  let cut = true;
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
async function section(fresh: boolean) {
  const parts = [words("Water"), next()];
  const id = fresh ? mintPublicId("section") : await s.section("Lake", parts);
  const path = sectionPath + "/" + id;
  const html = await (await s.ask("/admin/leadgen/sections/new", { method: "GET" })).text();
  const form = { section_name: "Lake", activity: "quote_funnel", vertical: "finance", headline_text: "Lake",
    subheadline_text: null, continue_mode: "button", address_validation_enabled: false, design_overrides: null,
    answer_maps: [], selected_offers: [], dyn: {}, display_mode: "screen", continue_timing: null,
    content_json: JSON.stringify({ components: parts }) };
  const revision = fresh ? null : (await s.ask(path, { method: "GET" })).headers.get("ETag");
  const state = { public_id: fresh ? null : id, creation_id: id, revision, content: { components: parts } };
  const w = wire();
  let fault: number | string | undefined;
  const fetch = (url: string, options: Obj) => {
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
  if (!fresh) edit(0, "River");
  expect(await press()).toBe(lost);
  expect((await read()).content_json.components[0].props.text).toBe(fresh ? "Water" : "River");
  w.methods.length = 0;
  return { press, read, other, form, edit, id, methods: w.methods, fail: (value?: typeof fault) => { fault = value; } };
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
