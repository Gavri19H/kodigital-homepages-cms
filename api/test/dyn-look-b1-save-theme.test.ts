// "Save as a new theme" takes the funnel's own looks and theme values along, and what
// only a funnel can hold is named. The proof is the page: put on its new theme, the funnel draws what it drew before.
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { themeToApplySnippet } from "../src/admin/leadgen/quotes-tabs/theme-preset-resolve";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { addSite, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

type Obj = Record<string, any>;
const SITE = "savetheme", THEMES = "/api/admin/leadgen/themes", MANAGER = "/admin/leadgen/themes?tab=this-funnel&funnel=" + FUNNEL;
const LIBRARY: Obj = { name: "Orchard", roles: { brand_primary: "#281C45", accent: "#dd5500", page_bg: "#ECEBEA", card: "#ffffff", text: "#111111", success: "#008800", error: "#990000" },
  typography: { headline_font: "Fraunces", body_font: "Work Sans", base_px: 18 }, controls: { field_height: "large", button_size: "s", corners: "pill" },
  looks: { headline: { "text.size": 31, "text.weight": 700 } } };
const LOOKS = { headline: { "text.size": 27 }, answer_card: { "place.gap": 21 } };
const OWN = { roles: { accent: "#c2410c" }, controls: { corners: "sharp" } };
let db: SqliteDb, bindings: Obj;

beforeEach(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  db = seed(); bindings = { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" };
  addSite(db, SITE, "Example", "home");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(SITE, SITE + ".example");
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(SITE);
});
afterEach(() => { db.close(); vi.unstubAllGlobals(); });

const request = (path: string, init?: RequestInit) => admin.request(path, init ?? {}, bindings);
const store = (theme: Obj | null) => db.prepare("UPDATE leadgen_funnels SET theme_json = ?, frame_config_json = ? WHERE public_id = ?")
  .run(theme && JSON.stringify(theme), JSON.stringify({ version: 1, template: "centered" }), FUNNEL);
const row = () => db.prepare("SELECT * FROM leadgen_funnels WHERE public_id = ?").get(FUNNEL);
const themes = async () => (await (await request(THEMES)).json() as { items: Obj[] }).items;
async function library(): Promise<string> {
  const reply = await request(THEMES, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(LIBRARY) });
  expect(reply.status, await reply.clone().text()).toBe(201);
  return (await reply.json() as Obj).item.id;
}
async function page(): Promise<string> {
  const reply = await leadgenPublicRouter.request("https://" + SITE + ".example/lg", { headers: { Cookie: "ko_sid=test" } }, bindings as never);
  expect(reply.status).toBe(200);
  return reply.text();
}
/** Presses the real button on the real page. Gives the new theme and what was asked. */
async function press(name = "New one"): Promise<{ made: Obj; asked: string }> {
  const had = (await themes()).map(theme => theme.id), doc = miniDocument(await (await request(MANAGER)).text());
  const location = { href: MANAGER, search: "?" + MANAGER.split("?")[1], hash: "" };
  const confirm = vi.fn((_message: string) => true);
  runInNewContext(THEME_MGR_SCRIPT, { document: doc, fetch: request, window: { location, prompt: () => name, confirm, setTimeout: vi.fn() } });
  doc.querySelector("[data-tm-save-funnel]")!.click();
  await vi.waitFor(() => expect(location.href).not.toBe(MANAGER));
  return { made: (await themes()).find(theme => !had.includes(theme.id))!, asked: confirm.mock.calls.map(call => call[0]).join("\n") };
}

it.each([["own looks", {}], ["own looks and own theme values", OWN]])(
  "a funnel on a saved theme with %s: its new theme draws the same page", async (_name, values) => {
    const id = await library();
    store({ theme_id: id, ...values, looks: LOOKS });
    const before = row(), drawn = await page();
    store({ theme_id: id });
    expect(await page(), "what is the funnel's own shows on the page").not.toBe(drawn);
    store({ theme_id: id, ...values, looks: LOOKS });
    const { made, asked } = await press();
    expect(row(), "the press leaves the funnel alone").toEqual(before);
    expect(asked, "nothing is left out, so nothing is asked").toBe("");
    expect(made.looks).toEqual({ headline: { "text.size": 27, "text.weight": 700 }, answer_card: { "place.gap": 21 } });
    store({ theme_id: made.id });
    expect((await page()).replaceAll(made.id, id)).toBe(drawn);
  });

it("a funnel without a saved theme takes its looks along too", async () => {
  store({ looks: LOOKS });
  expect((await press()).made.looks).toEqual(LOOKS);
});

