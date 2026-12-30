import { existsSync, readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterAll, expect, it, vi } from "vitest";
import { dynLibraryTiles } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { checkConformance, formatProblems } from "../src/admin/leadgen/inspector/conformance";
import { allControlsOf, entryForNode, inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { SPEC_FILES } from "../src/admin/leadgen/inspector/spec";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-offers";
import { inspectorWidgets } from "../src/admin/leadgen/inspector/widgets";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import type { ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { groups as typingGroups } from "../src/public/leadgen/dynamic/l2/hidden-typing";
import { group as buttonAction } from "../src/public/leadgen/dynamic/l4/button-action";
import { projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { dynComponents } from "../src/public/leadgen/dynamic/registry";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });
ensureDynamicRegistered();

const addon = "part-addon-offer";
const account = "part-create-account";
const app = "part-get-app";
const steps = addon + "/style/steps-on-top";
const messages = account + "/content/messages-6/messages";
const wait = account + "/action/wait-at-most";
const connectors = "quote-area:connectors";
const liveCopy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const sections: { content_json: string }[] = existsSync(liveCopy) ? JSON.parse(readFileSync(liveCopy, "utf8")) : [];

type Part = { type: string; props?: { mode?: string; show?: { payment?: boolean } }; children?: Part[] };
function oneTapParts(parts: Part[]): Part[] {
  return parts.flatMap(part => [
    ...(part.type === "Checkout" && part.props?.mode === "one_tap" ? [part] : []),
    ...oneTapParts(part.children ?? []),
  ]);
}
const storedAddons = sections.flatMap(row => oneTapParts(JSON.parse(row.content_json).components ?? []));

function unexpected(id: string): never {
  throw new Error("Unexpected binder callback for " + id);
}
function libraryAddon() {
  const tile = dynLibraryTiles().find(tile => tile.dataName === "checkout");
  if (!tile?.defaultProps) throw new Error("The registered checkout library tile must supply defaultProps.");
  // The mode selects the add-on inspector. Checkout requires a source, and one_tap accepts the paid offer.
  return { type: tile.defaultType, props: {
    ...structuredClone(tile.defaultProps), mode: "one_tap", source: { follow_payment: true },
  } };
}

interface Inspector {
  select(part: object): void;
  populate(entry: string, part: object): void;
  collect<T>(part: T): { record: T; changed: boolean };
  changes(): { control: string; path: string }[];
  collectOwners(): { owner: string; paths: string[] }[];
  saveOwners(): Promise<{ saved: string[]; failed: unknown[] }>;
  seedNewPart(type: string): Record<string, unknown>;
}

function panel(entry: string | string[], quoteId: number | null = null,
  request: (url: string, init?: RequestInit) => Promise<Response> = unexpected) {
  const entries = Array.isArray(entry) ? entry : [entry];
  const html = renderInspectorV2({ sectionPublicId: null, quoteId, live: true }, { entries });
  const document = miniDocument("<html><body>" + html + "</body></html>");
  const location = new URL("https://studio.example/admin/leadgen/sections/edit?inspector=2");
  const window = { addEventListener() {}, location, __LG_INSPECTOR__: undefined as unknown as Inspector };
  runInNewContext(inspectorClientScript(), { window, document, location, URLSearchParams, fetch: request, Event, console });
  return { document, client: window.__LG_INSPECTOR__ };
}

it("accounts for each target control exactly once and names its missing prerequisite when pending", () => {
  const target = allControlsOf([addon, account, app]);
  const ids = new Set(target);
  const claimed = Object.entries(spec.bindings).filter(([id]) => ids.has(id))
    .flatMap(([id, binding]) => binding.kind === "widget" ? [...binding.covers] : [id]);
  const pending = spec.pending.filter(id => ids.has(id));
  expect([...claimed, ...pending].sort()).toEqual([...target].sort());
  for (const id of pending) expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: \S/);
  // Slice P09 stores these two GetApp settings (KR6-P09-01 open_link_text, KR6-P09-02 arrange), so they are bound.
  for (const id of [app + "/content/open-the-app-link-text", app + "/style/arrange"]) {
    expect(pending).not.toContain(id);
    expect(claimed).toContain(id);
  }
  expect(spec.bindings[steps]).toMatchObject({ key: "K9a-29", path: "props.addon_look.steps_shown", seed: "drawn" });
  expect(spec.bindings[addon + "/style/more-placement/space-above-and-below-overrides-the-section-gap"])
    .toMatchObject({ key: "K6a-01" });
  expect(spec.bindings[messages]).toMatchObject({ kind: "widget", widget: "account-messages", owner: connectors,
    covers: [messages, wait], owns: ["plan[].cells[op=register].messages", "plan[].cells[op=register].wait_s"] });
});

