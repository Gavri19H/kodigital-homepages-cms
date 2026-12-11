import { existsSync, readFileSync } from "node:fs";
import { afterAll, expect, it, vi } from "vitest";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-offers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { projectCheckout, validateCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const checkoutEntry = "part-checkout";
const exitEntry = "part-exit-offer";
const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
const content = checkoutEntry + "/content/";
const summary = content + "order-summary/";
const legal = content + "guarantee-and-legal/";
const methods = content + "payment-methods/";

// The W0 live copy stores no Checkout and no pop-up rule, so the proof row is the
// production projector's output for a Checkout with stored summary overrides.
function part(overrides: Partial<CheckoutProps> = {}) {
  const normalized = projectCheckout({ props: { source: { offer }, ...overrides } });
  return { type: "Checkout", question_id: "walk_checkout", ...normalized };
}
function unexpected(id: string): never {
  throw new Error("Unexpected binder read of " + id);
}
const live = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const liveRows = existsSync(live) ? (JSON.parse(readFileSync(live, "utf8")) as { content_json: string | null }[]) : [];

it("accounts for each Checkout and Exit offer control and explains missing owners", () => {
  const drawn = allControlsOf([checkoutEntry]);
  expect(drawn).toHaveLength(53);
  const pending = spec.pending.filter(id => id.startsWith(checkoutEntry + "/"));
  const covered = Object.entries(spec.bindings).filter(([id]) => id.startsWith(checkoutEntry + "/"))
    .flatMap(([id, binding]) => binding.kind === "widget" ? [...binding.covers] : [id]);
  expect([...covered, ...pending].sort()).toEqual([...drawn].sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  const exitIds = allControlsOf([exitEntry]);
  expect(exitIds).toHaveLength(33);
  const exitPending = spec.pending.filter(id => id.startsWith(exitEntry + "/"));
  // contract Exit offer rule addressing, L9a-40
  expect(spec.bindings[exitEntry + "/action/never-right-after-another-pop-up-was-declined"]).toMatchObject({
    owner: "quote-area:popups", path: "rules.$row.exit.never_right_after", key: "K9a-28",
  });
  const exitCovered = Object.entries(spec.bindings).filter(([id]) => id.startsWith(exitEntry + "/"))
    .flatMap(([id, binding]) => binding.kind === "widget" ? [...binding.covers] : [id]);
  expect([...exitCovered, ...exitPending].sort()).toEqual([...exitIds].sort());
  for (const id of exitPending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  expect(pending.length + exitPending.length).toBeLessThan(86);
});

it("passes the conformance checks on a real Checkout row and on the live copy", () => {
  const row = part({ texts: { total: "Total today" } });
  const sections = [...liveRows, { content_json: JSON.stringify({ components: [row] }) }];
  const problems = checkConformance({ catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS,
    widgets: inspectorWidgets(), liveSections: sections });
  expect(problems, formatProblems(problems)).toEqual([]);
});

it("opens and saves a stored Checkout untouched with changed:false and identical JSON", () => {
  const row = part({ texts: { total: "Total today", guarantee: "" }, show_save_line: false });
  const original = JSON.stringify(row);
  expect(validateCheckout(row)).toEqual([]);
  const state = load(row, { live: true });
  const result = collect(state, spec.bindings, unexpected, unexpected);
  expect(result.changed).toBe(false);
  expect(result.paths).toEqual([]);
  expect(JSON.stringify(result.record)).toBe(original);
  expect(validateCheckout(result.record as Record<string, unknown>)).toEqual([]);
});

it("changes exactly the touched summary line and the show-save tick", () => {
  const row = part();
  const totalId = summary + "total-line";
  const state = load(row, { live: true });
  touch(state, totalId);
  const changed = collect(state, spec.bindings, id => id === totalId ? "Pay today" : unexpected(id), unexpected);
  expect(changed.changed).toBe(true);
  expect(changed.paths).toEqual(["props.texts.total"]);
  expect((changed.record as typeof row).props.texts?.total).toBe("Pay today");
  expect(validateCheckout(changed.record as Record<string, unknown>)).toEqual([]);

  const tickId = summary + "show-what-they-save";
  const ticked = load(row, { live: true });
  touch(ticked, tickId);
  const off = collect(ticked, spec.bindings, id => id === tickId ? true : unexpected(id), unexpected);
  expect(off.paths).toEqual(["props.show_save_line"]);
  expect(validateCheckout(off.record as Record<string, unknown>)).toEqual([]);
});

it("binds the offer wallets as readonly facts and the offer link, with no stored key", () => {
  // FULL-FN: both read the product offer's own record (owner "product-offer", ruling C-22), still readonly and keyless.
  expect(spec.bindings[methods + "from-the-offer"]).toMatchObject({ kind: "readonly", owner: "product-offer" });
  expect(spec.bindings[methods + "layout"]).toMatchObject({ kind: "readonly", owner: "product-offer" });
  expect(spec.bindings[methods + "btns-6"]).toMatchObject({ kind: "link" });
  expect(spec.bindings[legal + "guarantee-line"]).toMatchObject({ key: "existing:props.texts.guarantee" });
});

// R6 P13 bound both payment-failure controls (was: pending with "stored key not found"): today's only failure behaviour
// shows read-only, and the load switch stores KR6-P13-11 (props.pay_look.load_on_open, absent = on).
it("binds the two payment-failure controls: a read-only failure behaviour and the KR6-P13-11 load switch", () => {
  expect(spec.bindings[checkoutEntry + "/action/if-payment-fails"]).toMatchObject({ kind: "readonly", describe: "p13-payment-fails" });
  expect(spec.bindings[checkoutEntry + "/action/load-the-payment-form-only-when-this-screen-opens"]).toMatchObject({
    kind: "widget", widget: "r6-p13", owns: ["props.pay_look.load_on_open"],
  });
  expect(ALL_KEYS.find(key => key.id === "KR6-P13-11")).toMatchObject({ path: "props.pay_look.load_on_open" });
  for (const suffix of ["action/if-payment-fails", "action/load-the-payment-form-only-when-this-screen-opens"]) {
    expect(spec.pending).not.toContain(checkoutEntry + "/" + suffix);
  }
});
