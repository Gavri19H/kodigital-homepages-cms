import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { compileFunction } from "node:vm";
import { buildSync } from "esbuild";
import { expect, it } from "vitest";
import { buttonIconSvg } from "../src/public/leadgen/dynamic/l4/icons";
import { ratingDef } from "../src/public/leadgen/dynamic/l6/rating";
import { parseHtml } from "./helpers/mini-dom";

const apple = { store: "app_store", score: "4.8" };
const play = { store: "google_play", score: "4.9" };
const rating = (props: Record<string, unknown>) => ({ type: "Rating", question_id: "store_ratings", props });
const badgeSelector = "[data-lg-rating-store]";

it.each([
  { name: "App Store", rows: [apple] },
  { name: "Google Play", rows: [play] },
  { name: "both stores in authored order", rows: [play, apple] },
])("validates, projects and renders $name with the Button icons and the Rating star squares", ({ rows }) => {
  const props = { show: "store_badges", store_badges: rows, stars: 3.5, colour: "accent" };
  const node = rating(props);
  expect(ratingDef.validate(node)).toEqual([]);
  expect(ratingDef.project(node)).toEqual({ props });
  const html = ratingDef.renderServer!(node);
  const badges = parseHtml(html).querySelectorAll(badgeSelector);
  expect(badges.map(badge => badge.getAttribute("data-lg-rating-store"))).toEqual(rows.map(row => row.store));
  const ordinaryStars = parseHtml(ratingDef.renderServer!(rating({ stars: 3.5, colour: "accent" })))
    .querySelector("[data-lg-rating-stars]")!;
  for (const [i, badge] of badges.entries()) {
    const row = rows[i]!;
    const name = row.store === "app_store" ? "App Store" : "Google Play";
    const icon = buttonIconSvg(row.store === "app_store" ? "apple" : "google-play")!;
    expect(html).toContain(icon);
    expect(badge.querySelector("svg path")!.getAttribute("d")).toBe(parseHtml(icon).querySelector("path")!.getAttribute("d"));
    expect(badge.textContent).toContain(name);
    expect(badge.querySelector("[data-lg-rating-badge-score]")!.textContent).toBe(row.score);
    expect(badge.querySelector("[data-lg-rating-badge-stars]")!.innerHTML).toBe(ordinaryStars.innerHTML);
    expect(badge.closest('[role="img"]')).toBeNull();
  }
  expect(html).toContain("--lg-dyn-role-accent");
  expect(html).not.toMatch(/#[\da-f]{3,8}\b|rgba?\(/i);
});

it("shows only the badges in the Store badges look, even with other Rating settings saved", () => {
  const props = { show: "store_badges", store_badges: [apple, play], alignment: "centre", size: "large",
    score: "MAIN", line_under_stars: "Main caption", laurel_badge_text: "Laurel", avatar: { letter: "J" },
    stars_fill: "one_by_one" };
  const html = ratingDef.renderServer!(rating(props));
  const doc = parseHtml(html);
  expect(doc.querySelectorAll(badgeSelector)).toHaveLength(2);
  expect(doc.querySelector("[data-lg-rating-line], [data-lg-rating-score], [data-lg-rating-avatar], [data-lg-rating-laurel]")).toBeNull();
  expect(doc.querySelector("[data-lg-rating-stars], [data-lg-rating-fill]")).toBeNull();
  expect(html).not.toContain("out of 5 stars");
  expect(doc.querySelector("[data-lg-rating-store-badges]")!.getAttribute("style")).toContain("flex-wrap:wrap");
});

it.each(["stars", "stars_avatar", "avatar", "laurel", "big_score"])("places the badges below the %s look and its caption", show => {
  const props = { show, store_badges: [play], avatar: { letter: "A" }, score: "4.7", line_under_stars: "Our members" };
  const html = ratingDef.renderServer!(rating(props));
  const doc = parseHtml(html);
  const group = doc.querySelector("[data-lg-rating-store-badges]")!;
  const line = doc.querySelector("[data-lg-rating-line]")!;
  expect(group).toBeTruthy();
  expect(group.closest('[role="img"]')).toBeNull();
  expect(group.parentNode).toBe(line.parentNode);
  expect(group.parentNode!.getAttribute("style")).toContain("flex-direction:column");
  expect(html.indexOf("data-lg-rating-store-badges")).toBeGreaterThan(html.indexOf("Our members"));
  expect(Boolean(doc.querySelector("[data-lg-rating-stars]"))).toBe(show !== "avatar");
  expect(Boolean(doc.querySelector("[data-lg-rating-avatar]"))).toBe(show === "avatar" || show === "stars_avatar");
  expect(Boolean(doc.querySelector("[data-lg-rating-laurel]"))).toBe(show === "laurel");
  const noCaption = parseHtml(ratingDef.renderServer!(rating({ show, avatar: { letter: "A" }, store_badges: [apple] })));
  const row = noCaption.querySelector("[data-lg-rating-store-badges]")!;
  expect(row.closest('[role="img"]')).toBeNull();
  expect(row.parentNode!.getAttribute("style")).toContain("flex-direction:column");
});

it("preserves scores as typed through projection and renders them as escaped text", () => {
  const rows = [{ store: "app_store", score: " <4&5> " }, { store: "google_play", score: "⭐".repeat(7) + "😍" }];
  const node = rating({ store_badges: rows });
  expect(ratingDef.validate(node)).toEqual([]);
  expect(ratingDef.project(node).props).toMatchObject({ store_badges: rows });
  const html = ratingDef.renderServer!(node);
  expect(html).toContain(" &lt;4&amp;5&gt; ");
  expect(parseHtml(html).querySelectorAll("[data-lg-rating-badge-score]").map(score => score.textContent))
    .toEqual(rows.map(row => row.score));
});

it.each([
  { what: "unknown store", rows: [apple, { store: "other", score: "5" }], row: 2, field: ".store", reason: /App Store.*Google Play/i },
  { what: "duplicate store", rows: [play, { ...play, score: "3" }], row: 2, field: ".store", reason: /once|already|twice/i },
  { what: "third badge", rows: [apple, play, apple], row: 3, field: "", reason: /two|2/ },
  { what: "empty score", rows: [{ ...apple, score: "" }], row: 1, field: ".score", reason: /score/i },
  { what: "blank score", rows: [apple, { ...play, score: "  " }], row: 2, field: ".score", reason: /score/i },
  { what: "nine-character score", rows: [{ ...apple, score: "😍".repeat(9) }], row: 1, field: ".score", reason: /8 characters/i },
  { what: "numeric score", rows: [{ ...play, score: 4.9 }], row: 1, field: ".score", reason: /score/i },
  { what: "unknown field", rows: [play, { ...apple, colour: "red" }], row: 2, field: ".colour", reason: /colour/i },
  { what: "missing score", rows: [{ store: "app_store" }], row: 1, field: ".score", reason: /score/i },
  { what: "missing store", rows: [{ score: "4.9" }], row: 1, field: ".store", reason: /store/i },
  { what: "malformed row", rows: [apple, null], row: 2, field: "", reason: /store.*score/i },
])("identifies the row and field for a $what", ({ rows, row, field, reason }) => {
  const issues = ratingDef.validate(rating({ store_badges: rows }));
  const issue = issues.find(item => item.path === `props.store_badges[${row - 1}]${field}`);
  expect(issue?.message).toMatch(new RegExp(`row ${row}\\b`, "i"));
  expect(issue?.message).toMatch(reason);
});

it.each([{ value: null }, { value: [] }, { value: apple }])("rejects a malformed or empty badges table ($value)", ({ value }) => {
  const issues = ratingDef.validate(rating({ store_badges: value }));
  expect(issues).toEqual([expect.objectContaining({ path: "props.store_badges", message: expect.stringMatching(/rows?/i) })]);
});

it("matches the L7a-17 validation, projection, pack list and served bytes when the badges table is absent", () => {
  const dir = fileURLToPath(new URL("../src/public/leadgen/dynamic/l6/", import.meta.url));
  const source = execFileSync("git", ["show", "f90bdce1:api/src/public/leadgen/dynamic/l6/rating.ts"], { cwd: dir, encoding: "utf8" });
  const built = buildSync({ stdin: { contents: source, loader: "ts", resolveDir: dir },
    bundle: true, format: "cjs", platform: "node", write: false });
  const baseModule = { exports: {} as { ratingDef: typeof ratingDef } };
  compileFunction(built.outputFiles[0]!.text, ["module"])(baseModule);
  const base = baseModule.exports.ratingDef;
  expect(ratingDef.packs).toEqual(base.packs);
  let colourMessages = 0;
  for (const props of [
    {}, { show: "avatar", avatar: { var: "answer:name" } }, { show: "stars_avatar", avatar: { picture: "faces/a.webp" } },
    { show: "laurel", stars: 3.5, colour: "accent", stars_fill: "at_once", laurel_badge_text: "Rated <A>" },
    { show: "big_score", score: "4.8", line_under_stars: "151,000 ratings", size: "large", alignment: "centre" },
    { show: "store_badges", score: "4.9", stars: 4.5, line_under_stars: "Members" }, { stars: 8, colour: "other" },
  ]) {
    const node = rating(props);
    // Slice P10 accepts any funnel theme colour (catalogue Stars colour), so a refused colour is worded for that;
    // the issues stay the same fields and codes.
    const strip = (issues: { path: string; code: string; message: string }[]) =>
      issues.map(issue => issue.path === "props.colour" ? { path: issue.path, code: issue.code } : issue);
    expect(strip(ratingDef.validate(node) as never)).toEqual(strip(base.validate(node) as never));
    // X6 (ruling C-19): the stripped message is still pinned, to its exact new wording.
    for (const issue of (ratingDef.validate(node) as { path: string; message: string }[]).filter(issue => issue.path === "props.colour")) {
      expect(issue.message).toBe("Choose a colour from the funnel theme.");
      colourMessages++;
    }
    expect(ratingDef.project(node)).toEqual(base.project(node));
    expect(ratingDef.renderServer!(node)).toBe(base.renderServer!(node));
  }
  expect(colourMessages).toBeGreaterThanOrEqual(1);
});
