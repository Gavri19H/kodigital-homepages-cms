import { afterAll, beforeAll, describe, it } from "vitest";
import type { Locator, Page } from "playwright";
import { openKit, EDITOR, WIDTHS, type Obj } from "./helpers/t02-nothing-lost";
import { THEME, text, go_on } from "./helpers/t41-stage";
import { visit } from "./helpers/dyn-t03-rows";
import { settle } from "./helpers/dyn-t239-pieces";
import { design } from "./helpers/dyn-t421-page";
import { panel, selectPart, show, tabNames } from "./helpers/dyn-t239";
import { saveSection } from "./helpers/dyn-look-section-save";
import { check, gather, line, mark, row, sample, samples, selected } from "./helpers/dyn-t431-states";

type Kit = Awaited<ReturnType<typeof openKit>>;
const keyRow = (key: string) => '[data-look-key="' + key + '"]';
const kindOf = (role: string) => '[data-look-kind="' + role + '"]';
const open = async (toggle: Locator) => {
  if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
};

// The theme's element list and States tab, as in T421. Each role loads on first expansion.
async function states(p: Page, role: string) {
  const kind = p.locator(kindOf(role)).filter({ visible: true }).first();
  await open(kind.locator("[data-look-kind-toggle]").first());
  await kind.locator("[data-look-tab-toggle]").first().waitFor({ state: "attached" });
  const tab = kind.locator('[data-look-tab="state"]');
  check("Open " + role + ", States tabs", await tab.count(), 1);
  await open(tab.locator("[data-look-tab-toggle]"));
  await settle(p);
  return { kind, tab, save: kind.locator("[data-look-save]"), status: kind.locator("[data-look-status]") };
}
async function field(p: Page, tab: Locator, key: string) {
  const input = tab.locator(keyRow(key));
  check("Open States, " + key + " controls", await input.count(), 1);
  if (!await input.isVisible()) {
    const name = key.split(".")[1]!;
    const button = tab.getByText(new RegExp("^" + name + "$", "i")).filter({ visible: true }).first();
    check("Choose " + name + " state", await button.count(), 1);
    await button.click(); await settle(p);
  }
  check("Show " + key, await input.isVisible(), true);
  return input.locator("[data-look-input]").first();
}
async function set(p: Page, tab: Locator, key: string, value: string | number) {
  const holder = await field(p, tab, key);
  if (typeof value === "number" || value.startsWith("#")) {
    const input = holder.locator(typeof value === "number" ? 'input[type="number"]' : '[aria-label="Hex colour"]').first();
    await input.fill(String(value)); await input.press("Tab");
  } else {
    const select = holder.locator("select").first();
    check("Choose " + value + " under " + key, await select.locator('option[value="' + value + '"]').count(), 1);
    await select.selectOption({ value });
  }
  await settle(p);
}
async function read(p: Page, tab: Locator, key: string, value: string | number) {
  const holder = await field(p, tab, key);
  const control = holder.locator(typeof value === "number" ? 'input[type="number"]' :
    value.startsWith("#") ? '[aria-label="Hex colour"]' : "select").first();
  check("Read " + key, (await control.inputValue()).toLowerCase(), String(value).toLowerCase());
}
async function pressed(p: Page, scope: Awaited<ReturnType<typeof states>>, twice = false) {
  const { save, status } = scope;
  await save.evaluate((el: any, second: boolean) => { el.click(); if (second) el.click(); }, twice);
  await status.filter({ hasText: /\S/ }).waitFor({ state: "attached" });
  await settle(p);
  return (await status.innerText()).trim();
}
async function theme(kit: Kit, width: number) {
  const q = await kit.quote("Selected states", [{ headline: "Choose", parts: [text("before", "Above"), go_on()] }]);
  const id: string = (await kit.send("POST", "/themes", { name: "Selected states", ...THEME })).item.id;
  await kit.send("PUT", "/funnels/" + q.funnel + "/theme", { theme_json: { theme_id: id } });
  const url = EDITOR + "/admin/leadgen/themes?theme=" + id;
  const windowFor = async () => {
    const page = await kit.open(width, width === 390 ? 844 : 900);
    await visit(page, url);
    await page.locator("[data-look-kind]:visible").first().waitFor();
    return page;
  };
  const saved = async (role: string) => (await kit.send("GET", "/themes/" + id)).item.looks?.[role] ?? {};
  return { id, windowFor, saved, p: await windowFor() };
}

