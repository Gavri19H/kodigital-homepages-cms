import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { FrameLocator, Locator, Page, Response } from "playwright";
import { API, EDITOR, VISITOR, openKit } from "./t02-nothing-lost";
import { openPlace } from "./quote-tabs";
import { editSection, type Stage, type Tab } from "./t39-stage";
import { check, settle } from "./dyn-t229-pieces";
import { save as saveScreen } from "./t41-stage";
import { press as pressSave, type Ed } from "./dyn-t335-late";
import { revealSetting } from "./dyn-look-style-fields";

const canvas = "#lg-studio-canvas-frame";
const frameRegions = {
  header: '[data-frame-region="header"],[data-frame-region="logo"]',
  progress: '[data-frame-region="progress"]',
  footer: '[data-frame-region="footer"]',
};
type RegionName = keyof typeof frameRegions;

/** Compare each screen with its own original painting. Progress can differ between steps. */
export async function regionLook(p: Page, name: RegionName) {
  await p.mouse.move(2, 2);
  await settle(p);
  return p.frameLocator(canvas).locator("body").evaluate((body: any, css) => {
    const root = body.querySelector(css);
    if (!root) return [];
    const box = root.getBoundingClientRect();
    return [root, ...root.querySelectorAll("*")].flatMap(e => {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return [];
      const s = body.ownerDocument.defaultView.getComputedStyle(e);
      return [[e.tagName, Math.round(r.left - box.left), Math.round(r.top - box.top), Math.round(r.width), Math.round(r.height),
        s.backgroundColor, s.backgroundImage, s.color, s.border, s.borderRadius, s.boxShadow, s.padding, s.opacity,
        s.fontSize, s.fontWeight, s.textAlign, s.justifyContent, s.fill]];
    });
  }, frameRegions[name]);
}

export async function localStyle(p: Page, name: RegionName) {
  const region = p.frameLocator(canvas).locator(frameRegions[name]).filter({ visible: true }).first();
  await region.waitFor();
  await region.click();
  const panel = p.locator('[data-frame-panel][data-frame-element="' + name + '"]');
  const style = panel.locator('[data-frame-tab="Style"]');
  await style.waitFor();
  await style.click();
  await settle(p);
  const here = panel.locator("[data-frame-here]");
  const fields = here.locator('select,input,button[aria-pressed],[role=radio],[role=switch]').filter({ visible: true });
  const read = () => fields.evaluateAll((es: any[]) => es.map(e => {
    const value = e.getAttribute("aria-pressed") ?? e.getAttribute("aria-checked") ??
      (/^(checkbox|radio)$/.test(e.type) ? String(e.checked) : e.value);
    return [e.getAttribute("aria-label") || e.name || e.innerText?.trim(), value];
  }));
  const change = async () => {
    const box = here.locator('input:is([type=color],[placeholder^="#"],[value^="#"]):visible:enabled').first();
    if (await box.count()) {
      await box.fill("#3a7bd5"); await box.press("Tab"); return;
    }
    for (const select of await here.locator("select:visible:enabled").all()) {
      const value = await select.evaluate((e: any) => [...e.options].reverse().find(o => !o.disabled && !o.selected &&
        o.value && !/default|inherit|same|theme|hide|hidden|none|off/i.test(o.text))?.value);
      if (value) { await select.selectOption(value); return; }
    }
    const choice = here.locator('button[aria-pressed=false]:enabled, [role=radio][aria-checked=false], input[type=radio]:enabled:not(:checked)').filter({ visible: true }).last();
    if (await choice.count()) { await choice.click(); return; }
    const number = here.locator('input[type=number]:enabled:visible').first();
    if (await number.count()) {
      const value = await number.evaluate((e: any) => Math.min(Number(e.max || 100), Math.max(Number(e.min || 0), Number(e.value || 8) + 4)));
      await number.fill(String(value)); await number.press("Tab"); return;
    }
    const toggle = here.locator('input[type=checkbox], [role=switch]').filter({ visible: true }).first();
    if (await toggle.count()) { await toggle.click(); return; }
    throw Error("Pick " + name + " Style → " + (await panel.innerText()).replace(/\s+/g, " ") + ", expected an editable local look");
  };
  return { read, change, here };
}

export async function saveFrame(p: Tab, answer?: (response: Response) => boolean) {
  await p.locator("#lg-section-save").waitFor();
  const [reply] = await Promise.all([answer && p.waitForResponse(answer), saveScreen(p)]);
  if (reply) check(reply.ok(), "Save frame", reply.status());
}

