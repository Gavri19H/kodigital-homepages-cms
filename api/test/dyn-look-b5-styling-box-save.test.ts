// B5, P01-REG-CSSBOX-SAVE: text typed while the custom styling box saves. The late answer said "Saved." over text that isn't stored.
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { customStylingPanelMount } from "../src/admin/leadgen/looks-css/box";
import { miniDocument } from "./helpers/mini-dom";

async function open() {
  const document = miniDocument('<div id="box"></div>');
  const box = document.getElementById("box")!;
  let stored: string | null = "a{color:red}", release: () => void = () => {}, fail = false;
  const fetch = vi.fn(async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    if ("customStyling" in body) {
      await new Promise<void>(done => { release = done; });
      if (fail) return new Response(JSON.stringify({ error: "Refused by this test" }), { status: 400 });
      stored = body.customStyling;
      return new Response(JSON.stringify({ requests: [] }));
    }
    return new Response(JSON.stringify({ customStyling: stored }));
  });
  runInNewContext(`(function (box, ctx) {${customStylingPanelMount.script}\n})(box, ctx)`,
    { document, fetch, box, ctx: { scope: "funnel", targetId: "one", engine: "newer" } });
  const details = box.querySelector("details")! as any, area = box.querySelector("textarea")!, save = box.querySelector("button")!;
  const status = box.querySelector('[role="status"]')!;
  details.open = true;
  details.fire("toggle");
  await vi.waitFor(() => expect(area.value).toBe("a{color:red}"));
  return { area, save, status, stored: () => stored, refuse: () => { fail = true; }, answer: () => release(),
    type(text: string) { area.value = text; area.fire("input"); } };
}
const NEWER = "Saved, but not what you typed since. Save again to keep it.";

it("text typed during the save is still marked unsaved after the late answer, and a second Save stores it", async () => {
  const box = await open();
  box.type("a{color:blue}");
  box.save.click();
  box.type("a{color:green}");
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe(NEWER));
  expect([box.stored(), box.area.value]).toEqual(["a{color:blue}", "a{color:green}"]);
  box.save.click();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saving…"));
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saved."));
  expect(box.stored()).toBe("a{color:green}");
});

it("typing after a finished save takes the word Saved away", async () => {
  const box = await open();
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saved."));
  box.type("a{color:green}");
  expect(box.status.textContent).toBe("Not saved yet.");
});

it("a refused save keeps the text and says why", async () => {
  const box = await open();
  box.refuse();
  box.type("a{color:blue}");
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Refused by this test"));
  expect([box.stored(), box.area.value]).toEqual(["a{color:red}", "a{color:blue}"]);
});
