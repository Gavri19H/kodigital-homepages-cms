import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { registerL1VariablesTab } from "../src/admin/leadgen/dynamic/l1/variables-tab";
import { dynQuoteTabs } from "../src/admin/leadgen/dynamic/slots";
import { variablesArea, type L1Settings } from "../src/public/leadgen/dynamic/l1/area";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

const endpoint = "/api/admin/leadgen/dyn/l1/variables?quote_id=17";
const storedTimer = { id: "t4", label: "Offer timer", start: "offer", seconds: 62 };
const stored: L1Settings = { v: 1, calcs: [], timers: [storedTimer], samples: { "answer:age": 35 } };

beforeEach(() => {
  __resetDynamicRegistryForTests();
  registerL1VariablesTab();
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
  __resetDynamicRegistryForTests();
});

async function openTab(settings = stored) {
  expect(variablesArea.validate(settings)).toEqual([]);
  const tab = dynQuoteTabs().find(entry => entry.key === "variables")!;
  const document = miniDocument(await tab.render({ db: {} as D1Database, quoteId: 17 }));
  const fetch = vi.fn(async (url: string, init: RequestInit) => {
    if (url === endpoint && init.method === "GET") {
      return Response.json({
        settings,
        answers: [{ id: "answer:age", label: "Age", valueType: "number", defaultSample: 30 }],
        ready: [], screens: [{ public_id: "offer", name: "Offer" }], rule_fields: [],
      }, { headers: { "X-L1-Revision": "r-read" } });
    }
    if (url === endpoint && init.method === "PUT") return Response.json({ settings: JSON.parse(String(init.body)) }, { headers: { "X-L1-Revision": "r-saved" } });
    throw new Error("Unexpected variables request " + init.method + " " + url);
  });
  runInNewContext(tab.script!, { document, window: {}, fetch, setTimeout, clearTimeout });
  await vi.advanceTimersByTimeAsync(0);

  const root = document.querySelector("[data-l1-vars]")!;
  const editor = root.querySelector("[data-l1-timer-editor]")!;
  const timers = root.querySelector("[data-l1-timers]")!;
  const status = root.querySelector("[data-l1-status]")!;
  function click(label: string, parent = root) {
    parent.querySelectorAll("button").find(button => button.textContent === label)!.click();
  }
  function edit(label: string, value: string) {
    const field = editor.querySelectorAll("[aria-label]").find(node => node.getAttribute("aria-label") === label)!;
    field.value = value;
    field.fire(field.tagName === "SELECT" ? "change" : "input");
  }
  const putBodies = () => fetch.mock.calls.filter(([, init]) => init.method === "PUT").map(([, init]) => String(init.body));
  return { click, edit, editor, timers, status, putBodies, fetch };
}

it("adds an open timer to the list and the same Save variables PUT", async () => {
  const { click, edit, editor, timers, status, putBodies } = await openTab();
  click("New timer");
  edit("Timer name", "  Sale ends  ");
  edit("Starts when", "offer");
  edit("Minutes", "3");
  click("Save variables");
  await vi.advanceTimersByTimeAsync(0);

  const bodies = putBodies();
  expect(bodies).toHaveLength(1);
  const body = JSON.parse(bodies[0]!);
  expect(variablesArea.validate(body)).toEqual([]);
  expect(body).toEqual({ ...stored, timers: [storedTimer, { id: "t5", label: "Sale ends", start: "offer", seconds: 180 }] });
  const added = timers.querySelector('[data-l1-row="timer:t5"]')!;
  expect(added.querySelector("[data-l1-example]")!.textContent).toBe("03:00");
  expect(editor.hidden).toBe(true);
  expect(status.textContent).toBe("Saved.");
});

