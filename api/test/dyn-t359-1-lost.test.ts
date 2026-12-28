import { describe } from "vitest";
import type { Page } from "playwright";
import {
  check, confirm, edit, entry, gone, line, lost, mark, name, openAt, otherWindow, panelValues, part,
  pressAndHear, proveMark, ready, reload, row, same, save, saved, show, stands, type Trial, type Values
} from "./helpers/dyn-t359-a";

const first = { name: "Pond", car: "Bus" }, back = { car: "Bus" };
async function wire(t: Trial) {
  const { p, path } = t;
  const w = { offline: false, traffic: [] as string[], messages: [] as string[], blocked: 0 };
  await p.exposeFunction("recordSectionLine", (text: string) => w.messages.push(text));
  await p.evaluate(`(() => {
    const root = document.querySelector("[data-section-feedback]");
    new MutationObserver(() => {
      const text = root.innerText.trim();
      if (text) window.recordSectionLine(text);
    }).observe(root, {attributes:true,childList:true,subtree:true,characterData:true});
  })()`);
  await p.route(u => u.pathname === path, async r => {
    const m = r.request().method(), u = new URL(r.request().url());
    w.traffic.push(m + " " + u.pathname + u.search);
    if (m === "GET" && w.offline) { w.blocked++; return r.abort("internetdisconnected"); }
    return r.fallback();
  });
  return w;
}
type Wire = Awaited<ReturnType<typeof wire>>;
function noConflict(t: Trial, w: Wire) {
  const bad = /another window|zebra|networkerror|failed to fetch|unexpected end|nothing has been changed/i;
  same("no conflict, false clean, or server words", [...t.p.asked, ...w.messages].filter(x => bad.test(x)), []);
}
async function fresh(t: Trial, want: Values) {
  const p = await openAt(t.s, t.url, t.width, ready);
  try { await reload(p, want); } finally { await p.context().close(); }
}
async function lose(t: Trial, w: Wire, when: "before" | "after", stored: Values | undefined, typed: Values) {
  const { p, a, mine } = t, i = a.asked.length, n = w.messages.length;
  if (when === "before") {
    t.fault.reply = () => new Response("{", { status: 200, headers: {
      "content-type": "application/json", "content-length": "256", "x-test-cut": "1"
    } });
    a.way = "refused";
  } else a.way = "lost";
  same("lost " + when + " write", await pressAndHear(p, save(p), mine, line(p, lost)), "");
  await proveMark(p);
  same("one attempted write", a.asked.slice(i).map(x => x.status), [200]);
  // The second lost response might be a replay of the first request. Record
  // which name actually reached the store before asking for confirmation.
  const actual = stored ?? { ...typed, name: t.row().section_name };
  t.stored(actual);
  await panelValues(p, typed);
  same("still unconfirmed", await stands(line(p, lost)), "");
  same("no premature confirmation", w.messages.slice(n).filter(m => m.includes(saved)), []);
  noConflict(t, w);
  await fresh(t, actual);
  return actual;
}
function trace(t: Trial, w: Wire) {
  return { traffic: w.traffic, blocked: w.blocked, writes: t.a.asked.map(a => [JSON.parse(a.body).section_name, a.status]) };
}
async function final(t: Trial, w: Wire, want: Values) {
  const { p } = t;
  noConflict(t, w);
  same("cleared warning", await gone(line(p, lost)), "");
  t.stored(want);
  await reload(p, want);
  t.stored(want);
  return JSON.stringify({ storedAndReloaded: { name: "Lake", ...want }, ...trace(t, w) });
}
async function takeBack(t: Trial) {
  const w = await wire(t), { p } = t;
  await edit(p, { name: "Pond" }); await mark(p);
  w.offline = true;
  await lose(t, w, "after", { name: "Pond" }, { name: "Pond" });
  await name(p).fill("Lake"); await mark(p);
  w.offline = false;
  same("saving Lake again", await pressAndHear(p, save(p), t.mine, line(p, saved)), "");
  await mark(p, false);
  const result = await final(t, w, {});
  console.log("Two presses", lost, "Pond stored, dot.", saved, "Lake restored, no dot.", result);

  // Repeat with a refusal on the correction itself. A replay of Pond must
  // reach the real store so it cannot consume the refusal intended for Lake.
  await edit(p, { name: "Pond" }); await mark(p);
  w.offline = true;
  await lose(t, w, "after", { name: "Pond" }, { name: "Pond" });
  w.offline = false;
  await name(p).fill("Lake"); await mark(p);
  let refused = false;
  await p.route(u => u.pathname === t.path, async route => {
    const r = route.request();
    if (!refused && r.method() === "PATCH" && r.postDataJSON().section_name === "Lake") {
      refused = true;
      t.a.way = "refused";
    }
    return route.fallback();
  });
  same("correction refused", await pressAndHear(p, save(p), t.mine, line(p, "Not saved. Try again.")), "");
  check(refused, "refused Lake", trace(t, w));
  await mark(p);
  await panelValues(p, {});
  t.stored({ name: "Pond" });
  await save(p).click();
  const message = await stands(line(p, saved), 10000);
  t.stored({});
  same("confirmed after refusal", message, "");
  await mark(p, false);
  await final(t, w, {});
  return lost + " Pond with dot, " + saved + " Lake without dot, refusal then retry also restored Lake. " + result;
}
async function twice(t: Trial) {
  const w = await wire(t), { p } = t;
  await edit(p, first); await mark(p);
  w.offline = true;
  await lose(t, w, "after", first, first);
  await name(p).fill("Lake"); await mark(p);
  w.offline = false;
  const second = await lose(t, w, "after", undefined, back);
  await save(p).click();
  same("confirmation with the connection restored", await stands(line(p, saved), 15000), "");
  await mark(p, false);
  const result = await final(t, w, back);
  return "3 presses, both lost writes reached store. 1 " + lost + " Pond/Bus, dot. 2 " + lost + " " + second.name +
    "/Bus, dot. 3 " + saved + " Lake/Bus, no dot or conflict. " + result;
}
async function beside(t: Trial) {
  const { p, s, url, width, mine } = t, w = await wire(t);
  await edit(p, { name: "Pond" }); await mark(p);
  w.offline = true;
  await lose(t, w, "before", {}, { name: "Pond" });
  await otherWindow(s, url, width, ready, mine, async other => { await edit(other, { text: "River" }); await mark(other); },
    async other => same("other saved", await pressAndHear(other, save(other), mine, line(other, saved)), ""));
  t.stored({ text: "River" });
  const want = { name: "Pond", text: "River" };
  w.offline = false;
  const from = w.traffic.length;
  await confirm(t, want);
  const result = await final(t, w, want);
  const seen = lost + " then " + saved + " No other window named. Pond/River stored and reloaded. ";
  const methods = w.traffic.slice(from).map(x => x.split(" ")[0]);
  check(methods[0] === "GET" && methods.includes("PATCH") && t.a.asked.length === 2,
    seen + "Expected read before retry and one write", trace(t, w));
  return seen + result;
}

