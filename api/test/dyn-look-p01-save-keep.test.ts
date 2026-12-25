// §27. Run the served client on the panel stand-in, with the real plan, PATCH and theme store.
// Width is the page's innerWidth. Layout and native click delivery need the browser drive.
import { runInNewContext } from "node:vm";
import { describe, expect, it, onTestFinished } from "vitest";
import admin from "../src/admin/router";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { differentHereModule } from "../src/admin/leadgen/looks-copy/studio";
import { getThemeRecord, LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { FUNNEL, SEC, seed } from "./helpers/dyn-look-s6-apply";
import { markNewerEngine } from "./helpers/dyn-look-engine-marker";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { MiniNode, miniDocument } from "./helpers/mini-dom";
import { createDb, env } from "./helpers/x06-a2-sqlite";

const border = "box.border.width", corners = "box.corners.all", fill = "box.fill.colour";
const step = "box.shadow.step", x = "box.shadow.x", y = "box.shadow.y", blur = "box.shadow.blur";
const spread = "box.shadow.spread", colour = "box.shadow.colour";
const large = { [x]: 0, [y]: 8, [blur]: 24, [spread]: 0, [colour]: "#1B3A5C14" };
const tick = (ms = 0) => new Promise<void>(resolve => setTimeout(resolve, ms));
type Changes = Record<string, string | number | null>;

async function panel(innerWidth: number, delay: "plan" | "write" | "network" | "stale" | "lost" | "reload" | "none" = "plan", here = false) {
  const db = here ? seed() : createDb();
  onTestFinished(() => db.close());
  if (here) await markNewerEngine(db, FUNNEL);
  const { kv, store } = makeKvStub();
  const bindings = { ...env(db), CACHE: kv };
  const theme = {
    id: "sample", name: "Sample", looks: { answer_card: { [step]: "lg" } },
    roles: { brand_primary: "#0F1F3D", accent: "#369FFF", page_bg: "#EDF4FB", card: "#FFFFFF", text: "#0F1F3D", success: "#4ADE80", error: "#E8604A" },
    typography: { headline_font: "Poppins", body_font: "Poppins", base_px: 16 },
    controls: { field_height: "large", button_size: "l", corners: "rounded" },
  };
  store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify({ sample: theme }));
  const stored = async () => (await getThemeRecord(kv, theme.id))?.looks;
  const plans: Changes[] = [], writes: unknown[] = [], calls: Promise<Response>[] = [];
  async function request(url: string, init: RequestInit) {
    const body = JSON.parse(String(init.body));
    if (body.changes) {
      plans.push(body.changes);
      if (delay === "plan" && plans.length === 1) await tick(700);
    } else if (init.method === "PATCH") {
      writes.push(body);
      if (delay === "write" && writes.length === 1) await tick(700);
      if (writes.length === 1 && (delay === "network" || delay === "stale")) {
        await tick(700);
        if (delay === "network") throw new Error("Connection lost.");
        return Response.json({ error: "The theme changed." }, { status: 412 });
      }
      if (writes.length === 1 && delay === "lost") {
        await admin.request(url, init, bindings);
        throw new Error("Connection lost.");
      }
    } else if (delay === "reload" && writes.length === 1) await tick(700);
    return admin.request(url, init, bindings);
  }
  function fetch(url: string, init: RequestInit) {
    const call = request(url, init);
    calls.push(call);
    return call;
  }
  async function settle() {
    do {
      await Promise.allSettled(calls.splice(0));
      await tick();
    } while (calls.length);
  }

  const document = Object.assign(miniDocument('<div data-insp-entry="part-defaults"><div data-insp-tab="Answers"></div></div>'),
    { activeElement: null as MiniNode | null });
  Object.assign(document, { removeEventListener: document.root.removeEventListener.bind(document.root) });
  class Element extends MiniNode {
    insertBefore(node: MiniNode, before: MiniNode) {
      node.parentNode?.removeChild(node);
      this.childNodes.splice(this.childNodes.indexOf(before), 0, node);
      node.parentNode = this;
    }
    contains(node: MiniNode) { return node === this || this.all().includes(node); }
    override focus() { document.activeElement = this; }
    override removeChild(node: MiniNode) {
      if (document.activeElement && (node === document.activeElement || node.all().includes(document.activeElement))) document.activeElement = null;
      return super.removeChild(node);
    }
  }
  document.createElement = tag => new Element(tag, 1, document);
  const answers = document.querySelector("[data-insp-tab]")!;
  Object.assign(answers, { insertBefore: Element.prototype.insertBefore });
  const inspector = { populate(_entry: string, _record: unknown) {} };
  const window = { innerWidth, __LG_INSPECTOR__: inspector, __LG_THEME_FUNNELS__: [] };
  async function open(role: string) {
    const kind = document.querySelector(`[data-look-kind="${role}"]`)!;
    kind.querySelector("[data-look-kind-toggle]")!.click();
    await settle();
    return controls(kind);
  }
  function controls(kind: MiniNode) {
    const row = (key: string) => kind.querySelector(`[data-look-key="${key}"]`)!;
    const field = (key: string) => row(key).querySelector("input")!;
    function type(key: string, text: string) {
      const input = field(key);
      input.focus();
      input.value = text;
      input.fire("input");
      return input;
    }
    function leave(input: MiniNode) {
      input.fire("change");
      document.activeElement = null;
      input.fire("blur");
    }
    function edit(key: string, value: number | string) { leave(type(key, String(value))); }
    const save = kind.querySelector("[data-look-save]")!;
    const status = () => kind.querySelector("[data-look-status]")!.textContent;
    return { kind, row, field, type, leave, edit, save, status };
  }
  async function reload() {
    answers.textContent = "";
    if (here) {
      const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(SEC.a) as { content_json: string };
      const content = JSON.parse(row.content_json);
      const studio = { selected: () => content.components[1], state: () => ({ public_id: SEC.a, content }), on() {} };
      const root = document.createElement("div");
      answers.appendChild(root);
      const host = { funnelContext: async () => ({ public_id: FUNNEL }),
        module(_name: string, impl: { mount(root: MiniNode, studio: unknown): void }) { impl.mount(root, studio); } };
      runInNewContext(differentHereModule.script, { window: { innerWidth, fetch, __LG_INSPECTOR__: host }, console, setTimeout });
      await tick();
      await settle();
      root.querySelector('[data-look-tab-toggle="text"]')!.click();
      return controls(root);
    }
    runInNewContext(lookPanelScript(), { document, window, fetch, console, setTimeout });
    inspector.populate("part-defaults", theme);
    await settle();
    return open("answer_card");
  }
  // Another window's save of one setting of the same theme.
  async function elsewhere(key: string, value: number) {
    const now = JSON.parse(store.get(LEADGEN_THEMES_KV_KEY)!);
    now.sample.looks.answer_card[key] = value;
    store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify(now));
  }
  return { ...await reload(), document, plans, writes, stored, settle, reload, open, elsewhere };
}

