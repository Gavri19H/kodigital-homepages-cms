import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-offers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { CHECKOUT_DEFAULTS, projectCheckout, validateCheckout, type CheckoutProps } from "../src/public/leadgen/dynamic/l9/model";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const entry = "part-plan-cards";
const fieldId = (suffix: string) => entry + "/" + suffix;
const widthId = fieldId("style/more-placement/width-in-its-row");
const layoutId = fieldId("style/layout");
// Canonical product offer id from dyn-l9-model.test.ts. Build the part with
// the production projector. The W0 section export has no stored Checkout.
const offer = "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV";
function checkout(overrides: Partial<CheckoutProps> = {}) {
  const normalized = projectCheckout({ props: { source: { offer }, ...overrides } });
  return { type: "Checkout", question_id: "walk_checkout", ...normalized };
}
function plans(overrides: Partial<CheckoutProps> = {}) {
  return checkout({
    show: { ...CHECKOUT_DEFAULTS.show, payment: false },
    products: ["four_week", "one_week"], picked_first: "four_week",
    items: { four_week: { name: "4 weeks of walking", badge: "Save" } },
    texts: { unit: "each day", plans_label: "Walking subscriptions" },
    timed_list: { list: "timer_discount" },
    ...overrides,
  });
}
function unexpected(id: string): never {
  throw new Error("Unexpected binder read of " + id);
}

it("resolves the stored Checkout show flags and the one-tap discriminator", () => {
  const regular = checkout();
  expect(regular.props.show).toEqual(CHECKOUT_DEFAULTS.show);
  expect(entryForNode({ type: regular.type })).toBe("part-checkout");
  expect(entryForNode({ type: regular.type, props: { source: regular.props.source } })).toBe("part-checkout");
  const cases = [
    [regular, "part-checkout"],
    [plans(), entry],
    [checkout({ mode: "one_tap" }), "part-addon-offer"],
    // WC-1 one-tap add-on route: a one-tap add-on with its payment panel hidden is the add-on offer.
    [checkout({ mode: "one_tap", show: plans().props.show }), "part-addon-offer"],
  ] as const;
  for (const [part, expected] of cases) {
    expect(validateCheckout(part)).toEqual([]);
    expect(entryForNode(part)).toBe(expected);
  }
});

it("accounts for all Plan cards controls, registers its widget, and checks the production bindings on a normalized row", () => {
  const drawn = allControlsOf([entry]);
  const row = plans();
  const visitorKeys = ALL_KEYS.filter(key => /^K9a-(0[1-9]|10|11)$/.test(key.id));
  const themeOnly = ["picked-plan", "old-price", "old-price-colour", "badge-colour"].map(name => fieldId("style/" + name));
  const deferred = new Set([
    ...visitorKeys.flatMap(key => key.backs), ...themeOnly, fieldId("animation/plans-come-in"),
  ]);
  const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
  const registryProbe = validateCheckout({ ...row, props: { ...row.props, plan_cards_look: {} } });
  if (registryProbe.some(issue => issue.path === "props.plan_cards_look")) {
    expect(pending).toEqual(expect.arrayContaining(visitorKeys.flatMap(key => key.backs)));
  }
  for (const id of themeOnly) {
    const partKey = ALL_KEYS.some(key => (key.record === "part" || key.record === "part-type:Checkout") && key.backs.includes(id));
    if (!partKey) expect(pending, id).toContain(id);
  }
  for (const id of pending) {
    expect(deferred.has(id), id).toBe(true);
    expect(spec.pendingReasons?.[id], id).toMatch(/\S/);
  }
  const covered = Object.entries(spec.bindings).filter(([id]) => id.startsWith(entry + "/"))
    .flatMap(([id, binding]) => binding.kind === "widget" ? [...binding.covers] : [id]);
  expect([...covered, ...pending].sort()).toEqual([...drawn].sort());
  expect(spec.bindings[fieldId("content/warnings-on-this-part")]).toMatchObject({ kind: "readonly", source: "check" });
  expect(inspectorWidgets().find(widget => widget.id === "checkout")?.source).toEqual({ kind: "dyn-group", groupKey: "checkout" });
  expect(spec.bindings[fieldId("content/offer-from")]).toMatchObject({
    kind: "widget", widget: "checkout",
    covers: expect.arrayContaining([fieldId("content/plans-shown"), fieldId("action/discount-while-a-timer-runs")]),
  });
  const problems = checkConformance({ catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS,
    widgets: inspectorWidgets(), liveSections: [{ content_json: JSON.stringify({ components: [row] }) }] });
  expect(problems, formatProblems(problems)).toEqual([]);
});

