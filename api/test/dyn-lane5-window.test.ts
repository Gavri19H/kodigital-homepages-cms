// S0-1139 (B2's find): a server on the way may mark a version tag as weak (W/"x"): it is the same version as "x". The
// editor took them for two versions, said "Changed in another window" and sent nothing. The real editor script against
// the real theme route and database; the tags are marked on the way, as such a server does.
import { Script, runInNewContext } from "node:vm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import admin from "../src/admin/router";
import { inspectorClientScript, renderInspectorV2 } from "../src/admin/leadgen/inspector/engine";
import { CHANGED_ELSEWHERE } from "../src/admin/leadgen/save-fetch";
import { buildSectionStudioScript } from "../src/admin/leadgen/ui-section-studio";
import { mintPublicId } from "../src/leadgen/ids";
import { miniDocument } from "./helpers/mini-dom";
import { createDb, env, hasSqlite, type SqliteDb } from "./helpers/x06-a2-sqlite";

vi.hoisted(() => { vi.stubGlobal("__LG_DYN_LANES_OFF__", false); });
afterAll(() => { vi.unstubAllGlobals(); });

const TOAST = "part-answer-toast", FUNNEL = mintPublicId("funnel"), QUOTE = mintPublicId("quote");
const WAYS = [["strong", "strong"], ["strong", "weak"], ["weak", "strong"], ["weak", "weak"]] as const;
type Way = (typeof WAYS)[number][number];

describe.skipIf(!hasSqlite)("the whole-funnel toast look, tried again after a save without an answer", () => {
  let db: SqliteDb, way: Way, lose: boolean, puts: number;
  beforeEach(() => {
    db = createDb();
    db.prepare("INSERT INTO leadgen_quotes (id, public_id, quote_name, activity, verticals_json, status) VALUES (1, ?, 'One', 'quote_funnel', '[\"life\"]', 'active')").run(QUOTE);
    db.prepare("INSERT INTO leadgen_funnels (id, public_id, quote_id, funnel_name, status) VALUES (1, ?, 1, 'One', 'active')").run(FUNNEL);
    lose = false; puts = 0;
  });
  afterEach(() => { db.close(); });

  const toast = () => JSON.parse((db.prepare("SELECT theme_json FROM leadgen_funnels WHERE id = 1").get() as { theme_json: string | null }).theme_json ?? "{}").dyn?.toast;
  const server = async (url: string, init: RequestInit = {}) => {
    if (init.method === "PUT") {
      puts++;
      if (lose) throw new TypeError("connection lost");
    }
    const { signal: _signal, ...sent } = init;
    const reply = await admin.request(url, sent, env(db)), tag = reply.headers.get("ETag");
    if (!tag) return reply;
    const headers = new Headers(reply.headers);
    headers.set("ETag", (way === "weak" ? "W/" : "") + tag.replace(/^W\//, ""));
    return new Response(reply.body, { status: reply.status, headers });
  };

  async function lostOnce(first: Way) {
    way = first;
    const document = miniDocument(renderInspectorV2({ live: true, quoteId: 1, sectionPublicId: "lgs_one" }, { entries: [TOAST] }));
    const window: any = { addEventListener() {}, __studio: { messages: { confirmStep: async () => true } } };
    new Script(inspectorClientScript()).runInNewContext({ document, window, fetch: server, setTimeout, clearTimeout });
    window.__LG_INSPECTOR__.funnelContext = async () => ({ public_id: FUNNEL, funnel_name: "One" });
    window.__LG_INSPECTOR__.populate(TOAST, { type: "IconCardAnswerGrid", question_id: "q_one", props: {} });
    document.querySelector(`[data-insp-entry="${TOAST}"] [data-r6-toast-look="solid"]`)!.click();
    const row = document.querySelector(`[data-insp-control="${TOAST}/style/look-for-the-whole-funnel"]`)!;
    const press = async (says: string) => {
      row.querySelectorAll("button").find(button => button.textContent === "Use for whole funnel")!.click();
      const said = document.querySelector("[data-r6-toast-status]")!;
      await vi.waitFor(() => expect(said.textContent).toMatch(/^(Saved|Save not|Not saved|Changed)/), { timeout: 5000 });
      expect(said.textContent).toBe(says);
    };
    lose = true;
    await press("Save not confirmed. Try again.");
    lose = false;
    expect([puts, toast()]).toEqual([1, undefined]);
    document.querySelector("[data-r6-toast-status]")!.textContent = "";
    return press;
  }

  it.each(WAYS)("nobody changed anything: sent and saved (the page's tag %s, the answer's %s)", async (page, answer) => {
    const press = await lostOnce(page);
    way = answer;
    await press("Saved for the whole funnel.");
    expect(puts).toBe(2);
    expect(toast()).toMatchObject({ style: "solid" });
  });

  it.each(WAYS)("a real change in another window still stops it (the page's tag %s, the answer's %s)", async (page, answer) => {
    const press = await lostOnce(page);
    way = answer;
    db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE id = 1").run('{"dyn":{"toast":{"style":"outline"}}}');
    await press(CHANGED_ELSEWHERE);
    expect(puts).toBe(1);
    expect(toast()).toEqual({ style: "outline" });
  });
});

// The section editor loads again after a save and gets its undo step and focus back only at the version it saved.
const inspector = { sectionPublicId: "lgs_one", quoteId: null, live: true };
const studio = () => buildSectionStudioScript(true, undefined, false, false, false, inspector);
it.each([
  ['"s-a"', '"s-a"', true], ['W/"s-a"', '"s-a"', true], ['"s-a"', 'W/"s-a"', true], ['W/"s-a"', 'W/"s-a"', true],
  ['"s-a"', '"s-b"', false], ['W/"s-a"', '"s-b"', false], ['W/"s-a"', 'W/"s-b"', false],
])("the section editor after its save: saved %s, opened %s: undo and focus back: %s", (saved, opened, back) => {
  const script = studio(), from = script.indexOf("    if (resume && resume.id === state.public_id");
  expect(from).toBeGreaterThan(0);
  const helper = /^ *function sameTag\(a, b\).*$[\s\S]*?(?=^ {2}function submitInspectorSection\()/m.exec(script)?.[0] ?? "";
  const undoStack: unknown[] = [], focus = vi.fn();
  runInNewContext(script.slice(from, script.indexOf("    function paint(changes)", from)) + helper, {
    resume: { id: "lgs_one", revision: saved, undo: "step", focus: "x" }, state: { public_id: "lgs_one", revision: opened },
    requestAnimationFrame: (run: () => void) => run(), document: { getElementById: () => ({ focus }) },
    undoStack, dirty: false, updateHistoryButtons() {}, studioSaveButton: null, saveOffUnchanged: false,
  });
  expect([undoStack.length, focus.mock.calls.length]).toEqual(back ? [1, 1] : [0, 0]);
});
