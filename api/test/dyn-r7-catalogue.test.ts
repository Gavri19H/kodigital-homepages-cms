import { chromium } from "playwright";
import { existsSync, writeFileSync } from "node:fs";
import { behaviour } from "./helpers/catalogue-behaviour";
import { clearPlanCache } from "../src/public/leadgen/dynamic/l10/server/plans";
import { serverOutcome } from "./helpers/catalogue-server";
import type { Scenario } from "./helpers/catalogue-scenario";
import { isDeepStrictEqual } from "node:util";
import { it, expect, vi } from "vitest";
import { bindings, controls, parts, sample, scalar, get, type Data } from "./helpers/catalogue-edits";
import * as dom from "./helpers/mini-dom";
import { widgets, panel } from "./helpers/catalogue-widgets";
import { applyDynamicSectionRules, toPublicComponent, type PublicSectionConfig } from "../src/public/leadgen/config-dto";
import { evaluateComponents } from "../src/public/leadgen/runtime/dependencies";
import type { LgComponentConfig } from "../src/public/leadgen/runtime/state";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { formEdit, set } from "./helpers/catalogue-forms";
import { lookPaths, lookUnitsFor } from "../src/public/leadgen/dynamic/r6-m02/look-units";
import { applyPartLooksToNode } from "../src/public/leadgen/dynamic/r6-m02/looks";
import { lookIssues } from "../src/public/leadgen/dynamic/r6-m02/routes";
import { independentPanel } from "./helpers/catalogue-panels";
import { openCatalogue } from "./helpers/catalogue-store";
import { visitor } from "./helpers/catalogue-page";
import { openVisitorBrowser } from "./helpers/catalogue-browser";
import behaviourCases from "./fixtures/catalogue-behaviour.json";
import runtimeCases from "./fixtures/catalogue-runtime.json";

const hasBrowser = existsSync(chromium.executablePath());

// Search, previews, computed totals and copy dialogs inside the legacy
// panels share the form's ownership declaration but have no field of their own.
const auxiliary = new Set([
  "found", "total", "whole-row-or-column", "pop-up-moments", "btns-19", "every-cell-that-will-be-copied",
  "btns-4", "lists-from-stripe-paypro-and-the-app", "variables-from-quote", "try-a-date", "try-a-value",
  "notes", "find-a-value", "example",
]);

const json = (value: unknown) => JSON.parse(JSON.stringify([value]));
type Channel = "html" | "css" | "dom" | "runtime" | "storage";
type Result = { id: string; key: string; option?: string; destination: string; channel: Channel; owner: string };

