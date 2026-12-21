import { setImmediate } from "node:timers/promises";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { LOOKS_MOVE_COMPARE_FAILED, LOOKS_MOVE_IDENTICAL } from "../src/admin/leadgen/looks-move/compare-diff";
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

function expectSlots(host: MiniNode, ids: string[]) {
  const rows = host.querySelectorAll(`[${CARD}]`);
  expect(rows.map(row => row.getAttribute(CARD))).toEqual(ids);
  for (const row of rows) {
    const slots = row.querySelectorAll(SLOT);
    expect(slots).toHaveLength(1);
    expect(slots[0]!.textContent).toBe(PENDING);
    expect(slots[0]!.closest("[data-lg-looks-compare-diff]")).toBeNull();
  }
  expect(host.querySelectorAll(SLOT)).toHaveLength(ids.length);
  expect(host.textContent.split(PENDING).length - 1).toBe(ids.length);
  return rows;
}

describe("S9 F5 per-card picture difference", () => {
  it("shows one pending slot beside each identical or differing first paint", async () => {
    const ids = ["s1", "s2", "s3"];
    const host = comparison(ids);
    await loadFrames(host);
    const rows = expectSlots(host, ids);
    expect(rows[0]!.querySelector("[data-lg-looks-compare-diff]")?.textContent).toBe(LOOKS_MOVE_IDENTICAL);
    expect(rows[1]!.querySelector("[data-lg-looks-compare-differences]")?.textContent).toContain("only in newer engine");
    expect(host.querySelector("[data-lg-looks-move-confirm]")).toBeTruthy();
  });

  it("retains the slot when a card's first paint cannot be compared", async () => {
    const ids = ["s1", "s2"];
    const host = comparison(ids);
    await loadFrames(host, "s1");
    const rows = expectSlots(host, ids);
    expect(rows[0]!.querySelector("[data-lg-looks-compare-diff]")?.textContent).toBe(LOOKS_MOVE_COMPARE_FAILED);
    expect(host.querySelector("[data-lg-looks-move-confirm]")).toBeNull();
  });

  it("replaces the old rows and their slots on Compare again", async () => {
    const first = ["s1", "s2"], next = ["s2"];
    const host = comparison(first, next);
    await loadFrames(host, "s1");
    const oldRows = expectSlots(host, first);
    host.querySelector("[data-lg-looks-compare-again]")!.click();
    await loadFrames(host);
    const rows = expectSlots(host, next);
    expect(rows[0]).not.toBe(oldRows[1]);
    expect(host.querySelector("[data-lg-looks-move-confirm]")).toBeTruthy();
  });

  it("loads both widths by section id, including a picture shared by two sections", async () => {
    const host = comparison(["s1", "s2", "s3"]);
    await loadFrames(host);
    await loadPictures(host, JSON.stringify({ cards: [
      { sections: ["s2"], width: 1280, pixelPct: 1.25 },
      { sections: ["s1", "s3"], width: 390, pixelPct: 0 },
      { sections: ["s2"], width: 390, pixelPct: 8 },
      { sections: ["s1", "s3"], width: 1280, pixelPct: 3.5 },
    ] }));
    expect(host.querySelectorAll(SLOT).map(slot => slot.textContent)).toEqual([
      "Picture difference: 0 % at 390, 3.5 % at 1280",
      "Picture difference: 8 % at 390, 1.25 % at 1280",
      "Picture difference: 0 % at 390, 3.5 % at 1280",
    ]);
    expect(host.querySelector("[data-lg-looks-compare-differences]")?.textContent).toContain("only in newer engine");
  });

  it("leaves a missing section unmeasured when the file covers another card", async () => {
    const host = comparison(["s1", "s2"]);
    await loadFrames(host);
    await loadPictures(host, JSON.stringify({ cards: [
      { sections: [], width: 390, pixelPct: 10 },
      { sections: ["s2"], width: 390, pixelPct: 4 },
      { sections: ["s2"], width: 1280, pixelPct: 6 },
    ] }));
    expect(host.querySelectorAll(SLOT).map(slot => slot.textContent)).toEqual([
      PENDING, "Picture difference: 4 % at 390, 6 % at 1280",
    ]);
  });

  it("reports bad JSON in a plain error line without changing loaded or pending slots", async () => {
    const host = comparison(["s1", "s2"]);
    await loadFrames(host);
    await loadPictures(host, JSON.stringify({ cards: [
      { sections: ["s1"], width: 390, pixelPct: 1 },
      { sections: ["s1"], width: 1280, pixelPct: 2 },
    ] }));
    await loadPictures(host, "{broken");
    expect(host.querySelector('[role="alert"]')?.textContent).toBe("Could not read remaining.json. Choose a valid file from the copy tool.");
    expect(host.querySelectorAll(SLOT).map(slot => slot.textContent)).toEqual([
      "Picture difference: 1 % at 390, 2 % at 1280", PENDING,
    ]);
  });
});
