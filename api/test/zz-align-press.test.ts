// From api/, ALIGN_SRC=check exercises the fixture, rendered probes and preview without a browser.
import { Script } from "node:vm";
import type { Page } from "playwright";
import { expect, it, vi } from "vitest";
import type { Editor } from "./helpers/dyn-look-p05-editor";

const card = "part-card";
const source = process.env.ALIGN_SRC;
const log = (kind: string, data: unknown) => process.stdout.write(kind + " " + source + " " + JSON.stringify(data) + "\n");

async function check() {
  const { default: admin } = await import("../src/admin/router");
  const { createDb, env } = await import("./helpers/x06-a2-sqlite");
  const { makeKvStub } = await import("./helpers/leadgen-analytics-harness");
  const { fixture } = await import("./helpers/dyn-look-p05-editor");
  const { loadFixture } = await import("./helpers/dyn-look-p05-fixture-load");
  const { markOlderEngine } = await import("./helpers/dyn-look-engine-marker");
  const db = createDb(), bindings = { ...env(db), CACHE: makeKvStub().kv };
  Object.assign(bindings.MEDIA, { get: async () => null });
  try {
    const call: Editor["call"] = async (method, path, body) => {
      const res = await admin.request("/api/admin/leadgen" + path,
        { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }, bindings);
      return { status: res.status, text: await res.text() };
    };
    const ids = await loadFixture(call, fixture(), id => markOlderEngine(db, id));

    const res = await admin.request("/admin/leadgen/sections/" + ids.sections[card] + "/edit?quote_id=" + ids.quote, {}, bindings);
    expect(res.status).toBe(200);
    const html = await res.text();
    const traced = instrument(html);
    for (const script of traced.matchAll(/<script(?: [^>]*)?>([\s\S]*?)<\/script>/gi)) {
      if (script[1]!.includes("window.__align.")) new Script(script[1]!);
    }
    new Script("(" + install.toString() + ")");
    for (const [entry, role] of [[card, "info_card"], ["part-reviews", "review_card"]] as const) {
      const draft = JSON.parse((await call("GET", "/sections/" + ids.sections[entry])).text).content_json;
      const node = draft.components[1];
      const response = await call("POST", "/looks/plan", { scope: "part", targetId: ids.sections[entry], funnelId: ids.funnel, role,
        part: { partType: node.type, partIndex: 0, questionId: node.question_id }, draft });
      expect(response.status).toBe(200);
      const data = JSON.parse(response.text);
      const key = entry === card ? "place.align" : "box.fill.colour";
      if (entry === card) {
        expect(node.layout.align).toBe("end");
        expect(data.values[key]).toBeUndefined();
        for (const align of ["end", "start", "center"]) {
          const copy = structuredClone(draft);
          copy.components[1].layout.align = align;
          const preview = await call("POST", "/sections/preview", {
            content_json: JSON.stringify(copy), viewport: "mobile", sim: { state: "selected", answers: {} },
            look_read_back: true, picture_editor: true, section_public_id: ids.sections[card],
          });
          const content = JSON.parse(preview.text);
          const markup = content.preview?.html ?? content.preview?.desktop ?? "";
          const pos = markup.indexOf(node.question_id);
          expect(preview.status).toBe(200);
          expect(pos).toBeGreaterThan(0);
          const margins = "margin-left:" + (align === "start" ? "0" : "auto") + ";margin-right:" + (align === "end" ? "0" : "auto");
          expect(markup.slice(markup.lastIndexOf('class="lg-el"', pos), pos)).toContain(margins);
          log("PREVIEW", { align, margins });
        }
      } else expect(data.values[key]).toBe("#00000000");
      log("FIXTURE", { entry, role, layout: node.layout, key, value: data.values[key], grey: data.grey[key], source: data.sources[key],
        field: data.model.tabs.flatMap((t: any) => t.keys).find((k: any) => k.key === key) });
    }
  } finally { db.close(); }
}

