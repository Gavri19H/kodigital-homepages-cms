// T323, the first browser cases, one per kind (crew Internal A's PRESSES.md). What is wanted comes from that page alone.
// RUN (from api): npx vitest run --silent=false test/dyn-t323-15-press.test.ts -t "T323P-1 "
import { alone, errorSays, leaveBySections, markSays, pressed, roleColour, rowWords, saveSays, sectionRow, typeThemeColour, type Case, type Said } from "./helpers/dyn-t323-press";
import { drawn, N, setting, type Funnel, type Key, type Seen } from "./helpers/dyn-t323-screens";

pressed("1", "finished beside unfinished", async ({ width, say, funnel }) => {
  const f = await funnel(), HIDE = "Hide on this screen", none = { header: false, logo: false };
  await f.open(); await f.settings();
  const p = f.editor!, before = await f.canvas(), theme = await f.says("background");
  say.is("the canvas before: a header with the logo", { header: true, logo: true }, { header: before.header, logo: before.logo });
  say.is("the store before: no screen has a row", [], f.screens());
  const asBefore = { ...none, colour: before.colour, image: before.image };

  await f.pick(say, "header", setting("header").choices[0]!);
  await f.pick(say, "background", alone("A theme colour"));
  say.is("panel, Header", HIDE, await f.says("header"));
  say.is("panel, Background: the choice, no colour picked", "A theme colour", await f.says("background"));
  say.note("panel, the words of Background", await rowWords(p, "background"));
  const save = await saveSays(p);
  say.is("Save is on", "on", `${save.on ? "on" : "off"} "${save.words}"`, save.on);
  say.is("the mark at the top", "Unsaved changes", await markSays(p));
  drawn(say, "the canvas: no header, the background as before", await f.canvas(s => !s.header), asBefore);

  const left = await leaveBySections(p, width);
  say.is("leaving by '‹ Sections' asks", "asks", `${left.asks ? "asks" : "doesn't ask"}, ${left.by}: ${left.words}`, left.asks);
  say.is("after Stay: the same page", true, left.stayed);
  if (!left.stayed) return; // the choices are gone with the page: nothing below would be this case
  await f.settings();
  say.is("after Stay: the panel as it was", [HIDE, "A theme colour"], [await f.says("header"), await f.says("background")]);

  say.is("Save writes the funnel's screens once", [200], (await f.save()).map(w => w.status));
  say.note("the message after Save", await errorSays(p) || "none");
  say.is("stored, the funnel's rows whole: this screen, header hide, no background", [{ section: f.middle, header: "hide" }], f.screens());

  await f.open(); await f.settings();
  say.is("after reload, panel, Header", HIDE, await f.says("header"));
  say.is("after reload, panel, Background as before the presses", theme, await f.says("background"));
  say.note("after reload, Save and the mark", `${(await saveSays(p)).on ? "on" : "off"}, "${await markSays(p)}"`);
  drawn(say, "after reload, the canvas", await f.canvas(s => !s.header), asBefore);

  const walk = await f.visit(), { colour, image } = walk.first;
  drawn(say, "the visitor's page, this screen: no header, the funnel's background", walk.middle, { ...none, colour, image });
  drawn(say, "the visitor's page, the next screen has a header", walk.last, { header: true, logo: true, colour, image });
  drawn(say, "the visitor's page, Back to this screen", walk.again, { ...none, colour, image });
  await f.close();
});

