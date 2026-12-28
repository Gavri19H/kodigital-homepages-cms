import { it } from "vitest";
import {
  N, frames, openEditor, quiet, readLine, readRow, reload, vis, world,
  type Choice, type Ed, type Obj, type One, type World,
} from "./helpers/dyn-t226-page";
import { saveSection } from "./helpers/dyn-look-section-save";
import { stores } from "./helpers/t41-stage";

async function openTiming(p: Ed, q: string, actions: string[]) {
  const layer = p.locator(`[data-outline-qid="${q}"] [data-outline-row]`).first();
  if (!await layer.isVisible()) {
    actions.push("click Layers");
    await p.locator('[data-rail-tab="layers"]:visible').first().click();
  }
  actions.push("click part " + q, "click Animation");
  await layer.click();
  await vis(p, '[data-insp-tab-btn="Animation"]').first().click();
  const link = vis(p, "[data-part-timing]").first();
  await link.waitFor();
  await frames(p);
  const line = await readLine(p);
  actions.push("click " + line.texts.join(" "));
  await link.click();
  await vis(p, "[data-part-start] [data-timing-wait] input").first().waitFor();
  await waitForRow(p);
  await frames(p);
  return line;
}

async function waitForRow(p: Ed, choice?: Choice, value?: string) {
  const end = Date.now() + 15_000;
  for (;;) {
    const row = await readRow(p);
    if (row.kind !== "none" && !row.busy && (!choice || row.picked === choice) &&
        (value === undefined || row.value === value)) return row;
    if (Date.now() >= end) throw Error("Timing row did not settle " + N(row));
    await p.waitForTimeout(100);
  }
}

async function pick(p: Ed, choice: Choice, keys: boolean, actions: string[]) {
  const r = await readRow(p);
  if (r.kind === "list") {
    const list = vis(p, "select[data-timing-starts]").first();
    // The list opens outside the page, on a Mac even for the arrow keys: choose as the browser reports a choice.
    if (r.names.indexOf(choice) < 0) throw Error("missing " + choice + " in " + N(r));
    await list.focus();
    actions.push("choose " + choice + " in the Starts list");
    await list.selectOption({ label: choice });
  } else {
    const button = vis(p, "[data-part-start] button,[data-part-start] [role=radio]").filter({ hasText: choice }).first();
    actions.push((keys ? "Space on " : "click Starts ") + choice);
    if (keys) await button.press("Space");
    else await button.click();
  }
  return waitForRow(p, choice);
}

// changes() compares the resolved path against the original key, sometimes
// against an in-flight snapshot. Observe those exact operands at the read.
function instrument(html: string) {
  function once(anchor: string, replacement: string) {
    const count = html.split(anchor).length - 1;
    if (count !== 1) throw Error(`probe372 expected one occurrence, got ${count}: ${anchor}`);
    html = html.replace(anchor, () => replacement);
  }
  const accept = "if (JSON.stringify(current) === JSON.stringify(node)) {";
  once(accept, `window.__probe.owners.push({id:node.question_id,current:JSON.stringify(current),node:JSON.stringify(node)});
          ${accept}`);
  const signature = "function changedPaths(owner, record, effective, writes) {";
  once(signature, signature.replace("writes)", "writes, observe)"));
  const compare = "if (path !== undefined && JSON.stringify(readPath(effective, path)) !== JSON.stringify(readPath(baseline.snapshot, initial))) {";
  once(compare, `if (observe && path !== undefined) observe.push({
        owner:owner.name,id:record.question_id,path:path,initial:initial,
        effective:JSON.stringify(readPath(effective, path)) ?? 'undefined',
        snapshot:JSON.stringify(readPath(baseline.snapshot, initial)) ?? 'undefined'
      });
      ${compare}`);
  const changes = "function changes() {";
  once(changes, changes + " window.__probe.last = window.__probe.paths.length;");
  const paths = "changedPaths(owner, record, effective, owner.paths).forEach";
  once(paths, paths.replace("owner.paths)", "owner.paths, window.__probe.paths)"));
  const gate = "if (!result.failed.length && !(inspectorApi.unread && inspectorApi.unread().length) && !inspectorApi.collectOwners().length && !typingHere && !(savedSectionBody && inspectorApi.canSave())) { return true; }";
  // Read each guard once. The console event survives the successful navigation.
  once(gate, `var probe372 = {
        failed:result.failed.length, unread:inspectorApi.unread && inspectorApi.unread().length,
        owners:inspectorApi.collectOwners().length, typingHere:typingHere,
        canSave:savedSectionBody && inspectorApi.canSave()
      };
      probe372.atSave = window.__probe.paths.slice(window.__probe.last);
      window.__probe.saved.push(probe372);
      console.debug('probe372:' + JSON.stringify(window.__probe));
      if (!probe372.failed && !probe372.unread && !probe372.owners && !probe372.typingHere && !probe372.canSave) { return true; }`);
  return html;
}

