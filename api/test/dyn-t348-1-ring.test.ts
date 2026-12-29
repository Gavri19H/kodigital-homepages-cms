import { describe, expect, it } from "vitest";
import type { Page } from "playwright";
import { builderStyles } from "../src/admin/leadgen/builder-design";
import { newOfferStyles } from "../src/admin/leadgen/dynamic/l8/offer-look";
import { openAt, settle } from "./helpers/dyn-t238-pieces";
import { addExtra, more, openWorld, plans, showPayment } from "./helpers/dyn-t244-offer";
import { enter, openMenu, startWorld } from "./helpers/dyn-t128-page";
import { showGrid } from "./helpers/dyn-t142-page";
import { C } from "./helpers/dyn-t129-page";
import { addField, open } from "./dyn-t211-page";
import { openPlace, startWorld as section, THE_PLACES } from "./helpers/dyn-t232-page";
import { library } from "./helpers/dyn-t367-page";
import { EDITOR, next, openStage, words } from "./helpers/t39-stage";

it.each([
  ["saved offer controls", builderStyles],
  ["new offer folds", newOfferStyles],
] as const)("T348.1 %s use the CMS ring", (_, css) => {
  expect(css.match(/:focus-visible[^{}]*\{[^}]*outline:[^;}]*#8ca9ce/gi) ?? []).toEqual([]);
});

it.each([
  ["boxes and lists", /:is\(input,select,textarea\):focus-visible[^{]*\{outline:2px solid var\(--a-navy\)/],
  ["choice bar for a focused select", /select:focus-visible\+\[data-choice-bar\]\{outline:2px solid var\(--a-navy\)/],
  ["buttons and radio choices", /label:has\(>input\[type=radio\]:focus-visible[^{}]*\{outline:2px solid currentColor;outline-offset:-3px/],
  ["Insert a value", /#lg-dyn-var-picker :focus-visible\{outline:2px solid var\(--a-navy\);outline-offset:-2px/],
] as const)("T348.1 %s", (_, pattern) => {
  expect(builderStyles.match(pattern)?.[0]).toBeTruthy();
});

it.each([".studio-timing-link", ".studio-add-condition-btn", "[data-check-again]", "[data-check-fix]", "[data-studio-jump]", "[data-developer-link]", "button[data-answer-status]", ".lg-el-add"])(
  "T348.1 the ring clears %s", selector => {
    const outside = builderStyles.split("}").filter(r => r.includes(":focus-visible") && r.includes("outline-offset:1px!important"));
    expect(outside.some(r => r.split("{")[0]!.includes(selector))).toBe(true);
  });

// T266's contrast, clipping, letters and movement checks. A transparent native control paints on its label or choice bar.
async function rings(p: Page, root: string) {
  await settle(p);
  await p.mouse.move(1, 1);
  await p.keyboard.press("Tab");
  await p.evaluate("globalThis.__name ??= f => f");
  const read = await p.locator(root).first().evaluate(async (area: any) => {
    const d = area.ownerDocument, w = d.defaultView, style = (e: any) => w.getComputedStyle(e);
    const rgb = (s: string) => s.match(/[\d.]+/g)!.map(Number);
    function luminance(color: string) {
      const c = rgb(color).map(v => v / 255).map(v => v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4);
      return .2126 * c[0]! + .7152 * c[1]! + .0722 * c[2]!;
    }
    const frame = () => new Promise(done => w.requestAnimationFrame(() => w.requestAnimationFrame(done)));
    const bad: string[] = [], seen: string[] = [];
    const controls = area.querySelectorAll("input,select,textarea,button,summary,a[href],[tabindex]");
    for (const e of controls) {
      if (e.tabIndex < 0 || e.matches(":disabled,[aria-disabled=true]") || e.closest("[inert]") || !e.checkVisibility({visibilityProperty:true})) continue;
      const h = e.matches("select:has(+[data-choice-bar])") ? e.nextElementSibling :
        e.matches("input[type=radio]") && style(e).opacity === "0" ? e.parentElement : e;
      h.scrollIntoView({block:"center", inline:"nearest"});
      await frame();
      const around = [...h.parentElement.children];
      // A closed details can lay out unpainted children when its summary receives focus.
      const bounds = (n: any) => n.checkVisibility({visibilityProperty:true}) ? n.getBoundingClientRect() : null;
      const before = around.map(bounds);
      e.focus({preventScroll:true});
      await frame();
      if (d.activeElement !== e) continue;
      const s = style(h), box = h.getBoundingClientRect(), width = parseFloat(s.outlineWidth), offset = parseFloat(s.outlineOffset);
      const name = (e.name || h.innerText || e.getAttribute("aria-label") || e.outerHTML).slice(0, 55);
      seen.push(name);
      const fail = (why: string) => bad.push(name + " " + why);
      if (!e.matches(":focus-visible") || width !== 2 || s.outlineStyle !== "solid" || box.width < 8 || +s.opacity < .9) fail("missing ring");
      let ground = offset < 0 ? h : h.parentElement;
      while (ground && rgb(style(ground).backgroundColor)[3] === 0) ground = ground.parentElement;
      const a = luminance(s.outlineColor), b = luminance(ground ? style(ground).backgroundColor : "255 255 255");
      if ((Math.max(a,b)+.05)/(Math.min(a,b)+.05) < 3) fail("faint " + s.outlineColor);
      const outer = width + offset;
      for (let n = h.parentElement; n; n = n.parentElement) {
        const c = style(n), r = n.getBoundingClientRect();
        if (c.display !== "contents" && ((c.overflowX !== "visible" && Math.max(r.left-box.left, box.right-r.right)+outer > .6) ||
          (c.overflowY !== "visible" && Math.max(r.top-box.top, box.bottom-r.bottom)+outer > .6))) fail("cut by " + n.className);
        if (c.position === "fixed") break;
      }
      if (Math.max(-box.left, -box.top, box.right-w.innerWidth, box.bottom-w.innerHeight) + outer > .6) fail("cut by window");
      if (offset < 0) {
        const walker = d.createTreeWalker(h, 4), range = d.createRange();
        for (let node; (node = walker.nextNode());) {
          if (!node.data.trim() || node.parentElement.closest("select,textarea,svg") || !node.parentElement.checkVisibility()) continue;
          range.selectNodeContents(node);
          for (const r of range.getClientRects()) {
            const font = parseFloat(style(node.parentElement).fontSize);
            // A rule name can end in an ellipsis inside the button. The range also includes the unpainted suffix.
            let left = r.left, right = r.right;
            for (let n = node.parentElement; n && n !== h; n = n.parentElement) {
              if (style(n).overflowX === "visible") continue;
              const clip = n.getBoundingClientRect();
              left = Math.max(left, clip.left);
              right = Math.min(right, clip.right);
            }
            if (right-left > 1 && Math.min(left-box.left, box.right-right, r.top+.2*font-box.top, box.bottom-r.bottom+.05*font) < -offset-.6) fail("crosses letters");
          }
        }
      }
      if (around.some((n,i) => {
        const r = bounds(n), was = before[i];
        if (!r || !was) return r !== was;
        return ["x","y","width","height"].some(k => Math.abs(r[k]-was[k]) > .5);
      })) fail("moved");
    }
    return {bad, seen};
  });
  expect(read.seen.length, root).toBeGreaterThan(0);
  expect(read.bad, root).toEqual([]);
}

describe.runIf(process.env.T348_BROWSER === "1")("T348.1 browser", () => {
  for (const width of [390, 1280] as const) {
    it.each(["Plans", "Payment", "New"])("%s at " + width, async name => {
      const w = await openWorld(width), p = w.page;
      try {
        if (name === "Plans") { await addExtra(p); await more(plans(p).last()).click(); }
        if (name === "Payment") await showPayment(p);
        if (name === "New") await p.goto(new URL("/admin/leadgen/dyn/l8/offers/new", p.url()).href);
        await rings(p, "#l8-offer");
      } finally { await w.close(); }
    }, 120_000);

    it("routing rules and open menu at " + width, async () => {
      const w = await startWorld(width, { many: true });
      try {
        await enter(w);
        await rings(w.page, "#lg-qr-rail");
        await openMenu(w);
        await rings(w.page, "#lg-qr-rail .builder-pop:visible");
      } finally { await w.close(); }
    }, 90_000);

    it("Insert a value over Data at " + width, async () => {
      const s = await openStage({ runtimeAssets: true, seedOffers: false, ordinaryBrowser: true, hasTouch: width === 390 });
      try {
        // Seed the saved event directly. Spring's old per-table Save is hidden in the header-save editor.
        const { id } = await s.quote("Spring", [
          { headline: "Welcome", parts: [words("Welcome"), next()] },
          { headline: "Details", parts: [{ type: "FreeTextQuestion", question_id: "q_nick", question_key: "nick",
            internal_field: "nickname", answer_type: "string", required: false, props: { label: "Nickname" } }, next()] },
        ]);
        const calcs = ["Months left", "Months left", "Pace", "Rest"].map((label, i) => ({
          id: "c" + (i + 1), label, tree: { op: "div", args: [{ num: 10 }, { num: [3, 5, 1, 2][i] }] }
        }));
        await s.send("PUT", "/dyn/l1/variables?quote_id=" + id, { v: 1, timers: [], samples: {}, calcs });
        const path = "/dyn/l11/quotes/" + id + "/connectors";
        const { revision } = await s.send("GET", path);
        await s.send("PUT", path, { revision, v: 1, connectors: [C.Pine], plan: [{ moment: "quote_started",
          cells: [{ key: "start", connector_id: C.Pine!.id, event: "Start", op: "event", rules: {}, fields: [] }] }] });
        const p = await openAt(s, EDITOR + "/admin/leadgen/quotes/" + id + "/edit", width, ".lg-qgroups > [role=tab]");
        await showGrid(p);
        await open(await addField(p));
        await rings(p, "#lg-dyn-var-picker");
      } finally { await s.close(); }
    }, 90_000);

    it("section links, conditions and Checks at " + width, async () => {
      const place = THE_PLACES.find(x => x.screen === "section-timing")!;
      const w = await section(width, place), p = w.page;
      try {
        await openPlace(w, place);
        await p.locator("[data-timing-open]:visible").waitFor();
        await rings(p, ".studio-cell-inspector");
        await p.locator('[data-insp-tab-btn="Show when"]:visible').first().click();
        await rings(p, ".studio-cell-inspector");
        await p.frameLocator("#lg-studio-canvas-frame").locator("[data-frame-region=progress]").first().click();
        for (const tab of ["Style", "Content"]) {
          await p.locator("[data-frame-tab=" + tab + "]").click();
          await p.locator("[data-frame-panel] .studio-timing-link:visible").waitFor();
          await rings(p, "[data-frame-panel]");
        }
        await p.locator("[data-studio-validation-chip]").click();
        await p.locator("[data-check-again]:visible").waitFor();
        await rings(p, "[data-studio-check-panel]");
      } finally { await w.close(); }
    }, 120_000);

    it("Themes font lists at " + width, async () => {
      const w = await library(width);
      try {
        await w.page.locator("[data-insp-screen=theme-fonts]").click();
        await w.page.locator('[data-insp-entry=theme-fonts] select:visible').first().waitFor();
        await rings(w.page, ".tm-shell");
      } finally { await w.close(); }
    }, 90_000);

    it.each(["dyn/l10/apple-pay", "sections", "offers", "auction"])("%s at " + width, async path => {
      const s = await openStage();
      try {
        const p = await openAt(s, EDITOR + "/admin/leadgen/" + path, width, "[data-builder]");
        await rings(p, "[data-builder]");
      } finally { await s.close(); }
    }, 120_000);
  }
});
