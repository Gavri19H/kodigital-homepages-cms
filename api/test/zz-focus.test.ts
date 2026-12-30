// Run once per source checkout. Each width and input method has an independent P05 editor.
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type Locator, type Page, type Request } from "playwright";
import { expect, it, vi } from "vitest";
import type { Editor } from "./helpers/dyn-look-p05-editor";

const fixed = Date.UTC(2026, 11, 15, 12);
const limit = 15_000;
const cases = [
  { part: "part-text", kind: "body", role: "body_text" },
  { part: "part-text", kind: "heading", role: "headline" },
  { part: "part-text", kind: "helper", role: "helper_text" },
  { part: "part-choice", kind: "choice", role: "answer_text" },
];
type Mode = "comparison" | "mouse" | "keyboard";

async function setup(editor: Editor) {
  const { page } = editor;
  await page.clock.setFixedTime(fixed);
  // The editor creates client-side row IDs as well as server ULIDs.
  await page.addInitScript(() => {
    const w = globalThis as any;
    let seed = 97, serial = 0;
    w.Math.random = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
    w.crypto.randomUUID = () => "00000000-0000-4000-8000-" + String(++serial).padStart(12, "0");
    w.crypto.getRandomValues = (array: any) => {
      const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
      for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(w.Math.random() * 256);
      return array;
    };
  });
  await page.route("**/api/admin/leadgen/vehicles/live*", route => route.fulfill({ json: {
    snapshot: "sample", make_count: 2, default_featured: [1], makes: [
      { make_id: 1, name: "Aster", slug: "aster", logo_url: null },
      { make_id: 2, name: "Bracken", slug: "bracken", logo_url: null },
    ],
  } }));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.emulateMedia({ reducedMotion: "reduce" });
}

async function stableFixture() {
  vi.setSystemTime(fixed);
  const db = await import("./helpers/x06-a2-sqlite");
  const create = db.createDb;
  vi.spyOn(db, "createDb").mockImplementation((...args) => {
    const instance = create(...args);
    (instance as any).function("unixepoch", () => fixed / 1000);
    // Migration 0049 seeds six randomblob IDs before mintPublicId runs.
    // They appear verbatim in lg-tpl-thumb classes on the funnel page.
    const result = instance.prepare(`UPDATE leadgen_frame_templates
      SET public_id = printf('lgft_1%025d', id), created_at = unixepoch(), updated_at = unixepoch()
      WHERE id BETWEEN 1 AND 6`).run();
    expect(Number(result.changes)).toBe(6);
    return instance;
  });
  const ids = await import("../src/leadgen/ids");
  let serial = 0;
  const next = () => {
    return String(++serial).padStart(26, "0");
  };
  vi.spyOn(ids, "mintPublicId").mockImplementation(kind => ids.PUBLIC_ID_PREFIXES[kind] + next());
  vi.spyOn(ids, "ulid").mockImplementation(next);
}

async function navigate(page: Page, url: string) {
  await page.goto("about:blank");
  const response = await page.goto(url);
  if (!response) throw Error(url + " returned no document response");
  if (!response.ok()) throw Error(url + " HTTP " + response.status());
}

async function open(editor: Editor, part: string, width: number) {
  const { page, ids } = editor;
  await page.setViewportSize({ width, height: 1000 });
  await navigate(page, `https://studio.test/admin/leadgen/sections/${ids.sections[part]}/edit?quote_id=${ids.quote}`);
  const row = page.locator(`[data-outline-qid="${editor.part(part).question_id}"] [data-outline-row]`).first();
  const view = page.locator(`[data-outline-view="${part}"]`).first();
  // As in Editor.open, the first click can precede listener registration.
  await expect.poll(async () => {
    await row.evaluate((e: any) => e.click());
    if (await view.count()) await view.evaluate((e: any) => e.click());
    return page.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry");
  }, { timeout: limit, interval: 100 }).toBe(part);
}