describe.each([390, 1280])("Themes at %i", width => {
  describe.each(["accepted", "partly refused"])("%s", outcome => {
    it.each(["another number", "same number", "colour", "Reset", "shadow"])("keeps %s through Save and reload", async action => {
      const partial = outcome === "partly refused";
      const p = await panel(width, partial ? "write" : "plan");
      p.edit(corners, 8);
      p.edit(border, partial ? 99 : 2);
      p.save.click();
      if (partial) await expect.poll(() => p.writes.length).toBe(1);
      const later: Changes = {};
      if (action === "colour") {
        const pick = p.row(fill).querySelector("select")!;
        pick.value = "accent";
        pick.fire("change");
        later[fill] = "accent";
      } else if (action === "Reset") {
        p.row(corners).querySelector("[data-look-reset]")!.click();
        later[corners] = null;
      } else if (action === "shadow") {
        p.edit(blur, 40);
        later[blur] = 40;
      } else if (action === "same number") {
        p.edit(border, 3);
        later[border] = 3;
      } else {
        p.edit("box.pad.top", 12);
        later["box.pad.top"] = 12;
      }
      await p.settle();
      expect(p.plans).toEqual([{ [corners]: 8, [border]: partial ? 99 : 2 }]);
      expect(p.writes).toHaveLength(1);
      expect(p.save.disabled).toBe(false);
      expect(p.status()).not.toBe("Saved.");
      if (partial) expect(p.status()).toMatch(/^Not saved:/);
      function check(card: Awaited<ReturnType<typeof p.reload>>) {
        for (const [key, value] of Object.entries(later)) {
          if (key === step) continue;
          const control = key === fill ? card.row(key).querySelector("select")! : card.field(key);
          expect(control.value, key).toBe(String(value ?? ""));
          expect(card.row(key).querySelector("[data-look-reset]")!.hidden, key).toBe(value === null);
        }
      }
      check(p);
      const retry = partial && action !== "same number";
      p.save.click();
      await p.settle();
      expect(p.plans[1]).toEqual({ ...(retry && { [border]: 99 }), ...later });
      if (retry) {
        expect(p.field(border).value).toBe("99");
        p.edit(border, 3);
        p.save.click();
        await p.settle();
        expect(p.plans[2]).toEqual({ [border]: 3 });
      }
      expect(p.status()).toBe("Saved.");
      expect(p.save.disabled).toBe(true);
      const final: Changes = { [step]: "lg", [corners]: 8, [border]: partial ? 3 : 2, ...later };
      for (const key of Object.keys(final)) if (final[key] === null) delete final[key];
      expect(await p.stored()).toEqual({ answer_card: final });
      check(await p.reload());
    });
  });

  it("keeps the focused text through the read after PATCH, then accepts the next digit", async () => {
    const p = await panel(width, "reload");
    p.edit(border, 2);
    p.save.click();
    await expect.poll(() => p.writes.length).toBe(1);
    p.type(corners, "1");
    await p.settle();
    expect(p.document.activeElement === p.field(corners)).toBe(true);
    expect(p.field(corners).value).toBe("1");
    expect(p.save.disabled).toBe(false);
    expect(p.status()).not.toBe("Saved.");
    const input = p.field(corners);
    input.value += "2";
    input.fire("input");
    p.leave(input);
    p.save.click();
    await p.settle();
    expect(p.plans[1]).toEqual({ [corners]: 12 });
    expect((await p.reload()).field(corners).value).toBe("12");
  });
});

