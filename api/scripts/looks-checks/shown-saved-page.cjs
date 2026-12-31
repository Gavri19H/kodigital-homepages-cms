#!/usr/bin/env node
// Check 4: for every row of the editor's catalogue: value shown = value stored = visitor's page, for a named value, an exact
// value, emptied and Reset; and the canvas is right after Enter, with the cursor still in the box. How to run: README.md.
// The first half is the walker, which other checks use too: load, listRows, openWalk, openRow, shown, storedOf, reporter;
// sweep() runs a check over a share: result file, going on, --until, a dead browser opened again. Check 5: sweep(readArgs(), { name, check }).
// Editor, Layers, tabs and Save come from api/test/helpers/looks-shared.ts, sample parts from catalogue-edits.ts.
const fs = require("node:fs"), path = require("node:path"), { createRequire } = require("node:module");
const { execFileSync } = require("node:child_process"), { createHash } = require("node:crypto");
const { isDeepStrictEqual: same } = require("node:util");
const OWN = path.resolve(__dirname, "../.."), WIDTHS = [390, 1280], QID = "q_checked";
// How long one thing may take before it counts as missing. load() gives each the factor of test/github-limits.ts, on a Mac too:
// a wait ends as soon as the thing is there. `drawn` is long already and is paid in full by every step that draws nothing.
const LIMITS = { wait: 4000, load: 15000, still: 1500, drawn: 10000 }, BASE = { ...LIMITS };
const SECONDS = 7.5, ROW_MOST = 6 * 60e3; // measured per opened row and width on a Mac; and when one row counts as hanging
const one = v => String(v).replace(/\s+/g, " ").trim(), short = v => one(typeof v === "string" ? v : JSON.stringify(v) ?? "nothing").slice(0, 160);
const at = (o, p) => p.split(".").reduce((v, k) => v?.[k], o);
const why = e => one(e?.message ?? e).slice(0, 220);

const FLAGS = ["width", "rows", "out", "until", "slow", "count", "join"];
/** node <check> <version folder> [parts, with commas] [k/n] [--width=390] [--rows=text in the row's id] [--out=file] [--until=minutes]
 *  [--slow=3: the page's processor slowed] [--count: the shares, without a browser] [--join=folder of result files] */
function readArgs(argv = process.argv.slice(2)) {
  const plain = argv.filter(a => !a.startsWith("--")), flag = n => argv.find(a => a.startsWith(`--${n}=`))?.slice(n.length + 3);
  const odd = argv.filter(a => a.startsWith("--") && !(a === "--count" || FLAGS.includes(a.slice(2).split("=")[0]) && a.split("=")[1])); if (odd.length) throw Error("Unknown or empty: " + odd.join(" "));
  const amount = n => { const v = flag(n); if (v === undefined) return; if (!(Number(v) > 0)) throw Error(`--${n} needs a number above 0`); return Number(v); };
  const share = plain.find(a => /^\d+\/\d+$/.test(a)), rest = plain.filter(a => a !== share), [k, n] = (share ?? "1/1").split("/").map(Number);
  if (!rest[0] || k < 1 || k > n) throw Error("Give the version's folder, then a list of parts and a share k/n when you want them");
  const root = path.resolve(rest[0]), api = fs.existsSync(path.join(root, "api/src")) ? path.join(root, "api") : root;
  if (!fs.existsSync(path.join(api, "src/admin"))) throw Error("No version in " + root);
  return { api, parts: rest[1]?.split(",").map(one).filter(Boolean) ?? [], share: [k, n], widths: flag("width") ? [amount("width")] : WIDTHS, only: flag("rows"),
    out: flag("out") && path.resolve(flag("out")), until: amount("until"), slow: amount("slow") ?? 1, count: argv.includes("--count"), join: flag("join") && path.resolve(flag("join")) };
}

/** What a helper of this copy must do otherwise here: the version's own migrations, and GitHub's limits when the editor opens. */
const swaps = (api, slower) => ({
  "x06-a2-sqlite.ts": ['join(dirname(fileURLToPath(import.meta.url)), "..", "..", "migrations")', JSON.stringify(path.join(api, "migrations"))],
  "dyn-t343a.ts": ["p.setDefaultTimeout(6000); p.setDefaultNavigationTimeout(15000);", `p.setDefaultTimeout(${6000 * slower}); p.setDefaultNavigationTimeout(${15000 * slower});`],
});
/** Editor, server and page (src, migrations) from the version's folder; this program and the test helpers from this copy, also for an older version. */
async function load(api) {
  const from = createRequire(fs.realpathSync(path.join(OWN, "node_modules/vitest/package.json")));
  const vite = await import(from.resolve("vite"));
  const slower = Number(/export const SLOWER = (\d+)/.exec(fs.readFileSync(path.join(OWN, "test/github-limits.ts"), "utf8"))?.[1]); if (!slower) throw Error("No SLOWER in github-limits.ts");
  for (const k of ["wait", "load", "still"]) LIMITS[k] = BASE[k] * slower;
  const change = swaps(api, slower), SRC = path.join(OWN, "src") + path.sep;
  const server = await vite.createServer({ root: api, configFile: false, logLevel: "silent", appType: "custom", optimizeDeps: { noDiscovery: true },
    oxc: { jsx: { runtime: "automatic", importSource: "preact" } }, resolve: { alias: { "cloudflare:workers": path.join(OWN, "test/cloudflare-workers-shim.ts") } },
    server: { middlewareMode: true, hmr: false, ws: false, watch: null, fs: { strict: false } },
    plugins: [{ name: "helpers", enforce: "pre", resolveId(id, by) {
      if (!by?.startsWith(OWN + path.sep) || OWN === api || !id.startsWith(".")) return;
      const [file, query] = id.split("?"), mine = path.resolve(path.dirname(by), file); if (!(mine + path.sep).startsWith(SRC)) return;
      const theirs = path.join(api, path.relative(OWN, mine)), found = [theirs, theirs + ".ts", theirs + ".tsx", path.join(theirs, "index.ts")].find(f => fs.existsSync(f) && fs.statSync(f).isFile());
      if (!found) throw Error(`the version has no ${path.relative(OWN, mine)}, which ${path.basename(by)} needs`);
      return found + (query ? "?" + query : "");
    }, transform(code, id) {
      const swap = path.dirname(id) === path.join(OWN, "test/helpers") && change[path.basename(id)]; if (!swap) return;
      if (!code.includes(swap[0])) throw Error(`${path.basename(id)} no longer holds: ${swap[0]}`);
      return { code: code.replace(swap[0], () => swap[1]), map: null };
    } }] });
  const helper = n => path.join(OWN, "test/helpers", n);
  try {
    const shared = await server.ssrLoadModule(helper("looks-shared.ts")), edits = await server.ssrLoadModule(helper("catalogue-edits.ts"));
    const { CATALOGUE } = await server.ssrLoadModule(path.join(api, "src/admin/leadgen/inspector/catalogue.generated.ts"));
    const { MAP_ROWS } = await server.ssrLoadModule(path.join(api, "src/public/leadgen/look/map/index.ts"));
    const { lookPanelRole } = await server.ssrLoadModule(path.join(api, "src/admin/leadgen/look-panel/model.ts"));
    return { shared, edits, CATALOGUE, MAP_ROWS, lookPanelRole, stop: () => server.close() };
  } catch (e) { await server.close(); throw e; }
}