// Projection into lg-config is necessary for behaviour, but cannot stand in
// for an observed drawing. Pin these separately so a missing HTML attribute,
// CSS declaration or client-side effect fails on the exact control and look.
function checkDelivery(rows: Result[], excluded: string[], checked: ReadonlySet<string>, withBrowser: boolean) {
  const byId = new Map<string, Result[]>();
  for (const row of rows) {
    const group = byId.get(row.id) ?? [];
    group.push(row);
    byId.set(row.id, group);
  }
  const runtime: Record<string, number | string[]> = {};
  const storage: Record<string, number> = {};
  const hidden: string[] = [];
  let drawn = 0;
  for (const [id, group] of byId) {
    const privateEdits = group.filter(r => r.channel === "storage");
    if (privateEdits.length) {
      for (const { owner, destination } of privateEdits) {
        const internal = owner === "part" ? /^props\.dyn\.(?:name$|picture_(?:set|ai)\.)/.test(destination)
          : owner === "quote-area:variables" ? /^(?:calcs\.0\.label|timers\.0\.label|samples\.)/.test(destination)
          : owner === "theme" ? destination === "name"
          : owner === "section" ? /^(?:section_name$|activity$|vertical$|answer_maps\.)/.test(destination)
          : ["lead-offer", "product-offer", "traffic-split", "offer", "quote-area:connectors",
             "quote-area:check_preferences", "quote-area:p15-board", "quote-area:p15-lander",
             "quote-area:p15-arm", "quote-area:p15-test-kind"].includes(owner);
        if (!internal) hidden.push(id + " dropped at " + destination);
      }
      const owner = privateEdits[0]!.owner;
      storage[owner] = (storage[owner] ?? 0) + 1;
      continue;
    }
    const deferred = group.filter(r => r.channel === "runtime");
    if (deferred.length === 0) { drawn++; continue; }
    // Count where every variant requires runtime data. For partly visible
    // controls retain the particular kinds and looks that need it.
    runtime[id] = deferred.length === group.length ? deferred.length :
      deferred.map(r => r.key + (r.option ? " / " + r.option : "")).sort();
  }
  expect(hidden).toEqual([]);
  // New part controls must produce a drawing under every compatible look.
  for (const [id, binding] of Object.entries(bindings)) {
    if (binding.kind !== "scalar" || !(binding.key.startsWith("KR7-PART-") || id === "part-subheadline/style/exact-size")) continue;
    const group = byId.get(id);
    expect(group?.length, id).toBeGreaterThan(0);
    for (const row of group!) expect(["html", "css", "dom"], id + " " + row.key).toContain(row.channel);
  }

  expect(storage).toEqual({
    "quote-area:variables": 3,
    "quote-area:p15-test-kind": 1,
    "quote-area:p15-arm": 2,
    "quote-area:p15-lander": 1,
    "quote-area:p15-board": 3,
    "quote-area:check_preferences": 1,
    "part": 9,
    "section": 24,
    "quote-area:connectors": 23, // F4 (CR-S7-3): + the Pixel tab's Platform, Name, Script address and Pixel ID
    "lead-offer": 84,
    "product-offer": 44,
    "traffic-split": 44,
    "offer": 2,
    "theme": 1
  });
  // 9545 + 39 (Big number's new look "Number and tiles") + 69 (the number question's look "Big number"): each look is tried with every setting of its part.
  // + 9: Loading steps' three new settings (words above or under the bar, the percent bold and dark, an exact bar height), each in its three looks.
  // T308 turns three Height actions into stored, drawn settings. T133
  // presents Reference ID as a read-only widget in Name.
  for (const part of ["checkout", "get-app", "plan-cards"]) {
    const id = "part-" + part + "/style/more-placement/height";
    expect(byId.get(id)?.map(row => row.channel), id).toEqual([expect.stringMatching(/^(html|css|dom)$/)]);
  }
  expect(excluded).toContain("fn-board/name/reference-id");
  expect({ checked: checked.size, kept: byId.size, cases: rows.length, otherWidgets: excluded.length })
    .toEqual({ checked: 2999, kept: 2999, cases: 9665, otherWidgets: 276 });
  if (!withBrowser) return;
  // T62: the old unit price stands only once the card company has named the regular one, so its switch needs the visitor's page.
  expect(runtime).toEqual(runtimeCases);
  expect({
    checked: checked.size, kept: byId.size, drawn, runtime: Object.keys(runtime).length,
    cases: rows.length, otherWidgets: excluded.length,
  }).toEqual({ checked: 2999, kept: 2999, drawn: 2207, runtime: 550, cases: 9665, otherWidgets: 276 });
}

function output(before: ReturnType<typeof visitor>, after: ReturnType<typeof visitor>): Channel {
  if (before.html !== after.html) return "html";
  if (before.css !== after.css) return "css";
  return isDeepStrictEqual(json(before.data), json(after.data)) ? "storage" : "runtime";
}

// Visit each leaf, including the secondary controls of compound bindings.
// A fresh panel per entry keeps inspector state out of the next part.
it("keeps catalogue edits through Studio collection, admin save, reload and server rendering", async () => {
  await checkCatalogue(false);
}, 180_000);

it.skipIf(!hasBrowser)("keeps catalogue edits through Studio collection, admin save, reload and visitor rendering", async () => {
  await checkCatalogue(true);
}, 180_000);

