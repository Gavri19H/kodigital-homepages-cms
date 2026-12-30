// THE ENGINE BYTES AND THE IMMUTABLE URL MUST MOVE TOGETHER.
//
// /lg/runtime/{LEADGEN_TEMPLATE_VERSION}.js is served
// `max-age=31536000, immutable` (runtime-routes.ts). The shell embeds that exact
// URL. So a browser — or a CDN PoP — that already holds the bundle keeps running
// it for up to a YEAR unless the version moves. cache-keys.ts has said so since
// v2, and v3's own comment spells out the failure: "a browser holding the
// pre-v2.5 engine at an unchanged /lg/runtime/2.js (max-age=31536000, immutable)
// would run framed funnels with dead frame-back/history … for up to a year."
//
// IT HAPPENED ANYWAY, 2026-09-16. The buffering-screen change edited the engine
// (the one line that stamps data-lg-auction="pending" before the auction POST)
// and shipped WITHOUT bumping the version. Measured on production after a green
// deploy: moneylantern.com/lg/home-security was executing a cached 53181-byte
// /lg/runtime/3.js with no pending stamp, while the origin served 53233 WITH it.
// A synchronous setAttribute interception on #lg-funnel-root recorded exactly
// ONE call for the whole funnel — "unfilled" — so the buffering state never
// existed in that browser. The server-rendered half (the mount markup and the
// CSS) had shipped instantly, because both are keyed on this same constant; only
// the year-immutable engine URL stayed put. A reviewer cannot catch this by
// reading a diff: the engine file and cache-keys.ts are not obviously coupled.
//
// So the rule is now a test instead of a comment. If you changed the engine:
//   1. bump LEADGEN_TEMPLATE_VERSION (cache-keys.ts) and LG_ENGINE_VERSION,
//   2. `npm run build:leadgen-runtime`,
//   3. update RUNTIME_BUNDLE_SHA256 below to the digest this test prints.
// Doing (3) alone is the one way to defeat this pin — which is why the message
// says what it says.

import { describe, expect, it } from "vitest";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";
import { LEADGEN_PREVIOUS_TEMPLATE_VERSION, LEADGEN_TEMPLATE_VERSION } from "../src/cache/cache-keys";
import { RUNTIME_FILES } from "../src/public/leadgen/runtime-routes";

// engine.ts is a BROWSER module (DOM globals, compiled under
// tsconfig.runtime.json). Importing it here would drag it into the main tsc
// program, which has no DOM lib — so the constant is read from its source text
// instead of imported. Same pin, no typecheck blast radius.
const ENGINE_SRC = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../src/public/leadgen/runtime/engine.ts"),
  "utf8",
);
const LG_ENGINE_VERSION = /export const LG_ENGINE_VERSION = "([^"]+)"/.exec(ENGINE_SRC)?.[1];

// v25 again (2026-12-29, T455): the boxes of an entered screen show the stored answers; one change is told once. The digest was 82fde5af…
// v25 again (2026-12-29): the same engine with long names said once (runtime/short.ts), to make room; it does the same. The digest was b86a685e…
// v25 again (2026-12-29): the second tap of a double tap no longer counts on the next screen; one Continue asks a checkpoint's answer once.
// v25 again (2026-12-29): a switch the server made is carried out though Back was pressed; only a press that counted holds the next one back; a mere tap no longer counts as typing.
// v21 (2026-12-02) serves the engine used with the shell's Continue spinner.
// The shell defers eligible Continue taps outside Apple WebKit. Answers stay synchronous.
// The engine differs from v20 only by the version it reports. The v20 digest was 60b56164…
// v20 lets the select's change event record an in-page option tap.
// v19 gave the synchronous text-entry focus fix its own immutable URL.
// Perfstage cached v18 (5daee0d1) before f099652e changed its bytes (b008e48e).
// v17 2026-11-25: new URL for the restore-before-paint engine (v16 bytes had been cached immutably on staging); last v16 digest 4e6e584d…
// v17 rolls the immutable URL for the returning-visitor restore fix. Staging
// already cached v16 with digest ad342193… before that fix.
// v16 (2026-11-25): The quote form accepts input before /lg/attempt resolves, and the shell starts the attempt early. Previous pin: 9be4cecf…
// The pin covers the SHA-256 of the served JavaScript. The engine consumes
// the shell's early /lg/attempt request. The v15 digest was 94a1b5cd…
// (2026-11-23, X06 SEO fixes: a shell-only bump — the funnel <head> gains
// noindex and the site's public name as its title; the engine differs from v14
// only by the version it reports; v14 was dd61ee27…). Before that, v14 (v14,
// 2026-11-23, F18 vehicle database: the engine gains the Make → Year → Model
// lookups, the Searchable-dropdown filter, the {make}/{year} headline names
// and the "Go to next" fixes (an "Other" pick advances; the typed-answer box's
// own Continue; the "Other make" search box) — re-pinned before v14 shipped;
// v13 was 6ef47bd1…, 2026-11-22,
// X14 v2, a shell-only bump). Before that, v12 (
// 2026-11-19, F11: the shell gains the "After the offer is shown" redirect
// script; the engine differs from v11 only by the version it reports; v11 was
// 6aaa4e90…, 2026-11-08, X09: a default-US phone answer is stored as 10
// digits; v10 was 537125c0…). Before that, v10 (
// 2026-10-08 Facebook-events fix rounds 1+2: the shell's pixel script changed;
// the runtime's shell-hook call is the v9 one again (fix round 2, review N4
// reverted round 1's typeof guard, 7d2e5eea…, which broke the 53248 B cap) —
// v10 never shipped, so it is re-pinned rather than bumped; v9 was 7ac8307d…
// (the hook call added); v8 was 330356c1…; v7: the shell's no-match block; v6:
// a shell-CSS bump: the engine differs from v5 only by the version it reports;
// v5 was b216862a…, v4 53dbaf55…).
// v23 (2026-12-06) moves with the shell's inline redirect script ("Stay here"
// never empties the results box). The engine's version string is its only change
// from v21 (0ce719aa…); 22 is skipped (closed perf/p5-at, PR #254).
// v24 (2026-12-24, looks release 2): shell markup and sheets change; the engine's version string is its only change from v23.
// v25 (2026-12-25, looks T24): the engine itself changes: entries made before the page's script runs are kept.
// v26 (2026-12-30, looks T455): the engine and the early script change: one press moves one screen on, an early press carries its own event time.
const RUNTIME_BUNDLE_SHA256 = "aafbbad5ecafa4632edd83a38b1fc9540a38962367fa906b4204ce5188dad38b"; // T455, number 26: was b86a685e… (25)
const RUNTIME_BUNDLE_VERSION = 26; // T455: was 25
// What the release before serves under its own number (release 1, 57e39b09b). Its open and stored pages still ask for it.
const PREVIOUS_BUNDLE_SHA256 = "b86a685e00888bd21dfb4989b9a624ebf4161aec83dd79d9759beff419f31633";

