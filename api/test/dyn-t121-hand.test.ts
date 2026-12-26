// T121 by hand: reads Look, Themes of the version before off the running page. Never part of the final test.
import { mkdirSync, writeFileSync } from "node:fs";
import { it } from "vitest";
import { F12, startWorld } from "./helpers/dyn-t121-world";
const DIR = process.env.HAND_PICTURES ?? "/tmp/t121"; mkdirSync(DIR, { recursive: true });
const READ = String.raw`(() => { const seen = e => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) && e.getBoundingClientRect().width > 0;
  const out = []; const walk = (e, d) => { if (!seen(e) && !e.matches("option") || e.matches("script, style, svg, path")) return;
    const own = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim(), r = e.getBoundingClientRect();
    if (e.matches("select")) { out.push(" ".repeat(d) + "SELECT " + at(e) + " value=" + e.value + " options=" + JSON.stringify([...e.options].map(o => [o.value, o.text]))); return; }
    if (own || e.matches("input, textarea, button, a, details, iframe, [role], section, fieldset")) out.push(" ".repeat(d) + e.tagName.toLowerCase() + " " + at(e) + (e.value !== undefined && e.matches("input, textarea") ? " type=" + e.type + " value=" + e.value + " ph=" + e.placeholder : "") + (own ? " :: " + own.slice(0, 160) : "") + " @" + [r.left, r.top, r.width, r.height].map(Math.round).join(","));
    for (const c of e.children) walk(c, d + 1); };
  const at = e => [...e.attributes].filter(a => !/^(style|d|viewBox|src|srcdoc|href)$/.test(a.name)).map(a => a.name + "=" + a.value.slice(0, 70)).join(" ");
  walk(document.body, 0); return out.join("\n"); })()`;
for (const [name, o] of [["plain", {}], ["f12", { theme: F12, second: true }]] as const) it("reads " + name, { timeout: 300_000 }, async () => {
  const w = await startWorld(1280, o); const page = w.page;
  try {
    console.log("RAW", w.raw(w.a), "|", w.raw(w.b), "| second", w.second);
    for (const [k, url] of [["main", w.edit + "#tab=themes"], ...(w.second ? [["second", `${w.edit}?variant=${w.second}#tab=themes`]] : [])] as [string, string][]) {
      const p = k === "main" ? page : await w.window(); await p.goto(url); await p.waitForTimeout(5000);
      await p.screenshot({ path: `${DIR}/${name}-${k}.png`, fullPage: true });
      writeFileSync(`${DIR}/${name}-${k}-closed.txt`, String(await p.evaluate(READ)));
      await p.evaluate("document.querySelectorAll('details').forEach(d => d.open = true)"); await p.waitForTimeout(1500);
      await p.screenshot({ path: `${DIR}/${name}-${k}-open.png`, fullPage: true });
      writeFileSync(`${DIR}/${name}-${k}-open.txt`, String(await p.evaluate(READ)));
    }
    writeFileSync(`${DIR}/${name}-requests.txt`, w.all.join("\n") + "\n" + JSON.stringify(w.previews.slice(0, 6), null, 1).slice(0, 6000));
  } finally { await w.close(); }
});
