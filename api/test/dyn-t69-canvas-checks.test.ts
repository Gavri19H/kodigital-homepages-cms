import { setTimeout as delay } from "node:timers/promises";
import type { Page } from "playwright";
import { expect, it } from "vitest";
import "../src/admin/leadgen/inspector/binder";
import { API, VISITOR, WIDTHS, openKit, type Obj } from "./helpers/t02-nothing-lost";
import { saveSection } from "./helpers/dyn-look-section-save";

type Kit = Awaited<ReturnType<typeof openKit>>;
const emoji = (emoji: string) => ({ kind: "emoji", emoji });
const kept = { calm: emoji("🍎"), tired: emoji("🍐") };
const gone = "mood_swings";
const text = (id: string, text: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text } });

async function make(kit: Kit, name: "Ready" | "Mood") {
  const screen = (title: string, parts: Obj[]) => kit.send("POST", "/sections", {
    section_name: title, headline_text: title, activity: "quote_funnel", vertical: "life", status: "active",
    continue_mode: "button", content_json: { components: [...parts,
      { type: "ContinueButton", question_id: "go_" + title.toLowerCase(), props: { label: "Continue" } }] },
  });
  const welcome = await screen("Welcome", [text("intro", "Welcome")]);
  const own = await screen(name, [text("line", "A question"), ...(name === "Ready" ? [
    { type: "TwoButtonYesNo", question_id: "q_ready", question_key: "ready", internal_field: "ready",
      answer_type: "boolean", required: true, props: { label: "Ready?", yesLabel: "Yes", noLabel: "No", auto_advance: false } },
    text("details", "Details"),
  ] : [
    { type: "MultiChoiceCardGroup", question_id: "q_mood", question_key: "mood", internal_field: "mood",
      answer_type: "array", required: false, choices: Object.keys(kept).map(value => ({ label: value, value, analytics_id: value })),
      props: { label: "Mood", dyn: { answer_media: { place: "left", size: "s", items: kept } } } },
  ])]);
  const q = await kit.send("POST", "/quotes", { quote_name: name, funnel_name: name, activity: "quote_funnel", verticals: ["life"], status: "active" });
  const shared = `/quotes/${q.public_id}/shared-page`, f = q.funnels[0];
  await kit.send((await kit.send("GET", shared)).shared_page ? "PUT" : "POST", shared, { sections: [{ section_id: welcome.id }] });
  await kit.send("PUT", `/variants/${f.variants[0].public_id}`, { pages: [{ name, slots: [{ kind: "fixed", section_id: own.public_id }] }] });
  const move = `/dyn/looks-move/${f.public_id}`;
  await kit.send("POST", move, { token: (await kit.send("GET", move + "/compare")).token });
  if (name === "Mood") {
    kit.database.prepare("UPDATE leadgen_sections SET content_json=json_set(content_json," +
      "'$.components[1].props.dyn.answer_media.items.mood_swings',json(?)) WHERE public_id=?")
      .run(JSON.stringify(emoji("😡")), own.public_id);
  }
  return { section: String(own.public_id), quote: q.public_id };
}

type Call = { start: number; method: string; path: string; body: Obj; end?: number; status?: number; reply?: string };

