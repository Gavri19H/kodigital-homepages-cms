import { afterAll, beforeAll, describe, it } from "vitest";
import type { Page } from "playwright";
import { newStage } from "./helpers/dyn-t156-title";
import type { Stage } from "./helpers/t39-stage";
import { inspect } from "./helpers/dyn-t326-design";
import { title, run } from "./helpers/dyn-t326-rows";
import {
  after, cases, checkLinks, checkNames, connect, equal, expand, fresh, keysNow,
  link, openEditor, panel, pick, receiver, rename, renameBox, save, settle, typography,
  visit, type Trial,
} from "./helpers/dyn-t326-destination";

const address = cases[0]!, names = cases[1]!, slider = cases[2]!;
const longKey = "permanent_residential_mailing_address_for_applicant";
const widths = [390, 1280] as const;
const extra = [641, 768, 900, 1024];

function suite(piece: number, offers: boolean, rows: (kit: () => Stage, placement: () => number) => void) {
  describe("piece " + piece, () => {
    let stage: Stage, id: number;
    beforeAll(async () => {
      stage = await newStage();
      if (offers) id = await receiver(stage);
    }, 60_000);
    afterAll(async () => { await stage?.close(); });
    rows(() => stage, () => id);
  });
}

for (const [i, width] of widths.entries()) suite(i + 1, true, (kit, placement) => {
  it(title(1, width, "Address → Street 2 with After open"), async () => {
    const q = await fresh(kit(), address.part);
    const p = await openEditor(kit(), q, width);
    try {
      await pick(p, address);
      await expand(p);
      await panel(p).getByRole("button", { name: "+ Add a box", exact: true }).click();
      await p.locator("[data-address-add-kind=street2]:visible").click();
      await settle(p);
      equal("Street 2 destination", await p.locator("[data-quickmap-part=address_street2]:visible").count(), 1);
    } finally { await p.context().close(); }
  }, 60_000);

  for (const order of ["link first", "rename first", "rename twice", "swap", "shift", "swap backwards"]) {
    const step = "Name fields " + order + " → one Save → reload → Continue";
    it(title(4, width, step), () => run(step, async () => {
      const q = await fresh(kit(), names.part);
      const p = await openEditor(kit(), q, width);
      try {
        await pick(p, names);
        await expand(p);
        if (order !== "rename first") await link(p, names);
        if (order === "rename twice") await renameBox(p, 0, "forename");
        const keys = order.startsWith("swap") ? ["last", "first"] : order === "shift" ? ["given", "first"] : names.changed;
        if (order === "swap backwards") {
          await renameBox(p, 1, "first");
          await renameBox(p, 0, "last");
        } else await rename(p, names, keys);
        if (order === "rename first") await link(p, names);
        await checkLinks(p, names, keys);
        await save(p, names);
        await checkLinks(p, names, keys);
      } finally { await p.context().close(); }
      await connect(kit(), q, placement());
      await visit(kit(), q, width, names, true);
    }), 60_000);
  }

  // Keep the partner assertion independent of presentation findings on the same journey.
  for (const [n, t, order] of [
    [4, address, "rename first"], [4, address, "link first"], [4, names, "link first"],
    [6, names, "swap"], [7, slider, "rename first"], [7, slider, "link first"], [8, address, "Add"],
  ] as const) {
    const step = t.layer + " " + order + " → Save → reload → Continue";
    it(title(n, width, step), () => run(step, async () => {
      const q = await fresh(kit(), order === "Add" ? undefined : t.part);
      const p = await openEditor(kit(), q, width);
      const keys = order === "swap" ? ["last", "first"] : t === names ? ["given", "family"] : t.changed;
      try {
        await pick(p, t, order === "Add");
        await expand(p);
        if (order !== "rename first") {
          await link(p, t);
          if (order !== "Add") {
            await save(p, t);
            await checkLinks(p, t, t.initial);
          }
        }
        await rename(p, t, keys);
        await checkNames(p, t, keys, "on Tab");
        if (order === "rename first") await link(p, t);
        await save(p, t);
        await checkLinks(p, t, keys);
        await checkNames(p, t, keys, "after reload");
        equal("After → names beside keys", await typography(p, t, keys), "");
      } finally { await p.context().close(); }
      await connect(kit(), q, placement());
      await visit(kit(), q, width, t, true);
    }), 60_000);
  }
});

