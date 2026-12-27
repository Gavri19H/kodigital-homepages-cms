// Temporary: lists every setting of Look > Templates (Layout and Settings) as it stands on the base. Never merged.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "vitest";
import { inWorld, js } from "./helpers/dyn-t125-page";
const dir = (process.env.HAND_PICTURES || process.env.DESIGN_PICS || "/tmp/t127") as string, out = (t: string) => { mkdirSync(dir, { recursive: true }); appendFileSync(join(dir, "INVENTORY.md"), t + "\n"); };
const DUMP = `((root) => {
  if (!root) return ["(nothing)"];
  const t = e => (e.innerText || e.textContent || "").replace(/\\s+/g, " ").trim(), vis = e => e.checkVisibility({ checkVisibilityCSS: true });
  const lab = e => { const l = e.labels && e.labels[0]; const own = l ? t(l) : ""; const g = e.closest(".form-group,.lg-insp-control,[data-insp-control],fieldset,label,.row"); return (e.getAttribute("aria-label") || own || (g && t(g.querySelector("label,.form-label,.lbl,legend") || g)) || e.placeholder || "").slice(0, 70); };
  const key = e => [...e.attributes].filter(a => /^(id|name|data-(?!t125|lg-id))/.test(a.name)).map(a => a.name + (a.value ? "=" + a.value.slice(0, 60) : "")).join(" ").slice(0, 200);
  const path = e => { const p = []; for (let x = e.parentElement; x && x !== root; x = x.parentElement) { const s = x.matches("details") && x.querySelector(":scope > summary"); if (s) p.unshift(t(s).slice(0, 40)); } return p.join(" > "); };
  const line = [];
  for (const e of root.querySelectorAll("input, select, textarea, button, [role=switch], [role=radio], [contenteditable=true], a[href], h2, h3, h4, legend, .hint, .form-help")) {
    if (e.matches("h2,h3,h4,legend,.hint,.form-help")) { if (t(e)) line.push("  # " + t(e).slice(0, 140) + (vis(e) ? "" : " (hidden)")); continue; }
    const kind = e.tagName.toLowerCase() + (e.type && !e.matches("select,button,textarea") ? ":" + e.type : "") + (e.getAttribute("role") ? "/" + e.getAttribute("role") : "");
    const opts = e.matches("select") ? " {" + [...e.options].slice(0, 40).map(o => t(o)).join(" | ").slice(0, 700) + "}" : "";
    line.push("  - " + (vis(e) ? "" : "(hidden) ") + kind + " | " + (path(e) || "-") + " | " + (e.matches("button,a") ? t(e).slice(0, 60) || lab(e) : lab(e)) + " | " + key(e) + opts + (e.value && !e.matches("select,button") ? " = " + String(e.value).slice(0, 40) : ""));
  }
  return line;
})`;
describe("T127 inventory", () => { for (const width of [1280, 390]) it("inventory " + width, async () => inWorld(width, {}, async (w, page) => {
  const open = (sel: string) => js(page, `for (let n = 0; n < 4; n++) for (const d of document.querySelectorAll('${sel} details')) d.open = true`);
  const shot = async (n: string, sel: string) => { await js(page, `document.querySelector('${sel}')?.scrollIntoView({ block: "start" })`); await page.waitForTimeout(150); await page.screenshot({ path: join(dir, `inv-${n}-${width}.png`) }); };
  mkdirSync(dir, { recursive: true });
  await js(page, "document.fonts.ready.then(() => 1)");
  const names = await js<string[]>(page, `[...document.querySelectorAll(".lg-tpl2-left button")].filter(e => e.checkVisibility()).map(e => (e.innerText || "").replace(/\\s+/g, " ").trim())`);
  if (width === 1280) out("# LAYOUT\nelements: " + names.join(" / "));
  for (const [i, name] of names.entries()) {
    await js(page, `[...document.querySelectorAll(".lg-tpl2-left button")].filter(e => e.checkVisibility())[${i}].click()`); await page.waitForTimeout(500);
    await shot("el-" + name.replace(/\W+/g, "-").toLowerCase(), ".lg-tpl2-right"); if (width !== 1280) continue;
    await open(".lg-tpl2-right"); await page.waitForTimeout(200);
    out(`\n## ${name}\n` + (await js<string[]>(page, DUMP + `([...document.querySelectorAll(".lg-tpl2-right")].find(e => e.checkVisibility()))`)).join("\n"));
  }
  const pressText = (t: string) => js<boolean>(page, `(() => { const b = [...document.querySelectorAll("button,[role=tab],a")].filter(e => e.checkVisibility() && (e.innerText || "").trim() === ${JSON.stringify(t)}); const e = b.pop(); e?.click(); return !!e; })()`);
  out(`\n# SETTINGS ${width}: pressed ${await pressText("Settings")}`); await page.waitForTimeout(800); await page.screenshot({ path: join(dir, `inv-settings-${width}.png`) });
  if (width === 1280) out("page after Settings: " + (await js<string>(page, "document.body.innerText.replace(/\\s+/g, ' ')")).slice(0, 1500));
  for (const g of ["Colours", "Fonts and text sizes", "Header and logo", "Progress", "Page frame", "Page templates", "Pop-up frame", "Chart colours", "Saved themes", "Part and motion defaults", "Build checklist", "Check before publishing"]) {
    const there = await pressText(g); await page.waitForTimeout(600); if (!there) { out(`\n## Settings > ${g}: NOT FOUND`); continue; }
    await page.screenshot({ path: join(dir, `inv-set-${g.replace(/\W+/g, "-").toLowerCase()}-${width}.png`) });
    if (width !== 1280 || !["Header and logo", "Progress", "Page frame", "Page templates"].includes(g)) continue;
    const root = `(() => { const v = [...document.querySelectorAll("[data-insp-tab],[data-insp-entry],[data-insp-panel]")].filter(e => e.checkVisibility() && !e.querySelector("[data-insp-tab-btn]")); return v.sort((a, b) => b.querySelectorAll("input,select").length - a.querySelectorAll("input,select").length)[0] || document.querySelector("main") || document.body; })()`;
    const tabs = await js<string[]>(page, `[...document.querySelectorAll("[data-insp-tab-btn]")].filter(e => e.checkVisibility()).map(e => e.innerText.trim())`); out(`\n## Settings > ${g}; tabs on the page: ${tabs.join(" / ")}`);
    for (const t of ["", ...tabs.filter(t => !["Colours", "Fonts and text sizes", "Header and logo", "Progress", "Page frame", "Page templates", "Pop-up frame", "Chart colours", "Saved themes", "Part and motion defaults", "Build checklist", "Check before publishing"].includes(t))]) {
      if (t) { await pressText(t); await page.waitForTimeout(300); }
      await js(page, `for (const d of document.querySelectorAll("details")) if (d.checkVisibility()) d.open = true`);
      out(`\n### ${g} > ${t || "(as opened)"}\n` + (await js<string[]>(page, DUMP + `(${root})`)).join("\n"));
      if (t) await page.screenshot({ path: join(dir, `inv-set-${g.replace(/\W+/g, "-").toLowerCase()}-${t.replace(/\W+/g, "-").toLowerCase()}-${width}.png`) });
    }
  }
}), 280000); });