/** The stale window may be refused before a write. Read the warning the operator gets. */
export async function staleSave(p: Tab) {
  const conflict = /(?=.*(?:chang|edit|updat|sav|overw))(?=.*(?:another tab|another window|someone else|somebody else|elsewhere))/i;
  const warning = p.getByText(conflict).filter({ visible: true }).first();
  const asked = p.asked.length;
  await p.locator("#lg-section-save").waitFor();
  await pressSave(p as Ed, () => p.sent.filter(r => r.method === "PUT" && /\/dyn\/l12\/flow\b/.test(r.path)).length);
  await warning.waitFor({ timeout: 8000 }).catch(() => {});
  await settle(p);
  return await warning.isVisible() || p.asked.slice(asked).some(s => conflict.test(s));
}

type BoxKey = "box.fill.colour" | "box.border.width" | "box.border.colour";
export async function frameBox(p: Page, name: "header" | "progress" | "footer") {
  const { here } = await localStyle(p, name);
  const row = (key: BoxKey) => here.locator('[data-look-key="' + key + '"]').first();
  const reveal = async (key: BoxKey) => {
    const field = row(key);
    await field.waitFor({ state: "attached" });
    const toggle = field.locator("xpath=ancestor::*[@data-look-tab][1]").locator("[data-look-tab-toggle][aria-expanded=false]");
    if (await toggle.count()) {
      await revealSetting(toggle);
      await toggle.click();
    }
    await revealSetting(field);
    await settle(p);
    return field;
  };
  const input = (key: BoxKey) => row(key).locator(key === "box.border.width" ? "input[type=number]" : 'input[data-insp-hex],input[aria-label="Hex colour"]').filter({ visible: true }).first();
  const set = async (key: BoxKey, value: string) => {
    await reveal(key);
    const field = input(key);
    await field.waitFor();
    await field.fill(value);
    await field.blur();
    await settle(p);
  };
  const reset = async (key: BoxKey) => {
    const button = (await reveal(key)).locator("[data-look-reset]");
    await button.waitFor();
    await button.click();
    await settle(p);
  };
  return { here, reveal, set, reset, input };
}

export async function progressBorder(at: Page | FrameLocator) {
  const region = at.locator(frameRegions.progress).filter({ visible: true }).first();
  await region.waitFor();
  return region.evaluate((e: any) => {
    const s = e.ownerDocument.defaultView.getComputedStyle(e);
    return ["Top","Right","Bottom","Left"].map(side => {
      const edge = "border" + side;
      return s[edge + "Width"] === "0px" || s[edge + "Style"] === "none" ? "" :
        [s[edge + "Width"], s[edge + "Style"], s[edge + "Color"]].join(" ");
    });
  });
}

