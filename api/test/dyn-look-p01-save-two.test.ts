// P01-SAVE-TWO. A second Save must keep the first one's accepted changes.
// Run the served scripts over mini-dom and let the admin routes do every read, merge and write.
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { screenHostScript } from "../src/admin/leadgen/inspector/screen-host";
import { themeScreenClientScript } from "../src/admin/leadgen/inspector/spec/screens-theme";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { useDocument } from "./helpers/dyn-look-b3";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { ctxCapture, makeKvStub, settle as settleTasks } from "./helpers/leadgen-analytics-harness";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { env } from "./helpers/x06-a2-sqlite";

const corners = "box.corners.all", border = "box.border.width";
const kept = { answer_card: { "box.shadow.step": "lg" }, body_text: { "text.size": 17 } };
const theme = {
  id: "sample", name: "Sample", looks: kept,
  roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
  typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
  controls: { field_height: "large", button_size: "l", corners: "rounded" },
};
const cases = ["two", "three", "same twice", "first refused", "partly refused", "lost before", "lost after", "second refused"] as const;
type Case = typeof cases[number] | "old radius" | "reply only";
type Scope = "theme" | "funnel" | "part";
type Looks = Record<string, Record<string, string | number>>;

async function fixture(scope: Scope, scenario: Case) {
  const db = seed();
  onTestFinished(() => db.close());
  const { kv, store } = makeKvStub();
  const bindings = { ...env(db), CACHE: kv };
  const funnel = { theme_id: theme.id, engine: "dyn", looks: kept };
  const initial = scenario === "old radius" ? { ...funnel, button_defaults: { radius_px: 4, padding_px: 9 } } : funnel;
  db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify(initial), FUNNEL);
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme }));
  const content = () => JSON.parse((db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?")
    .get(SEC.a) as { content_json: string }).content_json);
  const original = content();
  if (scope === "part") {
    original.components.push({ id: "third", question_id: "third", type: "QuestionHeadline", props: { text: "Third" } });
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify(original), SEC.a);
  }

  // Pause just before committing, after the route has built its new record. Release in arrival order.
  // An editor which already waits never has to issue a second request to unblock the first.
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let active = 0, waiting = 0;
  async function hold() {
    waiting++;
    await gate;
    waiting--;
  }
  const pauseCommit = scenario !== "reply only" && scenario !== "old radius";
  if (pauseCommit && scope === "theme") {
    const put = kv.put.bind(kv);
    kv.put = async (key, value, options) => {
      if (key === LEADGEN_THEMES_KV_KEY) await hold();
      return put(key, value, options);
    };
  }
  if (pauseCommit && scope === "funnel") {
    const prepare = bindings.DB.prepare.bind(bindings.DB);
    bindings.DB.prepare = sql => {
      const stmt = prepare(sql);
      if (/UPDATE leadgen_funnels SET theme_json/i.test(sql)) {
        const run = stmt.run.bind(stmt);
        stmt.run = async () => { await hold(); return run(); };
      }
      return stmt;
    };
  }
  const writes: Record<string, unknown>[] = [];
  const plans: Record<string, unknown>[] = [];
  async function request(url: string, init: RequestInit) {
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const plan = url.endsWith("/looks/plan") && body?.changes;
    if (plan) plans.push(body.changes);
    const write = init.method === "PATCH" || init.method === "PUT";
    const first = write && writes.length === 0;
    if (write) writes.push(body);
    if (first && scenario === "lost before") { await hold(); throw new Error("Connection lost."); }
    // Compare two plans built on the same snapshot but sent to the server one after another.
    if (first && ((scope === "part" && scenario !== "lost after") || scenario === "old radius")) await hold();
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const response = await admin.request(url, init, bindings, ctx);
    await settleTasks(promises);
    if (plan && scenario === "first refused" && plans.length === 1) await hold();
    if (first && scenario === "reply only") await hold();
    if (first && scenario === "lost after" && response.ok) {
      if (scope === "part") await hold();
      throw new Error("Connection lost.");
    }
    return response;
  }
  function fetch(url: string, init: RequestInit = {}) {
    active++;
    return request(url, init).finally(() => { active--; });
  }
  async function settle() {
    // Drain continuations and reads while allowing any number of held writes (including zero).
    do { await new Promise(resolve => setTimeout(resolve, 0)); } while (active > waiting);
  }
  async function finish() {
    release();
    await settle();
    expect(active).toBe(0);
  }
  function check(looks: Looks, fields = {}, section = original) {
    const saved = JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!);
    const own = JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE public_id = ?")
      .get(FUNNEL) as { theme_json: string }).theme_json);
    const trace = "requests: " + JSON.stringify(writes);
    expect(saved, trace).toEqual({ sample: scope === "theme" ? { ...theme, looks, ...fields } : theme });
    expect(own, trace).toEqual(scope === "funnel" ? { ...funnel, looks, ...fields } : funnel);
    expect(content()).toEqual(section);
  }
  return { fetch, settle, finish, check, plans, writes, bindings, original, held: () => waiting };
}