it("a look only a funnel can hold is named and left out; the rest goes along", async () => {
  const id = await library();
  store({ theme_id: id, looks: { ...LOOKS, headline: { "text.size": 27, "text.unheard_of": 1 } } });
  const { made, asked } = await press();
  expect(asked).toContain("text.unheard_of");
  expect(made.looks.headline).toEqual({ "text.size": 27, "text.weight": 700 });
});

/** What an Apply button does: asks for the theme_json of the other saved theme, answers with `press`, stores it. */
async function apply(themeId: string, press: string | null, chosen?: Obj): Promise<string> {
  const doc = miniDocument("<body></body>");
  const run = runInNewContext(`(function () {${themeToApplySnippet()}; return themeToApply; }())`, { document: doc, fetch: request, Promise, Object, Error });
  const answer = run(`/api/admin/leadgen/funnels/${FUNNEL}/theme`, themeId, chosen) as Promise<Obj | null>;
  const question = () => doc.querySelector("[data-lg-own-values]");
  let said = "";
  await Promise.race([answer, vi.waitFor(() => expect(question()).not.toBeNull())]);
  if (question()) {
    said = question()!.querySelector("p")!.textContent;
    if (press === null) question()!.fire("cancel");
    else question()!.querySelectorAll("button").find(button => button.textContent === press)!.click();
    expect(question(), "the question closes").toBeNull();
  }
  const theme = await answer;
  if (theme) {
    const reply = await request(`/api/admin/leadgen/funnels/${FUNNEL}/theme`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme_json: theme }) });
    expect(reply.status, await reply.clone().text()).toBe(200);
  }
  return said;
}

it.each([["Keep them", OWN], ["Take the theme as it is", {}], [null, null]])("Apply on a funnel with own theme values, answer %s: no value goes unasked", async (press, kept) => {
  const [first, second] = [await library(), await library()];
  store({ theme_id: first, ...OWN, looks: LOOKS });
  const before = row();
  expect(await apply(second, press)).toContain("Accent (#c2410c), Corners (Sharp)");
  if (kept === null) expect(row(), "closed: nothing changes").toEqual(before);
  else expect(JSON.parse((row() as Obj).theme_json)).toEqual({ theme_id: second, ...kept, looks: LOOKS });
});

it("Apply asks nothing where nothing is lost: no own theme value, or the same theme again", async () => {
  const [first, second] = [await library(), await library()];
  store({ theme_id: first, ...OWN });
  expect(await apply(first, null)).toBe("");
  expect(JSON.parse((row() as Obj).theme_json)).toEqual({ theme_id: first, ...OWN });
  store({ theme_id: first, looks: LOOKS });
  expect(await apply(second, null)).toBe("");
  expect(JSON.parse((row() as Obj).theme_json)).toEqual({ theme_id: second, looks: LOOKS });
});

it.each([["Replace it", true], ["Cancel", false], [null, false]])("Apply on a funnel with a whole theme of its own, answer %s: it is not replaced unasked", async (press, replaced) => {
  const id = await library();
  store({ version: 1, palette: { accent: "success" }, looks: LOOKS });
  const before = row();
  expect(await apply(id, press)).toContain("a theme of its own that is not in the library");
  if (replaced) expect(JSON.parse((row() as Obj).theme_json)).toEqual({ theme_id: id, looks: LOOKS });
  else expect(row()).toEqual(before);
});

it.each([["Remove them", true], ["Cancel", false], [null, false]])("Base design on a funnel with own values beside its theme, answer %s: they are named first", async (press, taken) => {
  store({ theme_id: await library(), ...OWN, looks: LOOKS });
  const before = row();
  expect(await apply("", press, {})).toContain("Accent (#c2410c), Corners (Sharp). Without a saved theme they are removed.");
  if (taken) expect(JSON.parse((row() as Obj).theme_json)).toEqual({ looks: LOOKS });
  else expect(row()).toEqual(before);
});

it("a name the library already has: a theme of its own under that name, the first one stays as it was", async () => {
  const id = await library(), first = (await themes())[0];
  store({ theme_id: id, looks: LOOKS });
  const { made } = await press(LIBRARY.name);
  expect(made).toMatchObject({ name: LIBRARY.name, looks: { answer_card: LOOKS.answer_card } });
  expect(made.id).not.toBe(id);
  expect((await themes()).find(theme => theme.id === id)).toEqual(first);
});

