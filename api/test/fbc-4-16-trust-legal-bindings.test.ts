import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { dynInspectorGroups } from "../src/admin/leadgen/dynamic/slots";
import { collect, load, touch } from "../src/admin/leadgen/inspector/binder";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { entryForNode, inspectorClientScript, renderInspectorV2, std } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-content";
import { PENDING_CONTROLS } from "../src/admin/leadgen/inspector/spec/pending";
import type { CatalogueControl } from "../src/admin/leadgen/inspector/types";
import {
  flattenComponents, validateSectionContent, type LeadgenComponentNode, type LeadgenSectionContent,
} from "../src/public/leadgen/components/content-schema";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { FUNNEL_TOKEN_ROLES } from "../src/public/leadgen/designs/theme";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { ALL_KEYS } from "../src/public/leadgen/dynamic/keys";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

const trust = "part-trust";
const legal = "part-legal";
const copy = new URL("../../../kodigital-homepages-cms-builder-evidence/W0/live-copy/sections.json", import.meta.url);
const fixture = new URL("./fixtures/fbc-8a-live-sections.json", import.meta.url);
const sections: { content_json: string }[] = JSON.parse(readFileSync(existsSync(copy) ? copy : fixture, "utf8"));
const copied = sections.flatMap(row => flattenComponents((JSON.parse(row.content_json) as LeadgenSectionContent).components));

const strip = {
  type: "LogoStrip", question_id: "press", props: {
    logos: [{ mediaId: "logos/first.svg", alt: "First", size: "l" }, { mediaId: "logos/second.svg", alt: "Second" }],
    dyn: { trust_look: { logos_title: "Press & partners", logo_colour: "original", logos_motion: "still" } },
  },
} satisfies LeadgenComponentNode;
const badges = {
  type: "TrustBar", question_id: "badges", design_overrides: { iconColor: "#123456" }, props: {
    items: [{ icon: "✓", text: "Verified", source: "member" }, { text: "Local" }], layout: "stacked",
    dyn: { trust_look: { badges_look: "pills" } },
  },
} satisfies LeadgenComponentNode;
const links = [
  { label: "Terms", to: "site_page", page: "terms" },
  { label: "Privacy", to: "popup", popup: "privacy_details" },
  { label: "partners", to: "text_popup", text: "Our partners include North & South." },
  { label: "Help", to: "site_page", url: "https://help.example/terms" },
];
const note = {
  type: "LegalNote", question_id: "notice", props: {
    html: "<p>Read the <b>Terms</b> and Privacy policy, meet our partners or visit Help.</p>\nAge {{v:age}}.",
    dyn: { legal: { links, link_colour: "brand_secondary" }, vars: { spans: { age: { var: "answer:age", format: "whole" } } } },
  },
} satisfies LeadgenComponentNode;

interface Inspector {
  select(node: LeadgenComponentNode): void;
  collect<T extends LeadgenComponentNode>(node: T): { changed: boolean; record: T };
  changes(): { path: string }[];
  collectOwners(): unknown[];
  canSave(): boolean;
  seedNewPart(type: string): Record<string, unknown>;
}

let panels: string;
let client: Script;
beforeAll(() => {
  ensureDynamicRegistered();
  panels = renderInspectorV2({ sectionPublicId: null, quoteId: null, live: true }, { entries: [trust, legal] });
  const vars = dynInspectorGroups().find(group => group.key === "vars")!;
  client = new Script([vars.script, inspectorClientScript(), "window.__LG_INSPECTOR__"].join("\n"));
});

function valid(node: unknown) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}
function unexpected(id: string): never { throw new Error("Unexpected binder read of " + id); }

