import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import * as look from "../src/public/leadgen/look/index";
import * as shape from "../src/public/leadgen/look/shape";
import { LG_DYN_ENGINE_JS } from "../src/public/leadgen/dynamic/client/dyn-engine.generated";
import { LEADGEN_RUNTIME_JS } from "../src/public/leadgen/runtime/engine-bundle.generated";

const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8");

describe("piece 1", () => {
  it("T477.1-3 P10:OL-15 keeps the G1 milestone in fixtures only", () => {
    const leaks = [
      ["shape.v2.json", "g1_roles" in JSON.parse(read("../src/public/leadgen/look/shape.v2.json"))],
      ["LookShape", /\bg1_roles\s*\??:/.test(read("../src/public/leadgen/look/shape.ts"))],
      ["loaded shape", "g1_roles" in shape.LOOK_SHAPE],
      ["shape export", "G1_ROLES" in shape],
      ["barrel", "G1_ROLES" in look],
      ...["i3-one-owner", "i4-four-places", "i5-parity"].map(name =>
        [name, /\bshape\.g1_roles\b/.test(read("dyn-look-" + name + ".test.ts"))]),
    ].filter(([, leak]) => leak).map(([name]) => name);
    expect(leaks.join(", "), "opened shape and consumers, expected no product G1 list or readers").toBe("");
  });

  it("T477.1-15 P10:CT-X23 pins Date for I3/I4 and uses elapsed time independent of Date", () => {
    const errors: string[] = [];
    for (const suite of ["i3-one-owner", "i4-four-places"]) {
      const code = read("dyn-look-" + suite + ".test.ts").replace(/\/\/[^\n]*/g, "");
      if (/\bDate\.now\(/.test(code)) errors.push(suite + " reads Date.now");
      if (!/performance\.now\(|process\.hrtime\(/.test(code)) errors.push(suite + " missing monotonic timer");
      for (const call of ["useFakeTimers", "setSystemTime", "useRealTimers"]) {
        if (!code.includes("vi." + call + "(")) errors.push(suite + " missing vi." + call);
      }
    }
    expect(errors.join(", "), "checked X23 clock setup, elapsed time and teardown").toBe("");
  });

  it("T477.1-20 S0:ENGINE-BYTES-FULL reports bytes remaining on this join", async () => {

    for (const [name, served, limit] of [
      ["engine", LG_DYN_ENGINE_JS, 65536],
      ["bundle", LEADGEN_RUNTIME_JS, 57344],
    ] as const) {
      const bytes = Buffer.byteLength(served);
      const report = name + " emitted " + bytes + "/" + limit + " bytes, remaining " + (limit - bytes);
      console.info(report);

      expect.soft(bytes, report).toBeLessThanOrEqual(limit);
    }
  });
});

// The Check 7 router call, including deferred work and cache purges.
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { ctxCapture, settle } from "./helpers/leadgen-analytics-harness";
import { setup, teardown } from "./helpers/dyn-look-check7-pages";
import { projectCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { afterAll, beforeAll } from "vitest";
const LG = "/api/admin/leadgen";
async function adminCall(env: Env, method: string, path: string, data?: unknown): Promise<{ status: number; text: string }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const res = await admin.request(LG + path, {
    method, headers: { "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, env, ctx);
  await settle(promises);
  return { status: res.status, text: await res.text() };
}

describe("piece 2", () => {
  beforeAll(async () => { await setup(); });
  afterAll(teardown);
  for (const tile of ["part-addon-offer", "part-plan-cards", "part-checkout"]) {
    it("T477.1-23 order:173 saves the projected offer for " + tile, async () => {
      const h = await setup();
      const section = h.everyPart!.sections.find(s => s.section_name === tile)!;
      const content = JSON.parse(String(section.content_json));
      const { props } = projectCheckout(content.components[1]);
      const offer = props.source?.offer;
      expect(offer, tile + " projected offer").toBeTruthy();
      expect(h.db.prepare("SELECT id FROM leadgen_dyn_product_offers WHERE public_id=?").get(offer!),
        tile + " expected stored product offer " + offer).toBeTruthy();
      const path = "/sections/" + section.public_id;
      const headline = "Saved " + tile;
      const reply = await adminCall(h.env, "PATCH", path, { content_json: content, headline_text: headline });
      if (reply.status !== 200) throw Error("PATCH " + tile + " saw " + reply.status + " " +
        reply.text.replace(/\s+/g, " ").slice(0, 600) + " expected 200 with offer " + offer);
      const saved = h.db.prepare("SELECT * FROM leadgen_sections WHERE public_id=?").get(section.public_id!) as { headline_text: string; content_json: string };
      expect(saved.headline_text, "PATCH " + tile + " must persist").toBe(headline);
      const back = projectCheckout(JSON.parse(String(saved.content_json)).components[1]).props;
      expect(back.source?.offer, tile + " stored offer").toBe(offer);
      expect(back.products, tile + " stored products").toEqual(props.products);
    });
  }
});

import { draw } from "./helpers/dyn-t477-segments";
describe("piece 12", () => {
  for (const width of [390,1280]) it(`T477.1-8 P10:HO-194 five named progress segments forward and Back ${width}`, async () => {
    const ids = ["a","b","c","d","e"];
    const segments = ids.map((id, i) => ({ label: "Step " + (i+1), screens: [id] }));
    const p = await draw({ segments, look: "segments", hide_on: [], gap_px: 6, corner_px: 3, count_current: true, hide_unmapped: true }, true, width);
    for (const id of [...ids, ...ids.slice(0, -1).reverse()]) {
      p.enter(id);
      const seen = p.fills().map(el => el.style.width);
      const expected = ids.map((_, i) => i <= ids.indexOf(id) ? "100%" : "0%");
      if (p.host.querySelectorAll("[data-lg-dyn-seg]").length !== 5 || seen.join() !== expected.join())
        throw Error(`entered ${id}, saw ${seen}, expected five tracks with fills ${expected}`);
    }
  });
});

describe("piece 15", () => {
  it("T477.1-19 P01:SS-S2-17 checks the early and T3 requests to S2", () => {
    const ledger = readFileSync(process.env.LOOKS_CHANGE_REQUESTS ?? new URL("../../../../change-requests.md", import.meta.url), "utf8");
    const requests = ledger.split(/^##\s+(?=CR-)/m).filter(text => /^CR-\S+.*?\bto S2\b/i.test(text));
    const missing = requests.filter(text => !/\bapplied\b[^\n]{0,160}\b[0-9a-f]{7,40}\b/i.test(text) &&
      !/\bdeclined\b\s*[:.,—– -]+\s*[^\n]{10,}/i.test(text));
    if (!requests.length || missing.length) throw Error("read " + requests.length + " S2 requests, expected applied revision or decline reason for " +
      missing.map(s => s.split(/\s/)[0]).join(", "));
  });
});

// Read the joined run's Vitest JSON reports, preserving every failing title.
// The private proposal and reviewer records must come from the actual sweep.
import { phaseKeys } from "../scripts/dyn-look/check7";
import { PLACES, placeLimitation } from "./helpers/dyn-look-check7-pages";
import { planProposal } from "../src/admin/leadgen/looks-copy/save-plan";
import { execFileSync } from "node:child_process";

function required(name: string) {
  const file = process.env[name];
  if (!file) throw Error("read " + name + ", saw no file, expected original proof");
  return file;
}
function reports() {
  const all = new Map<string,string>();
  for (const path of required("LOOKS_CHECK7_REPORTS").split(",")) {
    const report = JSON.parse(readFileSync(path,"utf8"));
    for (const file of report.testResults) for (const t of file.assertionResults) {
      if (all.has(t.title) && all.get(t.title) !== "passed") continue;
      all.set(t.title,t.status);
    }
  }
  return all;
}
function verify(rows: Map<string,string>, expected: Set<string>) {
  const failed: string[] = [];
  for (const title of expected) {
    const status = rows.get(title);
    if (status !== "passed") failed.push(title + " " + (status ?? "missing"));
  }
  if (!expected.size || failed.length) throw Error("read Check 7, expected " + expected.size + " passing titles, saw " + failed.join(" | "));
}
describe("piece 17", () => {
  for (const width of [390,1280]) {
    it(`T477.1-16 P10:ST-108 full ordinary and 187 extra Walk keys ${width}`, () => {
      const proposal = JSON.parse(readFileSync(required("LOOKS_CHECK7_PROPOSAL"), "utf8"));
      const rows = reports(), expected = new Set<string>(), extras = new Set<string>();
      const changes = planProposal(proposal,{funnelId:proposal.funnel});
      for (const role of look.ROLES) {
        const keys = role.elements.length ? phaseKeys(role).keys :
          (shape.LOOK_SHAPE.field_forms?.indexed_markup ?? []).filter(i => i.role === role.id).map(i => i.key);
        if (!keys.length) continue;
        const all = new Set<string>(keys);
        for (const edit of changes) if (edit.role === role.id) for (const key of Object.keys(edit.changes)) {
          if (!all.has(key)) extras.add(role.id + " " + key);
          all.add(key);
        }
        for (const place of PLACES) if (!placeLimitation(role.id,place))
          for (const key of all) expected.add([role.id,place,width,key].join(" "));
      }
      expect.soft(extras.size,"proposal extras beyond ordinary titles").toBe(187);
      verify(rows,expected);
    });

    it(`T477.1-22 P01:CP-P34 all role values on the selected funnel across four places ${width}`, () => {
      const rows = reports();
      const funnel = required("LOOKS_CHECK7_FUNNEL");
      const expected = new Set<string>();
      for (const role of look.ROLES) {
        if (!role.elements.length) continue;
        for (const key of phaseKeys(role).keys) {
          const spec = (shape.LOOK_SHAPE.values as Record<string, unknown>)[key];
          const values: unknown[] = [];
          const collect = (s: any) => {
            if (!s) return;
            for (const child of s.oneOf ?? []) collect(child);
            for (const value of s.enum ?? []) values.push(value);
            for (const px of s.px ?? []) values.push(px + "px");
            for (const v of s.range ?? []) values.push(v);
          };
          collect(spec);
          for (const value of values.length ? values : [undefined]) for (const place of PLACES)
            expected.add([funnel,role.id,place,width,key,JSON.stringify(value)].filter(Boolean).join(" "));
        }
      }
      verify(rows,expected);
    });

    it(`T477.1-24 order:45 measured rows landed on the joined post-M2 revision ${width}`, () => {
      const git = (...args: string[]) => execFileSync("git",args,{encoding:"utf8"}).trim();
      const m2 = required("LOOKS_M2_SHA"), join = required("LOOKS_CHECK7_SHA");
      git("merge-base","--is-ancestor",m2,join);
      git("merge-base","--is-ancestor",join,"HEAD");
      const landed = git("show","HEAD:" + required("LOOKS_CHECK7_LANDED"));
      const measured = [...reports()].filter(([name]) => name.includes(" " + width + " "));
      const absent = measured.filter(([name,status]) => status !== "passed" || !landed.includes(name));
      if (!landed.includes(git("rev-parse",join)) || !measured.length || absent.length)
        throw Error(`read landed rows for ${join}, expected ${measured.length} passing measurements, missing or red ${absent.map(x => x[0]).join(",")}`);
    });

    it(`T477.1-4 P10:HO-134 green drives and reviewed E6 screenshots ${width}`, () => {
      const rows = reports();
      const review = readFileSync(required("LOOKS_E6_REVIEW"),"utf8");
      const errors = [];
      for (const drive of ["F10","F3","F2","B7","F5"]) {
        const tests = [...rows].filter(([title]) => title.split(/\W+/).includes(drive) && title.includes("E6") && title.includes(String(width)));
        if (!tests.length || tests.some(([,status]) => status !== "passed")) errors.push(drive + " missing or red");
        if (!review.split("\n").some(line => line.includes(drive) && line.includes("E6") &&
          line.includes(String(width)) && /\.png/.test(line) && /\b(approved|pass|right)\b/i.test(line)))
          errors.push(drive + " missing reviewer verdict on screenshot");
      }
      if (errors.length) throw Error("checked E6 drives, expected five green and reviewed, saw " + errors.join(", "));
    });
  }
});