it("preserves the serialized Checkout on open, changes only the chosen layout, and clears the explicit override", () => {
  const part = plans();
  const original = JSON.stringify(part);
  const state = load(part, { live: true });
  const unchanged = collect(state, spec.bindings, unexpected, unexpected);
  expect(unchanged.changed).toBe(false);
  expect(unchanged.paths).toEqual([]);
  expect(JSON.stringify(unchanged.record)).toBe(original);
  expect(validateCheckout(unchanged.record as Record<string, unknown>)).toEqual([]);

  touch(state, layoutId);
  const change = collect(state, spec.bindings, id => id === layoutId ? "Tabs" : unexpected(id), unexpected);
  const expected = { ...part, props: { ...part.props, plans_look: "tabs" } };
  expect(change).toEqual({ record: expected, changed: true, paths: ["props.plans_look"] });
  expect(validateCheckout(change.record as Record<string, unknown>)).toEqual([]);
  const reopened = load(change.record, { live: true });
  touch(reopened, layoutId);
  const cleared = collect(reopened, spec.bindings, id => id === layoutId ? "Funnel default" : unexpected(id), unexpected);
  const { plans_look, ...inherited } = expected.props;
  expect(cleared).toEqual({ record: { ...part, props: inherited }, changed: true, paths: ["props.plans_look"] });
  expect(validateCheckout(cleared.record as Record<string, unknown>)).toEqual([]);
  expect(projectCheckout(cleared.record as Record<string, unknown>).props.plans_look).toBe(CHECKOUT_DEFAULTS.plans_look);
  expect(JSON.stringify(part)).toBe(original);
});

it("maps the catalogue price choices and preserves an explicit off tick through an unrelated edit", () => {
  const part = checkout({ show: plans().props.show, cross_unit: false });
  const price = fieldId("style/price-shown");
  const cross = fieldId("style/cross-out-the-old-unit-price-too");
  const state = load(part, { live: true });
  touch(state, price);
  for (const [option, stored] of [["Per week", "per_week"], ["Total", "total"]] as const) {
    const changed = collect(state, spec.bindings, () => option, unexpected);
    expect(changed).toEqual({
      record: { ...part, props: { ...part.props, price_shown: stored } }, changed: true, paths: ["props.price_shown"],
    });
    expect(validateCheckout(changed.record as Record<string, unknown>)).toEqual([]);
  }
  const perDay = collect(state, spec.bindings, () => "Per day", unexpected);
  expect(perDay.paths).toEqual(["props.price_shown"]);
  expect(perDay.record).not.toHaveProperty("props.price_shown");
  expect(projectCheckout(perDay.record as Record<string, unknown>).props.price_shown).toBe("per_day");

  const tick = load(part, { live: true });
  touch(tick, cross);
  expect(collect(tick, spec.bindings, () => true, unexpected)).toEqual({
    record: { ...part, props: { ...part.props, cross_unit: true } }, changed: true, paths: ["props.cross_unit"],
  });
  expect(collect(tick, spec.bindings, () => false, unexpected)).toEqual({ record: part, changed: false, paths: [] });
});

interface Inspector {
  select(part: object): void;
  collect(part: object): { record: Record<string, unknown>; changed: boolean };
  action(name: string, handler: (ctx: { record: object; controlId: string; caption: string }) => void): void;
  studio?: { selected(): object; state(): { content: { components: object[] }; public_id: string | null;
    answer_maps: unknown[] }; afterModelChange(): void };
}
async function openPlans(part: object, island: Record<string, unknown> = {}, versions?: readonly string[]) {
  ensureDynamicRegistered();
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2");
  const sectionId = versions ? "lgs_01ARZ3NDEKTSV4RRFFQ69G5FAV" : null;
  const html = renderInspectorV2({ quoteId: null, sectionPublicId: sectionId, live: true }, { entries: [entry] });
  const document = miniDocument("<html><head></head><body>" + html + "</body></html>");
  const window = { location, __LG_INSPECTOR__: undefined as unknown as Inspector, __LG_STUDIO_DYN__: {
    _groups: {} as Record<string, unknown>, group(id: string, impl: unknown) { this._groups[id] = impl; },
  } };
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    if (versions && url === "/api/admin/leadgen/sections/" + sectionId + "/usage" && (init?.method ?? "GET") === "GET") {
      return Response.json({ usage: { variants: versions.map(variant_label => ({ variant_label })) } });
    }
    if (url !== "/api/admin/leadgen/dyn/l8/checkout-sources" || (init?.method ?? "GET") !== "GET") {
      throw new Error("Unexpected editor request " + url);
    }
    return Response.json({ auctions: [], offers: [{ id: offer, name: "Walking plans", products: [
      { key: "one_week", name: "One week", addon: false }, { key: "four_week", name: "Four weeks", addon: false },
    ], price_lists: [{ key: "timer_discount", name: "Timer discount", kind: "extra" }] }] });
  });
  const state = { content: { components: [part] }, public_id: sectionId, answer_maps: [] };
  const scope = { window, document, location, URLSearchParams, Event, console, fetch, mediaSrc: mediaUrl, state, ...island };
  runInNewContext(dynInspectorGroups().find(group => group.key === "checkout")!.script, scope);
  runInNewContext(inspectorClientScript(), scope);
  const client = window.__LG_INSPECTOR__;
  client.studio = { selected: () => part, state: () => state, afterModelChange: vi.fn() };
  client.select(part);
  await new Promise(resolve => setImmediate(resolve));
  const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
  expect(panel.hidden).toBe(false);
  return { client, panel, fetch, field: (id: string) => panel.querySelector('[data-insp-control="' + id + '"]')! };
}

