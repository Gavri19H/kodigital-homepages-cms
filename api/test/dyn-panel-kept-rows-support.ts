import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Page } from "playwright";
import { expect } from "vitest";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { startEditor, type Editor, type Obj } from "./helpers/dyn-look-p05-editor";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { ready } from "./helpers/page-ready";
import { chooseElement, openParents } from "./helpers/part-style";
import { env, type SqliteDb } from "./helpers/x06-a2-sqlite";

export const title = "part-headline";
export const panel = (p: Page) => p.locator('[data-insp-entry^="part-"]:visible');
export const row = (p: Page, key: string) => panel(p).locator(`[data-look-key="${key}"]`).first();
export const picker = (p: Page) => panel(p).locator("select[data-here-role]");
const studio = "window.__LG_INSPECTOR__.studio";
export const draft = (p: Page) => p.evaluate<Obj>(studio + ".draftSection()");
export const api = "/api/admin/leadgen";

// setup-dyn-lanes installs page-ready and tracks requests in both contexts.
function prepare(p: Page, errors?: string[]) {
  p.setDefaultTimeout(20_000);
  p.on("dialog", d => d.accept().catch(() => {}));
  if (errors) p.on("pageerror", error => errors.push(error.message));
}

export async function start() {
  const e = await startEditor();
  prepare(e.page);
  // Use a placed spare screen, keeping the question id and the surrounding siblings.
  e.ids.sections["part-older"] = e.ids.sections["theme-fonts"]!;
  e.setPart("part-older", { type: "ValidationError", question_id: e.part("part-older").question_id, props: { text: "Try again" } });
  return e;
}

export async function rest(p: Page) {
  expect(await ready(p, { most: 20_000 }), "editor, frames, fonts and requests settled").toBe(true);
}

export async function settle(p: Page) {
  // A select with the focus still owns its pending plan. Leave it before waiting.
  await p.evaluate("document.activeElement?.blur()");
  await p.mouse.move(0, 0);
  await p.waitForFunction(`!${studio}.waiting().length && !document.querySelector(
    '[data-insp-entry^="part-"]:not([hidden]) [data-here-role]:disabled')`);
  await rest(p);
  expect(await p.evaluate(studio + ".waiting()")).toEqual([]);
}

export async function tab(p: Page, name: string) {
  const button = panel(p).locator(`[data-insp-tab-btn="${name}"]`);
  if (await button.getAttribute("aria-selected") !== "true") await button.click();
  await panel(p).locator(`[data-insp-tab="${name}"]`).waitFor();
}

export async function selectPart(p: Page, entry: string, qid: string) {
  const part = p.locator(`[data-outline-qid="${qid}"] [data-outline-row]`).first();
  await part.click();
  const view = p.locator(`[data-outline-view="${entry}"]`).first();
  if (await view.count()) {
    if (!await view.isVisible() && await part.getAttribute("aria-expanded") === "false")
      await part.locator("..").locator("[data-outline-toggle]").first().click();
    await view.click();
  }
  await p.locator(`[data-insp-entry="${entry}"]:visible`).waitFor();
}

function url(e: Editor, entry: string) {
  return `https://studio.test/admin/leadgen/sections/${e.ids.sections[entry]}/edit?quote_id=${e.ids.quote}`;
}

export async function open(e: Editor, entry: string, width: number, name = "Style") {
  const p = e.page;
  await p.setViewportSize({ width, height: 1000 });
  expect((await p.goto(url(e, entry)))?.status()).toBe(200);
  await rest(p);
  await selectPart(p, entry, e.part(entry).question_id);
  await settle(p);
  // The catalogue has a Style slot even when tidyTabs removes the empty tab.
  if (name === "Style" && ["part-older", "part-answers-table"].includes(entry) &&
      !await panel(p).locator('[data-insp-tab-btn="Style"]').isVisible()) name = "Content";
  await tab(p, name);
  await settle(p);
}

export async function history(p: Page, act: "undo" | "redo") {
  const button = p.locator(`[data-studio-topbar] [data-studio-act="${act}"]`).first();
  await openParents(button);
  await button.click();
  const menu = p.locator('[data-studio-module=preview] details[open] > summary[title="More actions"]');
  if (await menu.isVisible()) await menu.click();
}

export async function device(p: Page, name: string) {
  const button = p.locator(`[data-canvas-switch="${name}"]`).first();
  await button.click();
  await p.locator(`[data-canvas-switch="${name}"][aria-pressed=true]`).first().waitFor({ state: "attached" });
}