it.each(["network", "stale"] as const)("keeps sent and newer edits on %s failure and blocks a concurrent Save", async failure => {
  const p = await panel(390, failure);
  p.edit(corners, 8);
  p.edit(border, 2);
  p.save.click();
  p.edit(border, 3);
  p.edit("box.pad.top", 12);
  const disabled = p.save.disabled;
  p.save.fire("click");
  await p.settle();
  expect(p.plans).toHaveLength(1);
  expect(disabled).toBe(true);
  expect(p.status()).toBe(failure === "network" ? "Connection lost." : "The theme changed.");
  expect(p.save.disabled).toBe(false);
  p.save.click();
  await p.settle();
  const expected = { [corners]: 8, [border]: 3, "box.pad.top": 12 };
  expect(p.plans[1]).toEqual(expected);
  expect(await p.stored()).toEqual({ answer_card: { [step]: "lg", ...expected } });
});

// After a partly refused save, or one whose answer got lost, the panel's own value is not somebody else's.
const CLASH = "Someone else changed this setting. Save again to use yours.";
describe.each(["partly refused", "answer lost"])("after a save that was %s", outcome => {
  const lost = outcome === "answer lost";
  async function first() {
    const p = await panel(390, lost ? "lost" : "none");
    p.edit(corners, 8);
    p.edit(border, lost ? 2 : 99);
    p.save.click();
    await p.settle();
    expect(p.writes).toHaveLength(1);
    expect((await p.stored())!.answer_card).toMatchObject({ [corners]: 8 });
    p.edit(border, 3);
    return p;
  }
  it.each(["another number", "Reset"])("%s of what was taken is saved at the first press", async action => {
    const p = await first();
    if (action === "Reset") p.row(corners).querySelector("[data-look-reset]")!.click(); else p.edit(corners, 12);
    p.save.click();
    await p.settle();
    expect(p.status()).toBe("Saved.");
    expect(await p.stored()).toEqual({ answer_card: { [step]: "lg", [border]: 3, ...(action !== "Reset" && { [corners]: 12 }) } });
  });
  it("another window's change of it since is told once, and stays until the second press", async () => {
    const p = await first();
    await p.elsewhere(corners, 20);
    p.edit(corners, 12);
    p.save.click();
    await p.settle();
    expect(p.status()).toBe(CLASH);
    expect((await p.stored())!.answer_card).toMatchObject({ [corners]: 20 });
    p.save.click();
    await p.settle();
    expect(p.status()).toBe("Saved.");
    expect(await p.stored()).toEqual({ answer_card: { [step]: "lg", [border]: 3, [corners]: 12 } });
  });
});