// Keep the start even if the request never gets its reply. Use the same in-memory
// router as openKit. Delay delivery of every preview in row 2, including repeats.
async function observe(p: Page, kit: Kit, section: string) {
  const previews: Call[] = [], writes: Call[] = [], saveChecks: Call[] = [], publishChecks: Call[] = [];
  // Checks also run before Save and on 'saved'. Only judge the reloaded document.
  p.on("response", res => {
    if (res.request().isNavigationRequest() && res.frame() === p.mainFrame()) saveChecks.length = publishChecks.length = 0;
  });
  let hold = false;
  await p.route(VISITOR + API + "/**", async route => {
    const req = route.request(), url = new URL(req.url()), method = req.method();
    const path = url.pathname.slice(API.length);
    const list = path === "/sections/preview" && method === "POST" ? previews
      : path === `/sections/${section}/check-save` || path === "/sections/check-save" ? saveChecks
      : path === `/dyn/check/section/${section}` ? publishChecks
      : /^\/sections(?:\/[^/]+)?$/.test(path) && ["POST", "PATCH", "PUT", "DELETE"].includes(method) ? writes : null;
    if (!list) return route.fallback();
    const call: Call = { start: Date.now(), method, path, body: req.postDataJSON() ?? {} };
    list.push(call);
    const slow = hold && list === previews;
    const res = await kit.ask(url.pathname + url.search, { method, body: req.postData(), headers: req.headers() });
    call.reply = await res.text();
    if (slow) await delay(2000);
    // Reload or teardown can cancel a pending response. It must not count as delivered.
    try { await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: call.reply }); }
    catch { return; }
    call.status = res.status;
    call.end = Date.now();
  });
  return { previews, writes, saveChecks, publishChecks, stored: () => kit.stored(section), hold: () => { hold = true; } };
}
type Log = Awaited<ReturnType<typeof observe>>;
const times = (calls: Call[]) => calls.map(c => [c.path, c.body.picture_quote, c.start, c.end ?? "pending", c.status]);
const success = (call: Call) => {
  expect(call.status, call.path + " " + call.reply?.slice(0, 200)).toBe(200);
  return JSON.parse(call.reply!);
};
const components = (body: Obj): Obj[] =>
  (typeof body.content_json === "string" ? JSON.parse(body.content_json) : body.content_json).components;
function condition(body: Obj, value?: boolean) {
  const part = components(body).find(p => p.question_id === "details");
  expect(part).toBeDefined();
  if (value === undefined) expect(part).not.toHaveProperty("conditional");
  else expect(part!.conditional).toEqual({ when: "ready", op: "eq", value });
}

