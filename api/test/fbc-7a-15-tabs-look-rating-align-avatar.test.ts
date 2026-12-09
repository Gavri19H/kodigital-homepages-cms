import { runInNewContext } from "node:vm";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { parseSectionComponents, projectSectionComponents } from "../src/public/leadgen/config-dto";
import { getFunnelDesign } from "../src/public/leadgen/designs/registry";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { __resetDynamicRegistryForTests } from "../src/public/leadgen/dynamic/registry";
import { mediaUrl } from "../src/public/view-models/media-url";
import { miniDocument, parseHtml } from "./helpers/mini-dom";

beforeAll(() => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
});
afterAll(() => {
  __resetDynamicRegistryForTests();
  vi.unstubAllGlobals();
});

const stages = ["Begin & learn", "Try <one>", "Practice", "Rest", "Repeat", "Build", "Review", "Finish"].map(tab =>
  ({ tab, title: "Stage: " + tab, text: "" }));
const plan = (settings: Record<string, unknown> = {}) => ({ type: "PlanStages", question_id: "plan", props: { stages, ...settings } });
const rating = (props: Record<string, unknown>) => ({ type: "Rating", question_id: "rating", props });
const errors = (part: unknown) => validateSectionContent({ components: [part] }).errors;

function saved(part: unknown) {
  expect(errors(part)).toEqual([]);
  const nodes = parseSectionComponents(JSON.stringify({ components: [part] }));
  return { published: projectSectionComponents(nodes)[0]!, html: renderSectionComponents(nodes, getFunnelDesign()) };
}

