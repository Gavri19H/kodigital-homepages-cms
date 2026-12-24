// The menus' new pop-ups (studio/new-popup.ts) against the real server, without a browser: Undo, leaving without saving,
// "Which offer does it sell?" and answers that come late or never. The same presses in the real Studio stand in
// dyn-r8-044-new-popup-menus.test.ts.
import { afterEach, beforeEach, expect, it } from "vitest";
import admin from "../src/admin/router";
import { confirmEs5 } from "../src/admin/leadgen/studio/messages";
import { newPopupScript } from "../src/admin/leadgen/studio/new-popup";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { dialogs } from "./helpers/answer-dialog";
import { ctxCapture } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const quote = "lgq_00000000000000000000000001", screen = "lgs_00000000000000000000000SCR";
let db: SqliteDb;
/** Answers one request instead of the server: "lost" = the server took it, "never" = it did not arrive. */
let instead: ((path: string, method: string, take: () => Promise<Response>) => Promise<Response> | null) | null;
let sent: { path: string; method: string; body: Obj; keepalive: boolean }[];

async function server(path: string, init: RequestInit = {}) {
  const { ctx, promises } = ctxCapture();
  const res = await admin.request(path, { method: init.method ?? "GET", headers: { "content-type": "application/json" }, body: init.body }, env(db), ctx);
  await Promise.allSettled(promises);
  return res;
}

/** The Studio around the script: the open section's draft, its selected part, and what the script listens to. */
function studio() {
  const doc = miniDocument(`<html><body><button data-part-id="part-scratch" data-part-seed='{"type":"Stack","defaultProps":{"dyn":{"scratch":{"cover":"brand_primary"}}}}'></button>
    <button data-part-id="part-checkout" data-part-seed='{"type":"Checkout"}'></button>
    <button data-part-id="part-text" data-part-seed='{"type":"TextBlock"}'></button><button data-part-id="part-button" data-part-seed='{"type":"ContinueButton"}'></button></body></html>`);
  const heard: Record<string, ((detail?: unknown) => void)[]> = {}, onWindow: Record<string, ((event?: unknown) => void)[]> = {};
  let ids = 0, saving = false;
  const link = (popup: string | null, id = "b1") => ({ type: "ContinueButton", question_id: id, props: popup ? { dyn: { button_action: { do: "popup_open", popup } } } : {} });
  const state: Obj = { public_id: screen, content: { components: [link(null), link(null, "b2")] } };
  const stored: Obj = { content_json: JSON.stringify(state.content) };
  let picked: string | null = "b1";
  const api: Obj = { studio: {
    draftSection: () => ({ content: state.content, activity: "quote_funnel", vertical: "life" }),
    selected: () => state.content.components.find((part: Obj) => part.question_id === picked) ?? null,
    on: (event: string, fn: () => void) => { (heard[event] ??= []).push(fn); },
  } };
  const walk = (nodes: Obj[], depth: number, visit: (node: Obj) => void) => { for (const node of nodes) { visit(node); walk(node.children ?? [], depth + 1, visit); } };
  let reloads = 0;
  const questions = dialogs(doc);
  const window = { __studio: { messages: { confirmStep: new Function("document", "return " + confirmEs5)(doc) } }, addEventListener: (type: string, fn: () => void) => { (onWindow[type] ??= []).push(fn); }, location: { reload: () => { reloads++; } } };
  const fetchHere = async (path: string, init: Obj) => {
    sent.push({ path: path.replace("/api/admin/leadgen/", ""), method: init.method ?? "GET", body: init.body ? JSON.parse(init.body) : {}, keepalive: !!init.keepalive });
    const take = () => server(path, init as RequestInit);
    return instead?.(path, init.method ?? "GET", take) ?? take();
  };
  new Function("inspectorApi", "document", "window", "fetch", "state", "walkTree", "makeInspectorNode", "studioSaveButton", "saveBusy", "savedSectionBody", newPopupScript)(
    api, doc, window, fetchHere, state, walk, (type: string) => ({ type, question_id: "q_new_" + ++ids, props: {} }), {}, () => saving, stored);
  const line = () => { const host = doc.createElement("p"); return Object.assign(host, { isConnected: true }) as MiniNode & { isConnected: boolean }; };
  const host = line();
  return {
    host, line, state, questions, stored, api: api.studio, reloads: () => reloads,
    pick: (kind: string, part = "b1", at = host) => api.studio.newPopup(kind, part, quote, at) as Promise<Obj | null>,
    /** The menu's own next step: the part opens the pop-up. */
    link: (popup: Obj | null, part = "b1") => { state.content = { components: state.content.components.map((node: Obj) => node.question_id === part ? link(popup && popup.id, part) : node) }; },
    async select(part: string | null, at = host) {
      picked = part;
      if (part) api.studio.newPopupLine?.(part, at);
      (heard.select ?? []).forEach(fn => fn());
      await settle();
    },
    save() { const said: string[] = []; (heard["before-save"] ?? []).forEach(fn => fn({ cancel: (text: string) => said.push(text) })); return said; },
    saving: (on: boolean) => { saving = on; },
    async leave() { (onWindow.pagehide ?? []).forEach(fn => fn({ persisted: false })); await settle(); },
    back: () => { (onWindow.pageshow ?? []).forEach(fn => fn({ persisted: true })); },
  };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 60));