async function checkCatalogue(withBrowser: boolean) {
  // Each sweep must observe the initial request to the plan service.
  clearPlanCache();
  const db = await openCatalogue();
  const browser = withBrowser ? await openVisitorBrowser() : undefined;
  const rows: Result[] = [];
  const outcomes: Record<string, { key: string; check: string; via: "server" | "chromium" }> = {};
  const blocked: string[] = [];
  const network = vi.spyOn(globalThis, "fetch").mockImplementation(async () => {
    blocked.push("unexpected request");
    throw Error("Network disabled");
  });
  async function demonstrate(test: Scenario, saved: Data) {
    if (outcomes[test.id]) return;
    if (test.key === "NameFieldsGroup" && test.destination === "props.pattern_preset") {
      // Preserve the historical "letters" round trip above. The actual switch
      // uses a separate preset, which also accepts hyphens and apostrophes.
      const edit = panel("part-name")(test.id, widgets.get(test.id)!, test.node);
      expect(edit.expected).toBe("letters_hyphen_apostrophe");
      saved = await db.save(test.owner, edit.record, test.destination);
      expect(get(saved, test.destination)).toBe(edit.expected);
      test = { ...test, record: saved };
    }
    const result = await serverOutcome(test, saved, db);
    if (result) outcomes[test.id] = { key: test.key, via: "server", check: result };
    else if (browser && ["part", "section", "quote-area:flow", "quote-area:popups", "quote-area:popup-rule", "quote-area:progress",
      "quote-area:variables", "quote-area:p13-paywall-checkout", "quote-area:r6-p14", "quote-area:connectors"].includes(test.owner)) {
      const proof = behaviour(test, await browser.compare(test));
      if (proof) outcomes[test.id] = { key: test.key, via: "chromium", check: proof };
    }
  }
  const errors: string[] = [];
  const excluded: string[] = [];
  const checked = new Set<string>();
  const looksByKey = new Map<string, Array<{ path: string; value: unknown; option: string }>>();
  const defaults: Array<{ id: string; entry: string; key: string }> = [];
  const pairs: Array<{ id: string; key: string; before: Data; after: Data; destination: string; expected: unknown }> = [];
  // T335.3 dispatches height picks from widget slots. T317 removes
  // inherited dots on repopulation. Supply those DOM methods for this sweep.
  const makeDocument = dom.miniDocument;
  const widgetDocument = vi.spyOn(dom, "miniDocument").mockImplementation(html => {
    const doc = makeDocument(html);
    for (const slot of doc.querySelectorAll("[data-insp-widget-slot]")) {
      Object.assign(slot, { dispatchEvent: (event: Event) => !slot.fire(event.type).defaultPrevented });
    }
    const create = doc.createElement;
    doc.createElement = tag => {
      const node = create(tag);
      return Object.assign(node, { remove: () => { node.parentNode?.removeChild(node); } });
    };
    return doc;
  });
  let ui: ReturnType<typeof panel> | undefined, previous = "";
  try {
    for (const c of controls) {
      const b = widgets.get(c.id) ?? bindings[c.id];
      if (!b) throw Error("Unbound control " + c.id);
      if (b.kind !== "scalar" && b.kind !== "widget") continue;
      const entry = c.id.split("/")[0]!;
      const legacy = b.kind === "widget" && b.widget === "offers-legacy";
      const owner = legacy && entry === "scr-lead-offer" ? "lead-offer" :
        legacy && entry === "scr-product-offer" ? "product-offer" :
        legacy && entry === "scr-traffic-split" ? "traffic-split" : b.owner ?? "part";
      if (b.kind === "widget" && b.widget === "r6-m02") {
        checked.add(c.id);
        for (const key of parts(entry, b)) defaults.push({ id: c.id, entry, key });
        continue;
      }
      const panelEdit = b.kind === "widget" && !b.owns.length ? independentPanel(c.id, b) : undefined;
      // A command can open a different editor without owning a stored
      // field here. Keep the inventory visible and separate from writes.
      if (b.kind === "widget" && ((!b.owns.length && !panelEdit && !c.id.startsWith("part-picture/style/exact-")) ||
          c.id.startsWith("part-car/content/try-it/") ||
          (legacy && auxiliary.has(c.id.split("/").at(-1)!)))) {
        excluded.push(c.id);
        continue;
      }
      checked.add(c.id);
      const keys = owner === "part" ? parts(entry, b) : [owner];
      if (!keys.length) errors.push(c.id + " has no target");
      const looks = owner === "part" && (c.id.endsWith("/look") || b.kind === "scalar" && b.path.endsWith(".look"));
      const choices = looks ? b.kind === "scalar"
        ? b.valueMap?.filter(v => v.stored !== undefined && v.option !== b.absentOption).map(v => v.option)
        : c.options?.map(o => o.label)
        : c.id === "part-picture/style/width" ? ["Small", "Edge to edge"]
        : c.id.endsWith("/style/column-width") ? ["Inside padding", "Edge to edge"] : undefined;
      for (const key of keys) for (const option of choices?.length ? choices : [undefined]) {
        const context = [c.id, key, option].filter(Boolean).join(" ");
        try {
          const node: Data = owner === "part" ? sample(key, entry) : db.initial(owner, b.kind === "scalar" ? b.path : b.owns[0] ?? "");
          if (b.kind === "widget" && owner === "quote-area:connectors") {
            const leaf = c.id.split("/").at(-1)!;
            const kind = b.widget === "account-messages" || ["action-app-account-cells", "existing-accounts"].includes(leaf)
              ? "app_account" : leaf === "conversion-label" ? "google_ads" :
              ["pixels", "browser-pixel-only-no-server-copy", "only-when-the-browser-pixel-fired"].includes(leaf) ? "facebook" : "web";
            Object.assign(node, db.initial(owner, "connectors.0." + kind));
          }
          let edit;
          if (b.kind === "scalar") {
            if (option) {
              const path = (b.typePaths?.[node.type] ?? b.path).split(".");
              const prop = path.pop()!;
              const parent = path.length ? get(node, path.join(".")) : node;
              if (parent) delete parent[prop];
              if (option === "Big score") node.props.show = "stars_avatar";
              if (option === "Full-screen photo") node.props.look = "card";
            }
            edit = scalar(c, b, node, option);
          } else {
            edit = panelEdit ? panelEdit(node) : formEdit(c.id, b, node, looks ? option : undefined);
            if (!edit) {
              if (previous !== entry) { ui = panel(entry); previous = entry; }
              edit = ui!(c.id, b, node, option);
            }
          }
          const { destination, expected, record } = edit;
          if (isDeepStrictEqual(get(node, destination), expected)) throw Error("Unchanged " + destination);
          const saved = await db.save(owner, record, destination);
          if (c.id === "theme-frame/redirect/btns-19") {
            // F1 (758dec9dbe): the earlier Redirect corners edit belongs to
            // the funnel look. GET projects it over the exact frame payload.
            const raw = db.db.prepare("SELECT frame_config_json, theme_json FROM leadgen_funnels WHERE public_id = ?")
              .get(db.quote.funnels[0].public_id) as { frame_config_json: string; theme_json: string };
            expect(JSON.parse(raw.frame_config_json).redirect).toEqual(expected);
            expect(JSON.parse(raw.theme_json).looks.info_card["box.corner_preset"]).toBe("square");
            expect(saved.redirect).toEqual({ ...record.redirect, corners: "square" });
          } else if (!isDeepStrictEqual(get(saved, destination), expected)) throw Error("Reload lost " + destination);
          const original = visitor(owner, structuredClone(node), destination), edited = visitor(owner, saved, destination);
          if (owner === "part") {
            const intent = visitor(owner, record);
            if (intent.html !== edited.html || intent.css !== edited.css || !isDeepStrictEqual(json(intent.data), json(edited.data))) {
              throw Error("Rendering differs after reload at " + destination);
            }
          }
          let channel: Channel = output(original, edited);
          if (channel === "runtime" && (owner === "part" || owner === "section" || owner === "quote-area:progress") && await browser?.draws(original, edited)) channel = "dom";
          rows.push({ id: c.id, key, option, destination, channel, owner });
          // Also exercise the primary look when a control is runtime-only
          // in a secondary look (for example a radial versus a straight slider).
          if (channel === "runtime" || channel === "storage" || Object.hasOwn(runtimeCases, c.id) || Object.hasOwn(behaviourCases, c.id)) {
            // Retain only this contact/section's own prerequisites. A PATCH
            // response can also contain fields left by a previous scenario.
            const reloaded = structuredClone(record);
            set(reloaded, destination, get(saved, destination));
            await demonstrate({ id: c.id, key, owner, destination, node, record: reloaded }, saved);
          }
          if (owner === "part" && !option) {
            pairs.push({ id: c.id, key, before: node, after: saved, destination, expected });
          } else if (option && c.id.endsWith("/style/look") && destination !== "type" && expected !== undefined) {
            const options = looksByKey.get(key) ?? [];
            if (saved.type === key.split(/[?:]/)[0]) options.push({ path: destination, value: expected, option });
            looksByKey.set(key, options);
          }
        } catch (error) { errors.push(context + " " + (error as Error).message); }
      }
    }
    // "Use this look for every part of this kind" saves on its own. Select
    // a Style field from this very panel, then apply the reloaded default to
    // another part without that override, exactly as the visitor does.
    for (const { id, entry, key } of defaults) {
      try {
        const paths = lookPaths(lookUnitsFor(entry, controls, bindings));
        // Server rendering can prove projection into runtime data. Only
        // Chromium can establish whether that data changes the drawing.
        const channels = browser ? ["html", "css", "dom"] : ["html", "css", "runtime"];
        const pair = pairs.find(p => p.key === key && p.id.startsWith(entry + "/style/") &&
          p.expected !== undefined && paths.includes(p.destination) && get(p.before, p.destination) === undefined &&
          rows.some(r => r.id === p.id && r.key === key && channels.includes(r.channel)));
        if (!pair) throw Error("No representative look");
        const { before, destination, expected } = pair;
        const stored = await db.saveLook(entry, { [destination]: expected });
        if (!isDeepStrictEqual(stored[destination], expected)) throw Error("Lost look " + destination);
        const applied = applyPartLooksToNode(before, { [entry]: stored });
        if (!isDeepStrictEqual(get(applied, destination), expected)) throw Error("Lost default " + destination);
        const a = visitor("part", before), z = visitor("part", applied);
        let channel = output(a, z);
        if (channel === "runtime" && await browser?.draws(a, z)) channel = "dom";
        if (channel === "storage" || (browser && channel === "runtime")) throw Error("Invisible default " + destination);
        rows.push({ id, key, destination, channel, owner: "quote-area:part_looks" });
      } catch (error) { errors.push([id, key, (error as Error).message].join(" ")); }
    }
    // Replay the collected edit under every compatible primary look as an
    // additional save/render check. Never replace a control's prerequisite,
    // e.g. a circle size requiring a circle list, or a component retype.
    for (const { id, key, before, after, destination, expected } of pairs) {
      for (const { path, value, option } of looksByKey.get(key) ?? []) {
        // Order needs a segmented date to be visible. Also check that the
        // value survives when a look uses the native date order instead.
        const dateOrder = destination === "props.dyn.date_look.date_order" && path === "props.dyn.date_look.look";
        if (before.type !== after.type || path === destination || path.startsWith(destination + ".") ||
            destination.startsWith(path + ".") || (!dateOrder && (get(before, path) !== undefined || get(after, path) !== undefined))) continue;
        const original = structuredClone(before);
        const altered = structuredClone(after);
        set(original, path, value);
        set(altered, path, value);
        if (validateSectionContent({ components: [original] }).errors.length ||
            validateSectionContent({ components: [altered] }).errors.length) continue;
        try {
          const saved = await db.save("part", altered, destination);
          if (!isDeepStrictEqual(get(saved, destination), expected) || !isDeepStrictEqual(get(saved, path), value)) {
            throw Error("Lost setting or look " + destination);
          }
          const a = visitor("part", original), z = visitor("part", saved);
          let channel: Channel = output(a, z);
          if (channel === "runtime" && await browser?.draws(a, z)) channel = "dom";
          rows.push({ id, key, option, destination, channel, owner: "part" });
        } catch (error) { errors.push([id, key, option, (error as Error).message].join(" ")); }
      }
    }
  } finally { widgetDocument.mockRestore(); network.mockRestore(); db.close(); await browser?.close(); }
  if (browser && process.env.R7_OUTCOMES) writeFileSync(process.env.R7_OUTCOMES, JSON.stringify(outcomes, null, 2));
  expect(blocked).toEqual([]);
  expect(errors).toEqual([]);
  checkDelivery(rows, excluded, checked, withBrowser);
  // Keep the individual contract for every demonstrated effect. Losing an
  // interaction must fail even when another option gains one in the same run.
  const expected = withBrowser ? behaviourCases :
    Object.fromEntries(Object.entries(behaviourCases).filter(([, proof]) => proof.startsWith("server / ")));
  expect(Object.fromEntries(Object.entries(outcomes).map(([id, proof]) =>
    [id, proof.via + " / " + proof.check]))).toEqual(expected);
}

