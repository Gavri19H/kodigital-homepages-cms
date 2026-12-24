import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { lookPanelScript } from "../src/admin/leadgen/look-panel/panel";
import { lookPanelRole } from "../src/admin/leadgen/look-panel/model";
import { FakeNode, one, walk } from "./helpers/dyn-look-s6-dom";

const script = lookPanelScript();
const blur = "box.shadow.blur", colour = "box.shadow.colour";

// Supply focus and pointer events. Only a browser can prove the native caret and spinner behaviour.
async function open() {
  const events = new EventTarget();
  class Element extends FakeNode {
    select = vi.fn();
    focus() { doc.activeElement = this; }
    contains(node: FakeNode) { return walk(this).includes(node); }
    closest() {
      let row: FakeNode | null = this;
      while (row && !row.hasAttribute("data-look-key")) row = row.parentNode;
      return row;
    }
    querySelectorAll(tags: string) { return walk(this).filter(n => tags.split(",").includes(n.tagName.toLowerCase())); }
    override removeChild(child: FakeNode) {
      if (doc.activeElement && walk(child).includes(doc.activeElement)) doc.activeElement = null;
      return super.removeChild(child);
    }
    declare onpointerdown: (event: object) => void;
    declare onkeydown: (event: object) => void;
  }
  const doc = {
    addEventListener: events.addEventListener.bind(events),
    // Node 22 requires the options object to remove a capture listener.
    removeEventListener(name: string, fn: EventListener, capture: boolean) {
      events.removeEventListener(name, fn, { capture });
    },
    activeElement: null as Element | null,
    createElement: (tag: string): Element => new Element(tag.toUpperCase(), doc),
    querySelector: (): Element => root,
  };
  const root = doc.createElement("section");
  const inspector = { populate(_entry: string, _record: object) {} };
  const window = { __LG_INSPECTOR__: inspector, __LG_THEME_FUNNELS__: [] };
  const fetch = async () => Response.json({ engine: "dyn", model: lookPanelRole("answer_card", []),
    values: { [blur]: 24, [colour]: "#123456" } });
  const timers: Array<() => void> = [];
  runInNewContext(script, { window, document: doc, fetch, setTimeout: (fn: () => void) => timers.push(fn) });
  inspector.populate("part-defaults", { id: "sample" });
  await new Promise(resolve => setImmediate(resolve));
  one(root, "data-look-kind-toggle", "answer_card").fire("click");
  await new Promise(resolve => setImmediate(resolve));
  const card = one(root, "data-look-kind", "answer_card");
  const host = one(card, "data-look-tabs").parentNode as Element;
  const field = (key = blur) => walk(one(card, "data-look-key", key)).find(n => n.tagName === "INPUT") as Element;
  function down(target: Element, pointerType = "mouse") {
    (host.parentNode as Element).onpointerdown({ type: "pointerdown", target, pointerType, button: 0, clientX: 10, clientY: 10 });
    target.focus();
  }
  function send(type: string, clientX = 10) {
    events.dispatchEvent(Object.assign(new Event(type), { buttons: type === "pointermove" ? 1 : 0, clientX, clientY: 10 }));
  }
  function flush() { timers.splice(0).forEach(fn => fn()); }
  return { host, field, down, send, flush, save: one(card, "data-look-save") };
}

it.each([[blur, "mouse"], [colour, "mouse"], [blur, "touch"]])("selects %s once after the first %s release", async (key, pointer) => {
  const p = await open(), input = p.field(key);
  expect(input.value).toBe(key === blur ? "24" : "#123456");
  p.down(input, pointer);
  p.send("pointerup");
  expect(input.select).not.toHaveBeenCalled();
  p.flush();
  expect(input.select).toHaveBeenCalledTimes(1);
  p.down(input, pointer);
  p.send("pointerup");
  p.flush();
  expect(input.select).toHaveBeenCalledTimes(1);
  expect(p.save.disabled).toBe(true);
});

it("keeps a hand selection even if the pointer moves back", async () => {
  const p = await open(), input = p.field();
  p.down(input);
  p.send("pointermove", 22);
  p.send("pointerup");
  p.flush();
  expect(input.select).not.toHaveBeenCalled();
});

it("leaves focus moved before the delayed selection alone", async () => {
  const p = await open(), input = p.field(), other = p.field(colour);
  p.down(input);
  p.send("pointerup");
  other.focus();
  p.flush();
  expect(input.select).not.toHaveBeenCalled();
  expect(other.select).not.toHaveBeenCalled();
});

it("leaves script focus, Tab and a press in an already focused field alone", async () => {
  const p = await open(), input = p.field();
  p.host.onkeydown({ type: "keydown", key: "Tab" });
  input.focus();
  p.send("keyup");
  p.flush();
  p.down(input);
  p.send("pointerup");
  p.flush();
  expect(input.select).not.toHaveBeenCalled();
});

it("lets a held arrow edit until release and selects only the redrawn field", async () => {
  const p = await open(), input = p.field();
  p.down(input);
  for (const value of ["25", "26"]) {
    input.value = value;
    input.fire("input");
    expect(p.field()).toBe(input);
    expect(input.select).not.toHaveBeenCalled();
  }
  input.fire("change");
  p.send("pointerup");
  p.flush();
  expect(input.select).not.toHaveBeenCalled();
  expect(p.field()).not.toBe(input);
  expect(p.field().value).toBe("26");
  expect(p.field().select).toHaveBeenCalledTimes(1);
});

it("selects the replacement once when the previous field committed during the press", async () => {
  const p = await open(), input = p.field(), other = p.field(colour);
  other.focus();
  other.value = "#654321";
  other.fire("input");
  p.down(input);
  other.fire("change");
  other.fire("blur");
  p.send("pointerup");
  p.flush();
  expect(input.select).not.toHaveBeenCalled();
  expect(p.field()).not.toBe(input);
  expect(p.field().select).toHaveBeenCalledTimes(1);
});
