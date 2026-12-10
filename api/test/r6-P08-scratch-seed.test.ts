import { Script } from "node:vm";
import { expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import "../src/admin/leadgen/inspector/widgets/r6/p08";
import { ADD_PART_TYPES } from "../src/admin/leadgen/studio/add-part";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

type Price = { id: string; label: string };
const example = "Returning visitor 10% extra";
const section = "lgs_01M9AXWGR3GEG0SGXSNT83X0CP";
const tile = ADD_PART_TYPES["part-scratch"]!;

function setup() {
  const document = miniDocument('<main><button data-unrelated>Unlock</button><section data-studio-module="add-part"><input data-part-search></section></main>');
  const root = document.querySelector("main")!;
  const library = root.querySelector("[data-studio-module]")!;
  function create(props: Record<string, unknown>) {
    const el = document.createElement("button");
    el.setAttribute("data-part-id", "part-scratch");
    el.setAttribute("data-part-seed", JSON.stringify({ type: tile.type, defaultProps: props }));
    library.appendChild(el);
    return el;
  }
  const primary = create(tile.defaultProps!);
  const authored = create({ dyn: { scratch: { cover: "accent", confetti: false, on_reveal: { do: "go_to", screen: "saved_screen" } } } });
  const recent = primary.cloneNode(true);
  library.appendChild(recent);
  let complete!: (value: Price[]) => void;
  const pending = new Promise<Price[]>(resolve => { complete = resolve; });
  const fetch = vi.fn(async (url: string) => ({ ok: true, json: async () => url.endsWith("/usage")
    ? { usage: { variants: [{ quote_id: 17 }], rules: [] } }
    : { prices: await pending, screens: [], popups: [] } }));
  const populate: (() => void)[] = [];
  const api = { on: (event: string, fn: () => void) => { if (event === "populate") populate.push(fn); }, widget() {},
    studio: { state: () => ({ public_id: section }) } };
  const source = inspectorWidgets().find(widget => widget.id === "r6-p08-2")?.source;
  if (source?.kind === "script") new Script(source.script).runInNewContext({
    root, document, panel: null, window: { __LG_INSPECTOR__: api }, quote: null, fetch,
  });
  const search = primary.cloneNode(true);
  library.appendChild(search);
  function scratch(el: MiniNode) { return JSON.parse(el.getAttribute("data-part-seed")!).defaultProps.dyn.scratch; }
  return { primary, recent, search, authored, scratch, fetch, complete, populate, root, library };
}

it("seeds the new Scratch tile and its copies with Confetti and Continue, never a price list by name", async () => {
  const { primary, recent, search, authored, scratch, fetch, complete, populate, root, library } = setup();
  for (const button of [primary, recent, search]) {
    expect(scratch(button)).toEqual({ cover: "brand_primary", confetti: true, on_reveal: { do: "continue" } });
  }
  populate.forEach(fn => fn());
  root.querySelector("[data-unrelated]")!.click();
  library.querySelector("[data-part-search]")!.fire("focusin");
  search.fire("pointerdown");
  complete([{ id: "returning_ten", label: example }]);
  await new Promise<void>(resolve => setTimeout(resolve, 0));
  expect(fetch).not.toHaveBeenCalled();
  for (const button of [primary, recent, search, primary.cloneNode(true)]) expect(scratch(button).on_reveal).toEqual({ do: "continue" });
  expect(scratch(authored)).toEqual({ cover: "accent", confetti: false, on_reveal: { do: "go_to", screen: "saved_screen" } });
  expect(tile.defaultProps).toEqual({ dyn: { scratch: { cover: "brand_primary" } } });
});