describe("the runtime bundle is pinned to its immutable URL version", () => {
  it("engine bytes unchanged, or the version moved with them", () => {
    const actual = createHash("sha256").update(LEADGEN_RUNTIME_JS, "utf8").digest("hex");
    expect(
      actual,
      [
        "",
        "The engine bundle changed.",
        `  bundle sha256: ${actual} (${LEADGEN_RUNTIME_JS.length} bytes)`,
        `  pinned sha256: ${RUNTIME_BUNDLE_SHA256}`,
        "",
        "/lg/runtime/{version}.js is served max-age=31536000, immutable. Shipping",
        "new engine bytes at an UNCHANGED version leaves every cached browser and",
        "CDN PoP running the old engine for up to a year — the deploy looks green",
        "and the change is simply absent for returning visitors.",
        "",
        "Bump LEADGEN_TEMPLATE_VERSION (cache-keys.ts) AND LG_ENGINE_VERSION,",
        "re-run `npm run build:leadgen-runtime`, then update RUNTIME_BUNDLE_SHA256",
        "and RUNTIME_BUNDLE_VERSION in this file to the values above.",
      ].join("\n"),
    ).toBe(RUNTIME_BUNDLE_SHA256);
  });

  it("the pin's version is the version actually served", () => {
    // Catches the half-update: digest refreshed, version left behind.
    expect(LEADGEN_TEMPLATE_VERSION).toBe(RUNTIME_BUNDLE_VERSION);
  });

  it("the release before keeps its own script under its own number, byte for byte, and so does 24 (T455 / S0-0975); any older number is gone", async () => {
    const digest = (js: string) => createHash("sha256").update(js, "utf8").digest("hex");
    expect(Object.keys(RUNTIME_FILES).sort()).toEqual(["24.js", `${LEADGEN_PREVIOUS_TEMPLATE_VERSION}.js`, `${LEADGEN_TEMPLATE_VERSION}.js`]);
    expect(digest(RUNTIME_FILES[`${LEADGEN_PREVIOUS_TEMPLATE_VERSION}.js`]!)).toBe(PREVIOUS_BUNDLE_SHA256);
    expect(digest(RUNTIME_FILES["24.js"]!)).toBe("1a49fa1e361999f6d0c4163fe1c78484b4051859fe610753a2acedb18f51655f"); // release 3, a79bca325
    expect(RUNTIME_FILES[`${LEADGEN_TEMPLATE_VERSION}.js`]).toBe(LEADGEN_RUNTIME_JS);
  });

  it("LG_ENGINE_VERSION tracks LEADGEN_TEMPLATE_VERSION", () => {
    // engine.ts's own comment says it tracks; nothing enforced it. The engine
    // reports this value on window.__LG_ENGINE__, so a drift makes the running
    // engine misreport which bundle a visitor actually has — exactly the signal
    // you reach for when diagnosing a stale-engine report.
    expect(LG_ENGINE_VERSION).toBe(String(LEADGEN_TEMPLATE_VERSION));
  });
});