const button = (host: MiniNode, name: string) => host.querySelectorAll("button").find(el => el.textContent === name)!;
const rows = (sql: string) => db.prepare(sql).all() as Obj[];
const popups = () => rows("SELECT section_name AS name, status FROM leadgen_sections WHERE display_mode = 'popup' ORDER BY id").map(row => `${row.name} ${row.status}`);
const rules = () => JSON.parse(rows("SELECT json FROM leadgen_dyn_quote_settings WHERE area = 'popups'")[0]?.json ?? '{"rules":[]}').rules as Obj[];
const offers = (n: number) => { for (let i = 1; i <= n; i++) db.prepare("INSERT INTO leadgen_dyn_product_offers (public_id, name, provider, mode, status) VALUES (?, ?, 'stripe', 'test', 'active')").run(`lgpo_0000000000000000000000000${i}`, `Plan ${i}`); };

beforeEach(() => {
  ensureDynamicRegistered();
  db = createDb();
  instead = null;
  sent = [];
  db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json) VALUES (1, ?, 'Harbour', 'quote_funnel', '[]')").run(quote);
  db.prepare("INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json) VALUES (?, 'Your day', 'quote_funnel', 'life', '', '{\"components\":[]}')").run(screen);
});
afterEach(() => { db.close(); });

/** Makes the scratch card and links it, as the Button's menu does. */
async function made(s: ReturnType<typeof studio>) {
  const popup = (await s.pick("scratch"))!;
  s.link(popup);
  s.api.newPopupMade(popup, s.host);
  return popup;
}

it("Undo takes the link back: the line no longer says it is made and offers to remove it; Redo turns it round", async () => {
  const s = studio(), popup = await made(s);
  expect(s.host.textContent).toContain("Scratch card made.");
  s.link(null);
  await s.select("b1");
  expect(s.host.textContent).toBe("Scratch card is still in this funnel. Remove it");
  s.link(popup);
  await s.select("b1");
  expect(s.host.textContent).toContain("Scratch card made. Save this section to keep the link.");
  s.link(null);
  await s.select("b1");
  button(s.host, "Remove it").click();
  await settle();
  expect([popups(), rules()]).toEqual([["Scratch card archived"], []]);
});

it("Undo while another part is shown: the offer waits at the part it was made from", async () => {
  const s = studio();
  await made(s);
  s.host.textContent = "";
  await s.select("b2");
  expect(s.host.textContent).toBe("");
  s.link(null);
  await s.select("b2");
  expect(s.host.textContent, "nothing is said about it under another part").toBe("");
  await s.select("b1");
  expect(s.host.textContent).toBe("Scratch card is still in this funnel. Remove it");
});