const HIDE = "Hide on this screen", ARROW = "Arrow only", ACCENT = "A theme colour accent";
const choice = (key: Key, name: string) => setting(key).choices.find(c => c.name === name)!;
/** The panel's top bar and leaving, told; `asks` = PRESSES.md says that leaving asks. False = the page is gone, the case ends there. */
async function topAndLeaving({ width, say }: Case, f: Funnel, asks = false): Promise<boolean> {
  const p = f.editor!, save = await saveSays(p); say.note("Save and the mark at the top", `${save.on ? "on" : "off"} "${save.words}", "${await markSays(p)}"`);
  const left = await leaveBySections(p, width), saw = `${left.asks ? "asks" : "doesn't ask"}, ${left.by}: ${left.words}`;
  if (asks) say.is("leaving by '‹ Sections' asks", "asks", saw, left.asks); else say.note("leaving by '‹ Sections'", saw);
  if (!left.stayed) { say.is("after Stay: the same page", true, false); return false; }
  await f.settings(); return true;
}
/** 'Background' = 'A theme colour', Accent by the keyboard; then 'An image', none chosen. Gives the look before and Accent's colour. */
async function accentThenImage({ say }: Case, f: Funnel) {
  await f.open(); await f.settings();
  const p = f.editor!, before = await f.canvas(), theme = await f.says("background"), accent = await roleColour(p, "accent", "canvas");
  say.is("Accent can be told from the background before", true, accent !== before.colour && !/, 0\)$/.test(accent));
  await f.pick(say, "background", alone("A theme colour"));
  say.note("Accent by the keyboard", await typeThemeColour(p, "Accent"));
  say.is("panel, Background with Accent", ACCENT, await f.says("background"));
  drawn(say, "the canvas with Accent", await f.canvas(s => s.colour === accent), { colour: accent, image: "none" });
  await f.pick(say, "background", alone("An image"));
  say.is("panel, Background: 'An image', none chosen", "An image", await f.says("background"));
  say.note("panel, the words of Background", await rowWords(p, "background"));
  return { before, theme, accent };
}
/** Undo or Redo until the canvas has this background, as a person watches it; stops where it can't go on. */
async function stepUntil(say: Said, f: Funnel, way: "undo" | "redo", colour: string) {
  const path: string[] = []; let now = (await f.canvas()).colour;
  for (let i = 0; i < 6 && now !== colour; i++) {
    const r = await f.step(way, "background"); now = (await f.canvas(s => s.colour === colour, 1500)).colour;
    path.push(r.no || `${r.how}: panel "${await f.says("background")}", canvas ${now}`); if (r.no) break;
  }
  say.note(`${way}, press by press`, path.join(" > ") || "none was needed");
}
/** The visitor's page by itself: this screen has this background, the first and the next keep the funnel's. */
async function visitorBackground(say: Said, f: Funnel, role: string | null, more: Partial<Seen> = {}) {
  let paint = ""; const walk = await f.visit(async p => { if (role) paint = await roleColour(p, role, "visitor"); }), { colour, image, header, logo, back } = walk.first;
  const mine = { header, logo, colour: paint || colour, image, ...more };
  drawn(say, "the visitor's page, this screen", walk.middle, mine); drawn(say, "the visitor's page, Back to this screen", walk.again, mine);
  drawn(say, "the visitor's page, the next screen", walk.last, { header: true, logo: true, colour, image });
  say.note("the visitor's Back button on the three screens", `${back}, ${walk.middle.back}, ${walk.last.back}`);
}

