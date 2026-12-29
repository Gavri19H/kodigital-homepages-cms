import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { editSection, next, words, type Stage, type Tab } from "./helpers/t39-stage";
import { editor, go, openStage, THEME, visitor, EDITOR } from "./helpers/t41-stage";
import { judge, picture } from "./helpers/cms-design";
import { contrastRatioAA } from "../src/public/leadgen/designs/theme";
import { dynThemeCss } from "../src/public/leadgen/designs/theme-dyn";

// The original measurement and proposal helpers from dyn-look-n4-copy-measure.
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

const artifacts = join(process.cwd(), "test-results", "T467");
const question = { type: "ButtonAnswerGroup", question_id: "pick", internal_field: "membership",
  question_key: "membership", answer_type: "enum", props: { label: "Pick one" },
  choices: [{ value: "one", label: "First" }, { value: "two", label: "Second" }] };

for (const [index, width] of [390, 1280].entries()) describe("piece " + (5 + index), () => {
  let stage: Stage, page: Tab, section: string, f: Awaited<ReturnType<Stage["funnel"]>>;
  beforeAll(async () => {
    stage = await openStage({ runtimeAssets: true });
    section = await stage.section("Pick one", [words("Choose"), question, next()]);
    f = await stage.funnel("Membership", section, [await stage.section("Thanks", [words("Thanks"), next(2)])]);
    page = await editor(stage, width);
    mkdirSync(artifacts, { recursive: true });
  }, 60_000);
  afterAll(async () => { await stage?.close(); stage?.db.close(); });

  it(`T467.1-13 P10:ST-118 copied answer rows fill the column ${width}`, async () => {
    stage.link("one", f.id, "measure");
    const p = await visitor(stage, "measure", width);
    const proposal = copy([390, 1280].flatMap(w => answers(w, "list")));
    expect(proposal.theme.answer_card).toMatchObject({ "size.width": "fill", "size.width@desktop": "fill" });
    // Apply the measured proposal to the visitor's actual answer buttons.
    await p.addStyleTag({ content: lookCss(LOOK_SCOPE, proposal.theme, { desktopMin: "640px" }) });
    const cards = p.locator('#lg-funnel-root [data-question-id="pick"] .lg-btn-answer:visible');
    for (const w of width === 390 ? [390, 375, 360] : [1280]) {
      await p.setViewportSize({ width: w, height: 844 });
      const data = await cards.evaluateAll((els: any[]) => els.map(el => {
        const win = el.ownerDocument.defaultView;
        const style = win.getComputedStyle(el);
        const { left, right } = el.getBoundingClientRect();
        const parent = el.parentElement.getBoundingClientRect();
        const parentStyle = win.getComputedStyle(el.parentElement);
        return { left, right, width: style.width, boxSizing: style.boxSizing, maxWidth: style.maxWidth,
          innerLeft: parent.left + parseFloat(parentStyle.paddingLeft) + parseFloat(parentStyle.borderLeftWidth),
          innerRight: parent.right - parseFloat(parentStyle.paddingRight) - parseFloat(parentStyle.borderRightWidth),
          overflow: Math.max(el.scrollWidth - el.clientWidth, el.ownerDocument.documentElement.scrollWidth - win.innerWidth) };
      }));
      const base = join(artifacts, "answers-" + w);
      writeFileSync(base + ".json", JSON.stringify(data, null, 2));
      await p.screenshot({ path: base + ".png", fullPage: true });
      expect.soft(data, w + " two visible answers").toHaveLength(2);
      for (const r of data) {
        expect.soft([r.left, r.right, r.overflow], w + " fill answer column without overflow").toEqual([r.innerLeft, r.innerRight, 0]);
        if (w < 390) expect.soft([r.left, r.right], w + " exact edges").toEqual([20, w - 20]);
      }
    }
  }, 60_000);

  it(`T467.1-15 P10:R7-460 press Fix and inspect the selected part and tab ${width}`, async () => {
    // Exercise the Studio side of the section-check response contract. Each
    // row names a different target from the one selected before the click.
    const groups = [
      ["style", "pick", "timer_unreadable space_twice"],
      ["content", "pick", "too_heavy too_narrow raw_code payment_keys checkout_not_connected price_list_coupon email_before_checkout email_identity_before_checkout provider_id unknown_value"],
      ["action", "pick", "deleted_destination same_save_name lost_partner_field nothing_after_payment"],
      ["show when", "pick", "deleted_question rule_never_matches rule_unreadable"],
      ["timing", "", "dead_end"],
      ["show when", "", "hidden_screen back_only"],
      ["content", "", "popup_never_opens"],
    ] as const;
    const findings = groups.flatMap(([tab, qid, names]) => names.split(" ").map(rule => ({
      tab, qid: qid || undefined, rule, key: rule + "." + section, section, level: "warning", message: "Check " + rule,
    })));
    const route = "**/dyn/check/section/**";
    await page.route(route, r => r.fulfill({ json: { findings } }));
    try {
      await go(page, editSection(section, f.id));
      const chip = page.locator("[data-studio-validation-chip]:visible").first();
      const panel = page.locator("[data-studio-check-panel]");
      const wrong: string[] = [];
      for (const row of findings) {
        try {
          if (await panel.isVisible()) await chip.click();
          await page.locator('[data-outline-qid="t_words1"]:visible').first().click({ timeout: 1500 });
          await chip.click();
          const fix = panel.locator('[data-check-rule="' + row.rule + '"] [data-check-fix]').first();
          await fix.evaluate((el: any) => { for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; }, undefined, { timeout: 1500 });
          await fix.click({ timeout: 1500 });
          const selected = await page.locator('[data-outline-qid][data-outline-selected], [data-outline-qid]:has(> [data-outline-selected])').first().getAttribute("data-outline-qid", { timeout: 500 }).catch(() => null);
          const tabs = await page.locator('[data-insp-entry]:visible [data-insp-tab-btn][aria-selected="true"]:visible').allInnerTexts();
          const tab = tabs.map(t => t.trim().toLowerCase());
          await page.screenshot({ path: join(artifacts, "fix-" + width + "-" + row.rule + ".png") });
          if (selected !== (row.qid ?? null) || !tab.includes(row.tab)) wrong.push(row.rule + " saw " + selected + "/" + tab + " expected " + (row.qid ?? "section") + "/" + row.tab);
        } catch (e) { wrong.push(row.rule + " expected " + (row.qid ?? "section") + "/" + row.tab + " saw " + String(e).split("\n")[0]); }
      }
      if (wrong.length) throw new Error("Fix › " + wrong.join(" | "));
    } finally { await page.unroute(route); }
  }, 90_000);

  const manager = async (name: string, text: string) => {
    const result = await stage.send("POST", "/themes", { name, ...THEME, roles: { ...THEME.roles, text } });
    const id = result.item.id;
    await go(page, EDITOR + "/admin/leadgen/themes?theme=" + id);
    return id;
  };
  it(`T467.1-16 P10:R8-172 Readable and activation use 4.5 without contrast chips ${width}`, async () => {
    for (const [ink, ratio, passes] of [["#777777", 4.48, false], ["#767676", 4.54, true]] as const) {
      expect(contrastRatioAA(ink, "#ffffff")).toEqual({ ratio, passes });
      await stage.send("PUT", "/funnels/" + f.funnel + "/theme", { theme_json: { version: 1, palette: {
        text_primary: ink, page_background: "#ffffff", button_primary_bg: ink, button_primary_text: "#ffffff",
      } } });
      const result = await stage.send("GET", "/quotes/" + f.id + "/activation");
      const warnings = result.activation_preflight.problems.filter((p: any) => /WCAG AA/.test(p.message));
      for (const key of ["page_background", "button_primary_bg"]) {
        expect.soft(warnings.some((p: any) => p.path === "theme.palette." + key), "publish " + key + " " + ratio).toBe(!passes);
      }
      await manager("Contrast " + ratio, ink);
      const readable = page.locator("#tm-colours-readable-tab");
      if (await readable.isVisible()) await readable.click();
      const row = page.locator('[data-tm-read-pair="text_primary-page_background"]');
      expect.soft(await row.getAttribute("data-ratio"), "editor contrast").toBe(String(ratio));
      expect.soft(await row.locator("[data-tm-read-result]").textContent(), "editor " + ink).toBe(passes ? "Readable" : "Hard to read");
      expect.soft(await page.locator('[data-contrast-chip], .contrast-chip, [data-tm-contrast-chip], [class*="chip"]:visible').filter({ hasText: /AA|contrast|\d\s*:\s*1/i }).count()).toBe(0);
      await picture(page, "t467-readable-" + ratio + "-" + width);
    }
  }, 60_000);

  it(`T467.1-22 P10:R7-426 after-answer Short messages and Small toast have independent settings ${width}`, async () => {
    const id = await manager("Toast separation", "#181818");
    const url = "/themes/" + id;
    const read = async () => (await stage.send("GET", url)).item;
    const check = async (style: string, shape: string) => {
      await go(page, EDITOR + "/admin/leadgen/themes?theme=" + id);
      const tab = page.locator("#tm-tab-popups");
      if (await tab.isVisible()) await tab.click();
      const toast = page.locator('#tm-panel-popups form[data-tm-dyn="toast"]');
      const popup = page.locator('#tm-panel-popups form[data-tm-dyn="popups"]');
      expect(await toast.textContent()).toContain("Used for messages after an answer");
      expect(await popup.textContent()).toContain("Small toast");
      expect(await toast.locator('[name="style"]:checked').inputValue()).toBe(style);
      expect(await popup.locator('[name="shape"]:checked').inputValue()).toBe(shape);
      expect(await toast.locator('[name="shape"]').count() + await popup.locator('[name="style"]').count()).toBe(0);
      const saved = await read();
      expect(saved.dyn).toMatchObject({ toast: { style }, popups: { shape } });
      expect(dynThemeCss(saved)).toContain("--lg-dyn-popups-shape:" + shape);
      expect(await popup.locator("[data-l7-popup-preview]").getAttribute("data-shape")).toBe(shape);
      if (await toast.isVisible()) expect.soft(await judge(page, { root: "#tm-panel-popups" })).toEqual([]);
    };
    await stage.send("PATCH", url, { dyn: { toast: { style: "outline" }, popups: { shape: "toast" } } });
    await check("outline", "toast");
    await stage.send("PATCH", url, { dyn: { toast: { style: "solid" } } });
    await check("solid", "toast");
    await stage.send("PATCH", url, { dyn: { popups: { shape: "sheet" } } });
    await check("solid", "sheet");
  }, 60_000);
});
