import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { fakeDocument, having, one, walk, type FakeNode } from "./helpers/dyn-look-s6-dom";
import { chooseElement, openParents } from "./helpers/part-style";

const tick = () => new Promise<void>(done => setTimeout(done, 0));

it.each(["success", "failure"])("releases the list before blur and ignores the superseded %s", async result => {
  const doc = fakeDocument(), root = doc.createElement("div");
  const field = Object.assign(doc.createElement("input"), { closest: () => true, matches: () => true });
  const page = Object.assign(doc, { activeElement: field as typeof field | null, querySelector: (s: string) => s.includes("[data-insp-root]") });
  const node = { type: "ButtonAnswerGroup", question_id: "choice" };
  const studio = { selected: () => node, state: () => ({ public_id: "section" }), waiting: () => [],
    draftSection: () => ({ content: { components: [node] } }), nameOf: () => "Choice", on() {} };
  let answer!: () => void;
  const next = new Promise<void>(done => { answer = done; });
  const fetch = async (_url: string, init: { body: string }) => {
    const { role } = JSON.parse(init.body);
    if (role === "answer_text") await next;
    else if (result === "failure") throw new Error("offline");
    return { ok: true, json: async () => ({ model: lookPanelRole(role), values: {}, grey: {} }) };
  };
  runInNewContext(differentHereModule.script, { window: { fetch, setTimeout, __LG_INSPECTOR__: {
    module(_name: string, impl: any) { impl.mount(root, studio); },
  } } });
  await tick();
  const list = one(root, "data-here-role"), status = one(root, "data-look-status");
  expect([list.disabled, status.textContent]).toEqual([false, ""]);
  expect(having(root, "data-look-key")).toHaveLength(0);
  list.value = "answer_text";
  list.fire("change");
  page.activeElement = null;
  field.fire("blur");
  await tick();
  // The old reply must neither paint nor unlock the newer request.
  expect(having(root, "data-look-key")).toHaveLength(0);
  expect([list.disabled, status.textContent]).toEqual([true, "Loading…"]);
  answer();
  await tick();
  expect(list.parentNode?.hidden).toBe(false);
  expect(having(root, "data-look-key", "text.size")).toHaveLength(1);
  expect([list.disabled, status.textContent]).toEqual([false, ""]);
});

const corners = "box.corners.all";
async function choice() {
  const doc = fakeDocument(), root = doc.createElement("div");
  // Leave merged rows in the test host, including the desktop switches shared by both roles.
  const row = () => one(root, "data-look-key", corners);
  const desktop = () => one(row(), "data-look-desktop");
  const home = {
    dataset: { inspEntry: "part-choice" }, partPrepared: true, contains: () => true,
    querySelectorAll(selector: string) {
      return selector.includes("[data-look-desktop][aria-pressed=true]") && desktop().getAttribute("aria-pressed") === "true"
        ? [{ dataset: { lookKey: corners } }] : [];
    },
    querySelector(selector: string) {
      if (!selector.includes('[data-look-key="' + corners + '"]')) return null;
      return selector.endsWith(" [data-look-desktop]") ? { click: () => desktop().fire("click") } : row();
    },
  };
  const create = doc.createElement;
  const page = Object.assign(doc, { activeElement: null as FakeNode | null, querySelector: () => home,
    createElement(tag: string) {
      const el = create(tag);
      return Object.assign(el, { matches: () => true, querySelectorAll: () => [], querySelector: () => null,
        remove() { el.parentNode?.removeChild(el); } });
    },
  });
  const node = { type: "ButtonAnswerGroup", question_id: "choice", props: { height: 0 } };
  const events: Record<string, () => void> = {};
  let waiting: unknown[] = [];
  const store = (list: unknown[]) => { waiting = list; };
  const studio = { selected: () => node, state: () => ({ public_id: "section" }), nameOf: () => "Choice",
    draftSection: () => ({ content: { components: [node] } }), on(name: string, fn: () => void) { events[name] = fn; },
    typing() {}, waiting: () => waiting, hold: store, settle: store };
  const reads: number[] = [], writes: unknown[] = [];
  const server = { read: async (_role: string) => {}, refuse: false };
  const fetch = async (_url: string, init: { body: string }) => {
    const { role, changes, draft } = JSON.parse(init.body);
    if (changes) {
      writes.push({ role, changes });
      if (server.refuse) return { ok: false, status: 400, json: async () => ({ refused: [{ key: corners, reason: "Too large" }] }) };
    } else {
      if (role === "answer_card") reads.push(draft.components[0].props.height);
      await server.read(role);
    }
    return { ok: true, json: async () => ({ model: lookPanelRole(role), values: {}, grey: {}, node }) };
  };
  runInNewContext(differentHereModule.script, { window: { fetch, setTimeout, __LG_INSPECTOR__: {
    module(_name: string, impl: any) { impl.mount(root, studio); },
  } } });
  await tick();
  const list = one(root, "data-here-role"), status = one(root, "data-look-status");
  const field = () => walk(row()).find(el => el.tagName === "INPUT")!;
  return { root, list, status, desktop, field, reads, writes, server, page,
    pick(role: string) { list.value = role; list.fire("change"); },
    edit(height: number) { node.props.height = height; events.change!(); },
    async blur() { const input = page.activeElement!; page.activeElement = null; input.fire("blur"); await tick(); },
  };
}