/** The gap between settings and the line occupied by the screen icon are outside cms-design's table checks. */
export async function frameSpacing(here: Locator, changed: BoxKey[] = []) {
  return here.locator("[data-look-key]").filter({ visible: true }).evaluateAll((rows: any[], changed) => {
    const issues: string[] = [];
    let icons = 0, neighbours = 0;
    const visible = (e: any) => e?.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
      e.getBoundingClientRect().width > 0 && e.getBoundingClientRect().height > 0;
    for (const key of changed) {
      if (!rows.some(row => row.dataset.lookKey === key)) issues.push(key + " missing changed setting");
    }
    for (const row of rows) {
      const key = row.dataset.lookKey;
      const button = row.querySelector("[data-look-desktop]");
      if (!visible(button)) {
        if (changed.includes(key)) issues.push(key + " missing screen icon");
        continue;
      }
      const label = [...row.querySelectorAll(":scope > span:not([data-here-dot],[data-look-input],[data-look-control]),:scope > label,:scope > [data-part-caption]")]
        .find(e => visible(e) && e.innerText.trim());
      if (!label) { issues.push(row.dataset.lookKey + " missing label"); continue; }
      const text = row.ownerDocument.createRange();
      text.selectNodeContents(label);
      const icon = button.querySelector("svg") || button;
      const a = text.getBoundingClientRect(), b = icon.getBoundingClientRect();
      icons++;
      if (b.top + b.height/2 < a.top || b.top + b.height/2 > a.bottom)
        issues.push(row.dataset.lookKey + " label and icon at " + JSON.stringify([a,b]));
      if (!changed.includes(key)) continue;
      const dot = row.querySelector("[data-here-dot]"), reset = row.querySelector("[data-look-reset]");
      if (!visible(dot) || !visible(icon) || !visible(reset)) {
        issues.push(key + " expected visible changed dot, screen icon and Reset");
        continue;
      }
      const parts = { dot: dot.getBoundingClientRect(), label: a, icon: b, reset: reset.getBoundingClientRect() };
      const centres = Object.values(parts).map(r => r.top + r.height/2);
      if (Math.max(...centres) - Math.min(...centres) > 4)
        issues.push(key + " dot, label, icon and Reset centres at " + JSON.stringify(centres));
      const boxes = Object.entries(parts);
      for (const [i, [name, rect]] of boxes.entries()) {
        for (const [other, next] of boxes.slice(i+1)) {
          if (rect.left < next.right && next.left < rect.right && rect.top < next.bottom && next.top < rect.bottom)
            issues.push(key + " " + name + " overlaps " + other);
        }
      }
    }
    for (const row of rows) {
      let next = row.nextElementSibling;
      while (next && !visible(next)) next = next.nextElementSibling;
      if (!rows.includes(next)) continue;
      const a = row.getBoundingClientRect(), b = next.getBoundingClientRect();
      const across = Math.min(a.bottom,b.bottom) > Math.max(a.top,b.top);
      if (!across && Math.min(a.right,b.right) <= Math.max(a.left,b.left)) continue;
      neighbours++;
      const gap = across ? Math.max(a.left,b.left)-Math.min(a.right,b.right) : b.top-a.bottom;
      if (gap < 0 || gap > 16) issues.push(row.dataset.lookKey + " to " + next.dataset.lookKey + " gap " + gap + "px");
    }
    if (!icons || !neighbours) issues.push("Measured " + icons + " icons and " + neighbours + " neighbouring settings");
    return issues;
  }, changed);
}

/** Read the saved JSON independently of the open editor, including screen settings held by the quote. */
export function screenStore(stage: Stage, id: string, quote: string) {
  const section = stage.db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(id) as Record<string, unknown>;
  const settings = stage.db.prepare("SELECT area, json FROM leadgen_dyn_quote_settings WHERE quote_id = (SELECT id FROM leadgen_quotes WHERE public_id = ?) ORDER BY area").all(quote);
  return JSON.stringify([Object.entries(section).filter(([key]) => key.endsWith("_json")), settings]);
}

/** Use two ordinary placements, so each can be opened by its own id in the same funnel. */
export async function frameScreens(stage: Stage, address: boolean) {
  const next = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
  const head = { type: "QuestionHeadline", question_id: "heading", bind: "section_headline" };
  const home = { type: "AddressAutocompleteQuestion", question_id: "address", question_key: "home",
    internal_field: "home", answer_type: "object", required: false,
    props: { label: "Address", fields: [{ field: "city", mode: "manual" }, { field: "state", mode: "manual" }] } };
  const start = await stage.section("Start", [{ ...next, question_id: "start" }]);
  const id = await stage.section("Welcome", address ? [head, home, next] : [head, next]);
  const second = await stage.section("Details", [{ ...head, question_id: "details" }, { ...next, question_id: "finish" }]);
  const f = await stage.funnel("Frame", start, [id, second]);
  await stage.send("PUT", "/funnels/" + f.funnel + "/frame", { frame_config_json: {
    version: 1, template: "centered", header: { enabled: true, tagline_source: "own", tagline: "Lake" },
    progress: { style: "bar" }, back: { style: "text", position: "in_card", label: "Back" },
    section_slot: { card: "card" }, background: { style: "brand" },
    ...(!address && { footer: { enabled: true, blocks: [{ type: "about_paragraph", text: "Footer words" }] } }),
  } });
  return { id, second, f };
}

export function sectionUrl(id: string, f: { id: string; funnel: string }, chosen = true) {
  return editSection(id, f.id) + (chosen ? "&funnel=" + f.funnel : "");
}