/** Every row of the catalogue, in its order; `cannot` = why it can't be checked on a part. A part goes by its name or id. */
function listRows(kit, { parts = [], share: [k, n] = [1, 1], only } = {}) {
  const wanted = parts.map(p => p.toLowerCase()), hit = e => [e.id, e.id.replace(/^part-/, ""), e.name].some(v => wanted.includes(v.toLowerCase()));
  const unknown = parts.filter(p => !kit.CATALOGUE.some(e => [e.id, e.id.replace(/^part-/, ""), e.name].some(v => v.toLowerCase() === p.toLowerCase())));
  if (unknown.length) throw Error("Not in the catalogue: " + unknown.join(", "));
  const flat = cs => cs.flatMap(c => c.items ? flat(c.items) : c.t === "note" ? [] : [c]), map = new Map(kit.MAP_ROWS.filter(r => r.role).map(r => [r.control, r]));
  const all = kit.CATALOGUE.flatMap(e => flat(e.controls).map(c => ({ entry: e, control: c })));
  const rows = all.filter(r => (!wanted.length || hit(r.entry)) && (!only || r.control.id.includes(only))).map(({ entry, control }) => {
    const binding = kit.edits.bindings[control.id], row = { part: entry.name, entry: entry.id, id: control.id, label: control.label, tab: control.tab, control, binding, map: map.get(control.id) };
    const owner = binding?.owner ?? "part";
    if (!binding) row.cannot = "the catalogue row has no binding yet";
    else if (["readonly", "action", "link"].includes(binding.kind)) row.cannot = `holds no value (${binding.kind})`;
    else if (entry.kind !== "part") row.cannot = `stands on a screen, not on a part (${owner})`;
    else if (owner !== "part") row.cannot = `is stored with the ${owner}, not with the part`;
    else try { prepareRow(kit, row); } catch (e) { row.cannot = "no sample part for it: " + why(e); }
    return row;
  });
  // only a row that opens costs time: those are dealt out one by one, and the others apart from them
  const dealt = { open: 0, shut: 0 }; return rows.filter(r => dealt[r.cannot ? "shut" : "open"]++ % n === k - 1);
}
function prepareRow(kit, row) {
  const keys = kit.edits.parts(row.entry, row.binding), key = keys[0];
  if (!key) throw Error("no part type offers it");
  row.sample = kit.edits.sample(key, row.entry);
  // scalar() puts the settings beside it that the row needs into the sample
  if (row.binding.kind === "scalar") try { kit.edits.scalar(row.control, row.binding, row.sample); } catch (e) { row.note = why(e); }
  row.sample.question_id = QID;
}

