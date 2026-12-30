// node api/test/walk/side-by-side.mjs /path/to/unpacked-artifacts
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { basename, join, relative, resolve, sep } from "node:path";
import { isDeepStrictEqual } from "node:util";

if (!process.argv[2]) throw Error("Expected a directory containing live-* and new-* artifacts");
const root = resolve(process.argv[2]);
const pairs = new Map();
const logs = [];
const escape = text => String(text).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
function link(file) {
  const path = relative(root, file);
  if (path.startsWith("..")) throw Error("Image outside artifact directory");
  return path.split(sep).map(encodeURIComponent).join("/");
}
const issues = new Map();
const idOf = row => [row.walk, row.width, row.step].join("-");
const records = file => readFileSync(file, "utf8").split(/\r?\n/).filter(line => line.trim());
function diagnostic(source, name, row) {
  const pair = pairs.get(idOf(row)), step = pair?.[source]?.row;
  const sandbox = /serviceWorker.*sandboxed/i.test(row.message);
  // Trial saves reloaded but did not yet record the navigation flag.
  const aborted = /ERR_ABORTED/.test(row.error) && /^Save\b/.test(step?.action) && step.reloaded !== false;
  const message = sandbox ? "Sandboxed serviceWorker" : aborted ? "Aborted requests during Save reload" :
    name + " " + (row.message ?? [row.method, row.path, row.status, row.error].filter(Boolean).join(" "));
  const issue = issues.get(message) ?? { live: 0, new: 0, steps: new Set(), common: sandbox || aborted };
  issue[source]++;
  if (pair) issue.steps.add(pair);
  issues.set(message, issue);
}
function read(folder, source) {
  const file = join(folder, "steps.jsonl");
  if (source && existsSync(file)) {
    for (const raw of records(file)) {
      const row = JSON.parse(raw);
      const id = idOf(row);
      const pair = pairs.get(id) ?? { id, reasons: [] };
      if (pair[source]) throw Error("Duplicate " + source + " step " + id);
      pair[source] = { row, raw, folder };
      pairs.set(id, pair);
    }
    for (const name of ["console-errors", "page-errors", "failed-requests", "slow-requests"]) {
      const log = join(folder, name + ".jsonl");
      if (!existsSync(log)) continue;
      if (name !== "slow-requests") for (const raw of records(log)) diagnostic(source, name, JSON.parse(raw));
      logs.push('<a href="' + link(log) + '">' + escape(basename(folder) + " " + name) + '</a>');
    }
  }
  for (const dir of readdirSync(folder, { withFileTypes: true })) {
    if (dir.isDirectory()) read(join(folder, dir.name), /^(live|new)-/.exec(dir.name)?.[1] ?? source);
  }
}
read(root);
if (!pairs.size) throw Error("No steps.jsonl in unpacked live-* or new-* folders");

const important = new Map(), other = new Map(), times = new Map();
function note(group, message, pair) {
  if (!group.has(message)) group.set(message, new Set());
  group.get(message).add(pair.id);
  if (group === important) pair.reasons.push(message);
}
const show = value => typeof value === "string" ? "'" + value.replace(/\s+/g, " ") + "'" : JSON.stringify(value) ?? "absent";
function compare(pair, group, name, a, b) {
  if (isDeepStrictEqual(a, b)) return;
  if (a && b && typeof a === "object" && typeof b === "object" && group === important) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) compare(pair, group, name + "." + key, a[key], b[key]);
    return;
  }
  note(group, name + ": live " + show(a) + ", new " + show(b), pair);
}

function kind(action) {
  if (/^(Layers|Canvas) ·/.test(action)) return "Pick element";
  if (/ · Width ·/.test(action)) return "Width to paint";
  if (/ · Border colour ·/.test(action)) return "Border to paint";
  return action.split(" · ")[0];
}
const elapsed = row => row.ms - (row.walkPause ?? 0);
function differences(pair) {
  const a = pair.live?.row, b = pair.new?.row;
  if (!a || !b) return note(important, a ? "missing new" : "missing live", pair);
  if (!!a.failed !== !!b.failed) {
    const failed = a.failed ? a : b;
    note(important, (a.failed ? "live" : "new") + " failed " + failed.action + " " + (failed.problems ?? []).join(" "), pair);
  }
  const before = a.seen ?? {}, after = b.seen ?? {};
  for (const key of ["canvas", "save", "status"]) compare(pair, important, key, before[key], after[key]);
  if (a.stored !== undefined && b.stored !== undefined) compare(pair, important, "stored", a.stored, b.stored);
  const reload = /^Reload/.test(a.action);
  compare(pair, other, "action", a.action, b.action);
  compare(pair, other, "tab", before.tab, after.tab);
  compare(pair, other, "element", before.element, after.element);
  const [buttonA, ...drawerA] = (before.checks ?? "").split(" · ");
  const [buttonB, ...drawerB] = (after.checks ?? "").split(" · ");
  compare(pair, other, "Checks button", buttonA, buttonB);
  compare(pair, other, "Checks panel", drawerA.join(" · "), drawerB.join(" · "));
  for (let i = 0; i < Math.max(before.rows?.length ?? 0, after.rows?.length ?? 0); i++) {
    const x = before.rows?.[i], y = after.rows?.[i];
    for (const key of ["value", "word", "hint", "reset", "label"]) {
      const stored = reload && (key === "value" || key === "word");
      compare(pair, stored ? important : other, (stored ? "after reload " : "") + key, x?.[key], y?.[key]);
    }
  }
  if (a.failed || b.failed) return;
  const name = kind(a.action);
  if (!times.has(name)) times.set(name, []);
  times.get(name).push(pair);
}
for (const pair of pairs.values()) differences(pair);