// Preserve the comparison's request barrier and three quiet paints.
async function settle(root: any, ms: number) {
  const doc = root.ownerDocument, w = doc.defaultView;
  for (let p = root; p; p = p.parentElement) { p.scrollTop = 0; p.scrollLeft = 0; }
  doc.scrollingElement.scrollTop = 0;
  let quiet = 0;
  const observer = new w.MutationObserver((records: any[]) => {
    for (const m of records) {
      const value = m.type === "attributes" ? m.target.getAttributeNS(m.attributeNamespace, m.attributeName) : m.target.data;
      if (m.type === "childList" || m.oldValue !== value) { quiet = 0; break; }
    }
  });
  observer.observe(root, { subtree: true, childList: true, attributes: true, characterData: true, characterDataOldValue: true, attributeOldValue: true });
  let fontsReady = false;
  doc.fonts.ready.then(() => { fontsReady = true; });
  let timer: any;
  const timeout = new Promise<never>((_, reject) => { timer = w.setTimeout(() => reject(Error("no quiet paints")), ms); });
  try {
    while (quiet < 3) {
      await Promise.race([new Promise(w.requestAnimationFrame.bind(w)), timeout]);
      if (!root.isConnected) throw Error("panel detached");
      const animations = root.getAnimations({ subtree: true });
      for (const a of animations) if (a.playState === "running" && a.effect?.getComputedTiming().endTime === Infinity) {
        a.pause();
        a.currentTime = 0;
      }
      const active = animations.find((a: any) =>
        (a.pending || a.playState === "running") && Number.isFinite(a.effect?.getComputedTiming().endTime));
      const picker = root.matches("[data-insp-entry]") && root.querySelector("select[data-here-role]:disabled");
      const loading = [...root.querySelectorAll("[data-look-status]")].find(e => /^Loading/.test(e.textContent));
      if (active || !fontsReady || doc.fonts.status !== "loaded" || picker || loading) quiet = 0;
      else quiet++;
    }
  } finally { observer.disconnect(); w.clearTimeout(timer); }
}

function watch(page: Page) {
  const pending = new Set<Request>();
  let changes = 0;
  page.on("request", r => {
    if (["document", "fetch", "xhr", "script", "image", "font"].includes(r.resourceType())) {
      pending.add(r);
      changes++;
    }
  });
  function done(r: Request) { if (pending.delete(r)) changes++; }
  page.on("requestfailed", done);
  page.on("requestfinished", done);
  return async (panel: Locator) => {
    const end = performance.now() + limit;
    do {
      const since = changes;
      await panel.evaluate(settle, Math.max(1, end - performance.now()));
      if (!pending.size && since === changes) return;
    } while (performance.now() < end);
    throw Error("requests still pending " + [...pending].map(r => r.url()));
  };
}
type Rest = ReturnType<typeof watch>;

async function expand(panel: Locator, rest: Rest) {
  // Includes nested and lazily mounted disclosures. Leave the ones which
  // arrived open untouched when restoring the initial state for the next role.
  for (let i = 0; i < 12; i++) {
    const count = await panel.evaluate((el: any) => {
      const opened = el.proofOpened ??= [];
      const selector = 'details:not([open]) > summary,button[aria-expanded=false]:is([data-look-kind-toggle],[data-insp-fold],[data-fold],[data-design=fold])';
      const buttons = [...el.querySelectorAll(selector)].filter(b => b.checkVisibility());
      for (const button of buttons) {
        opened.push(button);
        button.click();
      }
      return buttons.length;
    });
    if (!count) return;
    await rest(panel);
  }
  throw Error("folds still opening");
}
async function restore(panel: Locator) {
  await panel.evaluate((el: any) => {
    for (const b of (el.proofOpened ?? []).reverse()) {
      if (!b.isConnected) continue;
      if (b.matches("summary")) b.parentElement.open = false;
      else if (b.matches('[aria-expanded=true]')) b.click();
    }
    el.proofOpened = [];
  });
}

