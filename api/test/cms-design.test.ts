import { runInNewContext } from "node:vm";
import { expect, it } from "vitest";
import { judgeSource, type Finding } from "./helpers/cms-design";
import { miniDocument, type MiniNode } from "./helpers/mini-dom";

// Run the same source as judge(). A clipped ancestor leaves the word's range
// intact, so a hit test alone still finds the sheet over it.
async function measure(html: string, clipPath?: string): Promise<Finding[]> {
  const document = miniDocument(`<main>${html}</main>${clipPath ? "<aside>Sheet</aside>" : ""}`);
  const rect = { left: 10, top: 10, right: 70, bottom: 24, width: 60, height: 14 };
  const style = {
    fontFamily: "Inter", fontSize: "11px", fontWeight: "400", color: "rgb(107, 116, 134)",
    backgroundColor: "rgba(0, 0, 0, 0)", overflowX: "visible", overflowY: "visible", clip: "auto",
  };
  for (const e of document.querySelectorAll("*")) {
    for (const n of e.childNodes) if (n.nodeType === 3) Object.assign(n, { data: n.text });
    Object.assign(e, {
      title: "", parentElement: e.parentNode?.nodeType === 1 ? e.parentNode : null,
      matches: (selector: string) => e.closest(selector) === e,
      contains: (other: MiniNode) => e === other || e.all().includes(other),
      checkVisibility: () => true, getBoundingClientRect: () => rect,
    });
  }
  Object.assign(document, {
    fonts: [{ family: "Inter", weight: "400", status: "loaded" }], getAnimations: () => [],
    createRange: () => ({ selectNodeContents() {}, getClientRects: () => [rect] }),
    elementFromPoint: () => document.querySelector("aside"),
    head: { appendChild: () => ({ remove() {} }) },
  });
  return runInNewContext(`(${judgeSource()})({ root: "main" })`, {
    document, innerWidth: 390, innerHeight: 844, scrollX: 0, scrollY: 0, scrollTo() {},
    getComputedStyle: (e: MiniNode) => ({ ...style, clipPath: e.hasAttribute("data-clip") ? clipPath : "none" }),
  });
}

it.each(["when", "When"])("rejects a grey %s mark in a row", async word => {
  const findings = await measure(`<table><tr><td><span>${word}</span></td></tr></table>`);
  expect(findings).toEqual([{ rule: "Look", says: '"when" in #6b7486 on nothing instead of #5b3fd6 on #efeaff' }]);
});

it.each([
  "<table><thead><tr><th>When</th></tr></thead></table>",
  '<div role="columnheader"><span>When</span></div>',
  "<table><caption>When</caption></table>",
])("allows a grey heading %s", async html => {
  expect(await measure(html)).toEqual([]);
});

const heading = "<table><thead data-clip><tr><th>Moment</th></tr></thead></table>";
it.each(["none", "inset(25%)", "inset(50% 0px 0px 0px)"])("reports a covered word with %s", async clip => {
  expect(await measure(heading, clip)).toContainEqual({ rule: "Phone and computer", says: "covered by Sheet: Moment" });
});

it("ignores the same sheet over a heading clipped to a point", async () => {
  expect(await measure(heading, "inset(50%)")).toEqual([]);
});