const counts = [];
for (const [message, issue] of issues) {
  const line = message + " (live " + issue.live + ", new " + issue.new + ")";
  if (!issue.live && !issue.common && issue.steps.size) {
    for (const pair of issue.steps) note(important, line, pair);
  } else counts.push(line);
}
const ordered = [...pairs.values()].sort((a, b) =>
  Number(!!b.reasons.length) - Number(!!a.reasons.length) || a.id.localeCompare(b.id, "en", { numeric: true }));
const changed = ordered.filter(item => item.reasons.length);
const title = item => item.id + " · " + (item.new ?? item.live).row.action;
function lines(group, ids) {
  const entries = [...group];
  if (!ids) entries.sort((a, b) => b[1].size - a[1].size);
  return entries.map(([message, steps]) =>
    message + ", " + steps.size + (steps.size === 1 ? " step" : " steps") +
    (ids ? " — " + [...steps].slice(0, 3).join(", ") + (steps.size > 3 ? ", …" : "") : ""));
}
function mean(rows, get) {
  const values = rows.map(get).filter(Number.isFinite);
  return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : "—";
}
const table = [["kind of press", "live", "new", "server", "page", "rest"]];
for (const [name, group] of times) {
  const live = group.map(p => p.live.row), newer = group.map(p => p.new.row);
  const both = get => mean(live, get) + " / " + mean(newer, get);
  table.push([name, mean(live, elapsed), mean(newer, elapsed), both(r => r.serverMs), both(r => r.page?.sum),
    both(r => r.restWithoutPause ?? r.rest)]);
}
function format(rows) {
  const widths = rows[0].map((_, i) => Math.max(...rows.map(row => String(row[i]).length)));
  return rows.map(row => row.map((v, i) => i ? String(v).padStart(widths[i]) : v.padEnd(widths[i])).join(" | "));
}