function change(input: MiniNode, value: number) {
  input.value = String(value);
  input.fire("input");
  input.fire("change");
  input.fire("blur");
}

function controls(root: MiniNode) {
  const save = root.querySelector("[data-look-save]")!;
  const status = () => root.querySelector("[data-look-status]")!.textContent;
  const field = (key: string) => root.querySelector(`[data-look-key="${key}"]`)!.querySelector("input")!;
  function edit(key: string, value: number) { change(field(key), value); }
  function press() {
    expect(save.disabled).toBe(false);
    save.click();
    expect(save.disabled).toBe(true);
    expect(status()).toBe("Saving…");
  }
  function verify(key: string, value: number, saved = true) {
    expect.soft(status().startsWith("Saved."), status()).toBe(saved);
    expect.soft(save.disabled).toBe(saved);
    expect.soft(field(key).value, key).toBe(String(value));
  }
  return { edit, press, verify, save, status };
}

type Fixture = Awaited<ReturnType<typeof fixture>>;
async function panel(p: Fixture, scope: Scope, withForm = false) {
  let source = lookPanelScript();
  let markup = '<div data-insp-entry="part-defaults"><div data-insp-tab="Answers"></div></div>';
  if (withForm) {
    const response = await admin.request("/admin/leadgen/themes?theme=sample", {}, p.bindings, ctxCapture().ctx);
    expect(response.status).toBe(200);
    const html = await response.text();
    const start = html.indexOf(themeScreenClientScript("theme")), last = screenHostScript(false);
    const end = html.indexOf(last, start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    source = html.slice(start, end + last.length);
    markup = html.replace(/<script\b(?![^>]*application\/json)[^>]*>[\s\S]*?<\/script>/gi, "");
  }
  const document = miniDocument(markup);
  useDocument(document);
  const location = { search: "", hash: "", pathname: "/admin/leadgen/themes" };
  const inspector = { populate(_entry: string, _record: unknown) {}, funnelContext: async () => ({ public_id: FUNNEL }) };
  const window: Record<string, unknown> = { innerWidth: 1280, location, addEventListener() {}, setTimeout, clearTimeout, fetch: p.fetch,
    ...(withForm ? {} : { __LG_INSPECTOR__: inspector, ...(scope === "theme" && { __LG_THEME_FUNNELS__: [] }) }) };
  runInNewContext(source, { document, window, fetch: p.fetch, location, URLSearchParams, Event, FormData, console, setTimeout, clearTimeout });
  await p.settle();
  if (withForm) (window.__LG_INSPECTOR__ as { screens: { open(id: string): void } }).screens.open("part-defaults");
  else inspector.populate("part-defaults", theme);
  await p.settle();
  async function open(role: string) {
    const root = document.querySelector(`[data-look-kind="${role}"]`)!;
    root.querySelector("[data-look-kind-toggle]")!.click();
    await p.settle();
    return controls(root);
  }
  return { document, open };
}

describe.each(["theme", "funnel"] as const)("%s look list", scope => {
  it.each([...cases, "reply only"] as const)("%s", async scenario => {
    const p = await fixture(scope, scenario);
    const { open } = await panel(p, scope);
    const card = await open("answer_card");
    const refused = scenario === "first refused", partial = scenario === "partly refused";
    const lost = scenario === "lost before" || scenario === "lost after";
    const secondRefused = scenario === "second refused";
    if (!refused) card.edit(corners, 8);
    if (refused || partial) card.edit(border, 99);
    card.press();
    await p.settle();
    expect(p.held()).toBe(1);
    if (scenario === "same twice") {
      card.edit(corners, 12);
      expect(card.save.disabled).toBe(true);
      card.save.click();
      await p.finish();
      expect(p.plans).toHaveLength(1);
      card.verify(corners, 12, false);
      p.check({ ...kept, answer_card: { ...kept.answer_card, [corners]: 8 } });
      card.press();
      await p.settle();
      card.verify(corners, 12);
      p.check({ ...kept, answer_card: { ...kept.answer_card, [corners]: 12 } });
      return;
    }

    const button = await open("button");
    const key = secondRefused ? border : corners, value = secondRefused ? 99 : 12;
    button.edit(key, value);
    button.press();
    await p.settle();
    const third = scenario === "three" ? await open("headline") : undefined;
    if (third) { third.edit(corners, 16); third.press(); await p.settle(); }
    await p.finish();

    card.verify(refused || partial ? border : corners, refused || partial ? 99 : 8, !refused && !partial && !lost);
    if (partial) expect(card.status()).toMatch(/^Not saved:/);
    if (lost) expect(card.status()).toBe("Connection lost.");
    button.verify(key, value, !secondRefused);
    third?.verify(corners, 16);
    const expected: Looks = { ...kept };
    if (!refused && scenario !== "lost before") expected.answer_card = { ...kept.answer_card, [corners]: 8 };
    if (!secondRefused) expected.button = { [corners]: 12 };
    if (third) expected.headline = { [corners]: 16 };
    p.check(expected);
  });
});

it("quote editor removes an older button radius without overwriting a Card saved from the same starting record", async () => {
  const p = await fixture("funnel", "old radius");
  const { open } = await panel(p, "funnel");
  const button = await open("button");
  button.edit(corners, 12);
  button.press();
  await p.settle();
  expect(p.held()).toBe(1);
  const card = await open("answer_card");
  card.edit(corners, 8);
  card.press();
  await p.settle();
  await p.finish();
  card.verify(corners, 8);
  button.verify(corners, 12);
  p.check({ ...kept, answer_card: { ...kept.answer_card, [corners]: 8 }, button: { [corners]: 12 } },
    { button_defaults: { padding_px: 9 } });
});

it.each(["panel", "form"])("Themes page header Save and Card Save, %s first", async first => {
  const p = await fixture("theme", "two");
  const { open, document } = await panel(p, "theme", true);
  const card = await open("answer_card");
  card.edit(corners, 8);
  const padding = document.querySelector('[data-insp-control="part-defaults/buttons/exact-sizes/padding"] input')!;
  change(padding, 19);
  const save = document.querySelector("[data-insp-host-save]")!;
  expect(save.disabled).toBe(false);
  if (first === "form") save.click(); else card.press();
  await p.settle();
  expect(p.held()).toBe(1);
  if (first === "form") card.press(); else save.click();
  await p.settle();
  await p.finish();
  card.verify(corners, 8);
  expect(document.querySelector("[data-insp-host-status]")!.textContent).toBe("Saved.");
  expect(save.disabled).toBe(true);
  expect(padding.value).toBe("19");
  p.check({ ...kept, answer_card: { ...kept.answer_card, [corners]: 8 } }, { button_defaults: { padding_px: 19 } });
});

// The role picker is locked during Save. Studio can still select another part in the same section.
it.each(cases)("Different here: %s", async scenario => {
  const p = await fixture("part", scenario);
  const document = miniDocument("<div></div>");
  useDocument(document);
  const root = document.querySelector("div")!;
  let index = 0;
  let select!: () => void;
  const studio = {
    selected: () => p.original.components[index],
    state: () => ({ public_id: SEC.a, content: p.original }),
    on(event: string, fn: () => void) { if (event === "select") select = fn; },
  };
  const host = { funnelContext: async () => ({ public_id: FUNNEL }),
    module(_key: string, impl: { mount(root: MiniNode, studio: unknown): void }) { impl.mount(root, studio); } };
  runInNewContext(differentHereModule.script, { window: { fetch: p.fetch, __LG_INSPECTOR__: host }, console, setTimeout });
  await p.settle();
  async function switchPart(next: number) {
    index = next;
    select();
    await p.settle();
    return controls(root);
  }
  const first = controls(root);
  const refused = scenario === "first refused", partial = scenario === "partly refused";
  if (!refused) first.edit(corners, 8);
  if (refused || partial) first.edit(border, 99);
  first.press();
  await p.settle();
  expect(p.held()).toBe(1);
  expect(root.querySelector("[data-here-role]")!.disabled).toBe(true);
  expect(root.querySelector("fieldset")!.disabled).toBe(true);
  const expected = structuredClone(p.original);
  function saved(i: number, value: number) { expected.components[i].look = { headline: { [corners]: value } }; }
  if (!refused && scenario !== "lost before") saved(0, 8);
  if (scenario === "same twice") {
    first.save.click();
    await p.finish();
    expect(p.plans).toHaveLength(1);
    first.verify(corners, 8);
    p.check(kept, {}, expected);
    first.edit(corners, 12);
    first.press();
    await p.settle();
    saved(0, 12);
    first.verify(corners, 12);
  } else {
    const second = await switchPart(1);
    const bad = scenario === "second refused";
    second.edit(bad ? border : corners, bad ? 99 : 12);
    second.press();
    await p.settle();
    if (!bad) saved(1, 12);
    if (scenario === "three") {
      const third = await switchPart(2);
      third.edit(corners, 16);
      third.press();
      await p.settle();
      saved(2, 16);
      await p.finish();
      third.verify(corners, 16);
    } else {
      await p.finish();
      second.verify(bad ? border : corners, bad ? 99 : 12, !bad);
    }
    if (refused || partial || scenario === "lost before" || scenario === "lost after") {
      const again = await switchPart(0);
      again.verify(refused || partial ? border : corners, refused || partial ? 99 : 8, false);
    }
  }
  p.check(kept, {}, expected);
});
