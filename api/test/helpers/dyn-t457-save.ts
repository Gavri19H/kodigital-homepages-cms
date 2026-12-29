import { isDeepStrictEqual } from "node:util";
import { loadVariantPages, sectionsFromPages } from "../../src/public/leadgen/resolver";
import { answers, dot, line, stands } from "./dyn-t308-pieces";
import { mine, open, press, reload, save, stored, type Ed, type World, type One, type Width } from "./dyn-t335-late";
import { step } from "./dyn-t457-design";

export type Replies = Awaited<ReturnType<typeof answers>>;
export async function editorWithReplies(w: World, one: One, width: Width) {
  let replies!: Replies;
  const p = await open(w, one, width, async page => { replies = await answers(w.s, page, mine(one)); });
  return { p, replies };
}

// T308 replies are single-use. Use a second real editor for the competing revision.
// Each change must select a value different from the current stored value.
export async function saving(w: World, one: One, width: Width, p: Ed, replies: Replies,
  pick: (t: Ed, n: number) => Promise<void>, check: (t: Ed, n: number) => Promise<void>, red: string[]) {
  const read = async () => (await stored(w, one)).content_json;
  const click = () => press(p, () => replies.asked.length);
  const message = async (text: string) => {
    const issue = await stands(line(p, text));
    if (issue) throw Error("expected “"+text+"” "+issue);
  };
  const clean = async () => {
    const issue = await dot(p, false);
    if (issue) throw Error("expected saved state "+issue);
  };
  for (const mode of ["refused","lost","twice","other"] as const) await step(red, "Save "+mode, async () => {
    await reload(p);
    const prior = await read(), start = replies.asked.length;
    const n = mode === "lost" || mode === "other" ? 1 : 0;
    await pick(p, n);
    if (mode === "other") {
      const second = await open(w, one, width);
      try { await pick(second, 2); await save(second); } finally { await second.context().close(); }
      const newer = await read();
      if (isDeepStrictEqual(newer, prior)) throw Error("second window made no change");
      await click();
      await message("Changed in another window. Copy your change, reload, then save again.");
      if (!isDeepStrictEqual(await read(), newer)) throw Error("overwrote the other window");
      await check(p, n);
      return;
    }
    replies.way = mode === "twice" ? "late" : mode;
    try {
      await click();
      if (mode === "twice") {
        if (replies.asked.length===start) throw Error("first press did not send");
        if (!await p.locator("#lg-section-save").isDisabled()) red.push("Save pending → expected disabled Save");
        await p.locator("#lg-section-save").evaluate((e: HTMLButtonElement) => e.click());
      }
    } finally { replies.release(); }
    if (mode === "refused") {
      await message("Not saved. Try again.");
      if (!isDeepStrictEqual(prior, await read())) throw Error("refusal wrote the draft");
      if (await p.getByText("x".repeat(100)).count()) throw Error("server text visible");
      await check(p, n);
      await save(p);
    } else if (mode === "lost") {
      await message("Save not confirmed. Try again.");
      await check(p, n);
      await p.locator("#lg-section-save").click();
      if (await stands(line(p, "Save not confirmed. Try again.")) === "") throw Error("retry did not clear the unconfirmed line");
    }
    await clean();
    const writes = replies.asked.length - start;
    if (writes !== (mode === "refused" ? 2 : 1)) throw Error(writes+" PATCH requests, expected a single successful write");
    if (isDeepStrictEqual(prior, await read())) throw Error("expected a new revision");
    await reload(p);
    await check(p, n);
  });
}

// Section duplication goes through the CMS. A fork shares the variant's sections (dyn-f-copy).
export async function copies(w: World, one: One, red: string[]) {
  const before = (await stored(w, one)).content_json;
  await step(red, "Duplicate saved section", async () => {
    const copy = await w.s.send("POST", "/sections/"+one.id+"/duplicate", {});
    const after = await w.s.send("GET", "/sections/"+copy.public_id);
    if (!isDeepStrictEqual(before, after.content_json)) throw Error("copied parts differ from saved parts");
  });
  await step(red, "Fork A/B version", async () => {
    const { db, env } = w.s;
    const v = db.prepare("SELECT v.id FROM leadgen_funnel_variants v JOIN leadgen_funnels f ON f.id=v.funnel_id WHERE f.public_id=?").get(one.funnel) as {id:number};
    const fork = await w.s.send("POST", "/variants/"+v.id+"/fork", {});
    const ids = async (id:number) => sectionsFromPages(await loadVariantPages(env.DB, id)).map(x=>x.section.id);
    const a = await ids(v.id), b = await ids(fork.id);
    if (!a.length || !isDeepStrictEqual(a,b) || !isDeepStrictEqual(before, (await stored(w,one)).content_json))
      throw Error("expected the same saved parts in A and B");
  });
}
