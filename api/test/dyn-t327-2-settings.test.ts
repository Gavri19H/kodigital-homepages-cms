// T327.1 lines 3 and 4: a funnel's Settings and a version's theme in two windows. Written from the order, blind to the build.
import { describe, it } from "vitest";
import { withEvidence } from "./helpers/dyn-t228";
import { LINE, LOST, PAIRS, PANEL, PIXEL, PIXEL2, REFUSED, ROWS, SAVE, TRIAL, between, book, copied, get, kept, lineIn, look, open, openTheme, press, put, reload, row, says, versionB, visitor, win, type Row, type Stage, type Width, type Win } from "./helpers/dyn-t327-settings";

type Book = ReturnType<typeof book>;
const HEAD = row("Headline"), SUB = row("Subheadline"), BOTS = row("Check for bots"), PIX = row("Facebook pixel ID");
const run = (name: string, more: string, width: Width, body: (st: Stage, b: Book) => Promise<void>) =>
  it(`${name} ${more} ${width}`, TRIAL, async () => {
    const st = await open(width), b = book(name, width);
    try { await body(st, b); b.end(); } finally { await st.close(); }
  });
const seen = (w: Win, tag: string, body: () => Promise<void>) => withEvidence(w.page, tag, body);

/** The older window was refused: the sentence, what was typed still there, the newer value stored. */
async function refusedHere(b: Book, st: Stage, w: Win, r: Row, typed: string | boolean, newer: string | boolean, when: string) {
  b.say(`${when}: the older window says it`, await lineIn(w.page), LINE, (await look(w.page)) || "no line");
  b.say(`${when}: ${r.name} stays typed`, await get(w.page, r) === typed, typed, await get(w.page, r));
  b.say(`${when}: ${r.name} stored`, kept(st, r) === newer, newer, kept(st, r));
}
/** Two settings: after a reload both are stored, or the second window got the sentence, kept its text, and the first one's is stored. */
async function bothOrLine(b: Book, st: Stage, first: Row, a: string | boolean, second: Row, z: string | boolean, w: Win, when: string) {
  const line = await lineIn(w.page), now = [kept(st, first), kept(st, second)];
  b.say(`${when}: ${first.name} of the first window stored`, now[0] === a, a, now[0]);
  b.say(`${when}: ${second.name} stored, or the sentence`, line || now[1] === z, `${z} or the sentence`, line ? LINE : now[1]);
  if (line) b.say(`${when}: ${second.name} stays typed`, await get(w.page, second) === z, z, await get(w.page, second));
  await reload(w);
  const page = [await get(w.page, first), await get(w.page, second)], store = [kept(st, first), kept(st, second)];
  b.say(`${when}: after a reload the page shows what is stored`, JSON.stringify(page) === JSON.stringify(store), store, page);
}
/** The values of a select are read from the page: never written down here. */
async function values(w: Win, r: Row): Promise<Row> {
  if (r.id !== "lg-funnel-design" && r.id !== "lg-auction-id") return r;
  const all = await w.page.locator(`#${r.id} option`).evaluateAll((os: any[]) => os.map(o => o.value as string)), from = await get(w.page, r);
  const other = all.filter(x => x !== from && x !== "");
  return { ...r, from, to: other[0] ?? "", again: other[1] ?? from };
}

