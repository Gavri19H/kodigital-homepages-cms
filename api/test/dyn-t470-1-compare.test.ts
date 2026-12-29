import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";

import { looksMoveCompareScript } from "../src/admin/leadgen/looks-move/compare-view";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const CARD = "data-lg-looks-compare-card";
const SLOT = "[data-lg-looks-compare-picture-diff]";
const PENDING = "Picture difference: not measured yet";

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
// Keep the picture-slot test's frame driver. Route all reads and writes (including
// requests made by the importer) through the same SQLite-backed admin router.
import { seed, routerFetch, ADMIN } from "./helpers/dyn-look-s6-apply";
import { markOlderEngine } from "./helpers/dyn-look-engine-marker";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { vi } from "vitest";
type Id = { public_id: string };
type Quote = { funnels: Array<Id & { variants: Id[] }> };
const next = { type: "ContinueButton", question_id: "next" };

describe("piece 1", () => {
  for (const width of [390, 1280]) it(`T470.1-13 P10:CRA-094 import and reopen Compare ${width}`, async () => {
    vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
    ensureDynamicRegistered();
    const db = seed();
    try {
      const send = routerFetch(db);
      async function call<T = Id>(method: string, path: string, body: unknown, status = 200) {
        const res = await send(ADMIN + "/api/admin/leadgen" + path, {
          method, body: JSON.stringify(body), headers: { "content-type": "application/json" },
        });
        const raw = await res.text();
        expect(res.status, method + " " + path + " " + raw.slice(0, 120)).toBe(status);
        return JSON.parse(raw) as T;
      }
      async function quoteWith(name: string, screens: string[]) {
        const quote = await call<Quote>("POST", "/quotes", { quote_name: name, activity: "quote_funnel", verticals: ["life"] }, 201);
        const funnel = quote.funnels[0]!;
        await markOlderEngine(db, funnel.public_id); // only an older funnel can be moved; a new one is born on the newer engine
        const sections: string[] = [];
        for (const screen of screens) {
          sections.push((await call("POST", "/sections", { section_name: `${name} ${screen}`, headline_text: screen,
            activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
            content_json: { components: [next] } }, 201)).public_id);
        }
        await call("PUT", `/variants/${funnel.variants[0]!.public_id}`, {
          pages: sections.map(section => ({ slots: [{ kind: "fixed", section_id: section }] })),
        });
        return { funnel: funnel.public_id, sections };
      }
      const a = await quoteWith("First", ["One", "Two"]);
      const b = await quoteWith("Second", ["Three"]);
      const writes: string[] = [];
      async function open(id: string) {
        const host = new MiniNode("div");
        const fetch = async (path: string, init: RequestInit) => {
          const response = await send(ADMIN + path, init);
          if (init.method !== "GET" && !path.endsWith("/preview"))
            writes.push(path + " " + response.status);
          return response;
        };
        runInNewContext(`(${looksMoveCompareScript})(host, id)`, {
          host, id, fetch, innerWidth: width, document: miniDocument(""),
          setTimeout, clearTimeout, FileReader: FixtureFileReader,
        });
        await loadFrames(host);
        return host;
      }
      const slots = (host: MiniNode) => host.querySelectorAll(SLOT).map(s => s.textContent);
      const first = await open(a.funnel);
      const values = [1.25, 8];
      await loadPictures(first, JSON.stringify({ cards: a.sections.map((section, i) =>
        ({ sections: [section], width, pixelPct: values[i] })).reverse() }));
      const expected = values.map(v => `Picture difference: ${v} % at ${width}`);
      expect(slots(first), "import remaining.json by section").toEqual(expected);
      expect(slots(await open(b.funnel))).toEqual([PENDING]);
      const actual = slots(await open(a.funnel));
      expect(actual.join(", "), `Import → reopen saw ${actual}, writes [${writes}], expected ${expected}`).toBe(expected.join(", "));
      expect(writes).toContainEqual(expect.stringMatching(/ 2\d\d$/));
    } finally {
      db.close();
      vi.unstubAllGlobals();
    }
  });
});