const layer = (p: Page, name: string) => p.locator('[data-outline-row="part"] [data-outline-words]').filter({ hasText: name });
async function openLayer(p: Page, name: string) {
  const words = layer(p, name);
  await words.waitFor({ state: "attached" });
  if (!await words.isVisible()) await p.locator('[data-rail-tab="layers"]').click();
  await words.click();
}
const selected = (p: Page, id: string) => p.locator(`[data-outline-qid="${id}"][data-outline-selected]`);
const entry = (p: Page, kind: string) => p.locator(`[data-insp-entry="part-${kind}"]:visible`);
const picker = (p: Page, key: string) => p.locator(`[data-inspector-cond="${key}"]:visible`);
async function showWhen(p: Page) {
  await selected(p, "details").waitFor();
  const fourth = entry(p, "text").locator("[data-insp-tab-btn]").nth(3);
  expect((await fourth.textContent())?.trim()).toBe("Show when");
  await fourth.click();
}
async function rule(p: Page, value: "Yes" | "No") {
  for (const [key, expected] of [["when", "Ready?"], ["op", "is"], ["value-bool", value]] as const)
    expect(await picker(p, key).locator("option:checked").textContent()).toBe(expected);
}
const frame = (p: Page) => p.frameLocator("#lg-studio-canvas-frame");
// The canvas replaces its contents on a redraw. Count replacements of an
// unchanged line too, even when the server isn't asked for another preview.
async function watchCanvas(p: Page) {
  const watch = await frame(p).locator("#lg-studio-canvas-render").evaluateHandle((root: any) => {
    let paints = 0;
    const observer = new root.ownerDocument.defaultView.MutationObserver((changes: any[]) => {
      for (const change of changes) for (const node of change.removedNodes) {
        if (node.matches?.('[data-question-id="line"]') || node.querySelector?.('[data-question-id="line"]')) paints++;
      }
    });
    observer.observe(root, { childList: true });
    return () => { observer.disconnect(); return paints; };
  });
  return () => watch.evaluate(stop => stop());
}
async function canvas(p: Page, shown: boolean) {
  const line = frame(p).locator('[data-question-id="line"]').filter({ hasText: "A question" });
  const details = frame(p).locator('[data-question-id="details"]').filter({ hasText: "Details" });
  // T118 moved the indication for hidden parts to the “when” badge in Layers.
  const row = p.locator('[data-outline-qid="details"]');
  const words = row.locator('[data-outline-row="part"] [data-outline-words]');
  const badge = row.locator("[data-outline-badge]");
  await line.waitFor();
  await details.waitFor({ state: shown ? "visible" : "hidden", timeout: 2500 });
  await badge.waitFor({ state: shown ? "hidden" : "visible", timeout: 2500 });
  if (!shown) {
    expect(await words.isVisible()).toBe(true);
    expect(await words.innerText()).toBe("Details");
    expect(await badge.innerText()).toBe("when");
  }
}
async function quietBeforeEdit(log: Log) {
  // Both debounces (200 and 300 ms) have to run out, including work from + Condition.
  const start = Date.now();
  await expect.poll(() => Date.now() - start >= 650 && log.previews.length > 0 && log.previews.every(c => c.end && Date.now() - c.end >= 650),
    { timeout: 8000 }).toBe(true);
  for (const c of log.previews) expect(success(c).preview).toBeTruthy();
}
async function edit(p: Page, log: Log, change: () => Promise<unknown>, phase: "ONE" | "setup", value?: boolean) {
  const paints = phase === "ONE" ? await watchCanvas(p) : undefined;
  const from = log.previews.length, start = Date.now();
  await change();
  const edits = () => log.previews.slice(from);
  // On a loop still try the Layers press at two seconds. Otherwise wait
  // through two seconds from the later of the first two replies.
  const readyRow = phase === "setup" ? await layer(p, "Ready?").elementHandle() : null;
  for (;;) {
    const calls = edits(), now = Date.now();
    // Repeatedly rebuilding Layers can also keep resetting the preview timers
    // before a POST ever starts. Exercise the next action in either failure mode.
    if (readyRow && now - start >= 2000 &&
        (calls.length > 2 || !calls.length && !await readyRow.evaluate((el: any) => el.isConnected))) return;
    if (calls[0]?.end && calls[1]?.end && now - Math.max(calls[0].end, calls[1].end) >= 2000) break;
    if (now - start > 10000) throw new Error("Preview timeout " + JSON.stringify(times(calls)));
    await delay(40);
  }
  const calls = edits();
  expect(times(calls)).toHaveLength(2);
  expect(calls.map(c => Object.hasOwn(c.body, "picture_quote")).sort()).toEqual([false, true]);
  for (const c of calls) {
    expect(success(c).preview).toBeTruthy();
    condition(c.body, value);
  }
  await canvas(p, value === undefined);
  if (paints) expect(await paints(), "canvas redraws").toBeLessThanOrEqual(1);
}
async function save(p: Page, log: Log, section: string) {
  expect(times(log.writes)).toEqual([]);
  await saveSection(p);
  expect(times(log.writes)).toHaveLength(1);
  const write = log.writes[0]!;
  expect(write.method).toBe("PATCH");
  expect(write.path).toBe("/sections/" + section);
  success(write);
  return write.body;
}

async function ready(p: Page, log: Log, section: string, row: number) {
  await openLayer(p, "Details");
  await showWhen(p);
  await p.locator("[data-rules-add-condition]:visible").filter({ hasText: "+ Condition" }).click();
  await quietBeforeEdit(log);
  await canvas(p, true);
  if (row === 2) log.hold();
  await edit(p, log, async () => {
    await picker(p, "when").selectOption({ label: "Ready?" });
    await rule(p, "Yes");
  }, row <= 2 ? "ONE" : "setup", true);
  if (row <= 2) return;
  if (row === 3 || row === 4) {
    const words = layer(p, "Ready?");
    await words.scrollIntoViewIfNeeded();
    const box = (await words.boundingBox())!;
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await p.mouse.down();
    await delay(500);
    await p.mouse.up();
    await selected(p, "q_ready").waitFor({ timeout: 2500 });
    const question = entry(p, "yes-no").getByLabel("Question label", { exact: true });
    await question.waitFor();
    expect(await question.inputValue()).toBe("Ready?");
    if (row === 4) {
      await openLayer(p, "Details");
      await showWhen(p);
      await rule(p, "Yes");
    }
    return;
  }

  if (row === 7) return edit(p, log, () => p.locator("[data-rules-remove-condition]:visible").click(), "ONE");
  await edit(p, log, async () => {
    await picker(p, "value-bool").selectOption({ label: "No" });
    await rule(p, "No");
  }, row === 5 ? "ONE" : "setup", false);
  if (row === 5) return;
  condition(await save(p, log, section), false);
  condition({ content_json: { components: log.stored() } }, false);
  await openLayer(p, "Details");
  await showWhen(p);
  await rule(p, "No");
}

