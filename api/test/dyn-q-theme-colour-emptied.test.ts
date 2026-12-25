// N7, the typed way: a funnel's theme colour whose box is emptied by hand goes back to the level above, as its reset does.
import { runInNewContext } from "node:vm";
import { expect, it, vi } from "vitest";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/adapter";
import { WIDGET_ID } from "../src/admin/leadgen/inspector/widgets/colour";
import { FUNNEL_TOKEN_ROLES, validateTheme } from "../src/public/leadgen/designs/theme";
import { miniDocument } from "./helpers/mini-dom";

it.each([["brand_primary", "roles"], ["border", "extra_roles"]])("a saved theme's %s (%s), emptied by hand: plain words, and the colour stays", (role, group) => {
  const source = inspectorWidgets().find(widget => widget.id === WIDGET_ID)!.source;
  if (source.kind !== "script") throw new Error("Expected the colour widget script");
  const document = miniDocument(`<div data-insp-widget-slot="colour">${source.html()}</div>`), slot = document.querySelector("[data-insp-widget-slot]")!;
  let client: any;
  runInNewContext(source.script, { document, window: { __LG_INSPECTOR__: { widget: (_: string, impl: unknown) => { client = impl; } } } });
  const ctx = { owner: "part", controlId: "theme-colours/main/page", live: true, quoteId: 12, config: { record: "theme-record" } };
  const row = slot.querySelector(`[data-colour-role="${role}"]`)!, box = row.querySelector("[data-colour-code]")!;
  const key = row.getAttribute("data-record-key")!, record = { roles: {}, extra_roles: {}, [group]: { [key]: "#123456" } } as Record<string, any>;
  expect(row.getAttribute("data-record-group")).toBe(group);
  client.mount(slot, ctx);
  client.populate(record, slot, ctx);
  box.value = "";
  box.fire("input");
  const sent = structuredClone(record), label = row.getAttribute("data-role-label");
  if (group === "roles") expect(() => client.collect(sent, slot, ctx)).toThrow(`${label} can\u2019t be empty: a saved theme needs this colour, nothing stands above it.`);
  else { client.collect(sent, slot, ctx); expect((box as unknown as { placeholder: string }).placeholder).toBe("Empty: the colour stays as it was"); }
  expect(sent).toEqual(record);
});

it.each([...FUNNEL_TOKEN_ROLES])("%s: emptied by hand is a change, is sent as no colour, and the box is empty after a reload", role => {
  const source = inspectorWidgets().find(widget => widget.id === WIDGET_ID)!.source;
  if (source.kind !== "script") throw new Error("Expected the colour widget script");
  const document = miniDocument(`<div data-insp-widget-slot="colour">${source.html()}</div>`), slot = document.querySelector("[data-insp-widget-slot]")!;
  let client: any;
  runInNewContext(source.script, { document, window: { __LG_INSPECTOR__: { widget: (_: string, impl: unknown) => { client = impl; } } } });
  const ctx = { owner: "part", controlId: "theme-colours/main/page", live: true, quoteId: 12, config: { record: "inline" } }, edited = vi.fn();
  slot.addEventListener("input", edited);
  const record = { version: 1, palette: { [role]: "#123456" } } as Record<string, any>;
  client.mount(slot, ctx);
  client.populate(record, slot, ctx);
  const box = slot.querySelector(`[data-colour-role="${role}"]`)!.querySelector("[data-colour-code]")!;
  expect(box.value).toBe("#123456");
  box.value = "";
  box.fire("input");
  expect(edited, "Save hears of it").toHaveBeenCalled();
  const sent = structuredClone(record);
  client.collect(sent, slot, ctx);
  expect(role in (sent.palette ?? {}), "no colour of its own").toBe(false);
  expect(validateTheme(sent as never)).toBeTruthy();
  client.populate(sent, slot, ctx);
  expect([box.value, (box as unknown as { placeholder: string }).placeholder]).toEqual(["", "Theme default"]);
});