async function tab(panel: Locator, name: string, rest: Rest) {
  await panel.evaluate((el: any, name) => {
    const button = [...el.querySelectorAll("[data-insp-tab-btn]")].find(b => b.dataset.inspTabBtn === name);
    if (button && !button.hidden && button.getAttribute("aria-selected") !== "true") button.click();
  }, name);
  await rest(panel);
  const shown = await panel.locator("[data-insp-tab]:not([hidden])").evaluateAll((els: any[]) => els.map(e => e.dataset.inspTab));
  if (!shown.includes(name)) throw Error(`tab ${name} did not open (${shown})`);
}

async function choose(panel: Locator, role: string, rest: Rest) {
  if (!role) return;
  const picker = panel.locator("select[data-here-role]");
  if (await picker.inputValue() !== role) {
    await tab(panel, "Style", rest);
    await picker.evaluate((e: any, next) => {
      const i = [...e.options].findIndex(o => o.value === next);
      const bar = e.nextElementSibling;
      if (bar?.matches("[data-choice-bar]") && bar.checkVisibility()) bar.children[i].click();
      else {
        if (!e.checkVisibility()) throw Error("unreachable role " + next);
        e.value = next;
        e.dispatchEvent(new (globalThis as any).Event("change", { bubbles: true }));
      }
    }, role);
    await rest(panel);
  }
  expect(await picker.inputValue()).toBe(role);
}

// In the unpressed sweep, Content (and any other earlier tab) can change
// input modality before Style. The Style picker/radio probes come AFTER back.
async function comparison(panel: Locator, role: string, rest: Rest) {
  const page = panel.page();
  await choose(panel, role, rest);
  const names = await panel.locator("[data-insp-tab-btn]").evaluateAll((els: any[]) =>
    els.filter(b => !b.hidden && b.checkVisibility()).map(b => b.dataset.inspTabBtn as string));
  const lists = new Set<string>();
  for (const name of names) {
    await tab(panel, name, rest);
    await panel.evaluate((el: any) => {
      el.proofInitiallyOpen = [...el.querySelectorAll('details[open] > summary,button[aria-expanded=true]:is([data-look-kind-toggle],[data-insp-fold],[data-fold],[data-design=fold])')];
    });
    await expand(panel, rest);
    if (name === "Style") return;
    if (!lists.has("radio")) {
      const radio = panel.locator("input[type=radio]:visible:enabled").first();
      if (await radio.count()) {
        await page.keyboard.press("Tab");
        await radio.focus();
        await rest(panel);
        await radio.evaluate((el: any) => el.blur());
        lists.add("radio");
      }
    }
    // A native popup has no DOM subtree. Read the control while the picker
    // is up, including its ordered options. Also exercise the custom lists.
    if (!lists.has(name)) {
      const list = panel.locator("select:visible:enabled:not([multiple]):not([size])").first();
      if (await list.count()) {
        const open = await list.evaluate((el: any) => {
          el.focus({ preventScroll: true });
          el.showPicker();
          return el.matches(":open");
        });
        try { await list.evaluate((e: any) => e.getBoundingClientRect().width); }
        finally {
          if (open) await page.keyboard.press("Escape");
          await list.evaluate((el: any) => el.blur());
        }
        lists.add(name);
      }
    }
    for (const selector of ["[data-insp-own] > button[aria-expanded=false]", "[data-choice-style-toggle]", "[data-m01-apply]"]) {
      const opener = panel.locator(selector + ":enabled:visible").first();
      if (lists.has(selector) || !(await opener.count())) continue;
      lists.add(selector);
      const button = await opener.elementHandle();
      await button!.evaluate((el: any) => el.click());
      await rest(panel);
      await button!.evaluate((el: any) => el.click());
      await rest(panel);
    }
    // Close inside-out so even initially open folds and nested summaries
    // are seen closed while their parent remains visible.
    for (let depth = 0; depth < 12; depth++) {
      const n = await panel.evaluate((el: any) => {
        const all = [...el.querySelectorAll('details[open] > summary,button[aria-expanded=true]:is([data-look-kind-toggle],[data-insp-fold],[data-fold],[data-design=fold])')].filter(b => b.checkVisibility());
        const leaves = all.filter(b => !all.some(child => child !== b && b.parentElement.contains(child) && child.parentElement !== b.parentElement));
        for (const b of leaves) b.click();
        return leaves.length;
      });
      if (!n) break;
      await rest(panel);
      if (depth === 11) throw Error("folds still closing");
    }
    await restore(panel);
    await panel.evaluate((el: any) => {
      for (const b of el.proofInitiallyOpen) {
        if (!b.isConnected) continue;
        if (b.matches("summary")) b.parentElement.open = true;
        else if (b.ariaExpanded === "false") b.click();
      }
    });
  }
  throw Error("Style missing");
}