// A fresh document gets only navigation choices. No rows, options, marks or field
// values are copied. Address disclosures by their stable names, including nested ones.
async function navigation(p: Page) {
  return panel(p).evaluate((root: any) => {
    const active = root.querySelector('[data-insp-tab-btn][aria-selected=true]').dataset.inspTab;
    const body = root.querySelector('[data-insp-tab="' + active + '"]');
    return {
      entry: root.dataset.inspEntry as string, tab: active as string,
      role: root.querySelector("select[data-here-role]")?.value as string | undefined,
      device: root.ownerDocument.querySelector('[data-canvas-switch][aria-pressed=true]')?.dataset.canvasSwitch as string,
      folds: Array.from<any>(body.querySelectorAll("details")).map(d => ({
        name: d.dataset.partFold || d.dataset.inspGroup || d.querySelector("summary")?.textContent,
        open: !!d.open,
      })),
      wide: Array.from<any>(body.querySelectorAll('[data-look-key]:has([data-look-desktop][aria-pressed=true])'))
        .map(r => String(r.dataset.lookKey)),
    };
  });
}

// A flat preorder with child boundaries gives a short, local failure even on a
// panel with several thousand elements. Compare coordinates relative to the
// panel, never the scroll position that happened to bring a button into view.
function drawing(root: any) {
  const doc = root.ownerDocument, win = doc.defaultView, base = root.getBoundingClientRect();
  const lines: string[] = [];
  const properties = ("display visibility opacity color background-color background-image background-size " +
    "border-top border-left border-right border-bottom border-radius box-shadow outline padding margin gap " +
    "font-family font-size font-weight font-style line-height letter-spacing white-space text-align text-transform " +
    "text-decoration overflow text-overflow vertical-align transform appearance accent-color fill stroke stroke-width " +
    "pointer-events cursor filter object-fit").split(" ");
  const css = (s: any) => properties.map(k => s.getPropertyValue(k)).join("|");
  function visit(el: any, depth: number) {
    if (el.nodeType === 3) {
      if (el.data.trim()) lines.push(JSON.stringify([depth, el.data]));
      return;
    }
    if (el.nodeType !== 1) return;
    const s = win.getComputedStyle(el);
    if (s.display === "none" || el.matches("script,style,template")) return;
    const b = el.getBoundingClientRect();
    const attrs: Obj = {};
    for (const a of Array.from<any>(el.attributes)) {
      if (/^(for|aria-(controls|labelledby|describedby|owns|errormessage|activedescendant))$/.test(a.name)) {
        attrs[a.name] = a.value.split(/\s+/).map((id: string) => {
          const target = doc.getElementById(id);
          return target ? [target.tagName, target.getAttribute("aria-label"), target.textContent.trim()] : null;
        });
      } else if (/^(aria-.*|role|title|alt|placeholder|label|type|min|max|maxlength|minlength|step|pattern|readonly|required|multiple|disabled|open|inert|tabindex|autocomplete|inputmode|contenteditable|accesskey|lang|dir|href|src|d|viewBox|data-(here-dot|look-reset|look-key|look-editing|look-preset|insp-control))$/.test(a.name)) {
        attrs[a.name] = a.value;
      }
    }
    const pseudo = ["::before", "::after", "::marker", "::placeholder"].map(k => {
      if (k === "::marker" && s.display !== "list-item" || k === "::placeholder" && !el.placeholder) return;
      const style = win.getComputedStyle(el, k);
      if (k === "::before" || k === "::after") {
        if (style.content === "none" || style.content === "normal") return;
      }
      return [style.content, css(style), style.width, style.height];
    });
    const control = el.matches("input,select,textarea,option,button") ?
      [el.value, el.checked, el.indeterminate, el.selected, el.selectedIndex, el.matches(":disabled"), el.readOnly, el.validity?.valid] : null;
    lines.push(JSON.stringify([depth, el.localName, Object.entries(attrs).sort(), control,
      el.getClientRects().length ? [b.x - base.x, b.y - base.y, b.width, b.height].map(v => Math.round(v * 64) / 64) : null,
      css(s), pseudo]));
    for (const child of el.childNodes) {
      if (el.tagName === "DETAILS" && !el.open && child.tagName !== "SUMMARY") continue;
      visit(child, depth + 1);
    }
  }
  visit(root, 0);
  return lines;
}

export async function send(e: Editor, method: string, path: string, body?: unknown): Promise<Obj> {
  const res = await e.call(method, path, body);
  expect(res.status, path + " " + res.text.slice(0, 300)).toBeLessThan(300);
  return JSON.parse(res.text);
}

