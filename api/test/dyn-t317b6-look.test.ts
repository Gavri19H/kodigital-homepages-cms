import { writeFileSync } from "node:fs";
import { it } from "vitest";
import { js, openEditor, picsDir, quiet, world, PARTS, N, type Ed } from "./helpers/dyn-t226-page";
const log = (...a: unknown[]) => { for (const x of a.map(x => typeof x === "string" ? x : N(x)).join(" ").replace(/\s+/g, " ").match(/.{1,200}/g) ?? []) console.log("T317 " + x); };
const text = (id: string, t: string) => ({ type: "TextBlock", question_id: id, props: { role: "body", text: t } });
const AT = ["top_right", "top_left", "bottom_right", "bottom_left"];
it("T317 look 6", async () => {
  const own = ["part-card", "part-columns", "part-group", "part-grid"], names = [...own, ...PARTS.filter(e => !own.includes(e) && /^part-/.test(e))].slice(0, 14);
  log("names", names);
  const w = await world(names), db = w.s.db as any;
  const rows = () => db.prepare("SELECT rowid AS r, content_json FROM leadgen_sections").all() as any[];
  const rowOf = (q: string) => rows().find(r => (JSON.parse(r.content_json).components ?? []).some((c: any) => c.question_id === q));
  let picture: any; const seek = (c: any) => { if (c?.type === "ImageBlock" && !picture) picture = { ...structuredClone(c), look: undefined }; for (const k of Object.values(c ?? {})) if (k && typeof k === "object") seek(k); };
  for (const r of rows()) seek(JSON.parse(r.content_json));
  const P = (e: string) => w.parts.get(e)!;
  const kinds = own.map(e => JSON.parse(rowOf(P(e).q).content_json).components.find((c: any) => c.question_id === P(e).q).type as string); log("kinds", kinds, "picture", !!picture);
  const above = (kind: string, id: string) => kind === "card" ? { type: "CardPanel", question_id: id, props: { padding: "s" }, children: [1, 2, 3, 4].map(i => text(id + "_" + i, "Line number " + i + " of the card")) }
    : kind === "text" ? text(id, "Above words") : { ...structuredClone(picture), question_id: id };
  const corner = (type: string, id: string, at: string) => ({ type, question_id: id, children: [text(id + "_a", "Overview"), text(id + "_b", "More")],
    props: { ...(type === "Columns" ? { ratio: "50/50" } : type === "GridContainer" ? { columnsMobile: 2, columnsTablet: 2, columnsDesktop: 2, gap: "s", sizing: "auto" } : {}), dyn: { corner: { at } } } });
  const cases: { e: string; what: string; ids: string[] }[] = [];
  const fill = (e: string, what: string, make: (q: string) => any[], ids: (q: string) => string[]) => { const q = P(e).q, r = rowOf(q), c = JSON.parse(r.content_json); c.components = [...make(q), c.components.at(-1)];
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE rowid = ?").run(N(c), r.r); cases.push({ e, what, ids: ids(q) }); };
  let n = 0;
  for (const kind of ["card", "text", "picture"]) for (const type of kinds) { const e = names[n++]; if (!e) continue;
    const id = (q: string, i: number) => i ? "c" + i + "_" + n : q;
    fill(e, type + " under " + kind, q => AT.flatMap((at, i) => [above(kind, "ab" + i + "_" + n), corner(type, id(q, i), at)]), q => AT.map((_, i) => id(q, i))); }
  if (names[12]) fill(names[12], "two in a row under card", q => [above("card", "ab_two"), corner("CardPanel", q, "top_right"), corner("Columns", "second_two", "bottom_right")], q => [q, "second_two"]);
  if (names[13]) fill(names[13], "CardPanel turned under text", q => [...AT].reverse().flatMap((at, i) => [above("text", "ab" + i + "_14"), corner("CardPanel", i ? "c" + i + "_14" : q, at)]), q => [0, 1, 2, 3].map(i => i ? "c" + i + "_14" : q));
  // Widths: part / the nearest part above that is not itself on a corner.
  const widths = (ids: string[], doc: string) => `(()=>{const d=${doc},o=[],up=q=>{const h=d.querySelector('[data-question-id="'+q+'"],[data-lg-dyn-id="'+q+'"]');return h};for(const q of ${N(ids)}){const h=up(q);if(!h){o.push("none");continue}const i=${N(ids)}.indexOf(q);let a=null;for(const x of d.querySelectorAll('[data-question-id^="ab"]')){if(/^ab(\\d|_two)?(_\\d+|_two)?$/.test(x.getAttribute("data-question-id"))&&(x.compareDocumentPosition(h)&4)&&!x.contains(h)&&!x.parentElement.closest('[data-question-id^="ab"]'))a=x}const r=x=>x?Math.round(x.getBoundingClientRect().width*10)/10:"?";o.push(r(h)+"/"+r(a))}return o.join("  ")})()`;
  const canvas = 'document.getElementById("lg-studio-canvas-frame").contentDocument';
  const pic = async (p: any, name: string) => { const d = picsDir(); if (d) writeFileSync(`${d}/${name}.png`, await p.screenshot()); };
  const count = `(()=>{const d=${canvas},w=d.defaultView;window.__w=0;window.__o?.disconnect();const s=[...d.querySelectorAll("style")].filter(s=>/position:absolute!important;inset:auto!important/.test(s.textContent));window.__s=s[0];window.__o=new w.MutationObserver(l=>{window.__w+=l.length});s.forEach(x=>window.__o.observe(x,{childList:true,characterData:true,subtree:true}));return s.length})()`;
  const read = `(()=>window.__w+(window.__s&&window.__s.isConnected?"":" SHEET REPLACED"))()`;
  const device = async (p: Ed, name: string) => { const b = p.locator(`button[aria-label*="${name}" i],button[title*="${name}" i],button:text-is("${name}")`).filter({ visible: true }).first();
    if (!await b.count()) return log("no button", name); await b.click({ timeout: 3000 }).catch((e: any) => log("WIDTH", String(e).slice(0, 120))); };
  try { for (const c of cases) try {
    for (const width of [390, 1280]) { const p = await w.s.open(width, 844) as any;
      try { await p.goto(`https://one.test/lg/${P(c.e).slug}`); await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" }); await p.waitForTimeout(1500); log("PAGE", c.what, width, await js(p, widths(c.ids, "document"))); } finally { await p.context().close(); } }
    const p = await openEditor(w.s, P(c.e), 1280);
    for (const d of ["Phone", "Desktop"]) { await js(p, count); await device(p, d); await p.waitForTimeout(500); await quiet(p); const moved = await js(p, read), sheets = await js(p, count), a = await js(p, widths(c.ids, canvas));
      await p.waitForTimeout(3000); const b = await js(p, widths(c.ids, canvas)); log("CANVAS", c.what, d, a, N(a) === N(b) ? "SAME" : "GREW " + b, "sheets", N(sheets), "writes on switch", N(moved), "in 3 s", N(await js(p, read)));
      if (/^CardPanel .*text|two/.test(c.what)) log("WHY", c.what, d, await js(p, `(()=>{const d=${canvas};const f=e=>e.tagName+"#"+(e.getAttribute("data-question-id")||"")+"."+(e.className+"").slice(0,24)+"="+Math.round(e.getBoundingClientRect().width)+" "+getComputedStyle(e).display+" "+getComputedStyle(e).boxSizing;return ${N(c.ids)}.slice(-2).map(q=>{let h=d.querySelector('[data-question-id="'+q+'"]'),o=[];for(let i=0;h&&i<5;i++,h=h.parentElement)o.push(f(h)+" prev "+(h.previousElementSibling?f(h.previousElementSibling):"-"));return o.join(" < ")}).join(" ## ")+" SHEET "+(window.__s?window.__s.textContent.slice(-700):"")})()`));
      if (/card|CardPanel .*text/.test(c.what)) await pic(p, `canvas-${c.what.replace(/ /g, "-")}-${d}`); }
    await p.context().close();
  } catch (e) { log("STOPPED", c.what, String(e).slice(0, 400)); } } finally { await w.close(); }
}, 1500000);