// Installed before Studio. Node numbers distinguish a redraw from a surviving
// control with the same name. Never call focus() or blur() from the recorder.
function instrument() {
  const w = globalThis as any, doc = w.document;
  if (w !== w.top) return;
  const now = () => Math.round(w.performance.now() * 10) / 10;
  const ids = new Map<any, number>(), events: any[] = [], nodes: any[] = [];
  const watched = new Set<any>();
  const row = (e: any) => e?.closest?.("[data-look-key]")?.dataset.lookKey;
  const label = (e: any) => [e?.localName || (e === w ? "window" : "none"), row(e),
    e?.hasAttribute?.("data-look-desktop") ? "computer" : e?.getAttribute?.("aria-label") ||
    e?.dataset?.inspTabBtn || e?.id || e?.closest?.("[data-insp-control]")?.dataset.inspControl ||
    (e?.localName === "button" && e.textContent.trim().slice(0, 40))].filter(Boolean).join(" ");
  function id(e: any) {
    if (!e) return null;
    if (!ids.has(e)) {
      ids.set(e, nodes.length);
      nodes.push({ name: label(e), removedAt: null, hiddenAt: null });
    }
    return ids.get(e);
  }
  const hidden = (e: any) => !e.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true });
  function inspect(e: any, removed = false) {
    if (!e || e === doc.body || !e.checkVisibility) return;
    const n = nodes[id(e)!];
    if (removed || !e.isConnected) n.removedAt ??= now();
    if (e.isConnected && hidden(e)) n.hiddenAt ??= now();
    if (!e.isConnected) watched.delete(e);
  }
  new w.MutationObserver((records: any[]) => {
    if (!watched.size) return;
    const changed = new Set<any>(), removed = new Set<any>();
    for (const m of records) {
      if (m.type === "attributes") changed.add(m.target);
      else for (const n of m.removedNodes) removed.add(n);
    }
    for (const e of watched) {
      let moved = false, check = false;
      for (let p = e; p; p = p.parentNode) {
        if (removed.has(p)) moved = true;
        if (changed.has(p)) check = true;
      }
      if (moved || check || !e.isConnected) inspect(e, moved);
    }
  }).observe(doc, { subtree: true, childList: true, attributes: true,
    attributeFilter: ["hidden", "style", "class", "open", "inert", "data-frame-open", "data-here-open", "data-other-tab"] });
  const active = () => doc.activeElement;
  for (const type of ["focusin", "focusout", "blur"]) w.addEventListener(type, (event: any) => {
    const e = event.target;
    events.push({ at: now(), type, target: id(e), name: label(e), related: id(event.relatedTarget),
      active: id(active()), stack: new Error(type).stack });
    if (e !== doc.body && e.checkVisibility) watched.add(e);
    inspect(e);
  }, true);
  const samples: any[] = [], clicks: any[] = [];
  let panel: any, button: any, stage = "setup";
  const frames: Record<string, number[]> = {};
  function snap(point: string) {
    const e = active(), css = e && w.getComputedStyle(e);
    const pick = panel.querySelector('[data-look-key="size.max_width"] > select');
    const outline = (style: any) => style && [style.outlineStyle, style.outlineWidth, style.outlineColor].join(" ");
    if (e && e !== doc.body) watched.add(e);
    inspect(e);
    samples.push({ at: now(), point, stage, active: id(e), name: label(e), row: row(e),
      usable: !!e && e !== doc.body && e.isConnected && !hidden(e), focusVisible: e?.matches(":focus-visible"),
      outline: outline(css), widthSelect: id(pick), widthOutline: pick && outline(w.getComputedStyle(pick)),
      button: id(button), pressed: button?.ariaPressed, events: events.length });
  }
  doc.addEventListener("click", (event: any) => {
    const b = event.target.closest?.("[data-look-desktop],[data-timing-desktop]");
    if (b && b === button) {
      // keepFocus retries for eight frames. Time them without adding a wait.
      const times: number[] = frames[stage] = [];
      function paint() {
        times.push(now());
        if (times.length < 8) w.requestAnimationFrame(paint);
      }
      w.requestAnimationFrame(paint);
    }
    if (b) clicks.push({ at: now(), stage, target: id(b), key: row(b), trusted: event.isTrusted,
      oneControl: !!b.closest("[data-one-control]"), before: id(active()), pressed: b.ariaPressed });
  }, true);
  w.addEventListener("click", (event: any) => {
    const b = event.target.closest?.("[data-look-desktop],[data-timing-desktop]");
    if (!b || !panel) return;
    const hit = clicks.at(-1);
    if (hit?.target === id(b)) hit.after = id(active());
    if (event.isTrusted && b === button) snap(stage + " handler");
  });
  const later: Promise<void>[] = [];
  w.focusProbe = {
    begin(root: any, target: any, step: string) {
      panel = root; button = target; stage = step;
      snap(step + " before");
    },
    snap,
    read(step: string) {
      snap(step + " read");
      later.push(new Promise<void>(resolve => w.setTimeout(() => { snap(step + " +2s"); resolve(); }, 2000)));
      return panel.querySelector('[data-look-key="size.max_width"] button[data-look-desktop]')?.ariaPressed;
    },
    async finish() {
      await Promise.all(later);
      for (const e of watched) inspect(e);
      return { samples, clicks, events, nodes, frames };
    },
  };
}