const checks = (p: Page) => p.locator("[data-studio-validation-chip]");
const drawer = (p: Page) => p.locator("[data-studio-drawer]");
const panel = (p: Page) => p.locator("[data-studio-check-panel]");
const block = (p: Page) => panel(p).locator('li[data-level="block"]').filter({ hasText: gone });
const style = (p: Page) => entry(p, "multi-select").locator('[data-insp-tab-btn="Style"]');
const group = (p: Page) => entry(p, "multi-select").locator('[data-insp-group$="/pictures-and-icons-on-the-answers"]');
const note = (p: Page) => group(p).locator("[data-media-left]");

async function openChecks(p: Page) {
  await checks(p).click();
  await panel(p).waitFor();
  await block(p).first().waitFor();
  // The publish reply rebuilds the list, including the keyboard target.
  await expect.poll(() => panel(p).locator("[data-check-status]").textContent(), { timeout: 8000 }).toBe("");
}
async function fix(p: Page, keyboard = false) {
  const button = block(p).first().locator("[data-check-fix]");
  if (keyboard) {
    await button.focus();
    await p.keyboard.press("Enter");
  } else await button.click();
  await drawer(p).waitFor({ state: "hidden" });
  await note(p).waitFor();
  expect(await note(p).innerText()).toMatch(/Kept for an answer that is gone.*mood_swings/);
  expect(await style(p).getAttribute("aria-selected")).toBe("true");
  expect(await group(p).getAttribute("open")).not.toBeNull();
  expect(await group(p).locator("summary").first().innerText()).toContain("Answer pictures");
}
async function focusAfterScroll(p: Page) {
  const place = group(p).locator('[data-insp-control$="/place"]');
  // Read only. Scrolling the target into view here would hide the regression.
  const state = await place.evaluate(async (el: any) => {
    const doc = el.ownerDocument, win = doc.defaultView;
    let last = "", stable = 0;
    for (let i = 0; i < 160; i++) {
      await new Promise(resolve => win.requestAnimationFrame(resolve));
      const r = el.getBoundingClientRect(), focus = doc.activeElement;
      // A radio bar draws the label, its input is hidden.
      const drawn = focus.type === "radio" ? focus.closest("label") ?? focus : focus, b = drawn.getBoundingClientRect();
      const key = [r.x, r.y, b.x, b.y, b.width, b.height, win.scrollY].join();
      stable = last === key ? stable + 1 : 0;
      last = key;
      if (stable < 12) continue;
      const hit = doc.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
      return {
        control: el.querySelector('[data-l2="media-place"]')?.closest("fieldset")?.contains(focus),
        visible: b.width > 0 && b.height > 0 && b.left >= 0 && b.top >= 0 && b.right <= win.innerWidth && b.bottom <= win.innerHeight,
        uncovered: drawn.contains(hit),
        focused: focus.outerHTML.slice(0, 140),
      };
    }
    throw new Error("Scrolling did not stop");
  });
  expect(state, state.focused).toMatchObject({ control: true, visible: true, uncovered: true });
}
async function remaining(p: Page) {
  const rows = group(p).locator('[data-l2="media-row"]:visible');
  expect(await rows.count()).toBe(2);
  for (const [value, item] of Object.entries(kept)) {
    const row = group(p).locator(`[data-l2="media-row"][data-value="${value}"]`);
    expect(await row.locator('[data-l2="media-label"]').innerText()).toBe(value);
    expect(await row.locator('[data-l2="media-kind"]').inputValue()).toBe("emoji");
    expect(await row.locator('[data-l2="media-emoji"]:visible').inputValue()).toBe(item.emoji);
  }
  expect(await note(p).count()).toBe(0);
}
async function mood(p: Page, log: Log, section: string, row: number) {
  await openLayer(p, "Mood");
  await entry(p, "multi-select").waitFor();
  await openChecks(p);
  if (row === 3 || row === 4) {
    if (row === 3) await drawer(p).locator("[data-close-work]").click();
    else {
      // Move into the drawer first: focus left on the chip would look returned.
      await block(p).first().locator("[data-check-fix]").focus();
      expect(await drawer(p).evaluate((el: any) => el.contains(el.ownerDocument.activeElement))).toBe(true);
      await p.keyboard.press("Escape");
    }
    await drawer(p).waitFor({ state: "hidden" });
    expect(await checks(p).evaluate((el: any) => el === el.ownerDocument.activeElement)).toBe(true);
    return;
  }
  await fix(p);
  if (row === 2) { await openChecks(p); await fix(p, true); }
  if (row <= 2) return focusAfterScroll(p);
  await note(p).getByRole("button", { name: "Remove" }).click();
  await remaining(p);
  if (row === 5) {
    // Not only the message: the unsaved draft, as last sent to draw the canvas, has lost the leftover too.
    await expect.poll(() => {
      const call = log.previews.at(-1);
      return call && components(call.body).find(c => c.question_id === "q_mood")!.props.dyn.answer_media.items;
    }, { timeout: 8000 }).toEqual(kept);
    return;
  }
  const body = await save(p, log, section);
  for (const parts of [components(body), log.stored()])
    expect(parts.find(c => c.question_id === "q_mood")!.props.dyn.answer_media.items).toEqual(kept);
  await openLayer(p, "Mood");
  await style(p).click();
  if (await group(p).getAttribute("open") === null) await group(p).locator("summary").first().click();
  await remaining(p);
  await checks(p).click();
  await panel(p).waitFor();
  await expect.poll(() => !!log.saveChecks.at(-1)?.end && !!log.publishChecks.at(-1)?.end, { timeout: 8000 }).toBe(true);
  expect(success(log.saveChecks.at(-1)!).ok).toBe(true);
  expect(success(log.publishChecks.at(-1)!).findings).toBeInstanceOf(Array);
  await expect.poll(() => panel(p).locator("[data-check-status]").textContent()).toBe("");
  expect(await block(p).count()).toBe(0);
}