it.each([
  { name: "", start: "offer", minutes: "0", message: "Enter a timer name." },
  { name: "Draft", start: "", minutes: "0", message: "Choose when the timer starts." },
  { name: "Draft", start: "offer", minutes: "10081", message: "Use a whole number of seconds from 1 to 604800." },
])("keeps the draft open and sends no PUT when Save variables reports '$message'", async ({ name, start, minutes, message }) => {
  const { click, edit, editor, timers, status, putBodies } = await openTab();
  click("New timer");
  edit("Timer name", name);
  edit("Starts when", start);
  edit("Minutes", minutes);
  click("Save variables");
  await vi.advanceTimersByTimeAsync(0);

  expect(putBodies()).toEqual([]);
  expect(timers.querySelectorAll("[data-l1-row]")).toHaveLength(1);
  expect(editor.hidden).toBe(false);
  expect(status.textContent).toBe(message);
});

// INT-F10 ruling: no-op save writes nothing — an untouched new timer, or edits discarded by Cancel, send no request.
it("sends nothing for an untouched new timer and after Cancel discards edits", async () => {
  const { click, edit, editor, putBodies } = await openTab();
  click("New timer");
  click("Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(putBodies()).toEqual([]);
  expect(editor.hidden).toBe(false);

  edit("Timer name", "Discard");
  edit("Starts when", "offer");
  edit("Minutes", "1");
  click("Cancel", editor);
  click("Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(putBodies()).toEqual([]);
  expect(editor.hidden).toBe(true);
});

it("preserves a reverted timer byte for byte even if its starting screen is no longer listed", async () => {
  const timer = { ...storedTimer, label: "  Original label  ", start: "retired-screen" };
  const settings = { ...stored, timers: [timer] };
  const { click, edit, editor, timers, status, putBodies } = await openTab(settings);
  click("Edit", timers);
  edit("Timer name", "Temporary label");
  edit("Timer name", timer.label);
  // INT-F10 ruling: no-op save writes nothing. A reverted edit is no change: nothing is sent, the stored bytes stay.
  click("Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(putBodies()).toEqual([]);
  expect(editor.hidden).toBe(false);
  // A real edit elsewhere still sends the reverted timer byte for byte.
  const age = timers.closest("[data-l1-vars]")!.querySelectorAll("[aria-label]")
    .find(node => node.getAttribute("aria-label") === "Sample value for Age")!;
  age.value = "36";
  age.fire("input");
  click("Save variables");
  await vi.advanceTimersByTimeAsync(0);
  expect(putBodies()).toEqual([JSON.stringify({ ...settings, samples: { "answer:age": 36 } })]);
  expect(status.textContent).toBe("Saved.");
});

it("keeps timer edits made during a PUT visibly unsaved and updates the same row on the next save", async () => {
  const { click, edit, editor, timers, status, putBodies, fetch } = await openTab();
  click("Edit", timers);
  let finish!: (response: Response) => void;
  fetch.mockReturnValueOnce(new Promise<Response>(resolve => { finish = resolve; }));
  // INT-F10 ruling: no-op save writes nothing, so the first save carries a real (sample) edit.
  const age = timers.closest("[data-l1-vars]")!.querySelectorAll("[aria-label]")
    .find(node => node.getAttribute("aria-label") === "Sample value for Age")!;
  age.value = "36";
  age.fire("input");
  const sampled = { ...stored, samples: { "answer:age": 36 } };
  click("Save variables");
  edit("Seconds", "7");
  finish(Response.json({ settings: sampled }, { headers: { "X-L1-Revision": "r-sampled" } }));
  await vi.advanceTimersByTimeAsync(0);
  expect(putBodies()).toEqual([JSON.stringify(sampled)]);
  expect(status.textContent).toBe("Unsaved changes");
  expect(editor.hidden).toBe(false);

  click("Save variables");
  await vi.advanceTimersByTimeAsync(0);
  const updated = { ...sampled, timers: [{ ...storedTimer, seconds: 67 }] };
  expect(putBodies()).toEqual([JSON.stringify(sampled), JSON.stringify(updated)]);
  const row = timers.querySelector('[data-l1-row="timer:t4"]')!;
  expect(row.querySelector("[data-l1-example]")!.textContent).toBe("01:07");
  expect(editor.hidden).toBe(true);
  expect(status.textContent).toBe("Saved.");
});