for (const [i, width] of WIDTHS.entries()) describe("piece " + (5 + i), () => {
  let kit: Kit, env: Awaited<ReturnType<typeof theme>>, p: Page;
  beforeAll(async () => { kit = await openKit(); env = await theme(kit, width); p = env.p; }, 90_000);
  afterAll(async () => { await kit?.close(); });
  const successful: [number, string, Obj][] = [];
  for (const [n, role, values] of samples) {
    it(row(n, role + " States Save", width), async () => {
      const controls = await states(p, role);
      for (const [key, value] of Object.entries(values)) await set(p, controls.tab, key, value);
      const before = kit.sent.length;
      check("Save " + role + " twice", await pressed(p, controls, true), "Saved.");
      check("Double press writes", kit.sent.slice(before).filter(r => r.path.includes("/themes/" + env.id) && r.method !== "GET").length, 1);
      const saved = await env.saved(role);
      for (const [key, value] of Object.entries(values)) check("Save " + role + " " + key, saved[key], value);
      successful.push([n, role, values]);
    }, 60_000);
    it(row(n, role + " -longest- design", width), async () => {
      const { tab } = await states(p, role);
      await field(p, tab, Object.keys(values)[0]!);
      const root = kindOf(role) + ' [data-look-tab="state"]';
      // Exercise the longest offered wording in each new enum without replacing
      // the saved sample. Restore the original setting before measuring the next role.
      const restore: (() => Promise<void>)[] = [];
      try {
        for (const key of Object.keys(values)) {
          const holder = await field(p, tab, key);
          const list = holder.locator("select[data-look-control=select]").first();
          if (!await list.count()) continue;
          const old = await list.inputValue();
          const longest = await list.evaluate((el: any) => [...el.options].filter(o => o.value && !o.disabled)
            .sort((a,b) => b.text.length - a.text.length)[0]?.value as string);
          if (longest && longest !== old) {
            await list.selectOption({ value: longest });
            restore.push(async () => { await list.selectOption({ value: old }); });
          }
        }
        await design(p, "431-" + role + n, root, false, true);
      } finally { for (const undo of restore) await undo(); }
    }, 60_000);
  }
  it(row(6, "no orphan picked controls", width), async () => {
    for (const role of ["button", "chip", "input", "review_card", "chart_label", "answer_text"]) {
      const kind = p.locator(kindOf(role)).first();
      await open(kind.locator("[data-look-kind-toggle]").first());
      await kind.locator("[data-look-tab-toggle]").first().waitFor({ state: "attached" });
      check("Open " + role + " picked tick", await kind.locator(keyRow(mark)).count(), 0);
    }
  });
  describe("reopen once", () => {
    beforeAll(async () => { await p.reload(); await p.locator("[data-look-kind]:visible").first().waitFor(); });
    for (const [n, role, values] of samples) it(row(n, role + " reload", width), async () => {
      check("Save " + role + " before reopening", successful.some(([id, savedRole]) => id === n && savedRole === role), true);
      const { tab } = await states(p, role);
      for (const [key, value] of Object.entries(values)) await read(p, tab, key, value);
    });
  });
});

