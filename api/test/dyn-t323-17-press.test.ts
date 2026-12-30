// T323, browser cases 9, 10 and 11 of PRESSES.md: a refused Save, a lost answer, quiet when nothing changed. What is wanted comes from that page alone.
// RUN (from api): npx vitest run --silent=false test/dyn-t323-17-press.test.ts -t "T323P-10 "
import type { Page } from "playwright";
import { errorSays, leaveBySections, loseNextAnswer, markSays, pressed, refuseSaves, saveSays, sectionRow, type Asked, type Said } from "./helpers/dyn-t323-press";
import { drawn, setting, type Funnel, type Kit } from "./helpers/dyn-t323-screens";

const HIDE = "Hide on this screen", hide = setting("header").choices[0]!, NONE = { header: false, logo: false }, BOTH = { header: true, logo: true };
const row = (f: Funnel) => [{ section: f.middle, header: "hide" }];
/** Every write of the funnel's screens the server got in this trial, by its answer. */
const writes = (kit: Kit) => kit.sent.filter(s => s.method !== "GET" && /\/dyn\/l12\/flow/.test(s.path)).map(s => s.status);
/** Anything else that was written. The canvas, the look and the check before a Save are asked for by POST and store nothing. */
const others = (kit: Kit, from: number) => kit.sent.slice(from).filter(s => !/\/dyn\/l12\/flow|\/(preview|plan|check-save)(\?|$)/.test(s.path)).map(s => `${s.method} ${s.path.split("?")[0]} ${s.status}`).join(", ") || "none";
const told = (a: Asked) => `${a.asks ? "asks" : "doesn't ask"}, ${a.by}: ${a.words}`;

/** The message after a Save, and whether it lies inside the window with nothing over it. */
async function message(p: Page) {
  const words = await errorSays(p); if (!words) return { words, inSight: false };
  const inSight = await p.locator("#lg-section-error").filter({ visible: true }).first().evaluate((e: any) => {
    const r = e.getBoundingClientRect(), at = e.ownerDocument.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    return !!at && e.contains(at);
  });
  return { words, inSight };
}
async function readable(say: Said, p: Page, what: string) {
  await p.locator("#lg-section-error").filter({ visible: true }).first().waitFor().catch(() => {}); // the sign itself; missing = the red line below
  const m = await message(p);
  say.is(what, "words, in sight", m.words ? `"${m.words}"${m.inSight ? ", in sight" : ", not in sight"}` : "no words", !!m.words && m.inSight);
}
async function asks(say: Said, p: Page, width: number, what: string) {
  const left = await leaveBySections(p, width);
  say.is(what, "asks", told(left), left.asks); say.is(`${what}, after Stay: the same page`, true, left.stayed);
  return left.stayed;
}
async function quiet(say: Said, p: Page, width: number, what: string) {
  say.is(`${what}: no mark at the top`, "", await markSays(p));
  const save = await saveSays(p); say.note(`${what}: Save`, `${save.on ? "on" : "off"} "${save.words}"`);
  const left = await leaveBySections(p, width);
  say.is(`${what}: leaving by '‹ Sections' doesn't ask, the page is left`, "doesn't ask, left", told(left), !left.asks && !left.stayed);
}

pressed("9", "a refused Save", async ({ kit, width, say, funnel }) => {
  const f = await funnel(); await f.open(); await f.settings();
  const p = f.editor!, before = await f.canvas(), asBefore = { ...NONE, colour: before.colour, image: before.image };
  say.is("the canvas before: a header with the logo", BOTH, { header: before.header, logo: before.logo });
  await f.pick(say, "header", hide);
  const allow = refuseSaves(kit);
  say.is("Save, refused: written once", [400], (await f.save()).map(w => w.status));
  await readable(say, p, "the refusal can be read");
  say.is("nothing is stored", [], f.screens());
  await f.settings();
  say.is("the choice stays in the panel", HIDE, await f.says("header"));
  drawn(say, "the choice stays on the canvas", await f.canvas(s => !s.header), asBefore);
  say.note("the mark at the top", `"${await markSays(p)}"`);
  if (!await asks(say, p, width, "leaving by '‹ Sections' after the refusal")) return; // the choice is gone with the page
  await f.settings();
  say.is("after Stay: the choice is still in the panel", HIDE, await f.says("header"));

  allow();
  say.is("Save again, allowed: written once", [200], (await f.save()).map(w => w.status));
  say.is("stored: this screen's row whole", row(f), f.screens());
  await f.open(); await f.settings();
  say.is("after reload, panel, Header", HIDE, await f.says("header"));
  drawn(say, "after reload, the canvas", await f.canvas(s => !s.header), asBefore);
  const walk = await f.visit(), { colour, image } = walk.first;
  drawn(say, "the visitor's page, this screen", walk.middle, { ...NONE, colour, image });
  drawn(say, "the visitor's page, the next screen has a header", walk.last, { ...BOTH, colour, image });
  say.is("all writes of the trial: one refused, one stored", [400, 200], writes(kit));
  await f.close();
});

