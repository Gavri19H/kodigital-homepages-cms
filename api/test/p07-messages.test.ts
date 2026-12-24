import { expect, it } from "vitest";
import { runInNewContext } from "node:vm";
import { messagesScript } from "../src/admin/leadgen/studio/messages";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

function mount() {
  const document = miniDocument("<body></body>");
  const create = document.createElement.bind(document);
  document.createElement = (tag: string) => {
    const el = create(tag) as MiniNode & { returnValue: string };
    if (tag === "dialog") {
      el.returnValue = "";
      Object.assign(el, { showModal() {}, remove: () => el.parentNode!.removeChild(el),
        close(value: string) { el.returnValue = value; el.fire("close"); } });
    }
    return el;
  };
  const window: { __studio?: { messages: any } } = {};
  runInNewContext(messagesScript, { document, window });
  return { document, messages: window.__studio!.messages };
}

it("draws one reason line with a working action, as text and never as markup", () => {
  const { messages } = mount();
  let ran = 0;
  const line = messages.reasonLine({ text: "Save <b>first</b>.", action: { label: "Save", run: () => { ran++; } } });
  expect(line.querySelector("b")).toBeNull();
  expect(line.querySelector("span").textContent).toBe("Save <b>first</b>.");
  line.querySelector("button").click();
  expect(ran).toBe(1);
  expect(messages.reasonLine({ text: "Nothing to do." }).querySelector("button")).toBeNull();
});

it("confirms only with the confirm button and leaves no dialog behind", async () => {
  const { document, messages } = mount();
  const words = { title: "Save for all?", body: "This section is in 2 funnels.", confirm: "Save", cancel: "Cancel" };
  for (const [index, answer] of [false, true].entries()) {
    const asked = messages.confirmStep(words);
    const buttons = document.querySelectorAll("dialog button");
    expect(buttons.map(b => b.textContent)).toEqual(["Cancel", "Save"]);
    buttons[index]!.click();
    expect(await asked).toBe(answer);
    expect(document.querySelector("dialog")).toBeNull();
  }
  // A double click on the button that asked lands on "Save" with its second half: that is no answer.
  const twice = messages.confirmStep(words);
  document.querySelectorAll("dialog button")[1]!.fire("click", { detail: 2 } as never);
  expect(document.querySelector("dialog")).not.toBeNull();
  document.querySelector("dialog")!.fire("close");
  expect(await twice).toBe(false);
  const escaped = messages.confirmStep(words);
  document.querySelector("dialog")!.fire("close");
  expect(await escaped).toBe(false);
});