pressed("2", "unfinished alone", async c => {
  const { say } = c, f = await c.funnel(), from = c.kit.sent.length;
  const rows = () => f.q.sections.map(id => sectionRow(c.kit, id)), stored = rows();
  await f.open(); await f.settings();
  const before = await f.canvas(), theme = await f.says("background"), as = { header: true, logo: true, colour: before.colour, image: before.image };
  await f.pick(say, "background", alone("A theme colour"));
  say.is("panel, Background: the choice, no colour picked", "A theme colour", await f.says("background"));
  if (!await topAndLeaving(c, f, true)) return;
  say.is("after Stay: the panel as it was", "A theme colour", await f.says("background"));
  drawn(say, "the canvas as before", await f.canvas(), as);
  await f.open(); await f.settings();
  say.is("after reload, stored for the funnel's screens: nothing", [], f.screens());
  say.is("after reload, the rows of the three sections whole, as before", true, N(rows()) === N(stored));
  // The canvas' drawing and the check before a Save are POSTs too: they store nothing, which the rows above show.
  say.is("nothing was sent to be stored", [], c.kit.sent.slice(from).filter(s => /\/dyn\/l12\/flow|\/sections\//.test(s.path) && !/^POST .*\/sections\/(preview|[^/?]+\/check-save)(\?|$)/.test(`${s.method} ${s.path}`)).map(s => `${s.method} ${s.path} ${s.status}`));
  say.is("after reload, panel, Background as before", theme, await f.says("background"));
  drawn(say, "after reload, the canvas", await f.canvas(), as);
  await visitorBackground(say, f, null); await f.close();
});

pressed("3", "the last complete choice stays", async c => {
  const { say } = c, f = await c.funnel(), { accent } = await accentThenImage(c, f), kept = { colour: accent, image: "none" };
  if (!await topAndLeaving(c, f)) return;
  drawn(say, "the canvas keeps Accent", await f.canvas(s => s.colour === accent), kept);
  say.is("Save writes the funnel's screens once", [200], (await f.save()).map(w => w.status));
  say.note("the message after Save", await errorSays(f.editor!) || "none");
  say.is("stored, the funnel's rows whole", [{ section: f.middle, background: "role", background_role: "accent" }], f.screens());
  await f.open(); await f.settings();
  say.is("after reload, panel, Background", ACCENT, await f.says("background"));
  drawn(say, "after reload, the canvas", await f.canvas(s => s.colour === accent), kept);
  await visitorBackground(say, f, "accent"); await f.close();
});

for (const redo of [false, true]) pressed("4", redo ? "redo brings it back" : "undone stays undone", async c => {
  const { say } = c, f = await c.funnel(), { before, theme, accent } = await accentThenImage(c, f);
  await stepUntil(say, f, "undo", before.colour);
  say.is("after Undo, panel, Background from before", theme, await f.says("background"));
  drawn(say, "after Undo, the canvas has the background from before", await f.canvas(s => s.colour === before.colour), { colour: before.colour, image: before.image });
  if (redo) await stepUntil(say, f, "redo", accent);
  const words = redo ? ACCENT : theme, look = redo ? { colour: accent, image: "none" } : { colour: before.colour, image: before.image };
  if (redo) { say.is("after Redo, panel, Accent is back", words, await f.says("background")); drawn(say, "after Redo, the canvas, Accent is back", await f.canvas(s => s.colour === accent), look); }
  await f.pick(say, "back-button", choice("back-button", ARROW));
  say.is("another setting changed: panel, Background and Back button", [words, ARROW], [await f.says("background"), await f.says("back-button")]);
  drawn(say, "another setting changed: the canvas", await f.canvas(s => s.back === "arrow" && s.colour === look.colour), { ...look, back: "arrow" });
  if (!await topAndLeaving(c, f)) return;
  say.is("Save writes the funnel's screens once", [200], (await f.save()).map(w => w.status));
  say.is("stored, the funnel's rows whole", [{ section: f.middle, back_button: "arrow_only", ...(redo && { background: "role", background_role: "accent" }) }], f.screens());
  await f.open(); await f.settings();
  say.is("after reload, panel, Background and Back button", [words, ARROW], [await f.says("background"), await f.says("back-button")]);
  drawn(say, "after reload, the canvas", await f.canvas(s => s.back === "arrow" && s.colour === look.colour), { ...look, back: "arrow" });
  await visitorBackground(say, f, redo ? "accent" : null, { back: "arrow" }); await f.close();
});

pressed("5", "undo touches one setting", async c => {
  const { say, kit } = c, f = await c.funnel(), next = f.q.sections[2]!, theirs = { section: next, logo_align: "right", counter_number: 7 };
  await kit.send("PUT", `/dyn/l12/flow?quote_id=${f.q.id}`, { v: 1, screens: [theirs] });
  const rowOf = (id: string) => f.screens().filter(s => s.section === id);
  say.is("the store before: the next screen's row alone", [theirs], f.screens());
  await f.open(); await f.settings();
  const before = await f.canvas(), back = await f.says("back-button");
  await f.pick(say, "header", choice("header", HIDE)); await f.pick(say, "back-button", choice("back-button", ARROW));
  say.is("panel, Header and Back button", [HIDE, ARROW], [await f.says("header"), await f.says("back-button")]);
  drawn(say, "the canvas: no header, the arrow", await f.canvas(s => !s.header && s.back === "arrow"), { header: false, back: "arrow" });
  const r = await f.step("undo", "back-button");
  say.is("Undo once can be pressed", "yes", r.no || `yes, ${r.how}`, !r.no);
  say.is("after Undo, panel: Header hidden, Back button as before", [HIDE, back], [await f.says("header"), await f.says("back-button")]);
  const as = { header: false, logo: false, back: before.back };
  drawn(say, "after Undo, the canvas", await f.canvas(s => !s.header && s.back === before.back), as);
  if (!await topAndLeaving(c, f)) return;
  say.is("Save writes the funnel's screens once", [200], (await f.save()).map(w => w.status));
  say.is("stored, this screen's row whole: header hide alone", [{ section: f.middle, header: "hide" }], rowOf(f.middle));
  say.is("stored, the next screen's row whole, as before", [theirs], rowOf(next));
  say.is("stored, no other row", 2, f.screens().length);
  await f.open(); await f.settings();
  say.is("after reload, panel: Header hidden, Back button as before", [HIDE, back], [await f.says("header"), await f.says("back-button")]);
  drawn(say, "after reload, the canvas", await f.canvas(s => !s.header && s.back === before.back), as);
  await f.open(next); await f.settings();
  say.is("the next screen's panel: Logo alignment as before, the rest Theme", ["Theme", "Theme", "Right", "Theme", "Theme"], await Promise.all(["header", "logo", "logo-alignment", "back-button", "background"].map(k => f.says(k))));
  const walk = await f.visit();
  drawn(say, "the visitor's page, this screen", walk.middle, { header: false, logo: false, back: walk.first.back === "hidden" ? walk.last.back : walk.first.back });
  drawn(say, "the visitor's page, the next screen", walk.last, { header: true, logo: true, side: "right" });
  await f.close();
});