function open(node: LeadgenComponentNode, entry: string) {
  valid(node);
  expect(entryForNode(node)).toBe(entry);
  const before = JSON.stringify(node);
  const document = miniDocument('<html><head></head><body><aside id="lg-studio-inspector"></aside>' + panels + "</body></html>");
  // The real values widget places the picker and preview beside the legal textarea.
  function insertAdjacentElement(this: MiniNode, position: string, sibling: MiniNode) {
    expect(position).toBe("afterend");
    const parent = this.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(this) + 1, 0, sibling);
    sibling.parentNode = parent;
  }
  for (const el of document.querySelectorAll("input, textarea")) Object.assign(el, { insertAdjacentElement });
  const create = document.createElement;
  document.createElement = tag => Object.assign(create(tag), { insertAdjacentElement });
  const groups: Record<string, unknown> = {};
  const window = { __LG_STUDIO_DYN__: { _groups: groups, group: (key: string, impl: unknown) => { groups[key] = impl; } } };
  const scope = { document, window, selectedNode: () => node, Event, URL, MutationObserver: class { observe() {} } };
  const api: Inspector = client.runInNewContext(scope);
  Object.assign(api, { studio: { selected: () => node, state: () => ({}), on() {} } });
  api.select(node);
  new Script(document.querySelector("script[data-insp-display]")!.textContent).runInNewContext(scope);
  const panel = document.querySelector('[data-insp-entry="' + entry + '"]')!;
  expect(panel.hidden).toBe(false);
  expect(panel.querySelector("[data-insp-group-error]")?.textContent).toBeUndefined();
  expect(JSON.stringify(node)).toBe(before);
  expect(api.canSave()).toBe(false);
  expect(api.collectOwners()).toEqual([]);
  for (const saved of [api.collect(node), collect(load(node, { live: true }), spec.bindings, unexpected, unexpected)]) {
    expect(saved.changed).toBe(false);
    expect(JSON.stringify(saved.record)).toBe(before);
  }
  return { api, field: (name: string) => panel.querySelector('[data-insp-control="' + entry + "/" + name + '"]')! };
}

function pick(field: MiniNode, label: string) {
  const button = field.querySelectorAll("[data-insp-option]").find(el => el.getAttribute("data-insp-option") === label);
  expect(button, label).toBeDefined();
  button!.click();
}
function change(node: LeadgenComponentNode, id: string, input: string) {
  const state = load(node, { live: true });
  touch(state, id);
  return collect(state, spec.bindings, control => control === id ? input : unexpected(control), unexpected);
}
function controlIds(controls: readonly CatalogueControl[]): string[] {
  return controls.flatMap(c => [...(c.t === "note" || c.t === "group" ? [] : [c.id]), ...controlIds(c.items ?? [])]);
}

it.each([trust, legal])("accounts for every %s control and uses the registered key paths and drawn starts", entry => {
  const drawn = controlIds(CATALOGUE.find(item => item.id === entry)!.controls);
  const standard = std(entry);
  for (const [id, binding] of Object.entries(standard)) expect(spec.bindings[id], id).toEqual(binding);
  const claims: string[] = [];
  for (const [id, binding] of Object.entries(spec.bindings)) {
    if (!id.startsWith(entry + "/")) continue;
    claims.push(id);
    if (binding.kind === "widget") claims.push(...binding.covers.filter(covered => covered !== id));
    if (binding.kind !== "scalar" || binding.key.startsWith("existing:")) continue;
    const key = ALL_KEYS.find(def => def.id === binding.key);
    if (entry === trust && ["KR7-K2-01", "KR7-K2-06", "KR7-K2-07", "K6a-05", "K6a-06"].includes(binding.key)) {
      const textId = id.replace("part-trust/", "part-text/");
      const source = spec.bindings[textId];
      expect(binding, id).toMatchObject({ kind: "scalar", owner: "part", forTypes: ["TextBlock"] });
      expect(source, textId).toMatchObject({ kind: "scalar", key: binding.key, path: binding.path });
      expect(binding.seed).toBe(source?.kind === "scalar" && source.seed);
      expect(key, id).toMatchObject({
        record: binding.key.startsWith("KR7-") ? "part-type:TextBlock" : "part", path: binding.path, backs: [textId, id],
      });
      continue;
    }
    expect(key, id).toMatchObject({ record: binding.owner, path: binding.path });
    if (!Object.hasOwn(standard, id)) expect(binding.seed).toBe(key!.drawnStart === undefined ? undefined : "drawn");
  }
  const pending = spec.pending.filter(id => id.startsWith(entry + "/"));
  expect([...claims, ...pending].sort()).toEqual(drawn.sort());
  expect(Object.keys(PENDING_CONTROLS).filter(id => id.startsWith(entry + "/")).sort()).toEqual([...pending].sort());
  for (const id of pending) {
    expect(spec.pendingReasons?.[id], id).toMatch(/^NEEDS: /);
    // contract part-legal Position, L4-27. L6a-22 now accepts LegalNote. Its editor still needs a type-aware group.
    if (id === "part-legal/style/position") expect(spec.pendingReasons![id]).toContain("L1-G4-21");
    // contract E28, L4-11. Round 42 supersedes the fallback reasons for the two Trust tables.
    else if (id === "part-trust/content/badges") expect(spec.pendingReasons![id]).toBe("NEEDS: TrustBar-only list guard (L1-G4-22)");
    else if (id === "part-trust/content/logos") expect(spec.pendingReasons![id]).toContain("E28 retired by conductor ruling 2026-12-09");
    else expect(PENDING_CONTROLS[id]).toBe(spec.pendingReasons![id]);
  }
});

