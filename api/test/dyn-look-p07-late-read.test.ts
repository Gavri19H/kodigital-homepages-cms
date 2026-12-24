// S0's order for release 1 (contract 25.3 step 6). The theme library is ONE record, lg-funnel-themes. Its store may give the
// old value for a while after a write. Who keeps their change then, and does the other person see a message?
// The page is the real script of the Themes page. LATE_READ_PAGE names a file with another version's script (the live page
// against the new server). Every expected value here is what the live version 76e31a83a does.
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { THEME_MGR_SCRIPT } from "../src/admin/leadgen/ui-theme-manager";
import admin from "../src/admin/router";
import { LEADGEN_THEMES_KV_KEY } from "../src/public/leadgen/designs/theme-store";
import { makeKvStub } from "./helpers/leadgen-analytics-harness";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, type SqliteDb } from "./helpers/x06-a2-sqlite";

const page = process.env.LATE_READ_PAGE ? readFileSync(process.env.LATE_READ_PAGE, "utf8") : THEME_MGR_SCRIPT;
const theme = (id: string) => ({
  id, name: id,
  roles: { brand_primary: "#193A57", accent: "#F5C518", page_bg: "#F4F6F9", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C" },
  typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
  controls: { field_height: "medium", button_size: "m", corners: "rounded" },
});
const START = JSON.stringify({ one: theme("one"), two: theme("two") });
type Controls = { button_size: string; corners: string };
type Late = "every place" | "other places" | "never";

let db: SqliteDb, written: string, late: Late;
beforeEach(() => { db = createDb(); written = START; late = "every place"; });
afterEach(() => { db.close(); });
const controls = (id: string) => (JSON.parse(written) as Record<string, { controls: Controls }>)[id]!.controls;

/** One place in the world. Until the test ends, a read gives the value from before the first save; "other places": the
 *  place that saved sees its own save. */
function place() {
  const { kv } = makeKvStub();
  let own: string | undefined;
  const seen = () => late === "never" ? written : (late === "other places" && own) || START;
  const answer = async (key: string) => key === LEADGEN_THEMES_KV_KEY ? seen() : null;
  const cache = Object.assign(kv, { get: answer, async getWithMetadata(key: string) { return { value: await answer(key), metadata: null }; },
    async put(key: string, value: string) { if (key === LEADGEN_THEMES_KV_KEY) own = written = value; } });
  return (url: string, init?: RequestInit) => admin.request(url, init, { ...env(db), CACHE: cache });
}

/** The Themes page, open in one tab: a click on a setting saves it. Answers the message that the person sees, or null. */
function tab(at = place()) {
  const document = miniDocument(`<html><body><p id="tm-error" hidden></p>${["one", "two"].flatMap(id =>
    [["corners", "sharp"], ["button_size", "l"]].map(([group, value]) =>
      `<div data-tm-seg data-top="controls" data-group="${group}" data-value="${value}" data-theme-id="${id}" aria-current="false"></div>`)).join("")}</body></html>`);
  const sent: { headers: Headers; status: number }[] = [];
  let open = 0;
  runInNewContext(page, {
    document, setTimeout, clearTimeout, window: { location: { hash: "", search: "", reload() {} }, addEventListener() {} },
    fetch: async (url: string, init?: RequestInit) => {
      open++;
      try {
        const response = await at(url, init);
        if (init?.method === "PATCH") sent.push({ headers: new Headers(init.headers), status: response.status });
        return response;
      } finally { open--; }
    },
  });
  return { sent, async save(id: string, group: keyof Controls) {
    const before = sent.length, error = document.getElementById("tm-error")!;
    document.querySelector(`[data-tm-seg][data-theme-id="${id}"][data-group="${group}"]`)!.click();
    await vi.waitFor(() => { expect(sent).toHaveLength(before + 1); expect(open).toBe(0); });
    await new Promise(resolve => setTimeout(resolve, 20)); // the page shows a refusal after it has read the answer
    return error.hidden ? null : error.textContent;
  } };
}
const patch = (at: ReturnType<typeof place>, id: string, change: Partial<Controls>, headers: Record<string, string> = {}) =>
  at(`/api/admin/leadgen/themes/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify({ controls: change }) });
const VERSION = { "X-Look-Version": "1" };
const show = (line: string, facts: unknown) => console.log(`LATE ${line} ${JSON.stringify(facts)}`);

describe("the Themes page of this version", () => {
  it("control: with a store that is never late, both changes of (a) and (b) stand", async () => {
    late = "never";
    const first = tab(), second = tab();
    expect([await first.save("one", "corners"), await second.save("two", "corners"), await second.save("one", "button_size")]).toEqual([null, null, null]);
    expect([controls("one"), controls("two")]).toMatchObject([{ corners: "sharp", button_size: "l" }, { corners: "sharp", button_size: "m" }]);
  });

  it("sends no version with a save, so the server's version check does not take part", async () => {
    const one = tab();
    await one.save("one", "corners");
    expect(one.sent.map(s => [s.status, s.headers.get("X-Look-Version"), s.headers.get("If-Match")])).toEqual([[200, null, null]]);
  });

  it.each(["every place", "other places"] as const)("(a) two people, two different themes, late in %s: the second save stands, the first is lost without a message", async where => {
    late = where;
    const messages = [await tab().save("one", "corners"), await tab().save("two", "corners")];
    show(`a ${where}`, { first: controls("one").corners, second: controls("two").corners, messages });
    expect([controls("one").corners, controls("two").corners]).toEqual(["rounded", "sharp"]);
    expect(messages).toEqual([null, null]);
  });

  it.each(["every place", "other places"] as const)("(b) two people, one theme, two fields, late in %s: the second save stands, the first is lost without a message", async where => {
    late = where;
    const messages = [await tab().save("one", "corners"), await tab().save("one", "button_size")];
    show(`b ${where}`, { ...controls("one"), messages });
    expect(controls("one")).toMatchObject({ corners: "rounded", button_size: "l" });
    expect(messages).toEqual([null, null]);
  });

  it.each([["every place", "rounded"], ["other places", "sharp"]] as const)("(c) one person saves twice quickly, late in %s: the first change is stored as %s, no message", async (where, corners) => {
    late = where;
    const one = tab(), messages = [await one.save("one", "corners"), await one.save("one", "button_size")];
    show(`c ${where}`, { ...controls("one"), messages });
    expect(controls("one")).toMatchObject({ corners, button_size: "l" });
    expect(messages).toEqual([null, null]);
  });

  it("(d) an old open tab without the version saves after a colleague whose save carries it: the tab's save stands, the colleague's is lost without a message", async () => {
    const old = tab(), colleague = place();
    const read = await colleague("/api/admin/leadgen/themes/one", { headers: VERSION }), tag = read.headers.get("ETag");
    const saved = await patch(colleague, "one", { corners: "sharp" }, { ...VERSION, ...(tag && { "If-Match": tag }) });
    const message = await old.save("one", "button_size");
    show("d", { ...controls("one"), colleague: saved.status, tab: old.sent[0]!.status, message });
    expect(saved.status).toBe(200);
    expect(controls("one")).toMatchObject({ corners: "rounded", button_size: "l" });
    expect(message).toBeNull();
  });
});

// No page of release 1 sends the version with a shared theme. A client that does (an agent) must not be worse off than above.
describe("a client that sends the version", () => {
  async function versioned(at = place()) {
    const read = await at("/api/admin/leadgen/themes/one", { headers: VERSION });
    let tag = read.headers.get("ETag");
    return { knows: !!tag, async save(id: string, change: Partial<Controls>) {
      if (id !== "one") tag = (await at(`/api/admin/leadgen/themes/${id}`, { headers: VERSION })).headers.get("ETag");
      const reply = await patch(at, id, change, { ...VERSION, ...(tag && { "If-Match": tag }) });
      if (reply.ok) tag = reply.headers.get("ETag");
      return { status: reply.status, error: reply.ok ? null : (await reply.json<{ error: string }>()).error };
    } };
  }

  it("(a) and (b): the same as the page", async ctx => {
    const [first, second, third] = [await versioned(), await versioned(), await versioned()];
    if (!first.knows) ctx.skip("this version has no version check");
    expect([(await first.save("one", { corners: "sharp" })).status, (await second.save("two", { corners: "sharp" })).status]).toEqual([200, 200]);
    show("a with version", { first: controls("one").corners, second: controls("two").corners });
    expect([controls("one").corners, controls("two").corners]).toEqual(["rounded", "sharp"]);
    written = START;
    expect([(await first.save("one", { corners: "sharp" })).status, (await third.save("one", { button_size: "l" })).status]).toEqual([412, 200]);
  });

  it("(c) one person twice: the first change stays and the second is refused with a message, nothing is lost silently", async ctx => {
    const one = await versioned();
    if (!one.knows) ctx.skip("this version has no version check");
    const replies = [await one.save("one", { corners: "sharp" }), await one.save("one", { button_size: "l" })];
    show("c with version", { ...controls("one"), replies });
    expect(replies.map(r => r.status)).toEqual([200, 412]);
    expect(replies[1]!.error).toBeTruthy();
    expect(controls("one")).toMatchObject({ corners: "sharp", button_size: "m" });
  });
});