it("Undo after it was removed: the line says so and Save is refused until the action is picked again", async () => {
  const s = studio(), popup = await made(s);
  s.link(null);
  await s.select("b1");
  button(s.host, "Remove it").click();
  await settle();
  expect([s.host.textContent, s.save()]).toEqual(["Scratch card removed.", []]);
  s.link(popup);
  await s.select("b1");
  expect(s.host.textContent).toBe("Scratch card was removed. This section opens it again: pick the action once more. ");
  expect(s.save()).toEqual(["This section opens “Scratch card”, which was removed. Pick that action once more, then save."]);
  const next = await made(s);
  expect([next.id === popup.id, s.save(), popups()]).toEqual([false, [], ["Scratch card archived", "Scratch card active"]]);
});

it("a dead link that is stored already stops no other edit; the same link on one more part does", async () => {
  const s = studio(), popup = await made(s);
  s.stored.content_json = JSON.stringify(s.state.content);
  db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(popup.id); // deleted elsewhere
  s.link(null);
  await s.select("b1");
  button(s.host, "Remove it").click();
  await settle();
  s.link(popup); // Undo
  await s.select("b1");
  expect([s.save(), s.host.textContent]).toEqual([[], "Scratch card was removed. This section opens it again: pick the action once more. "]);
  s.link(popup, "b2");
  expect(s.save()).toHaveLength(1);
});

it("leaving without saving takes it back with its rule", async () => {
  const s = studio();
  await made(s);
  expect(rules()).toHaveLength(1);
  await s.leave();
  expect([popups(), rules()]).toEqual([["Scratch card archived"], []]);
  expect(sent.at(-1)).toMatchObject({ path: "dyn/l7/new-popup/remove", keepalive: true, body: { untouched: true } });
  s.back();
  expect(s.reloads(), "the Back button never shows a draft that names it").toBe(1);
});

it("leaving keeps what is stored, what somebody filled in, what was opened to fill in, and everything while a save runs", async () => {
  const keeps = async (change: (s: ReturnType<typeof studio>, popup: Obj) => unknown) => {
    db.prepare("DELETE FROM leadgen_sections WHERE display_mode = 'popup'").run();
    db.prepare("DELETE FROM leadgen_dyn_quote_settings").run();
    db.prepare("UPDATE leadgen_sections SET content_json = '{\"components\":[]}'").run();
    const s = studio(), popup = await made(s);
    await change(s, popup);
    await s.leave();
    return [popups(), rules().length];
  };
  const kept = [["Scratch card active"], 1];
  expect.soft(await keeps((_s, popup) => db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ popup: popup.id }), screen)), "stored").toEqual(kept);
  expect.soft(await keeps((_s, popup) => db.prepare("UPDATE leadgen_sections SET updated_at = updated_at + 60 WHERE public_id = ?").run(popup.id)), "filled in").toEqual(kept);
  expect.soft(await keeps(s => s.host.querySelector("a")!.fire("click")), "opened").toEqual(kept);
  expect.soft(await keeps(s => s.saving(true)), "a save runs").toEqual(kept);
});

it("“Remove it” on a pop-up somebody filled in asks first: “Keep it” leaves it as it is", async () => {
  const s = studio(), popup = await made(s);
  s.link(null);
  await s.select("b1");
  db.prepare("UPDATE leadgen_sections SET headline_text = 'Ours', updated_at = created_at + 5 WHERE public_id = ?").run(popup.id);
  button(s.host, "Remove it").click();
  await settle();
  expect([s.questions.open.length, popups(), rules().length]).toEqual([1, ["Scratch card active"], 1]);
  expect(await s.questions.answer(false)).toEqual(["Remove “Scratch card”?", "Somebody changed it since it was made. It goes to the archived sections, and no button can open it any more."]);
  await settle();
  expect([s.host.textContent, popups(), rules().length]).toEqual(["Scratch card stays.", ["Scratch card active"], 1]);
  // It is there, so the same entry gives it again.
  expect((await s.pick("scratch"))!.id).toBe(popup.id);
  await s.select("b1");
  button(s.host, "Remove it").click();
  await settle();
  await s.questions.answer(true);
  await settle();
  expect([s.host.textContent, popups(), rules()]).toEqual(["Scratch card removed.", ["Scratch card archived"], []]);
});

