// @ts-nocheck -- throwaway: one fault per row, put into the loaded page or into the replies from outside.
import { expect } from "vitest";
const stop = cond => `addEventListener("click", ev => { const e = ev.target.closest("button, a, summary, [role=tab], [role=menuitem], [role=button], [role=link]"); if (e && (${cond})) { ev.preventDefault(); ev.stopImmediatePropagation(); } }, true);`;
const often = js => `if (top === self) setInterval(() => { try { ${js} } catch {} }, 60);`;
const T = "(e.innerText || '').trim()";
const EDIT = "if (/edit/.test(location.pathname)) ";
const RELOAD = `if (performance.getEntriesByType("navigation")[0]?.type === "reload") history.replaceState(null, "", location.pathname);`;
const PAGE = {
  "T117.1 row 1": often(`document.querySelectorAll("[data-t117=tabs] [data-t117-item]")[1].style.boxShadow = "inset 0 -2px 0 rgb(27, 58, 92)"`),
  "T117.1 row 2": "window.logic = 0;" + stop(`e.closest("[data-t117=tabs]") && ${T} === "Logic" && window.logic++`),
  "T117.1 row 3": `if (location.hash === "#tab=dyn-flow") history.replaceState(null, "", "#tab=dyn-popups");`,
  "T117.1 row 4 and row 5 390": EDIT + stop(`e.hasAttribute("data-t117-press")`),
  "T117.1 row 4 and row 5 1280": RELOAD,
  "T117.1 row 5": RELOAD,
  "T117.1 row 6": EDIT + `addEventListener("load", () => setTimeout(() => history.pushState(null, "", location.href), 300));`,
  "T117.1 row 7": stop(`/^Open step/.test(${T})`),
  "T117.2 row 1 390": often(`const b = [...document.querySelectorAll("button, a")].find(e => ${T} === "Publish"); b.style.position = "relative"; b.style.top = "8px"`),
  "T117.2 row 1 1280": often(`const b = [...document.querySelectorAll("button, a")].find(e => ${T} === "Publish"); b.style.background = "rgb(27, 58, 92)"`),
  "T117.2 row 2": EDIT + stop(`/Funnels|Back/.test(${T} + (e.getAttribute("aria-label") || ""))`),
  "T117.2 row 3": `{ const add = window.addEventListener; window.addEventListener = function (k, ...a) { if (k !== "beforeunload") return add.call(this, k, ...a); }; window.confirm = () => true; Object.defineProperty(window, "onbeforeunload", { set() {} }); }`,
  "T117.2 row 4": often(`for (const e of document.querySelectorAll("body *")) if (e.childElementCount === 0 && e.textContent.trim() === "5") e.textContent = "9"`),
  "T117.2 row 7": `addEventListener("click", ev => { if (/^Publish$/.test((ev.target.closest("button, a")?.innerText || "").trim())) fetch("/api/admin/leadgen/quotes/none", { method: "PATCH", body: "{}" }); }, true);`,
  "T117.2 row 8 and row 9 390": `{ const f = window.fetch; window.fetch = (u, o) => { if (o?.method === "PATCH" && /Summer/.test(String(o.body))) f(u, { ...o }); return f(u, o); }; }`,
  "T117.2 row 11": `{ const t = window.setTimeout; window.setTimeout = (f, ms, ...a) => ms > 14000 && ms < 16000 ? 0 : t(f, ms, ...a); AbortSignal.timeout = () => new AbortController().signal; }`,
  "T117.2 row 14": often(`for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /Harbour/.test(e.textContent)) e.textContent = "Old"`),
  "T117.2 row 15 (added) 390": stop(`e.hasAttribute("data-t117-own")`),
  "T117.2 row 15 (added) 1280": `addEventListener("click", ev => { if (/^Save$/.test((ev.target.closest("button")?.innerText || "").trim())) for (const e of document.querySelectorAll("input, textarea")) if (/^(7|Kept words)$/.test(e.value)) e.value = ""; }, true);`,
  "T117.2 row 17 during (added) 390": stop(`e.hasAttribute("data-t117-own")`),
  "T117.2 row 17 during (added) 1280": often(`if (/Save Settings to see its sections/.test(document.body.innerText)) for (const e of document.querySelectorAll("input, textarea")) if (/^(7|Kept words)$/.test(e.value)) e.value = ""`),
  "T117.2 row 17 clean (added) 390": often(`for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /Harbour/.test(e.textContent)) e.textContent = "Old"`),
  "T117.2 row 17 clean (added) 1280": often(`for (const e of document.querySelectorAll("button, a")) if (${T} === "Reload") location.reload()`),
  "T117.2 row 17 after": `addEventListener("click", ev => { if ((ev.target.closest("button, a")?.innerText || "").trim() === "Reload") location.reload(); }, true);`,
  "T117.4 row 1": stop(`e.closest("[data-t117=bar]") && ["checks", "preview", "menu"].some(k => T117.region(k)) && !e.closest("[data-t117=menu]")`),
  "T117.4 row 2": `addEventListener("keydown", ev => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopImmediatePropagation(); } }, true);`,
  "T117.4 row 3": `addEventListener("click", ev => { if ((ev.target.closest("button")?.innerText || "").trim().startsWith("Save")) setTimeout(() => { const d = document.createElement("div"); d.textContent = "A stray message"; document.body.prepend(d); }, 200); }, true);`,
  "T117.4 row 3 390 the message, refused,": often(`for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /^Unsaved changes in/.test(e.textContent)) e.textContent = ""`),
  "T117.4 row 3 1280 the message, refused,": often(`for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /^Unsaved changes in/.test(e.textContent)) e.textContent = ""`),
  "T117.4 row 4": `new MutationObserver(() => { for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /needs at least one/i.test(e.textContent)) e.textContent = "Blocked"; }).observe(document, { subtree: true, childList: true, characterData: true });`,
  "T117.4 row 8": `new MutationObserver(() => { for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /^Enter an activity name/.test(e.textContent)) e.textContent = ""; }).observe(document, { subtree: true, childList: true, characterData: true });`,
  "T117.4 row 9": `new MutationObserver(() => { for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /Settings.*[Ss]ave|[Ss]ave.*Settings/.test(e.textContent)) e.textContent = "Saved."; }).observe(document, { subtree: true, childList: true, characterData: true });`,
  "T117.4 row 14": `new MutationObserver(() => { for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /Unsaved changes in Flow/.test(e.textContent)) e.textContent = "Saved."; }).observe(document, { subtree: true, childList: true, characterData: true });`,
  "T117.4 row 10": often(`for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /^Enter an activity name/.test(e.textContent)) e.textContent = "Enter an activity name."`),
  "T117.4 row 11": `new MutationObserver(() => { for (const e of document.querySelectorAll("body *")) if (!e.childElementCount && /^(?!Failed).*(connection|not saved|try again|reach|answer).*/i.test(e.textContent)) e.textContent = "Failed to fetch"; }).observe(document, { subtree: true, childList: true, characterData: true });`,
  "T117.4 row 5": often(`if (performance.getEntriesByType("navigation")[0]?.type === "reload") document.querySelector("[data-t117=bar]").style.setProperty("padding-bottom", "20px", "important")`),
  "T117.4 row 6": often(`const n = document.querySelector("[data-t117-name]"); if (n && !document.getElementById("fault")) { const d = document.createElement("i"); d.id = "fault"; d.style.cssText = "display:inline-block;width:7px;height:7px;background:rgb(230,140,30)"; n.after(d); }`),
  "T117.4 row 12": often(`const n = document.querySelector("[data-t117-name]"); if (n && !document.getElementById("fault")) { const d = document.createElement("i"); d.id = "fault"; d.style.cssText = "display:inline-block;width:7px;height:7px;background:rgb(230,140,30)"; n.after(d); }`),
  "T117.4 row 6 390 the dot behind the name, typed": often(`for (const e of document.querySelectorAll("[data-t117=bar] *")) if (getComputedStyle(e).backgroundColor === "rgb(196, 122, 0)") e.style.setProperty("background", "none", "important")`),
  "T117.4 row 13": often(`for (const e of document.querySelectorAll("[data-t117=bar] *")) if (getComputedStyle(e).backgroundColor === "rgb(196, 122, 0)") e.style.setProperty("background", "none", "important")`),
  "T117.4 row 6 390 the dot behind the name, refused": often(`for (const e of document.querySelectorAll("[data-t117=bar] *")) if (getComputedStyle(e).backgroundColor === "rgb(196, 122, 0)") e.style.setProperty("background", "none", "important")`),
  "T117.4 row 6 1280 the dot behind the name, typed": often(`for (const e of document.querySelectorAll("[data-t117=bar] *")) if (getComputedStyle(e).backgroundColor === "rgb(196, 122, 0)") e.style.setProperty("background", "none", "important")`),
  "T117.4 row 6 1280 the dot behind the name, refused": often(`for (const e of document.querySelectorAll("[data-t117=bar] *")) if (getComputedStyle(e).backgroundColor === "rgb(196, 122, 0)") e.style.setProperty("background", "none", "important")`),
  "T117.2 row 16": stop(`/New rule/.test(${T})`),
  "T117.2 row 12": often(`const e = [...document.querySelectorAll("button, a")].find(e => T117.seen(e) && ${T} === "Rename funnel"); if (e && !document.getElementById("fault")) { const b = document.createElement("button"); b.id = "fault"; b.textContent = "Publish"; e.parentElement.append(b); }`),
};
const now = () => expect.getState().currentTestName ?? "";
export const pageFault = () => { const k = Object.keys(PAGE).filter(k => now().includes(k)).sort((a, b) => b.length - a.length)[0]; return k ? PAGE[k] : ""; };
/** Row 5: Preview shows Details; row 6: West's page says East, as when the late answer wins. */
export const replyFault = (text, site) => now().includes("T117.2 row 5") ? text.replaceAll("Welcome", "Details") : text;
export const siteFault = (site, late) => now().includes("T117.2 row 6") && site === "west" && late ? "east" : site;
/** Row 9: the name goes back before the reload; row 10: the empty name is stored. */
export const storeFault = db => { if (now().includes("row 8 and row 9 1280")) db.prepare("UPDATE leadgen_quotes SET quote_name = 'Member cover'").run(); };
export const emptyStored = db => { if (now().includes("T117.2 row 10")) db.prepare("UPDATE leadgen_quotes SET quote_name = ''").run(); };