it("leaves a second kind editable and reports Saved for the untouched first kind", async () => {
  const p = await panel(1280);
  const other = await p.open("headline");
  other.kind.querySelector('[data-look-tab-toggle="text"]')!.click();
  p.edit(border, 2);
  p.save.click();
  other.edit("text.size", 26);
  await p.settle();
  expect(p.status()).toBe("Saved.");
  expect(p.save.disabled).toBe(true);
  expect(other.save.disabled).toBe(false);
  expect(other.field("text.size").value).toBe("26");
  other.save.click();
  await p.settle();
  expect(await p.stored()).toEqual({ answer_card: { [step]: "lg", [border]: 2 }, headline: { "text.size": 26 } });
});

// MiniNode bubbles listeners but doesn't dispatch onpointerdown / onkeydown properties.
function press(target: MiniNode, type: "pointerdown" | "keydown", key?: string) {
  const event = target.fire(type, { key });
  for (let node: MiniNode | null = target; node; node = node.parentNode) {
    const handler = Reflect.get(node, "on" + type);
    if (handler) handler.call(node, event);
  }
}

describe.each([390, 1280])("press straight after typing at %i", width => {
  it.each(["Save", "five shadow fields", "beside Save", "pointercancel"])("%s", async action => {
    const here = action === "Different here";
    const p = await panel(width, "none", here);
    const key = here ? "text.size" : corners;
    const five = action === "five shadow fields";
    let input = p.type(five ? colour : key, five ? "#123456" : "12");
    if (five) {
      // As in type-over: type in the next field before the Tab release redraws the previous one.
      for (const [name, value] of [[x, "5"], [y, "6"], [blur, "7"], [spread, "3"]] as const) {
        press(input, "keydown", "Tab");
        p.leave(input);
        input = p.type(name, value);
        input.fire("keyup", { key: "Tab" });
        await tick();
      }
    }
    const tabs = p.kind.querySelector("[data-look-tabs]")!;
    const before = tabs.innerHTML;
    const status = p.status();
    const beside = action === "beside Save", cancel = action === "pointercancel";
    const target = beside ? p.save.parentNode! : p.save;
    expect(p.save.disabled, "the first press must reach Save").toBe(false);
    press(target, "pointerdown");
    p.leave(input);
    if (!beside) p.save.focus();
    await tick();
    expect(p.save.disabled).toBe(false);
    expect(p.plans).toEqual([]);
    expect(p.status()).toBe(status);
    expect(tabs.innerHTML === before, "no Reset, dot, note or neighbour changed under the pointer").toBe(true);
    expect(p.document.activeElement === p.save || beside).toBe(true);
    target.fire(cancel ? "pointercancel" : "pointerup");
    if (!cancel) target.click(); // the single browser click, on the original target
    await p.settle();
    const expected = five ? { [x]: 5, [y]: 6, [blur]: 7, [spread]: 3, [colour]: "#123456" } : { [key]: 12 };
    const sent = !beside && !cancel;
    expect(p.plans).toEqual(sent ? [expected] : []);
    expect(p.writes).toHaveLength(sent ? 1 : 0);
    if (sent) expect(p.status()).toMatch(/^Saved/);
    for (const [name, value] of Object.entries(expected)) {
      if (value === null) continue;
      expect(p.field(name).value, name).toBe(String(value));
      expect(p.row(name).querySelector("[data-look-reset]")!.hidden, name).toBe(false);
      if (here) expect(p.row(name).querySelectorAll("[data-here-dot]")).toHaveLength(1);
    }
  });

  it.each([false])("taking back the number leaves no empty save (Studio = %s)", async here => {
    const p = await panel(width, "none", here);
    const input = p.type(here ? "text.size" : corners, "1");
    input.value = "";
    input.fire("input");
    press(p.save, "pointerdown");
    input.fire("blur"); // no change event when the original value is restored
    p.save.fire("pointerup");
    p.save.click();
    await p.settle();
    expect(p.save.disabled).toBe(true);
    expect(p.plans).toEqual([]);
    expect(p.writes).toEqual([]);
  });

  it.each(["Enter", " "])("Tab to Save and activate with %j", async key => {
    const p = await panel(width, "none");
    const input = p.type(corners, "12");
    press(input, "keydown", "Tab");
    p.leave(input);
    p.save.focus();
    p.save.fire("keyup", { key: "Tab" });
    await tick();
    expect(p.document.activeElement === p.save).toBe(true);
    expect(p.save.disabled).toBe(false);
    press(p.save, "keydown", key);
    if (key === "Enter") p.save.click();
    p.save.fire("keyup", { key });
    if (key === " ") p.save.click();
    await p.settle();
    expect(p.plans).toEqual([{ [corners]: 12 }]);
    expect(p.writes).toHaveLength(1);
    expect(p.status()).toBe("Saved.");
  });
});
