import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import "../src/admin/leadgen/inspector/widgets/r6/p01";
import { miniDocument } from "./helpers/mini-dom";

// Shared machine under load: the real-editor harness needs more than the 5 s default.
vi.setConfig({ testTimeout: 120_000 });

vi.hoisted(() => vi.stubGlobal("__LG_DYN_LANES_OFF__", false));

it("rejects an unusable picture, retains an earlier usable result on Redo, and identifies responsive delivery at 300 KB", async () => {
  const source = inspectorWidgets().find(w => w.id === "r6-p01-2")!.source;
  if (source.kind !== "script") throw new Error("Expected matching set script");
  // Two rows from the Walk 32 reward preference part with its saved medium picture size.
  const part = { type: "ImageCardAnswerGrid", question_id: "q_mxdwv906_cht0",
    props: { dyn: { answer_media: { place: "right", size: "m" } } },
    choices: [
      { label: "Starbucks", value: "starbucks", analytics_id: "starbucks", image_alt: "Starbucks" },
      { label: "Amazon", value: "amazon", analytics_id: "amazon", image_alt: "Amazon" },
    ] };
  const document = miniDocument('<div data-ai-image-available="true"><div id="set"></div></div>');
  const slot = document.getElementById("set")!;
  slot.innerHTML = source.html();
  const widget = vi.fn();
  const requests: URL[] = [];
  const sizes = [
    { width: 0, height: 0, size_bytes: 1024 },
    { width: 64, height: 64, size_bytes: 300 * 1024 },
    { width: 63, height: 100, size_bytes: 1024 },
    { width: 64, height: 64, size_bytes: 1024 },
  ];
  let number = 0;
  const fetch = async (path: string, init?: RequestInit) => {
    const url = new URL(path, "http://localhost");
    if (url.pathname === "/api/admin/sites") return Response.json({ resource: [{ id: "walk", name: "Walk" }] });
    if (url.pathname === "/api/admin/ai/presets") return Response.json({ items: [{ id: 1, name: "Portrait" }], pagination: { total_pages: 1 } });
    if (url.pathname === "/api/admin/media/by-key") {
      requests.push(url);
      return Response.json({ item: { ...sizes[number - 1], storage_key: url.searchParams.get("storage_key") },
        checks: number === 3 ? [{ code: "smaller_than_box", message: "This tile needs a wider picture." }] : [] });
    }
    if (url.pathname !== "/api/admin/ai/image") throw new Error("Unexpected request " + url);
    const job = JSON.parse(String(init?.body));
    if (job.preview) return Response.json({ cost: { quota: { left: 50 } } });
    return Response.json({ storage_key: "ai/admin/walk/gen-" + ++number + ".png", set: job.set });
  };
  runInNewContext(source.script, { document, fetch, crypto, URLSearchParams, window: {
    __LG_INSPECTOR__: { widget, onInput: vi.fn(), studio: { selected: () => part } },
  } });
  const client = widget.mock.calls[0]![1], ctx = { controlId: "part-picture-answers/content/create-with-ai-a-matching-set/btns-8" };
  const field = (suffix: string) => slot.querySelector('[data-set-' + suffix + ']')!;
  client.mount(slot, ctx); client.populate(part, slot, ctx);
  field("description").value = "Gift cards";
  field("make").click();
  await vi.waitFor(() => expect(requests).toHaveLength(2));
  await vi.waitFor(() => expect(field("make").disabled).toBe(false));
  expect(requests.map(url => url.searchParams.get("box_width"))).toEqual(["32", "32"]);
  expect(field("use-all").disabled).toBe(true);
  expect(field("use").disabled).toBe(true);
  field("member").value = "1"; field("member").fire("change");
  expect(field("use").disabled).toBe(false);
  expect(field("size").textContent).toMatch(/responsive/i);
  field("redo").click();
  await vi.waitFor(() => expect(requests).toHaveLength(3));
  await vi.waitFor(() => expect(field("make").disabled).toBe(false));
  expect(field("use").disabled).toBe(false);
  expect(field("size").textContent).toMatch(/wider|64 px/i);
  field("member").value = "0"; field("member").fire("change"); field("redo").click();
  await vi.waitFor(() => expect(field("use-all").disabled).toBe(false));
  field("use-all").click();
  const saved = structuredClone(part);
  client.collect(saved, slot);
  expect(saved.choices).toEqual(part.choices.map((answer, i) => ({ ...answer, imageMediaId: "ai/admin/walk/gen-" + (i === 0 ? 4 : 2) + ".png" })));
});