// Save a fork, never the exercise page. A Save there would replace precisely
// the rows being tested, lose Undo and give both sides a fresh set of listeners.
export async function reference(e: Editor, section: string, themes = [e.ids.theme]) {
  const { backup, DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(join(tmpdir(), "panel-"));
  const file = join(dir, "copy.sqlite");
  const p = e.page, location = p.url(), state = await draft(p);
  const nav = await navigation(p);
  const errors: string[] = [];
  const other = await p.context().browser()!.newPage({
    viewport: p.viewportSize()!, storageState: await p.context().storageState(),
  });
  let db: DatabaseSync | undefined;
  try {
    await backup(e.db as unknown as DatabaseSync, file);
    db = new DatabaseSync(file);
    const { kv, store } = makeKvStub();
    kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(k => k.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
    const items: Obj = {};
    for (const id of themes) items[id] = (await send(e, "GET", "/themes/" + id)).item;
    store.set(LEADGEN_THEMES_KV_KEY, JSON.stringify(items));
    const bindings = { ...env(db as unknown as SqliteDb), CACHE: kv };
    async function request(path: string, init: RequestInit) {
      const tasks: Promise<unknown>[] = [];
      const reply = await admin.request(path, init, bindings, {
        waitUntil(task: Promise<unknown>) { tasks.push(task); }, passThroughOnException() {}, props: {},
        exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } },
      } as never);
      await Promise.all(tasks);
      return reply;
    }
    // Pop-up rules and shared theme controls belong to separate records.
    // Apply their draft paths to the fork too. An unrecognised owner is a
    // fixture error, never a comparison against a different saved state.
    const edits = await p.evaluate<Obj[]>("window.__LG_INSPECTOR__.collectOwners()");
    for (const { owner, record, paths } of edits) {
      if (owner === "section") continue;
      const popup = owner === "quote-area:popups";
      if (!popup && owner !== "theme") throw Error("Unsupported panel owner " + owner + " " + paths);
      const payload: Obj = popup ? { rules: record.rules } : {};
      if (!popup) for (const path of paths) {
        const [group, name] = path.split(".");
        if (group !== "dyn" || !name) throw Error("Unsupported theme path " + path);
        (payload.dyn ??= {})[name] = record.dyn[name];
      }
      const dest = api + (popup ? "/dyn/l7/settings?quote=" + e.ids.quote : "/themes/" + e.ids.theme);
      const result = await request(dest, { method: popup ? "PUT" : "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload) });
      expect(result.ok, (await result.text()).slice(0, 400)).toBe(true);
    }
    const body = { content_json: state.content, headline_text: state.headline_text, subheadline_text: state.subheadline_text,
      dyn: state.dyn, design_overrides: state.design_overrides, continue_timing: state.continue_timing };
    const saved = await request(api + "/sections/" + e.ids.sections[section], {
      method: "PATCH", headers: { "Content-Type": "application/json", "X-Lg-Look-Read-Back": "1" }, body: JSON.stringify(body),
    });
    expect(saved.status, (await saved.text()).slice(0, 400)).toBe(200);
    prepare(other, errors);
    await other.route("**/*", async route => {
      const req = route.request(), u = new URL(req.url());
      if (u.pathname.startsWith("/media/")) return route.fulfill({ contentType: "image/svg+xml",
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#ccc"/></svg>' });
      if (u.origin !== new URL(location).origin || !u.pathname.includes("/admin/leadgen/")) return route.abort();
      const reply = await request(u.pathname + u.search, { headers: req.headers(), method: req.method(), body: req.postData() ?? undefined });
      await route.fulfill({ status: reply.status, headers: Object.fromEntries(reply.headers), body: Buffer.from(await reply.arrayBuffer()) });
    });
    expect((await other.goto(location))?.status()).toBe(200);
    await rest(other);
    // History may leave a nested view on its parent question.
    const qid = await p.evaluate<string | undefined>(studio + ".selected()?.question_id");
    const component = nav.entry === section || qid === state.content.components[1].question_id ? 1 : 0;
    await selectPart(other, nav.entry, state.content.components[component].question_id);
    await settle(other);
    await tab(other, nav.tab);
    await settle(other);
    if (nav.device && nav.device !== (await navigation(other)).device) await device(other, nav.device);
    if (nav.role && nav.role !== (await navigation(other)).role) {
      await tab(other, "Style");
      await chooseElement(panel(other), nav.role);
      await settle(other);
      await tab(other, nav.tab);
    }
    const active = panel(other).locator(`[data-insp-tab="${nav.tab}"]`);
    for (const key of nav.wide) {
      const toggle = active.locator(`[data-look-key="${key}"] [data-look-desktop]`).first();
      await openParents(toggle);
      await toggle.click();
    }
    // These are view settings. Reproduce even the state of nested closed folds.
    await active.evaluate((body: any, folds) => {
      const available = folds.slice();
      for (const d of body.querySelectorAll("details")) {
        const name = d.dataset.partFold || d.dataset.inspGroup || d.querySelector("summary")?.textContent;
        const i = available.findIndex(f => f.name === name);
        if (i >= 0 && d.open !== available.splice(i, 1)[0]!.open) d.querySelector("summary").click();
      }
    }, nav.folds);
    await settle(other);
    expect(errors).toEqual([]);
    const [live, fresh] = await Promise.all([panel(p).evaluate(drawing), panel(other).evaluate(drawing)]);
    expect(fresh.length).toBeGreaterThan(5);
    const at = fresh.findIndex((v, i) => v !== live[i]);
    const diff = at < 0 ? Math.min(fresh.length, live.length) : at;
    return { actual: live[diff], expected: fresh[diff], at: diff, nav };
  } finally {
    await other.close();
    db?.close();
    rmSync(dir, { recursive: true, force: true });
    await p.bringToFront();
  }
}