/** One local server, one browser and one editor page for all rows of a width. */
async function openWalk(kit, width) {
  const editor = await kit.shared.openEditor("looks-check", width, {}), { s, p } = editor, sections = new Map();
  p.setDefaultTimeout(LIMITS.wait); p.setDefaultNavigationTimeout(LIMITS.load);
  const close = async () => { await s.close(); try { s.db.close(); } catch { /* the stage closed it */ } };
  const pages = [], watch = async page => { // --slow, and whether the browser still lives
    pages.push(page); page.on("crash", () => { page.lost = true; });
    if (kit.slow > 1) await (await page.context().newCDPSession(page)).send("Emulation.setCPUThrottlingRate", { rate: kit.slow });
  };
  const dead = () => !p.context().browser()?.isConnected() ? "the browser died" : pages.some(x => x.lost || x.isClosed()) ? "a page crashed" : "";
  try { await watch(p); return { kit, width, s, p, sections, watch, dead, end: await s.section("End", [{ type: "TextBlock", question_id: "t_end", props: { role: "body", text: "End" } }]), close }; }
  catch (e) { await close(); throw e; }
}
/** Opens the part and finds the row as a person does: Layers, tab, fold. Gives { why } when it can't. */
async function openRow(walk, row) {
  const { s, p, kit } = walk;
  if (row.cannot) return { why: row.cannot };
  try {
    const parts = [{ type: "TextBlock", question_id: "t_above", props: { role: "body", text: "Line above the part" } }, row.sample];
    if (row.sample.type !== "ContinueButton") parts.push({ type: "ContinueButton", question_id: "b_below", props: { label: "Go on" } });
    const name = JSON.stringify(parts); let place = walk.sections.get(name);
    if (place && !same(columns(walk, place.id), place.columns)) place = undefined; // an earlier row changed the section itself: a new one
    if (!place) {
      const id = await s.section(`Checked ${(walk.made ?? 0) + 1}`, parts), n = walk.made = (walk.made ?? 0) + 1;
      const funnel = await s.funnel(`Checked ${n}`, id, [walk.end]); s.link(`check${n}`, funnel.id, `check${n}`);
      place = { id, url: `https://check${n}.test/lg/check${n}`, edit: new URL(p.url()).origin + `/admin/leadgen/sections/${id}/edit?quote_id=${funnel.id}`, first: kit.shared.stored(s, id), columns: columns(walk, id) };
      walk.sections.set(name, place);
    } else if (!same(kit.shared.stored(s, place.id), place.first)) await s.send("PATCH", `/sections/${place.id}`, { content_json: JSON.stringify(place.first) });
    const h = { walk, row, place }; await reopen(h); return h;
  } catch (e) { return { why: "the row can't be opened: " + why(e) }; }
}
async function reopen(h) {
  const { p, kit } = h.walk;
  await p.goto(h.place.edit); await p.locator("[data-outline-row=part]").first().waitFor({ state: "attached" });
  await showRow(h);
}
/** The row of the part that is open now; the looks panel's row stands in for a catalogue row it took over. */
async function showRow(h) {
  const { p, kit } = h.walk, { row } = h;
  const captions = q => p.locator(`${q}[data-outline-row=part] > :is(b, [data-outline-words])`).allTextContents().then(all => all.map(one).filter(Boolean));
  const every = await captions(""), mine = await captions(`[data-outline-qid="${QID}"] > `).then(m => m.length ? m : captions(`[data-outline-qid="${QID}"] `));
  const words = mine.find(w => every.filter(v => v === w).length === 1);
  if (words) await kit.shared.openPart(p, words);
  else { // its words are empty, or two parts share them: the part goes by its place in Layers
    if (!await p.locator("[data-outline-row=part]:visible").count()) await (await kit.shared.byName(p, "Layers")).click();
    await p.locator(`[data-outline-qid="${QID}"] [data-outline-row=part]`).first().click(); await p.locator(`[data-insp-entry="${row.entry}"]:visible`).first().waitFor();
  }
  const entry = await p.locator("[data-insp-entry]:visible").first().getAttribute("data-insp-entry"), side = p.locator(".studio-cell-inspector");
  const spots = [[`[data-insp-control="${row.id}"]`, "catalogue"], [`[data-look-preset~="${row.id}"]`, "looks"], ...(row.map?.look ?? []).slice(0, 1).map(k => [`[data-look-key="${k}"]`, "looks"])];
  const seek = async () => {
    for (const [css, kind] of spots) {
      const all = side.locator(css);
      for (let i = 0; i < await all.count(); i++) {
        const it = all.nth(i); if (kind === "looks" && !await rightRole(it, row)) continue;
        await unfold(it);
        if (await it.isVisible()) { h.box = it; h.kind = kind; await it.scrollIntoViewIfNeeded(); return true; }
      }
    } return false; };
  // the catalogue's tab first where the panel has it; then every tab the row stands in ("Action" rows stand under Content and Show when)
  const buttons = p.locator("[data-insp-entry]:visible [data-insp-tab-btn], .studio-cell-inspector [data-insp-tab-btn]:visible");
  const tabs = await buttons.evaluateAll(es => [...new Set(es.filter(e => e.checkVisibility()).map(e => e.getAttribute("data-insp-tab-btn")))]);
  const stands = await side.locator(spots.map(([css]) => css).join(", ")).evaluateAll(es => es.filter(e => e.closest("[data-insp-entry]")?.checkVisibility() ?? true).map(e => e.closest("[data-insp-tab]")?.getAttribute("data-insp-tab")));
  const order = [...new Set([row.tab, ...stands])].filter(t => tabs.includes(t));
  if (!order.length && await seek()) return;
  for (const tab of order) { await kit.shared.openTab(p, tab); if (await seek()) return; }
  throw Error(entry === row.entry ? "the open part doesn't show this row (another setting switches it on)" : `the part opens as ${entry}`);
}
const rightRole = (it, row) => it.evaluate((e, role) => { const of = e.closest("[data-look-role]")?.getAttribute("data-look-role"); return !of || !role || of === role; }, row.map?.role);
/** Opens what a person can press open above the row: folds and the looks panel's groups. */
async function unfold(it) {
  for (let i = 0; i < 6 && !await it.isVisible(); i++) {
    const shut = it.locator("xpath=ancestor::details[not(@open)]").first();
    if (await shut.count()) {
      const words = shut.locator("xpath=./summary");
      if (!await words.isVisible()) return; // the fold itself is switched off
      await words.click(); continue;
    }
    const opened = await it.evaluate(e => {
      for (let up = e.parentElement; up && !up.matches(".studio-cell-inspector"); up = up.parentElement) {
        const key = e.getAttribute("data-look-key"), toggles = [...up.querySelectorAll("[data-look-tab-toggle]")].filter(t => t.checkVisibility());
        if (!toggles.length) continue;
        const shut = toggles.filter(t => t.getAttribute("aria-expanded") !== "true"), mine = shut.find(t => key?.startsWith(t.getAttribute("data-look-tab-toggle") + ".")) ?? shut[0];
        mine?.click(); return !!mine;
      } return false; });
    if (!opened) return;
  }
}
/** What the row says to a person: the pressed or picked words, the box, and red words under it. */
const shown = h => h.box.evaluate((e, toggle) => {
  const see = x => x.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) && x.getBoundingClientRect().width > 1, text = x => (x.textContent || "").replace(/\s+/g, " ").trim();
  const all = css => [...e.querySelectorAll(css)].filter(see), check = [...e.querySelectorAll("input[type=checkbox]")][0];
  const box = all("input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=file]), textarea")[0];
  const picked = all("button[aria-pressed=true]:not([data-look-desktop])").map(text), list = all("select").map(s => text(s.selectedOptions[0] ?? s));
  // a tick box beside buttons or a list ("Show / Hide") is not the row's own value
  return { named: check && (toggle || !picked.length && !list.length) ? (check.checked ? "On" : "Off") : (picked.length ? picked : list).join(" + "), exact: box ? box.value : null, refused: all("[role=alert], .form-error, .lg-insp-error").map(text).filter(Boolean).join(" ") };
}, h.row.control.t === "toggle");
const says = v => v.exact ? (v.named ? `${v.named} ${v.exact}` : v.exact) : v.named;
const find = (o, id) => !o || typeof o !== "object" ? undefined : o.question_id === id ? o : Object.values(o).reduce((f, v) => f ?? find(v, id), undefined);
/** The look keys a row stores: the map's, and the exact field the editor's own panel puts beside its steps (Button Size: size.height). */
function lookKeys(kit, row) {
  if (!row.map?.role || row.map.kind !== "look") return row.map?.look ?? [];
  const rows = kit.MAP_ROWS.filter(r => r.entry === row.entry), beside = kit.lookPanelRole(row.map.role, rows).tabs.flatMap(t => t.presets).filter(p => p.control === row.id);
  return [...new Set([...row.map.look, ...beside.flatMap(p => [p.field, ...(p.pair ?? [])]).filter(Boolean)])];
}
/** What is stored for the row, read from SQLite: the looks panel's keys, else the row's own places. */
function storedOf(h) {
  const { row, walk, place } = h, part = find(walk.kit.shared.stored(walk.s, place.id), QID) ?? {}, b = row.binding, out = {};
  // the panel may store under another role than the map names (Button, Label size: button instead of button_text); that key carries its role
  for (const role of Object.keys(part.look ?? {})) for (const k of row.looks ??= lookKeys(walk.kit, row)) if (part.look[role]?.[k] !== undefined) out[role === row.map.role ? k : `${role}/${k}`] = part.look[role][k];
  const own = b.kind === "scalar" ? [b.typePaths?.[part.type] ?? b.path, ...(b.valueMap ?? []).map(v => v.path).filter(Boolean), ...(Array.isArray(b.clears) ? b.clears : [])] : b.owns ?? [];
  for (const p of new Set(own)) { const v = at(part, p.replace("$row", "0")); if (v !== undefined) out[p] = v; }
  return out;
}
/** One line per finding, then the count. */
function reporter(out = console.log) {
  const n = { checked: 0, right: 0, wrong: 0, not: 0 }, reasons = new Map(), finds = [], seen = [];
  return { n, reasons, finds, seen, lacks() {}, saw: (step, f) => seen.push({ step, ...f }),
    wrong: (row, width, step, f) => { finds.push({ step, ...f }); out(`WRONG | ${row.part} | ${row.id} | ${width} | ${step} | shown ${short(f.shown)} | stored ${short(f.stored)} | page ${short(f.page)}${f.why ? " | " + f.why : ""}`); },
    not: (row, width, reason, step) => { finds.push({ step, note: reason }); if (!step) { n.not++; const r = reason.replace(/:.*/, ""); reasons.set(r, (reasons.get(r) ?? 0) + 1); } out(`NOT CHECKABLE | ${row.part} | ${row.id} | ${width} | ${step ?? "row"} | ${reason}`); },
    row: (bad, undrawn) => { n.checked++; const k = bad ? "wrong" : undrawn ? "undrawn" : "right"; n[k] = (n[k] ?? 0) + 1; }, // undrawn: shown and stored fit, but nothing drawn proves it
    end: () => { out(`COUNT | checked ${n.checked} | right ${n.right} | wrong ${n.wrong} | not checkable ${n.not}${n.undrawn === undefined ? "" : ` | nothing drawn ${n.undrawn}`}${n.lost ? ` | lost ${n.lost}` : ""}${[...reasons].map(([r, c]) => `\n  ${c} x ${r}`).join("")}`); return n.wrong ? 1 : n.lost || !n.checked ? 2 : 0; } };
}