it.each(["legal", "reassurance", "secure_badge"])("opens each copied %s TextBlock unchanged and edits only its colour", role => {
  const nodes = copied.filter(node => node.type === "TextBlock" && node.props?.role === role);
  expect(nodes.length).toBeGreaterThan(0);
  for (const node of nodes) {
    const isLegal = role === "legal";
    const { api, field } = open(node, isLegal ? legal : trust);
    const colour = isLegal ? "featureColor" : "iconColor";
    const select = field(isLegal ? "style/text-colour" : "style/icon-colour").querySelector("select")!;
    const expected = { ...node, design_overrides: { ...node.design_overrides, [colour]: "brand_secondary" } };
    select.value = "brand_secondary";
    select.fire("change");
    expect(api.changes().map(c => c.path)).toEqual(["design_overrides." + colour]);
    expect(api.collect(node)).toEqual({ changed: true, record: expected });
    valid(expected);
    if (isLegal) {
      expect(field("style/links")).toBeNull();
      expect(field("style/link-colour").hidden).toBe(false);
    } else expect(field("style/logos").hidden).toBe(true);
  }
  expect(entryForNode({ type: "TextBlock", props: { role: "body", text: "Ordinary copy" } })).toBe("part-text");
});

it("keeps legacy badge rows, pills and an off-theme icon colour until a theme role is picked", () => {
  expect(ALL_KEYS.find(key => key.id === "K6b-25")).toMatchObject({ record: "part", path: "props.dyn.trust_look.badges_look" });
  const { api, field } = open(badges, trust);
  expect(field("animation/logos").hidden).toBe(true);
  expect(field("content/title-above-the-logos").hidden).toBe(true);
  const select = field("style/icon-colour").querySelector("select")!;
  expect(select.querySelector("[data-insp-custom-kept]")?.textContent).toBe("Custom (kept)");
  expect(select.querySelectorAll("option").filter(o => !o.hasAttribute("data-insp-custom-kept")).map(o => o.value).sort())
    .toEqual([...FUNNEL_TOKEN_ROLES, "Theme: Success"].sort());
  select.value = "success";
  select.fire("change");
  expect(api.changes().map(c => c.path)).toEqual(["design_overrides.iconColor"]);
  const expected = { ...badges, design_overrides: { iconColor: "success" } };
  expect(api.collect(badges)).toEqual({ changed: true, record: expected });
  valid(expected);
});

