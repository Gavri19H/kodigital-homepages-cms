import { describe, expect } from "vitest";
import type { Page } from "playwright";
import { button } from "./helpers/t39-stage";
import {
  at, check, confirm, edit, entry, gone, line, mark, panelValues, part, proveMark, ready, reload, row, same, save, saved,
  settle, tab, type Trial, type Values
} from "./helpers/dyn-t359-a";

async function during(t: Trial, first: Values, type: () => Promise<void>) {
  const { p, mine, a } = t, n = a.asked.length;
  await mark(p);
  a.way = "late";
  const heard = p.waitForResponse(r => mine(r.request().method(), new URL(r.url()).pathname), { timeout: 20000 });
  try {
    await save(p).click();
    await expect.poll(() => a.asked[n]?.status, { timeout: 15000 }).toBe(200);
    t.stored(first);
    await type();
    t.stored(first);
  } finally { a.release(); await heard; }
  await at(p, "#lg-section-save:enabled").waitFor();
  same("no premature Saved", await gone(line(p, saved)), "");
  await proveMark(p);
  same("only the press was sent", a.asked.slice(n).map(a => a.status), [200]);
  t.stored(first);
}
async function continueEditing(t: Trial, first: Values, samePart: Values, elsewhere: Values) {
  const { p } = t, last = { ...first, ...samePart, ...elsewhere };
  await edit(p, first);
  await during(t, first, async () => {
    await edit(p, samePart);
    await edit(p, elsewhere);
    await panelValues(p, last);
  });
  await panelValues(p, last);
  await mark(p);
  await confirm(t, last);
  await reload(p, last);
  t.stored(last);
  same("writes", t.a.asked.length, 2);
  return JSON.stringify(first) + " alone stored, dot stayed until second press stored " + JSON.stringify(last);
}

const waitBox = (p: Page) => at(p, '.studio-cell-inspector [data-part-start="title"] [data-timing-wait] input');
async function openWait(p: Page) {
  await part(p, "title");
  await tab(p, "Animation");
  await at(entry(p), "[data-part-timing]").click();
  await waitBox(p).waitFor();
  await settle(p);
}
function delay(t: Trial, ms: number) {
  const title = JSON.parse(t.row().content_json).components.find((part: {question_id: string}) => part.question_id === "title");
  check(new RegExp('"motion\\.in\\.delay_ms":' + ms + '[,}]').test(JSON.stringify(title)), "stored Wait " + ms, title);
}
async function number(t: Trial) {
  const { p } = t;
  await at(p, ready).click();
  await tab(p, "Timing");
  await button(entry(p), "One after another").click();
  await mark(p); await confirm(t, {});
  await openWait(p);
  await waitBox(p).fill("1.4");
  const name = { name: "Pond" };
  await edit(p, name);
  await during(t, name, async () => {
    delay(t, 1400);
    await waitBox(p).fill("2.3");
    await settle(p);
    same("typing in Wait", await waitBox(p).inputValue(), "2.3");
    check(await waitBox(p).evaluate((e: any) => e.ownerDocument.activeElement === e), "still in Wait", await entry(p).innerText());
  });
  delay(t, 1400);
  if (!await waitBox(p).isVisible()) await openWait(p);
  same("unsaved number", await waitBox(p).inputValue(), "2.3");
  await confirm(t, name); delay(t, 2300);
  await reload(p, name); await openWait(p);
  same("reloaded number typed during save", await waitBox(p).inputValue(), "2.3");
  await waitBox(p).fill("2.4");
  await confirm(t, name); delay(t, 2400);
  await reload(p, name); await openWait(p);
  same("reloaded number", await waitBox(p).inputValue(), "2.4");
  delay(t, 2400);
  return "held 1.4 while typing 2.3, then immediately saved and reloaded 2.4";
}

for (const width of [390, 1280]) describe(width + "px", () => {
  row(width, 2, 3, number);
  row(width, 3, 3, t => continueEditing(t, { car: "Bus" }, { car: "Van", train: "Tram" }, { text: "River" }));
  row(width, 4, 3, t => continueEditing(t, { text: "River" }, { text: "Stream" }, { train: "Tram" }));
});