const location = fn => fn.url + ":" + fn.line + ":" + fn.column;
function cpuLines(name, group) {
  const paired = group.filter(p => p.live.row.cdp?.cpu?.profiles && p.new.row.cdp?.cpu?.profiles);
  if (!paired.length) return [];
  const functions = new Map();
  for (const pair of paired) for (const side of ["live", "new"]) {
    const { self, total, other } = pair[side].row.cdp.cpu;
    const seen = new Set();
    for (const fn of [...self, ...total, ...other]) {
      const place = location(fn);
      if (seen.has(place + " " + fn.name)) continue; // in both top lists
      seen.add(place + " " + fn.name);
      // Inline scripts can move by thousands of lines between builds.
      const key = JSON.stringify([fn.name, fn.url.replace(/^inline #\d+$/, "inline"), fn.source?.trim() || place]);
      const entry = functions.get(key) ?? { fn, selfMs: [0, 0], totalMs: [0, 0] };
      const i = side === "live" ? 0 : 1;
      entry[side] = place;
      for (const field of ["selfMs", "totalMs"]) entry[field][i] += fn[field] / paired.length;
      functions.set(key, entry);
    }
  }
  const lines = [];
  for (const field of ["selfMs", "totalMs"]) {
    const diff = f => f[field][1] - f[field][0];
    lines.push("", name + " · " + (field === "selfMs" ? "SELF" : "TOTAL") + " (mean ms, 1280, n=" + paired.length + ")",
      "    live |      new |    delta | function · live → new location · inline source");
    for (const f of [...functions.values()].filter(f => f[field].some(Boolean))
      .sort((a, b) => Math.abs(diff(b)) - Math.abs(diff(a))).slice(0, 15)) {
      const where = f.live === f.new ? f.live : (f.live ?? "—") + " → " + (f.new ?? "—");
      lines.push([...f[field], diff(f)].map(n => n.toFixed(2).padStart(8)).join(" | ") +
        " | " + f.fn.name + " · " + where + (f.fn.source ? " · " + f.fn.source : ""));
    }
  }
  return lines;
}

function pageLines() {
  if (!ordered.some(p => p.live?.row.cdp || p.new?.row.cdp)) return [];
  const out = ["", "PAGE WORK (means, live / new, durations in ms, counts are changes)",
    "390 has no CPU profiling. At 1280 only Save, Reload section and Open section include profiler overhead (1 ms sampling).",
    "CDP includes settling time. Step times exclude walk pauses. Two profiles split at the held navigation response omit the stop/start gap.",
    "CPU delta = new − live, ranked by absolute change. Inline matches use name, URL and source excerpt. A missing side has zero samples."];
  for (const width of [390, 1280]) {
    const rows = [["kind of press · " + width, "step ms", "style rounds", "style ms", "layouts", "layout ms", "script ms"]];
    for (const [name, group] of times) {
      const pairs = group.filter(p => p.live.row.width === width && p.live.row.cdp?.metrics && p.new.row.cdp?.metrics);
      if (!pairs.length) continue;
      const both = get => ["live", "new"].map(side => mean(pairs, p => get(p[side].row))).join(" / ");
      rows.push([name, both(elapsed), ...["RecalcStyleCount", "RecalcStyleDuration", "LayoutCount", "LayoutDuration", "ScriptDuration"]
        .map(key => both(r => r.cdp.metrics[key]))]);
    }
    if (rows.length > 1) out.push("", ...format(rows));
  }
  for (const name of ["Save", "Reload section", "Open section"]) out.push(...cpuLines(name, times.get(name) ?? []));
  for (const p of ordered) for (const side of ["live", "new"]) {
    for (const note of p[side]?.row.cdp?.notes ?? []) out.push(p.id + " " + side + " · " + note);
  }
  return out;
}
const summary = ["WORTH LOOKING AT", ...(important.size ? lines(important, true) : ["None"]),
  "", "OTHER DIFFERENCES AND DIAGNOSTICS", ...lines(other, false), ...counts,
  "", "TIMES (mean ms, successful pairs, walkPause excluded where recorded)",
  "Server / page / rest columns show live / new. Server runs in the walk process and may overlap page work. — = unavailable.",
  ...format(table), ...pageLines(), ""].join("\n");
writeFileSync(join(root, "different.txt"), summary);

function column(name, record) {
  if (!record) return '<div><strong>' + name + ' · Missing step</strong></div>';
  const { row, folder, raw } = record;
  const cpu = row.cdp?.cpu;
  const detail = cpu ? JSON.stringify(row, (_, value) => value === cpu ? undefined : value) : raw;
  const list = field => cpu[field].map(fn => fn[field + "Ms"].toFixed(2).padStart(8) + "  " + fn.name + " · " +
    location(fn) + (fn.source ? " · " + fn.source : ""));
  const profile = cpu ? "<details><summary>CPU · 1 ms sampling · " + cpu.profiles + " recording(s)</summary><pre>" +
    escape([JSON.stringify(cpu.special), "SELF ms", ...list("self"), "", "TOTAL ms", ...list("total")].join("\n")) + "</pre></details>" : "";
  const pictures = (row.images ?? []).map(image => {
    const href = link(resolve(folder, image));
    return '<a href="' + href + '"><img loading="lazy" alt="' + escape(row.action) + '" src="' + href + '"></a>';
  }).join("");
  return `<div><h3>${name} · ${escape(elapsed(row))} ms ${row.failed ? "<strong>Failed</strong>" : ""}</h3>
    ${pictures || "<p>Picture unavailable</p>"}${profile}<pre>${escape(detail)}</pre></div>`;
}
const sections = ordered.map(item => `<section id="${escape(item.id)}" class="${item.reasons.length ? "changed" : ""}">
  <h2><a href="#${escape(item.id)}">${escape(title(item))}</a>
  ${item.reasons.length ? "<strong>Worth looking at · " + escape(item.reasons.join(", ")) + "</strong>" : ""}</h2>
  <article>${column("Live", item.live)}${column("New", item.new)}</article></section>`);
writeFileSync(join(root, "index.html"), `<!doctype html>
<html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Editor walk · Live and new</title><style>
body{font:15px/1.48 system-ui,sans-serif;color:#182839;background:#f3f6fa;margin:1.5rem}
h1{margin:0}h2{font-size:17px;margin:0}h3{font-size:14px}a{color:#184982}
section{background:white;border-left:5px solid #bcc9da;padding:1rem;margin:1rem 0}
.changed{border-color:#ce5600}strong{color:#a53109;background:#fff1da;padding:.2rem .5rem;margin-left:.5rem}
article{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1rem}
img{max-width:100%;height:auto;display:block;margin:0 auto .6rem;border:1px solid #d4deeb}
pre{white-space:pre-wrap;overflow-wrap:anywhere;background:#f4f7fa;padding:.75rem;font-size:12px}
details a{display:block}</style><body>
<h1>Editor walk</h1><p>${changed.length} worth looking at out of ${ordered.length} steps · Live left, new right · Click a picture for full size · <a href="different.txt">Differences and times</a></p>
<details><summary>Diagnostics</summary>${logs.join("")}</details>
${sections.join("\n")}</body></html>\n`);
console.log(changed.length, "worth looking at out of", ordered.length, "steps in", root);