it("a part links it again while the question waits: the answer “Remove” takes nothing away", async () => {
  const s = studio(), popup = await made(s);
  s.link(null);
  await s.select("b1");
  db.prepare("UPDATE leadgen_sections SET updated_at = created_at + 5 WHERE public_id = ?").run(popup.id);
  button(s.host, "Remove it").click();
  await settle();
  s.link(popup, "b2");
  await s.questions.answer(true);
  await settle();
  expect([popups(), rules().length]).toEqual([["Scratch card active"], 1]);
  expect(s.save()).toEqual([]);
});

it("a second pick asks the server: a pop-up archived in another window is made anew, a lost rule is given back", async () => {
  const s = studio(), popup = await made(s);
  db.prepare("DELETE FROM leadgen_dyn_quote_settings").run();
  expect((await s.pick("scratch"))!.id).toBe(popup.id);
  expect(rules()).toMatchObject([{ popup: popup.id, trigger: { kind: "manual" } }]);
  // Archived on the Sections page: its rule stays in the list.
  db.prepare("UPDATE leadgen_sections SET status = 'archived', updated_at = created_at + 5 WHERE public_id = ?").run(popup.id);
  const next = (await s.pick("scratch"))!;
  expect(next.id).not.toBe(popup.id);
  expect(rules()).toMatchObject([{ popup: next.id }]);
  expect(popups()).toEqual(["Scratch card archived", "Scratch card active"]);
  // The part still names the old one until the menu links the new one.
  expect(s.save()[0]).toContain("which was removed");
  s.link(next);
  expect(s.save()).toEqual([]);
});

it("a second pick of a pop-up archived elsewhere that this section still opens in its stored form: says what to do, makes no second one", async () => {
  const s = studio(), popup = await made(s);
  db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(s.state.content), screen);
  db.prepare("UPDATE leadgen_sections SET status = 'archived' WHERE public_id = ?").run(popup.id);
  expect(await s.pick("scratch")).toBeNull();
  expect([s.host.textContent, popups()]).toEqual(["Scratch card was archived. Activate it in Sections, then pick this again.", ["Scratch card archived"]]);
  db.prepare("UPDATE leadgen_sections SET status = 'active' WHERE public_id = ?").run(popup.id);
  expect((await s.pick("scratch"))!.id).toBe(popup.id);
});

it("a second pick without an answer links nothing and takes nothing away", async () => {
  const s = studio(), popup = await made(s);
  instead = path => path.includes("l7/settings") ? Promise.reject(new TypeError("Failed to fetch")) : null;
  expect(await s.pick("scratch")).toBeNull();
  expect(s.host.textContent).toBe("No answer from the server. Pick it again when you are back online.");
  instead = null;
  // Its rule is gone and cannot be given back: a pop-up that was there before the pick stays.
  db.prepare("DELETE FROM leadgen_dyn_quote_settings").run();
  instead = (path, method) => method === "PUT" ? Promise.resolve(new Response('{"error":"Sign in again."}', { status: 401 })) : null;
  expect(await s.pick("scratch")).toBeNull();
  expect([s.host.textContent, popups()]).toEqual(["Sign in again.", ["Scratch card active"]]);
  instead = null;
  expect((await s.pick("scratch"))!.id).toBe(popup.id);
});