/* ---------- a share: result file, going on after a cut, an end by itself, a dead browser ---------- */

const COLUMNS = ["part", "setting", "width", "step", "verdict", "shown", "stored", "page", "reason"], keyOf = (id, width) => `${id}@${width}`;
const nap = ms => new Promise(r => setTimeout(r, ms)), hash = v => createHash("sha256").update(v).digest("hex").slice(0, 12);
const GONE = /Target (page, context or browser has been closed|closed|crashed)|Page crashed|browser has been closed|Browser closed/i;
/** The version by its commit and what is changed in it, so that a file is never gone on with for another version. */
function versionOf(api) {
  const git = (...a) => execFileSync("git", ["--no-optional-locks", "-C", api, ...a], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"], maxBuffer: 1 << 28 });
  try { const edits = git("diff", "HEAD", "--", "src", "migrations") + git("ls-files", "-o", "--exclude-standard", "--", "src", "migrations"); return git("rev-parse", "HEAD").trim() + (edits ? "+" + hash(edits) : ""); }
  catch { return api; }
}
const headOf = (args, name) => ["#", name, `version ${versionOf(args.api)}`, `program ${hash([...new Set([__filename, require.main?.filename ?? __filename])].map(f => fs.readFileSync(f, "utf8")).join("\n"))}`,
  `widths ${args.widths.join("+")}`, `parts ${args.parts.join(",") || "all"}`, `rows ${args.only ?? "all"}`, `share ${args.share.join("/")}`].join("\t");
/** A result file: its head and its rows. The last line of a row counts; a line cut off in the middle, or a lost row, doesn't. */
function readResults(file) {
  const text = fs.readFileSync(file, "utf8"), whole = text.slice(0, text.lastIndexOf("\n") + 1), [head = "", ...lines] = whole.split("\n").filter(Boolean), rows = new Map();
  for (const line of lines) { const c = line.split("\t"); if (c.length === COLUMNS.length && c[0] !== "part") rows.set(keyOf(c[1], c[2]), Object.fromEntries(COLUMNS.map((k, i) => [k, c[i]]))); }
  return { head, rows, whole };
}
function openResults(file, head) {
  let rows = new Map();
  if (fs.existsSync(file) && fs.statSync(file).size) {
    const old = readResults(file); if (old.whole && old.head !== head) throw Error(`${file} belongs to another version, program or share: ${old.head}`);
    rows = old.rows; fs.truncateSync(file, Buffer.byteLength(old.whole));
  }
  if (!fs.existsSync(file) || !fs.statSync(file).size) { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.appendFileSync(file, `${head}\n${COLUMNS.join("\t")}\n`); }
  return { rows, add: r => fs.appendFileSync(file, COLUMNS.map(k => one(r[k] ?? "")).join("\t") + "\n") };
}
/** One line for a row at a width, whatever it found: several steps stand in one column, in the same order. */
function lineOf(row, width, say, lost) {
  const n = say.n, wrong = say.finds.filter(f => !f.note), notes = say.finds.filter(f => f.note).map(f => (f.step ? f.step + ": " : "") + f.note);
  const verdict = lost ? "LOST" : n.wrong ? "WRONG" : n.undrawn ? "NOTHING DRAWN" : n.right ? "RIGHT" : n.not ? "NOT CHECKABLE" : "LOST", from = verdict === "WRONG" ? wrong : verdict === "LOST" ? [] : say.seen;
  const all = (k, f = v => v) => from.map(x => f(x[k] ?? "-")).join(" // ");
  return { part: row.part, setting: row.id, width, step: from.length ? all("step") : "row", verdict, shown: all("shown", short), stored: all("stored", short), page: all("page", short),
    reason: verdict === "LOST" ? lost || "the check gave no result" : [...(verdict === "WRONG" ? wrong.map(f => f.why ?? "") : []), ...notes].join(" // ") };
}
/** Adds a finished row to the count, also one that an earlier start of the share left in the file. */
function tally(total, r) {
  const n = total.n, k = { RIGHT: "right", WRONG: "wrong", "NOTHING DRAWN": "undrawn" }[r.verdict];
  if (k) { n.checked++; n[k] = (n[k] ?? 0) + 1; } else if (r.verdict === "LOST") n.lost = (n.lost ?? 0) + 1;
  else { n.not++; const why = r.reason.replace(/^.* \/\/ /, "").replace(/:.*/, ""); total.reasons.set(why, (total.reasons.get(why) ?? 0) + 1); }
}
const LATE = Symbol("late");
const within = (work, ms) => { let clock; return Promise.race([work, new Promise(r => { clock = setTimeout(r, Math.max(ms, 0), LATE); })]).finally(() => clearTimeout(clock)); };
/** One try of one row. `dead` = the browser was gone, or the row hung: nothing it said counts. */
async function tryRow(walk, row, check, ms) {
  const lines = [], none = [], say = reporter(l => lines.push(l)); let failed = ""; say.lacks = step => none.push(step);
  const run = check(walk, row, say).catch(e => { failed = "the check itself stopped: " + why(e); });
  const late = await within(run, ms) === LATE; if (!late) await nap(20); // the browser's end is told a moment after the first error
  const dead = late ? `no end after ${(ms / 60e3).toFixed(1)} minutes` : walk.dead() || (GONE.test(failed + say.finds.map(f => f.why ?? f.note).join(" ")) ? "the browser or a page was gone" : "");
  return { say, lines, none, dead, failed };
}
/** Runs `check(walk, row, say)` over the rows of a share. Exit: 0 right, 1 wrong, 2 rows lost or nothing checked, 3 rows left. */
async function sweep(args, { name, check }) {
  if (args.count) return countShares(args); if (args.join) return joinResults(args, name);
  const began = Date.now(), kit = await load(args.api), total = reporter(), none = {}, left = []; total.n.undrawn = 0; kit.slow = args.slow;
  const stopAt = args.until ? began + args.until * 60e3 : Infinity; let walk, slowest = 0, inARow = 0, opened = 0, finished = 0, ended = "";
  const shut = async () => { const old = walk; walk = undefined; if (old) await within(old.close().catch(() => {}), 40e3); };
  try {
    const rows = listRows(kit, args), file = args.out ? openResults(args.out, headOf(args, name)) : { rows: new Map(), add() {} };
    const done = (row, width) => { const r = file.rows.get(keyOf(row.id, width)); return r && r.verdict !== "LOST" ? r : null; };
    const keep = (r, lines) => { file.add(r); tally(total, r); for (const l of lines) console.log(l); };
    for (const row of rows) for (const width of args.widths) { const r = done(row, width); if (r) { finished++; tally(total, r); if (r.verdict === "WRONG") console.log(`WRONG | ${COLUMNS.filter(k => k !== "verdict").map(k => r[k]).join(" | ")}`); } }
    if (finished) console.log(`GOES ON | ${finished} rows stand in ${args.out}`);
    for (const row of rows.filter(r => r.cannot)) for (const width of args.widths) if (!done(row, width)) { const lines = [], say = reporter(l => lines.push(l)); say.not(row, width, row.cannot); keep(lineOf(row, width, say), lines); }
    for (const width of args.widths) {
      for (const row of rows.filter(r => !r.cannot && !done(r, width))) {
        if (!ended && Date.now() + slowest > stopAt) ended = `--until=${args.until}`;
        if (ended) { left.push(keyOf(row.id, width)); continue; }
        const start = Date.now(); let got; opened++;
        for (let turn = 1; turn <= 2; turn++) {
          const ms = Math.min(ROW_MOST, stopAt + 60e3 - Date.now());
          if (!walk) try { const w = await within(openWalk(kit, width), ms); if (w === LATE) throw Error("the editor didn't open in time"); walk = w; } catch (e) { got = { dead: "the browser can't be opened: " + why(e) }; }
          if (walk) got = await tryRow(walk, row, check, ms);
          if (!got.dead) break;
          await shut(); if (Date.now() >= stopAt) break;
          console.log(`BROWSER | ${row.id} | ${width} | ${got.dead} | ${turn === 1 ? "opened again, the row once more" : "a second time: the row is lost"}`);
        }
        if (got.dead && Date.now() >= stopAt) { ended = `--until=${args.until}`; left.push(keyOf(row.id, width)); continue; } // cut by the end of the share: not lost, left
        for (const s of got.none ?? []) none[s] = (none[s] ?? 0) + 1;
        const r = lineOf(row, width, got.say ?? reporter(() => {}), got.dead || got.failed); keep(r, r.verdict === "LOST" ? [`LOST | ${row.part} | ${row.id} | ${width} | ${r.reason}`] : got.lines);
        slowest = Math.max(slowest, Date.now() - start); inARow = r.verdict === "LOST" ? inARow + 1 : 0;
        if (inARow === 3) ended = "three rows in a row were lost";
      }
      await shut();
    }
  } finally { await shut(); await kit.stop(); }
  const code = total.end(), sec = (Date.now() - began) / 1000;
  if (left.length) console.log(`LEFT | ${left.length} | ${ended} | ${left.join(" ")}`);
  console.log(`steps a row doesn't offer: ${JSON.stringify(none)}\nTIME | ${sec.toFixed(0)} s | ${opened} rows opened at ${args.widths.join(" and ")}`);
  return total.n.wrong ? 1 : total.n.lost ? 2 : left.length ? 3 : code;
}
/** --count: every row stands in exactly one share. No browser. */
async function countShares(args) {
  const n = args.share[1], kit = await load(args.api); let all, shares;
  try { all = listRows(kit, { ...args, share: [1, 1] }); shares = Array.from({ length: n }, (_, i) => listRows(kit, { ...args, share: [i + 1, n] })); } finally { await kit.stop(); }
  const times = new Map(all.map(r => [r.id, 0])); let strange = 0; for (const r of shares.flat()) if (times.has(r.id)) times.set(r.id, times.get(r.id) + 1); else strange++;
  const minutes = rows => rows.filter(r => !r.cannot).length * args.widths.length * SECONDS / 60;
  shares.forEach((rows, i) => console.log(`SHARE ${i + 1}/${n} | rows ${rows.length} | open ${rows.filter(r => !r.cannot).length} | ${minutes(rows).toFixed(1)} min on a Mac`));
  const twice = [...times.values()].filter(v => v > 1).length, never = [...times.values()].filter(v => !v).length, ids = all.length - times.size;
  console.log(`SHARES | catalogue ${all.length} rows, ${all.filter(r => !r.cannot).length} open | all shares ${shares.flat().length} | twice ${twice} | never ${never} | not in the catalogue ${strange} | ids used twice ${ids}`);
  return twice || never || strange || ids ? 1 : 0;
}
/** --join: the result files of all shares as one count; a row that no file holds is named. */
async function joinResults(args, name) {
  const kit = await load(args.api), total = reporter(), all = new Map(), twice = [], own = headOf(args, name).split("\t").slice(0, 7).join("\t"); total.n.undrawn = 0; let rows;
  try { rows = listRows(kit, { ...args, share: [1, 1] }); } finally { await kit.stop(); }
  const files = fs.readdirSync(args.join, { recursive: true }).filter(f => f.endsWith(".tsv")).map(f => path.join(args.join, f)).filter(f => f !== args.out).sort();
  for (const f of files) {
    const one = readResults(f); if (one.head.split("\t").slice(0, 7).join("\t") !== own) throw Error(`${f} is of another version or program: ${one.head}`);
    for (const [k, r] of one.rows) { if (all.has(k)) twice.push(k); all.set(k, r); }
  }
  const wanted = rows.flatMap(r => args.widths.map(w => keyOf(r.id, w))), missing = wanted.filter(k => !all.has(k));
  if (args.out) fs.writeFileSync(args.out, `${own}\tshare all\n${[COLUMNS, ...wanted.filter(k => all.has(k)).map(k => COLUMNS.map(c => all.get(k)[c]))].map(c => c.join("\t")).join("\n")}\n`);
  for (const k of wanted) { const r = all.get(k); if (!r) continue; tally(total, r); if (["WRONG", "LOST"].includes(r.verdict)) console.log(`${r.verdict} | ${COLUMNS.filter(c => c !== "verdict").map(c => r[c]).join(" | ")}`); }
  const code = total.end(); console.log(`JOINED | ${files.length} files | rows ${all.size} of ${wanted.length} | in two files ${twice.length} | LEFT ${missing.length}${missing.length ? " | " + missing.join(" ") : ""}`);
  return total.n.wrong ? 1 : total.n.lost || twice.length ? 2 : missing.length ? 3 : code;
}

/* ---------- check 4 ---------- */

/** The section's own columns: a part's row may be kept there ("After an answer: Continue immediately" is continue_mode). */
function columns(walk, id) {
  const all = { ...walk.s.db.prepare("SELECT * FROM leadgen_sections WHERE public_id = ?").get(id) };
  for (const k of Object.keys(all)) if (/^(content_json|content_html|.*version.*|.*_at|.*_by|.*hash.*)$/.test(k)) delete all[k];
  return all;
}
/** What is stored for the row in the part, and what a widget row changed in the section's columns since the row was opened. */
function storedAll(h) {
  const out = storedOf(h); if (h.row.binding.kind === "scalar" || !h.place.columns) return out;
  const now = columns(h.walk, h.place.id); for (const k of Object.keys(now)) if (now[k] !== h.place.columns[k]) out[`section.${k}`] = now[k];
  return out;
}

const CANVAS = "#lg-studio-canvas-frame";
/** What the part draws: words and styles, and apart from them its sizes. */
function look(root, qid) {
  const el = root.ownerDocument.querySelector(`[data-question-id="${qid}"], [data-lg-dyn-id="${qid}"]`); // the page marks its dynamic parts with the second name only
  if (!el || el.matches('[data-l9-state="error"]')) return null; // an offer part without an offer behind it says "not available"
  const win = el.ownerDocument.defaultView, out = { style: {}, size: {} };
  for (const a of el.ownerDocument.getAnimations()) try { a.finish(); } catch { /* endless */ }
  const PROPS = ["color", "background-color", "background-image", "font-size", "font-weight", "font-family", "font-style", "line-height", "letter-spacing", "text-transform", "text-align", "text-decoration-line",
    "border-top-width", "border-top-style", "border-top-color", "border-bottom-width", "border-bottom-color", "border-top-left-radius", "border-bottom-right-radius", "box-shadow", "opacity", "display", "visibility", "position", "flex-direction", "justify-content", "align-items", "order", "object-fit"];
  const SIZES = ["width", "height", "margin-top", "margin-bottom", "margin-left", "padding-top", "padding-left", "row-gap", "column-gap", "min-height", "max-width", "top", "transform"];
  // the mark of the picked part is the editor's own drawing, not the part's
  const marks = [el, ...el.querySelectorAll('[class*="studio-"]')].map(e => [e, e.getAttribute("class")]);
  for (const [e] of marks) for (const c of [...e.classList]) if (c.startsWith("studio-")) e.classList.remove(c);
  for (const a of el.ownerDocument.getAnimations()) try { a.finish(); } catch { /* endless */ }
  // handles and name chips are the editor's own elements: without their studio- class they would take up room in the part
  const OWNS = "[data-m04-height-handle], [data-resize-handle], [data-container-chip]", own = [...el.querySelectorAll(OWNS)].map(e => [e, e.getAttribute("style")]);
  for (const [e] of own) e.style.setProperty("display", "none", "important");
  [el, ...el.querySelectorAll("*")].filter(e => !e.matches("script, style") && !e.closest(OWNS)).forEach((e, i) => {
    const css = win.getComputedStyle(e), name = `${e.localName}${i}`;
    // a colour counts where something is drawn in it: words, a mark, a field or a drawing; a border that is there
    const inks = [...e.childNodes].some(n => n.nodeType === 3 && n.data.trim()) || e.matches("input, textarea, select, svg, svg *") || ["::before", "::after"].some(b => !["none", "normal"].includes(win.getComputedStyle(e, b).content));
    const drawn = p => p === "color" ? inks : !/^border-.*-color$/.test(p) || parseFloat(css.getPropertyValue(p.replace("color", "width"))) > 0;
    for (const p of PROPS.filter(drawn)) out.style[`${name} ${p}`] = css.getPropertyValue(p);
    for (const p of SIZES) out.size[`${name} ${p}`] = css.getPropertyValue(p);
    for (const b of ["::before", "::after"]) { // a circle or a mark is often drawn there
      const more = win.getComputedStyle(e, b); if (["none", "normal"].includes(more.content)) continue;
      for (const p of ["content", "color", "background-color", "background-image", "border-top-width", "border-top-left-radius", "font-size"]) out.style[`${name}${b} ${p}`] = more.getPropertyValue(p);
      for (const p of ["width", "height"]) out.size[`${name}${b} ${p}`] = more.getPropertyValue(p);
    }
    out.style[`${name} words`] = [...e.childNodes].filter(n => n.nodeType === 3).map(n => n.data).join(" ").replace(/\s+/g, " ").trim();
    for (const a of ["placeholder", "src", "type", "min", "max", "step", "href"]) if (e.hasAttribute(a)) out.style[`${name} ${a}`] = e.getAttribute(a);
  });
  for (const [e, c] of marks) if (c !== null) e.setAttribute("class", c);
  for (const [e, c] of own) if (c === null) e.removeAttribute("style"); else e.setAttribute("style", c);
  return out;
}
const changed = (a, b, kind = "style") => Object.keys({ ...a?.[kind], ...b?.[kind] }).filter(k => a?.[kind][k] !== b?.[kind][k]);
const moved = (a, b) => changed(a, b).length + changed(a, b, "size").length > 0;
const tell = (d, keys) => d ? keys.slice(0, 2).map(k => `${k}: ${d.style[k] ?? d.size[k] ?? "nothing"}`).join(", ") : "the part isn't drawn";
const canvas = walk => walk.p.frameLocator(CANVAS).locator("body").evaluate(look, QID).catch(() => null);
/** Reads until it fits or the limit ends; the caller judges the last reading. */
async function until(read, fits, limit = LIMITS.wait) {
  let v = await read(); const end = Date.now() + limit;
  while (!fits(v) && Date.now() < end) { await new Promise(r => setTimeout(r, 60)); v = await read(); }
  return v;
}
/** The editor opens on its Phone canvas, 390 wide. Beside a page of 1280 only the Desktop canvas has comparable sizes. */
async function sameWidth(walk) {
  const { p } = walk, view = walk.width > 760 ? "desktop" : "mobile", frame = p.locator(CANVAS);
  if (await frame.getAttribute("data-canvas-frame-viewport") === view) return;
  const inside = p.frameLocator(CANVAS).locator("body"), part = `[data-question-id="${QID}"], [data-lg-dyn-id="${QID}"]`;
  await until(() => canvas(walk), Boolean); await inside.evaluate((b, css) => { const e = b.querySelector(css); if (e) e.__otherWidth = true; }, part);
  await p.locator(`[data-canvas-viewport="${view}"]`).first().evaluate(b => b.click());
  await until(() => inside.evaluate((b, css) => { const e = b.querySelector(css); return !!e && !e.__otherWidth; }, part).catch(() => false), Boolean); // drawn anew
}
/** The canvas after its last change: three equal readings in a row. */
async function calm(walk) { await sameWidth(walk); let last, times = 0; return until(() => canvas(walk), v => { times = v && same(v, last) ? times + 1 : 0; last = v; return times >= 3; }); }
async function openPage(walk, place) {
  if (!walk.visitor) { const page = await walk.s.open(walk.width, walk.width === 390 ? 844 : 900); page.setDefaultNavigationTimeout(LIMITS.load); await walk.watch(page); walk.visitor = page; }
  await walk.visitor.goto(place.url); await walk.visitor.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  let last; return until(() => walk.visitor.locator("body").evaluate(look, QID), v => { const done = v && same(v, last); last = v; return done; });
}

const NO_VALUE = /^(not set|custom.*|more.*|role|px|%|×.*|format|\+.*|reset|own|choose.*|pick .*|add to theme|⋯)$/i;
const BOX = "input:not([type=checkbox]):not([type=radio]):not([type=color]):not([type=file]):visible, textarea:visible";
/** Does one step in the row. null = the row doesn't offer it; else what was picked or typed. */
async function act(h, step) {
  const { box, row } = h, p = h.walk.p, now = await shown(h);
  if (step === "Reset") {
    const press = box.locator("button:visible").filter({ hasText: /^\s*Reset\s*$/ }).first(); if (!await press.count()) return null;
    await press.click(); return {};
  }
  if (step === "named") {
    const tick = box.locator("input[type=checkbox]").first();
    if (row.control.t === "toggle" && await tick.count()) { const on = !await tick.isChecked(); await tick.setChecked(on, { force: true }); return { want: on ? "On" : "Off" }; }
    const mapped = (row.binding.valueMap ?? []).filter(v => v.option !== row.binding.absentOption).map(v => v.option), rank = w => mapped.includes(w) ? 0 : 1;
    const buttons = await box.locator("button[aria-pressed]:visible:not([data-look-desktop]):enabled").evaluateAll(es => es.map(e => ({ w: e.textContent.replace(/\s+/g, " ").trim(), on: e.getAttribute("aria-pressed") === "true" })));
    const pick = buttons.filter(b => b.w && !b.on && !NO_VALUE.test(b.w) && b.w !== row.binding.absentOption).sort((a, b) => rank(a.w) - rank(b.w))[0];
    if (pick) { await box.getByRole("button", { name: pick.w, exact: true }).filter({ visible: true }).first().click(); return { want: pick.w }; }
    const list = box.locator("select:visible").first(); if (!await list.count()) return null;
    const words = await list.evaluate(s => [...s.options].filter(o => !o.disabled && !o.hidden && !o.selected && o.value).map(o => o.textContent.trim()));
    const word = words.filter(w => !NO_VALUE.test(w) && w !== row.binding.absentOption).sort((a, b) => rank(a) - rank(b))
      .find((w, _, all) => row.control.t !== "color" || w === "Error" || !all.includes("Error")); // the first colour is often the one drawn already
    if (!word) return null;
    await list.selectOption({ label: word }); return { want: word };
  }
  let field = box.locator(BOX).first();
  if (step === "emptied") { if (!await field.count() || !now.exact) return null; await field.fill(""); return { want: "", field }; }
  if (!await field.count()) { // "px" opens the box
    const unit = box.getByRole("button", { name: "px", exact: true }).filter({ visible: true }).first(), list = box.locator("select:visible").filter({ has: p.locator("option", { hasText: /^px$/ }) }).first();
    if (await unit.count()) await unit.click(); else if (await list.count()) await list.selectOption({ label: "px" }); else return null;
    field = box.locator(BOX).first(); await field.waitFor().catch(() => {}); if (!await field.count()) return null;
  }
  const f = await field.evaluate(e => ({ type: e.type, min: e.min, max: e.max, step: e.step, hex: /hex/i.test(e.getAttribute("aria-label") ?? ""), locked: e.readOnly || e.disabled }));
  if (f.locked) return null;
  const number = () => { const lo = Number(f.min || 0), by = Number(f.step) || 1, hi = f.max === "" ? Infinity : Number(f.max), many = Math.floor((hi - lo) / by);
    const tries = [13, 17, 7, 3, 2, 1, 0].filter(k => k <= many).map(k => String(Number((lo + k * by).toFixed(6)))); return tries.find(v => Number(v) !== Number(now.exact || NaN)) ?? tries[0]; };
  const want = f.type === "number" ? number() : f.hex ? "#3169B8" : row.binding.number ? "7" : "Other words 7";
  await field.fill(want); return { want, field, number: f.type === "number" };
}
/** Is the value a person sees also the stored one? "" = yes. */
function storedRight(h, step, want, before, now, first) {
  const { row } = h, b = row.binding;
  if (step === "Reset") return same(now, first) ? "" : "Reset leaves another value stored than before the first pick";
  if (step === "emptied") return same(now, before) ? "the emptied value is still stored" : "";
  if (same(now, before)) return "Save stored nothing new";
  if (step === "exact" || step === "left") {
    const flat = JSON.stringify(now).toLowerCase(), n = Number(want), factors = [1, b.number?.scale, row.map?.factor].filter(Boolean);
    const numbers = (flat.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
    return (Number.isNaN(n) ? flat.includes(want.toLowerCase().replace(/^#(?=[0-9a-f]{6}$)/, "")) : factors.some(f => numbers.some(v => Math.abs(v - n * f) < 1e-6))) ? "" : "another value is stored than typed";
  }
  const entry = b.valueMap?.find(v => v.option === want); if (!entry || entry.stored === undefined) return "";
  const key = typeof entry.stored === "string" ? entry.stored : JSON.stringify(entry.stored), looks = row.map?.options?.[key];
  const own = Object.values(now).some(v => same(v, entry.stored)), panel = looks && Object.entries(looks).some(([k, v]) => Object.entries(now).some(([n, x]) => n.split("/").pop() === k && same(x, v)));
  return own || panel ? "" : `another value is stored than ${JSON.stringify(entry.stored)}`;
}
/** Does the row show that nothing is set? "Not set", the catalogue's own word for it, or what it showed at first while nothing was stored. */
const unset = (h, v, began, first) => !v.exact && (/^not set$/i.test(v.named) || !!v.named && v.named === h.row.binding.absentOption || !Object.keys(first).length && says(v) === says(began));
/** The four steps of one row. Every step is saved, and read again in an editor and a page loaded after it. */
async function checkRow(walk, row, say) {
  const h = await openRow(walk, row); if (h.why) { say.not(row, walk.width, h.why); return; }
  let first, began, was, bad = false, done = 0, drawn = false; const flat = []; // flat: steps that stored a new value and drew nothing
  try { first = storedAll(h); began = await shown(h); was = { canvas: await calm(walk), page: await openPage(walk, h.place), stored: first }; }
  catch (e) { say.not(row, walk.width, `the first reading ended without a result: ${why(e)}`); return; }
  if (!was.canvas || !was.page) { say.not(row, walk.width, `the ${was.canvas ? "page" : "canvas"} doesn't draw this part`); return; }
  // a number box applies on Enter, an arrow or leaving: the first number row of each kind also gets "left", typed without Enter
  const steps = ["named", "Reset", "exact", "emptied"];
  for (let at = 0; at < steps.length; at++) {
    const step = steps[at];
    const wrong = f => { bad = true; say.wrong(row, walk.width, step, { shown: f.shown ?? "-", stored: f.stored ?? storedAll(h), page: f.page ?? "-", why: f.why }); };
    let before, did, gone = false;
    try {
      before = await shown(h);
      did = await act(h, step === "left" ? "exact" : step); if (!did) { say.lacks(step); continue; }
      let early;
      if (did.field) {
        const { number, lines } = await did.field.evaluate(e => ({ number: e.type === "number", lines: e.localName === "textarea" })), kind = `${h.kind} ${row.control.t}`;
        if (step === "exact" && number && !(walk.left ??= new Set()).has(kind)) { walk.left.add(kind); steps.push("left"); }
        if (step === "left") {
          const soon = await until(() => canvas(walk), v => v && moved(was.canvas, v), LIMITS.still);
          if (moved(was.canvas, soon)) wrong({ shown: did.want, page: "-", why: `the canvas took the number before Enter or leaving: ${tell(soon, [...changed(was.canvas, soon), ...changed(was.canvas, soon, "size")])}` });
          await walk.p.keyboard.press("Tab");
        } else if (!lines) await walk.p.keyboard.press("Enter"); // in a box of several lines Enter is a new line: it draws while typing
        await until(() => canvas(walk), v => v && moved(was.canvas, v), LIMITS.drawn); early = await calm(walk);
        if (step !== "left") {
          // an emptied row may go back to "Not set" and take its box away: then there is no box to keep the cursor
          gone = step === "emptied" && !await did.field.count();
          if (gone) {
            const left = await until(() => shown(h), v => unset(h, v, began, first), LIMITS.still);
            if (!unset(h, left, began, first)) wrong({ shown: says(left), why: "the box went away on emptying and Enter, but the row doesn't show that nothing is set" });
          } else {
            if (!await did.field.evaluate(e => e === e.ownerDocument.activeElement)) wrong({ shown: did.want, why: "the box lost the cursor on typing and Enter" });
            await walk.p.keyboard.press("Tab");
          }
        }
      }
      const seen = await shown(h);
      if (seen.refused) { say.not(row, walk.width, `the editor refuses "${did.want}": ${seen.refused}`, step); await openAgain(h, was); continue; }
      await walk.p.evaluate("window.__beforeSave = true"); await walk.kit.shared.saveSection(walk.p); done++;
      if (await walk.p.evaluate("window.__beforeSave")) await reopen(h); else await showRow(h); // Save may load the editor again itself
      // a pressed unit ("px") beside the pressed word is no value; a row that takes several keeps what it had
      const valueOf = v => { const words = v.named.split(" + ").filter(w => !NO_VALUE.test(w)), named = row.binding.multi && words.includes(did.want) ? did.want : words.join(" + "); return step === "named" ? named : v.exact ?? ""; };
      const fits = v => { const value = valueOf(v); return value === did.want || value !== "" && did.want !== "" && Number(value) === Number(did.want) || value.toLowerCase() === did.want?.toLowerCase(); };
      // a list may load its words after the row stands there: what was picked or typed gets the normal limit to come back
      const back = await until(() => shown(h), v => !["named", "exact", "left"].includes(step) || fits(v));
      const now = { shown: back, stored: storedAll(h), canvas: await calm(walk), page: await openPage(walk, h.place) };
      const value = valueOf(now.shown), equal = fits(now.shown);
      if (["named", "exact", "left"].includes(step) && !equal) wrong({ shown: says(now.shown), stored: now.stored, why: `after Save the row shows another value than "${did.want}"` });
      if (step === "Reset" && says(now.shown) !== says(began)) wrong({ shown: says(now.shown), stored: now.stored, why: `after Reset the row shows another value than at first, "${says(began)}"` });
      if (step === "emptied" && ![began.exact ?? "", ""].includes(value)) wrong({ shown: says(now.shown), stored: now.stored, why: "the emptied box shows a value again after Save" });
      else if (gone && !unset(h, now.shown, began, first)) wrong({ shown: says(now.shown), stored: now.stored, why: "the box went away on emptying, and after Save the row doesn't show that nothing is set" });
      const store = storedRight(h, step, did.want, was.stored, now.stored, first); if (store) wrong({ shown: says(now.shown), stored: now.stored, why: store });
      if (early) { const late = [...changed(early, now.canvas), ...changed(early, now.canvas, "size")]; if (late.length) wrong({ shown: did.want, stored: now.stored, page: tell(now.page, late), why: `canvas late: ${step === "left" ? "after leaving the box" : "after Enter, the cursor in the box,"} it drew ${tell(early, late)}; after Save ${tell(now.canvas, late)}` }); }
      const drew = changed(was.canvas, now.canvas), old = drew.filter(k => now.page?.style[k] !== now.canvas?.style[k]), paged = changed(was.page, now.page);
      // canvas and page have the same width here, so a size that changed in one of them must be the same in both
      const sized = [...new Set([...changed(was.canvas, now.canvas, "size"), ...changed(was.page, now.page, "size")])].filter(k => now.page?.size[k] !== now.canvas?.size[k]);
      const drewNow = moved(was.canvas, now.canvas) || moved(was.page, now.page);
      if (old.length) wrong({ shown: says(now.shown), stored: now.stored, page: tell(now.page, old), why: `the canvas draws ${tell(now.canvas, old)}` });
      else if (sized.length) wrong({ shown: says(now.shown), stored: now.stored, page: tell(now.page, sized), why: `the canvas has another size: ${tell(now.canvas, sized)}` });
      else if (!drew.length && paged.length) wrong({ shown: says(now.shown), stored: now.stored, page: tell(now.page, paged), why: "the page changed, the canvas didn't" });
      say.saw?.(step, { shown: says(now.shown), stored: now.stored, page: drewNow ? tell(now.page, [...new Set([...paged, ...drew, ...changed(was.page, now.page, "size")])]) : "as before" });
      if (drewNow) drawn = true;
      else if (!same(was.stored, now.stored)) {
        // the number typed may be the one drawn already: a second one decides
        if (["exact", "left"].includes(step) && did.number && !(flat.again ??= new Set()).has(step)) { flat.again.add(step); steps.splice(at + 1, 0, step); }
        else flat.push({ step, undoes: was.drew, shown: says(now.shown), stored: now.stored });
      }
      now.drew = drewNow;
      was = now;
    } catch (e) {
      const after = await shown(h).catch(() => null), picked = did?.want && did.want !== before?.exact, lost = after && before && (picked || after.named !== before.named || after.exact !== before.exact);
      if (/expected PATCH response/.test(e.message) && lost) wrong({ shown: says(after), why: `the edit is lost: ${picked ? `"${did.want}" was picked or typed, ` : ""}the row showed "${says(before)}" before it, and Save has nothing to send` });
      else if (/expected PATCH response/.test(e.message) && row.binding.kind !== "scalar") say.not(row, walk.width, "Save has nothing to send after it: a tool, not a value", step);
      else wrong({ why: `the step ended without a result: ${why(e)}` });
      await openAgain(h, was).catch(() => {});
    }
  }
  if (!done && !bad) { say.not(row, walk.width, "offers no value that can be picked, typed, emptied or reset here"); return; }
  if (!drawn && !bad) say.not(row, walk.width, "shown and stored are right, but nothing drawn on canvas or page depends on it", "page");
  if (drawn) for (const f of flat) {
    // a typed value, or taking back a drawn one, must be seen; a named one may look like the part did before
    if (["exact", "left"].includes(f.step) || f.undoes) { bad = true; say.wrong(row, walk.width, f.step, { ...f, page: "as before", why: "stored, but neither canvas nor page draws it, though another step of the row does" }); }
    else say.not(row, walk.width, `"${f.shown}" is stored, but canvas and page look as before it`, f.step);
  }
  say.row(bad, !drawn);
}
/** Leaves an unsaved try and takes up the saved state again. */
async function openAgain(h, was) { await reopen(h); was.canvas = await calm(h.walk); was.stored = storedAll(h); was.page = await openPage(h.walk, h.place); }

module.exports = { readArgs, load, listRows, openWalk, openRow, reopen, showRow, shown, says, storedOf, reporter, QID, WIDTHS, LIMITS, sweep, checkRow };
if (require.main === module) Promise.resolve().then(() => sweep(readArgs(), { name: "check 4", check: checkRow })).then(code => process.exit(code), e => { console.error(`STOPPED | ${why(e)}`); process.exit(2); });