async function edit(p: Ed, one: One, reset: boolean) {
  if (one.entry === "part-button") {
    await openTiming(p, one.q, []);
    if (!reset) await pick(p, "On scroll", true, []);
    const choice = reset ? "With screen" : "After previous";
    await pick(p, choice, false, []);
    if (!reset) {
      await vis(p, "[data-timing-wait] input").first().click();
      await p.keyboard.press("Control+a");
      await p.keyboard.type("1.3", { delay: 45 });
      await p.keyboard.press("Tab");
      await waitForRow(p, choice, "1.3");
    }
  } else {
    const layer = p.locator(`[data-outline-qid="${one.q}"] [data-outline-row]`).first();
    if (!await layer.isVisible()) await p.locator('[data-rail-tab="layers"]:visible').first().click();
    await layer.click();
    await vis(p, '[data-insp-tab-btn="Style"]').first().click();
    const row = p.locator('.studio-cell-inspector:visible [data-insp-control="part-cycle/style/more-placement/height"]').first();
    await row.evaluate((el: any) => {
      for (let x = el; x; x = x.parentElement) if (x.tagName === "DETAILS") x.open = true;
    });
    const label = reset ? "Auto" : "Small";
    await row.waitFor({ state: "visible" });
    const select = row.locator("select:visible").or(row.and(p.locator("select:visible"))).first();
    if (await select.isVisible()) await select.selectOption({ label });
    else await row.getByText(label, { exact: true }).filter({ visible: true }).first().click();
  }
  await quiet(p);
}

function stored(w: World, one: One) {
  const id = one.edit.split("/sections/")[1]!.split("/")[0];
  const row = (w.s.db as any).prepare("SELECT content_json FROM leadgen_sections WHERE public_id = ?").get(id);
  const part = JSON.parse(row.content_json).components.find((c: Obj) => c.question_id === one.q);
  if (one.entry === "part-cycle") return part.design_overrides?.size?.height ?? "auto";
  return Object.values<Obj>(part.look ?? {}).find(x => x?.["motion.in.start"] != null)?.["motion.in.start"]
    ?? part.props?.dyn?.motion?.start ?? "show";
}

type Trace = { saved: Obj[]; owners: Obj[]; paths: Obj[] };
function summary(trace?: Trace) {
  if (!trace) return null;
  const paths = [...new Set(trace.paths.map(x => JSON.stringify(x)))].map(x => JSON.parse(x));
  // Keep full strings in the page. For large records print the first mismatch.
  const owners = trace.owners.map(({ id, current, node }) => {
    if (current === node) return { id, equal: true };
    let at = 0;
    while (current[at] === node[at]) at++;
    const excerpt = (json: string) => json.slice(Math.max(0, at - 55), at + 115);
    return { id, at, current: excerpt(current), node: excerpt(node) };
  });
  return { saved: trace.saved, owners, paths };
}

for (const [entry, setting, width, changed, original] of [
  ["part-button", "Starts", 1280, "after_prev", "show"],
  ["part-cycle", "Height", 390, "small", "auto"],
] as const) {
  it(`probe372 ${entry} ${setting} at ${width}`, async () => {
    const w = await world([entry]);
    let routeError: unknown;
    try {
      const one = w.parts.get(entry)!;
      const p = await openEditor(w.s, one, width);
      p.setDefaultTimeout(6000);
      let trace: Trace | undefined;
      let loads = 0;
      p.on("domcontentloaded", () => { loads++; });
      p.on("console", msg => {
        if (msg.text().startsWith("probe372:")) trace = JSON.parse(msg.text().slice(9));
      });
      await p.addInitScript("window.__probe = {saved:[], owners:[], paths:[]}");
      const editor = new URL(p.url());
      await p.route(url => url.origin === editor.origin && url.pathname === editor.pathname, async route => {
        if (route.request().method() !== "GET" || !route.request().isNavigationRequest()) return route.fallback();
        try {
          // The test world answers editor.test itself, no server stands there: ask the world, not the network.
          const url = new URL(route.request().url());
          const res = await (w.s as any).ask(url.pathname + url.search, { method: "GET", headers: route.request().headers(), body: null });
          await route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: instrument(await res.text()) });
        } catch (error) {
          routeError = error;
          await route.abort();
        }
      });
      await reload(p);
      for (const reset of [false, true]) {
        trace = undefined;
        await edit(p, one, reset);
        const start = stores(p).length, before = loads;
        const loaded = p.waitForEvent("domcontentloaded", { timeout: 7500 }).then(() => true, () => false);
        let timeout = false;
        try { await saveSection(p); }
        catch (e) {
          if (!(e instanceof AggregateError && e.errors.every(x => x.name === "TimeoutError"))) throw e;
          timeout = true;
        }
        await loaded;
        await quiet(p);
        const writes = stores(p).slice(start);
        const saved = await p.getByText("Saved.", { exact: true }).filter({ visible: true }).count() > 0;
        const dirty = await p.locator('[data-studio-dirty-indicator][data-dirty="true"]').count() > 0;
        const value = stored(w, one), reloaded = loads !== before;
        const ok = trace && writes.some(x => x.method === "PATCH") && writes.every(x => x.status < 400)
          && (reset ? timeout && !reloaded && !saved && dirty && value === original
                    : !timeout && reloaded && saved && value === changed);
        console.log(`PROBE|${entry}|${setting}|${reset ? "default" : "first"}|${ok ? "" : "NOT SEEN|"}` +
          JSON.stringify({ value, reloaded, saved, dirty, trace: summary(trace) }));
        if (!ok) throw Error("NOT SEEN");
      }
    } catch (error) {
      throw Error(`NOT SEEN ${entry} ${setting}: ${String(routeError ?? error)}`);
    } finally { await w.close(); }
  }, 59_000);
}
