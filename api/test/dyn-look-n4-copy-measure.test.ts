import { expect, it } from "vitest";
import { buildProposalV1, observeCopyPair } from "../scripts/looks-copy/to-v1";
import type { CaptureCard, InvRow, ObsRow } from "../scripts/looks-copy/types";
import type { LookShape } from "../src/admin/leadgen/looks-copy/types";
import { LOOK_SCOPE, lookCss } from "../src/public/leadgen/look/css";
import { LOOK_SHAPE } from "../src/public/leadgen/look/shape";

function card(width: number, rows: InvRow[], sy = 0): CaptureCard {
  return { n: "one", key: "one", inv: { rows, iw: width, sw: width, ih: 800, sh: 800 + sy, sy, htmlBg: "#FFFFFF", bodyBg: "#FFFFFF" } };
}
function copy(rows: ObsRow[]) {
  const { v1, issues } = buildProposalV1(rows, {
    funnel: "sample", shape: LOOK_SHAPE as unknown as LookShape, visible: r => r.orig !== r.ours,
  });
  expect(issues).toEqual([]);
  return v1;
}

function feedback(width: number, place: "top" | "bottom" | "inline", distance: number, current: number) {
  const picked = (gap: number, sy: number, original: boolean) => {
    const y = sy + (place === "top" ? gap : 800 - gap - 50);
    const pos = place === "inline" ? undefined : "fixed z9";
    const inv = card(width, original ? [
      { tag: "div", box: [20, y, width - 40, 50], pos },
      { tag: "p", box: [30, y + 12, 100, 26], t: "Answer saved" },
    ] : [
      { tag: "div", box: [20, y, width - 40, 50], pos, role: "status", da: "data-l2-toast=" + place, t: "Answer saved" },
    ], sy).inv!;
    return { ...card(width, []), picks: [{ what: "click Yes", inv }] };
  };
  return observeCopyPair(picked(distance, 135, true), picked(current, 17, false), width);
}

it("copies the fixed answer message's distance to the matching edge, including desktop and scrolled pages", () => {
  expect(copy([...feedback(390, "bottom", 24, 16), ...feedback(1280, "bottom", 30, 16)]).theme.popup)
    .toEqual({ "place.below": 24, "place.below@desktop": 30 });
  expect(copy(feedback(390, "top", 12, 16)).theme.popup).toEqual({ "place.above": 12 });
});

it("leaves inline feedback and unchanged safe-area spacing alone", () => {
  expect(copy(feedback(390, "inline", 24, 16)).theme.popup).toBeUndefined();
  expect(copy(feedback(390, "bottom", 34, 34)).theme.popup).toBeUndefined();
});

function answers(width: number, layout: "list" | "tile" | "fixed" | "offset", id = "one") {
  const column = Math.min(430, width), x = (width - column) / 2, inner = column - 40;
  const size = layout === "tile" ? (inner - 12) / 2 : layout === "fixed" ? 350 : inner;
  const inventory = (source: boolean) => {
    const rows: InvRow[] = [
      { tag: "div", box: [x, 0, column, 800], bg: "#FFFFFF" },
      { tag: "h1", box: [x + 20, 60, inner, 32], t: "Pick one", lc: "lg-headline" },
    ];
    for (const [i, t] of ["First", "Second"].entries()) {
      const left = x + 20 + (layout === "tile" ? i * (size + 12) : layout === "offset" ? 6 : 0);
      const top = 120 + (layout === "tile" ? 0 : i * 80);
      rows.push({ tag: "button", box: [left, top, source ? size : inner - 10, 64], bg: "#EEEEEE", t,
        ...(!source && { lc: "lg-btn lg-btn-answer", da: "data-component-type=ButtonAnswerGroup data-lg-part=ButtonAnswerGroup:0",
          anc: "[data-lg-section-id=" + id + "]" }) });
    }
    return { ...card(width, rows), n: id };
  };
  return observeCopyPair(inventory(true), inventory(false), width);
}

it("copies the changing question span as fill on both widths, keeping the measured pixels for comparison", () => {
  const rows = [390, 1280].flatMap(w => answers(w, "list"));
  const p = copy(rows);
  expect(rows.filter(r => r.prop === "box.width").map(r => r.orig)).toEqual(["350px", "350px", "390px", "390px"]);
  expect(p.theme.answer_card).toMatchObject({ "size.width": "fill", "size.width@desktop": "fill" });
  const css = lookCss(LOOK_SCOPE, p.theme, { desktopMin: "640px" });
  expect(css).toContain("width:100%!important");
  expect(css).not.toContain("width:350px!important");
});

it("keeps a grid's narrower part widths when the shared answer rows fill the column", () => {
  const p = copy([390, 1280].flatMap(w => [
    ...answers(w, "list"), ...answers(w, "list", "two"), ...answers(w, "tile", "tiles"),
  ]));
  expect(p.theme.answer_card).toMatchObject({ "size.width": "fill", "size.width@desktop": "fill" });
  expect(p.parts.filter(x => x.key.startsWith("size.width"))).toMatchObject([
    { section: "tiles", key: "size.width", value: "169px" },
    { section: "tiles", key: "size.width@desktop", value: "189px" },
  ]);
});

it("requires a changing column and consistent question edges before promoting a width", () => {
  expect(copy(answers(390, "list")).theme.answer_card?.["size.width"]).toBe("350px");
  for (const layout of ["fixed", "offset", "tile"] as const) {
    const p = copy([390, 1280].flatMap(w => answers(w, layout)));
    expect(p.theme.answer_card?.["size.width"]).toBe(layout === "tile" ? "169px" : "350px");
  }
});