it("runs checks 1–7 with the shipped specs, the copied sections and a projected one-tap Checkout", () => {
  const checkout = libraryAddon();
  // validateSectionContent requires each node in a stored section to have its own question_id.
  const node = { type: checkout.type, question_id: "add_extra", ...projectCheckout(checkout) };
  const row = { content_json: JSON.stringify({ components: [node] }) };
  const problems = checkConformance({ catalogue: CATALOGUE, specs: SPEC_FILES, keys: ALL_KEYS,
    widgets: inspectorWidgets(), liveSections: [...sections, row] });
  expect(problems, formatProblems(problems)).toEqual([]);
});

it.skipIf(!storedAddons.length)("round-trips every stored one-tap Checkout from the W0 copy", () => {
  const planCards = "part-plan-cards";
  const { client, document } = panel([addon, planCards]);
  for (const part of storedAddons) {
    const original = JSON.stringify(part);
    // WC-1 one-tap add-on route: payment hidden or shown, a stored one-tap opens as the add-on offer.
    const entry = addon;
    expect(entryForNode(part)).toBe(entry);
    client.select(part);
    expect(document.querySelector('[data-insp-entry="' + entry + '"]')!.hidden).toBe(false);
    const result = client.collect(part);
    expect(result.changed).toBe(false);
    expect(JSON.stringify(result.record)).toBe(original);
    expect(JSON.stringify(part)).toBe(original);
    expect(validateCheckout(result.record)).toEqual([]);
  }
});

it.each([
  ["tile", "Shown", "shown"], ["projected", "Hidden", "hidden"],
] as const)("opens the %s one-tap Checkout untouched, then writes only Steps on top", (version, caption, stored) => {
  const fromTile = libraryAddon();
  expect(validateCheckout(fromTile)).toEqual([]);
  const projected = { type: fromTile.type, ...projectCheckout(fromTile) };
  expect(validateCheckout(projected)).toEqual([]);
  const part = version === "tile" ? fromTile : projected;
  const before = JSON.stringify(part);
  expect(entryForNode(part)).toBe(addon);
  const { client, document } = panel(addon);
  client.select(part);
  document.querySelector('[data-insp-tab-btn="Style"]')!.click();
  const field = document.querySelector('[data-insp-control="' + steps + '"]')!;
  expect(field.closest("[data-insp-entry]")!.hidden).toBe(false);
  expect(field.closest("[data-insp-tab]")!.hidden).toBe(false);
  expect(field.closest("[data-insp-tab]")!.getAttribute("data-insp-tab")).toBe("Style");
  const unchanged = client.collect(part);
  expect(unchanged.changed).toBe(false);
  expect(JSON.stringify(unchanged.record)).toBe(before);
  expect(client.changes()).toEqual([]);
  field.querySelector('[data-insp-option="' + caption + '"]')!.click();
  const changed = client.collect(part);
  expect(client.changes()).toMatchObject([{ control: steps, path: "props.addon_look.steps_shown" }]);
  expect(changed).toEqual({ changed: true, record: { ...part, props: { ...part.props, addon_look: { steps_shown: stored } } } });
  expect(validateCheckout(changed.record)).toEqual([]);
  expect(JSON.stringify(part)).toBe(before);
});

it.each([["button-text", "button"], ["skip-text", "skip"]] as const)(
  "saves %s on the one-tap text override and keeps the other checkout fields", (suffix, key) => {
    const checkout = libraryAddon();
    const part = { ...checkout, props: { ...checkout.props, products: ["second", "first"], cross_unit: false,
      texts: { skip: "", button: "Add this extra", load_error: "Please try again" } } };
    const state = load(part, { live: true });
    const id = addon + "/content/" + suffix;
    touch(state, id);
    const edit = collect(state, spec.bindings, () => "Different wording", unexpected);
    expect(edit).toEqual({ changed: true, paths: ["props.texts." + key],
      record: { ...part, props: { ...part.props, texts: { ...part.props.texts, [key]: "Different wording" } } } });
    expect(validateCheckout(edit.record as typeof part)).toEqual([]);
    const clear = collect(state, spec.bindings, () => "", unexpected);
    const remaining: Partial<typeof part.props.texts> = { ...part.props.texts };
    delete remaining[key];
    expect(clear.record).toEqual({ ...part, props: { ...part.props, texts: remaining } });
    expect(validateCheckout(clear.record as typeof part)).toEqual([]);
  },
);