for (const width of [390, 1280] as const) describe(`${width}px`, () => {
  run("T327.1-4", "opens Settings and finds every control", width, async (st, b) => {
    const w = await win(st);
    await seen(w, "open", async () => {
      for (const r of ROWS) {
        const at = w.page.locator("#" + r.id), there = await at.count() === 1 && (r.name === "Picture" || await at.isVisible());
        b.say(`control ${r.name}`, there, "there", there ? "there" : "missing");
        const v = await values(w, r);
        if (r.from === "" && v.from !== "" && r.at === "version") r.name === "Base visual design" && v.to === "" ? b.notHere("Base visual design has one entry in its list, so no other can be saved") : b.say(`another choice of ${r.name}`, v.to !== "", "one more", v.to);
      }
      const feet = [await w.page.locator(SAVE).isVisible(), await w.page.locator(`${PANEL} [data-funnel-settings-close]`).isVisible()];
      b.say("Save and Cancel", feet.every(Boolean), [true, true], feet);
      const t = await openTheme(st);
      const found = [await t.page.locator("#lg-theme-preset-select").isVisible(), await t.page.locator("#lg-theme-preset-apply").isVisible(), await t.page.locator('[data-override-group="theme"][value="override"]').isChecked().catch(() => false)];
      b.say("Preset, Apply and the version's own theme", found.every(Boolean), [true, true, true], found);
    });
  });

  run("T327.1-4", "the older window's Headline", width, async (st, b) => {
    const there = await win(st), here = await win(st);
    await seen(here, "headline", async () => {
      await put(there.page, HEAD, "There"); await press(there);
      b.say("set-up: the newer window's Headline stored", kept(st, HEAD) === "There", "There", kept(st, HEAD));
      await put(here.page, HEAD, "Here"); await press(here);
      await refusedHere(b, st, here, HEAD, "Here", "There", "first press");
      await press(here);
      await refusedHere(b, st, here, HEAD, "Here", "There", "second press");
      await reload(here);
      b.say("after a reload the page shows the newer one", await get(here.page, HEAD) === "There", "There", await get(here.page, HEAD));
      await put(here.page, HEAD, "Here"); await press(here);
      b.say("then Save stores it", kept(st, HEAD) === "Here" && !await lineIn(here.page), "Here", kept(st, HEAD));
    });
  });

  run("T327.1-4", "the visitor's page after the older window's Headline", width, async (st, b) => {
    const visit = await visitor(st), first = await visit();
    b.say("set-up: the visitor reads the Headline", first.includes("Good morning"), "Good morning", first);
    const there = await win(st), here = await win(st);
    await seen(here, "visitor", async () => {
      await put(there.page, HEAD, "There we go"); await press(there);
      await put(here.page, HEAD, "Here we go"); await press(here);
      const now = await visit();
      b.say("the visitor reads the newer one", now.includes("There we go") && !now.includes("Here we go"), "There we go", now);
    });
  });

  for (const same of [PIX, BOTS, SUB]) run("T327.1-4", `the older window's ${same.name}`, width, async (st, b) => {
    const there = await win(st), here = await win(st);
    await seen(here, "same", async () => {
      // A tick has two values: here both windows store the same one, so nothing may be lost and no sentence is needed.
      await put(there.page, same, same.tick ? true : same.again); await press(there);
      await put(here.page, same, same.to); await press(here);
      if (same.tick) b.say(`${same.name} stored once as both want it`, kept(st, same) === true, true, kept(st, same));
      else await refusedHere(b, st, here, same, same.to, same.again, "older");
    });
  });

  // Every pair both ways round: each of the two settings is once the older window's (or the held one). A pair that is right today stays.
  for (const [i, own] of PAIRS.entries()) for (const moment of ["later", "in the same moment"] as const) {
    const pair = PAIRS[(i + 1) % PAIRS.length]!; // the neighbour in the table
    run("T327.1-4", `${own.name} and ${pair.name} in two windows, ${moment}`, width, async (first, b) => { for (const turn of [0, 1]) {
      const st = turn ? await open(width) : first, says = `${moment}, ${(turn ? pair : own).name} last`;
      try {
      const there = await win(st), here = await win(st);
      await seen(here, `pair-${i}-${moment === "later" ? "later" : "moment"}-${turn}`, async () => {
        const mine = await values(here, turn ? pair : own), other = await values(there, turn ? own : pair);
        if (mine.to === "" && mine.from === "" || other.to === "" && other.from === "") return b.notHere("this stage has no second choice for " + (mine.to === "" ? mine : other).name);
        await put(there.page, other, other.to); await put(here.page, mine, mine.to);
        if (moment === "later") { await press(there); await press(here); }
        else {
          const held = between(st, /\/(variants|funnels)\/[^/]+$/, () => press(there));
          await press(here);
          b.say(`${says}: set-up: held between its read and its write`, held.held, true, held.held);
        }
        await bothOrLine(b, st, other, other.to, mine, mine.to, here, says);
      });
      } finally { if (turn) await st.close(); }
    } });
  }
  for (const swap of [false, true]) run("T327.1-4", `Headline and Subheadline in the same moment, ${swap ? "Subheadline" : "Headline"} held`, width, async (st, b) => {
    const there = await win(st), here = await win(st), [mine, other] = swap ? [SUB, HEAD] : [HEAD, SUB];
    await seen(here, "swap", async () => {
      await put(there.page, other, "There"); await put(here.page, mine, "Here");
      const held = between(st, /\/variants\/[^/]+$/, () => press(there));
      await press(here);
      b.say("set-up: held between its read and its write", held.held, true, held.held);
      await bothOrLine(b, st, other, "There", mine, "Here", here, "same moment");
    });
  });

  for (const moment of ["later", "in the same moment"] as const) run("T327.1-4", `Check for bots alone while another window renames, ${moment}`, width, async (st, b) => {
    const here = await win(st), rename = () => st.s.send("PATCH", `/funnels/${st.funnel}`, { funnel_name: "North" });
    await seen(here, "rename", async () => {
      await put(here.page, BOTS, true);
      if (moment === "later") await rename();
      else { const held = between(st, /\/funnels\/[^/]+$/, rename); await press(here); b.say("set-up: held", held.held, true, held.held); }
      if (moment === "later") await press(here);
      const line = await lineIn(here.page), name = st.stored().funnel.funnel_name;
      b.say("the new name stays", name === "North", "North", name);
      b.say("Check for bots stored, or the sentence", line || kept(st, BOTS) === true, "true or the sentence", line ? LINE : kept(st, BOTS));
      await reload(here);
      b.say("the page shows the new name", (await says(here.page)).includes("North"), "North", (await says(here.page)).includes("East") ? "East" : "neither");
    });
  });

  run("T327.1-4", "leave alone: two own Saves in a row", width, async (st, b) => {
    const w = await win(st);
    await seen(w, "own", async () => {
      for (const [r, v] of [[HEAD, "One"], [HEAD, "Two"], [SUB, "Under"], [BOTS, true], [PIX, PIXEL], [HEAD, "Three"]] as const) {
        await put(w.page, r, v); await press(w);
        b.say(`own Save of ${r.name} ${v}`, kept(st, r) === v && !await lineIn(w.page), v, kept(st, r));
      }
      b.say("all of them stand after the last", kept(st, SUB) === "Under" && kept(st, BOTS) === true && kept(st, PIX) === PIXEL, ["Under", true, PIXEL], [kept(st, SUB), kept(st, BOTS), kept(st, PIX)]);
    });
  });
  run("T327.1-4", "leave alone: the question before a pixel is changed", width, async (st, b) => {
    const w = await win(st), ask = w.page.locator("dialog[open]");
    await seen(w, "pixel", async () => {
      await put(w.page, PIX, PIXEL); await press(w);
      await put(w.page, PIX, PIXEL2); const n = w.writes.length;
      await w.page.locator(SAVE).click(); await ask.waitFor().catch(() => {});
      const words = await ask.innerText().catch(() => "no question");
      b.say("the question names the new pixel", words.includes(PIXEL2), PIXEL2, words);
      b.say("nothing is sent before the answer", w.writes.length === n, n, w.writes.length);
      await ask.getByRole("button", { name: "Cancel" }).click().catch(() => {}); await w.page.waitForTimeout(500);
      b.say("Cancel stores nothing", kept(st, PIX) === PIXEL && w.writes.length === n, PIXEL, kept(st, PIX));
      await put(w.page, PIX, PIXEL2); await press(w);
      b.say("Use stores it", kept(st, PIX) === PIXEL2, PIXEL2, kept(st, PIX));
    });
  });

  run("T327.1-9", "the theme of a version, another window saves between its reading and its saving", width, async (st, b) => {
    const t = await openTheme(st), { page } = t;
    await seen({ page, writes: [] }, "theme", async () => {
      const over = () => JSON.parse(st.stored(t.version).version.frame_overrides_json || "{}");
      let held = 0;
      await page.route(new RegExp(`/variants/${t.version}$`), async route => {
        if (route.request().method() === "PUT" && !held++) await st.s.send("PUT", `/variants/${t.version}`, { frame_overrides_json: { ...over(), header: { brand_name: "There" } } });
        await route.fallback();
      });
      await t.apply(t.themes[1]!);
      b.say("set-up: held between its reading and its saving", held > 0, true, held > 0);
      const line = await lineIn(page), now = over();
      b.say("the other window's header stays", now.header?.brand_name === "There", "There", now.header?.brand_name ?? "gone");
      b.say("the theme is stored, or the sentence", line || now.theme_id === t.themes[1], `${t.themes[1]} or the sentence`, line ? LINE : now.theme_id);
      if (line) b.say("the chosen theme stays chosen", await page.locator("#lg-theme-preset-select").inputValue() === t.themes[1], t.themes[1], await page.locator("#lg-theme-preset-select").inputValue());
    });
  });
  run("T327.1-9", "the theme of a version changed in two windows", width, async (st, b) => {
    const t = await openTheme(st), { page } = t;
    await seen({ page, writes: [] }, "theme-two", async () => {
      await st.s.send("PUT", `/variants/${t.version}`, { frame_overrides_json: { theme_id: t.themes[2] } });
      await t.apply(t.themes[1]!);
      const now = JSON.parse(st.stored(t.version).version.frame_overrides_json || "{}").theme_id, sel = await page.locator("#lg-theme-preset-select").inputValue();
      b.say("the older window says it", await lineIn(page), LINE, (await look(page)) || "no line");
      b.say("the newer theme is stored", now === t.themes[2], t.themes[2], now);
      b.say("the older window's choice stays", sel === t.themes[1], t.themes[1], sel);
    });
  });

  for (const same of [true, false]) run("T327.1-10", `two windows save the same version in the same moment, ${same ? "the same setting" : "two settings"}`, width, async (st, b) => {
    const there = await win(st), here = await win(st), other = same ? HEAD : row("Show it"), v = same ? "There" : true;
    await seen(here, "moment", async () => {
      await put(there.page, other, v); await put(here.page, HEAD, "Here");
      const held = between(st, /\/variants\/[^/]+$/, () => press(there));
      await press(here);
      b.say("set-up: held between its read and its write", held.held, true, held.held);
      if (same) await refusedHere(b, st, here, HEAD, "Here", "There", "same moment");
      else await bothOrLine(b, st, other, v, HEAD, "Here", here, "same moment");
    });
  });

  for (const how of ["400", "500", "no connection"] as const) run("T327-save-screens-1", `refused by the server, ${how}`, width, async (st, b) => {
    const w = await win(st), want = how === "400" ? REFUSED : LOST;
    await seen(w, "refused", async () => {
      await w.page.route(/\/api\/admin\/leadgen\/variants\/[^/]+$/, r => r.request().method() !== "PUT" ? r.fallback() : how === "no connection" ? r.abort()
        : r.fulfill({ status: Number(how), contentType: "application/json", body: '{"error":"zebra"}' }));
      await put(w.page, HEAD, "Here"); await press(w);
      const line = await look(w.page);
      b.say("the line", line.includes(want), want, line || "no line");
      b.say("no word of the server", !/zebra|fetch|\bPUT\b/i.test(line), "none", line);
      b.say("Headline stays typed", await get(w.page, HEAD) === "Here", "Here", await get(w.page, HEAD));
      b.say("nothing stored", kept(st, HEAD) === "Good morning", "Good morning", kept(st, HEAD));
      await w.page.unrouteAll({ behavior: "wait" }); await press(w);
      b.say("the next Save stores it", kept(st, HEAD) === "Here", "Here", kept(st, HEAD));
    });
  });
  run("T327-save-screens-2", "the answer is lost, then Save again", width, async (st, b) => {
    const w = await win(st);
    await seen(w, "lost", async () => {
      let lost = 0;
      await w.page.route(/\/api\/admin\/leadgen\/variants\/[^/]+$/, async r => {
        const q = r.request(); if (q.method() !== "PUT" || lost++) return r.fallback();
        await st.s.ask(new URL(q.url()).pathname, { method: "PUT", headers: q.headers(), body: q.postData() }); return r.abort();
      });
      await put(w.page, HEAD, "Here"); await press(w);
      const line = await look(w.page);
      b.say("set-up: it was stored", kept(st, HEAD) === "Here", "Here", kept(st, HEAD));
      b.say("the line", line.includes(LOST), LOST, line || "no line");
      await press(w);
      b.say("then no line and no sentence about another window", !(await look(w.page)), "no line", await look(w.page) || "no line");
      b.say("sent once", w.writes.length === 1, 1, w.writes.length);
      b.say("stored once", kept(st, HEAD) === "Here" && await get(w.page, HEAD) === "Here", "Here", [kept(st, HEAD), await get(w.page, HEAD)]);
    });
  });
  run("T327-save-screens-3", "another window saved in between", width, async (st, b) => {
    const there = await win(st), here = await win(st);
    await seen(here, "between", async () => {
      await put(there.page, HEAD, "There"); await press(there);
      await put(here.page, HEAD, "Here"); await put(here.page, BOTS, true); await press(here);
      await refusedHere(b, st, here, HEAD, "Here", "There", "both changed");
      b.say("Check for bots stays switched", await get(here.page, BOTS) === true, true, await get(here.page, BOTS));
    });
  });
  for (const how of ["twice at once", "again while one runs"] as const) run("T327-save-screens-4", `pressed ${how}`, width, async (st, b) => {
    const w = await win(st);
    await seen(w, "twice", async () => {
      await put(w.page, HEAD, "Here");
      if (how === "again while one runs") between(st, /\/variants\/[^/]+$/, async () => { await w.page.locator(SAVE).click({ force: true, timeout: 1500 }).catch(() => {}); await w.page.waitForTimeout(300); });
      await press(w, { twice: how === "twice at once" });
      b.say("sent once", w.writes.length === 1, 1, w.writes.length);
      b.say("stored, no line", kept(st, HEAD) === "Here" && !(await look(w.page)), "Here", [kept(st, HEAD), await look(w.page)]);
    });
  });
  run("T327-save-screens-5", "left with something unsaved", width, async (st, b) => {
    const w = await win(st), asked = (w.page as unknown as { asked: string[] }).asked;
    await seen(w, "left", async () => {
      const at = w.page.locator("#" + HEAD.id); await at.click(); await at.fill(""); await at.pressSequentially("Here");
      const tab = (n: string) => w.page.locator("[data-insp-tab-btn]").filter({ hasText: new RegExp(`^\\s*${n}\\s*$`) }).filter({ visible: true }).first();
      await tab("Pages").click(); await tab("Settings").click();
      b.say("another tab and back: still typed", await get(w.page, HEAD) === "Here", "Here", await get(w.page, HEAD));
      b.say("nothing was sent", w.writes.length === 0, 0, w.writes.length);
      const n = asked.length; await w.page.reload({ timeout: 15000 });
      b.say("leaving the page asks first", asked.length > n, "a question", asked.length > n ? "a question" : "none");
      b.say("still as before in the store", kept(st, HEAD) === "Good morning", "Good morning", kept(st, HEAD));
    });
  });
  run("T327-save-screens-6", "a copied funnel and an A/B version keep it", width, async (st, b) => {
    const w = await win(st);
    await seen(w, "copy", async () => {
      await put(w.page, HEAD, "Here"); await put(w.page, SUB, "Under it"); await press(w);
      await st.s.send("POST", `/funnels/${st.funnel}/duplicate`, {});
      const id = copied(st), arm = await versionB(st);
      for (const [what, v] of [["copied funnel", id], ["A/B version", arm]] as const) for (const [r, want] of [[HEAD, "Here"], [SUB, "Under it"]] as const)
        b.say(`${what} keeps ${r.name}`, kept(st, r, v) === want, want, kept(st, r, v));
      await reload(w); await put(w.page, HEAD, "Later"); await press(w);
      const three = [kept(st, HEAD), kept(st, HEAD, id), kept(st, HEAD, arm)];
      b.say("a later Save changes its own version alone", JSON.stringify(three) === JSON.stringify(["Later", "Here", "Here"]), ["Later", "Here", "Here"], three);
    });
  });
});