const cases = {
  Ready: ["pick Ready?", "hold replies", "press Ready? once", "back to Details", "pick No", "save No and reload", "remove rule"],
  Mood: ["Fix by mouse", "Fix by Enter", "Close", "Escape", "remove leftover", "save, reload and check"],
};
for (const width of WIDTHS) for (const name of ["Ready", "Mood"] as const) {
  const first = name === "Ready";
  cases[name].forEach((title, index) => {
    const row = index + 1;
    it(`T69.${first ? 1 : 2} row ${row} — ${title} at ${width}`, async () => {
      const kit = await openKit({ seedOffers: false });
      try {
        const { section, quote } = await make(kit, name);
        // The kit also serves the editor's /lg/runtime assets on this local origin.
        const page = await kit.open(width, 844, VISITOR);
        const log = await observe(page, kit, section);
        await page.goto(`/admin/leadgen/sections/${section}/edit?quote_id=${quote}`);
        const phone = page.locator('[data-canvas-switch="mobile"]');
        if (await phone.getAttribute("aria-pressed") !== "true") await phone.click();
        await page.locator('#lg-studio-canvas-frame[data-canvas-frame-viewport="mobile"]').waitFor();
        if (first) await ready(page, log, section, row);
        else await mood(page, log, section, row);
        expect(times(log.writes)).toHaveLength(row === 6 ? 1 : 0);
      } finally { await kit.close(); }
    }, 45000);
  });
}