// Open nested folds as well. Record the values behind the controls, including hidden
// inputs and pressed states. Compare the persisted component too, outside the editor.
async function controls(p: Page) {
  const result: Record<string, unknown> = {};
  for (const name of ["Content", "Style", "Animation", "Show when"]) {
    const button = panel(p).locator('[data-insp-tab-btn="' + name + '"]:visible');
    await button.click();
    await settle(p);
    for (let depth = 0; depth < 8; depth++) {
      const closed = panel(p).locator("details:not([open]) > summary:visible");
      if (!(await closed.count())) break;
      await closed.evaluateAll(es => es.forEach((e: any) => e.click()));
      await settle(p);
    }
    result[name] = await panel(p).locator("input,select,textarea,[aria-pressed],[aria-checked],[contenteditable=true]").evaluateAll(es =>
      es.flatMap((e: any) => {
        const c = e.closest("[data-insp-control]");
        if (!e.checkVisibility() && !(e.type === "hidden" && c?.checkVisibility())) return [];
        if (c?.matches('[data-insp-control$="/save-the-answer-as"]')) return [];
        return [[c?.dataset.inspControl, e.name, e.value ?? e.innerText, e.checked,
          e.getAttribute("aria-pressed"), e.getAttribute("aria-checked")]];
      }));
  }
  await panel(p).locator('[data-insp-tab-btn=Content]:visible').click();
  await settle(p);
  return result;
}

for (const [i, width] of widths.entries()) suite(3 + i, true, kit => {
  for (const t of [address, names]) {
    let p: Page;
    describe(t.layer, () => {
      beforeAll(async () => { p = await openEditor(kit(), await fresh(kit(), t.part), width); await pick(p, t); });
      afterAll(async () => { await p?.context().close(); });
      const row = (n: number, step: string, body: () => Promise<void>) =>
        it(title(n, width, step), () => run(step, body), 60_000);
      if (t === address) {
        row(9, "Content → Boxes → count add actions", async () => {
          const group = panel(p).locator("details").filter({has: p.locator("[data-address-row]")}).last();
          if (await group.count() && !(await group.evaluate((e: any) => e.open))) await group.locator("summary").first().click();
          const labels = await panel(p).locator("button:visible").allInnerTexts();
          const add = labels.filter(s => /add (?:a |another )?(?:box|field)/i.test(s));
          equal("Address → single add action " + JSON.stringify(add), add.length, 1);
        });
        row(1, "After → Street, City, State and ZIP beside keys", async () => {
          await expand(p);
          await checkNames(p, t, t.initial, "at open");
          equal("T212 headings", await typography(p, t, t.initial), "");
        });
        row(2, "After → unlinked offers", async () => {
          await expand(p);
          const rows = await after(p).locator("[data-inspector-map-offer]:visible", {hasText:"Receiver"}).evaluateAll(es =>
            es.map((e: any) => {
              const copy = e.cloneNode(true);
              copy.querySelectorAll("select").forEach((s: any, i: number) => s.replaceWith(e.querySelectorAll("select")[i].selectedOptions[0].text));
              const add = [...e.querySelectorAll("button")].find(b => /Add another field/.test(b.innerText));
              const range = e.ownerDocument.createRange();
              if (add) range.selectNodeContents(add);
              return { count: (copy.textContent.match(/not mapped/gi) || []).length,
                lines: add ? new Set([...range.getClientRects()].map(r => Math.round(r.top))).size : 0 };
            }));
          equal("Receiver rows", rows.length, 4);
          for (const r of rows) {
            equal("Receiver unlinked", r.count, 1);
            equal("No second picker before linking", r.lines, 0);
          }
          equal("Open full mapping remains", await after(p).getByText(/Open full mapping/).first().isVisible(), true);
        });
      } else row(5, "Saves to → visible owners", async () => {
        const words = await panel(p).locator('[data-insp-control$="/save-the-answer-as"]').first().innerText();
        equal("Visible names " + words, [/first/i.test(words), /last/i.test(words)], [true, true]);
      });
    });
    rowOfControls(t);
    function rowOfControls(part: Trial) {
      const step = part.layer + " → four tabs → rename → four tabs → Save → four tabs";
      it(title(10, width, step), () => run(step, async () => {
        const q = await fresh(kit(), part.part);
        const stored = async () => {
          const content = { components: kit().stored(q.sections[0]!) };
          const node = content.components.find((c: any) => c.type === part.part.type);
          const keys = part === names ? node!.props.fields : [node!.internal_field];
          if (part === names) delete node!.props.fields; else delete node!.internal_field;
          return { keys, content };
        };
        const old = await stored(), page = await openEditor(kit(), q, width);
        try {
          await pick(page, part);
          const before = await controls(page);
          await rename(page, part, part.changed);
          for (const [action, wanted] of [["undo", part.initial], ["redo", part.changed]] as const) {
            const btn = page.locator('[data-studio-act="' + action + '"]:visible').first();
            if (await btn.isVisible()) await btn.click();
            else await page.keyboard.press(action === "undo" ? "ControlOrMeta+z" : "ControlOrMeta+Shift+z");
            await settle(page);
            await pick(page, part);
            equal(action + " destination", await keysNow(page), wanted);
          }
          equal("after Tab", await controls(page), before);
          await save(page, part);
          equal("after Save", await controls(page), before);
          equal("stored section excluding destination", await stored(), { keys: part.changed, content: old.content });
        } finally { await page.context().close(); }
      }), 60_000);
    }
  }
});

