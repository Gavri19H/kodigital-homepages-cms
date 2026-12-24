// B5, P01-REG-CSSBOX-SAVE: text typed while the custom styling box saves. The late answer said "Saved." over text that isn't stored.
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { customStylingPanelMount } from "../src/admin/leadgen/looks-css/box";
import { miniDocument } from "./helpers/mini-dom";

async function open(scope: "funnel" | "theme" = "funnel") {
  const document = miniDocument('<div id="box"></div>');
  const box = document.getElementById("box")!;
  let stored: string | null = "a{color:red}", release: () => void = () => {}, fail = false, cut: "" | "lost" | "half" | "half a plan" | "server error" = "", saves = 0, leaving: (event: object) => void = () => {};
  const fetch = vi.fn(async (_url: string, init: { body: string }) => {
    const body = JSON.parse(init.body);
    if ("customStyling" in body) {
      saves++;
      await new Promise<void>(done => { release = done; });
      if (fail) return new Response(JSON.stringify({ error: "Refused by this test" }), { status: 400 });
      stored = body.customStyling;
      const half = () => new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode('{"requ')); c.error(new TypeError("network error")); } }));
      if (cut === "lost") throw new TypeError("Failed to fetch");
      if (cut === "half") return half();
      if (cut === "half a plan") return new Response('{"requ');
      if (cut === "server error") return new Response(JSON.stringify({ error: "The server had a problem" }), { status: 500 });
      return new Response(JSON.stringify({ requests: [] }));
    }
    return new Response(JSON.stringify({ customStyling: stored }));
  });
  runInNewContext(`(function (box, ctx) {${customStylingPanelMount.script}\n})(box, ctx)`,
    { document, fetch, box, window: { addEventListener: (name: string, run: typeof leaving) => { if (name === "beforeunload") leaving = run; } }, ctx: { scope, targetId: "one", engine: "newer" } });
  const details = box.querySelector("details")! as any, area = box.querySelector("textarea")!, save = box.querySelector("button")!;
  const status = box.querySelector('[role="status"]')!;
  details.open = true;
  details.fire("toggle");
  await vi.waitFor(() => expect(area.value).toBe("a{color:red}"));
  return { area, save, status, stored: () => stored, refuse: () => { fail = true; }, cutAnswer: (how: typeof cut = "lost") => { cut = how; }, saves: () => saves,
    /** Does leaving the page ask first? */
    asks() { let asked = false; leaving({ preventDefault() { asked = true; } }); return asked; }, answer: () => release(),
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

it("leaving the page asks while the box holds text that isn't stored, and only then", async () => {
  const box = await open("theme");
  expect(box.asks()).toBe(false);
  box.type("a{color:blue}");
  expect(box.asks()).toBe(true);
  box.save.click();
  expect(box.asks(), "the answer never came").toBe(true);
  box.type("a{color:green}");
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe(NEWER));
  expect(box.asks()).toBe(true);
  box.type("a{color:blue}");
  expect([box.asks(), box.status.textContent], "typed back to what is stored").toEqual([false, ""]);
});

it("a second press while the save runs sends nothing", async () => {
  const box = await open();
  box.type("a{color:blue}");
  box.save.click();
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saved."));
  expect(box.saves()).toBe(1);
});

it("an emptied box is stored as no styling, and typing during that save stays marked too", async () => {
  const box = await open();
  box.type("  ");
  box.save.click();
  box.type("a{color:green}");
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe(NEWER));
  expect(box.stored()).toBe(null);
});

it("the answer is lost: the text stays, the box doesn't say saved, and Save works again", async () => {
  const box = await open();
  box.cutAnswer();
  box.type("a{color:blue}");
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.save.disabled).toBe(false));
  expect([box.area.value, box.asks()]).toEqual(["a{color:blue}", true]);
  expect(box.status.textContent).toBe("No answer from the server, so it isn't sure that this is stored. Save again.");
});

it.each(["lost", "half", "half a plan", "server error"] as const)("a save without a good answer (%s): what is stored is unknown, so every text counts as unsaved, the old one too", async how => {
  const box = await open();
  box.cutAnswer(how);
  box.type("a{color:blue}");
  box.save.click();
  box.answer();
  await vi.waitFor(() => expect(box.save.disabled).toBe(false));
  expect(box.status.textContent).toBe(how === "server error" ? "The server had a problem" : "No answer from the server, so it isn't sure that this is stored. Save again.");
  box.type("a{color:red}");
  expect([box.stored(), box.asks(), box.status.textContent]).toEqual(["a{color:blue}", true, "Not saved yet."]);
  box.cutAnswer("");
  box.save.click();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saving…"));
  box.answer();
  await vi.waitFor(() => expect(box.status.textContent).toBe("Saved."));
  expect([box.stored(), box.asks()]).toEqual(["a{color:red}", false]);
});