it("opens a valid custom row width as inline pixels, preserves optional data, and replaces only the width", async () => {
  const part = { ...plans(), layout: { align: "center", width: { custom_px: 360 } } };
  expect(validateSectionContent({ components: [part] }).errors).toEqual([]);
  const before = JSON.stringify(part);
  const { client, field, fetch } = await openPlans(part);
  const rowWidth = field(widthId);
  expect(rowWidth.querySelector("[data-insp-custom-kept]")).toBeNull();
  expect(rowWidth.querySelectorAll("[data-exact-custom]")).toHaveLength(1);
  expect(rowWidth.querySelector("[data-exact-custom]")?.getAttribute("aria-pressed")).toBe("true");
  expect(rowWidth.querySelector('[data-inline-key="width"]')?.value).toBe("360");
  expect(field(layoutId).querySelector('[aria-pressed="true"]')!.textContent).toContain("Funnel default");
  const untouched = client.collect(part);
  expect(untouched.changed).toBe(false);
  expect(JSON.stringify(untouched.record)).toBe(before);
  expect(validateCheckout(untouched.record)).toEqual([]);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/api/admin/leadgen/dyn/l8/checkout-sources"]);
  field(widthId).querySelector('[data-insp-option="Medium"]')!.click();
  const changed = client.collect(part);
  expect(changed).toEqual({ changed: true, record: { ...part, layout: { ...part.layout, width: "m" } } });
  expect(validateSectionContent({ components: [changed.record] }).errors).toEqual([]);
  expect(validateCheckout(changed.record)).toEqual([]);
  expect(JSON.stringify(part)).toBe(before);
});

it("edits Unit text in its catalogue field and retains the other plan wording and unpaired discount", async () => {
  const part = plans();
  const { client, field } = await openPlans(part);
  const discount = field(fieldId("action/discount-while-a-timer-runs"));
  expect(discount.closest("[data-insp-tab]")!.getAttribute("data-insp-tab")).toBe("Action");
  expect(discount.querySelector('[role="status"]')!.textContent).toContain("Pick a timer");
  expect(discount.querySelectorAll("option").map(o => o.textContent)).toContain("Waiting for a timer");
  const unit = field(fieldId("content/unit-text"));
  expect(unit.closest("[data-insp-tab]")!.getAttribute("data-insp-tab")).toBe("Content");
  const input = unit.querySelector("textarea, input")!;
  expect(unit.querySelector("[data-dyn-var-target]")).toBeTruthy();
  expect(input.value).toBe(part.props.texts!.unit);
  input.value = "each week";
  input.fire("input");
  const result = client.collect(part);
  expect(result).toEqual({ changed: true, record: {
    ...part, props: { ...part.props, texts: { ...part.props.texts, unit: "each week" } },
  } });
  expect(validateCheckout(result.record)).toEqual([]);
});

