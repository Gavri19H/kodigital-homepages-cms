import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { fakeDocument, having, one } from "./helpers/dyn-look-s6-dom";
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
