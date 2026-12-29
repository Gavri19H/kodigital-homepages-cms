// T343, test builder D: the locks, the sizes and the look, seen from outside. Everything is found by the words on the screen.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { beforeAll } from "vitest";
import { API, EDITOR, editSection, type Locator, type Obj, type Page, type Tab } from "./t39-stage";
import { area, lab, next, nodeFor, panel, ready, selectPart, tabs, text, visible } from "./dyn-t239";
import { check, openAt, settle } from "./dyn-t239-pieces";
import { breakIt, judge, labels, noteBreak, picture, twice, type Finding, type Region } from "./cms-design";

export { API, EDITOR, area, panel, tabs, visible, ready, selectPart };
export const QUESTIONS = ["part-email", "part-choice", "part-number", "part-picture-answers", "part-multi-select", "part-yes-no", "part-dropdown", "part-slider", "part-date", "part-phone", "part-name",
  "part-address", "part-zip", "part-free-text", "part-amount", "part-car", "part-tick-box", "part-question-group", "part-contact"];
export const NAMES = ["Morning", "Evening"];
const file = (name: string, line: string) => { const dir = process.env.DESIGN_PICS; console.log(`${name}: ${line}`); if (dir) { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, name), line + "\n"); } };
export const plant = (after: string, width: number, heard: string) => { console.log(`PLANTED ${width} ${after}: ${heard.slice(0, 200)}`); noteBreak(after, `PLANTED ${width}`, heard.replace(/\s+/g, " ").slice(0, 400)); };
export const note = (words: string) => file("seen-d.txt", words);
/** A step that goes on after its first finding. */
export function steps() {
  const wrong: string[] = [];
  return { wrong, async step(what: string, go: () => Promise<unknown>) {
    try { const s = await go(); if (typeof s === "string" && s) wrong.push(`${what}: ${s}`); } catch (e) { wrong.push(`${what}: ${(e as Error).message.slice(0, 700)}`); } } };
}

/** The sample of every part, its funnel live on a site, and one small live section of our own. */
export function live() {
  const room = lab(), own = { plain: "", warn: "", quote: "" };
  beforeAll(async () => {
    const s = room.s, tags = { activity: "Sample", vertical: "Sample" };
    s.link("one", room.ids.quote, "sample-funnel");
    const goal: Obj = { type: "ButtonAnswerGroup", question_id: "goal", question_key: "goal", internal_field: "goal", answer_type: "enum", props: { label: "Your goal" },
      choices: ["yes", "no"].map(value => ({ label: value, value, analytics_id: "a_" + value })) };
    own.plain = await s.section("Morning plan", [text("line", "A short line"), next()], tags);
    const last = await s.section("Finish", [text("done", "Done"), next()], tags);
    (goal.props as Obj).dyn = { after_answer: { then: "go_to", go_to: { yes: last } } };
    own.warn = await s.section("Evening plan", [text("line2", "A short line"), goal, { ...next(), question_id: "next2" }], tags);
    const made: Obj = await s.send("POST", "/quotes", { quote_name: "Morning", funnel_name: "Morning", activity: "Sample", verticals: ["Sample"], status: "active" });
    const f = made.funnels[0]; own.quote = String(made.public_id ?? made.quote.public_id);
    await s.pages(f.variants[0].public_id, [own.plain, own.warn, last]);
    const { token } = await s.send("GET", `/dyn/looks-move/${f.public_id}/compare`); await s.send("POST", `/dyn/looks-move/${f.public_id}`, { token });
    s.link("one", own.quote, "morning");
    s.db.exec("PRAGMA foreign_keys = OFF");
    s.db.prepare("DELETE FROM leadgen_funnel_variant_sections WHERE section_id = (SELECT id FROM leadgen_sections WHERE public_id = ?)").run(last);
    s.db.prepare("DELETE FROM leadgen_sections WHERE public_id = ?").run(last);
    s.db.exec("PRAGMA foreign_keys = ON");
    await s.section("Money line", [text("money", "Money"), { ...next(), question_id: "next3" }], { activity: "Sample", vertical: "finance" });
    const q: Obj = await s.send("POST", "/quotes", { quote_name: "Money", funnel_name: "Money", activity: "Sample", verticals: ["finance"], status: "active" }); check(q, "second vertical", q);
  }, 60_000);
  return { room, own, plain: (width: number, height?: Page) => openAt(room.s, editSection(own.plain, own.quote), width, ready), warn: (width: number) => openAt(room.s, editSection(own.warn, own.quote), width, ready) };
}
/** A live section of its own whose question fills a field of an offer. */
export async function offerSection(room: ReturnType<typeof lab>, name: string): Promise<string> {
  const s = room.s, tags = { activity: "Sample", vertical: "Sample" }, q = { question_id: "goal", question_key: "goal", internal_field: "goal", answer_type: "enum" };
  const offer: Obj = await s.send("POST", "/offers", { offer_name: "Partner " + name, provider: "Partner " + name, ...tags, conversion_tracking_method: "s2s_postback", placements: ["pl-" + name], calls_provider_api: true, cap_enabled: false, bid_source: "static", offer_type: "cpl", static_bid_value: 12, static_bid_currency: "USD" });
  await s.send("POST", `/offers/${offer.id}/payload-schemas`, { schema_json: { version: 1, root: { type: "object", children: [{ path: "lead.goal", name: "goal", type: "string", required: false, source: "answer", internal_field: "goal" }] } }, carrier_parse_json: { fields: { carrier_name: "Partner", click_url: "{response:link}" } } });
  const id = await s.section("Offer " + name, [text("line", "A short line"), { type: "ButtonAnswerGroup", ...q, props: { label: "Your goal" }, choices: ["run", "walk"].map(value => ({ label: value, value, analytics_id: "a_" + value })) }, next()],
    { ...tags, selected_offers: [offer.id], answer_maps: [{ ...q, offer_id: offer.id, offer_payload_field_path: "lead.goal", provider_expected_type: "string", required_for_offer: false, output_value_map: { run: "R", walk: "W" } }] });
  const made: Obj = await s.send("POST", "/quotes", { quote_name: "Offer " + name, funnel_name: "Offer " + name, activity: "Sample", verticals: ["Sample"], status: "active" }), f = made.funnels[0], quote = String(made.public_id ?? made.quote.public_id);
  await s.pages(f.variants[0].public_id, [id]); const { token } = await s.send("GET", `/dyn/looks-move/${f.public_id}/compare`); await s.send("POST", `/dyn/looks-move/${f.public_id}`, { token }); s.link("one", quote, "offer-" + name);
  return editSection(id, quote);
}
export const nodeOf = nodeFor;

