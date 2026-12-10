import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, onTestFinished, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import * as l4 from "../src/public/leadgen/dynamic/l4";
import { group } from "../src/public/leadgen/dynamic/l4/button-action";
import type { ButtonAction } from "../src/public/leadgen/dynamic/l4/shared/types";
import { __resetDynamicRegistryForTests, registerDynamicLanes } from "../src/public/leadgen/dynamic/registry";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb } from "./helpers/x06-a2-sqlite";

beforeAll(() => registerDynamicLanes([l4]));
afterAll(__resetDynamicRegistryForTests);

type Button = {
  type: "ContinueButton";
  question_id: string;
  props: { label: string; dyn?: { button_action?: ButtonAction; copy_secret?: string } };
};
type Handler = (node: Button, root: MiniNode) => void;

function inspector(button: Button) {
  const definition = dynInspectorGroups().find(entry => entry.key === group.key)!;
  const document = miniDocument(`<body><main>${definition.html()}</main></body>`);
  const root = document.querySelector("main")!;
  const field = (name: string) => root.querySelector(`[data-l4="${name}"]`)!;
  const register = vi.fn<(key: string, handlers: { populate: Handler; collect: Handler }) => void>();
  runInNewContext(definition.script, {
    window: { location: { search: "" }, __LG_STUDIO_DYN__: { group: register } },
    document, Event, URL, URLSearchParams, state: { content: { components: [button] } },
    walkTree: (nodes: Button[], _depth: number, visit: (part: Button) => void) => nodes.forEach(visit),
  });
  const handlers = register.mock.calls[0]![1];
  const copy = field("copy-text");
  Object.assign(copy, { dispatchEvent: (event: Event) => copy.fire(event.type) });

  const saved = JSON.stringify(button);
  handlers.populate(button, root);
  expect(JSON.stringify(button)).toBe(saved);
  return {
    field, error: root.querySelector("#l4-link-error")!,
    chooseLink() { field("action").value = "link"; field("action").fire("change"); },
    collect() { handlers.collect(button, root); },
  };
}

it("shows the missing fallback at Link elsewhere and keeps the previous valid action", () => {
  const prior: ButtonAction = { do: "copy" };
  const button: Button = {
    type: "ContinueButton", question_id: "download",
    props: { label: "Download", dyn: { button_action: prior, copy_secret: "answer:pin" } },
  };
  const before = JSON.stringify(button);
  const ui = inspector(button);
  ui.chooseLink();
  ui.field("link-ios").value = "/iphone";
  ui.field("link-ios").fire("input");

  const other = ui.field("link-other");
  expect(other.getAttribute("aria-describedby")).toBe(ui.error.id);
  expect(other.getAttribute("aria-invalid")).toBe("true");
  expect(ui.error.hidden).toBe(false);
  expect(ui.error.textContent).toBe("Enter a link for other devices.");
  ui.collect();
  const action = button.props.dyn!.button_action;
  expect({ action, issues: group.validate(action, button) }).toEqual({ action: prior, issues: [] });
  expect(JSON.stringify(button)).toBe(before);
});

it("saves the section with no new action until Link elsewhere is filled, then saves both links", async () => {
  const button: Button = { type: "ContinueButton", question_id: "download", props: { label: "Download" } };
  const db = createDb("0084");
  onTestFinished(() => db.close());
  const content = { components: [button] };
  const endpoint = "/api/admin/leadgen/sections";
  const created = await call(db, "POST", endpoint, {
    section_name: "Downloads", activity: "quote_funnel", vertical: "life", headline_text: "Download the app", content,
  });
  expect(created.status).toBe(201);
  const save = () => call(db, "PATCH", endpoint + "/" + created.json.public_id, { content_json: JSON.stringify(content) });

  const before = JSON.stringify(button);
  const ui = inspector(button);
  ui.chooseLink();
  ui.collect();
  ui.field("link-ios").value = "/iphone";
  ui.collect();
  expect(JSON.stringify(button)).toBe(before);
  expect(await save()).toMatchObject({ status: 200, json: { content_json: content } });

  ui.field("link-other").value = "/download";
  ui.field("link-new-tab").checked = true;
  ui.collect();
  expect(ui.error.hidden).toBe(true);
  expect(ui.field("link-other").getAttribute("aria-invalid")).toBe("false");
  const action = button.props.dyn?.button_action;
  expect(action).toEqual({ do: "link", links: { ios: "/iphone", other: "/download" }, new_tab: true });
  expect(group.validate(action, button)).toEqual([]);
  expect(await save()).toMatchObject({ status: 200, json: { content_json: content } });

  const complete = JSON.stringify(button);
  ui.field("link-other").value = "";
  ui.collect();
  expect(JSON.stringify(button)).toBe(complete);
  expect(group.validate(button.props.dyn?.button_action, button)).toEqual([]);
});

it.each([false, true])("clears a partially typed fallback after a malformed edit (saved action: %s)", saved => {
  const button: Button = { type: "ContinueButton", question_id: "download", props: { label: "Download" } };
  if (saved) button.props.dyn = { button_action: { do: "link", links: { other: "/original" } } };
  const before = JSON.stringify(button);
  const ui = inspector(button);
  ui.chooseLink();
  ui.field("link-ios").value = "/iphone";
  const other = ui.field("link-other");
  for (const partial of ["https:", "h"]) {
    other.value = partial;
    ui.collect();
    expect(group.validate(button.props.dyn?.button_action, button)).toMatchObject([{ path: "links.other" }]);
  }
  other.value = "";
  ui.collect();
  expect(ui.error.textContent).toBe("Enter a link for other devices.");
  expect(JSON.stringify(button)).toBe(before);
});

it("keeps an untouched stored link byte-identical, including its omitted new-tab setting", () => {
  const button: Button = {
    type: "ContinueButton", question_id: "download",
    props: { label: "Download", dyn: { button_action: { links: { other: "/download", ios: "/iphone" }, do: "link" } } },
  };
  const before = JSON.stringify(button);
  const ui = inspector(button);
  ui.collect();
  expect(JSON.stringify(button)).toBe(before);
  expect(group.validate(button.props.dyn!.button_action, button)).toEqual([]);
});