suite(5, false, kit => {
  for (const width of widths) it(title(3, width), () => run("Single Slider → After → rename → Save", async () => {
    const one = { ...slider, part: { ...slider.part, answer_type: "number", props: { min: 0, max: 100, step: 1 } } } as unknown as typeof slider;
    const p = await openEditor(kit(), await fresh(kit(), one.part), width);
    try {
      await pick(p, one); await expand(p);
      const check = async (key: string) => equal("After contains " + key, (await after(p).innerText()).includes(key), true);
      await check("amount");
      await renameBox(p, 0, "house"); await check("house");
      await save(p, one); await check("house");
    } finally { await p.context().close(); }
  }), 60_000);
});

for (const [i, t] of [address, names, address].entries()) suite(6 + i, true, kit => {
  const screen = i === 0 ? "panel-partners" : t.screen;
  for (const width of [...widths, ...extra]) {
    const step = screen + " → longest names → check layout";
    it(title(28 + i, width, step), () => run(step, async () => {
      const p = await openEditor(kit(), await fresh(kit(), t.part), width);
      try {
        await pick(p, t);
        if (i === 0) {
          if (widths.some(w => w === width)) equal("before expanding After", await inspect(p, screen + "-initial", t.layer), []);
          await expand(p);
        }
        if (widths.some(w => w === width)) equal(screen, await inspect(p, screen, t.layer, false, i === 0), []);
        const keys = t.initial.map((_, j) => longKey + j);
        await rename(p, t, keys);
        await link(p, t);
        if (width === 1280) {
          const buttons = after(p).getByRole("button", { name: "+ Add another field", exact: true });
          equal("One single-line Add per linked box", await buttons.evaluateAll(es => es.map(e => {
            const range = e.ownerDocument.createRange();
            range.selectNodeContents(e);
            return new Set(Array.from(range.getClientRects() as Iterable<{ top: number }>, r => Math.round(r.top))).size;
          })), t.names.map(() => 1));
        }
        equal("long names", await keysNow(p), keys);
        equal("After", await typography(p, t, keys), "");
        equal(step, await inspect(p, screen + "-long", t.layer, false, true), []);
      } finally { await p.context().close(); }
    }), 60_000);
  }
});
