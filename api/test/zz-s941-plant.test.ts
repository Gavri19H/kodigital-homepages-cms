import * as S941 from "./helpers/s941";
import { describe } from "vitest";
import { FIND, find, trial, edit, again, choose, saveStyle, agree, compare, drawings, action, reveal, state, unchanged, control, lookWrite, onCanvas, same, type Choice } from "./helpers/dyn-t334-page";
import { answers, check, countRows, dot, line, stands, gone, writes } from "./helpers/dyn-t229-pieces";
import { tab } from "./helpers/t41-stage";
import { expect } from "vitest";
import { EDITOR } from "./helpers/t39-stage";
import { ask, cancel, pick, url, ready, funnelTheme, type Room } from "./helpers/dyn-t334-page";
import { openAt } from "./helpers/dyn-t229-pieces";

async function duplicate(r: Room) {
  const p = await openAt(r.s, EDITOR + "/admin/leadgen/quotes/" + r.quote + "/edit?variant=" + r.east.variants[0].public_id, r.width, "body");
  const east = p.getByText("East", { exact: true }).filter({visible:true}).first();
  await east.waitFor();
  const box = await east.boundingBox();
  check(box,"East",await p.locator("body").innerText());
  const buttons = p.locator("button:visible,a:visible,[role=button]:visible");
  const which = await buttons.evaluateAll((es: any[], b) => es.findIndex(e => {
    const a = e.getBoundingClientRect();
    return a.left >= b.x && a.left < b.x + 340 && Math.abs(a.y + a.height/2 - b.y - b.height/2) < 20 &&
      (/^(⋯|⋮|…|•••|\.\.\.)$/.test(e.innerText.trim()) || /actions|more|menu|options/i.test(e.getAttribute("aria-label") || ""));
  }), box);
  check(which >= 0, "East menu", await buttons.allInnerTexts());
  await buttons.nth(which).click();
  const copy = p.getByText("Duplicate", {exact:true}).filter({visible:true}).first();
  await copy.click();
  await p.getByText("East (copy)",{exact:true}).filter({visible:true}).first().waitFor();
  const q = await r.s.send("GET", "/quotes/" + r.quote);
  const twin = q.funnels.find((x: {funnel_name:string}) => x.funnel_name === "East (copy)");
  check(twin?.public_id, "copy", q.funnels);
  return twin;
}

const rows: [string, string, Choice, Choice][] = [
  ["order:64", "email", ["look", "Underline"], ["box-fill", "Success"]],
  ["order:65", "button", ["look", "Outline"], ["corners", "Square"]],
  ["order:126", "phone", ["look", "Underline"], ["look", "Box only"]],
];

