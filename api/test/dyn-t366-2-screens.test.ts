import { describe, expect, it } from "vitest";
import { API, EDITOR, SECTIONS, editSection, field, next, type Stage, type Tab } from "./helpers/t39-stage";
import { answers, line, notWhole, openAt, otherWindow, settle, stands, toTop } from "./helpers/dyn-t343b";
import { at, edit, fixture, lost, mark, name, panelValues, ready, reload, save, saved, tab } from "./helpers/dyn-t359-a";
import { answer, CLASH, stage } from "./helpers/dyn-t359-b";
import { duplicate } from "./helpers/dyn-t359-e";
import { add } from "./helpers/dyn-t371-a";
import { picture } from "./helpers/cms-design";

const refused = "Not saved. Try again.", beside = "Saved. Another window made changes.";
const long = "Our longest journey across the lake and through the mountains ".repeat(3).trim();
const sections = API + "/sections", quotes = API + "/quotes";
const title = (p: Tab) => p.getByRole("textbox", { name: "Title", exact: true }).filter({ visible: true }).first();
const label = (p: Tab) => at(p, '[data-insp-control="part-button/content/label"] :is(input,textarea)');

async function retained(p: Tab) {
  expect(await p.evaluate('!window.dispatchEvent(new Event("beforeunload", {cancelable:true}))')).toBe(true);
}
async function whole(p: Tab, screen: string, message: string) {
  const funnel = screen === "new-funnel";
  const button = funnel ? p.locator("#lg-quote-new-save") : save(p);
  await toTop(button);
  expect(await p.evaluate("document.documentElement.scrollWidth <= innerWidth")).toBe(true);
  for (const item of [button, line(p, message), funnel ? p.locator("#lg-q-name") : name(p)]) {
    expect(await notWhole(item)).toBe("");
  }
  const row = p.locator(funnel ? ".lg-new-head h1" : "#lg-section-name");
  const middle = async (item: typeof row) => item.evaluate((e: HTMLElement) => {
    const b = e.getBoundingClientRect(); return b.top + b.height / 2;
  });
  expect(Math.abs(await middle(row) - await middle(button))).toBeLessThan(4);
  await picture(p, "T366-longest-" + screen);
}
// Follow the fork's stored page to its own copy of the parts.
async function fork(s: Stage, id: string, type: string, value: string, quote?: string) {
  const q = quote ? await s.send("GET", "/quotes/" + quote) :
    await s.send("POST", "/quotes", { quote_name: "Copy", activity: "quote_funnel", verticals: ["finance"] });
  const variant = q.funnels[0].variants[0].public_id;
  await s.pages(variant, [id]);
  const b = await s.send("POST", "/variants/" + variant + "/fork", { arm: { start: true, share_bp: 5000 } });
  const rows = s.db.prepare(`SELECT s.public_id FROM leadgen_funnel_variant_sections vs
    JOIN leadgen_funnel_variants v ON v.id=vs.variant_id JOIN leadgen_sections s ON s.id=vs.section_id
    WHERE v.public_id=?`).all(b.public_id);
  expect(rows).toHaveLength(1);
  const kept = s.stored(rows[0].public_id).filter(x => x.type === type).map(x => x.props.text ?? x.props.label);
  expect(kept).toEqual(type === "TextBlock" ? [value, value] : [value]);
}
const opened = [
  ["T366.1-1 T366-save-save-2", "stored"], ["T366.1-1 T366-save-save-4", "twice"],
  ["T366.1-2", "offline"], ["T366.1-3", "restored"], ["T366.1-3 T366-save-save-3", "other"], ["T366.1-3 T366-longest-save-bar", "same"],
  ["T366.1-3", "restored name"], ["T366.1-3", "missed different field"], ["T366.1-1", "missed unchanged"],
  ["T366.1-3", "missed race"],
  ["T366.1-4", "deleted"], ["T366.1-4", "signed out"], ["T366-save-save-1/5", "refused"],
  ["T366-save-save-6", "duplicate"]
] as const;
const creations = [
  ["T366-save-new-1/5", "refused"], ["T366-save-new-2", "stored"], ["T366-save-new-4", "twice"],
  ["T366-save-new-3", "other"], ["T366-save-new-6", "copy"]
] as const;
for (const width of [390, 1280]) describe(width + "px", () => {
  it.each(opened)("%s %s", async (_, kind) => {
    const s = await stage();
    try {
      const second = Math.floor(Date.now() / 1000);
      const restore = kind === "restored" || kind === "restored name";
      if (restore) s.db.function("unixepoch", () => second);
      const { id, url, path } = await fixture(s);
      const read = () => s.send("GET", "/sections/" + id);
      const opening = await read();
      const mine = (m: string, u: string) => m === "PATCH" && u === path;
      let a!: Awaited<ReturnType<typeof answers>>;
      const p = await openAt(s, url, width, ready, async q => { a = await answers(s, q, mine); });
      const here = kind === "same" ? { name: long, text: long, car: long, train: long + " two" } :
        kind === "restored name" ? { name: "Pond" } : { text: "River" };
      await edit(p, here);
      if (kind === "duplicate") await duplicate(p);
      await mark(p);
      const race = kind === "missed race";
      const missed = kind === "missed unchanged" || kind === "missed different field" || race;
      if (missed) {
        await p.route(u => u.pathname === path, r => r.abort("internetdisconnected"), { times: 1 });
        await save(p).click();
        expect(await stands(line(p, lost))).toBe("");
      } else {
        a.way = kind === "refused" ? "refused" : "lost";
        await answer(p, mine, kind === "refused" ? refused : lost);
      }
      if (kind === "refused") {
        await retained(p); await panelValues(p, here);
        await answer(p, mine); await reload(p, here);
        return;
      }
      const first = await read();
      expect(first.section_name).toBe(here.name ?? "Lake");
      expect(s.stored(id).find(x => x.question_id === "body")?.props.text).toBe(missed ? "Water" : here.text ?? "Water");
      const conflict = kind === "same" || restore || kind === "missed different field" || race;
      const theirs = missed ? { name: "Pond" } : kind === "restored name" ? { name: "Lake" } :
        kind === "other" ? { car: "Bus" } : { text: restore ? "Water" : "Forest" };
      if (kind === "other" || (conflict && !race)) {
        await otherWindow(s, url, width, ready, mine, q => edit(q, theirs), q => answer(q, mine));
      }
      if (kind === "deleted") {
        const variant = s.db.prepare("SELECT public_id FROM leadgen_funnel_variants").get().public_id;
        await s.pages(variant, [await s.section("Replacement", [next()])]);
        await s.send("DELETE", "/sections/" + id);
      }
      const calls: string[] = [];
      let offline = kind === "offline";
      await p.route(u => u.pathname === path, async r => {
        calls.push(r.request().method());
        if (race && r.request().method() === "PATCH") {
          // The recovery GET saw the opening row. Change it before the retry hits the handler.
          await s.send("PATCH", "/sections/" + id, { section_name: "Pond" });
        }
        if (offline) return r.abort("internetdisconnected");
        if (kind === "signed out") return r.fulfill({ status: 401, json: { error: "Unauthorized" } });
        return r.fallback();
      });
      if (offline) {
        await save(p).click(); await expect.poll(() => calls.length).toBe(1);
        expect(await stands(line(p, lost))).toBe(""); await mark(p); offline = false;
      }
      if (kind === "twice") await save(p).dblclick();
      else await save(p).click();
      const message = conflict ? CLASH : kind === "other" ? beside :
        kind === "signed out" ? "You are signed out." : kind === "deleted" ? "This section was deleted." : saved;
      expect(await stands(line(p, message), 15000)).toBe("");
      expect(calls).toEqual(kind === "offline" ? ["GET", "GET"] : race || kind === "missed unchanged" ? ["GET", "PATCH"] : ["GET"]);
      if (race) expect(a.asked[0]?.status).toBe(412);
      expect(a.asked).toHaveLength(kind === "missed different field" ? 0 : 1);
      if (restore) {
        const last = await read();
        expect([opening.updated_at, first.updated_at, last.updated_at]).toEqual([second, second + 1, second + 2]);
        expect(last.content_version - opening.content_version).toBe(kind === "restored name" ? 0 : 2);
      }
      if (message !== saved && message !== beside) {
        await mark(p); await panelValues(p, here); await retained(p);
        if (kind === "same") await whole(p, "save-bar", message);
        if (conflict) await reload(p, missed ? theirs : { ...here, ...theirs });
      } else if (kind === "duplicate") {
        await p.reload(); await p.locator(ready).first().waitFor();
        await fork(s, id, "TextBlock", "River");
      } else await reload(p, kind === "other" ? { ...here, car: "Bus" } : here);
    } finally { await s.close(); }
  }, 120000);

  it.each([...creations, ["T366-longest-new-section", "long"]] as const)("T366.2-5 %s %s", async (_, kind) => {
    const s = await stage();
    try {
      await s.section("Existing", [next()]);
      const mine = (m: string, u: string) => m === "POST" && u === sections;
      let a!: Awaited<ReturnType<typeof answers>>;
      const p = await openAt(s, SECTIONS + "/new", width, ready, async q => { a = await answers(s, q, mine); });
      const value = kind === "long" ? long : "Journey";
      const buttonLabel = value.slice(0, 120); // Maximum props.label accepted by the section validator.
      await name(p).fill(value); await title(p).fill(value);
      if (kind === "long") await p.getByRole("textbox", { name: "Subtitle", exact: true }).first().fill(long);
      await field(p, "Activity").selectOption({ label: "Quote funnel" });
      await field(p, "Vertical").selectOption({ label: "finance" });
      await add(p, "button"); await tab(p, "Content"); await label(p).fill(buttonLabel); await mark(p);
      if (kind === "refused") {
        a.way = "refused"; await answer(p, mine, refused); await retained(p);
        expect(await name(p).inputValue()).toBe(value); expect(await label(p).inputValue()).toBe(buttonLabel);
      }
      a.way = "lost"; await answer(p, mine, lost);
      const rows = () => s.db.prepare("SELECT * FROM leadgen_sections WHERE section_name=?").all(value);
      expect(rows()).toHaveLength(1);
      const id = rows()[0].public_id, path = sections + "/" + id;
      const conflict = kind === "other" || kind === "long";
      if (conflict) {
        const patch = (m: string, u: string) => m === "PATCH" && u === path;
        await otherWindow(s, editSection(id), width, ready, patch, q => title(q).fill("Their title"), q => answer(q, patch));
      }
      if (kind === "copy") await label(p).fill("Go ahead");
      const writes = p.sent.length;
      if (kind === "twice") await save(p).dblclick();
      else await save(p).click();
      expect(await stands(line(p, conflict ? CLASH : saved), 15000)).toBe("");
      expect(p.sent.slice(writes).filter(x => x.path.split("?")[0] === path || x.path === sections).map(x => x.method))
        .toEqual(kind === "copy" ? ["PATCH"] : []);
      expect(rows()).toHaveLength(1);
      if (conflict) {
        expect(await name(p).inputValue()).toBe(value); await mark(p);
        await at(p, "[data-outline-current-section]").click(); expect(await title(p).inputValue()).toBe(value);
        await retained(p); if (kind === "long") await whole(p, "new-section", CLASH);
      }
      expect(p.url()).toContain("/sections/" + id + "/edit");
      await p.reload(); await at(p, ready).click();
      expect(await title(p).inputValue()).toBe(conflict ? "Their title" : value);
      const part = s.stored(id).find(x => x.type === "ContinueButton")!;
      await at(p, '[data-outline-qid="' + part.question_id + '"] > [data-outline-row]').click(); await tab(p, "Content");
      expect(await label(p).inputValue()).toBe(kind === "copy" ? "Go ahead" : buttonLabel);
      if (kind === "copy") {
        const copy = await s.send("POST", "/sections/" + id + "/duplicate", {});
        expect(copy.public_id).not.toBe(id);
        await fork(s, copy.public_id, "ContinueButton", "Go ahead");
      }
    } finally { await s.close(); }
  }, 120000);

  it.each([...creations, ["T366.2-6", "rename"], ["T366.2-6", "archived"], ["T366-longest-new-funnel", "long"]] as const)
  ("T366.2-6 %s %s", async (_, kind) => {
    const s = await stage();
    try {
      await s.section("Existing", [next()]);
      const mine = (m: string, u: string) => m === "POST" && u === quotes;
      let a!: Awaited<ReturnType<typeof answers>>;
      const p = await openAt(s, EDITOR + "/admin/leadgen/quotes/new", width, "#lg-q-name", async q => { a = await answers(s, q, mine); });
      const field = p.locator("#lg-q-name"), create = p.locator("#lg-quote-new-save");
      const value = kind === "long" ? long : "Lake";
      await field.fill(value); await p.locator("#lg-q-activity").selectOption("__new__");
      await p.locator("#lg-q-activity-new").fill(kind === "long" ? long : "quote_funnel");
      await p.locator("#lg-q-verticals-new").fill(kind === "long" ? long : "finance");
      if (kind === "long") for (const chip of await p.locator("#lg-q-verticals button").all()) await chip.click();
      if (kind === "refused") {
        a.way = "refused"; await create.click(); expect(await stands(line(p, refused))).toBe("");
        await retained(p); expect(await field.inputValue()).toBe(value);
        expect(await p.locator("#lg-q-verticals [aria-pressed=true]").count()).toBe(1);
      }
      a.way = "lost"; await create.click(); expect(await stands(line(p, lost))).toBe("");
      if (kind === "long") { await settle(p); await whole(p, "new-funnel", lost); }
      const rows = () => s.db.prepare("SELECT * FROM leadgen_quotes ORDER BY id").all();
      expect(rows()).toHaveLength(1);
      const id = rows()[0].public_id, original = await s.send("GET", "/quotes/" + id);
      if (kind === "archived") await s.send("DELETE", "/quotes/" + id);
      if (kind === "other") await s.send("PATCH", "/funnels/" + original.funnels[0].public_id, { funnel_name: "My route" });
      const final = ["rename", "other", "copy"].includes(kind) ? "River" : value;
      if (final !== value) await field.fill(final);
      if (kind === "twice") await create.dblclick();
      else await create.click();
      await p.waitForURL(/\/quotes\/lgq_\w+\/edit/);
      const inside = kind === "other" ? "My route" : final + " — Funnel A";
      async function displayedNames() {
        for (const [selector, expected] of [["#lg-quote-title", final], ["[data-funnel-name]", inside]] as const) {
          const heading = p.locator(selector).filter({ visible: true });
          await heading.waitFor();
          await heading.scrollIntoViewIfNeeded();
          expect(await heading.evaluate(e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }))).toBe(true);
          expect(await heading.innerText()).toBe(expected);
        }
      }
      await displayedNames();
      await p.reload();
      await displayedNames();
      const opened = /lgq_\w+/.exec(p.url())![0];
      expect(opened === id).toBe(kind !== "archived");
      expect(rows()).toHaveLength(kind === "archived" ? 2 : 1);
      const current = await s.send("GET", "/quotes/" + opened);
      expect(current.quote_name).toBe(final);
      expect(current.funnels[0].funnel_name).toBe(inside);
      expect(a.asked.filter(x => x.status === 201)).toHaveLength(kind === "archived" ? 2 : 1);
      if (kind === "copy") {
        const section = await s.section("River", [next()]);
        const copy = await s.send("POST", "/quotes/" + opened + "/duplicate", { quote_name: "Copy" });
        await fork(s, section, "ContinueButton", "Continue", copy.public_id);
        expect((await s.send("GET", "/quotes/" + copy.public_id)).funnels[0].funnel_name).toBe("River — Funnel A");
      }
    } finally { await s.close(); }
  }, 120000);
});