/** Wait through the canvas debounce and any in-flight paint, including the one after Save. */
export async function canvasReady(p: Tab, width: number, from = 0) {
  await p.locator("[data-outline-current-section]").first().waitFor({ state: "attached" });
  const desktop = p.locator('[data-canvas-switch="desktop"]');
  if (width === 1280 && await desktop.getAttribute("aria-pressed") !== "true") await desktop.click();
  await p.waitForFunction(w => {
    const d = (globalThis as any).document, win = d.querySelector("#lg-studio-canvas-frame")?.contentWindow;
    const preview = d.querySelector(".studio-preview-canvas[srcdoc]");
    return win?.innerWidth && (win.innerWidth >= 900) === (w === 1280) && win.document.body?.innerText.includes("Continue") &&
      preview && preview.style.visibility !== "hidden";
  }, width, { timeout: 12000 });
  const paints = () => p.sent.slice(from).filter(r => r.path.includes("/sections/preview") && r.body.includes('"picture_editor":true'));
  for (let i = 0; i < 24; i++) {
    const last = paints().at(-1), answered = last?.status;
    await p.waitForTimeout(500);
    if (last && answered && last === paints().at(-1)) {
      check(last.status === 200, "Canvas paint", last.status);
      await p.frameLocator(canvas).locator("body").evaluate(async (b: any) => { await b.ownerDocument.fonts.ready; });
      await settle(p);
      return;
    }
  }
  throw Error("Canvas did not settle, paint statuses " + JSON.stringify(paints().map(r => r.status)));
}

/** Measure the frame inside the iframe at its own width, before the editor scales it. */
export async function canvasDress(p: Page) {
  return p.frameLocator(canvas).locator("body").evaluate((body: any, regions) => {
    if (body.querySelector(".studio-selected-node, [data-question-id]:hover")) {
      throw new Error("Expected no selected or hovered part while measuring the canvas");
    }
    const win = body.ownerDocument.defaultView!, read = (selector: string) =>
      Array.from<any>(body.querySelectorAll(selector)).filter(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
        && e.getBoundingClientRect().width && e.getBoundingClientRect().height).map(e => {
        const r = e.getBoundingClientRect(), c = win.getComputedStyle(e);
        return [Math.round(r.x), Math.round(r.width), Math.round(r.height), c.backgroundColor, c.backgroundImage,
          c.color, c.border, c.borderRadius, c.boxShadow, c.padding];
      });
    const card = body.querySelector(".lg-question-card")?.getBoundingClientRect();
    const edges = [1, win.innerWidth - 2].map(x => {
      const y = Math.min(win.innerHeight - 1, Math.max(1, (card?.top ?? 0) + 10));
      return body.ownerDocument.elementsFromPoint(x, y).flatMap((e: any) => {
        const c = win.getComputedStyle(e);
        return c.backgroundColor === "rgba(0, 0, 0, 0)" && c.backgroundImage === "none" ? [] : [[c.backgroundColor, c.backgroundImage]];
      });
    });
    return {
      head: read(regions.header), progress: read(regions.progress), back: read("[data-lg-back]"),
      card: read(".lg-question-card"), slot: read(".lg-frame-slot"),
      sides: read("#lg-funnel-root,.lg-frame,.lg-frame-background,.lg-content"), edges,
      address: read('[data-question-id="address"]'),
    };
  }, frameRegions);
}

/** T118's Add tile and live Card question. The question must precede insertion. */
export async function addCardPart(stage: Stage, width: number, live: boolean) {
  const next = { type: "ContinueButton", question_id: "next", props: { label: "Continue" } };
  const start = await stage.section("Welcome", [{ ...next, question_id: "start" }]);
  const id = await stage.section("Details", [{ type: "QuestionHeadline", question_id: "heading", bind: "section_headline" }, next]);
  const f = await stage.funnel("Cards", start, [id]);
  if (live) stage.link("one", f.id, "cards");
  const usage = await stage.send("GET", "/sections/" + id + "/usage");
  check(usage.live_funnels === Number(live), "Funnel usage before Add", usage);
  const p = await stage.open(width, width === 390 ? 844 : 900);
  await p.goto(sectionUrl(id, f));
  await canvasReady(p, width);
  await p.locator('[data-rail-tab="add"]').click();
  const group = p.locator('#lg-add-parts-panel [data-part-group]:has([data-part-id="part-card"])');
  if (await group.getAttribute("open") === null) await group.locator("summary").click();
  const tile = group.locator('[data-part-id="part-card"]:visible');
  const dialog = p.locator("[data-part-card-confirm]");
  const cards = p.frameLocator(canvas).locator(".lg-card-panel:visible");
  const press = async () => {
    await tile.click();
    await p.waitForFunction(() => {
      const d = (globalThis as any).document;
      return !!d.querySelector("[data-part-card-confirm][open]") ||
        !!d.querySelector("#lg-studio-canvas-frame").contentDocument.querySelector(".lg-card-panel");
    });
    const state = { asked: await dialog.isVisible(), cards: await cards.count(), browser: p.asked };
    check(state.asked === live && !state.browser.length && (!live || state.cards === 0), "Add Card, before consent", state);
  };
  await press();
  if (live) {
    await dialog.locator("[data-part-card-cancel]").click();
    await dialog.waitFor({ state: "hidden" });
    await canvasReady(p, width);
    check(await cards.count() === 0, "Cancel Add Card", await cards.count());
    await press();
    await dialog.locator("[data-part-card-accept]").click();
  }
  await cards.first().waitFor();
  await canvasReady(p, width);
  check(!await dialog.isVisible() && await cards.count() === 1, "One card added", await cards.count());
}