for (const width of [390, 1280]) describe(width + "px", () => {
  for (const [key, kind, give, keep] of rows) {
    const entry = "part-" + kind;
    if (FIND) { find(entry, width); continue; }
    trial(key + " " + kind + " only in East, own choices and double Use", entry, width, async r => {
      const [p, third] = await Promise.all([edit(r), edit(r, "third")]);
      await Promise.all([saveStyle(r, p, give), saveStyle(r, third, keep)]);
      await third.context().close();
      const [before] = await Promise.all([drawings(r), again(r, p)]);
      await agree(r, p, true);
      const [after] = await Promise.all([drawings(r), again(r, p)]);
      compare(r, before, after);
    });
  }
  if (FIND) return;
  trial("T334.1 copy and A/B version inherit East", "part-email", width, async r => {
    const p = await edit(r);
    await saveStyle(r, p, ["look","Underline"]);
    await again(r,p);
    const source = (await onCanvas(r,"first")).view;
    await agree(r,p);
    const copy = await duplicate(r);
    same("copy", source, (await onCanvas(r,"second",copy)).view);
    const fork = await r.s.send("POST", "/variants/" + r.east.variants[0].public_id + "/fork", { arm: { share_bp: 5000, start: true } });
    const id = fork.public_id ?? fork.variant?.public_id;
    check(id, "new A/B version", fork);
    same("new version", source, (await onCanvas(r,"second",r.east,id)).view);
  });
  trial("T334.1 second window cannot overwrite the first", "part-email", width, async r => {
    const p = await edit(r);
    await saveStyle(r, p, ["look","Underline"]);
    await p.reload();
    await p.locator(ready).first().waitFor();
    await pick(p, r.entry, "alternative");
    await saveStyle(r, p, ["look","Label inside"]);
    await again(r,p);
    const other = await openAt(r.s,url(r),width,ready);
    await pick(other, r.entry, "alternative");
    await reveal(other);
    await reveal(p);
    await agree(r,p);
    const before = state(r);
    await (await ask(other)).click();
    expect(await stands(other.getByText(/Changed in another window/).filter({visible:true}))).toBe("");
    unchanged(r,before);
    same("first window won", (await onCanvas(r,"first")).view, (await onCanvas(r,"second")).view);
  });
  trial("T334.1 older quote, funnel and own value in order", "part-email", width, async r => {
    await r.s.send("PUT", "/dyn/r6-m02/part-looks?quote=" + r.quote, { entry:r.entry, look:{ "props.dyn.field_appearance.box_fill":"accent" } });
    const named = async (id: string, ...choices: Choice[]) => {
      const page = await edit(r,id);
      await tab(page, "Content");
      await control(page, r.entry, "question-label", "content").locator("input:visible").first().fill("Work email");
      await tab(page, "Style");
      await saveStyle(r, page, ...choices);
      return page;
    };
    const [p, second, third] = await Promise.all([
      named("first", ["look","Underline"]), named("second"), named("third", ["box-fill","Error"])
    ]);
    await Promise.all([second.context().close(), third.context().close()]);
    const [baseline] = await Promise.all([drawings(r),again(r,p)]);
    await agree(r, p);
    const layered = await drawings(r);
    for (const side of ["canvas","visitor"] as const) {
      const a = baseline[side], b = layered[side];
      const fills = Object.keys(a.second).filter(k => k.endsWith(".backgroundColor") && a.second[k] === "rgb(46, 107, 176)");
      check(fills.length && Object.entries(b.second).some(([k,v]) => k.endsWith(".backgroundColor") && v === "rgb(46, 107, 176)"), side + " East keeps the quote fill", b.second);
      check(Object.keys(b.second).some(k => /\.(border|borderTop|borderBottom|padding)$/.test(k) && b.second[k] !== a.second[k]), side + " East draws Underline", [b.second,a.second]);
      same(side + " East gets both settings", a.first, b.second);
      same(side + " West retains quote alone", a.west, b.west);
    }
    const east = funnelTheme(r).part_looks[r.entry];
    check(!Object.keys(east).some(k => k.endsWith("box_fill")), "East stored its Look alone", east);
    await again(r, p);
    await saveStyle(r, p, ["box-fill","Success"]);
    const [before] = await Promise.all([drawings(r),again(r,p)]);
    await agree(r,p);
    const after = await drawings(r);
    for (const side of ["canvas","visitor"] as const) {
      const a = before[side], b = after[side];
      check(JSON.stringify(a.west).includes("rgb(46, 107, 176)"), "older accent in West", a.west);
      check(JSON.stringify(a.third).includes("rgb(178, 58, 44)"), "own red", a.third);
      check(JSON.stringify(a.first).includes("rgb(14, 124, 58)"), "source green", a.first);
      same(side + " East inherits", a.first, b.second);
      same(side + " West retains quote", a.west, b.west);
      same(side + " own beats both", a.third, b.third);
    }
  });
  trial("T334.1 order:51 Title requires Save before Cancel, Escape and double Use", "part-headline", width, async r => {
    const p = await edit(r);
    const before = state(r), n = writes(p).length, questions = p.asked.length;
    await choose(r, p, ["size", "Large"]);
    expect(await dot(p, true)).toBe("");
    await reveal(p);
    await action(p).click();
    expect(await stands(line(p, "Save the section first, then use its look."))).toBe("");
    expect(await p.getByRole("button", { name: "Use", exact: true }).isVisible()).toBe(false);
    expect(p.asked).toHaveLength(questions);
    expect(writes(p).slice(n)).toEqual([]);
    unchanged(r, before);

    await saveStyle(r, p);
    const funnelWrites = countRows(r.s, "leadgen_funnels");
    await cancel(r, p);
    const saved = state(r), count = writes(p).length;
    const yes = await ask(p);
    await p.keyboard.press("Escape");
    expect(await gone(yes)).toBe("");
    unchanged(r, saved);
    expect(writes(p).slice(count)).toEqual([]);
    expect(funnelWrites()).toBe(0);
    await agree(r, p, true);
    expect(funnelWrites()).toBe(1);
    expect(Object.values(funnelTheme(r).part_looks[r.entry])).toContain("large");
  });
  trial("order:51 unsaved, saved, Use, label and Save", "part-email", width, async r => {
    const p = await edit(r);
    await choose(r, p, ["look", "Underline"]);
    expect(await dot(p, true)).toBe("");
    await reveal(p);
    const before = state(r);
    await action(p).click();
    const yes = p.getByRole("button", { name: "Use", exact: true });
    if (await yes.isVisible()) await yes.click();
    const result = await stands(line(p, "Save the section first, then use its look."));
    unchanged(r, before);
    expect(result).toBe("");
    await saveStyle(r, p);
    await again(r, p);
    await agree(r, p);
    const look = await onCanvas(r, "second");
    await tab(p, "Content");
    const label = control(p, r.entry, "question-label", "content").locator("input:visible").first();
    await label.fill("Work email");
    await saveStyle(r, p);
    await again(r, p);
    await tab(p, "Content");
    expect(await label.inputValue()).toBe("Work email");
    same("look survives label Save", look.view, (await onCanvas(r, "second")).view);
  });
  trial("order:51 section Save still in flight blocks Use", "part-email", width, async r => {
    const mine = (m: string, path: string) => m === "PATCH" && path.endsWith("/sections/" + r.sections.first);
    let a!: Awaited<ReturnType<typeof answers>>;
    const p = await edit(r, "first", async page => { a = await answers(r.s, page, mine); });
    await choose(r, p, ["look", "Underline"]);
    expect(await dot(p, true)).toBe("");
    await reveal(p);
    a.way = "late";
    await p.locator("#lg-section-save").click();
    await p.locator("[data-insp-save-all]:visible").click();
    let loaded!: Promise<unknown>;
    try {
      await expect.poll(() => a.asked[0]?.status, {timeout: 10000}).toBe(200);
      const before = state(r);
      await action(p).click();
      expect(await stands(line(p, "Save the section first, then use its look."))).toBe("");
      unchanged(r,before);
      await S941.slow("late");
      throw Error("S941 PLANTED: the test's own words");
      a.alive();
    } finally {
      loaded = p.waitForEvent("load", { timeout: 15000 });
      loaded.catch(() => {}); // awaited below: a red above keeps its own words
      S941.said("late"); a.release();
    }
    await loaded;
    expect(await dot(p, false, 6000)).toBe("");
    await again(r,p);
    await agree(r,p);
  });
  trial("order:77 refused, then stored with a lost answer and read back once", "part-email", width, async r => {
    let a!: Awaited<ReturnType<typeof answers>>;
    const p = await edit(r, "first", async page => { a = await answers(r.s, page, lookWrite); });
    await saveStyle(r, p, ["look", "Underline"]);
    await again(r, p);
    const before = state(r);
    const refused = line(p, "Not saved. Try again."), lost = line(p, "Save not confirmed. Try again.");
    a.way = "refused";
    await reveal(p);
    await action(p).click();
    await p.getByRole("button", { name: "Use", exact: true }).click();
    expect(await stands(refused)).toBe("");
    unchanged(r, before);
    check(!(await p.locator("body").innerText()).includes("x".repeat(40)), "no server words", a.asked);
    const path = a.asked.at(-1)!.path, count = a.asked.length;
    const reads: string[] = [];
    p.on("request", q => { if (q.method() === "GET") reads.push(new URL(q.url()).pathname); });
    a.way = "lost";
    await agree(r, p);
    expect(await stands(line(p, "Saved for the whole funnel: East."))).toBe("");
    check(reads.some(x => x === path || /part-looks|funnels/.test(x)), "read after lost answer", reads);
    check(a.asked.length === count + 1, "one write, no replay", a.asked);
    expect(await gone(lost)).toBe("");
    same("read back draws the saved look", (await onCanvas(r, "first")).view, (await onCanvas(r, "second")).view);
  });
  trial("order:77 failed write and refused read stay unconfirmed, retry reads before writing", "part-email", width, async r => {
    let a!: Awaited<ReturnType<typeof answers>>;
    const p = await edit(r, "first", async page => {
      a = await answers(r.s, page, lookWrite, () => new Response("x".repeat(200), { status: 503 }));
    });
    await saveStyle(r, p, ["look", "Underline"]);
    await again(r, p);
    const before = state(r), lost = line(p, "Save not confirmed. Try again.");
    const yes = await ask(p), requests: string[] = [];
    let offline = true;
    await p.route(u => u.origin === EDITOR, route => {
      const q = route.request(), path = new URL(q.url()).pathname;
      if (q.method() === "GET" && /part-looks|funnels/.test(path)) {
        requests.push("read " + path);
        if (offline) return route.fulfill({ status: 403, body: "x".repeat(200) });
      } else if (lookWrite(q.method(),path)) requests.push("write " + path);
      return route.fallback();
    });
    a.way = "refused";
    await yes.click();
    expect(await stands(lost)).toBe("");
    check(!(await p.locator("body").innerText()).includes("x".repeat(40)), "no server words", requests);
    unchanged(r,before);
    check(requests[0]?.startsWith("write ") && requests[1]?.startsWith("read "), "failed write then refused read", requests);
    const n = requests.length;
    offline = false;
    await agree(r,p);
    expect(await gone(lost)).toBe("");
    check(requests[n] === requests[1] && requests.slice(n + 1).includes(requests[0]!), "retry reads before writing", requests);
    same("retry draws the saved look", (await onCanvas(r, "first")).view, (await onCanvas(r, "second")).view);
  });
});