it.each(["pills", "underline", "numbers", "dots"])("saves and renders the %s look with named tabs and a visible selection", look => {
  const { published, html } = saved(plan({ tabs_look: look }));
  expect(published.props).toEqual({ stages, tabs_look: look });
  const host = parseHtml(html);
  const row = host.querySelector('[role="tablist"]')!;
  const tabs = row.querySelectorAll('[role="tab"]');
  expect(row.getAttribute("data-lg-plan-tabs-look")).toBe(look);
  expect(tabs).toHaveLength(stages.length);
  expect(tabs.map(tab => tab.getAttribute("aria-selected"))).toEqual(stages.map((_, i) => String(i === 0)));
  const css = host.querySelectorAll("style").map(style => style.textContent).join("\n");
  expect(css).toMatch(/\.lg-plan-tabs\{[^}]*flex-wrap:nowrap[^}]*max-width:100%[^}]*overflow-x:auto/);
  expect(css).toMatch(/\[data-lg-dyn="PlanStages"\]\{[^}]*min-width:0[^}]*contain:inline-size/);
  if (look === "numbers") {
    tabs.forEach((tab, i) => {
      const marker = tab.querySelector('[aria-hidden="true"]')!;
      expect(marker.textContent).toBe(String(i + 1));
      expect(tab.textContent).toBe(marker.textContent + stages[i]!.tab);
    });
    expect(css).toMatch(/\.lg-plan-number\{[^}]*border-radius:50%/);
    expect(css).toMatch(/\[aria-selected="true"\] \.lg-plan-number\{[^}]*background:var\(--lg-dyn-role-/);
  } else if (look === "dots") {
    expect(tabs.map(tab => tab.querySelector(".lg-plan-dot-label")!.textContent)).toEqual(stages.map(stage => stage.tab));
    expect(css).toMatch(/\.lg-plan-dot-label\{[^}]*clip-path:inset\(50%\)/);
    expect(css).toMatch(/\[role="tab"\]::before\{[^}]*border-radius:50%/);
    expect(css).toMatch(/\[aria-selected="true"\]::before\{[^}]*background:var\(--lg-dyn-role-/);
  } else {
    expect(tabs.map(tab => tab.textContent)).toEqual(stages.map(stage => stage.tab));
    if (look === "underline") {
      expect(css).toMatch(/\[data-lg-plan-tabs-look="underline"\] \[role="tab"\]\{[^}]*border-block-end:2px solid transparent/);
      expect(css).toMatch(/\[data-lg-plan-tabs-look="underline"\] \[aria-selected="true"\]\{[^}]*border-block-end-color:var\(--lg-dyn-role-/);
    } else {
      expect(css).toMatch(/\[data-lg-plan-tabs-look="pills"\] \[role="tab"\]\{[^}]*border-radius:var\(--lg-radius-full/);
      expect(css).toMatch(/\.lg-plan-tabs \[aria-selected="true"\]\{[^}]*background:var\(--lg-dyn-role-/);
    }
  }
});

it.each(["pills", "underline", "numbers", "dots"])("keeps the shown %s tab in sync with tap, keyboard and Continue", look => {
  const { published, html } = saved(plan({ tabs_look: look, small_bar_fills: true }));
  const document = miniDocument("<section>" + html + "</section>");
  const register = vi.fn<(name: string, hooks: Record<string, (...args: unknown[]) => unknown>) => void>();
  runInNewContext(LG_DYN_PACKS["plan-stages"]!.js, {
    document, window: { __LG_DYN__: { register }, getComputedStyle: () => ({ direction: "ltr" }) },
  });
  const hooks = register.mock.calls.find(([name]) => name === "plan-stages")![1];
  const section = document.querySelector("section")!;
  const host = section.querySelector('[data-lg-dyn="PlanStages"]')!;
  const row = Object.assign(host.querySelector('[role="tablist"]')!, { scrollLeft: 0 });
  const tabs = row.querySelectorAll('[role="tab"]');
  const panel = host.querySelector('[role="tabpanel"]')!;
  // A 390px viewport with 16px section padding on either side. mini-dom supplies no layout.
  const width = 390 - 2 * 16;
  const tabWidth = look === "dots" ? 48 : 128;
  const rect = (left: number, width: number) => ({ left, right: left + width, top: 0, bottom: 44, width, height: 44 });
  row.getBoundingClientRect = () => rect(0, width);
  tabs.forEach((tab, i) => { tab.getBoundingClientRect = () => rect(i * tabWidth - row.scrollLeft, tabWidth); });
  expect(hooks.renderComponent!(published, host)).toBe(true);
  hooks.screenEnter!(0, {}, section);
  function shown(index: number) {
    expect(tabs.filter(tab => tab.getAttribute("aria-selected") === "true")).toEqual([tabs[index]]);
    expect(tabs.filter(tab => tab.getAttribute("tabindex") === "0")).toEqual([tabs[index]]);
    expect(panel.getAttribute("aria-labelledby")).toBe(tabs[index]!.id);
    expect(panel.querySelector("h3")!.textContent).toBe(stages[index]!.title);
    expect(host.querySelector('[role="progressbar"]')!.getAttribute("aria-valuenow")).toBe(String(index + 1));
  }
  shown(0);
  tabs[1]!.click();
  shown(1);
  expect(hooks.beforeNext!(0)).toBe(false);
  shown(2);
  tabs[2]!.fire("keydown", { key: "End" });
  shown(stages.length - 1);
  expect(tabs.at(-1)!.focused).toBe(true);
  expect(row.scrollLeft).toBe(stages.length * tabWidth - width);
});

it("keeps the original tab row, styles and projected fields when Tabs look is absent", () => {
  const { html, published } = saved(plan());
  expect(published.props).toEqual({ stages });
  expect(html).toContain('<div class="lg-plan-tabs" role="tablist" aria-label="Plan stages"><button type="button" role="tab" aria-selected="true" tabindex="0">Begin &amp; learn</button>');
  expect(html).not.toMatch(/data-lg-plan-tabs-look|lg-plan-number|lg-plan-dot-label/);
});

const letterRating = { stars: 4.5, colour: "accent", show: "stars_avatar", avatar: { letter: "<S" } };
it.each([["left", "flex-start"], ["centre", "center"]])("aligns both avatar and stars at %s on their shared flex row", (alignment, justify) => {
  const { published, html } = saved(rating({ ...letterRating, alignment }));
  expect(published.props).toEqual({ ...letterRating, alignment });
  const row = parseHtml(html).querySelector(".lg-dyn-rating")!;
  expect(row.getAttribute("style")).toContain("justify-content:" + justify);
  const original = parseHtml(saved(rating(letterRating)).html).querySelector(".lg-dyn-rating")!;
  expect(row.innerHTML).toBe(original.innerHTML);
  expect(row.children.map(child => child.hasAttribute("data-lg-rating-avatar") || child.hasAttribute("data-lg-rating-stars"))).toEqual([true, true]);
});

it("preserves the legacy Rating row and both text avatar sources with alignment omitted", () => {
  for (const avatar of [{ letter: "<S" }, { var: "answer:name" }]) {
    const props = { ...letterRating, avatar };
    const { published, html } = saved(rating(props));
    expect(published.props).toEqual(props);
    const row = parseHtml(html).querySelector(".lg-dyn-rating")!;
    expect(row.getAttribute("style")).toBe("display:flex;align-items:center;gap:var(--lg-space-sm,.75rem)");
    expect(row.querySelector("[data-lg-rating-avatar]")!.textContent).toBe(avatar.letter ?? "");
    expect(row.querySelector("img")).toBeNull();
  }
});

it.each(["avatar", "stars_avatar", "stars"])("publishes the bare picture key and respects the %s display choice", show => {
  const picture = '2026/12/People/Jo & Ali".webp';
  const { published, html } = saved(rating({ ...letterRating, show, alignment: "centre", avatar: { picture } }));
  expect(published.props).toMatchObject({ avatar: { picture } });
  const row = parseHtml(html).querySelector(".lg-dyn-rating")!;
  const avatar = row.querySelector("[data-lg-rating-avatar]");
  if (show === "stars") {
    expect(avatar).toBeNull();
    expect(row.querySelector("img")).toBeNull();
    return;
  }
  const image = row.querySelector("img")!;
  expect(image.getAttribute("src")).toBe(mediaUrl(picture));
  expect(image.getAttribute("alt")).toBe("");
  expect(image.closest('[aria-hidden="true"]')).toBeTruthy();
  expect(avatar!.getAttribute("style")).toContain("width:2.5em;height:2.5em;border-radius:var(--lg-radius-full,50%)");
  expect(image.getAttribute("style")).toContain("object-fit:cover");
  expect(row.querySelectorAll("[data-lg-rating-star]")).toHaveLength(show === "avatar" ? 0 : 5);
});

it.each(["wide", "", null, 3])("rejects an invalid Tabs look (%s) at its field", value => {
  expect(errors(plan({ tabs_look: value }))).toEqual([expect.objectContaining({
    path: "components[0].props.tabs_look", message: expect.stringMatching(/pills.*underline.*numbers.*dots/i),
  })]);
});

it.each(["center", "", null, 3])("rejects an invalid Rating alignment (%s) at its field", alignment => {
  expect(errors(rating({ alignment }))).toEqual([expect.objectContaining({
    path: "components[0].props.alignment", message: expect.stringMatching(/left.*centre/i),
  })]);
});

it.each(["", " __pic", "__pending__", "https://example.test/a.webp", "/a.webp", "../a.webp", "a//b", "a\\b", "a?q", "a#b", "x".repeat(301), null])
  ("requires a picked media key for an avatar picture (%s)", picture => {
    expect(errors(rating({ show: "avatar", avatar: { picture } }))).toEqual([expect.objectContaining({
      path: "components[0].props.avatar.picture", message: expect.stringMatching(/media library/i),
    })]);
  });

it.each([{ letter: "S" }, { var: "answer:name" }, { letter: "S", var: "answer:name" }])("rejects a picture combined with another avatar source (%j)", other => {
  expect(errors(rating({ show: "avatar", avatar: { ...other, picture: "faces/jo.webp" } }))).toEqual([expect.objectContaining({
    path: "components[0].props.avatar", message: expect.stringMatching(/one|not both/i),
  })]);
});

it("keeps the existing message for competing text sources and names unknown avatar fields", () => {
  expect(errors(rating({ avatar: { letter: "S", var: "answer:name" } }))).toEqual([expect.objectContaining({
    path: "components[0].props.avatar", message: "Type a letter or pick a variable for the avatar, not both.",
  })]);
  expect(errors(rating({ avatar: { picture: "faces/jo.webp", size: 4 } }))).toEqual([expect.objectContaining({
    path: "components[0].props.avatar.size", message: "The avatar has no setting named 'size'.",
  })]);
});
