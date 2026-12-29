import { describe, expect, it, vi } from "vitest";
import * as lastLane from "../src/admin/leadgen/looks-move";
import { toPublicComponent } from "../src/public/leadgen/config-dto";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { leadgenPublicRouter } from "../src/public/leadgen/runtime-routes";
import { SEC, seed } from "./helpers/dyn-look-s6-apply";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { addSite, env } from "./helpers/x06-a2-sqlite";

// dyn-f-registry rollback, exercised through the two public DTO entry points.
describe("piece 1", () => {
  it("T449.3-15 P09:R7-259 keeps a legacy page and its components readable after a lane throws", async () => {
    const db = seed();
    const site = "marker";
    const zip = { type: "ZIPInputQuestion", question_id: "postal", internal_field: "postal", answer_type: "string" } as const;
    try {
      addSite(db, site, "Example", "home");
      db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES (?, ?, 'active')").run(site, site + ".example");
      db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES (?, 61, 1)").run(site);
      db.prepare("UPDATE leadgen_sections SET content_json = ?").run('{"components":[]}');
      db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE public_id = ?").run(JSON.stringify({ components: [zip] }), SEC.a);
      const read = async (path: string) => {
        const response = await leadgenPublicRouter.request("https://marker.example" + path, { headers: { Cookie: "ko_sid=test" } },
          { ...env(db), CACHE: makeKvStub().kv, EDGE_INNER: "1" });
        const body = await response.text();
        if (response.status !== 200) return { error: response.status };
        return JSON.parse(path === "/lg" ? /id="lg-config">([^<]+)/.exec(body)![1]! : body);
      };
      const page = await read("/lg");
      expect(page.funnel_variant_id).toBeTruthy();
      const url = "/lg/config/" + page.funnel_variant_id;
      const config = await read(url);
      expect(JSON.stringify(config)).toContain("postal");
      const before = toPublicComponent(zip);
      vi.spyOn(lastLane, "register").mockImplementation(() => { throw new Error("failed optional lane"); });
      const failures: string[] = [];
      for (const [name, action, expected] of [
        ["component", () => toPublicComponent(zip), before], ["/lg", () => read("/lg"), page], ["config", () => read(url), config],
      ] as const) {
        __resetDynamicRegistryForTests();
        try {
          const actual: any = await action();
          if (JSON.stringify(actual) !== JSON.stringify(expected)) failures.push(name + " returned " + (actual.error ?? "different data"));
        } catch (error) { failures.push(name + " threw " + String(error)); }
      }
      expect(failures.join(", "), "Read legacy ZIP with failing lane, expected unchanged page, config and component").toBe("");
    } finally {
      vi.restoreAllMocks();
      __resetDynamicRegistryForTests();
      db.close();
    }
  });
});
import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { looksMoveCompareScript } from "../src/admin/leadgen/looks-move/compare-view";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const CARD = "data-lg-looks-compare-card";
const SLOT = "[data-lg-looks-compare-picture-diff]";


class FixtureFileReader {
  result = "";
  onload?: () => void;
  async readAsText(file: File) {
    this.result = await file.text();
    this.onload?.();
  }
}

async function loadPictures(host: MiniNode, text: string) {
  const input = host.querySelector('input[type="file"]')!;
  expect(input).toBeTruthy();
  Object.assign(input, { files: [new File([text], "remaining.json")] });
  input.fire("change");
  await setImmediate();
}

function comparison(...runs: string[][]) {
  const host = new MiniNode("div");
  let run = 0;
  async function fetch(url: string, init: { method: string; body: string }) {
    if (init.method === "GET" && url.endsWith("/compare")) {
      const cards = runs[run++]!.map(section_public_id => ({ section_public_id }));
      return Response.json({ token: String(run), cards });
    }
    if (init.method === "GET" && url.includes("/sections/")) {
      return Response.json({ content_json: { components: [] } });
    }
    if (init.method === "POST" && url.endsWith("/sections/preview")) {
      const { section_public_id, engine } = JSON.parse(init.body);
      const extra = section_public_id === "s2" && engine === "dyn" ? "<span></span>" : "";
      return Response.json({ preview: { html: '<div id="lg-funnel-root">' + extra + '</div>' } });
    }
    throw new Error("Unexpected request " + url);
  }
  runInNewContext(`(${looksMoveCompareScript})(host, "synthetic")`, {
    host, fetch, document: miniDocument(""), setTimeout, clearTimeout, FileReader: FixtureFileReader,
  });
  return host;
}

// Let the synthetic replies settle, then load the actual srcdoc markup into the embedded first-paint diff.
async function loadFrames(host: MiniNode, unreadable?: string) {
  await setImmediate();
  for (const frame of host.querySelectorAll("iframe")) {
    const doc = miniDocument(frame.getAttribute("srcdoc")!);
    const failed = frame.closest(`[${CARD}]`)?.getAttribute(CARD) === unreadable;
    const defaultView = { getComputedStyle: () => ({ getPropertyValue: () => "" }) };
    Object.assign(frame, { contentDocument: failed ? null : { ...doc, defaultView } });
    frame.fire("load");
  }
  await setImmediate();
}

describe("piece 2", () => {
  for (const width of [390, 1280]) it("T449.3-14 P08:CP-P13 requires both picture percentages for every card " + width, async () => {
    const host = comparison(["s1", "s2"], ["s1", "s2"]);
    const ready = () => {
      const move = host.querySelector("[data-lg-looks-move-confirm]");
      return !!move && !move.disabled && !move.closest("[hidden]");
    };
    await loadFrames(host);
    const early = ready();
    const cards = [
      { sections: ["s1"], width: 390, pixelPct: 0 },
      { sections: ["s1"], width: 1280, pixelPct: 3.5 },
      { sections: ["s2"], width: width === 390 ? 1280 : 390, pixelPct: 8 },
    ];
    await loadPictures(host, JSON.stringify({ cards }));
    const partial = ready();
    cards.push({ sections: ["s2"], width, pixelPct: 1.25 });
    await loadPictures(host, JSON.stringify({ cards }));
    const slots = host.querySelectorAll(SLOT).map(node => node.textContent);
    const complete = ready();
    host.querySelector("[data-lg-looks-compare-again]")!.click();
    await loadFrames(host);
    const stale = ready();
    const observed = [early, partial, complete, stale].join("/");
    expect(observed, "Compare → load partial → full report → compare again, Confirm enabled " + observed + ", expected false/false/true/false").toBe("false/false/true/false");
    expect(slots.join("|")).toBe("Picture difference: 0 % at 390, 3.5 % at 1280|Picture difference: " +
      (width === 390 ? "1.25 % at 390, 8 % at 1280" : "8 % at 390, 1.25 % at 1280"));
  });
});
