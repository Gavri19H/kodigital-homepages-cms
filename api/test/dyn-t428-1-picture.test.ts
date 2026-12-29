import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { describe, it } from "vitest";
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
import { ADMIN, FUNNEL, SEC, seed, routerFetch } from "./helpers/dyn-look-s6-apply";
import { report } from "./helpers/dyn-t428-screen";

describe("piece 5", () => {
  for (const width of [390, 1280]) it(`T428.2-12 P08:CP-E85 ${width}`, async () => {
    const db = seed(), faults: string[] = [];
    try {
      const send = routerFetch(db), path = "/api/admin/leadgen/dyn/looks-move/" + FUNNEL;
      const cards = [
        { sections: [SEC.b], width: 1280, pixelPct: 1.25 },
        { sections: [SEC.a, SEC.c], width: 390, pixelPct: 0 },
        { sections: [SEC.b], width: 390, pixelPct: 8 },
        { sections: [SEC.a, SEC.c], width: 1280, pixelPct: 3.5 },
      ];
      const put = () => send(ADMIN + path + "/picture-differences", { method: "PUT",
        headers: { "Content-Type": "application/json" }, body: JSON.stringify({ cards }) });
      const stored = await put();
      if (!stored.ok) faults.push("admin writer returned " + stored.status + " expected saved remaining.json cards");
      else if (!(await put()).ok) faults.push("repeat upload refused");
      for (const action of ["compare", "reload"]) {
        const host = new MiniNode("div");
        runInNewContext(`(${looksMoveCompareScript})(host, "${FUNNEL}")`, {
          host, fetch: async (url: string, init: RequestInit) => {
            // As in S9, isolate the two unrelated paint frames. Both the
            // comparison list and all measurement reads use the real admin.
            if (url.endsWith("/sections/preview"))
              return Response.json({ preview: { html: '<div id="lg-funnel-root"></div>' } });
            if (url.includes("/sections/")) return Response.json({ content_json: { components: [] } });
            return send(new URL(url, ADMIN).href, init);
          },
          document: miniDocument(""), setTimeout, clearTimeout, FileReader: FixtureFileReader, innerWidth: width,
        });
        await loadFrames(host);
        for (const id of Object.values(SEC)) {
          const row = host.querySelectorAll("[" + CARD + "]").find(n => n.getAttribute(CARD) === id);
          const got = row?.querySelector(SLOT)?.textContent;
          const want = "Picture difference: " + (id === SEC.b ? "8 % at 390, 1.25 % at 1280" : "0 % at 390, 3.5 % at 1280");
          if (got !== want) faults.push(action + " " + id.slice(-2) + " saw " + got + " expected " + want);
        }
      }
      report("Write measured cards then open F5 without a file", faults);
    } finally { db.close(); }
  });
});
