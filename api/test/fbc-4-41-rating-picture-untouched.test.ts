import { Script } from "node:vm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { ratingInspector } from "../src/admin/leadgen/dynamic/l6/rating-inspector";
import * as slots from "../src/admin/leadgen/dynamic/slots";
import { studioDynClient, studioDynInspectorPanels } from "../src/admin/leadgen/dynamic/studio-slots";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

const shows = ["stars", "stars_avatar", "avatar"] as const;
const slotsUnderTest = ["classic Studio", "inspector Value only"] as const;

function rating(show: typeof shows[number], avatar: { picture: string } | { var: string } = { picture: "2026/12/07/reviewer.webp" }) {
  return {
    type: "Rating", question_id: "review",
    props: { alignment: "centre", avatar, stars: 4.5, futureSetting: { weights: [2, 1] }, colour: "accent", show },
  };
}

type Rating = ReturnType<typeof rating>;
interface Group {
  populate(node: Rating, root: MiniNode): void;
  collect(node: Rating, root: MiniNode): void;
}
interface Inspector {
  select(node: Rating): void;
  collect(node: Rating): { record: Rating; changed: boolean };
  changes(): { path: string }[];
}

let html: string;
let script: Script;
beforeAll(() => {
  const groups = vi.spyOn(slots, "dynInspectorGroups").mockReturnValue([ratingInspector]);
  try {
    const inspector = renderInspectorV2({ live: true, quoteId: null, sectionPublicId: null }, { entries: ["part-rating"] });
    html = `<aside id="lg-studio-inspector">${studioDynInspectorPanels().content}</aside>${inspector}`;
    script = new Script([studioDynClient()!.script, inspectorClientScript(), "populateDynGroups"].join("\n"));
  } finally {
    groups.mockRestore();
  }
});

function openRating(slot: typeof slotsUnderTest[number], node: Rating) {
  const document = miniDocument(html);
  const window = { addEventListener() {} } as { addEventListener(): void; __LG_STUDIO_DYN__: { _groups: { l6_rating: Group } }; __LG_INSPECTOR__: Inspector };
  const populateClassic = script.runInNewContext({ document, window, Event }) as (node: Rating, tab: string) => void;
  const group = window.__LG_STUDIO_DYN__._groups.l6_rating;
  const inspector = window.__LG_INSPECTOR__;
  const populate = vi.spyOn(group, "populate");
  if (slot === "classic Studio") populateClassic(node, "content");
  else inspector.select(node);
  // The inspector populates its own draft and skips untouched widgets on save.
  // Exercise the group's collector on the exact node and slot it populated.
  const [draft, root] = populate.mock.calls[0]!;
  populate.mockRestore();
  const stars = slot === "classic Studio" ? root.querySelector("#lg-l6-rating-stars")!
    : document.querySelector('[data-insp-control="part-rating/content/stars"] select[data-insp-input]')!;
  return { group, inspector, draft, root, stars };
}

function visibleStatus(root: MiniNode) {
  return root.querySelectorAll('[role="status"]').filter(el => !el.closest("[hidden]")).map(el => el.textContent);
}

describe.each(slotsUnderTest)("%s Rating", slot => {
  it.each(shows)("preserves the exact %s picture Rating and changes only Stars", show => {
    const node = rating(show);
    const before = JSON.stringify(node);
    const expected = structuredClone(node);
    expected.props.stars = 2.5;
    const { group, inspector, draft, root, stars } = openRating(slot, node);
    expect(JSON.stringify(draft)).toBe(before);
    group.collect(draft, root);
    expect(JSON.stringify(draft)).toBe(before);
    expect(JSON.stringify(node)).toBe(before);
    if (slot === "inspector Value only") {
      const untouched = inspector.collect(node);
      expect(untouched.changed).toBe(false);
      expect(JSON.stringify(untouched.record)).toBe(before);
    }

    expect(stars.value).toBe("4.5");
    stars.value = "2.5";
    let saved = draft;
    if (slot === "classic Studio") {
      group.collect(draft, root);
    } else {
      stars.fire("change");
      const result = inspector.collect(node);
      expect(result.changed).toBe(true);
      expect(inspector.changes().map(change => change.path)).toEqual(["props.stars"]);
      saved = result.record;
    }
    expect(JSON.stringify(saved)).toBe(JSON.stringify(expected));
    group.populate(saved, root);
    group.collect(saved, root);
    expect(JSON.stringify(saved)).toBe(JSON.stringify(expected));
  });

  it.each(shows)("shows a %s picture avatar as Custom (kept) through collection", show => {
    const node = rating(show);
    const before = JSON.stringify(node);
    const { group, draft, root } = openRating(slot, node);
    expect(visibleStatus(root)).toContain("Custom (kept)");
    Object.freeze(draft.props.avatar);
    Object.freeze(draft.props);
    Object.freeze(draft);
    group.collect(draft, root);
    expect(visibleStatus(root)).toContain("Custom (kept)");
    expect(JSON.stringify(draft)).toBe(before);
  });
});

it("keeps classic stars-only avatar inputs hidden and clears the picture status on the next Rating", () => {
  const { group, root } = openRating("classic Studio", rating("stars"));
  const picker = root.querySelector("[data-dyn-pick-only]")!;
  expect(picker.closest("[hidden]")).not.toBeNull();
  const next = rating("stars", { var: "answer:first_name" });
  const before = JSON.stringify(next);
  group.populate(next, root);
  group.collect(next, root);
  expect(picker.closest("[hidden]")).not.toBeNull();
  expect(visibleStatus(root)).toEqual([]);
  expect(JSON.stringify(next)).toBe(before);
});
