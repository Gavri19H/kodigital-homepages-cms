// @ts-nocheck
import { it } from "vitest";
import { mkdirSync } from "node:fs";
import { PARTS, world, openEditor, reload, style, readRow, choose, canvas, measure, visit, drag, js, frames, panel, phone } from "./dyn-t308-page";
import { saveSection } from "./dyn-look-section-save";
const DIR = process.env.HAND_PICTURES ?? "/tmp/hand-pictures";
const say = t => process.stdout.write(`H | ${t}\n`), R = Math.round, J = JSON.stringify;
const flat = b => b ? `${R(b.width * 10) / 10}x${R(b.height * 10) / 10} at ${R(b.x)},${R(b.y)} col ${R(b.column)} win ${b.page}${b.peer ? " neighbour " + b.peer.map(R).join(",") : ""}` : "none";
const ones = (o, depth = 0, got = []) => { if (!o || typeof o !== "object" || depth > 2) return got; if (o.edit && o.slug && o.q) { got.push(o); return got; } for (const v of o instanceof Map ? o.values() : Object.values(o)) ones(v, depth + 1, got); return got; };
// ways: [entry pattern, axis, words]; the word "Custom" is followed by a drag of the edge
export function hand(ways, width) { for (const [pattern, axis, list] of ways) it(`${pattern} ${axis} ${width}`, async () => {
  const entry = PARTS.find(e => pattern.test(e)); if (!entry) { say(`${pattern} | no such part in ${PARTS.join(",")}`); return; }
  mkdirSync(DIR, { recursive: true });
  const w = await world([entry]), s = typeof w.open === "function" ? w : Object.values(w).find(v => v && typeof v.open === "function"), all = ones(w).filter(o => o.entry === entry);
  say(`${entry}:${width} | stage | keys ${Object.keys(w).join(",")} | ones ${J(all).slice(0, 600)}`);
  try { for (const [k, one] of all.entries()) { let p, n = 0, sent = "";
    const tag = `${entry}${k ? "-" + k : ""}-${axis}-${width}`, name = `${entry}${k ? "#" + k : ""}:${width}`;
    const step = async (what, run) => { const t = Date.now(); try { const got = await run(); say(`${name} | ${what} | ${got ?? ""} | ${Date.now() - t}ms`); return true; } catch (e) { say(`${name} | ${what} | FAILED ${String(e.message ?? e).replace(/\s+/g, " ").slice(0, 350)}`); return false; } };
    const shot = (q, what) => q.screenshot({ path: `${DIR}/${tag}-${String(++n).padStart(2, "0")}-${what.replace(/\W+/g, "_")}.jpg`, type: "jpeg", quality: 60 }).catch(e => say(`${name} | picture ${what} | FAILED ${String(e.message).slice(0, 100)}`));
    const pic = async what => { const r = await readRow(p, axis).catch(() => null);
      await js(p, `(()=>{const e=[...document.querySelectorAll("${panel} span,${panel} label")].find(e=>e.checkVisibility()&&e.innerText?.trim()===${J(r?.label ?? "Height")});e?.scrollIntoView({block:"center",behavior:"instant"})})()`).catch(() => {}); await frames(p); await shot(p, what);
      if (width === 390) { await js(p, `document.querySelector("${phone}").scrollIntoView({block:"start",behavior:"instant"})`).catch(() => {}); await frames(p); await shot(p, what + "_canvas"); } };
    const row = async () => { const r = await readRow(p, axis); return `'${r.label}' says '${r.picked}' of [${r.names.join("/")}]`; };
    const cv = async () => { const o = []; for (const m of width === 390 ? ["Desktop", "Phone"] : ["Phone", "Desktop"]) o.push(`${m} ` + await canvas(p, one, m).then(flat, async e => `(did not settle: ${String(e.message).split("\n")[0].slice(0, 90)}) ` + await measure(p, one, true).then(flat, x => String(x.message).slice(0, 80)))); return "canvas " + o.join(" ; "); };
    const page = what => step(`page ${what}`, async () => { const q = await s.open(width, width === 390 ? 844 : 900); try { const b = await visit(q, one, width); await shot(q, `page_${what}`); return flat(b); } finally { await q.context().close().catch(() => {}); } });
    const save = what => step(`save ${what}`, async () => { sent = ""; const seen = new Set(); let on = true, t = Date.now();
      const watch = (async () => { while (on) { const x = await p.evaluate(`(document.body.innerText.match(/[^\\n]*(Saved|Saving|Nothing to save|not saved|Could not|Unsaved)[^\\n]*/gi)||[]).map(x=>x.trim().slice(0,60))`).catch(() => []); x.forEach(v => seen.add(v)); await new Promise(r => setTimeout(r, 80)); } })();
      const end = await saveSection(p).then(() => "Save ended", e => "Save helper stopped: " + String(e.message).replace(/\s+/g, " ").slice(0, 160)); t = Date.now() - t; await new Promise(r => setTimeout(r, 400)); on = false; await watch; await shot(p, `saved_${what}`);
      return `${end} after ${t}ms; words seen [${[...seen].join(" / ")}]; sent ${sent || "nothing"}`; });
    const again = what => step(`reload ${what}`, async () => { await reload(p); await style(p, one.q); const r = await row(), c = await cv(); await pic(`reloaded_${what}`); return `${r}; ${c}`; });
    try { await page("before"); p = await openEditor(s, one, width);
      p.on("request", r => { if (r.method() === "GET" || !/\/admin\//.test(r.url())) return; let d = r.postData() ?? ""; try { d = decodeURIComponent(d.replace(/\+/g, " ")); } catch {} const m = [...new Set(d.replace(/\\"/g, '"').match(/"[\w.-]*(height|width|size|span)[\w.-]*":("[^"]*"|\{[^}]*\}|[^,}]*)/gi) ?? [])].join(" ").slice(0, 400); sent += `${r.method()} ${new URL(r.url()).pathname.split("/").slice(-2).join("/")} ${d.length}ch {${m}} `; if (sent.length > 1500) sent = sent.slice(-1500); });
      await step("open", async () => { await style(p, one.q); const r = await row(), c = await cv(); await pic("open"); return `${r}; ${c}`; });
      for (const word of list) {
        if (word === "Beside") await step("press Beside next part", async () => { const got = await js(p, `(()=>{const l=[...document.querySelectorAll("${panel} *")].find(e=>e.children.length===0&&/^Beside next part/.test(e.textContent.trim())&&e.checkVisibility());if(!l)return "no such row";let r=l;while(r&&!r.querySelector("button,select,input,[role=switch]"))r=r.parentElement;const c=[...r.querySelectorAll("button,select,input,[role=switch]")].filter(e=>e.checkVisibility());const words=c.map(e=>e.tagName+":"+(e.options?[...e.options].map(o=>o.text).join("/"):e.innerText||e.type)+":"+(e.getAttribute("aria-pressed")??e.getAttribute("aria-checked")??e.checked??""));const b=c.find(e=>/^(Yes|On|Beside)/.test(e.innerText||""))??c.find(e=>e.matches("input[type=checkbox],[role=switch]"))??c.at(-1);b.scrollIntoView({block:"center"});b.click();return words.join(" , ")+" -> clicked "+(b.innerText||b.type)})()`); await frames(p); await p.waitForTimeout(700); const r = await row(), c = await cv(); await shot(p, "pressed_Beside"); return `${got}; ${r}; ${c}`; });
        else if (word === "Pull") await step("pull the bar's edge up", async () => { await choose(p, axis, "Custom"); await cv(); await js(p, `document.querySelector("${phone}").scrollIntoView({block:"end",behavior:"instant"})`); await frames(p);
          const at = () => js(p, `(()=>{const f=document.querySelector("${phone}"),d=f.contentDocument,F=f.getBoundingClientRect(),k=F.width/d.defaultView.innerWidth,e=[...d.querySelectorAll("*")].find(e=>getComputedStyle(e).position==="fixed"&&e.getBoundingClientRect().height>20&&e.innerText?.includes("Overview"));if(!e)return null;const b=e.getBoundingClientRect();return {x:F.left+k*(b.left+b.width/2),y:F.top+k*b.top,top:b.top,h:b.height,win:d.defaultView.innerHeight,k}})()`);
          const a = await at(); if (!a) return "no fixed bar found on the canvas"; await p.mouse.move(a.x, a.y + 9); await p.mouse.down(); for (let i = 1; i <= 12; i++) { await p.mouse.move(a.x, a.y + 9 - i * 14); await p.waitForTimeout(20); } await shot(p, "pulling"); await p.mouse.up(); await p.waitForTimeout(700); const b = await at(), r = await row(); await pic("pulled"); return `bar before ${J(a)} after ${J(b)}; ${r}`; });
        else await step(`press ${word}`, async () => { let real = word; if (word === "Custom") real = (await readRow(p, axis)).names.find(x => x.startsWith("Custom")) ?? word; await choose(p, axis, real); const r = await row(), c = await cv(); await pic(`pressed_${word}`); return `${r}; ${c}`; });
        if (word === "Custom") await step("drag the edge", async () => { const d = await drag(p, one); const r = await row(), c = await measure(p, one, true).then(flat); await pic("dragged"); return `drag gave ${J(d)?.slice(0, 300)}; ${r}; canvas ${c}`; });
        await save(word); await again(word); await page(word);
      }
    } catch (e) { say(`${name} | stopped | ${String(e.message ?? e).slice(0, 300)}`); } finally { await p?.context().close().catch(() => {}); } }
  } finally { await (s.close ?? w.close)?.call(s.close ? s : w); }
}, 280000); }