async function otherAnswers(p: Page) {
  await part(p, "choice");
  const field = entry(p).locator('[data-insp-control$="/add-an-other-answer-that-opens-a-longer-list"]');
  await show(p, field);
  await line(field, "Other answers").waitFor();
  return field.locator('input[type="checkbox"]:visible');
}
async function address(t: Trial) {
  const w = await wire(t), { p } = t;
  const initial = t.row().content_json;
  const toggle = await otherAnswers(p);
  same("Other answers initially", await toggle.isChecked(), false);
  await toggle.click();
  await mark(p);
  await lose(t, w, "before", {}, {});
  same("no write on first try", t.row().content_json, initial);
  same("Other answers retained", await (await otherAnswers(p)).isChecked(), true);
  await confirm(t, {});
  const content = JSON.parse(t.row().content_json);
  const choice = content.components.find((item: { question_id: string }) => item.question_id === "choice");
  same("Other answers stored", choice.props.other?.enabled, true);
  await final(t, w, {});
  const reloaded = await otherAnswers(p);
  await reloaded.scrollIntoViewIfNeeded();
  same("Other answers reloaded", await reloaded.isChecked(), true);
  const paths = w.traffic.filter(x => x.startsWith("PATCH"));
  const seen = lost + " with dot, then " + saved + " Other answers on in store and after reload. ";
  same(seen + "two tries", paths.length, 2);
  same(seen + "unchanged content at " + JSON.stringify(paths), JSON.parse(t.a.asked[1]!.body), JSON.parse(t.a.asked[0]!.body));
  check(paths[0] === paths[1], seen + "Same content sent to different addresses", paths);
  return seen + JSON.stringify(paths);
}
for (const width of [390, 1280]) describe(width + "px", () => {
  row(width, 6, 2, takeBack);
  row(width, 7, 2, twice);
  row(width, 8, 2, beside);
  row(width, 9, 2, address);
});
