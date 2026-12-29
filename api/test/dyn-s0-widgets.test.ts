import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import "../src/admin/leadgen/inspector/widgets/value-ref";
import { miniDocument } from "./helpers/mini-dom";

it("filters line chart choices without editing a saved reference", async () => {
  const source = inspectorWidgets().find(w => w.id === "value-ref")!.source;
  if (source.kind !== "script") throw Error();
  const document = miniDocument('<div data-insp-control><label class="form-label">Starts at</label><div id="slot">' + source.html() + '</div></div>');
  const slot = document.querySelector("#slot")!;
  let widget: any;
  runInNewContext(source.script, { document, window: { __LG_INSPECTOR__: { widget(_: string, def: unknown) { widget = def; } } },
    own: Object.hasOwn, readPath: () => ({ var: "calc:c1" }),
    fetch: async () => Response.json({ answers: [], ready: [], settings: { calcs: [{id:"c1",label:"Loan"}], timers: [{id:"t1",label:"Time left"}] } }) });
  const ctx = { controlId: "part-line-chart/content/starts-at", quoteId: 17, config: {path:"props.start"} };
  widget.mount(slot, ctx);
  widget.populate({}, slot, ctx);
  await vi.waitFor(() => expect(slot.querySelector("select")!.value).toBe("calc:c1"));
  const filter = slot.querySelector('input[type="search"]')!;
  filter.value = "TIME";
  filter.fire("input");
  expect(slot.querySelectorAll("option").filter(o => o.value && !o.hidden).map(o => o.value)).toEqual(["timer:t1"]);
  expect(slot.querySelector("select")!.value).toBe("calc:c1");
});