type Kit = Awaited<ReturnType<typeof openKit>>;
const pictures = "https://pictures.example";

async function publish(kit: Kit) {
  const { env, send, database } = kit;
  env.CLOUDFLARE_CF_FETCH_ENABLED = "false";
  // The SQLite shim batches by calling run() on every statement. Return the
  // rows of batched reads as D1 does, including the active auction's buckets.
  const prepare = env.DB.prepare.bind(env.DB);
  env.DB.prepare = (sql: string) => {
    const statement = prepare(sql);
    if (/^\s*SELECT\b/i.test(sql)) statement.run = statement.all;
    return statement;
  };
  const screen = (name: string) => ({ headline: name, parts: [
    { type: "TextBlock", question_id: name.toLowerCase(), props: { role: "body", text: name } },
    { type: "ContinueButton", question_id: "go_" + name.toLowerCase(), props: { label: "Continue" } },
  ] });
  const q = await kit.quote("Frame", ["Details", "Finish"].map(screen));
  const quote = database.prepare("SELECT id FROM leadgen_quotes WHERE public_id = ?").get(q.id);
  const welcome = await send("POST", "/sections", {
    section_name: "Welcome", activity: "quote_funnel", vertical: "life", status: "active",
    headline_text: "Welcome", continue_mode: "button", content_json: { components: screen("Welcome").parts },
  });
  const shared = "/quotes/" + q.id + "/shared-page";
  await send((await send("GET", shared)).shared_page ? "PUT" : "POST", shared, { sections: [{ section_id: welcome.id }] });
  await send("PUT", "/quotes/" + q.id + "/default-funnel", { funnel_id: q.funnel });
  await send("PUT", "/funnels/" + q.funnel + "/frame", { frame_config_json: { version: 1, template: "centered" } });

  const oak = await send("POST", "/offers", {
    offer_name: "Oak", provider: "Oak", activity: "quote_funnel", vertical: "life", status: "active",
    conversion_tracking_method: "s2s_postback", offer_type: "cpc", placements: ["main"], cap_enabled: false,
    calls_provider_api: false, bid_source: "static", static_bid_value: 5, static_bid_currency: "USD",
  });
  await send("PATCH", "/offers/" + oak.id, {
    banner_url_template: "https://oak.example/go", static_brand_name: "Oak", static_headline: "Oak",
  });
  const placement = (await send("GET", "/offers/" + oak.id)).placements[0].id;
  const auction = await send("POST", "/auctions", {
    auction_name: "Frame", quote_id: quote.id, auction_type: "static", status: "active",
  });
  await send("PUT", "/auctions/" + auction.id + "/offers", {
    offers: [{ offer_placement_id: placement, static_order: 1, enabled: true }],
  });
  await send("PUT", "/variants/" + q.variant, { auction_id: auction.id });
  await send("POST", "/variants/" + q.variant + "/rules", {
    rule_name: "Oak", rule_type: "redirect_direct_offer", status: "active", priority: 1,
    conditions_json: { groups: [] }, target_offer_id: oak.id, redirect_pct: 100,
    redirect_show_seconds: 10, redirect_display: "banner",
  });
  kit.live(q);
  // Centered has a zero-height header on an unbranded site. Give it the
  // kit's local image so "above the header" is a visible placement.
  database.prepare("INSERT INTO site_settings (site_id, key, value) VALUES ('sample', 'site_logo_url', '/media/hero.webp')").run();
  await send("PUT", "/quotes/" + q.id + "/activation/sample", { enabled: true, slug: "frame" });
  return q;
}