it("populates the Plans shown columns from the selected offer and saves a single plan's edited badge", async () => {
  const part = plans();
  const { client, field } = await openPlans(part);
  // Source lists arrive asynchronously. Reopen with the cached offer in the
  // headless DOM, which does not deliver browser mutation notifications.
  client.select(part);
  const table = field(fieldId("content/plans-shown"));
  expect(table.querySelectorAll("th").map(th => th.textContent)).toEqual([
    "Show", "Plan", "Name shown", "Line under the name", "Badge", "Ribbon",
  ]);
  const rows = table.querySelectorAll("[data-plan-key]");
  expect(rows).toHaveLength(2);
  const fourWeeks = table.querySelector('[data-plan-key="four_week"]')!;
  expect(fourWeeks.children[1]!.textContent).toBe("Four weeks");
  const badge = fourWeeks.querySelectorAll("td")[4]!.querySelector("textarea, input")!;
  expect(badge.value).toBe("Save");
  badge.value = "New badge";
  badge.fire("input");
  const updated = client.collect(part);
  expect(updated).toEqual({ changed: true, record: {
    ...part, props: { ...part.props, items: { ...part.props.items,
      four_week: { ...part.props.items!.four_week, badge: "New badge" } } },
  } });
  expect(validateCheckout(updated.record)).toEqual([]);
});

it("saves a reordered product list while preserving a retired product at its existing index", async () => {
  const part = plans({ products: ["four_week", "retired", "one_week"] });
  const { client, field } = await openPlans(part);
  client.select(part);
  const table = field(fieldId("content/plans-shown"));
  const rows = () => table.querySelectorAll("[data-plan-key]");
  expect(rows().map(row => row.getAttribute("data-plan-key"))).toEqual(["four_week", "one_week"]);
  expect(rows()[0]!.getAttribute("draggable")).toBe("true");
  rows()[0]!.fire("dragstart");
  rows()[1]!.fire("drop");
  expect(rows().map(row => row.getAttribute("data-plan-key"))).toEqual(["one_week", "four_week"]);
  const updated = client.collect(part);
  expect(updated).toEqual({ changed: true, record: {
    ...part, props: { ...part.props, products: ["one_week", "retired", "four_week"] },
  } });
  expect(validateCheckout(updated.record)).toEqual([]);
});

it("hides one known plan without dropping retired products or disturbing the explicit order", async () => {
  const part = plans({ products: ["four_week", "retired", "one_week"], picked_first: "retired", most_popular: "retired",
    picked_first_by_variant: [{ label: "A", product: "retired" }] });
  const { client, field } = await openPlans(part, {}, ["A"]);
  client.select(part);
  const row = field(fieldId("content/plans-shown")).querySelector('[data-plan-key="one_week"]')!;
  const visible = row.querySelector('input[type="checkbox"]')!;
  expect(visible.checked).toBe(true);
  visible.checked = false;
  visible.fire("change");
  const result = client.collect(part);
  expect(result).toEqual({ changed: true, record: {
    ...part, props: { ...part.props, products: ["four_week", "retired"] },
  } });
  expect(validateCheckout(result.record)).toEqual([]);
});

it("keeps unsaved picture descriptions attached to their plan when the operator switches rows", async () => {
  const part = plans({ items: {
    four_week: { name: "Four weeks", media: "2026/12/walk.webp", media_alt: "A walk" },
    one_week: { name: "One week", media: "2026/12/steps.webp", media_alt: "Steps" },
  } });
  const { client, field } = await openPlans(part);
  client.select(part);
  const table = field(fieldId("content/plans-shown"));
  const pick = (key: string) => table.querySelector('[data-plan-key="' + key + '"]')!.querySelector("button")!.click();
  const description = () => field(fieldId("content/one-plan-more-settings-4-week/picture-description")).querySelector("input")!;
  expect(description().value).toBe("A walk");
  description().value = "Woodland walk";
  description().fire("input");
  pick("one_week");
  expect(description().value).toBe("Steps");
  pick("four_week");
  expect(description().value).toBe("Woodland walk");
  const updated = client.collect(part);
  expect(updated).toEqual({ changed: true, record: {
    ...part, props: { ...part.props, items: { ...part.props.items,
      four_week: { ...part.props.items!.four_week, media_alt: "Woodland walk" } } },
  } });
  expect(validateCheckout(updated.record)).toEqual([]);
});

it("changes the plan note condition without reordering its existing A/B version list", async () => {
  const note = { versions: ["B", "A"], other_than: "four_week" };
  const part = plans({ items: { four_week: { note: "Walk together", note_when: note } } });
  const { client, field, fetch } = await openPlans(part, {}, ["A", "B"]);
  client.select(part);
  expect(fetch.mock.calls.map(([url]) => url)).toContain("/api/admin/leadgen/sections/lgs_01ARZ3NDEKTSV4RRFFQ69G5FAV/usage");
  const versions = field(fieldId("content/per-a-b-version/versions")).querySelector("tbody")!;
  expect(versions.querySelectorAll("tr").map(row => row.children[0]!.textContent)).toEqual(["A", "B"]);
  const select = field(fieldId("content/one-plan-more-settings-4-week/another-plan-than")).querySelector("select")!;
  expect(select.value).toBe("four_week");
  select.value = "one_week";
  select.fire("change");
  const result = client.collect(part);
  expect(result).toEqual({ changed: true, record: {
    ...part, props: { ...part.props, items: { four_week: { ...part.props.items!.four_week,
      note_when: { ...note, other_than: "one_week" } } } },
  } });
  expect(validateCheckout(result.record)).toEqual([]);
});