it.each(["success", "failure"])("keeps Answer text grey and loading over a card edit through plan %s", async result => {
  const p = await choice(), input = p.field();
  p.server.read = async () => { if (result === "failure") throw new Error("offline"); };
  p.pick("answer_text");
  p.page.activeElement = input;
  input.value = "2";
  input.fire("input");
  await tick();
  expect(p.field()).toBe(input);
  expect.soft([p.list.value, p.list.disabled, p.status.textContent]).toEqual(["answer_text", true, "Loading…"]);
  input.value = "20";
  input.fire("change");
  await p.blur();
  expect(p.writes).toEqual([{ role: "answer_card", changes: { [corners]: 20 } }]);
  expect(p.list.disabled).toBe(false);
  expect(p.list.parentNode?.hidden).toBe(result === "failure");
  if (result === "success") expect(having(p.root, "data-look-key", "text.size")).toHaveLength(1);
  expect(p.status.textContent).toBe(result === "failure" ? "Look unavailable" : "");
});

it("collects four changes into two reads while keeping the field and selection", async () => {
  const p = await choice(), input = p.field();
  p.reads.length = 0;
  p.page.activeElement = input;
  Object.assign(input, { value: "72", selectionStart: 0, selectionEnd: 1 });
  input.fire("input");
  for (const height of [1, 2, 3, 4]) {
    p.edit(height);
    await tick();
    expect([p.list.disabled, p.status.textContent]).toEqual([false, ""]);
    expect(p.field()).toBe(input);
    expect(p.page.activeElement).toBe(input);
    expect(input).toMatchObject({ value: "72", selectionStart: 0, selectionEnd: 1 });
  }
  await p.blur();
  expect(p.reads).toEqual([1, 4]);
  expect(p.field()).not.toBe(input);
});

it("does not carry a card's desktop switch into a repeated Answer text request", async () => {
  const p = await choice();
  p.desktop().fire("click");
  expect(p.desktop().getAttribute("aria-pressed")).toBe("true");
  p.pick("answer_text");
  p.page.activeElement = p.field();
  await tick();
  p.pick("answer_text");
  await tick();
  await p.blur();
  expect(having(p.root, "data-look-key", "text.size")).toHaveLength(1);
  expect(p.desktop().getAttribute("aria-pressed")).toBe("false");
});

it("restores a refusal at its field as soon as the same role's plan returns", async () => {
  const p = await choice(), input = p.field();
  p.server.refuse = true;
  input.value = "999";
  input.fire("change");
  await tick();
  const reason = "Corners needs a valid value.";
  expect(p.status.textContent).toBe(reason);
  const row = p.status.parentNode;
  p.page.activeElement = input;
  p.edit(1);
  expect(p.status.textContent).toBe("Loading…");
  await tick();
  expect([p.list.disabled, p.status.textContent]).toEqual([false, reason]);
  expect(p.status.parentNode).toBe(row);
  await p.blur();
  expect(p.status.textContent).toBe(reason);
});