// Use the same visible controls for the edit and the independent read on reload.
// Never select or fill a control in the second pass.
// T127: the page's elements have their settings in Layout, one place each. The values asked for are the same as before.
async function pageFrame(page: Page, edit: boolean) {
  await openPlace(page, "templates");
  let panel = page.locator("[data-tplbox-panel]");
  const pick = async (name: string) => {
    await page.locator(`[data-tplbox-pick="${name}"]:visible`).click();
    panel = page.locator(`[data-tplbox-panel="${name}"]:visible`);
    await panel.waitFor();
  };
  const open = () => panel.evaluate(el => { for (const fold of el.querySelectorAll("details")) (fold as any).open = true; });
  /** A box, a list, or a list drawn as a bar: pressed the way a person does, read back by what is shown as chosen. */
  const set = async (box: Locator, value: string) => {
    await open();
    if (await box.evaluate(el => el.matches("select[data-bar]"))) {
      const chip = box.locator(`xpath=following-sibling::*[1]//button[@data-value="${value}"]`);
      if (edit) await chip.click();
      else expect([await chip.isEnabled(), await chip.getAttribute("aria-pressed")], box.toString()).toEqual([true, "true"]);
    } else if (edit) {
      if (await box.evaluate(el => el.tagName === "SELECT")) await box.selectOption(value);
      else { await box.fill(value); await box.blur(); }
    } else {
      await box.waitFor();
      expect(await box.isEditable(), box.toString()).toBe(true);
      expect(await box.inputValue(), box.toString()).toBe(value);
    }
  };
  const key = (path: string) => panel.locator(`[data-frame-key="${path}"]`);
  const chip = async (path: string, value: string) => {
    await open();
    const radio = panel.locator(`input[type=radio][data-frame-key="${path}"][value="${value}"]`);
    if (edit) await radio.locator("xpath=..").click();
    else expect([await radio.isEnabled(), await radio.isChecked()], path).toEqual([true, true]);
  };
  const on = async (box: Locator) => {
    if (edit) await box.check();
    else expect([await box.isEnabled(), await box.isChecked()], box.toString()).toEqual([true, true]);
  };
  const add = async (path: string) => {
    if (edit) { await open(); await panel.locator(`[data-tplbox-add="${path}"]:visible`).click(); }
    await open();
  };

  await pick("background");
  await chip("background.style", "brand_gradient");
  await pick("back");
  await set(key("back.style"), "icon_text");
  await set(key("back.label"), "Earlier");

  await pick("disclosure");
  await on(key("disclosure.enabled"));
  await set(key("disclosure.location"), "top_bar");
  await set(key("disclosure.link_label"), "Terms");
  await set(key("disclosure.text"), "Our terms");

  await pick("brand_logos");
  await on(panel.locator("[data-bl-enabled]"));
  await set(panel.locator("[data-bl-layout]"), "grid");
  await set(panel.locator("[data-bl-slot]"), "below_section");
  for (const [alt, size, index] of [["A", "s", 0], ["B", "l", 1], ["C", "l", 0]] as const) {
    const image = alt === "C", prefix = image ? "img" : "bl";
    if (image) await pick("images");
    await add(image ? "images" : "brand_logos.items");
    const item = (part: string) => panel.locator(`[data-${prefix}-item-${part}]`).nth(index);
    await set(item("url"), pictures + "/" + alt.toLowerCase());
    await set(item("alt"), alt);
    await set(item("size"), size);
    if (image) await set(item("slot"), "above_section");
  }

  await pick("free_text");
  await add("free_text");
  await set(panel.locator("[data-ft-slot]"), "above_section");
  if (edit && !await panel.locator("[data-ft-block-row]").count()) await panel.locator("[data-ft-block-add]:visible").click();
  await set(panel.locator("[data-ft-block-type]").first(), "paragraph");
  await set(panel.locator("[data-ft-block-text]").first(), "North");
  await set(panel.locator("[data-ft-align]"), "right");

  await pick("footer");
  await on(key("footer.enabled"));
  await add("footer.blocks");
  await set(panel.locator("[data-footer-block-type]").last(), "list");
  await set(panel.locator("[data-footer-block-items]").last(), "Oak\nAsh");
  await set(panel.locator("[data-footer-block-liststyle]").last(), "ordered");
  await pick("redirect");
  await chip("redirect.corners", "square");
}

type Quote = Awaited<ReturnType<typeof publish>>;

