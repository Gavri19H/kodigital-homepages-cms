// CR-S2-41/PHONE. The shape offers four values on each axis. The phone inspector offers only two.
import { existsSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { chromium, type Browser } from "playwright";
import { beforeAll, expect, it } from "vitest";
import { load, VIEWPORTS, WIDTHS, type Width } from "../scripts/dyn-look/check7";
import { FRAME_PROGRESS_POSITIONS } from "../src/public/leadgen/designs/frames";
import { rowsForKey } from "../src/public/leadgen/look/map/index";
import { role as progressRow } from "../src/public/leadgen/look/roles/progress_row";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { FUNNEL, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, call, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const hasBrowser = existsSync(chromium.executablePath());
const test = hasBrowser ? it : it.skip;
const positions = FRAME_PROGRESS_POSITIONS;
type Region = typeof positions[number];
const register = "CR-S2-41/PHONE";

function requireInstalledRows() {
  expect(positions).toEqual(["top", "under_header", "above_unit", "in_card"]);
  for (const [id, path, role, key, values] of [
    ["look/position", "progress.position", "progress_row", "place.region", positions],
    ["look/position-on-phones", "mobile.progress_position", "progress_row", "place.region@phone", ["top", "under_header"]],
    ["style/style", "progress.style", "progress_row", "place.variant",
      ["hidden", "bar", "dyn_counter", "dyn_sections", "numbered", "dots", "percent", "icon_on_track"]],
    ["look/show-the-label-e-g-step-2-of-5", "progress.show_label", "progress_label", "place.variant", [true, false]],
  ] as const) {
    const rows = rowsForKey(role, key);
    expect(rows, path).toMatchObject([{ control: "theme-progress/" + id, entry: "theme-progress",
      kind: "look", look_kind: "preset", role, look: [key], desktop: false, owner: "S5", why: "",
      binding: { kind: "scalar", owner: "frame", path } }]);
    const row = rows[0]!;
    expect(row.binding.valueMap.map(v => v.stored), path).toStrictEqual(values);
    expect(Object.keys(row.options), path).toEqual(values.map(String));
    for (const value of values) {
      const preset = typeof value === "boolean" ? (value ? "label" : "no_label") : value;
      expect(row.options[String(value)], path).toEqual({ [key]: preset });
    }
  }
}

// The template supplies a bar. Full width keeps the track visible even in a flex column.
const mark = "data:image/svg+xml," + encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="24"><rect width="72" height="24"/></svg>');
const frame = {
  template: "minimal", header: { enabled: true, logo_source: "none", tagline: "Example header", sticky: false },
  progress: { sticky: false, width: "full" }, back: { style: "hidden" }, section_slot: { card: "card" },
  trust_strip: { enabled: true, source: "manual", logos: [{ media_id: mark, alt: "Example mark" }],
    placement: "between_progress_and_unit", mobile: "wrap" },
};
type Visit = { saved: boolean; error?: string; html?: string };
const visits = new Map<string, Visit>();

async function saveAndVisit(desktop: Region, phone: Region): Promise<Visit> {
  let db: SqliteDb | undefined;
  let saved = false;
  try {
    db = seed();
    db.prepare("UPDATE leadgen_funnels SET frame_config_json = ? WHERE public_id = ?").run(JSON.stringify(frame), FUNNEL);
    const looks = { progress_row: { "place.region": desktop, "place.region@phone": phone } };
    const result = await call(db, "PUT", `/api/admin/leadgen/funnels/${FUNNEL}/theme`, { looks });
    if (result.status !== 200) return { saved, error: `PUT refused ${result.status} ${JSON.stringify(result.json)}` };

    const row = db.prepare(`SELECT f.theme_json, f.frame_config_json, v.frame_overrides_json
      FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id WHERE f.public_id = ?`).get(FUNNEL) as {
      theme_json: string | null; frame_config_json: string; frame_overrides_json: string | null;
    };
    if (!isDeepStrictEqual(JSON.parse(row.theme_json ?? "null"), { looks })) {
      return { saved, error: `lost storage after PUT, theme_json=${row.theme_json}` };
    }
    saved = true;
    const stored = JSON.parse(row.frame_config_json);
    if (Object.hasOwn(stored.progress ?? {}, "position") || Object.hasOwn(stored.mobile ?? {}, "progress_position")
        || row.frame_overrides_json !== null) return { saved, error: "competing frame position or variant override" };

    const site = "region-test";
    addSite(db, site, "Example", "home");
    db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
    db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
    const response = await leadgenPublicRouter.request(`https://${site}.example/lg`, { headers: { Cookie: "ko_sid=test" } },
      { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
    const html = await response.text();
    if (response.status !== 200 || !html.includes(`data-funnel-id="${FUNNEL}"`) || !html.includes('src="/lg/runtime/dyn/')) {
      return { saved, error: `/lg returned ${response.status} without the requested newer-engine funnel` };
    }
    return { saved, html };
  } catch (e) {
    return { saved, error: String(e) };
  } finally { db?.close(); }
}

// Keep the exact response from each independent save for both viewport loads.
beforeAll(async () => {
  for (const desktop of positions) for (const phone of positions) {
    visits.set(`${desktop}/${phone}`, await saveAndVisit(desktop, phone));
  }
}, 120_000);

it("persists both independent progress keys and serves all 16 newer-engine visitor pages", () => {
  const failed = [...visits].filter(([, v]) => !v.saved || !v.html).map(([pair, v]) => `${pair} ${v.error}`);
  console.log(`${register} saved=${[...visits.values()].filter(v => v.saved).length} served=${visits.size - failed.length}`);
  if (!hasBrowser) console.log(`${register} measurement pending (no Chromium)`);
  expect(failed).toEqual([]);
  expect(visits.size).toBe(16);
  requireInstalledRows();
  for (const [pair, { html }] of visits) {
    // Check that the landmarks reached the shell. Their markup order says nothing about phone placement.
    const regions = [...html!.matchAll(/<div [^>]*data-frame-region="([^"]+)"/g)].map(match => match[1]);
    expect(regions, pair).toEqual(expect.arrayContaining(["header", "progress", "trust_strip", "section_slot"]));
  }
});

// The API test program has no DOM library. Only Chromium supplies these readings.
type Rect = { top: number; bottom: number; left: number; right: number };
type Element = {
  checkVisibility(options: { checkOpacity: boolean; checkVisibilityCSS: boolean }): boolean;
  getBoundingClientRect(): Rect;
  contains(child: Element): boolean;
};
declare const document: { querySelectorAll(selector: string): ArrayLike<Element>; fonts: { ready: Promise<unknown> } };
declare const innerWidth: number, innerHeight: number;
declare function getComputedStyle(el: Element): { display: string; visibility: string; opacity: string; position: string };
type Reading = { at: Region } | { at: "missing" | "duplicate" | "ambiguous"; detail: string };

async function measure(browser: Browser, html: string, width: Width): Promise<Reading> {
  const viewport = VIEWPORTS[width];
  const page = await browser.newPage({ viewport });
  try {
    page.setDefaultNavigationTimeout(5_000);
    await page.route("**/*", route => route.fulfill({ status: 404, body: "" }));
    await load(page, html, progressRow.id);
    const selectors = {
      header: '[data-frame-region="header"]', progress: progressRow.elements[0]!.selector,
      trust: '[data-frame-region="trust_strip"]', slot: '[data-frame-region="section_slot"]',
      track: '[data-frame-region="progress"] .lg-progress-track', mark: '[data-frame-region="trust_strip"] img',
      title: '[data-frame-region="header"] .lg-frame-tagline', unit: '[data-frame-region="section_slot"] [data-lg-mount]',
    };
    return await page.evaluate(async ({ selectors, viewport }): Promise<Reading> => {
      await document.fonts.ready;
      if (innerWidth !== viewport.width || innerHeight !== viewport.height) {
        return { at: "ambiguous", detail: "unexpected viewport " + innerWidth + "x" + innerHeight };
      }
      const elements = {} as Record<keyof typeof selectors, Element>;
      for (const name of Object.keys(selectors) as (keyof typeof selectors)[]) {
        const matches = document.querySelectorAll(selectors[name]);
        if (matches.length !== 1) return { at: matches.length ? "duplicate" : "missing", detail: name + "=" + matches.length };
        const el = matches[0]!;
        elements[name] = el;
        const css = getComputedStyle(el), r = el.getBoundingClientRect();
        if (css.display === "none" || css.visibility !== "visible" || Number(css.opacity) === 0 ||
            !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
            Math.min(r.bottom, innerHeight) <= Math.max(r.top, 0) || Math.min(r.right, innerWidth) <= Math.max(r.left, 0)) {
          return { at: "missing", detail: name + " is not visible" };
        }
        if (name === "progress" && ["fixed", "sticky"].includes(css.position)) {
          return { at: "ambiguous", detail: "progress is " + css.position };
        }
      }
      const { header, progress, trust, slot, unit } = elements;
      const h = header.getBoundingClientRect(), p = progress.getBoundingClientRect();
      const t = trust.getBoundingClientRect(), s = slot.getBoundingClientRect(), u = unit.getBoundingClientRect();
      const inside = slot.contains(progress);
      if (h.bottom <= t.top && t.bottom <= s.top && s.top <= u.top && u.bottom <= s.bottom) {
        if (inside && s.left <= p.left && p.right <= s.right && s.top <= p.top && p.bottom <= u.top) return { at: "in_card" };
        if (!inside && p.bottom <= h.top) return { at: "top" };
        if (!inside && h.bottom <= p.top && p.bottom <= t.top) return { at: "under_header" };
        if (!inside && t.bottom <= p.top && p.bottom <= s.top) return { at: "above_unit" };
      }
      return { at: "ambiguous", detail: JSON.stringify({ h, p, t, s, u, inside }) };
    }, { selectors, viewport });
  } finally { await page.close(); }
}

test("measures all 32 visitor placements and reports drawing discrepancies separately", async () => {
  const counts = { saved: 0, observed: 0, mismatched: 0, missing: 0, duplicate: 0, ambiguous: 0 };
  const invalid: string[] = [];
  const reds = { "desktop in_card": [] as string[], other: [] as string[] };
  const line = (fields: string[]) => fields.map(field => field.padEnd(25)).join(" | ").trimEnd();
  const table = [line(["desktop / phone", ...positions])];
  const browser = await chromium.launch().catch(e => { invalid.push(String(e)); return undefined; });
  try {
    for (const desktop of positions) {
      const cells: string[] = [];
      for (const phone of positions) {
        const pair = `${desktop}/${phone}`, visit = visits.get(pair);
        if (visit?.saved) counts.saved++;
        const drawn: Partial<Record<Width, Reading["at"]>> = {};
        for (const width of WIDTHS) {
          let reading: Reading;
          try {
            reading = visit?.html && browser ? await measure(browser, visit.html, width)
              : { at: "missing", detail: visit?.error ?? (browser ? "no visit" : "no browser") };
          } catch (e) { reading = { at: "missing", detail: String(e) }; }
          drawn[width] = reading.at;
          if ("detail" in reading) {
            counts[reading.at]++;
            invalid.push(`${pair} ${width} ${reading.at} ${reading.detail}`);
            continue;
          }
          counts.observed++;
          const requested = width === 1280 ? desktop : phone;
          if (reading.at !== requested) {
            counts.mismatched++;
            reds[desktop === "in_card" ? "desktop in_card" : "other"].push(
              `${pair} ${width} requested=${requested} measured=${reading.at}`);
          }
        }
        cells.push(`${drawn[1280]}/${drawn[390]}`);
      }
      table.push(line([desktop, ...cells]));
    }
  } finally { await browser?.close().catch(e => invalid.push(String(e))); }
  console.log(`${register} measured 1280/390\n${table.join("\n")}\n${JSON.stringify(counts)}`);
  for (const [group, differences] of Object.entries(reds)) {
    console.log(`${register} ${group} mismatched=${differences.length}`);
    for (const difference of differences) console.log(`RED ${register} ${group} ${difference}`);
  }
  // A complete measurement can still have drawing reds for S0 to resolve.
  expect(invalid).toEqual([]);
  expect(WIDTHS).toEqual([390, 1280]);
  expect(VIEWPORTS).toEqual({ 390: { width: 390, height: 844 }, 1280: { width: 1280, height: 900 } });
  expect(counts).toMatchObject({ saved: 16, observed: 32, missing: 0, duplicate: 0, ambiguous: 0 });
  requireInstalledRows();
}, 300_000);