it.each(["success", "failure"])("ignores a late %s after the newer choice has drawn", async result => {
  const p = await choice();
  let release!: () => void;
  p.server.read = async role => {
    if (role !== "answer_text") return;
    await new Promise<void>(done => { release = done; });
    if (result === "failure") throw new Error("offline");
  };
  p.pick("answer_text");
  p.pick("answer_picture");
  await tick();
  const current = p.field();
  release();
  await tick();
  expect(p.field()).toBe(current);
  expect([p.list.value, p.list.disabled, p.list.parentNode?.hidden, p.status.textContent]).toEqual(["answer_picture", false, false, ""]);
});

it("Choice keeps Which element usable after Tab, protects typing and reloads the saved height", async () => {
  const { startEditor } = await import("./helpers/dyn-look-p05-editor");
  const editor = await startEditor(), { page } = editor;
  try {
    const entry = "part-choice", part = editor.part(entry);
    delete part.look;
    delete part.layout;
    delete part.design_overrides;
    editor.setPart(entry, { ...part, props: {} });
    const style = page.locator('[data-insp-entry="part-choice"]:visible [data-insp-tab="Style"]');
    const list = style.locator("select[data-here-role]");
    const text = style.locator("[data-size-pixels]");
    const height = style.locator('[data-insp-control$="/minimum-answer-height"] input[type=number]');
    const width = style.locator('[data-insp-control$="/side-picture-width"] input[type=number]');
    async function open() {
      await editor.open(entry, 1280);
      if (!await style.isVisible()) await editor.tab("Style");
      await chooseElement(style, "answer_text");
      await text.waitFor({ state: "attached" });
      await openParents(height);
    }
    await open();
    for (const value of ["140", "162"]) {
      const typing = value === "162";
      let release!: () => void;
      const gate = new Promise<void>(done => { release = done; });
      await page.route("**/looks/plan", async route => { await gate; await route.fallback(); }, { times: 1 });
      try {
        await height.click();
        await page.keyboard.press("ControlOrMeta+a");
        await page.keyboard.type(value);
        const start = Date.now();
        await page.keyboard.press("Tab");
        expect(await width.evaluate((el: any) => el === el.ownerDocument.activeElement)).toBe(true);
        expect(await list.isDisabled()).toBe(true);
        const row = await text.elementHandle();
        if (typing) await page.keyboard.type("7");
        release();
        await page.waitForFunction(() => {
          const panel = (globalThis as any).document.activeElement.closest('[data-insp-entry="part-choice"]');
          return panel?.querySelector("[data-here-role]:enabled") && !panel.querySelector("[data-look-status]")?.textContent;
        }, undefined, { timeout: 5000 });
        expect(Date.now() - start).toBeLessThanOrEqual(5000);
        expect(await width.evaluate((el: any) => [el === el.ownerDocument.activeElement, el.value])).toEqual([true, typing ? "7" : ""]);
        expect(await row!.evaluate((el: any) => el.isConnected)).toBe(true);
        if (typing) {
          await page.keyboard.type("2");
          await style.locator("[data-here-role]:enabled").waitFor({ state: "attached" });
        }
      } finally { release(); }
      if (await list.isVisible()) await list.press("ArrowDown");
      else await chooseElement(style, "answer_picture");
      await text.waitFor({ state: "detached" });
      expect(await list.inputValue()).toBe("answer_picture");
      await chooseElement(style, "answer_text");
      await text.waitFor({ state: "attached" });
      expect(await height.inputValue()).toBe(value);
    }
    await editor.save();
    expect(editor.part(entry).props.dyn.choice_look).toMatchObject({ min_height: 162, picture_width: 72 });
    await open();
    expect(await height.inputValue()).toBe("162");
    expect(await width.inputValue()).toBe("72");
  } finally { await editor.stop(); }
}, 120_000);