it.each([
  { control: "style/logos", key: "logo_colour", pick: "Greyed out", stored: "greyed_out", absent: "Original colours" },
  { control: "animation/logos", key: "logos_motion", pick: "Scroll slowly in a loop", stored: "scroll_loop", absent: "Still" },
] as const)("edits and clears only $key on the original multi-logo row", edit => {
  const { api, field } = open(strip, trust);
  const options = field(edit.control);
  expect(options.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe(edit.absent);
  const id = trust + "/" + edit.control;
  const path = "props.dyn.trust_look." + edit.key;
  const look = { ...strip.props.dyn.trust_look, [edit.key]: edit.stored };
  const updated = { ...strip, props: { ...strip.props, dyn: { trust_look: look } } };
  expect(change(strip, id, edit.pick)).toEqual({ changed: true, paths: [path], record: updated });
  pick(options, edit.pick);
  expect(api.collect(strip)).toEqual({ changed: true, record: updated });
  valid(updated);
  expect(toPublicComponent(updated).dyn?.trust_look).toMatchObject({ [edit.key]: edit.stored });
  const { [edit.key]: removed, ...rest } = look;
  expect(removed).toBe(edit.stored);
  const cleared = { ...strip, props: { ...strip.props, dyn: { trust_look: rest } } };
  expect(change(updated, id, edit.absent)).toEqual({ changed: true, paths: [path], record: cleared });
  pick(options, edit.absent);
  expect(api.collect(strip)).toEqual({ changed: true, record: cleared });
  valid(cleared);
});

// R5-C (B2-4 walks 34, 35): the Badges look was "Not available yet", so a new Trust badges part could not get pills.
it("picks Pills, One per line and Side by side on a Trust badges part through their stored places", () => {
  const id = trust + "/style/badges-look";
  const fresh = { type: "TrustBar", question_id: "fresh", props: { items: [{ icon: "🎁", text: "Limited-time offer" }] } } satisfies LeadgenComponentNode;
  const { api, field } = open(fresh, trust);
  const looks = field("style/badges-look");
  expect(looks.hidden).toBe(false);
  expect(looks.querySelectorAll("[data-insp-option]").filter(el => el.disabled).map(el => el.getAttribute("data-insp-option"))).toEqual([]);
  expect(looks.querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Side by side");
  const pills = { ...fresh, props: { ...fresh.props, dyn: { trust_look: { badges_look: "pills" } } } };
  expect(change(fresh, id, "Pills")).toEqual({ changed: true, paths: ["props.dyn.trust_look.badges_look"], record: pills });
  pick(looks, "Pills");
  expect(api.collect(fresh)).toEqual({ changed: true, record: pills });
  valid(pills);
  expect(toPublicComponent(pills).dyn).toEqual({ trust_look: { badges_look: "pills" } });
  const stacked = { ...fresh, props: { ...fresh.props, layout: "stacked" } };
  expect(change(fresh, id, "One per line")).toEqual({ changed: true, paths: ["props.layout"], record: stacked });
  valid(stacked);
  // A pill part switched back to Side by side drops only the pill look.
  const sideBySide = change(pills, id, "Side by side").record;
  expect(sideBySide).toEqual({ ...fresh, props: { ...fresh.props, dyn: { trust_look: {} } } });
  valid(sideBySide);
  // The fixture stores a classic layout beside the pill look. It reads as Pills and opens unchanged.
  const both = open(badges, trust);
  expect(both.field("style/badges-look").querySelector('[aria-pressed="true"]')?.getAttribute("data-insp-option")).toBe("Pills");
});

it("leaves an existing logo row unseeded and writes the optional title only when edited", () => {
  const bare = { ...strip, props: { logos: strip.props.logos } };
  const { api, field } = open(bare, trust);
  expect(api.seedNewPart("LogoStrip")).toEqual({ dyn: { trust_look: { logo_colour: "greyed_out" } } });
  const input = field("content/title-above-the-logos").querySelector("input")!;
  expect(input.value).toBe("");
  input.value = "Our partners";
  input.fire("input");
  expect(api.changes().map(c => c.path)).toEqual(["props.dyn.trust_look.logos_title"]);
  const expected = { ...bare, props: { ...bare.props, dyn: { trust_look: { logos_title: input.value } } } };
  expect(api.collect(bare)).toEqual({ changed: true, record: expected });
  valid(expected);
  input.value = "";
  input.fire("input");
  expect(api.collect(bare)).toEqual({ changed: false, record: bare });
});

it("edits the LegalNote HTML while keeping its four link destinations and picked answer", () => {
  const rows = ALL_KEYS.find(key => key.id === "K6b-27");
  expect(rows).toMatchObject({ record: "part", path: "props.dyn.legal.links" });
  expect(ALL_KEYS.find(key => key.id === "K6b-31")).toMatchObject({ record: "part", path: rows!.path + "[].url" });
  const { api, field } = open(note, legal);
  const input = field("content/text").querySelector("textarea")!;
  expect(input.value).toBe(note.props.html);
  expect(field("content/values-from-answers/values-used").querySelector('[data-l1-span="age"] select')?.value).toBe("whole");
  const html = note.props.html + "\n<p>Thank you.</p>";
  input.value = html;
  input.fire("input");
  const expected = { ...note, props: { ...note.props, html } };
  expect(api.changes().map(c => c.path)).toEqual(["props.html"]);
  expect(api.collect(note)).toEqual({ changed: true, record: expected });
  valid(expected);
  expect(toPublicComponent(expected).dyn?.legal).toEqual(note.props.dyn.legal);
});

it("reopens the legal link colour and clears just that colour when Automatic is picked", () => {
  const { api, field } = open(note, legal);
  expect(field("style/links")).toBeNull();
  const colour = field("style/link-colour").querySelector("select")!;
  expect(colour.value).toBe("brand_secondary");
  expect(colour.disabled).toBe(false);
  expect(api.collect(note)).toEqual({ changed: false, record: note });
  const id = legal + "/style/links";
  const path = "props.dyn.legal.link_colour";
  const withBrand = { ...note, props: { ...note.props, dyn: { ...note.props.dyn, legal: { links, link_colour: "brand_primary" } } } };
  expect(change(note, id, "Underlined, in brand colour")).toEqual({ changed: true, paths: [path], record: withBrand });
  colour.value = "brand_primary";
  colour.fire("change");
  expect(api.changes().map(c => c.path)).toEqual([path]);
  expect(api.collect(note)).toEqual({ changed: true, record: withBrand });
  valid(withBrand);
  const cleared = { ...note, props: { ...note.props, dyn: { ...note.props.dyn, legal: { links } } } };
  expect(change(withBrand, id, "Underlined")).toEqual({ changed: true, paths: [path], record: cleared });
  colour.value = "Automatic";
  colour.fire("change");
  expect(api.changes().map(c => c.path)).toEqual([path]);
  expect(api.collect(note)).toEqual({ changed: true, record: cleared });
  valid(cleared);
});