it("places Wait at most in Content and saves the register cell without changing the password question", async () => {
  const connectorId = "00000000-0000-4000-8000-000000000038";
  const original: ConnectorsArea = { v: 1, connectors: [{ id: connectorId, name: "App account", kind: "app_account",
    app_account: { base_url: "https://account.invalid" } }], plan: [{ moment: "email_given", cells: [
    { key: "profile", connector_id: connectorId, op: "profile", fields: [], event: "", rules: {} },
    { key: "signup", connector_id: connectorId, op: "register", fields: [], event: "",
      rules: { on_existing: "reset_password" }, messages: { taking_too_long: "Keep waiting" } },
  ] }] };
  let saved: ConnectorsArea | undefined;
  const path = "/api/admin/leadgen/dyn/l11/quotes/registration/connectors";
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/admin/leadgen/quotes/38" && !init?.method) return Response.json({ public_id: "registration" });
    if (url !== path) throw new Error("Unexpected owner request " + url);
    if (!init?.method) return Response.json(original, { headers: { ETag: '"v1"' } });
    expect(init.method).toBe("PUT");
    expect(new Headers(init.headers).get("If-Match")).toBe('"v1"');
    saved = JSON.parse(String(init.body)) as ConnectorsArea;
    expect(validateConnectorsForSave(saved)).toEqual([]);
    return Response.json(saved, { headers: { ETag: '"v2"' } });
  });
  const { client, document } = panel(account, 38, request);
  const password = { type: "FreeTextQuestion", question_id: "secret_field", internal_field: "secret_field",
    props: { dyn: { secret: true, hidden_typing: { show_hide: true, short_text: "Use a longer password", mismatch_text: "Try again" } } } };
  const before = JSON.stringify(password);
  expect(entryForNode(password)).toBe("part-free-text");
  client.populate(account, password);
  const messagePath = 'plan[0].cells[1].messages.signup_failed';
  await vi.waitFor(() => expect(document.querySelector('[data-account-path="' + messagePath + '"]')).toBeTruthy());
  const input = document.querySelector('[data-account-path="' + messagePath + '"]')!;
  const seconds = document.querySelector('[data-account-path="plan[0].cells[1].wait_s"]')!;
  expect(input.closest("[data-insp-control]")!.getAttribute("data-insp-control")).toBe(messages);
  expect(seconds.closest("[data-insp-control]")!.getAttribute("data-insp-control")).toBe(wait);
  expect(seconds.closest("[data-insp-tab]")!.getAttribute("data-insp-tab")).toBe("Content");
  expect(seconds.value).toBe("");
  expect(seconds.getAttribute("placeholder")).toBe("15");
  request.mockClear();
  expect(await client.saveOwners()).toEqual({ saved: [], failed: [] });
  expect(request).not.toHaveBeenCalled();
  input.value = "Try another email.";
  input.fire("input");
  document.querySelector('[data-insp-tab-btn="Content"]')!.click();
  expect(seconds.closest("[data-insp-tab]")!.hidden).toBe(false);
  seconds.value = "120";
  seconds.fire("input");
  expect(client.collectOwners()).toMatchObject([{ owner: connectors,
    paths: ["plan[].cells[op=register].messages", "plan[].cells[op=register].wait_s"] }]);
  const question = client.collect(password);
  expect(question.changed).toBe(false);
  expect(JSON.stringify(question.record)).toBe(before);
  const hidden = typingGroups.find(group => group.key === "hidden_typing")!;
  expect(hidden.validate(question.record.props.dyn.hidden_typing, question.record)).toEqual([]);
  expect(await client.saveOwners()).toEqual({ saved: [connectors], failed: [] });
  const expected = structuredClone(original);
  Object.assign(expected.plan[0]!.cells[1]!, { messages: { taking_too_long: "Keep waiting", signup_failed: input.value }, wait_s: 120 });
  expect(saved).toEqual(expected);
  expect(request).toHaveBeenCalledTimes(1);
});

const getApp = dynComponents().find(def => def.type === "GetApp");
it("keeps absent GetApp settings absent when an old record is opened", () => {
  const { client, document } = panel([app, "part-older"]);
  const old = { type: "GetApp", question_id: "download", props: { dyn: { button_action: {
    do: "link", links: { ios: "/ios", android: "/android", other: "/download" }, new_tab: false,
  } } } };
  const original = JSON.stringify(old);
  const entry = getApp ? app : "part-older";
  expect(entryForNode(old)).toBe(entry);
  client.select(old);
  expect(document.querySelector('[data-insp-entry="' + entry + '"]')!.hidden).toBe(false);
  const result = client.collect(old);
  expect(result.changed).toBe(false);
  expect(JSON.stringify(result.record)).toBe(original);
  expect(JSON.stringify(old)).toBe(original);
  expect(buttonAction.forTypes).toContain("GetApp");
  expect(buttonAction.validate(result.record.props.dyn.button_action, result.record)).toEqual([]);
  if (!getApp) expect(client.seedNewPart("GetApp")).toEqual({});
});

it.skipIf(!getApp)(
  "seeds a new GetApp with Both and With rating through its registered validator (NEEDS: L9a-29)", () => {
    const props = panel(app).client.seedNewPart("GetApp");
    expect(props).toMatchObject({ buttons_shown: "both", badge_look: "rating" });
    const part = { type: "GetApp", question_id: "store_badges", props };
    expect(getApp!.validate(part)).toEqual([]);
    const state = load(part, { live: false });
    touch(state, app + "/content/app-store-rating");
    const edit = collect(state, spec.bindings, () => "4.6", unexpected);
    expect(edit.paths).toEqual(["props.app_store_rating"]);
    expect(getApp!.validate(edit.record as typeof part)).toEqual([]);
  },
);
