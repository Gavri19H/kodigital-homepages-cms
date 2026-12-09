import { afterAll, afterEach, beforeAll, expect, it, vi } from "vitest";
import { validateSectionContent, type LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type LeadgenPublicConfig, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import * as l1 from "../src/public/leadgen/dynamic/l1";
import { evaluateTree } from "../src/public/leadgen/dynamic/l1/calc";
import { matchRuleGroups } from "../src/public/leadgen/dynamic/l1/cond";
import { __resetDynamicRegistryForTests, dynOptionGroups, packsFor, registerDynamicLanes, usesDynamic } from "../src/public/leadgen/dynamic/registry";
import { validateValue } from "../src/public/leadgen/runtime/validation";
import { visiblePage } from "./helpers/leadgen-visible-paint";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

function date(look?: string): LeadgenComponentNode {
  return { type: "DateQuestion", question_id: "q_birth", internal_field: "birth", required: true,
    props: { min: "2023-02-10", max: "2024-03-02", ...(look && { dyn: { date_look: { look } } }) } };
}
const render = (node: LeadgenComponentNode) => renderSectionComponents([node], defaultFunnelDesign);
const config = (part: PublicSectionComponent) => ({ sections: [{ components: [part] }] }) as LeadgenPublicConfig;
let classic: string;
beforeAll(() => { __resetDynamicRegistryForTests(); classic = render(date()); registerDynamicLanes([l1]); });
afterAll(__resetDynamicRegistryForTests);
afterEach(() => vi.unstubAllGlobals());

it("keeps the native date bytes, classic engine and empty pack list without Look", () => {
  expect(render(date())).toBe(classic);
  const plain = config(projectSectionComponents([date()])[0]!);
  expect(usesDynamic(plain)).toBe(false);
  expect(packsFor(plain)).toEqual({ first: [], later: [] });
});

it("accepts only the four Look values on Date parts", () => {
  const group = dynOptionGroups().find(g => g.key === "date_look");
  expect(group?.forTypes).toEqual(["DateQuestion"]);
  expect(group!.project({}, date())).toBeUndefined();
  expect(validateSectionContent({ components: [date("other")] }).errors[0]?.path).toContain("date_look.look");
  expect(projectSectionComponents([date("other")])[0]?.dyn).toBeUndefined();
});

type Hooks = {
  boot(api: { answers(): Record<string, string> }): void;
  decorateComponent(part: PublicSectionComponent, host: MiniNode): void;
  screenEnter(i: number, section: { components: PublicSectionComponent[] }, el: MiniNode): void;
};
async function visit(look: string) {
  const node = date(look), part = projectSectionComponents([node])[0]!;
  expect(validateSectionContent({ components: [node] }).errors).toEqual([]);
  expect(packsFor(config(part)).first).toContain("l1-inputs");
  const doc = miniDocument(render(node)), input = doc.querySelector('input[type="date"]')!;
  const events: string[] = [], answers: Record<string, string> = {};
  Object.assign(input, {
    after(el: MiniNode) { const p = input.parentNode!; p.childNodes.splice(p.childNodes.indexOf(input) + 1, 0, el); el.parentNode = p; },
    dispatchEvent(e: Event) { expect(e.bubbles).toBe(true); input.fire(e.type); return true; },
  });
  for (const name of ["input", "change"]) doc.addEventListener(name, e => {
    const field = e.target.closest("[data-lg-input]")?.getAttribute("data-lg-field");
    if (field) { events.push(e.type); answers[field] = e.target.value; }
  });
  vi.stubGlobal("document", doc);
  const { hooks, css } = await vi.importActual<{ hooks: Hooks; css: string }>("../src/public/leadgen/dynamic/l1/client/inputs");
  hooks.boot({ answers: () => answers });
  hooks.decorateComponent(part, input);
  expect(doc.querySelectorAll("[data-lg-input]")).toEqual([input]);
  expect(input.getAttribute("aria-hidden")).toBe("true");
  expect(input.value).toBe("");
  expect(events).toEqual([]);
  for (const viewport of ["mobile", "desktop"] as const) {
    const { visible } = visiblePage(css, doc.root.innerHTML, viewport);
    const panel = visible.find(n => n.el.attrs.get("data-look") === look);
    expect(panel?.style.get("max-width")?.value).toBe("100%");
    if (look === "scroll_wheels") {
      const option = visible.find(n => n.el.attrs.get("data-value") === "01");
      expect(option?.style.get("height")?.value).toBe("44px");
      expect(option?.style.has("content")).toBe(false);
    }
  }
  const find = (label: string) => doc.querySelectorAll("[aria-label]").find(n => n.getAttribute("aria-label") === label) ?? null;
  function back(value: string) {
    answers.birth = value; input.value = ""; events.length = 0;
    hooks.screenEnter(0, { components: [part] }, doc.root);
    expect(input.value).toBe(value);
    expect(events).toEqual([]);
  }
  function check(value: string, code?: string) {
    expect(events.slice(-2)).toEqual(["input", "change"]);
    expect(input.value).toBe(value);
    expect(answers.birth).toBe(value);
    expect(validateValue(part, value, true).map(v => v.code)).toEqual(code ? [code] : []);
    const year = evaluateTree({ op: "year_of", args: [{ var: "answer:birth" }] }, () => answers.birth, { now: 0 });
    expect(year).toBe(value ? Number(value.slice(0, 4)) : undefined);
    expect(matchRuleGroups({ groups: [{ field: "birth", op: "eq", value }] }, key => answers[key])).toBe(true);
  }
  function type(label: string, text: string) { const box = find(label)!; box.value = text; box.fire("input"); }
  return { find, type, check, back, input, doc };
}

it("advances day/month/year boxes and rejects incomplete or impossible dates", async () => {
  const { find, type, check, back, doc } = await visit("day_month_year_boxes");
  expect(doc.querySelectorAll('input[type="number"]').map(n => n.getAttribute("aria-label"))).toEqual(["Day", "Month", "Year"]);
  type("Day", "29"); expect(find("Month")!.focused).toBe(true);
  type("Month", "02"); expect(find("Year")!.focused).toBe(true);
  type("Year", "20"); check("", "required");
  type("Year", "2024"); check("2024-02-29");
  type("Year", "2023"); check("", "required");
  type("Day", "31"); check("", "required");
  type("Day", "09"); check("2023-02-09", "min");
  back("2024-03-02"); expect(["Day", "Month", "Year"].map(k => find(k)!.value)).toEqual(["02", "03", "2024"]);
});

it("restores the wheels and records keyboard, scrolling and tapped rows", async () => {
  const { find, check, back, input } = await visit("scroll_wheels");
  find("Day")!.fire("keydown", { key: "ArrowDown" }); check("", "required");
  back("2024-02-28");
  const day = find("Day")! as MiniNode & { scrollTop: number };
  expect(day.getAttribute("aria-valuenow")).toBe("28");
  day.scrollTop += 44; day.fire("scroll"); check("2024-02-29");
  find("Year")!.fire("keydown", { key: "ArrowUp" }); check("", "required");
  day.all().find(n => n.textContent === "28")!.click(); check("2023-02-28");
  find("Month")!.fire("keydown", { key: "ArrowUp" }); check("2023-01-28", "min");
  const year = new Date().getFullYear();
  back(year + "-02-28"); find("Year")!.fire("keydown", { key: "ArrowUp" });
  expect(input.value).toBe((year - 1) + "-02-28");
});

it("navigates calendar months without answering and disables literal bounds", async () => {
  const { find, input, check, back } = await visit("calendar_on_page");
  expect(input.value).toBe("");
  back("2023-02-10"); expect(find("2023-02-10")!.getAttribute("aria-pressed")).toBe("true");
  expect(find("2023-02-09")!.hasAttribute("disabled")).toBe(true); expect(find("2023-02-29")).toBeNull();
  find("2023-02-09")!.click(); expect(input.value).toBe("2023-02-10");
  back("2024-03-01"); expect(find("2024-03-03")!.hasAttribute("disabled")).toBe(true);
  find("Previous month")!.click(); expect(input.value).toBe("2024-03-01");
  find("2024-02-29")!.click(); check("2024-02-29");
  find("Next month")!.click(); find("2024-03-02")!.click(); check("2024-03-02");
});

it("shows a stored birthday verbatim and records July 1 only when the year is edited", async () => {
  const { find, type, check, back } = await visit("year_only");
  for (const stored of ["2023-02-28", "2024-02-29"]) { back(stored); expect(find("Year")!.value).toBe(stored.slice(0, 4)); }
  type("Year", "202"); check("", "required");
  type("Year", "2023"); check("2023-07-01");
  type("Year", "2024"); check("2024-07-01", "max");
});