// No locator.press(): it would silently focus the target first.
async function tabTo(target: Locator) {
  const page = target.page(), end = performance.now() + limit;
  await target.waitFor({ state: "visible" });
  const handle = await target.elementHandle();
  if (!handle) throw Error("missing Tab destination " + target);
  try {
    for (let i = 0; performance.now() < end && i < 400; i++) {
      if (await handle.evaluate((e: any) => e === e.ownerDocument.activeElement)) return;
      await page.keyboard.press("Tab");
    }
    throw Error("Tab did not reach " + target);
  } finally { await handle.dispose(); }
}

async function human(panel: Locator, role: string, mode: "keyboard" | "mouse", rest: Rest) {
  const page = panel.page();
  const activate = async (button: Locator) => {
    if (mode === "mouse") await button.click();
    else { await tabTo(button); await page.keyboard.press("Enter"); }
    await rest(panel);
  };
  await activate(panel.locator('[data-insp-tab-btn="Style"]'));
  const picker = panel.locator("select[data-here-role]");
  if (await picker.inputValue() !== role) {
    if (mode === "mouse") await picker.selectOption(role);
    else {
      await tabTo(picker);
      const delta = await picker.evaluate((e: any, role) => [...e.options].findIndex(o => o.value === role) - e.selectedIndex, role);
      await page.keyboard.press("Alt+ArrowDown");
      for (let i = 0; i < Math.abs(delta); i++) await page.keyboard.press(delta > 0 ? "ArrowDown" : "ArrowUp");
      await page.keyboard.press("Enter");
    }
    await rest(panel);
  }
  const fold = panel.locator('details[data-part-fold="Size"]:not([open]) > summary').first();
  if (await fold.isVisible()) await activate(fold);
}

