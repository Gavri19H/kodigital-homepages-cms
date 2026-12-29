import { buildSync } from "esbuild";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { runInNewContext } from "node:vm";
import { it, expect, vi } from "vitest";

const row = { public_id: "lgs_01M99FCSMBYCFZ6J00FWK91R1Z" }, destination = "lgs_01M99FHHXHBKJFNKF59C43PVYS";
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
const components = existsSync(snapshot) ? JSON.parse(JSON.parse(readFileSync(snapshot, "utf8"))
  .find((r: { public_id: string }) => r.public_id === row.public_id).content_json).components : [
    { type: "FreeTextQuestion", question_id: "q_mxdxrkhw_dir7", internal_field: "password" },
    { type: "ContinueButton", question_id: "q_mxdxrq01_h5na", props: { label: "CREATE MY ACCOUNT" } },
  ];

it.each(["button_tapped", "account_made"])("waits for validated registration once with the saved %s mapping, and cancels a pending exit", async moment => {
  const assets = new URL("../src/public/leadgen/dynamic/r6-p14/client/success.ts", import.meta.url);
  expect(existsSync(assets)).toBe(true);
  const source = buildSync({ entryPoints: [fileURLToPath(assets)], bundle: true, write: false, format: "cjs" }).outputFiles[0]!.text;
  const module = { exports: {} as { onRegistrationSuccess?: Function } }, window = new EventTarget();
  runInNewContext(source, { module, exports: module.exports, window, clearTimeout, setTimeout, queueMicrotask });
  const button = Object.assign(new EventTarget(), { getAttribute: () => "q_mxdxrq01_h5na",
    closest: () => null, querySelector: () => null, after: vi.fn(), textContent: "CREATE MY ACCOUNT", setAttribute: vi.fn(), removeAttribute: vi.fn() });
  const status = { setAttribute: vi.fn(), remove: vi.fn(), textContent: "" };
  const root = { hidden: false, querySelectorAll: () => [button], ownerDocument: { createElement: () => status } };
  const cell = { op: "set_password", r: { how_often: "page" }, f: [{ n: "password",
    s: { template: "{{v:s1}}", spans: { s1: { var: "answer:q_q_mxdxrkhw_dir7" } } } }] };
  const moments: Record<string, unknown[]> = { [moment]: [cell] };
  const next = vi.fn(), valid = vi.fn(() => false), veto = vi.fn(() => false);
  const emit = vi.fn(() => expect(moments.button_tapped).toContain(cell));
  const api = { current: () => 0, pageValid: valid, goTo: next, config: { sections: [
    { section_public_id: row.public_id, components: components }, { section_public_id: destination }],
    dyn: { quote: { connectors: { m: moments } } } } };
  const cleanup = module.exports.onRegistrationSuccess!(api, { c: veto, emit }, root,
    components.find((p: { type: string }) => p.type === "ContinueButton"), row.public_id, destination);
  const click = () => button.dispatchEvent(new Event("click", { cancelable: true }));
  click();
  expect(veto).not.toHaveBeenCalled(); expect(emit).not.toHaveBeenCalled();
  valid.mockReturnValue(true); click(); expect(emit).not.toHaveBeenCalled();
  veto.mockReturnValue(true); click(); click();
  expect(emit.mock.calls).toEqual([["button_tapped", { action: "continue", part: "q_mxdxrq01_h5na", section: row.public_id, label: "CREATE MY ACCOUNT" }]]);
  expect(status.textContent).toMatch(/creating|saving/i);
  expect(moments).toEqual({ [moment]: [cell] });
  expect(next).not.toHaveBeenCalled();
  window.dispatchEvent(new Event("account_made")); window.dispatchEvent(new Event("account_made"));
  await Promise.resolve();
  expect(status.textContent).toBe("");
  expect(next.mock.calls).toEqual([[1]]);
  click(); cleanup(); window.dispatchEvent(new Event("account_made"));
  await Promise.resolve(); expect(next).toHaveBeenCalledTimes(1);
});