function stored(kit: Kit, q: Quote) {
  const row = kit.database.prepare(`SELECT f.frame_config_json, f.theme_json, v.frame_overrides_json
    FROM leadgen_funnels f JOIN leadgen_funnel_variants v ON v.funnel_id = f.id
    WHERE f.public_id = ? AND v.public_id = ?`).get(q.funnel, q.variant);
  const { looks = {}, ...theme } = JSON.parse(row.theme_json ?? "{}");
  return { looks, other: { theme, frame: JSON.parse(row.frame_config_json ?? "{}"),
    overrides: JSON.parse(row.frame_overrides_json ?? "{}") } };
}

// Count leaves, including indexed items. B and C are two different large
// pictures. Don't assume names for new look keys, or use the editor's merged GET.
function occurrences(root: unknown, choices: string[]) {
  const found: Record<string, string[]> = {};
  function walk(value: unknown, path: string) {
    if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) walk(child, path ? path + "/" + key : key);
    } else if (typeof value === "string" && choices.includes(value)) (found[value] ??= []).push(path);
  }
  walk(root, "");
  return found;
}

async function save(page: Page, kit: Kit, q: Quote) {
  const button = page.locator("#lg-variant-save");
  const path = API + "/funnels/" + q.funnel + "/frame";
  let waited = false, saves = 0, waiting = false, stayedDisabled = false;
  // Record even a brief re-enable between the retry and the reply.
  const watch = await button.evaluateHandle((el: any) => {
    let seenDisabled = false, enabledAgain = false;
    const observer = new el.ownerDocument.defaultView.MutationObserver((changes: { oldValue: string | null }[]) => {
      for (const change of changes) {
        if (seenDisabled && change.oldValue === null) enabledAgain = true;
        seenDisabled = true;
      }
      if (!el.disabled) enabledAgain = true;
    });
    observer.observe(el, { attributes: true, attributeFilter: ["disabled"], attributeOldValue: true });
    return () => { observer.disconnect(); return el.disabled && !enabledAgain; };
  });
  await page.route(url => url.pathname === path, async route => {
    const r = route.request();
    if (r.method() !== "PUT") return route.fallback();
    // One Save sends the older panel's state first, then the choices: the retry may not send the choices again.
    const first = !waited;
    waited = true;
    if (r.postData()?.includes("brand_gradient")) saves++;
    const response = await kit.ask(path, { method: "PUT", headers: await r.allHeaders(), body: r.postData() });
    const body = Buffer.from(await response.arrayBuffer());
    if (first) {
      waiting = true;
      await page.waitForTimeout(3000);
      stayedDisabled = await watch.evaluate(stop => stop());
      waiting = false;
    }
    await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body });
  });
  const [request] = await Promise.all([
    page.waitForRequest(r => new URL(r.url()).pathname === path && r.method() === "PUT"),
    button.click(),
  ]);
  // This runs in beforeAll, where expect.poll isn't allowed.
  for (let i = 0; i < 100 && !waiting; i++) await page.waitForTimeout(50);
  const disabled = await button.isDisabled();
  await button.scrollIntoViewIfNeeded();
  const box = await button.boundingBox();
  if (!box) throw new Error("Funnel Save disappeared");
  // A locator.click() would wait until the button was enabled again.
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const retried = waiting && await button.isDisabled();
  const response = await request.response();
  await watch.dispose();
  if (!response?.ok()) throw new Error("Save failed: " + await response?.text());
  await page.locator("#lg-variant-save:enabled").waitFor();
  return { saves, locked: disabled && retried && stayedDisabled, ...stored(kit, q) };
}

async function screen(page: Page, name: string) {
  const line = page.locator(`[data-question-id="${name.toLowerCase()}"]:visible`, { hasText: name });
  await line.waitFor();
  // Let the frame settle after a screen change before comparing positions.
  await page.evaluate("new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true))))");
}

