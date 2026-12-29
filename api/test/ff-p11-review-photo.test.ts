// FULL-FF P11: a review's photo comes from the Studio's picture picker (Upload / Library), never a typed file name.
// Drives the real inspector client (engine + the r6-p11-3 widget) on a Reviews part, with the Studio's picker
// service standing in for the overlay (it hands back the picked media key exactly as applyMediaPick does).
import { studioEvents } from "./helpers/mini-dom";
import { createContext, runInContext } from "node:vm";
import { afterAll, describe, expect, it, vi } from "vitest";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => vi.unstubAllGlobals());

(MiniNode.prototype as unknown as { dispatchEvent(e: { type: string }): boolean }).dispatchEvent = function (this: MiniNode, e) {
  this.fire(e.type);
  return true;
};

type Record_ = { type: string; question_id: string; props: { reviews: Record<string, unknown>[] } };

function boot(withPicker: boolean) {
  const html = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["part-reviews"] });
  const doc = miniDocument(`<html><body><div>${html}</div></body></html>`);
  const window = { document: doc, addEventListener() {}, setTimeout, clearTimeout, location: { pathname: "/", search: "" } } as Record<string, unknown>;
  const context = createContext({ window, document: doc, setTimeout, clearTimeout, URLSearchParams,
    fetch: async () => new Response("{}") });
  runInContext(inspectorClientScript(), context);
  const client = runInContext("window.__LG_INSPECTOR__", context) as {
    populate(entry: string, record: unknown): void; collect(record: unknown): { record: Record_; changed: boolean };
    studio?: unknown;
  };
  const picks: string[] = [];
  const record: Record_ = { type: "Reviews", question_id: "reviews_one",
    props: { reviews: [{ stars: 5, text: "Great", name: "Dana" }, { stars: 4, text: "Good", name: "Lee", photo: "old/lee.jpg" }] } };
  if (withPicker) {
    client.studio = { ...studioEvents,
      selected: () => record,
      state: () => ({ public_id: null, content: { components: [record] } }),
      openMediaPicker(target: { input: { value: string }; onpick(): void }) {
        picks.push(target.input.value);
        target.input.value = "uploads/dana-photo.webp";
        target.onpick();
      },
    };
  }
  client.populate("part-reviews", record);
  const row = (index: number) => doc.querySelector(`[data-r6-review="${index}"]`)!;
  return { doc, client, record, picks, row };
}

describe("Reviews › Content › Reviews › Photo", () => {
  it("offers the picture picker instead of a typed file name and stores the picked media key", () => {
    const { client, record, picks, row } = boot(true);
    const first = row(0);
    expect(first.querySelectorAll("input[type=text]").map(i => i.getAttribute("placeholder"))).not.toContain("Photo (media library file)");
    expect(first.textContent).not.toContain("media library file");
    const pick = first.querySelector("[data-r6-review-photo-pick]")!;
    expect(pick.textContent).toBe("Library");
    expect(first.querySelector("[data-r6-review-photo-upload]")!.textContent).toBe("Upload");
    expect(client.collect(record)).toEqual({ record, changed: false });
    pick.click();
    expect(picks).toEqual([""]);
    const edited = client.collect(record);
    expect(edited.changed).toBe(true);
    expect(edited.record.props.reviews[0]).toEqual({ stars: 5, text: "Great", name: "Dana", photo: "uploads/dana-photo.webp" });
    expect(edited.record.props.reviews[1]).toEqual(record.props.reviews[1]);
  });

  it("changes and removes a saved photo through the same row", () => {
    const { client, record, picks, row } = boot(true);
    const second = row(1);
    expect(second.querySelector("[data-r6-review-photo-pick]")!.getAttribute("title")).toBe("old/lee.jpg");
    second.querySelector("[data-r6-review-photo-pick]")!.click();
    expect(picks).toEqual(["old/lee.jpg"]);
    expect(client.collect(record).record.props.reviews[1]!.photo).toBe("uploads/dana-photo.webp");
    row(1).querySelector("[data-r6-review-photo-remove]")!.click();
    expect(client.collect(record).record.props.reviews[1]).toEqual({ stars: 4, text: "Good", name: "Lee" });
  });

  it("keeps the picker button inert where no picker service exists (no typed fallback)", () => {
    const { client, record, row } = boot(false);
    const pick = row(0).querySelector("[data-r6-review-photo-pick]")!;
    expect(pick.disabled).toBe(true);
    expect(row(0).querySelector("[data-r6-review-photo-upload]")!.disabled).toBe(true);
    pick.click();
    expect(client.collect(record)).toEqual({ record, changed: false });
  });
});