const computer = '[data-insp-tab="Style"] [data-look-key="size.max_width"] button[data-look-desktop]';
async function measure(panel: Locator, mode: Mode, rest: Rest) {
  const page = panel.page(), target = panel.locator(computer);
  await target.waitFor({ state: "visible" });
  const original = await target.getAttribute("aria-pressed");
  for (const step of ["computer", "back"]) {
    if (mode === "keyboard") await tabTo(target);
    await panel.evaluate((el: any, { step, mode, computer }) => {
      const probe = (globalThis as any).focusProbe;
      probe.begin(el, el.querySelector(computer), step);
      if (mode !== "comparison") return;
      if (step === "computer") {
        const buttons = [...el.querySelectorAll('button:is([data-look-desktop],[data-timing-desktop]):enabled')]
          .filter(b => b.checkVisibility());
        el.proofDesktop = buttons.map(b => [b, b.ariaPressed]);
        for (const [b, original] of el.proofDesktop) if (b.isConnected && b.ariaPressed === original) b.click();
      } else {
        for (const [b, original] of el.proofDesktop) if (b.isConnected && b.ariaPressed !== original) b.click();
        el.proofDesktop = [];
      }
      probe.snap(step + " after");
    }, { step, mode, computer });
    if (mode !== "comparison") {
      if (mode === "mouse") await target.click();
      else await page.keyboard.press("Enter");
      await page.evaluate(step => (globalThis as any).focusProbe.snap(step + " after"), step);
    }
    await rest(panel);
    const pressed = await page.evaluate(step => (globalThis as any).focusProbe.read(step), step);
    expect(pressed).toBe(step === "back" ? original : String(original !== "true"));
    // No two-second pause in the original sweep. Its outward timer will
    // normally fire after back. Give human presses independent follow-ups.
    if (mode !== "comparison" && step === "computer") await page.waitForTimeout(2000);
  }
  return page.evaluate(() => (globalThis as any).focusProbe.finish());
}

async function lane(width: number, mode: Mode) {
  const { startEditor } = await import("./helpers/dyn-look-p05-editor");
  const editor = await startEditor(), { page } = editor;
  try {
    page.setDefaultTimeout(limit);
    page.setDefaultNavigationTimeout(limit);
    const rest = watch(page);
    await setup(editor);
    await page.addInitScript(instrument);
    const text = editor.part("part-text");
    for (const state of cases) {
      const { part, role, kind } = state;
      if (part === "part-text") editor.setPart(part, { ...text, props: { ...text.props, role: kind } });
      const meta = { ...state, width, mode, version: process.env.FOCUS_VERSION, pass: Number(process.env.FOCUS_PASS) };
      const name = [meta.version, meta.pass, part, kind, width, mode].join("-");
      try {
        await open(editor, part, width);
        const panel = page.locator(`[data-insp-entry="${part}"]:not([hidden])`).first();
        await panel.waitFor({ state: "visible" });
        await rest(panel);
        if (mode === "comparison") await comparison(panel, role, rest);
        else await human(panel, role, mode, rest);
        expect(await panel.locator("select[data-here-role]").inputValue()).toBe(role);
        const trace = await measure(panel, mode, rest);
        writeFileSync("focus/" + name + ".json", JSON.stringify({ ...meta, ...trace }, null, 2));
      } catch (error) {
        const trace = await page.evaluate(() => (globalThis as any).focusProbe?.finish()).catch(() => null);
        writeFileSync("focus/" + name + ".error.json", JSON.stringify({ ...meta, ...trace, error: String(error) }, null, 2));
        throw Error(name + " " + error, { cause: error });
      }
    }
    expect(editor.errors).toEqual([]);
  } finally { await editor.stop(); }
}

it.skipIf(!process.env.FOCUS_VERSION)("trace Style computer focus", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  const launch = chromium.launch.bind(chromium);
  vi.spyOn(chromium, "launch").mockImplementation(options => launch({ ...options, timeout: limit }));
  try {
    mkdirSync("focus", { recursive: true });
    await stableFixture();
    const modes: Mode[] = ["comparison", "mouse", "keyboard"];
    const results = await Promise.allSettled([1280, 390].flatMap(width => modes.map(mode => lane(width, mode))));
    const failures = results.flatMap(r => r.status === "rejected" ? [r.reason] : []);
    if (failures.length) throw new AggregateError(failures, failures.join("\n"));
  } finally { vi.useRealTimers(); vi.restoreAllMocks(); vi.unstubAllGlobals(); }
}, 90_000);
