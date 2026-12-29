// T365. S0 browser table, one store per trial. The plain half is dyn-t365-1-writes.
import { describe, expect, it, vi } from "vitest";
import { API, EDITOR, editSection, next, openStage, words, type Page, type Stage } from "./helpers/t39-stage";
import { notWhole, openWorld, settle } from "./helpers/dyn-t253";
import { LINE } from "./helpers/dyn-t228";
import { elsewhere, goes, RENTERS, refused, rules, SHORT } from "./helpers/dyn-t342-a";
import { world } from "./helpers/dyn-t325";
import { calm, press as pressRule, stored } from "./helpers/dyn-t324";
import { inRow } from "./helpers/dyn-t249";
import { goTo } from "./helpers/dyn-t325b";

vi.setConfig({ testTimeout: 100_000 });
const visible = (p: Page, selector: string) => p.locator(selector).filter({ visible: true });
const action = (p: Page, text: string) => p.getByText(text, { exact: true }).filter({ visible: true }).last();
const long = "Winter holidays and the family budget for the coming year";
async function whole(p: Page, text: string) {
  const line = action(p, text);
  await line.waitFor();
  await line.scrollIntoViewIfNeeded();
  await settle(p);
  expect(await notWhole(line)).toBe("");
  expect(await p.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")).toBe(true);
}
// T365-longest-* at the actual refusal. Stress the visible controls together
// without dispatching change events, then restore the operator's exact draft.
async function longest(p: Page, screen: string) {
  const issues = await p.evaluate(async (text: string) => {
    const d = (globalThis as any).document;
    const visible = (e: any) => e.checkVisibility() && e.getBoundingClientRect().width > 0;
    const controls = [...d.querySelectorAll("input, textarea, select")].filter(visible);
    const restore: (() => void)[] = [];
    for (const el of controls) {
      const old = el.value, checked = el.checked;
      restore.push(() => { el.value = old; if (el.type === "checkbox") el.checked = checked; });
      if (el.type === "checkbox") el.checked = true;
      else if (el.tagName === "SELECT" && el.options.length) {
        el.selectedIndex = [...el.options].sort((a, b) => b.text.length - a.text.length)[0].index;
      } else if (["text", "textarea", "search", "url"].includes(el.type)) el.value = text.repeat(3);
    }
    await d.fonts.ready;
    const bad: string[] = [];
    if (d.documentElement.scrollWidth > d.documentElement.clientWidth + 1) bad.push("horizontal scroll");
    const buttons = [...d.querySelectorAll("button")].filter(visible);
    for (const b of buttons) {
      const r = b.getBoundingClientRect(), name = b.textContent.trim();
      if (!name || r.width < 16 || r.height < 16) continue;
      const siblings = [...b.parentElement.children].filter((e: any) => e !== b && e.tagName === "BUTTON" && visible(e));
      for (const other of siblings) {
        const t = other.getBoundingClientRect();
        if (Math.min(t.bottom, r.bottom) > Math.max(t.top, r.top) + 1 && Math.min(t.right, r.right) > Math.max(t.left, r.left) + 1) bad.push(name + " overlaps " + other.textContent);
      }
      if (/^(Save|Archive|Reactivate|Duplicate|Move there|Keep here|Remove|Cancel|Archive instead)$/.test(name)) {
        if (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1) bad.push(name + " cut");
        if (siblings.length && !siblings.some((e: any) => Math.abs(e.getBoundingClientRect().top - r.top) < 3)) bad.push(name + " alone");
      }
    }
    restore.forEach(undo => undo());
    return bad;
  }, long);
  expect(issues, "T365-longest-" + screen).toEqual([]);
}
async function trial(width: number, run: (s: Stage, q: Awaited<ReturnType<Stage["funnel"]>>, own: string) => Promise<void>) {
  const s = await openStage({ seedOffers: false, runtimeAssets: true, usVisitor: true });
  try {
    const welcome = await s.section("Welcome", [words("Welcome"), next()]);
    const own = await s.section("Details", [words(long), next(), { type: "ProgressBar", question_id: "bar", props: { mode: "percent" } }]);
    const q = await s.funnel(long, welcome, [own]);
    await run(s, q, own);
  } finally { await s.close(); s.db.close(); }
}
async function leadField(p: Page, key: string) {
  const tab = key === "headline" ? "Card" : "Who gets it";
  if (!await action(p, tab).isVisible()) await visible(p, ".offer-head .builder-menu summary").first().click();
  await action(p, tab).click();
  const box = visible(p, '[data-insp-control$="/' + key + '"] input').first();
  for (let i = 0; i < 10 && !await box.isVisible(); i++) {
    const fold = visible(p, "[data-insp-tab] details:not([open]) > summary").first();
    if (!await fold.isVisible()) break;
    await fold.click();
  }
  await box.waitFor();
  return box;
}
const twice = (button: ReturnType<Page["locator"]>) => button.evaluate((b: any) => { b.click(); b.click(); });

describe.each([390, 1280] as const)("%ipx", width => {
  for (const key of ["headline", "cap"]) it.each([0, 1])("T365.1-1 " + key + " winner %i", async first => {
    const w = await openWorld();
    try {
      if (key === "cap") await w.kit.send("PATCH", "/offers/" + w.id, { cap_enabled: true, cap_amount: 12, cap_count_by: "clicks", cap_timezone: "UTC" });
      const tabs = [(await w.here(width)).p, (await w.here(width)).p];
      const values = key === "headline" ? [long, long + " again"] : ["38201", "28609"];
      const boxes = [];
      for (const [i, p] of tabs.entries()) {
        const field = await leadField(p, key);
        await field.fill(values[i]!); await field.blur(); boxes.push(field);
      }
      const winner = tabs[first]!, loser = tabs[1 - first]!;
      const save = (p: Page) => visible(p, "[data-insp-host-save]").first();
      const answered = winner.waitForResponse(r => r.request().method() === "PATCH" && r.url().endsWith(w.id));
      await twice(save(winner));
      expect((await answered).ok()).toBe(true);
      await save(loser).click();
      await whole(loser, LINE);
      if (key === "headline") await longest(loser, "lead-offer-card");
      expect(await boxes[1 - first]!.inputValue()).toBe(values[1 - first]);
      await loser.reload();
      expect(await (await leadField(loser, key)).inputValue()).toBe(values[first]);
    } finally { await w.close(); w.kit.database.close(); }
  });

  it("T365.1-1 lost answer, retry, another own save", async () => {
    const w = await openWorld();
    try {
      const { p } = await w.here(width), path = API + "/offers/" + w.id;
      const box = await leadField(p, "headline"), save = visible(p, "[data-insp-host-save]").first();
      await box.fill("First"); await box.blur();
      await p.route("**" + path, async route => {
        const r = route.request();
        const res = await w.kit.ask(path, { method: r.method(), body: r.postData(), headers: r.headers() });
        expect(res.ok).toBe(true);
        await route.abort();
      }, { times: 1 });
      await save.click(); await whole(p, "Save not confirmed. Try again.");
      expect(await box.inputValue()).toBe("First");
      await Promise.all([p.waitForEvent("load"), save.click()]);
      const second = await leadField(p, "headline");
      expect(await second.inputValue()).toBe("First");
      await second.fill(long); await second.blur();
      await Promise.all([p.waitForEvent("load"), save.click()]);
      expect(await (await leadField(p, "headline")).inputValue()).toBe(long);
    } finally { await w.close(); w.kit.database.close(); }
  });

  for (const where of ["list", "auction"]) for (const verb of ["Archive", "Reactivate", "Archive instead"]) {
    it.each(["older", "lost"])("T365.2-2 " + where + " " + verb + " %s", async way => {
      const w = await world(), path = "/auctions/" + w.auction, archived = verb === "Reactivate";
      try {
        await w.s.send("PATCH", path, { auction_name: long, status: archived ? "archived" : "active" });
        w.s.db.prepare("UPDATE leadgen_funnel_variants SET auction_id = ? WHERE public_id = ?").run(w.s.rowId("leadgen_auctions", w.auction), w.q.variant);
        const p = await w.s.open(width);
        const open = async () => {
          await p.goto(EDITOR + "/admin/leadgen/auction" + (where === "list" ? "?status=all" : "/" + w.auction + "/edit"));
          if (where === "auction") await action(p, "Used by").click();
          else await p.locator('[data-entity-id="' + w.auction + '"] [data-kebab-toggle]').click();
        };
        const press = async () => {
          if (verb === "Archive instead") {
            if (!await visible(p, "[data-adel-archive]").count()) {
              await p.getByText(/^Delete[….]*$/).filter({ visible: true }).last().click();
              await visible(p, "#lg-adel-input").fill(long);
              await visible(p, "[data-adel-submit]").click();
            }
            return twice(visible(p, "[data-adel-archive]"));
          }
          await action(p, verb).click();
          await twice(p.getByRole("dialog").getByRole("button", { name: verb, exact: true }));
        };
        await open();
        if (way === "older") await w.s.send("PATCH", path, { auction_name: "Other" });
        else await p.route("**" + API + path, async route => {
          const r = route.request();
          if (r.method() !== "PATCH") return route.fallback();
          await w.s.send("PATCH", path, r.postDataJSON(), r.headers());
          await route.abort();
        }, { times: 1 });
        await press();
        await whole(p, way === "older" ? SHORT : "Save not confirmed. Try again.");
        if (way === "older") await longest(p, where === "list" ? "list-auctions" : "auction");
        if (way === "lost") {
          if (where === "list" && verb !== "Archive instead") await p.locator("[data-kebab-toggle]:visible").first().click();
          await Promise.all([p.waitForEvent("load"), press()]);
        }
        await p.reload();
        const after = await w.s.send("GET", path);
        expect(after.status).toBe((way === "older" ? archived : !archived) ? "archived" : "active");
        expect(after.auction_name).toBe(way === "older" ? "Other" : long);
      } finally { await w.close(); }
    });
  }

  it("T365.2-3 Duplicate at a changed rule, then reload", () => rules("T365 older", width, async t => {
    await t.o.fresh(); await elsewhere(t.w, RENTERS, { priority: 6 });
    await refused(t, "Duplicate after a rename or change", "Duplicate", RENTERS);
    await longest(t.p, "offer-rules");
    await t.o.fresh(); await goes(t, "Duplicate after reload", "Duplicate", RENTERS, "on on off 1");
    await t.o.fresh(); await inRow(t.p, RENTERS + " (copy)", "Edit").first().waitFor();
  }));

  it.each(["lost", "twice"])("T365.2-3 Duplicate %s", way => rules("T365 " + way, width, async t => {
    await t.o.fresh();
    if (way === "lost") t.o.lose("lost", true);
    expect(await pressRule(t.o, "Duplicate", RENTERS, { by: way === "lost" ? "mouse" : "twice" })).toEqual([]);
    await calm(t.o);
    if (way === "lost") {
      t.o.back();
      expect(await pressRule(t.o, "Duplicate", RENTERS)).toEqual([]);
      await calm(t.o);
    }
    await t.o.fresh();
    expect(stored(t.w, t.long)).toBe("on on off 1");
  }));

  it.each([0, 1])("T365.3-4 Variables, window %i first", first => trial(width, async (s, q) => {
    const tabs = [await s.open(width), await s.open(width)], names = [long, "Other timer"];
    const timer = (p: Page) => visible(p, "[data-l1-timer-editor]").getByLabel("Timer name");
    for (const [i, p] of tabs.entries()) {
      await p.goto(q.edit); await goTo(p, "Logic", "Variables");
      await visible(p, "[data-l1-new-timer]").click();
      const form = visible(p, "[data-l1-timer-editor]");
      await timer(p).fill(names[i]!);
      await form.getByLabel("Starts when").selectOption({ index: 1 });
      await form.getByLabel("Seconds").fill("45");
    }
    const a = tabs[first]!, b = tabs[1 - first]!;
    const answered = a.waitForResponse(r => r.request().method() === "PUT" && r.url().includes("/l1/variables"));
    await twice(visible(a, "[data-l1-save]"));
    expect((await answered).ok()).toBe(true);
    await visible(b, "[data-l1-save]").click();
    await whole(b, "Someone else saved this funnel. Reload to see their changes.");
    await longest(b, "variables-conflict");
    expect(await timer(b).inputValue()).toBe(names[1 - first]);
    await b.reload(); await goTo(b, "Logic", "Variables");
    expect(await visible(b, "[data-l1-timers]").innerText()).toContain(names[first]);
  }));

  for (const verb of ["Remove", "A/B this slot", "Slot rule"]) it.each([0, 1])("T365.3-5 " + verb + " window %i first", first => trial(width, async (s, q) => {
    const path = "/quotes/" + q.id + "/shared-page", tabs = [await s.open(width), await s.open(width)];
    const choices = [await s.section("Spare", [words("Second"), next()]), await s.section("Extra", [words("Third"), next()])];
    const welcome = s.db.prepare("SELECT public_id FROM leadgen_sections WHERE section_name='Welcome'").get().public_id;
    const fixed = (section_id: string) => ({ kind: "fixed", section_id });
    const extra = await s.section("Second shared", [words("Another"), next()]);
    await s.send("PUT", path, { slots: [fixed(welcome), fixed(extra)] });
    const load = async (p: Page) => { await p.goto(q.edit); await goTo(p, "Screens", "First page"); };
    const buttons = [];
    for (const [i, p] of tabs.entries()) {
      await load(p);
      const chip = visible(p, '[data-chip-scope="shared"]').nth(verb === "Remove" ? i : 0);
      await chip.hover(); await chip.locator("[data-chip-kebab]").click();
      if (verb === "Remove") buttons.push(action(p, verb));
      else {
        await action(p, verb).click();
        const ab = verb.startsWith("A/B");
        await visible(p, ab ? "[data-ab-arm-section]" : "[data-ruled-section]").last().selectOption(choices[i]!);
        if (!ab) await visible(p, "[data-ruled-value]").fill(i ? "NY" : "CA");
        buttons.push(visible(p, ab ? "[data-shared-ab-save]" : "[data-shared-ruled-save]"));
      }
    }
    const winner = tabs[first]!, loser = tabs[1 - first]!;
    const answer = winner.waitForResponse(r => r.request().method() === "PUT" && r.url().endsWith(path));
    await twice(buttons[first]!); expect((await answer).ok()).toBe(true);
    const stored = await s.send("GET", path);
    await buttons[1 - first]!.click(); await whole(loser, LINE);
    await longest(loser, "screens-first");
    await load(loser);
    expect(await s.send("GET", path)).toEqual(stored);
    expect(winner.sent.filter(e => e.path.endsWith(path) && e.method === "PUT")).toHaveLength(1);
  }));

  it.each(["section", "frame", "while asking", "other field", "lost", "refused", "twice"])("T365.4-6 Move there %s", how => trial(width, async (s, q, own) => {
    const p = await s.open(width), frame = "/funnels/" + q.funnel + "/frame", section = "/sections/" + own;
    const change = () => s.send("PUT", frame, { frame_config_json: how === "other field" ? { header: { enabled: true } } : { progress: { style: "dots" } } });
    await p.goto(editSection(own, q.id)); await p.waitForLoadState("networkidle");
    await p.locator('[data-outline-qid="bar"] [data-outline-row]').first().click();
    if (how === "frame" || how === "other field") await change();
    if (how === "section") await s.send("PATCH", section, { content_json: { components: [words("There"), next(), { type: "ProgressBar", question_id: "bar", props: { mode: "percent" } }] } });
    await visible(p, "[data-frame-move]").click();
    const confirm = p.getByRole("dialog").getByRole("button", { name: "Move there" });
    await confirm.waitFor();
    if (how === "while asking") await change();
    let presses = 0;
    await p.route("**" + API + section, async route => {
      const r = route.request();
      if (r.method() !== "PATCH") return route.fallback();
      presses++;
      if (how === "refused") return route.fulfill({ status: 400, json: { error: "Invalid" } });
      if (how !== "lost") return route.fallback();
      await s.send("PATCH", section, r.postDataJSON(), r.headers());
      await route.abort();
    });
    await twice(confirm);
    const moved = ["other field", "lost", "twice"].includes(how);
    await whole(p, moved ? "Moved to the page frame." : how === "refused" ? "Not moved. It’s still in the section." : LINE);
    if (!moved) await longest(p, "note-frame");
    expect(presses).toBeLessThanOrEqual(1);
    await p.reload();
    const content = (await s.send("GET", section)).content_json, layout = (await s.send("GET", frame)).frame_config;
    expect(content.components.some((n: any) => n.question_id === "bar")).toBe(!moved);
    if (how === "section") expect(content.components[0].props.text).toBe("There");
    if (how === "other field") expect(layout.header.enabled).toBe(true);
    expect(layout?.progress?.style).toBe(moved ? "percent" : ["frame", "while asking"].includes(how) ? "dots" : undefined);
  }));
});