it("a save the server refuses leaves no half theme, leaves the funnel alone and says so", async () => {
  store({ theme_id: await library(), ...OWN, looks: LOOKS });
  const before = row(), had = await themes(), doc = miniDocument(await (await request(MANAGER)).text());
  const location = { href: MANAGER, search: "?" + MANAGER.split("?")[1], hash: "" }, kv = bindings.CACHE;
  const full = (path: string, init?: RequestInit) => admin.request(path, init ?? {}, { ...bindings, CACHE: { ...kv, get: kv.get.bind(kv), put: () => Promise.reject(new Error("full")) } });
  const button = doc.querySelector("[data-tm-save-funnel]")!;
  runInNewContext(THEME_MGR_SCRIPT, { document: doc, fetch: full, window: { location, prompt: () => "New one", confirm: () => true, setTimeout: vi.fn() } });
  button.click();
  await vi.waitFor(() => expect(button.disabled).toBe(false));
  expect(location.href, "no new theme is opened").toBe(MANAGER);
  expect(await themes()).toEqual(had);
  expect(row()).toEqual(before);
});

it("a server that fails while a theme is saved: one plain sentence, and the next press offers the typed name again (B059)", async () => {
  store({ theme_id: await library(), ...OWN, looks: LOOKS });
  const doc = miniDocument(await (await request(MANAGER)).text()), offered: string[] = [];
  const location = { href: MANAGER, search: "?" + MANAGER.split("?")[1], hash: "" };
  const broken = (path: string, init?: RequestInit) => init?.method === "POST" ? Promise.resolve(new Response("<html>502</html>", { status: 502 })) : request(path, init);
  const button = doc.querySelector("[data-tm-save-funnel]")!;
  const prompt = (_: string, name: string) => { offered.push(name); return "Typed name"; };
  runInNewContext(THEME_MGR_SCRIPT, { document: doc, fetch: broken, window: { location, prompt, confirm: () => true, setTimeout: vi.fn() } });
  for (let i = 0; i < 2; i++) { button.click(); await vi.waitFor(() => { expect(offered).toHaveLength(i + 1); expect(button.disabled).toBe(false); }); }
  expect(offered[1]).toBe("Typed name");
  const text = doc.querySelectorAll("*").map(el => String(el.textContent)).join(" ");
  expect(text).toContain("The theme wasn\u2019t saved. Try again.");
  expect(text).not.toMatch(/Unexpected token/);
});

it.each([
  ["Base design, own values removed", (id: string): Obj => ({ theme_id: id, ...OWN, looks: LOOKS }), "", "Remove them", {}],
  ["a whole theme of its own replaced", (): Obj => ({ version: 1, palette: { accent: "success" }, looks: LOOKS }), "other", "Replace it", undefined],
])("Undo after Apply, %s: the funnel has everything back; after somebody else's change nothing is undone", async (_name, stored, to, answer, chosen) => {
  const [first, other, third] = [await library(), await library(), await library()], url = `/api/admin/leadgen/funnels/${FUNNEL}/theme`;
  const put = (theme: Obj) => request(url, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ theme_json: theme }) });
  for (const changed of [false, true]) {
    store(stored(first));
    const before = JSON.parse((row() as Obj).theme_json), doc = miniDocument("<body><p></p></body>"), place = doc.querySelector("p")!, done = vi.fn();
    const code = runInNewContext(`(function () {${themeToApplySnippet()}; return { ask: themeToApply, step: function () { return themeStep; }, offer: offerUndo }; }())`,
      { document: doc, fetch: request, Promise, Object, Error, JSON });
    const asked = code.ask(url, to && other, chosen) as Promise<Obj>;
    await vi.waitFor(() => expect(doc.querySelector("[data-lg-own-values]")).not.toBeNull());
    doc.querySelector("[data-lg-own-values]")!.querySelectorAll("button").find(button => button.textContent === answer)!.click();
    expect((await put(await asked)).status).toBe(200);
    expect(JSON.parse((row() as Obj).theme_json)).not.toEqual(before);
    code.offer(place, code.step(), done);
    await new Promise(resolve => setTimeout(resolve, 50)); // the button has read what is stored now
    if (changed) expect((await put({ theme_id: third })).status).toBe(200);
    const now = row();
    place.querySelector("[data-lg-theme-undo]")!.click();
    if (changed) {
      await vi.waitFor(() => expect(place.textContent).toBe("The theme was changed since then. Nothing was undone."));
      expect(row()).toEqual(now);
    } else {
      await vi.waitFor(() => expect(done).toHaveBeenCalledOnce());
      expect(JSON.parse((row() as Obj).theme_json)).toEqual(before);
    }
  }
});
