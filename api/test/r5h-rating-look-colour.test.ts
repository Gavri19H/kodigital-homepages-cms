// R5-H: the new editor's Rating Look and Star colour, driven on the walk funnels' own stored Rating records.
// Records are copied verbatim from the production snapshot F/prod-snapshot-3 leadgen_sections.json:
// section 82 "Walk 38 paywall", 90 "Walk 30 testimonial_review", 88 "Walk 33 review_loading", 105 "Walk 35 referral_rewards".
import { Script } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { spec } from "../src/admin/leadgen/inspector/spec/parts-motion";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { projectRatingProps, renderRating } from "../src/public/leadgen/dynamic/l6/rating";
import { miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

type Node = { type: string; question_id: string; props: Record<string, unknown>; conditional?: unknown };

const walk38 = (): Node => JSON.parse(String.raw`{"type": "Rating", "question_id": "q_mxehg1qn_6904", "props": {"stars": 5, "colour": "accent", "show": "stars"}}`);
const walk30 = (): Node => JSON.parse(String.raw`{"type": "Rating", "question_id": "q_mxegq2d3_1uf8", "props": {"stars": 5, "colour": "success", "show": "stars"}}`);
const walk33 = (): Node => JSON.parse(String.raw`{"type": "Rating", "question_id": "q_mxegrnkl_6por", "props": {"stars": 5, "colour": "success", "show": "stars_avatar", "avatar": {"letter": "S"}}}`);
const walk35 = (): Node => JSON.parse(String.raw`{"type": "Rating", "question_id": "q_mxefvkqu_drrx", "props": {"stars": 5, "colour": "success", "show": "avatar", "avatar": {"letter": "S"}}, "conditional": {"when": "dyn:l11:already_customer", "op": "neq", "value": "true"}}`);
// A Rating that never stored a look or a colour (both settings absent).
const bare = (): Node => ({ type: "Rating", question_id: "q_r5h_bare", props: { stars: 5 } });

const entry = "part-rating";
const look = `${entry}/style/look`;
const colour = `${entry}/style/star-colour`;

function valid(node: unknown) {
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
}

function open(node: Node) {
  const document = miniDocument(renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: [entry] }));
  const window = {} as { __LG_INSPECTOR__: {
    select(record: Node): void;
    collect(record: Node): { changed: boolean; record: Node };
    changes(): { path: string }[];
  } };
  new Script(inspectorClientScript()).runInNewContext({ window, document, selectedNode: () => node });
  const client = window.__LG_INSPECTOR__;
  client.select(node);
  const field = (id: string) => document.querySelector(`[data-insp-control="${id}"]`)!;
  const option = (id: string, label: string) =>
    field(id).querySelectorAll("[data-insp-option]").find(button => button.getAttribute("data-insp-option") === label)!;
  const pressed = (id: string) => field(id).querySelectorAll('[data-insp-option][aria-pressed="true"]')
    .map(button => button.getAttribute("data-insp-option"));
  return { client, field, option, pressed };
}

describe("Rating Look and Star colour (walk 30, 38; walk-fit 48)", () => {
  it("are bound, not pending", () => {
    for (const id of [look, colour]) {
      expect(spec.bindings[id], id).toBeDefined();
      expect(spec.pending, id).not.toContain(id);
      expect(spec.pendingReasons?.[id], id).toBeUndefined();
    }
  });

  it.each([
    ["Walk 38", walk38, "Stars", "Theme accent"], ["Walk 30", walk30, "Stars", "Theme success"],
    ["Walk 33", walk33, "Avatar and stars", "Theme success"], ["Walk 35", walk35, "Avatar only", "Theme success"],
    ["a Rating with neither setting stored", bare, "Stars", "Theme success"],
  ] as const)("%s opens on its stored look and colour by name and saves nothing untouched", (_name, record, shownLook, shownColour) => {
    const node = record();
    valid(node);
    const bytes = JSON.stringify(node);
    const ui = open(node);
    expect(ui.pressed(look)).toEqual([shownLook]);
    expect(ui.pressed(colour)).toEqual([shownColour]);
    expect(ui.field(look).hasAttribute("data-insp-pending")).toBe(false);
    expect(ui.field(colour).hasAttribute("data-insp-pending")).toBe(false);
    expect(ui.client.changes()).toEqual([]);
    expect(ui.client.collect(node)).toEqual({ changed: false, record: node });
    expect(JSON.stringify(node)).toBe(bytes);
  });

  it("offers every look with storage; the avatar looks and Pick a theme colour stay unavailable", () => {
    const ui = open(walk38());
    // The served markup carries the disabled attribute (mini-dom's parser does not mirror it onto .disabled).
    const off = (id: string, label: string) => [ui.option(id, label).hasAttribute("disabled"),
      ui.option(id, label).hasAttribute("data-insp-option-unavailable")];
    for (const label of ["Stars", "Big score", "Laurel badge", "Store badges"]) expect(off(look, label), label).toEqual([false, false]);
    for (const label of ["Avatar and stars", "Avatar only"]) expect(off(look, label), label).toEqual([true, true]);
    for (const label of ["Theme success", "Theme accent"]) expect(off(colour, label), label).toEqual([false, false]);
    expect(off(colour, "Pick a theme colour")).toEqual([true, true]);
  });

  it("Walk 38: Store badges writes only props.show and the visitor draws both store cards", () => {
    const node = walk38();
    node.props.store_badges = [{ store: "app_store", score: "4.8" }, { store: "google_play", score: "4.9" }];
    const before = renderRating(projectRatingProps(node.props));
    expect(before).toContain("data-lg-rating-stars");
    const ui = open(node);
    ui.option(look, "Store badges").click();
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.show"]);
    const result = ui.client.collect(node);
    expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props, show: "store_badges" } } });
    valid(result.record);
    const html = renderRating(projectRatingProps(result.record.props));
    expect(html).toContain("data-lg-rating-store-badges");
    expect(html).toContain('data-lg-rating-store="app_store"');
    expect(html).toContain('data-lg-rating-store="google_play"');
    expect(html).not.toContain("data-lg-rating-stars ");
  });

  it("Walk 30: Theme accent writes only props.colour and the visitor stars take the accent role", () => {
    const node = walk30();
    const ui = open(node);
    ui.option(colour, "Theme accent").click();
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.colour"]);
    const result = ui.client.collect(node);
    expect(result).toEqual({ changed: true, record: { ...node, props: { ...node.props, colour: "accent" } } });
    valid(result.record);
    expect(renderRating(projectRatingProps(node.props))).toContain("var(--lg-dyn-role-success");
    expect(renderRating(projectRatingProps(result.record.props))).toContain("var(--lg-dyn-role-accent");
  });

  it("Walk 33: leaving the avatar look for Big score keeps the stored avatar and writes only props.show", () => {
    const node = walk33();
    const ui = open(node);
    ui.option(look, "Big score").click();
    expect(ui.client.changes().map(change => change.path)).toEqual(["props.show"]);
    const result = ui.client.collect(node);
    expect(result.record).toEqual({ ...node, props: { ...node.props, show: "big_score" } });
    valid(result.record);
  });
});