// Observe the actual stale-answer branches in the in-memory editor document.
// A newer request alone does not prove a reply was discarded. A role read can
// also be repeated with a newer draft but the very same generation and load.
function instrument(html: string) {
  function insert(pattern: RegExp, change: (s: string) => string) {
    if (!pattern.test(html)) throw Error("Missing editor trace point " + pattern);
    html = html.replace(pattern, change);
  }
  insert(/data = await plan\(qid, partType, funnelId, role\);/, s =>
    'var readTrace = window.__align.tag("role", [turn,mine]); ' + s);
  insert(/\} while \(turn === generation && mine === loads && lookNow\(\) !== asked\);\s*if \(turn !== generation \|\| mine !== loads\) return;/,
    s => s.replace("lookNow() !== asked", 'window.__align.retry(readTrace, lookNow() !== asked)')
      .replace("return;", '{ window.__align.drop(readTrace,[generation,loads],"stale role"); return; }') +
        ' window.__align.accept(readTrace);');
  insert(/reply = await plan\(h\.qid,/, s =>
    'var editTrace = window.__align.tag("edit", generation); ' + s);
  insert(/if \(!now \|\| id\(now\) !== id\(h\) \|\| JSON.stringify\(node\(\)\) !== seen\) continue;/, s =>
    s.replace("continue;", '{ window.__align.drop(editTrace,generation,"draft changed",now?.edits); continue; }') +
      ' window.__align.accept(editTrace);');
  insert(/var renderingRev = [^;]+;/, s => s + ' var paintTrace = window.__align.tag("canvas",renderingRev);');
  insert(/!acceptCanvasPaint\(renderingRev\)\) \{ return; \}/, s =>
    s.replace("return;", 'window.__align.drop(paintTrace,canvasModelRev,"stale canvas"); return;') +
      ' window.__align.accept(paintTrace);');
  insert(/return read\('\/sections\/preview', body\).then\(function \(reply\) \{\s*if \(version !== renderVersion\) return;/, s =>
    'var visitorTrace = window.__align.tag("visitor",version); ' +
      s.replace("return;", '{ window.__align.drop(visitorTrace,renderVersion,"stale preview"); return; }') +
      ' window.__align.accept(visitorTrace);');
  return html;
}

const panel = '[data-insp-entry="part-card"]:not([hidden])';
const row = '[data-look-key="place.align"]';
const field = 'select[data-look-control]';
type Data = Record<string, any>;

// All times use one performance.now() clock per document. No clock freezing,
// artificial latency, synthetic changes or writes to the field.
function install(input: { panel: string; row: string; field: string; qid: string }) {
  const w = globalThis as any, doc = w.document;
  if (w !== w.top) return;
  const now = () => Math.round(w.performance.now());
  const requests: Data[] = [], presses: Data[] = [];
  let current: Data | undefined, tag: Data | undefined, changed = now(), painted = 0;
  const key = "place.align";
  const part = (content: any) => content?.components?.find((n: any) => n.question_id === input.qid);
  const alignment = (node: any) => ({ layout: node?.layout?.align ?? null, look: node?.look?.info_card?.[key] ?? null });
  const draft = () => {
    const studio = w.__LG_INSPECTOR__.studio;
    const node = part(studio.draftSection().content);
    const waiting = studio.waiting().filter((h: any) => h.qid === input.qid && h.role === "info_card").map((h: any) => h.edits);
    return { ...alignment(node), found: !!node, waiting };
  };
  const fetch = w.fetch;
  w.fetch = (url: any, init: any) => {
    const req: Data = { number: requests.length + 1, press: current?.number ?? 0, askedAt: now(),
      answeredAt: null, method: init?.method ?? "GET", path: new w.URL(url.url ?? url, w.location.href).pathname,
      dropped: null, droppedBy: null, ...tag };
    tag = undefined;
    requests.push(req);
    changed = now();
    if (typeof init?.body === "string" && init.body.startsWith("{")) {
      const body = JSON.parse(init.body);
      const data = body.draft ?? body.content_json;
      if (data) req.draft = alignment(part(typeof data === "string" ? JSON.parse(data) : data));
      if (body.role) req.role = body.role;
      if (body.changes) req.changes = body.changes;
    }
    const result = fetch(url, init);
    result.then((r: any) => { req.status = r.status; req.answeredAt = changed = now(); },
      (e: any) => { req.error = String(e); req.failedAt = changed = now(); });
    return result;
  };
  const root = () => doc.querySelector(input.panel);
  const visible = (el: any) => !!el?.getClientRects().length && el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true });
  const read = () => {
    const p = root(), r = p?.querySelector(input.row), list = r?.querySelector(input.field);
    const bar = list?.nextElementSibling;
    const joined = bar?.matches("[data-choice-bar]") && visible(bar);
    const pressed = p?.querySelector('[data-insp-control="part-card/style/more-placement/alignment"] [aria-pressed=true]')?.dataset.inspOption;
    const original = ({ Left: "start", Centre: "center", Right: "end" } as Data)[pressed] ?? null;
    const dot = !!r?.querySelector("[data-here-dot]");
    const shown = joined ? [...bar.children].findIndex(b => b.getAttribute("aria-pressed") === "true") : list?.selectedIndex;
    const value = list?.options[shown]?.value ?? null;
    const canvas = doc.getElementById("lg-studio-canvas-frame");
    const box = canvas?.contentDocument?.querySelector('.lg-card-panel[data-question-id="' + input.qid + '"]');
    const slot = box?.closest(".lg-el");
    const left = slot?.style.marginLeft, right = slot?.style.marginRight;
    const placement = !left || !right ? null : left !== "auto" ? "start" : right !== "auto" ? "end" : "center";
    const css = box && box.ownerDocument.defaultView.getComputedStyle(box);
    const inside = css?.alignItems?.replace(/^flex-/, "") ?? null;
    return { list: list?.value ?? null, label: list?.selectedOptions[0]?.label, joined: !!joined,
      row: visible(r) && (joined || visible(list)) && p.querySelector("[data-here-role]")?.value === "info_card" &&
        p.querySelector('[data-insp-tab="Style"]:not([hidden])') ? value : null, original, dot,
      preview: { placement, inside, left, right, painted, visible: visible(canvas) && visible(box),
        x: box ? Math.round(box.getBoundingClientRect().x) : null },
      loading: !!p?.querySelector("[data-here-role]:disabled") || /^Loading/.test(p?.querySelector("[data-look-status]")?.textContent),
      alert: p?.querySelector("[data-look-status][role=alert]")?.textContent || null };
  };
  function sample() {
    const p = current;
    if (!p) return;
    const view = read(), elapsed = now() - p.at;
    const wanted = p.chosen || p.beforeView.original;
    if (view.list === p.chosen) p.listMs ??= elapsed;
    if (view.row === wanted && (p.chosen && view.dot || !view.dot && view.original === wanted)) p.rowMs ??= elapsed;
    const preview = view.preview;
    if (preview.visible && painted > p.beforeView.preview.painted && (!view.dot || !!p.chosen) &&
        (view.dot ? preview.inside : preview.placement) === wanted) p.previewMs ??= elapsed;
    p.view = view;
  }
  for (const event of ["input", "change"]) doc.addEventListener(event, (e: any) => {
    if (!current || !e.target.matches(input.field) || !e.target.closest(input.row)) return;
    if (event === "change") current.changeAt = now();
    current.events.push({ event, trusted: e.isTrusted, value: e.target.value, ms: now() - current.at });
    sample();
  }, true);
  w.__align = {
    requests, presses, read, draft,
    tag(kind: string, generation: unknown) {
      tag = { kind, generation };
      return requests.length;
    },
    drop(i: number, by: unknown, reason: string, replacement?: unknown) {
      Object.assign(requests[i]!, { dropped: true, droppedBy: by, reason, replacement, decidedAt: changed = now() });
    },
    retry(i: number, again: boolean) {
      if (again) this.drop(i, requests[i]!.generation, "draft changed, re-read");
      return again;
    },
    accept(i: number) {
      const req = requests[i]!;
      req.dropped = false;
      req.decidedAt = changed = now();
      if (req.kind === "canvas") painted = req.number;
    },
    observe() {
      new w.MutationObserver(() => { changed = now(); }).observe(root(), {
        attributes: true, childList: true, characterData: true, subtree: true,
      });
      const frame = () => { sample(); w.requestAnimationFrame(frame); };
      w.requestAnimationFrame(frame);
    },
    quiet() {
      return now() - changed > 700 && !requests.some(r => r.answeredAt === null && !r.error) &&
        !read().loading && !root()?.getAnimations({ subtree: true }).some((a: any) =>
          a.playState === "running" && Number.isFinite(a.effect?.getComputedTiming().endTime));
    },
    begin(round: string, chosen: string) {
      const beforeView = read();
      current = { number: presses.length + 1, round, before: beforeView.list, beforeView, chosen,
        at: changed = now(), listMs: null, rowMs: null, previewMs: null, events: [] };
      presses.push(current);
      return beforeView;
    },
    finish(error?: string) {
      sample();
      if (current) { current.draft = draft(); current.error = error; current.elapsed = now() - current.at; }
      current = undefined;
    },
  };
}