it("keeps chart data out of inherited colours and preserves explicit part colours", async () => {
  const entry = "part-bars-chart";
  const items = [{ label: "Custom", value: { num: 42 }, colour: "success" }];
  const part = { type: "Visual", props: { kind: "bars", bars: { items } } };
  const defaults = { [entry]: { "props.dyn.chart.bar_colour": "one", "props.bars.items": [{ label: "Other" }] } };
  expect(lookPaths(lookUnitsFor(entry, controls, bindings))).not.toContain("props.bars.items");
  expect(await lookIssues(entry, { "props.bars.items": items })).toMatchObject([{ code: "not_a_look_setting" }]);
  expect(applyPartLooksToNode(part, defaults)).toMatchObject({
    props: { bars: { items }, dyn: { chart: { bar_colour: "one" } } },
  });
  const override = { ...part, props: { ...part.props, dyn: { chart: { bar_colour: "per_bar" } } } };
  expect(applyPartLooksToNode(override, defaults)).toEqual(override);
});

it("validates and applies subtype-specific trust defaults only on their supported parts", async () => {
  const entry = "part-trust";
  // Logo motion belongs to Animation. A funnel look can only submit Style
  // settings, including the TrustBar layout and its alternate Pills path.
  expect(await lookIssues(entry, { "props.dyn.trust_look.logos_motion": "scroll_loop" }))
    .toMatchObject([{ code: "not_a_look_setting" }]);
  expect(await lookIssues(entry, { "props.dyn.trust_look.logo_colour": "greyed_out" })).toEqual([]);
  expect((await lookIssues(entry, { "props.dyn.trust_look.logo_colour": "invalid" })).length).toBeGreaterThan(0);
  expect((await lookIssues(entry, { "props.dyn.trust_look.badges_look": "invalid" })).length).toBeGreaterThan(0);
  for (const [path, value, type] of [
    ["props.dyn.trust_look.badges_look", "pills", "TrustBar"], ["props.layout", "stacked", "TrustBar"],
    ["props.dyn.trust_look.logos_motion", "scroll_loop", "LogoStrip"],
  ] as const) {
    if (type === "TrustBar") expect(await lookIssues(entry, { [path]: value })).toEqual([]);
    for (const target of ["TrustBar", "LogoStrip", "TextBlock"]) {
      const node = { type: target, props: { role: "reassurance" } };
      const applied = applyPartLooksToNode(node, { [entry]: { [path]: value } });
      expect(get(applied, path)).toEqual(type === target ? value : undefined);
    }
  }
});


