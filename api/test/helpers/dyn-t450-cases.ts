import { describe, it, beforeAll } from "vitest";

const cases: Record<number,string> = {
  1: "T450.1-1 S0:PLAN-COPY-ANSWERS",
  2: "T450.1-2 S0:PLAN-COPY-CELLS-WORD",
  3: "T450.1-3 S0:COPY-PLAN-UNSAVED",
  4: "T450.1-4 S0:SENDING-ONLY-EMPTY",
  5: "T450.1-5 S0:PLAN-FACEBOOK-QUESTION",
  6: "T450.1-6 S0:CONNECTION-MENU-GONE-390",
  7: "T450.1-7 S0:EVENT-PLAN-TWO-SAVES",
  8: "T450.1-8 S0:PLAN-BAR-THIN-LINE",
  9: "T450.1-9 S0:ROUND-LABELS-SIZE",
  10: "T450.1-10 S0:PLAN-LEFTOVER-WORDS",
  11: "T450.1-11 S0:PLAN-LATE-SAVE",
  12: "T450.1-12 S0:PLAN-COPY-TWO-REMOVED",
  13: "T450.1-13 S0:SENDS-TABLE-OUT-OF-CARD",
  14: "T450.1-14 S0:PLAN-GROUP-NAME-SCROLLS",
  15: "T450.2-15 S0:CALLS-SENDS-OFFSET",
  16: "T450.2-16 S0:CONNECTION-UNSAVED-FOOT",
  17: "T450.2-17 S0:CONNECTIONS-REST",
  18: "T450.2-18 S0:CONNECTION-REMOVE-FOCUS",
  19: "T450.2-19 S0:CONNECTION-EMPTY-SAYS-ON",
  20: "T450.2-20 S0:PLAN-NO-FACEBOOK",
  21: "T450.2-21 S0:PIXEL-REFUSED-TWICE",
  22: "T450.2-22 S0:PIXEL-KIND-NAME",
  23: "T450.2-23 S0:PIXEL-LINE-NOT-SENT",
  24: "T450.2-24 S0:PIXEL-NAME-DOT",
  25: "T450.2-25 S0:SEND-LOG-TIMEOUT",
  26: "T450.2-26 S0:CONNECTIONS-STATE-BELOW",
};
export function demand(pressed: string, seen: unknown, expected: string, ok: unknown) {
  if (!ok) throw Error(pressed + " → saw " + JSON.stringify(seen)?.slice(0, 440) + ", expected " + expected);
}
export type RecordRow = (row: number, press: string, check: () => Promise<void>) => Promise<void>;
export type Width = 390 | 1280;
export function piece(number: number, rows: number[], walk: (width: Width, record: RecordRow) => Promise<void>, state = "") {
  describe("piece " + number, () => {
    for (const width of [390, 1280] as const) {
      const faults = new Map<number,string[]>(), visited = new Set<number>();
      const record: RecordRow = async (row, press, check) => {
        visited.add(row);
        try { await check(); }
        catch (e) {
          const line = String(e).replace(/\s+/g, " ").slice(0, 720);
          faults.set(row, [...faults.get(row) ?? [], press + " → " + line + (line.includes("expected") ? "" : ", expected the control to respond")]);
        }
      };
      beforeAll(async () => {
        try { await walk(width, record); }
        catch (e) {
          const pending=rows.filter(row=>!visited.has(row));
          for (const row of pending) await record(row, "Open " + state + ", expected the screen to be ready", async () => { throw e; });
          if (!pending.length) await record(rows[0]!, "Finish " + state, async () => { throw e; });
        }
      }, 210_000);
      for (const row of rows) it(cases[row] + " " + state + " " + width, () => {
        if (!visited.has(row)) throw Error("Open " + state + " → row not reached, expected a reading");
        if (faults.has(row)) throw Error(faults.get(row)!.join(" | "));
      });
    }
  });
}

import type { Page } from "playwright";
import { judge } from "./t216-data-design";
import { labels, picture, twice, type Finding } from "./cms-design";
import { shown } from "./dyn-t217-page";
export const panel = '.lg-qpanel[data-panel="dyn-connectors"]';
const TABBAR = {root: ".lg-qtabs", tabs: ["Screens","Look","Logic","Data","Launch"], tabsAt: ".lg-qgroups > [role=tab]"};
async function topBar(p: Page): Promise<Finding[]> {
  const found = await judge(p, TABBAR);
  const said = await shown(p, ".lg-editor-head :is(button, a, [role=button], summary)").evaluateAll(es => es.map((e: any) => [e.innerText, e.getAttribute("aria-label"), e.title].filter(Boolean).join(" ").replace(/\s+/g, " ")));
  for (const name of [/Back|‹/i, /Preview|▶/i, /Publish/i, /\bSave\b/i]) if (!said.some(n => name.test(n))) found.push({ rule: "Funnel editor", says: `no ${name} on top: ${JSON.stringify(said)}` });
  return found;
}
// Funnel-level surfaces have no part tabs or part canvas. Clear is reviewed on the pictures.
export async function design(p: Page, name: string, root = panel, fits = false) {
  await p.evaluate("document.fonts.ready");
  await picture(p, "t450-" + name);
  const faults = [...(name === "remove" ? [] : [...await topBar(p), ...await judge(p, {root: ".lg-editor-head", fits:true, content: ".lg-editor-title"})]),
    ...await judge(p, {root, fits, tables:true, content:"[data-l11-name], [data-l11-moment] button, [data-l11-send-log] tbody, option"}),
    ...twice(await labels(p,root))];
  demand("Inspect " + name, faults, "house controls, words, spacing and unobscured content", faults.length === 0);
}