it("edits an A/B row in place and restores its original bytes when the first product is reselected", async () => {
  const saved = [{ label: "A", product: "four_week" }, { label: "B", product: "one_week" }];
  const part = plans({ picked_first_by_variant: saved });
  const original = JSON.stringify(part);
  const { client, field } = await openPlans(part, {}, ["A", "B"]);
  client.select(part);
  const body = field(fieldId("content/per-a-b-version/versions")).querySelector("tbody")!;
  const row = body.querySelectorAll("tr").find(item => item.children[0]!.textContent === "A")!;
  const input = row.querySelector("select")!;
  expect(input.value).toBe("four_week");
  input.value = "one_week";
  input.fire("change");
  const changed = client.collect(part);
  expect(changed).toEqual({ changed: true, record: {
    ...part, props: { ...part.props, picked_first_by_variant: [{ label: "A", product: "one_week" }, saved[1]] },
  } });
  expect(validateCheckout(changed.record)).toEqual([]);
  input.value = "four_week";
  input.fire("change");
  const reverted = client.collect(part);
  expect(reverted.changed).toBe(false);
  expect(JSON.stringify(reverted.record)).toBe(original);
});

it("dispatches each funnel-default action from its own button without touching the part", async () => {
  const part = plans();
  const { field, client } = await openPlans(part);
  // FULL-FH: Saved looks is the M01 saved-looks widget (spec/std/M01.ts MORE_ENTRIES), not an action with no handler.
  const looks = field(fieldId("content/advanced/saved-looks"));
  expect(looks.querySelector("[data-m01-apply]")!.textContent).toBe("Apply a saved look");
  expect(looks.querySelector("[data-m01-save]")!.textContent).toBe("Save this look");
  expect(looks.querySelectorAll("[data-insp-action]")).toHaveLength(0);
  const rows = [
    ["style/look-for-the-whole-funnel", [
      ["Set as default", "look-funnel-default"], ["Restore default", "look-funnel-reset"],
    ]],
  ] as const;
  const calls: string[] = [];
  for (const [suffix, expected] of rows) {
    const buttons = field(fieldId(suffix)).querySelectorAll("button");
    expect(buttons.map(button => [button.textContent, button.getAttribute("data-insp-action")])).toEqual(expected);
    for (const [caption, action] of expected) {
      client.action(action, ctx => {
        expect(ctx.caption).toBe(caption === "Set as default" ? "Use this look for every part of this kind" : "Back to the funnel default");
        expect(ctx.record).toBe(part);
        expect(ctx.controlId).toBe(fieldId(suffix));
        calls.push(action);
      });
    }
    for (const button of buttons) button.click();
  }
  expect(calls).toEqual(["look-funnel-default", "look-funnel-reset"]);
  expect(client.collect(part)).toEqual({ record: part, changed: false });
});

it("dispatches the Height and Side by side chips through the Studio placement actions", async () => {
  const part = plans();
  const next = { ...checkout(), question_id: "next_checkout" };
  const list = [part, next];
  const height = vi.fn(), join = vi.fn();
  const { field } = await openPlans(part, {
    findRef: (id: string) => ({ node: list.find(node => node.question_id === id), list,
      index: list.findIndex(node => node.question_id === id) }),
    nodeRowId: () => null, joinRowBeside: join, setHeightPreset: height, isSizeConsumingType: () => false,
  });
  const heightButtons = field(fieldId("style/more-placement/height")).querySelectorAll('[data-insp-action="plan-height"]');
  expect(heightButtons.map(button => button.textContent)).toEqual(["Auto", "Small", "Medium", "Large", "Custom"]);
  heightButtons[2]!.click();
  expect(height).toHaveBeenCalledWith("medium");
  const beside = field(fieldId("style/more-placement/side-by-side-with-the-next-part"));
  const chips = beside.querySelectorAll('[data-insp-action="plan-side-by-side"]');
  expect(chips.map(button => button.textContent)).toEqual(["No", "Yes (max 3)"]);
  chips[1]!.click();
  expect(join).toHaveBeenCalledOnce();
  expect([
    [part.question_id, next.question_id, "left"], [next.question_id, part.question_id, "right"],
  ]).toContainEqual(join.mock.calls[0]);
});