it.skipIf(!source)("card alignment", async () => {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  try {
    if (source === "check") return await check();
    const failures: string[] = [];
    for (const width of [390, 1280]) {
      try { await measure(width); }
      catch (e) { failures.push(width + " " + String(e)); }
    }
    if (failures.length) throw Error(failures.join("\n"));
  } finally { vi.unstubAllGlobals(); }
}, 600_000);

async function quiet(page: Page, timeout = 8000) {
  await page.waitForFunction(() => (globalThis as any).__align.quiet(), undefined, { timeout });
}

async function open(editor: Editor, width: number) {
  const { page } = editor;
  await editor.open(card, width);
  const root = page.locator(panel).first();
  await root.waitFor({ state: "visible" });
  await page.evaluate(() => (globalThis as any).__align.observe());
  await quiet(page, 20_000);
  // As in the comparison, open Style and expand the disclosures before measuring.
  await root.evaluate((el: any) => {
    const tab = el.querySelector('[data-insp-tab-btn="Style"]');
    if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
  });
  await quiet(page, 20_000);
  await root.locator('[data-insp-tab="Style"]:not([hidden])').first().waitFor({ state: "attached" });
  for (let i = 0; i < 8; i++) {
    const count = await root.evaluate((el: any) => {
      const buttons = [...el.querySelectorAll('details:not([open]) > summary,button[aria-expanded=false]:is([data-look-kind-toggle],[data-insp-fold],[data-fold],[data-design=fold])')]
        .filter(b => b.checkVisibility());
      for (const b of buttons) b.click();
      return buttons.length;
    });
    if (!count) break;
    await quiet(page);
  }
  const role = await root.locator("select[data-here-role]").first().evaluateAll((els: any[]) => els[0]?.value ?? null);
  const list = root.locator(row).locator(field);
  const state = await page.evaluate(() => (globalThis as any).__align.read());
  if (role !== "info_card" || await list.count() !== 1 || state.row === null) {
    log("NO SUCH CONTROL", { width, card, tab: "Style", role, state, errors: editor.errors });
    if (source !== "a79bca325" || state.alert || editor.errors.length) throw Error("Could not open info_card Alignment");
    return;
  }
  const options: { value: string; label: string; index: number }[] = await list.evaluate((el: any) =>
    [...el.options].filter(o => !o.hidden && !o.disabled).map(o => ({ value: o.value, label: o.label, index: o.index })));
  log("OPEN", { width, card, role, state, options, draft: await page.evaluate(() => (globalThis as any).__align.draft()) });
  return { list, options, initial: state.list as string };
}

