// R8-179: a funnel's activity is picked from the activities its sections and offers can have. Names that only funnels carry are not
// offered on; the funnel's own one and "+ New activity" stay. A typed name that is there already in another spelling takes that one. The filter of the Funnels page and the older editor keep the full list.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { QUOTE_EDITOR_SCRIPT, QUOTE_EDITOR_SCRIPT_V2 } from "../src/admin/leadgen/quotes-tabs/funnel";
import { miniDocument } from "./helpers/mini-dom";
import { call, createDb, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const api = "/api/admin/leadgen";
let db: SqliteDb;
beforeEach(async () => {
  db = createDb();
  for (const activity of ["Old slip", "Lone funnel"]) {
    expect((await call(db, "POST", api + "/quotes", { quote_name: activity, activity, verticals: ["Health"] })).status).toBe(201);
  }
  expect((await call(db, "POST", api + "/sections", { section_name: "Used", activity: "Insurance", vertical: "Health", headline_text: "Q",
    content_json: { components: [{ type: "ContinueButton", question_id: "go" }] } })).status).toBe(201);
});
afterEach(() => { db.close(); });
const values = (html: string, select: string) => miniDocument(html).querySelector(select)!.querySelectorAll("option").map(option => option.getAttribute("value"));

it("the list for a picker leaves out what only funnels carry; the full list stays for everybody else", async () => {
  expect((await call(db, "GET", api + "/activities?without=funnels")).json).toEqual({ items: ["Insurance"] });
  expect((await call(db, "GET", api + "/activities")).json).toEqual({ items: ["Insurance", "Lone funnel", "Old slip"] });
});

it("New funnel offers the short list and a new one; the Funnels page still filters by every activity", async () => {
  expect(values(await page(db, "/admin/leadgen/quotes/new"), "#lg-q-activity")).toEqual(["", "Insurance", "__new__"]);
  expect(values(await page(db, "/admin/leadgen/quotes/new?inspector=1"), "#lg-q-activity"), "the older editor").toEqual(["", "Insurance", "Lone funnel", "Old slip", "__new__"]);
  const list = await page(db, "/admin/leadgen/quotes");
  for (const activity of ["Insurance", "Lone funnel", "Old slip"]) expect(list).toContain(activity);
});

it.each([["the full editor", QUOTE_EDITOR_SCRIPT_V2, "?without=funnels", ["Lone funnel", "Insurance", "+ New activity"]],
  ["the older editor", QUOTE_EDITOR_SCRIPT, "", ["Insurance", "Lone funnel", "Old slip", "+ New activity"]]] as const)(
  "the funnel's own chip in %s: its current activity by name, chosen, and nothing written", async (_, script, query, shown) => {
    const row = db.prepare("SELECT public_id FROM leadgen_quotes WHERE activity = 'Lone funnel'").get() as { public_id: string };
    const document = miniDocument(await page(db, `/admin/leadgen/quotes/${row.public_id}/edit?inspector=1`));
    const chip = document.querySelector("[data-quote-activity]")!, header = chip.parentNode!;
    Object.assign(header, { insertBefore(node: typeof chip) { return header.appendChild(node); } });
    const fetch = vi.fn(async (url: string, init: RequestInit = {}) => {
      const reply = await call(db, init.method ?? "GET", url);
      return Response.json(reply.json, { status: reply.status });
    });
    const window = { location: { href: "", hash: "", search: "" }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame() {}, confirm: () => true };
    runInNewContext(script, { document, window, fetch, Event, DOMParser: class {}, setTimeout: () => 1 });
    chip.click();
    const select = document.getElementById("lg-quote-activity-select")!;
    await vi.waitFor(() => expect(select.querySelectorAll("option").map(option => option.textContent)).toEqual(shown));
    expect(select.value).toBe("Lone funnel");
    expect(fetch.mock.calls.map(([url]) => url)).toContain(api + "/activities" + query);
    expect(fetch.mock.calls.filter(([, init]) => (init?.method ?? "GET") !== "GET")).toEqual([]);
  });

it("the spelling in use, whatever its case and spaces: sections' first, then offers', then funnels'; the very same one always", async () => {
  await call(db, "POST", api + "/quotes", { quote_name: "Third", activity: "INSURANCE", verticals: ["Health"] });
  const existing = async (name: string) => (await call(db, "GET", api + "/activities/existing?name=" + encodeURIComponent(name))).json;
  const before = db.prepare("SELECT total_changes() AS n").get();
  expect(await existing("insurance")).toEqual({ existing: "Insurance" });
  expect(await existing("  old   SLIP ")).toEqual({ existing: "Old slip" });
  expect(await existing("INSURANCE"), "typed exactly as a funnel has it").toEqual({ existing: "INSURANCE" });
  expect(await existing("Insurances")).toEqual({ existing: null });
  expect(await existing("   ")).toEqual({ existing: null });
  expect(db.prepare("SELECT total_changes() AS n").get()).toEqual(before);
});

it("a person may correct the spelling of the funnel's own activity, as long as nothing else has it", async () => {
  const ask = async (name: string, own: string) => (await call(db, "GET", `${api}/activities/existing?name=${encodeURIComponent(name)}&own=${encodeURIComponent(own)}`)).json;
  expect(await ask("Old Slip", "Old slip")).toEqual({ existing: null });
  expect(await ask("INSURANCE", "Insurance"), "sections have it").toEqual({ existing: "Insurance" });
  await call(db, "POST", api + "/quotes", { quote_name: "Second", activity: "Old slip", verticals: ["Health"] });
  expect(await ask("Old Slip", "Old slip"), "another funnel has it").toEqual({ existing: "Old slip" });
});

const activities = () => (db.prepare("SELECT activity FROM leadgen_quotes ORDER BY id").all() as { activity: string }[]).map(row => row.activity);
const SAID = "“Insurance” is there already, it is used. Type another name for a new one.";
type Answer = "server" | "refused" | "lost";
function net(answer: Answer = "server") {
  return vi.fn(async (url: string, init: RequestInit = {}) => {
    if (url.includes("/activities/existing") && answer === "refused") return new Response("no", { status: 500 });
    if (url.includes("/activities/existing") && answer === "lost") throw new Error("offline");
    const reply = await call(db, init.method ?? "GET", url, init.body === undefined ? undefined : JSON.parse(String(init.body)));
    return Response.json(reply.json, { status: reply.status });
  });
}
it.each([["insurance", "Insurance", SAID, "server"], [" Insurance ", "Insurance", "", "server"], ["Pets", "Pets", "", "server"],
  ["insurance", "insurance", "", "refused"], ["insurance", "insurance", "", "lost"]] as const)("New funnel, %j typed: %s is stored", async (typed, stored, said, answer) => {
  const document = miniDocument(await page(db, "/admin/leadgen/quotes/new"));
  const window = { location: { href: "" } }, fetch = net(answer);
  const script = document.querySelectorAll("script").map(node => node.textContent).find(text => text.includes("lg-quote-new-form"))!;
  const verticals = document.getElementById("lg-q-verticals")!;
  Object.defineProperty(verticals, "options", { get: () => verticals.querySelectorAll("option") });
  for (const option of verticals.querySelectorAll("option")) option.selected = true;
  runInNewContext(script, { document, window, fetch, setTimeout, Promise });
  document.getElementById("lg-q-name")!.value = "New one";
  const select = document.getElementById("lg-q-activity")!, input = document.getElementById("lg-q-activity-new")!;
  select.value = "__new__";
  select.fire("change");
  input.value = typed;
  // Enter pressed straight from the field: nothing has left it yet.
  document.getElementById("lg-quote-new-form")!.fire("submit");
  await vi.waitFor(() => expect(window.location.href).toContain("/edit"));
  expect(activities().at(-1)).toBe(stored);
  expect(input.parentNode!.querySelector('[role="status"]')!.textContent).toBe(said);
});

it("New funnel, no answer for five seconds: it says that the name is checked, then the typed one is stored", async () => {
  const document = miniDocument(await page(db, "/admin/leadgen/quotes/new"));
  const window = { location: { href: "" } }, server = net();
  let late = () => {};
  const fetch = (url: string, init?: RequestInit) => url.includes("/activities/existing") ? new Promise(() => {}) : server(url, init);
  const script = document.querySelectorAll("script").map(node => node.textContent).find(text => text.includes("lg-quote-new-form"))!;
  const verticals = document.getElementById("lg-q-verticals")!;
  Object.defineProperty(verticals, "options", { get: () => verticals.querySelectorAll("option") });
  for (const option of verticals.querySelectorAll("option")) option.selected = true;
  runInNewContext(script, { document, window, fetch, Promise, setTimeout: (fn: () => void, ms: number) => { expect(ms).toBe(5000); late = fn; } });
  document.getElementById("lg-q-name")!.value = "New one";
  const select = document.getElementById("lg-q-activity")!, input = document.getElementById("lg-q-activity-new")!;
  select.value = "__new__";
  select.fire("change");
  input.value = "insurance";
  document.getElementById("lg-quote-new-form")!.fire("submit");
  const note = () => input.parentNode!.querySelector('[role="status"]')!.textContent;
  expect([note(), document.getElementById("lg-quote-new-save")!.disabled]).toEqual(["Checking the name…", true]);
  late();
  await vi.waitFor(() => expect(window.location.href).toContain("/edit"));
  expect([activities().at(-1), note()]).toEqual(["insurance", ""]);
});

it("the funnel's chip: the line on leaving the field, the question names the one in use, and that one is stored", async () => {
  const row = db.prepare("SELECT public_id FROM leadgen_quotes WHERE activity = 'Lone funnel'").get() as { public_id: string };
  const document = miniDocument(await page(db, `/admin/leadgen/quotes/${row.public_id}/edit?inspector=1`));
  const chip = document.querySelector("[data-quote-activity]")!, header = chip.parentNode!;
  Object.assign(header, { insertBefore(node: typeof chip) { return header.appendChild(node); } });
  const fetch = net(), confirm = vi.fn((_: string) => false);
  const window = { location: { href: "", hash: "", search: "", reload() {} }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame() {}, confirm };
  runInNewContext(QUOTE_EDITOR_SCRIPT_V2, { document, window, fetch, Event, DOMParser: class {}, setTimeout: () => 1, Promise });
  chip.click();
  const select = document.getElementById("lg-quote-activity-select")!, input = document.getElementById("lg-quote-activity-new")!, editor = select.parentNode!;
  const save = editor.querySelectorAll("button").find(button => button.textContent === "Save")!;
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  select.value = "";
  select.fire("change");
  input.value = "insurance";
  input.fire("change");
  await vi.waitFor(() => expect(editor.querySelector('[role="status"]')!.textContent).toBe(SAID));
  expect(input.value).toBe("Insurance");
  // Typed again and Save pressed at once; the question is answered No, so nothing is sent.
  input.value = " INSURANCE  ";
  save.click();
  await vi.waitFor(() => expect(confirm).toHaveBeenCalled());
  expect(confirm.mock.calls[0]![0]).toContain("Change the activity from Lone funnel to Insurance?");
  expect(activities()).toEqual(["Old slip", "Lone funnel"]);
  confirm.mockReturnValue(true);
  save.click();
  await vi.waitFor(() => expect(activities()).toEqual(["Old slip", "Insurance"]));
});

it("the funnel's chip: its own activity spelled right is stored as typed; meanwhile the picker says it is checking", async () => {
  const row = db.prepare("SELECT public_id FROM leadgen_quotes WHERE activity = 'Old slip'").get() as { public_id: string };
  const document = miniDocument(await page(db, `/admin/leadgen/quotes/${row.public_id}/edit?inspector=1`));
  const chip = document.querySelector("[data-quote-activity]")!, header = chip.parentNode!;
  Object.assign(header, { insertBefore(node: typeof chip) { return header.appendChild(node); } });
  const window = { location: { href: "", hash: "", search: "", reload() {} }, addEventListener() {}, setTimeout: () => 1, clearTimeout() {}, requestAnimationFrame() {}, confirm: () => true };
  runInNewContext(QUOTE_EDITOR_SCRIPT_V2, { document, window, fetch: net(), Event, DOMParser: class {}, setTimeout: () => 1, Promise });
  chip.click();
  const select = document.getElementById("lg-quote-activity-select")!, input = document.getElementById("lg-quote-activity-new")!, editor = select.parentNode!;
  const save = editor.querySelectorAll("button").find(button => button.textContent === "Save")!;
  await vi.waitFor(() => expect(save.disabled).toBe(false));
  select.value = "";
  select.fire("change");
  input.value = "Old Slip";
  save.click();
  expect([editor.querySelector('[role="status"]')!.textContent, save.disabled]).toEqual(["Checking the name…", true]);
  await vi.waitFor(() => expect(activities()).toEqual(["Old Slip", "Lone funnel"]));
  expect(editor.querySelector('[role="status"]')!.textContent).toBe("");
});