/** Every tab of the panel, each with its folds open. */
export async function eachTab(p: Page, go: (tab: string) => Promise<unknown>, only?: string[]) {
  for (const tab of (await visible(p, tabs).allInnerTexts()).map(t => t.trim())) {
    if (only && !only.includes(tab)) continue;
    const target = visible(p, tabs).filter({ hasText: new RegExp(`^\\s*${tab}\\s*$`) }).first();
    await target.click();
    await settle(p);
    check(await target.getAttribute("aria-selected") === "true", "open tab " + tab, await target.getAttribute("aria-selected"));
    await go(tab);
  }
}
/** Folds opened by a press on their line, lists of answers too; small menus and emoji stay shut. */
export async function openFolds(p: Page) {
  for (let i = 0; i < 60; i++) {
    const pressed = await area(p).evaluate((root: any) => {
      const next = [...root.querySelectorAll("details:not([open]) > summary, button[aria-expanded=false]:is([data-insp-fold],[data-fold],[data-design=fold])")].find((e: any) => e.checkVisibility() && e.offsetHeight && !e.dataset.t343f &&
        !e.closest("[role=menu], .builder-menu") && !/emoji|^\W*$/i.test((e.title || e.ariaLabel || e.innerText).trim())) as any;
      if (!next) return false; next.dataset.t343f = "1"; next.click(); return true; });
    if (!pressed) break;
  }
  // On phones the inspector follows Layers and the canvas. Resetting every
  // ancestor to zero sends the tabs below the viewport again.
  await settle(p);
  await visible(p, tabs).first().evaluate(e => e.scrollIntoView({ block: "center", behavior: "instant" }));
  await settle(p);
}
export interface Lock { at: string; emoji: boolean; colour: string; gap: number; middle: number; spoken: string; button: string }
/** Each ‘Unlock…’ in sight with the sign before it, and the colours of the panel's other signs. */
export function readLocks(p: Page): Promise<{ locks: Lock[]; signs: string[]; emoji: string[] }> {
  return area(p).evaluate((root: any) => {
    const w = root.ownerDocument.defaultView, box = (e: any) => e.getBoundingClientRect(), drawn = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && box(e).width > 1;
    const clear = (c: string) => !c || c === "none" || /, 0\)$/.test(c);
    const ink = (e: any) => { const all = e.matches("svg") ? [e, ...e.querySelectorAll("*")] : [e];
      for (const x of all) { const c = w.getComputedStyle(x); if (e.matches("svg")) { if (x !== e || !x.children.length) { if (!clear(c.stroke)) return c.stroke; if (!clear(c.fill)) return c.fill; } } else return c.color; } return w.getComputedStyle(e).color; };
    const words = (e: any) => (e.innerText ?? e.textContent ?? "").trim(), isEmoji = (t: string) => /\p{Extended_Pictographic}/u.test(t) && /[\u{1F300}-\u{1FAFF}]/u.test(t);
    const press = [...root.querySelectorAll("button, a, [role=button]")].filter((b: any) => drawn(b) && /^\W*Unlock…$/.test(words(b)));
    const leaf = [...root.querySelectorAll("*")].filter((e: any) => drawn(e) && !e.closest("svg *") && (e.matches("svg, img") || !e.children.length && words(e).length > 0 && words(e).length <= 3 && !/[\p{L}\p{N}]/u.test(words(e))));
    const used = new Set<any>();
    const locks = press.map((b: any) => { const r = box(b), mid = r.top + r.height / 2, inside = leaf.find((e: any) => b.contains(e));
      const near = leaf.filter((e: any) => !b.contains(e) && box(e).right <= r.left + 1 && r.left - box(e).right < 40 && Math.abs(box(e).top + box(e).height / 2 - mid) < 16).sort((a: any, c: any) => box(c).right - box(a).right)[0] ?? inside;
      let up = b; while (up.parentElement !== root && words(up).replace(/Unlock.*|\W/g, "").length < 2) up = up.parentElement;
      const at = words(up).replace(/\s+/g, " ").slice(0, 60); if (!near) return { at, emoji: false, colour: "no sign", gap: -99, middle: 99, spoken: "", button: words(b) };
      used.add(near); near.setAttribute("data-t343-sign", ""); const n = box(near), holder = near.closest("[aria-label], [title], [role=img]");
      return { at, emoji: isEmoji(words(near)), colour: isEmoji(words(near)) ? "emoji" : ink(near), gap: Math.round((r.left - n.right) * 10) / 10, middle: Math.round((n.top + n.height / 2 - mid) * 10) / 10,
        spoken: holder && root.contains(holder) ? holder.getAttribute("aria-label") || holder.getAttribute("title") || words(near) : words(near), button: words(b) }; });
    const signs = [...new Set(leaf.filter((e: any) => !used.has(e) && !e.closest("button, [role=button], select, input") && !/^[·:,.*+–-]+$/.test(words(e))).map(ink))] as string[];
    for (const s of root.querySelectorAll("summary")) if (drawn(s)) { const c = w.getComputedStyle(s, "::after").color; if (c && !signs.includes(c)) signs.push(c); }
    return { locks, signs, emoji: [...new Set([...root.querySelectorAll("*")].filter((e: any) => drawn(e) && !e.children.length && /🔒|🔓/u.test(e.textContent)).map((e: any) => e.textContent.trim().slice(0, 40)))] as string[] };
  });
}
export function lockFaults(where: string, saw: Awaited<ReturnType<typeof readLocks>>): string[] {
  return [...saw.emoji.length ? [`${where}: an emoji lock stands there: ${saw.emoji.join(", ")}`] : [], ...saw.locks.flatMap(l => [
    l.emoji || l.colour === "no sign" ? `${where}, ${l.at}: the lock is ${l.emoji ? "an emoji" : "missing"}` : saw.signs.includes(l.colour) ? "" : `${where}, ${l.at}: the lock is ${l.colour}, the other signs are ${saw.signs.join(" / ")}`,
    Math.abs(l.gap - 6) <= 1 ? "" : `${where}, ${l.at}: ${l.gap} px between lock and ${l.button}, asked 6`,
    l.colour === "no sign" || l.spoken === "Locked" ? "" : `${where}, ${l.at}: the lock is spoken ‘${l.spoken}’, asked ‘Locked’`,
    Math.abs(l.middle) <= 1 ? "" : `${where}, ${l.at}: the lock's middle stands ${l.middle} px off its button's`].filter(Boolean))];
}
/** What stands at ‘Saves to’ besides its name, its box, its lock and ‘Unlock…’. */
export function savesTo(p: Page): Promise<string[]> {
  return area(p).evaluate((root: any) => { const drawn = (e: any) => e.checkVisibility() && e.getBoundingClientRect().height > 1, own = (e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").trim();
    return [...root.querySelectorAll("*")].filter((e: any) => drawn(e) && own(e) === "Saves to").map((name: any) => {
      let row = name; while (row.parentElement !== root && !row.querySelector("input, select")) row = row.parentElement;
      // A group can contain several named fields. Their own labels aren't help text.
      return [...row.querySelectorAll("*")].filter((e: any) => drawn(e) && own(e) && !(e.control && row.contains(e.control) && drawn(e.control)) && !e.closest("button, select, option, svg") && own(e) !== "Saves to" && !/^🔒$/u.test(own(e)) && !/answer\d+/.test(own(e))).map(own).join(" | "); }); });
}
export type Sizes = Record<string, Record<string, string>>;
/** Kinds of things in the open tab, each measure with the first place it was seen at. */
export function sizes(p: Page): Promise<Sizes> {
  return area(p).evaluate((root: any) => {
    const w = root.ownerDocument.defaultView, out: Record<string, Record<string, string>> = { names: {}, boxes: {}, folds: {}, "gap name to box": {}, "gap fold to fold": {} };
    const box = (e: any) => e.getBoundingClientRect(), drawn = (e: any) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && box(e).width > 1 && box(e).height > 1 && !e.closest("[role=menu], [data-insp-funnel-pick]"), px = (n: number) => String(Math.round(n));
    const add = (kind: string, what: string, at: string) => { out[kind]![what] ??= at.replace(/\s+/g, " ").trim().slice(0, 40); };
    const fields = [...root.querySelectorAll("input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=color]):not([type=range]), select, textarea")].filter(drawn) as any[];
    const own = (e: any) => [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").trim();
    /** The last text line of e's own words before f: the whole line, not its letters and not e's box, which holds f too when e wraps it. */
    const line = (e: any, f?: any) => { const words = [...e.childNodes].filter((n: any) => n.nodeType === 3 && n.data.trim() && (!f || n.compareDocumentPosition(f) & 4)).pop(); if (!words) return null;
      const range = root.ownerDocument.createRange(); range.selectNodeContents(words); const r = ([...range.getClientRects()] as any[]).filter(r => r.width > 0).pop(); if (!r) return null;
      const high = parseFloat(w.getComputedStyle(e).lineHeight) || r.height, mid = r.top + r.height / 2; return { top: mid - high / 2, bottom: mid + high / 2 }; };
    for (const e of [...root.querySelectorAll("label, legend, .form-label")].filter((e: any) => drawn(e) && own(e)) as any[]) { const c = w.getComputedStyle(e); add("names", `${c.fontSize}/${c.fontWeight} ${c.color}`, own(e));
      // A name that wraps its box is measured to that box, never to the next one; one that wraps a tick or a colour names no box below it.
      const inside = fields.find(f => e.contains(f)); if (!inside && e.querySelector("input, select, textarea")) continue; const name = line(e, inside); if (!name) continue;
      const f = [...inside ? [inside] : fields].find(f => box(f).top >= name.bottom - 2 && box(f).top - name.bottom < 24 && Math.abs(box(f).left - box(e).left) < 3); if (!f) continue;
      const between = [...root.querySelectorAll("*")].some((x: any) => { if (x === e || x === f || !own(x) || !drawn(x)) return false; const l = line(x, f); return !!l && l.top >= name.bottom - 2 && l.bottom <= box(f).top + 2; });
      if (!between) add("gap name to box", px(box(f).top - name.bottom), own(e)); }
    for (const e of fields) { const c = w.getComputedStyle(e); if (c.borderTopWidth === "0px") continue; add("boxes", `${e.matches("textarea") ? "long" : px(box(e).height)} high, ${c.fontSize}, corner ${c.borderRadius}, line ${c.borderTopColor}`, e.labels?.[0]?.innerText || e.getAttribute("aria-label") || e.placeholder || e.tagName); }
    const folds = [...root.querySelectorAll("details > summary")].filter(drawn) as any[];
    folds.forEach((e, i) => { const c = w.getComputedStyle(e); add("folds", `${px(box(e).height)} high, ${c.fontSize}/${c.fontWeight}`, e.innerText); const n = folds[i + 1]; if (n && !e.parentElement.open && e.parentElement.parentElement === n.parentElement.parentElement && e.parentElement.nextElementSibling === n.parentElement) add("gap fold to fold", px(box(n).top - box(e).bottom), e.innerText); });
    return out; });
}
/** Plant: the first name that wraps its box gets a gap of so many px (none there: one is put in). Gives the name. */
export function wrappedGap(p: Page, gap: number): Promise<string> {
  return area(p).evaluate((root: any, gap: number) => { const text = (e: any) => [...e.childNodes].find((n: any) => n.nodeType === 3 && n.data.trim()), field = (e: any) => e.querySelector("input:not([type=checkbox]):not([type=radio]):not([type=hidden]):not([type=color]):not([type=range]), select, textarea");
    let e = [...root.querySelectorAll("label")].find((e: any) => text(e) && field(e) && field(e).checkVisibility() && field(e).getBoundingClientRect().height > 1) as any;
    if (!e) { e = root.ownerDocument.createElement("label"); e.append("Planted name", root.ownerDocument.createElement("input")); root.prepend(e); }
    const f = field(e); text(e).after(f); for (const [k, v] of [["display", "block"], ["padding", "0"]]) e.style.setProperty(k, v, "important"); for (const [k, v] of [["display", "block"], ["position", "static"], ["margin", `${gap}px 0 0`]]) f.style.setProperty(k, v, "important");
    // The line exactly as high as its letters: the browser rounds letters inside a higher line up to 1 px off its middle, and the planted gap would read as 17 or 19.
    { const range = root.ownerDocument.createRange(); range.selectNodeContents(text(e)); e.style.setProperty("line-height", `${range.getClientRects()[0].height}px`, "important"); }
    return [...e.childNodes].filter((n: any) => n.nodeType === 3).map((n: any) => n.data).join(" ").replace(/\s+/g, " ").trim().slice(0, 40); }, gap);
}
/** What stands in none of the finished panels: both numbers. Gaps may differ by 1 px. */
export function sizeFaults(where: string, saw: Sizes, good: Sizes): string[] {
  return Object.entries(saw).flatMap(([kind, all]) => Object.entries(all).filter(([v]) => { const known = Object.keys(good[kind] ?? {});
    return known.length && !known.includes(v) && !(kind.startsWith("gap") && known.some(k => Math.abs(+k - +v) <= 1)); }).map(([v, at]) => `${where}: ${kind} ${v} (${at}); finished panels: ${Object.keys(good[kind]!).join(" ; ")}`));
}

/** Marks the window, bar or page around words, so that the shared design check can judge it. */
export const markWindow = (p: Page): Promise<string> => p.evaluate(`(() => { document.querySelectorAll("[data-t343d]").forEach(e => e.removeAttribute("data-t343d"));
  const b = [...document.querySelectorAll("button")].find(e => e.checkVisibility() && e.innerText.trim() === "Save for all"); if (!b) return "";
  let e = b; for (; e.parentElement !== document.body; e = e.parentElement) if (e.matches("dialog, [role=dialog], [role=alertdialog]") || getComputedStyle(e).boxShadow !== "none" && e.innerText.includes("Cancel") && e.innerText.length > 40) break;
  e.setAttribute("data-t343d", ""); return e.innerText.replace(/\\s+/g, " "); })()`) as Promise<string>;
export const wide = (p: Page): Promise<string> => p.evaluate(`(() => { const d = document.documentElement, cut = [...document.querySelectorAll("button, input, select, h1, [role=dialog] *")].filter(e => e.checkVisibility() && e.getBoundingClientRect().width > 1 && e.getBoundingClientRect().height > 1 && !e.closest("iframe") && e.getBoundingClientRect().right > innerWidth + 1).map(e => (e.innerText || e.ariaLabel || e.tagName).trim().slice(0, 30));
  return d.scrollWidth > innerWidth + 1 ? "the page is " + d.scrollWidth + " wide in a window of " + innerWidth + ": " + cut.slice(0, 5).join(", ") : ""; })()`) as Promise<string>;

/** Puts html into the page for a plant, and takes it out again. */
export const putIn = (p: Page, root: string, html: string) => p.evaluate(`(() => { const e = document.createElement("div"); e.id = "t343-fault"; e.innerHTML = ${JSON.stringify(html)}; document.querySelector(${JSON.stringify(root)}).prepend(e); })()`);
export const takeOut = (p: Page) => p.evaluate(`document.querySelector("#t343-fault").remove()`);
/** Changes words that stand in the page; `wordsBack` puts them back. Says how many were changed. */
export const otherWords = (p: Page, root: string, from: string, to: string) => p.evaluate(`(() => { const all = []; for (const r of document.querySelectorAll(${JSON.stringify(root)})) { const walk = document.createTreeWalker(r, 4); for (let n; (n = walk.nextNode());) if (n.data.includes(${JSON.stringify(from)}) && !n.parentElement.closest("script, style")) all.push([n, n.data]); }
  for (const [n, was] of all) n.data = was.replaceAll(${JSON.stringify(from)}, ${JSON.stringify(to)}); window.__t343w = all; return all.length; })()`) as Promise<number>;
export const wordsBack = (p: Page) => p.evaluate(`for (const [n, was] of window.__t343w) n.data = was`);
/** Words on the canvas that a visitor never sees (names of parts, hints for the editor). */
export const canvasWords = (p: Page) => p.evaluate(`(() => { const seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().height > 1, docs = [...document.querySelectorAll(".studio-cell-canvas iframe")].filter(seen).map(f => f.contentDocument).filter(Boolean);
  return docs.flatMap(d => [...d.querySelectorAll("[data-lg-editor-only], [data-admin-preview-hint]")]).filter(seen).map(e => e.innerText.trim()).filter(Boolean); })()`) as Promise<string[]>;

const FAULTS: [string, string][] = [
  ["Words", "<div>Here is an explanation of how to choose the settings for this particular part of your design.</div>"],
  ["Controls", '<input type="range" style="display:block!important;width:120px!important;height:20px!important;opacity:1!important">'],
  ["Look", '<button style="background:#ff7700!important">Wrong</button>'],
  ["Phone and computer", '<div style="position:absolute!important;left:2400px!important;width:90px!important">Past edge</div>']];
/** A finding without the name of the thing it was seen on. */
export const kindOf = (f: Finding) => `${f.rule}: ${f.says.replace(/: [^:]*$/, "")}`;
/** Each answer owns its saved value and More menu. Duplicates within a row still count. */
async function onePlace(p: Page, root: string) {
  const names = await labels(p, root);
  if (root === panel) {
    const rowLabels = await area(p).evaluate((el: any) => [...el.querySelectorAll("[data-choice-row], [data-other-row]")].flatMap((row: any, index) =>
      [...row.querySelectorAll("label[data-value-label], [data-answer-more] > summary")].filter((label: any) => label.checkVisibility() &&
        (label.matches("summary") || row.contains(label.control) && label.control.matches("[data-choice-field=value]")))
        .map((label: any) => ({ name: label.textContent.trim() as string, index }))));
    for (const { name, index } of rowLabels) {
      const at = names.indexOf(name);
      if (at !== -1) names[at] = `Answer ${index + 1} ${name}`;
    }
  }
  return twice(names);
}
/** The picture first, then the shared check on the region, then a fault for each rule it measures. `old`: faults of the start version the page of the order doesn't name. */
export async function look(p: Page, screen: string, region: Region, old: RegExp[], plants = true, finished: string[] = []): Promise<string[]> {
  const width = p.viewportSize()!.width, bad: string[] = [];
  await picture(p, screen).catch(async e => { bad.push(`picture: ${(e as Error).message}`); const dir = process.env.DESIGN_PICS; if (dir) await p.screenshot({ path: join(dir, `${screen}-${width}.png`) }); });
  const found: Finding[] = [...await judge(p, region), ...await onePlace(p, region.root)];
  for (const f of found) { const says = `${f.rule}: ${f.says}`; if (old.some(o => o.test(`${screen} | ${says}`)) || finished.includes(kindOf(f))) file("old.txt", `${screen} ${width} | ${says}`); else bad.push(says); }
  if (screen === "panel-choice-lock") {
    const field = area(p).locator("[data-choice-row] label[data-value-label]:visible").first();
    await field.evaluate((label: any) => {
      const copy = label.ownerDocument.createElement("div"), name = label.cloneNode(true), input = label.control.cloneNode();
      copy.id = "t343-fault";
      name.htmlFor = input.id = "t343-duplicate-value";
      copy.append(name, input);
      label.parentElement.after(copy);
    });
    const red = (await onePlace(p, region.root)).find(f => f.says.includes("fixed value") && !found.some(old => old.says === f.says));
    await takeOut(p);
    if (red) plant("One place, doubled value in one answer", width, red.says);
    else bad.push("the check missed a doubled value in one answer");
  }
  if (plants) {
    for (const [rule, html] of FAULTS) { const at = rule === "Phone and computer" ? "body" : region.root;
      if (!await breakIt(p, region, rule, `${screen} PLANTED ${width}`, `(() => { const e = document.createElement("div"); e.id = "t343-fault"; e.innerHTML = ${JSON.stringify(html)}; document.querySelector(${JSON.stringify(at)}).prepend(e); })()`, `document.querySelector("#t343-fault").remove()`)) bad.push(`the check missed the planted fault for ${rule}`); }
    // One place: a control that stands twice in the page. Minimal: something that ends far under the window. Clear: the whole part of the page is missing.
    await putIn(p, region.root, '<label>Planted name<input></label><label>Planted name<input></label>'); const red = (await onePlace(p, region.root)).find(f => f.says.startsWith("planted name")); await takeOut(p);
    if (red) noteBreak("One place", `${screen} PLANTED ${width}`, red.says); else bad.push("the check missed the planted doubled control for One place");
    // Growing the bar in flow lets scroll anchoring move the entire fault above the viewport.
    if (!await breakIt(p, { ...region, fits: true }, "Minimal", `${screen} PLANTED ${width}`, `(() => { const e = document.createElement("div"); e.id = "t343-fault"; e.style.cssText = "position:fixed!important;top:calc(100vh + 3000px)!important;left:0!important"; e.innerHTML = "<button>Low</button>"; document.querySelector(${JSON.stringify(region.root)}).append(e); })()`, `document.querySelector("#t343-fault").remove()`)) bad.push("the check missed the planted fault for Minimal");
    const five = await p.evaluate(`(() => { const now = [...document.querySelectorAll("[role=tab]")].filter(e => e.checkVisibility()).map(e => e.innerText.trim()); return ["Screens", "Look", "Logic", "Data", "Launch"].filter(n => now.includes(n)); })()`) as string[];
    if (five.length > 2) bad.push(`Funnel editor: its tabs stand on this screen: ${five.join(", ")}`); else noteBreak("Funnel editor", `${screen} NOT HERE ${width}`, "no fault planted: the five tabs of the funnel editor don't belong to this screen, and don't stand there");
    const here = JSON.stringify(region.root); // a window is only unmarked: taken out and put back it would no longer lie on top
    if (!await breakIt(p, region, "Clear", `${screen} PLANTED ${width}`, `window.__t343 = [...document.querySelectorAll(${here})].map(e => { if (e.hasAttribute("data-t343d")) { e.removeAttribute("data-t343d"); return () => e.setAttribute("data-t343d", ""); } const mark = document.createComment("t343"); e.replaceWith(mark); return () => mark.replaceWith(e); }), 0`, `window.__t343.forEach(back => back()), 0`)) bad.push("the check missed the planted fault for Clear");
  }
  return bad;
}
/** Bar on top, Layers, canvas and panel: where they stand at this width. */
export function layout(p: Page): Promise<{ bar: number[]; layers: number[]; canvas: number[]; panel: number[]; save: string }> {
  return p.evaluate(`(() => { const r = s => { const e = [...document.querySelectorAll(s)].find(e => e.checkVisibility()); if (!e) return []; const b = e.getBoundingClientRect(); return [b.left, b.top + scrollY, b.width].map(Math.round); };
    const s = [...document.querySelectorAll("button")].find(e => e.checkVisibility() && e.innerText.trim() === "Save"); const c = s && getComputedStyle(s);
    return { bar: r("[data-studio-topbar]"), layers: r(".studio-cell-library"), canvas: r(".studio-cell-canvas"), panel: r(".studio-cell-inspector"), save: s ? [Math.round(s.getBoundingClientRect().height), c.fontSize, c.borderRadius].join(" ") : "no Save" }; })()`) as any;
}
export type { Locator, Tab };