pressed("10", "a lost answer", async ({ kit, width, say, funnel }) => {
  const f = await funnel(); await f.open(); await f.settings();
  const p = f.editor!, before = await f.canvas();
  await f.pick(say, "header", hide);
  await loseNextAnswer(kit, p);
  say.is("Save, its answer lost: written once", [200], (await f.save()).map(w => w.status));
  await readable(say, p, "that something went wrong can be read");
  say.is("the server stored it", row(f), f.screens());
  await f.settings();
  say.is("panel, Header after the lost answer", HIDE, await f.says("header"));

  await f.pick(say, "header", "Theme");
  say.is("panel, Header = 'Theme'", "Theme", await f.says("header"));
  drawn(say, "the canvas: the header is back", await f.canvas(s => s.header), { ...BOTH, colour: before.colour, image: before.image });
  const save = await saveSays(p);
  say.note("the mark, Save, the message", `"${await markSays(p)}", ${save.on ? "on" : "off"} "${save.words}", "${await errorSays(p)}"`);
  const stayed = await asks(say, p, width, "THE GUARD: leaving by '‹ Sections', 'Theme' in the panel, 'hide' in the store");
  say.is("the store holds what the lost Save wrote, written once", [row(f), [200]], [f.screens(), writes(kit)]);
  if (stayed) { await f.settings(); say.is("after Stay: panel, Header", "Theme", await f.says("header")); }
  const walk = await f.visit(), { colour, image } = walk.first;
  drawn(say, "the visitor's page shows what is stored: no header on this screen", walk.middle, { ...NONE, colour, image });
  if (stayed) { // PRESSES.md doesn't say what a Save does here: told, not judged
    const again = await f.save();
    say.note("Save after it", again.length ? `written ${again.map(w => w.status).join(", ")}, stored ${JSON.stringify(f.screens())}` : "nothing written");
  }
  await f.close();
});

/** The middle screen gets a part whose 'Show when' rule stands as the older editor wrote it: one bare condition, no group around it. */
const RULE = { when: "nickname", op: "eq", value: "Ann" };
async function olderRules(kit: Kit, f: Funnel) {
  const [title, words, next] = kit.stored(f.middle);
  await kit.send("PATCH", `/sections/${f.middle}`, { content_json: { components: [title,
    { type: "FreeTextQuestion", question_id: "q_nick", internal_field: "nickname", required: false, props: { label: "Nickname" } },
    { ...words, conditional: RULE }, next] } });
}

pressed("11", "quiet when nothing changed", async ({ kit, width, say, funnel }) => {
  const f = await funnel(); await olderRules(kit, f);
  const content = () => JSON.stringify(sectionRow(kit, f.middle).content_json), was = content(), from = kit.sent.length;
  say.is("the seed: the rule stands in the section's row", true, was.includes(JSON.stringify(RULE)));
  await f.open(); const p = f.editor!; await f.canvas();
  await quiet(say, p, width, "opened, drawn, nothing pressed");
  say.is("nothing was written by opening and leaving", ["none", []], [others(kit, from), writes(kit)]);
  say.is("the section is stored as it was", was, content());

  // The older Rules block is drawn in its part, under "Show when". Looked at, nothing changed: PRESSES.md does not press here, so told, not judged.
  await f.open();
  await f.press(p.locator("[data-outline-row=part]").filter({ hasText: /^\W*Text/ }).filter({ visible: true }).first());
  await f.press(p.getByRole("tab", { name: "Show when", exact: true }).filter({ visible: true }).first());
  const rules = p.locator("[data-rules-always-row],[data-rules-condition-fields]").filter({ visible: true }); await rules.first().waitFor(); await f.canvas();
  say.note("the older Rules block looked at: its words, the mark", `"${(await rules.allInnerTexts()).join(" ")}", "${await markSays(p)}"`);
  say.note("leaving after that", told(await leaveBySections(p, width)));

  await f.open(); await f.settings(); await f.pick(say, "header", hide);
  say.is("a change: the mark at the top", "Unsaved changes", await markSays(p));
  say.is("Save writes once", [200], (await f.save()).map(w => w.status));
  await p.locator("[data-outline-row=part]").filter({ visible: true }).first().waitFor();
  drawn(say, "after the Save, the canvas", await f.canvas(s => !s.header), NONE);
  await quiet(say, p, width, "after a Save that worked");
  say.is("stored: this screen's row whole, written once", [row(f), [200]], [f.screens(), writes(kit)]);
  say.is("the section is still stored as it was", was, content());
  const walk = await f.visit();
  drawn(say, "the visitor's page, this screen", walk.middle, NONE);
  drawn(say, "the visitor's page, the next screen has a header", walk.last, BOTH);
  await f.close();
});
