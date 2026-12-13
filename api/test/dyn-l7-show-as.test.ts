import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";
import { call, createDb, env, page, type SqliteDb } from "./helpers/x06-a2-sqlite";

const sections = "/api/admin/leadgen/sections";
let sqlite: SqliteDb;

beforeEach(() => {
  sqlite = createDb("0084");
});
afterEach(() => sqlite.close());

// Run the served Studio bootstrap and its catalog helpers against the rendered controls.
async function studio(path = "new") {
  const document = miniDocument(await page(sqlite, "/admin/leadgen/sections/" + path + "?inspector=1"));
  for (const field of document.querySelectorAll("#lg-section-headline, #lg-section-subheadline")) {
    Object.assign(field, {
      insertAdjacentElement(position: string, element: MiniNode) {
        expect(position).toBe("afterend");
        const parent = field.parentNode!;
        element.parentNode?.removeChild(element);
        parent.childNodes.splice(parent.childNodes.indexOf(field) + 1, 0, element);
        element.parentNode = parent;
        return element;
      },
    });
  }
  const bootstrapError = vi.fn(console.error);
  const script = document.querySelectorAll("script").at(-1)!.textContent;
  const start = script.indexOf("  var dataEl = document.getElementById('lg-section-data')");
  const end = script.indexOf("  var MAX_DEPTH =", start);
  if (start < 0 || end < 0) throw new Error("Missing Studio bootstrap");
  const helpers = script.match(/^  function (?:typeMeta|isQuestionType|cloneJson)\(.*$/gm);
  const ui = runInNewContext(`(function () {
    ${script.slice(start, end)}
    ${helpers!.join("\n")}
    return {
      state: state,
      populate: function () { populateDynGroups(null, 'content'); },
      collect: function () { return collectDynGroups(null); }
    };
  }())`, {
    window: {}, document, console: { ...console, error: bootstrapError }, fetch: (url: string) => admin.request(url, {}, env(sqlite)),
    // These tests stay in the section inspector, so the component-field observer is idle.
    MutationObserver: class { observe() {} },
    selectedNode: () => null, currentInspectorTab: "content", markDirty: vi.fn(),
  }) as {
    state: { display_mode?: string; content: { components: unknown[] } };
    populate(): void;
    collect(): { display_mode?: string };
  };
  expect(bootstrapError).not.toHaveBeenCalled();
  const root = document.querySelector('#lg-studio-inspector [data-dyn-group="l7_show_as"]')!;
  const screen = root.querySelector('input[type="radio"][value="screen"]')!;
  const popup = root.querySelector('input[type="radio"][value="popup"]')!;
  return { ...ui, root, screen, popup };
}

it("defaults to Screen, saves a Pop-up and reopens it for a change back to Screen", async () => {
  const ui = await studio();
  ui.populate();
  expect([ui.root.hidden, ui.root.getAttribute("data-dyn-target"), ui.root.getAttribute("data-dyn-tab")])
    .toEqual([false, "section", "content"]);
  expect(ui.root.querySelector(".studio-panel-eyebrow")!.textContent).toBe("Show as");
  expect(ui.root.querySelectorAll("label").map(label => label.textContent.trim())).toEqual(["Screen", "Pop-up"]);
  expect(ui.screen.getAttribute("name")).toMatch(/^lg-l7-/);
  expect(ui.screen.getAttribute("name")).toBe(ui.popup.getAttribute("name"));
  expect(ui.root.querySelector("#lg-l7-show-as-help")!.textContent).toBe("A pop-up is not a step and does not go on a page. Add it in Quote › Pop-ups, where you choose when it opens; a button or a linked word can open it too.");
  expect([ui.screen.checked, ui.popup.checked]).toEqual([true, false]);
  expect(ui.collect()).not.toHaveProperty("display_mode");

  ui.screen.checked = false;
  ui.popup.checked = true;
  ui.popup.fire("change");
  expect(ui.state.display_mode).toBe("popup");
  const created = await call(sqlite, "POST", sections, {
    ...ui.collect(), section_name: "Notice", headline_text: "Notice", activity: "quote_funnel", vertical: "life",
    content_json: JSON.stringify(ui.state.content),
  });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  expect(created.json.display_mode).toBe("popup");
  const id = String(created.json.public_id);
  const reopened = await studio(id + "/edit");
  await vi.waitFor(() => expect([reopened.screen.checked, reopened.popup.checked]).toEqual([false, true]));
  reopened.screen.checked = true;
  reopened.popup.checked = false;
  reopened.screen.fire("change");
  expect(reopened.state.display_mode).toBe("screen");
  const reset = reopened.collect();
  expect(reset.display_mode).toBe("screen");
  const saved = await call(sqlite, "PATCH", sections + "/" + id, reset);
  expect(saved.status, JSON.stringify(saved.json)).toBe(200);
  expect(saved.json).not.toHaveProperty("display_mode");
});

it("shows the answer warning for a nested catalog question and hides it for text-only content", async () => {
  const ui = await studio();
  const warning = ui.root.querySelector("#lg-l7-show-as-warning")!;
  expect(warning.hidden).toBe(true);
  // contract popup-question-inplace, L4-08b
  expect(warning.textContent).toBe("Answers inside a pop-up are saved and sent once it is opened.");
  ui.state.content.components = [{ type: "Stack", children: [
    { type: "QuestionGrid", children: [{ type: "TwoButtonYesNo" }] },
  ] }];
  for (const mode of ["screen", "popup"]) {
    ui.state.display_mode = mode;
    ui.populate();
    expect(warning.hidden).toBe(false);
  }
  ui.state.content.components = [{ type: "Stack", children: [{ type: "QuestionHeadline" }, { type: "TextBlock" }] }];
  ui.populate();
  expect(warning.hidden).toBe(true);
});
