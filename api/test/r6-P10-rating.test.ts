import { existsSync, readFileSync } from "node:fs";
import { Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { projectRatingProps, renderRating, validateRatingProps } from "../src/public/leadgen/dynamic/l6/rating";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

type Part = { type: string; question_id: string; props: Record<string, unknown>; children?: Part[] };
type Api = {
  select(node: Part): void;
  collect(node: Part): { record: Part; changed: boolean };
  changes(): { path: string }[];
  studio: unknown;
};
const entry = "part-rating";
const avatar = "content/avatar-shows", look = "style/look", colour = "style/star-colour", tap = "action/on-tap";
const section = "lgs_01M99EPEG3219STT43EY89CPZA";
const popup = "lgs_01M99FK1ZPBHVYB5G1D8M3V4PQ"; // Walk P1 paywall exit offer, snapshot section 103
const ref = "answer:q_q_mxdwpvs3_d4dk"; // Walk 13's answer, used in Walk 38
const picture = "2026/12/07/reviewer.webp";
// l6/client/rating.ts is browser code (DOM lib, tsconfig.runtime.json). A computed specifier keeps it out of the
// worker type-check program while vitest still loads the real module.
const ratingClient = new URL("../src/public/leadgen/dynamic/l6/client/rating.ts", import.meta.url).href;
type RatingHooks = (runtime: never) => { renderComponent?(comp: never, host: never): unknown };
const loadRatingHooks = async () => ((await import(/* @vite-ignore */ ratingClient)) as { ratingHooks: RatingHooks }).ratingHooks;
const snapshot = new URL("./fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url);
function walk(id: 82 | 88): Part {
  if (existsSync(snapshot)) {
    const rows: { id: number; content_json: string }[] = JSON.parse(readFileSync(snapshot, "utf8"));
    const parts: Part[] = JSON.parse(rows.find(row => row.id === id)!.content_json).components;
    for (const part of parts) {
      if (part.type === "Rating") return part;
      if (part.children) parts.push(...part.children);
    }
    throw new Error("Saved Rating missing from Walk section " + id);
  }
  // Verbatim props and ids from the same snapshot on a checkout without the evidence directory.
  return id === 88
    ? { type: "Rating", question_id: "q_mxegrnkl_6por", props: { stars: 5, colour: "success", show: "stars_avatar", avatar: { letter: "S" } } }
    : { type: "Rating", question_id: "q_mxehg1qn_6904", props: { stars: 5, colour: "accent", show: "stars" } };
}

function open(node: Part, quoteId: number | null = null) {
  const sectionData = { public_id: section, content: { components: [node] } };
  const html = renderInspectorV2({ quoteId, sectionPublicId: section, live: true }, { entries: [entry] });
  const document = miniDocument(html + '<script id="lg-section-data" type="application/json">' + JSON.stringify(sectionData) + '</script>');
  const location = { pathname: "/admin/leadgen/sections/" + section + "/edit", search: "?inspector=2" + (quoteId ? "&quote_id=" + quoteId : "") };
  const window = { addEventListener() {}, location } as unknown as { __LG_INSPECTOR__: Api };
  const fetch = vi.fn(async (url: string) => {
    if (url.endsWith("/usage")) return Response.json({ usage: { variants: [{ quote_id: 16 }], rules: [] } });
    if (url.includes("/variables?")) return Response.json({
      answers: [{ id: ref, label: "Current weight" }], ready: [], settings: { calcs: [], timers: [] },
    });
    if (url.includes("/screens?")) return Response.json({ screens: [{ id: popup, name: "Walk P1 paywall exit offer", popup: true }] });
    throw new Error("Unexpected picker request " + url);
  });
  let media: { input: MiniNode; onpick(): void } | undefined;
  new Script(inspectorClientScript()).runInNewContext({
    document, window, location, fetch, Event, URLSearchParams, selectedNode: () => node,
    openMediaPicker: (target: NonNullable<typeof media>) => { media = target; },
  });
  const client = window.__LG_INSPECTOR__;
  client.studio = { state: () => sectionData, selected: () => node, on() {} };
  client.select(node);
  const field = (id: string) => document.querySelector(`[data-insp-control="${entry}/${id}"]`)!;
  const option = (id: string, label: string) => field(id).querySelector(`[data-insp-option="${label}"]`)!;
  const value = (id: string, name: string) => field(id).querySelector(`[data-p10-rating-${name}]`)!;
  return {
    client, fetch, field, option, value,
    picture: (key: string) => { expect(media).toBeDefined(); media!.input.value = key; media!.onpick(); },
    press: (id: string, label: string) => option(id, label).click(),
    edit: (id: string, name: string, text: string) => {
      const input = value(id, name);
      input.value = text;
      input.fire(input.tagName === "SELECT" ? "change" : "input");
    },
    pressed: (id: string) => field(id).querySelectorAll('[data-insp-option][aria-pressed="true"]').map(b => b.getAttribute("data-insp-option")),
    save: () => client.collect(node),
  };
}

function changed(ui: ReturnType<typeof open>, node: Part, path: string, props: Part["props"]) {
  expect(ui.client.changes().map(change => change.path)).toEqual([path]);
  const saved = ui.save();
  expect(saved).toEqual({ changed: true, record: { ...node, props } });
  expect(validateSectionContent({ components: [saved.record] }).errors).toEqual([]);
  return saved.record;
}

describe("P10 Rating editor", () => {
  it("opens on Walk 33's stored avatar, look, colour and tap option and preserves the exact record", () => {
    const node = walk(88), before = JSON.stringify(node);
    const ui = open(node);
    expect(ui.pressed(avatar)).toEqual(["Two letters"]);
    expect(ui.value(avatar, "letters").value).toBe("S");
    expect(ui.pressed(look)).toEqual(["Avatar and stars"]);
    expect(ui.pressed(colour)).toEqual(["Theme success"]);
    expect(ui.pressed(tap)).toEqual(["Nothing"]);
    expect(ui.client.changes()).toEqual([]);
    expect(ui.save()).toEqual({ record: node, changed: false });
    expect(JSON.stringify(node)).toBe(before);
  });

  it.each(["Avatar only", "Avatar and stars"])("saves just the %s look with an existing avatar and draws it", label => {
    const node = walk(88);
    node.props.show = "stars";
    const ui = open(node);
    ui.press(look, label);
    const show = label === "Avatar only" ? "avatar" : "stars_avatar";
    const saved = changed(ui, node, "props.show", { ...node.props, show });
    const html = renderRating(projectRatingProps(saved.props));
    expect(html).toContain("data-lg-rating-avatar");
    expect(html.includes("data-lg-rating-stars")).toBe(show === "stars_avatar");
  });

  it("chooses the look and an explicit letter source together on Walk 38 without manufacturing a default avatar", () => {
    const node = walk(82);
    expect(node.props.avatar).toBeUndefined();
    const ui = open(node);
    expect(ui.save().changed).toBe(false);
    ui.press(look, "Avatar only");
    ui.press(avatar, "Two letters");
    ui.edit(avatar, "letters", "JD");
    expect(ui.save().record).toEqual({ ...node, props: { ...node.props, avatar: { letter: "JD" }, show: "avatar" } });
    expect(validateSectionContent({ components: [ui.save().record] }).errors).toEqual([]);
  });

  it.each([null, 16])("selects a real value or media picture and replaces only the avatar on quote path %s", async quoteId => {
    const node = walk(88), ui = open(node, quoteId);
    ui.press(avatar, "First letter of a value");
    await vi.waitFor(() => expect(ui.value(avatar, "variable").querySelector(`option[value="${ref}"]`)).toBeTruthy());
    ui.edit(avatar, "variable", ref);
    const saved = changed(ui, node, "props.avatar", { ...node.props, avatar: { var: ref } });
    const host = miniDocument(renderRating(projectRatingProps(saved.props))).root;
    const runtime = { vars: (value: string) => value === ref ? "daniel" : undefined };
    (await loadRatingHooks())(runtime as never).renderComponent!(saved as never, host as never);
    expect(host.querySelector("[data-lg-rating-avatar]")!.textContent).toBe("D");
    expect(open(saved, quoteId).pressed(avatar)).toEqual(["First letter of a value"]);
    ui.press(avatar, "A picture");
    ui.value(avatar, "pick-picture").click();
    ui.picture(picture);
    const withPicture = changed(ui, node, "props.avatar", { ...node.props, avatar: { picture } });
    expect(renderRating(projectRatingProps(withPicture.props))).toContain("/media/" + picture);
    expect(open(withPicture).value(avatar, "picture").value).toBe(picture);
  });

  it("selects and reloads a named theme role for stars and rejects non-roles", () => {
    const node = walk(88), ui = open(node);
    ui.press(colour, "Pick a theme colour");
    ui.edit(colour, "colour", "brand_secondary");
    const saved = changed(ui, node, "props.colour", { ...node.props, colour: "brand_secondary" });
    const reload = open(saved);
    expect(reload.pressed(colour)).toEqual(["Pick a theme colour"]);
    expect(reload.value(colour, "colour").value).toBe("brand_secondary");
    expect(reload.save().changed).toBe(false);
    expect(renderRating(projectRatingProps(saved.props))).toContain("var(--lg-dyn-role-brand_secondary,");
    expect(validateRatingProps({ ...node.props, colour: "not-a-theme-role" }).map(e => e.path)).toEqual(["props.colour"]);
  });

  it.each([null, 16])("selects a pop-up from Walk's destinations on quote path %s, reloads, then clears only On tap", async quoteId => {
    const node = walk(88), ui = open(node, quoteId);
    ui.press(tap, "Open a pop-up");
    await vi.waitFor(() => expect(ui.value(tap, "popup").querySelector(`option[value="${popup}"]`)).toBeTruthy());
    ui.edit(tap, "popup", popup);
    const saved = changed(ui, node, "props.dyn.button_action", { ...node.props, dyn: { button_action: { do: "popup_open", popup } } });
    const reload = open(saved, quoteId);
    expect(reload.pressed(tap)).toEqual(["Open a pop-up"]);
    expect(reload.value(tap, "popup").value).toBe(popup);
    expect(reload.save().changed).toBe(false);
    reload.press(tap, "Nothing");
    // C-31 item 4 (X1): clearing On tap removes button_action and the props.dyn it empties: the original record bytes.
    expect(node.props).not.toHaveProperty("dyn");
    const cleared = reload.save();
    expect(cleared.changed).toBe(true);
    expect(cleared.record.props).not.toHaveProperty("dyn");
    expect(JSON.stringify(cleared.record)).toBe(JSON.stringify(node));
  });

  it("preserves device links and sibling dyn settings while changing a saved link destination", () => {
    const node = walk(82);
    const link = { do: "link", new_tab: true, links: { other: "/reviews", ios: "/ios", android: "/android" } };
    node.props.dyn = { button_action: link, count_up: {} };
    const ui = open(node);
    expect(ui.pressed(tap)).toEqual(["Open a link"]);
    expect(ui.value(tap, "url").value).toBe("/reviews");
    expect(ui.save().changed).toBe(false);
    ui.edit(tap, "url", "/more-reviews");
    changed(ui, node, "props.dyn.button_action", {
      ...node.props, dyn: { count_up: {}, button_action: { ...link, links: { ...link.links, other: "/more-reviews" } } },
    });
  });
});

it("keeps a missing destination out of a save and reports it until the operator completes the edit", () => {
  const node = walk(88);
  node.props.dyn = { button_action: { do: "link", links: { other: "/reviews" } } };
  const ui = open(node);
  ui.edit(tap, "url", "");
  expect(() => ui.save()).toThrow(/link/i);
  expect(node.props.dyn).toEqual({ button_action: { do: "link", links: { other: "/reviews" } } });
  ui.edit(tap, "url", "/new-review");
  changed(ui, node, "props.dyn.button_action", { ...node.props, dyn: { button_action: { do: "link", links: { other: "/new-review" } } } });
});