async function details(page: Page) {
  await screen(page, "Details");
  // The strip is lazy. Bring it within reach before judging image sizes.
  const strip = page.locator(".lg-frame-brand-logos:visible");
  if (await strip.count()) await strip.first().scrollIntoViewIfNeeded();
  await page.waitForFunction(`[...document.querySelectorAll('.lg-frame-brand-logos img, .lg-frame-image img')]
    .every(img => img.complete)`, undefined, { timeout: 3000 });
  return page.locator("#lg-funnel-root").evaluate((root: any) => {
    const win = root.ownerDocument.defaultView;
    const css = (el: any) => win.getComputedStyle(el);
    const rect = (el: any) => el.getBoundingClientRect();
    const visible = (el: any) => el && el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })
      && rect(el).width > 0 && rect(el).height > 0;
    const all = (selector: string): any[] => [...root.querySelectorAll(selector)].filter(visible);
    const one = (selector: string) => all(selector)[0];
    const slot = one(".lg-frame-slot");
    const above = (el: any) => !!slot && !!el && rect(el).bottom <= rect(slot).top + 1;
    const bg = one(".lg-frame-background");
    const gradient = bg && css(bg).backgroundImage;
    const brand = (name: string) => {
      const hex = css(bg).getPropertyValue("--lg-dyn-role-brand_" + name).trim();
      return /^#[0-9a-f]{6}$/i.test(hex) ? "rgb(" + hex.slice(1).match(/../g).map((v: string) => parseInt(v, 16)).join(", ") + ")" : hex;
    };
    const logos = all(".lg-frame-brand-logos img");
    const grid = one(".lg-frame-brand-logos .lg-logo-strip");
    const loaded = (img: any) => img.naturalWidth === 300 && img.naturalHeight === 300
      && img.src === "https://pictures.example/" + img.alt.toLowerCase();
    const text = one(".lg-frame-freetext p");
    const image = one('.lg-frame-image img[alt="C"]');
    const list = one(".lg-frame-footer :is(ol,ul)");
    const items = list ? [...list.children].filter(visible) : [];
    const terms = one(".lg-disclosure");
    const header = one(".lg-frame-header");
    return {
      gradient: !!bg && rect(bg).width >= root.ownerDocument.documentElement.clientWidth
        && rect(bg).height >= root.ownerDocument.documentElement.clientHeight
        && gradient.startsWith("linear-gradient(") && ["primary", "secondary"].every(k => brand(k) && gradient.includes(brand(k))),
      terms: terms?.innerText.trim(),
      aboveHeader: !!terms && !!header && rect(terms).bottom <= rect(header).top + 1,
      logos: {
        below: !!slot && logos.every(img => rect(img).top >= rect(slot).bottom - 1),
        grid: !!grid && css(grid).display === "grid" && logos.length === 2 && rect(logos[0]).right <= rect(logos[1]).left,
        images: logos.map(img => [img.alt, loaded(img) ? css(img).maxHeight : "missing"]),
      },
      text: text && { words: text.innerText.trim(), above: above(text), alignment: css(text).textAlign },
      image: image && loaded(image) && { above: above(image), width: rect(image).width, height: rect(image).height },
      footer: {
        numbered: list?.tagName === "OL" && list.start === 1 && !list.reversed &&
          items.every(li => !li.hasAttribute("value") && css(li).display === "list-item" && css(li).listStyleType === "decimal"),
        items: items.map(li => li.innerText.trim()),
      },
    };
  });
}

async function disclosure(page: Page) {
  const link = page.locator(".lg-disclosure:visible", { hasText: /^Terms$/ });
  const panel = page.locator(".lg-disclosure-panel:visible");
  if (!await link.count() || await panel.count()) return;
  await link.click();
  try {
    await panel.waitFor({ timeout: 2000 });
    return (await panel.innerText()).trim();
  } finally {
    await link.click();
  }
}

async function servePictures(page: Page) {
  const requests = new Set<string>();
  await page.route(pictures + "/**", route => {
    requests.add(new URL(route.request().url()).pathname);
    return route.fulfill({ contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"><rect width="300" height="300" fill="teal"/></svg>' });
  });
  return requests;
}

export async function next(page: Page) {
  const button = page.locator("[data-lg-continue]:visible", { hasText: /^Continue$/ });
  await button.waitFor();
  await button.click();
}


export async function sampleFrame(width: number) {
  const kit = await openKit({ seedOffers:false,usVisitor:true,ordinaryBrowser:true });
  try {
    const q=await publish(kit);
    const editor=await kit.open(width);
    await servePictures(editor);
    await editor.goto(EDITOR+"/admin/leadgen/quotes/"+q.id+"/edit?funnel="+q.funnel+"#tab=templates");
    await pageFrame(editor,true);
    const saved=await save(editor,kit,q);
    const page=await kit.open(width);
    await servePictures(page);
    await page.goto(VISITOR+"/lg/frame");
    await screen(page,"Welcome");await next(page);
    const first=await details(page);
    await next(page);await screen(page,"Finish");
    const back=await page.locator("[data-lg-back]:visible").innerText();
    return {first,back,paths:occurrences(saved.looks,["brand_gradient","icon_text","top_bar","s","l","right","square","grid","ordered"])};
  }finally{await kit.close();kit.database.close();}
}