it("Remove it, pressed while a save runs, waits: that save may store the link", async () => {
  const s = studio();
  await made(s);
  s.link(null);
  await s.select("b1");
  s.saving(true);
  button(s.host, "Remove it").click();
  await settle();
  expect([popups(), sent.filter(row => row.path.endsWith("/remove"))]).toEqual([["Scratch card active"], []]);
  s.saving(false);
  button(s.host, "Remove it").click();
  await settle();
  expect(popups()).toEqual(["Scratch card archived"]);
});

it("a late answer never writes over another part's line", async () => {
  const s = studio();
  await made(s);
  s.link(null);
  await s.select("b1");
  let go = () => {};
  instead = (path, _method, take) => path.endsWith("/remove") ? new Promise(resolve => { go = () => resolve(take()); }) : null;
  button(s.host, "Remove it").click();
  s.host.textContent = "";
  await s.select("b2");
  go();
  await settle();
  expect([s.host.textContent, popups()]).toEqual(["", ["Scratch card archived"]]);
});

it("removed without an answer, then refused for another reason: never linked again as if it were there", async () => {
  const s = studio(), popup = await made(s);
  s.link(null);
  await s.select("b1");
  let n = 0;
  instead = (path, _method, take) => !path.endsWith("/remove") ? null : n++ === 0 ? take().then(() => { throw new Error("lost"); })
    : Promise.resolve(new Response('{"error":"Sign in again."}', { status: 401 }));
  button(s.host, "Remove it").click();
  await settle();
  expect(popups()).toEqual(["Scratch card archived"]);
  expect(await s.pick("scratch"), "the server never said that it is still there").toBeNull();
  instead = null;
  expect((await s.pick("scratch"))!.id).not.toBe(popup.id);
});

it("“Which offer does it sell?” has a Cancel: nothing is made and every entry works again", async () => {
  offers(2);
  const s = studio(), asked = s.pick("checkout");
  await settle();
  expect(s.host.textContent).toContain("Which offer does it sell?");
  expect(button(s.host, "Cancel")).toBeTruthy();
  button(s.host, "Cancel").click();
  expect([await asked, s.host.textContent, popups()]).toEqual([null, "", []]);
  expect(await s.pick("scratch")).toBeTruthy();
});

it.each([
  ["another part is picked", (s: ReturnType<typeof studio>) => s.select("b2")],
  ["the panel is drawn again", (s: ReturnType<typeof studio>) => { s.host.isConnected = false; return s.select("b1", s.line()); }],
])("the question goes when %s, and the next pick works", async (_name, change) => {
  offers(2);
  const s = studio(), asked = s.pick("checkout");
  await settle();
  await change(s);
  expect([await Promise.race([asked, settle().then(() => "still waits")]), popups()]).toEqual([null, []]);
  await s.select("b2");
  expect(await s.pick("scratch", "b2", s.line())).toBeTruthy();
});

it("the offers arrive when another part is shown: its line asks nothing", async () => {
  offers(2);
  const s = studio();
  let go = () => {};
  instead = (path, _method, take) => path.endsWith("checkout-sources") ? new Promise(resolve => { go = () => resolve(take()); }) : null;
  const asked = s.pick("checkout");
  await settle();
  s.host.textContent = "";
  await s.select("b2");
  go();
  expect([await Promise.race([asked, settle().then(() => "still waits")]), s.host.textContent]).toEqual([null, ""]);
});

it("another entry picked while the question waits is made; one picked while a pop-up is made says to wait", async () => {
  offers(2);
  const s = studio(), asked = s.pick("checkout");
  await settle();
  const other = s.pick("scratch");
  expect(await Promise.race([asked, settle().then(() => "still waits")])).toBeNull();
  expect(await other).toMatchObject({ name: "Scratch card" });
  const first = s.pick("reward");
  expect(await s.pick("checkout")).toBeNull();
  expect(s.host.textContent).toBe("Another pop-up is being made. Try again in a moment.");
  expect(await first).toMatchObject({ name: "Reward sheet" });
});
