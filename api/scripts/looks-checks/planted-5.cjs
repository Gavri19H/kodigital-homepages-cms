#!/usr/bin/env node
// Sixteen holes check 5 once had, each planted again: check 5 must be red with the plant and green without. One line per hole.
// node api/scripts/looks-checks/planted-5.cjs <version folder>   Exit 0: all hold; 1: a hole is open again; 2: it stopped.
// The real check 5, check 4's real sweep and the version's real Save run in a browser over a small made-up editor; the plants change no file.
const Module = require("node:module"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { createRequire } = Module;
const real = require("./shown-saved-page.cjs"), WALKER = require.resolve("./shown-saved-page.cjs"), CHECK = require.resolve("./unfinished-step.cjs");

/** A program of this folder loaded anew from its own words, edited; `walker` is what it gets for the walker. */
function anew(file, edit, walker) {
  const m = new Module(file, module), need = m.require.bind(m); m.filename = file; m.paths = module.paths;
  m.require = id => walker && id === "./shown-saved-page.cjs" ? walker : need(id);
  m._compile(edit(fs.readFileSync(file, "utf8")).replace(/^#!.*/, ""), file); return m.exports;
}
/** The walker with its catalogue and browser open to stubs; sweep itself stays as it is. */
const walkerOf = stubs => { const W = anew(WALKER, s => s.replace("module.exports = {", "module.exports = { set: o => { ({ load, listRows, openWalk } = o); },")); W.set(stubs); return W; };
/** An old line of check 5 put back; a line that is no longer there stops the proof. */
const back = (now, old) => s => { if (s.split(now).length !== 2) throw Error("check 5 no longer has the line " + now); return s.replace(now, () => old); };

/** The made-up editor: one row with a menu, a window, a palette and buttons, a second row, and Save. Runs in the page. */
function editor({ plant, value, rowHtml }) {
  document.body.innerHTML = `<div style="height:40px"><input id="lg-section-name"><button id="lg-section-save">Save</button><span data-insp-save-status></span><span id="lg-section-error" hidden></span></div>
    <div class="studio-cell-inspector" style="width:340px;height:600px"><div data-insp-control="row" style="padding:10px">${rowHtml}</div><div data-insp-control="other" style="margin-top:300px"><input type="text"></div></div>
    <dialog style="margin-top:200px"><input type="text"><button>Close</button></dialog>`;
  const $ = q => document.querySelector(q), row = $("[data-insp-control=row]"), dialog = $("dialog"); let kept = value, draft = "", block = "";
  const list = row.querySelector("select"), win = row.querySelector("[aria-haspopup]"), fold = row.querySelector("button[aria-expanded]"), px = row.querySelector("[data-px]"), pick = row.querySelector("[data-pick]");
  if (list) { list.value = kept; list.onchange = () => { kept = list.value; }; }
  if (list?.matches("[data-linux]")) {
    // As Chromium draws a list on Linux: the arrow moves the choice, and closing the list in any way keeps it and tells the page.
    let from; const close = () => { if (list.ariaExpanded !== "true") return; list.ariaExpanded = "false"; if (list.selectedIndex !== from) list.dispatchEvent(new Event("change")); };
    list.addEventListener("mousedown", e => { e.preventDefault(); list.focus(); from = list.selectedIndex; list.ariaExpanded = "true"; });
    // As the editor's canvas at phone width: the press scrolls the page to the top, and a list that goes out of the window closes.
    if (list.matches("[data-jumps]")) list.addEventListener("mousedown", () => requestAnimationFrame(() => { scrollTo(0, 0); if (list.getBoundingClientRect().top >= innerHeight) list.ariaExpanded = "false"; }));
    list.addEventListener("keydown", e => { e.preventDefault(); if (e.key === "Escape") close(); if (e.key === "ArrowDown") list.selectedIndex = Math.min(list.selectedIndex + 1, list.length - 1); });
    list.addEventListener("blur", close); document.addEventListener("mousedown", e => { if (e.target !== list) close(); }, true);
  }
  if (win) win.onclick = () => { if (plant !== "never opens") dialog.showModal(); };
  dialog.addEventListener("cancel", e => { if (plant === "deaf") e.preventDefault(); });
  dialog.addEventListener("keydown", e => { if (plant === "deaf" && e.key === "Escape") e.preventDefault(); });
  if (fold) {
    const body = row.querySelector("[data-colour-menu]"), code = body.querySelector("input"), show = on => { body.hidden = !on; fold.setAttribute("aria-expanded", on); };
    fold.onclick = () => { code.value = ""; show(body.hidden); };
    code.oninput = () => { draft = ""; };
    fold.parentElement.addEventListener("keydown", e => {
      if (e.key !== "Escape") return;
      if (plant === "half saved") draft = code.value;
      if (plant === "blocks") block = "Finish the colour first";
      show(false);
    });
    fold.parentElement.addEventListener("focusout", e => { if (!fold.parentElement.contains(e.relatedTarget)) show(false); });
  }
  if (px) px.onclick = () => { if (!row.querySelector("[data-n]")) px.insertAdjacentHTML("afterend", '<input data-n type="number">'); if (plant === "px wipes") kept = ""; };
  if (pick) pick.onclick = () => { kept = "Bold"; };
  $("#lg-section-save").onclick = async () => {
    const status = $("[data-insp-save-status]"), error = $("#lg-section-error"); status.textContent = ""; error.hidden = !block; error.textContent = block;
    if (block) return;
    if (draft) { kept = draft; draft = ""; }
    await fetch("/save", { method: "PATCH", body: kept }); if (list) list.value = kept; status.textContent = "Saved.";
  };
}
const MENU = '<select aria-label="Size"><option>Brand</option><option>Large</option></select> ';
const LINUX = MENU.replace("<select", '<select data-linux aria-expanded="false"');
const WINDOW = '<button aria-haspopup="dialog">Insert</button> ';
const PALETTE = '<span><button aria-expanded="false">Colours</button><span data-colour-menu hidden><input type="text" style="width:80px"></span></span> ';
const PRESS = '<button aria-pressed="false" data-px>px</button> <button aria-pressed="false" data-pick>Bold</button> ';

const row = id => ({ part: "Stub", id, control: {}, binding: {} });
/** Check 5 in the sweep, with its own lines and exit code, over the made-up editor. */
async function run(kit, browser, { plant = "", html = MENU, value = "Brand", rows = ["one"], slow = 0, limit, gone, dies = 0, mac, most, edit = s => s }) {
  const lines = [], kitOf = { shared: { saveSection: kit.shared.saveSection }, stop: async () => {} }; let opened = 0, asked = 0, slowed = 0;
  const at = h => h.walk.store, show = async h => {
    const { p, store } = h.walk; await p.goto("https://stub.test/admin/section/edit");
    await p.evaluate(editor, { plant, value: store.value, rowHtml: html }); h.box = p.locator("[data-insp-control=row]");
  };
  const walkOf = async () => {
    opened++; const page = await (await browser.newContext({ viewport: { width: 390, height: 800 } })).newPage(), store = { value };
    page.setDefaultTimeout(4000); // as the walker leaves it
    await page.route("**/*", async r => {
      if (r.request().method() !== "PATCH") return r.fulfill({ contentType: "text/html", body: "<body></body>" });
      if (slow && !slowed++) await new Promise(go => setTimeout(go, slow));
      store.value = r.request().postData() ?? ""; await r.fulfill({ body: "{}" }).catch(() => {});
    });
    if (limit) page.setDefaultTimeout = () => {}; // the plant: the walker's short limit stays
    const send = async (_, __, body) => { store.value = JSON.parse(body.content_json).value; };
    return { p: page, store, width: 390, s: { send }, dead: () => page.isClosed() ? "the browser died" : "", close: () => page.context().close(), kit: { shared: { stored: () => ({ value: store.value }), saveSection: kit.shared.saveSection } } };
  };
  // The walker's readers answer for the made-up editor; check 5 itself is loaded anew over them.
  const W = Object.assign(walkerOf({ load: async () => kitOf, listRows: () => rows.map(row), openWalk: walkOf }), {
    openRow: async (walk, r) => {
      asked++; const h = { walk, row: r, place: { id: "s" } }; await show(h);
      if (gone === r.id) h.box = walk.p.locator("[data-gone]");
      if (dies-- > 0) await walk.p.context().close();
      return h;
    },
    reopen: show, showRow: async () => {}, storedOf: h => at(h).value ? { value: at(h).value } : {},
    shown: async h => ({ named: at(h).value, exact: null, refused: "" }),
  });
  const C = anew(CHECK, edit, W), log = console.log; if (mac !== undefined) C.HERE.mac = mac; if (most) C.HERE.most = most;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "planted-5-")), out = path.join(dir, "check5.tsv");
  let code, file; console.log = l => lines.push(...String(l).split("\n"));
  try { code = await C.run({ api: "stub", parts: [], share: [1, 1], widths: [390], slow: 1, out }); file = fs.readFileSync(out, "utf8"); } finally { console.log = log; fs.rmSync(dir, { recursive: true }); }
  const count = lines.find(l => /^COUNT/.test(l)) ?? "", of = word => Number(new RegExp(`\\| ${word} (\\d+)`).exec(count)?.[1] ?? 0), apart = why => Number(/^ *(\d+) x/.exec(lines.find(l => l.endsWith(" x " + why)) ?? "")?.[1] ?? 0);
  return { code, n: { right: of("right"), wrong: of("wrong"), lost: of("lost"), empty: apart("stayed empty"), shut: apart("a step doesn't open"), covered: of("left open not tried") }, lines, file, opened, asked, has: re => lines.some(l => re.test(l)) };
}
const right = (r, n = 1) => r.code === 0 && r.n.right === n && !r.n.wrong && !r.n.lost;

const COVERED = /window "Insert", left open: not tried, the window covers Save/, KEPT = /\tLOST\t.*WRONG before that: palette "Colours", Escape: Save changed the value/;
/** The row ends in this way right after its fault was found. */
const ends = how => back("got.fault + after }); }", `got.fault + after }); ${how} }`);
const DIES = ends("await p.context().close();"), HANGS = ends("await new Promise(() => {});"), DROPS = back("return dead && dead + faults();", "return dead;");
const JUMPING = LINUX.replace("<select", '<select data-jumps style="margin-top:1200px"');
/** For a list that never opens: the wait for it is 3 seconds, not GitHub's 15. */
const SOON = back("LIMIT = 5000 * SLOWER", "LIMIT = 3000");
/** A list whose press does nothing: it can't be opened. Its row is neither right nor wrong while the rest is right. */
const DEAD = '<select aria-label="Dead" onmousedown="event.preventDefault()"><option>Brand</option><option>Large</option></select> ';
const half = r => r.code !== 1 && r.n.shut === 1 && !r.n.right && !r.n.wrong && !r.n.lost, NAMES = /a step doesn't open: menu "Dead"; right: palette "Colours" \(Escape, click beside, another row, left open\)/;
const lost = r => r.code === 2 && r.n.lost === 1 && !r.n.right && !r.n.wrong;
// [name, with the plant, without it, red when, green when it isn't simply all right]
const HOLES = [
  ["0 a Save of 4.5 seconds", { html: WINDOW, slow: 4500, limit: true }, { html: WINDOW, slow: 4500 }, r => r.code === 2 && r.n.lost === 1],
  ["1a Escape keeps the half colour, only its own Save shows it", { html: PALETTE, plant: "half saved" }, { html: PALETTE }, r => r.code === 1 && r.has(/^WRONG.*Escape \|.*Save changed the value/)],
  ["1b a window deaf to Escape", { html: WINDOW, plant: "deaf" }, { html: WINDOW }, r => r.code === 1 && r.has(/^WRONG.*Escape \|.*Escape doesn't close it/)],
  ["1c the editor itself blocks Save", { html: PALETTE, plant: "blocks" }, { html: PALETTE }, r => r.code === 1 && r.has(/^WRONG.*the editor blocks Save.*Finish the colour first/)],
  ["1d a window that no longer opens", { html: MENU + WINDOW, plant: "never opens", limit: true }, { html: MENU + WINDOW }, r => r.code !== 0 && r.n.shut === 1 && r.n.right === 0],
  ["1f a row that stays empty", { html: WINDOW, value: "" }, { html: WINDOW }, r => r.code !== 0 && r.n.empty === 1 && r.n.right === 0],
  ["2 px opens a box, and the press wipes the value", { html: PRESS, plant: "px wipes" }, { html: PRESS }, r => r.code === 1 && r.has(/^WRONG.*press "px"/) && !r.has(/"Bold"/)],
  ["4a a row that vanishes", { rows: ["one", "two", "three"], gone: "one" }, { rows: ["one", "two", "three"] }, r => r.code === 2 && r.n.lost === 1 && r.n.right === 2 && r.has(/^LOST.*\| one \|/), r => right(r, 3)],
  ["4b a browser that dies twice in one row", { rows: ["one", "two"], dies: 2 }, { rows: ["one", "two"], dies: 1 }, r => r.code === 2 && r.n.lost === 1 && r.n.right === 1 && r.opened === 3, r => right(r, 2) && r.opened === 2 && r.asked === 3],
  ["5 a list on Linux, where closing it keeps the choice the arrow stands on", { html: LINUX, mac: false, edit: back("if (HERE.mac) await p.keyboard", "await p.keyboard") }, { html: LINUX, mac: false }, r => r.code === 1 && r.has(/^WRONG.*menu "Size", Escape \|.*Save changed the value/)],
  ["6 a window that covers Save, so it can't be left open", { html: WINDOW, edit: back("if (got.covered) report.not", "if (false) report.not") }, { html: WINDOW }, r => right(r) && !COVERED.test(r.file) && r.n.covered === 0, r => right(r) && COVERED.test(r.file) && r.n.covered === 1 && r.has(/left open \| not tried, the window covers Save$/)],
  ["7a a fault found, then the browser dies twice", { html: PALETTE, plant: "half saved", edit: s => DROPS(DIES(s)) }, { html: PALETTE, plant: "half saved", edit: DIES }, r => lost(r) && !/WRONG/.test(r.file), r => lost(r) && KEPT.test(r.file) && r.has(/^LOST.*WRONG before that/)],
  ["7b a fault found, then no end", { html: PALETTE, plant: "half saved", most: 6000, edit: s => DROPS(HANGS(s)) }, { html: PALETTE, plant: "half saved", most: 6000, edit: HANGS }, r => lost(r) && !/WRONG/.test(r.file), r => lost(r) && KEPT.test(r.file) && r.has(/^LOST.*no end after/)],
  ["8a a list that never opens beside a right palette: the row's line names both", { html: DEAD + PALETTE, edit: s => SOON(back('`a step doesn\'t open: ${shut.join("; ")}; right: ${fine}`', '"a step doesn\'t open"')(s)) }, { html: DEAD + PALETTE, edit: SOON }, r => half(r) && !NAMES.test(r.lines.join("\n") + r.file), r => half(r) && NAMES.test(r.lines.join("\n") + r.file)],
  ["8b a list that never opens beside a palette that is wrong: the row is wrong", { html: DEAD + PALETTE, plant: "half saved", edit: SOON }, { html: DEAD + PALETTE, edit: SOON }, r => r.code === 1 && r.n.wrong === 1 && r.n.shut === 0 && r.has(/^WRONG.*palette "Colours", Escape \|/), half],
  ["9 a press that scrolls the list out of the window, which closes it", { html: JUMPING, mac: false, edit: s => SOON(back("if (await isOpen(p) || !step.moved)", "if (true)")(s)) }, { html: JUMPING, mac: false, edit: SOON }, r => r.code !== 0 && r.n.shut === 1 && !r.n.right, r => right(r) && r.has(/menu "Size", Escape \| at the press the page scrolls it out of the window/)],
];

async function main() {
  const { api, only } = real.readArgs(), kit = await real.load(api); let browser, open = 0;
  const holes = HOLES.filter(([name]) => !only || name.startsWith(only));
  try {
    browser = await createRequire(path.join(__dirname, "../../package.json"))("playwright").chromium.launch();
    for (const [name, bad, good, red, green = right] of holes) {
      let a, b, isRed = false, isGreen = false;
      try { a = await run(kit, browser, bad); isRed = red(a); b = await run(kit, browser, good); isGreen = green(b); } catch (e) { (b ??= { lines: [] }).lines.push(String(e.message).slice(0, 300)); }
      const holds = isRed && isGreen; if (!holds) open++;
      console.log(`${holds ? "HOLDS" : "OPEN"} | ${name} | with the plant ${isRed ? "red" : "NOT RED"} | without ${isGreen ? "green" : "NOT GREEN"}`);
      if (!holds) console.log([...a?.lines ?? [], "--", ...b?.lines ?? []].map(l => "  " + l.slice(0, 400)).join("\n"));
    }
  } finally { await browser?.close(); await kit.stop(); }
  console.log(`COUNT | ${holes.length} holes | open ${open}`); return open || !holes.length ? 1 : 0;
}
main().then(code => process.exit(code), e => { console.error(`STOPPED | ${e.message}`); process.exit(2); });