type Control = NonNullable<Awaited<ReturnType<typeof open>>>;
const reason = (e: unknown) => String(e).split("\n").slice(0, 2).join(" ").slice(0, 280);

async function press(page: Page, control: Control, round: string, chosen: string, settle: boolean) {
  const { list, options } = control;
  const target = options.find(o => o.value === chosen)!;
  const before = await page.evaluate(([name, value]) => (globalThis as any).__align.begin(name, value), [round, chosen]);
  let error: string | undefined;
  try {
    if (before.joined) {
      // At some widths the editor presents the select as a row of buttons.
      const button = page.locator(panel).first().locator(row + " " + field + " + [data-choice-bar] button").nth(target.index);
      if (Number(round) % 2 === 0) await button.press("Enter", { timeout: 1800 });
      else await button.click({ timeout: 1800 });
    } else {
      // Focus by mouse. Close the native popup and commit ONE choice on the
      // focused list. Stepping through intermediate options would edit them.
      await list.click({ timeout: 1800 });
      await page.keyboard.press("Escape");
      if (!await list.evaluate((el: any) => el.ownerDocument.activeElement === el, undefined, { timeout: 1500 }))
        throw Error("select lost focus");
      const from = options.find(o => o.value === before.list)?.index;
      const key = target === options[0] ? "Home" : target === options.at(-1) ? "End"
        : from === target.index - 1 ? "ArrowDown" : from === target.index + 1 ? "ArrowUp" : target.label[0]!.toLowerCase();
      await page.keyboard.press(key);
    }
    // Role reads and pending edits explicitly wait for blur in idlePanel().
    for (let i = 0; i < 6 && await page.evaluate(() =>
      (globalThis as any).document.activeElement?.matches("select,input,textarea,[contenteditable]")); i++)
      await page.keyboard.press("Tab");
    if (settle) await quiet(page);
  } catch (e) { error = reason(e); }
  await page.evaluate(message => (globalThis as any).__align.finish(message), error);
}