it("preserves a grid child's own required rule, including when its group is optional or the child is hidden", () => {
  const group = toPublicComponent({
    question_id: "grid", type: "QuestionGrid", props: { requiredWhen: { when: "age", op: "gte", value: "18" } },
    children: [
      { question_id: "a", type: "TwoButtonYesNo", internal_field: "a",
        props: { requiredWhen: { when: "choice", op: "eq", value: "yes" } } },
      { question_id: "b", type: "TwoButtonYesNo", internal_field: "b",
        conditional: { when: "show", op: "eq", value: true } },
    ],
  });
  expect(group.dyn).toEqual({});
  const section = { components: [group] } as PublicSectionConfig;
  const original = group.children![0]!;
  applyDynamicSectionRules([section]);
  expect(original.props.requiredWhen).toEqual({ when: "choice", op: "eq", value: "yes" });
  const needed = (age: number, choice: string, show: boolean) =>
    evaluateComponents(group.children as LgComponentConfig[], { age, choice, show }).components.map(c => c.required_now);
  expect(needed(16, "no", true)).toEqual([false, false]);
  expect(needed(16, "yes", true)).toEqual([true, false]);
  expect(needed(18, "no", true)).toEqual([true, true]);
  expect(needed(18, "no", false)).toEqual([true, false]);
});