for (const [i, width] of WIDTHS.entries()) describe("piece " + (7 + i), () => {
  let kit: Kit, env: Awaited<ReturnType<typeof theme>>;
  beforeAll(async () => { kit = await openKit(); env = await theme(kit, width); }, 90_000);
  afterAll(async () => { await kit?.close(); });

  for (const [n, role, mode] of [[7, "unit_switch", "refused"], [1, "answer_tick", "offline"],
    [6, "answer_card", "lost after storage"]] as const) {
    it(row(n, mode + " then Save again", width), async () => {
      const p = env.p, scope = await states(p, role);
      await set(p, scope.tab, mark, "show");
      const log: string[] = [];
      let fail = true;
      const route = "**/api/admin/leadgen/**";
      await p.route(route, async r => {
        const req = r.request(), path = new URL(req.url()).pathname;
        if (path.endsWith("/looks/plan")) {
          const body = req.postDataJSON();
          if (body.role === role) {
            log.push(body.changes ? "plan" : "read");
            if (fail && mode === "offline" && !body.changes) return r.abort("connectionreset");
          }
        }
        if (path.endsWith("/themes/" + env.id) && ["PATCH", "PUT"].includes(req.method())) {
          log.push("write");
          if (fail) {
            if (mode === "refused") return r.fulfill({ status: 422, json: { error: "PRIVATE database detail" } });
            if (mode === "lost after storage") {
              const result = await kit.ask(path, { method: req.method(), headers: req.headers(), body: req.postData() });
              if (!result.ok) return r.fulfill({ status: result.status, body: await result.text() });
            }
            return r.abort("connectionreset");
          }
        }
        return r.fallback();
      });
      try {
        const said = await pressed(p, scope);
        const first = await env.saved(role);
        const failures: string[] = [];
        const test = (action: string, got: unknown, want: unknown) => {
          try { check(action, got, want); } catch (e) { failures.push(line(e)); }
        };
        test("First write " + mode, first[mark], mode === "lost after storage" ? "show" : undefined);
        test("First Save " + mode, said, mode === "refused" ? "Not saved. Try again." : "Save not confirmed. Try again.");
        try { await read(p, scope.tab, mark, "show"); } catch (e) { failures.push(line(e)); }
        fail = false; log.length = 0;
        if (await scope.save.isEnabled()) {
          await scope.save.click();
          await scope.status.filter({hasText: /^Saved\.$/}).waitFor({state:"attached"}).catch(() => {});
          await settle(p);
        }
        test("Retry " + mode, (await env.saved(role))[mark], "show");
        test("Retry writes " + mode, log.filter(x => x === "write").length, mode === "lost after storage" ? 0 : 1);
        if (mode === "offline") test("Retry reads before sending", log[0], "read");
        test("Notice clears", /not saved|not confirmed|PRIVATE/i.test(await scope.status.innerText()), false);
        if (failures.length) throw new Error(failures.join(" | "));
      } finally { await p.unroute(route); }
    }, 60_000);
  }

  it(row(7, "another window saves a different setting", width), async () => {
    const other = await env.windowFor();
    try {
      const a = await states(env.p, "unit_switch"), b = await states(other, "unit_switch");
      await set(env.p, a.tab, mark, "hide");
      await set(other, b.tab, "state.picked.fill", "#2244aa");
      check("Second window Save", await pressed(other, b), "Saved.");
      const fill = (await env.saved("unit_switch"))["state.picked.fill"];
      check("Second window colour", String(fill).toLowerCase(), "#2244aa");
      check("First window Save", await pressed(env.p, a), "Saved.");
      const stored = await env.saved("unit_switch");
      check("Read both windows", [stored[mark], stored["state.picked.fill"]], ["hide", fill]);
    } finally { await other.close(); }
  }, 60_000);
});

for (const [i, width] of WIDTHS.entries()) describe("piece " + (9 + i), () => {
  let kit: Kit, p: Page, section: string;
  const looks = { answer_tick: selected }, node = sample("tick-box", looks);
  beforeAll(async () => {
    kit = await openKit();
    const q = await kit.quote("Checked answer", [{ headline: "Choose", parts: [node, go_on()] }]);
    section = q.sections[0]!;
    p = await kit.open(width, width === 390 ? 844 : 900);
    await visit(p, EDITOR + "/admin/leadgen/sections/" + section + "/edit?quote_id=" + q.id);
    await selectPart(p, "part-tick-box", node.question_id);
  }, 90_000);
  afterAll(async () => { await kit?.close(); });
  it(row(1, "section layout and tabs", width), async () => {
    const tabs = await tabNames(p);
    await gather({
      opening: () => design(p, "431-open", panel, true, true),
      ...Object.fromEntries(tabs.map(name => [name, async () => {
        await show(p, name);
        await design(p, "431-" + name, panel);
      }])),
    });
  }, 90_000);
  it(row(1, "Duplicate and save", width), async () => {
    await p.locator("[data-outline-act=duplicate]:visible").first().click();
    await settle(p); await saveSection(p);
    const copies = kit.stored(section).filter(n => n.type === node.type);
    check("Duplicate then Save", copies.map(n => n.look?.answer_tick?.[mark]), ["show", "show"]);
  }, 60_000);
});