function verdict(p: Data) {
  const { view, draft, chosen } = p;
  const wanted = chosen || p.beforeView.original;
  const effective = draft.look ?? draft.layout ?? "center";
  const pending = draft.waiting.some((e: Data) => Object.hasOwn(e, "place.align") && e["place.align"] === (chosen || null));
  if (p.error) return p.error;
  if (p.before === chosen) return "already selected, no transition";
  if (!p.events.some((e: Data) => e.event === "change" && e.value === chosen)) return "no matching change";
  if (view.alert) return view.alert;
  if (!draft.found) return "card missing in draft";
  if (p.round === "quick" && !p.last && pending) return "";
  if (draft.waiting.length || effective !== wanted || (!chosen && draft.look != null)) return "draft mismatch or still pending";
  if (p.listMs == null || p.rowMs == null || view.row !== wanted || view.list !== wanted) return "list or row did not retain choice";
  if (p.round === "quick" && !p.last) return "";
  const preview = draft.look ? view.preview.inside : view.preview.placement;
  if (preview !== wanted || !view.preview.visible) return "preview missing, hidden or disagrees";
  if (p.previewMs == null && (draft.look ? p.beforeView.preview.inside : p.beforeView.preview.placement) !== wanted)
    return "no matching new preview paint";
  return "";
}

async function measure(width: number) {
  const { default: admin } = await import("../src/admin/router");
  const { startEditor } = await import("./helpers/dyn-look-p05-editor");
  const editor = await startEditor();
  const { page } = editor;
  const request = admin.request.bind(admin);
  const spy = vi.spyOn(admin, "request").mockImplementation(async (...args) => {
    const res = await request(...args);
    if (!String(args[0]).startsWith("/admin/leadgen/sections/") || !res.headers.get("content-type")?.includes("text/html")) return res;
    return new Response(instrument(await res.text()), { status: res.status, headers: res.headers });
  });
  try {
    await page.addInitScript(install, { panel, row, field, qid: editor.part(card).question_id });
    page.on("dialog", d => d.accept().catch(() => {}));
    await page.emulateMedia({ reducedMotion: "reduce" });
    const control = await open(editor, width);
    if (!control) return;
    const { initial, options } = control;
    // Clear the element override after Stretch so Left/Centre/Right exercise
    // the placement buttons again on the next round.
    const values = options.map(o => o.value).filter(v => v !== initial && v !== "");
    if (!values.length) throw Error("No alternative alignment");
    const saveValue = values[0]!;
    if (initial && options.some(o => !o.value)) values.push("");
    values.push(initial);
    let logged = 0;
    for (const round of ["1", "2", "3", "4", "5", "quick", "save"]) {
      const sequence = round === "save" ? [saveValue] : values;
      for (const [i, value] of sequence.entries())
        await press(page, control, round, value, round !== "quick" || i === sequence.length - 1);
      const { presses, requests } = await page.evaluate(() => {
        const t = (globalThis as any).__align;
        return { presses: t.presses, requests: t.requests };
      });
      for (const p of presses.slice(logged)) {
        p.last = p.number === presses.length;
        const why = verdict(p);
        const calls = requests.filter((r: Data) => r.press === p.number);
        log(why ? "NOT TAKEN" : "TAKEN", { width, ...p, requests: calls,
          why: why || (p.round === "quick" && !p.last ? "registered before next press, preview may coalesce"
            : p.view.dot ? "element look" : "placement via layout.align") });
      }
      logged = presses.length;
    }
    // Include any late decisions that crossed a press deadline, keyed by request number.
    const beforeSave = await page.evaluate(() => {
      const t = (globalThis as any).__align;
      return { draft: t.draft(), requests: t.requests.filter((r: any) => r.press) };
    });
    for (const request of beforeSave.requests) log("REQUEST", { width, ...request });
    let error: string | undefined;
    try {
      if (await page.locator("#lg-section-save").isDisabled()) error = "Save disabled";
      else await editor.save();
    } catch (e) { error = reason(e); }
    const stored = editor.part(card);
    const saved = { layout: stored.layout?.align ?? null, look: stored.look?.info_card?.["place.align"] ?? null };
    // editor.open navigates to the edit URL again and resolves the card from SQLite.
    const reopened = await open(editor, width);
    const reloaded = await page.evaluate(() => (globalThis as any).__align.draft());
    const kept = !error && reopened?.initial === saveValue && (saved.look ?? saved.layout) === saveValue &&
      (reloaded.look ?? reloaded.layout) === saveValue;
    log(kept ? "SAVE KEPT" : "SAVE NOT KEPT", { width, chosen: saveValue, beforeSave: beforeSave.draft, saved, reloaded, list: reopened?.initial, error,
      writes: editor.writes.filter(r => r.method === "PATCH").map(r => r.path), errors: editor.errors });
  } finally {
    spy.mockRestore();
    await editor.stop();
  }
}
