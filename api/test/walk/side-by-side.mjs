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
function read(folder, source) {
  const file = join(folder, "steps.jsonl");
  if (source && existsSync(file)) {
    for (const raw of readFileSync(file, "utf8").split(/\r?\n/).filter(line => line.trim())) {
      const row = JSON.parse(raw);
      const id = [row.walk, row.width, row.step].join("-");
      const pair = pairs.get(id) ?? { id };
      if (pair[source]) throw Error("Duplicate " + source + " step " + id);
      pair[source] = { row, raw, folder };
      pairs.set(id, pair);
    }
    for (const name of ["console-errors", "page-errors", "failed-requests", "slow-requests"]) {
      const log = join(folder, name + ".jsonl");
      if (existsSync(log)) logs.push('<a href="' + link(log) + '">' + escape(basename(folder) + " " + name) + '</a>');
    }
  }
  for (const dir of readdirSync(folder, { withFileTypes: true })) {
    if (dir.isDirectory()) read(join(folder, dir.name), /^(live|new)-/.exec(dir.name)?.[1] ?? source);
  }
}
read(root);
if (!pairs.size) throw Error("No steps.jsonl in unpacked live-* or new-* folders");

function differences(a, b) {
  if (!a || !b) return [a ? "missing new" : "missing live"];
  const reasons = [];
  if (!!a.failed !== !!b.failed) reasons.push((a.failed ? "live" : "new") + " failed");
  if (a.action !== b.action) reasons.push("different action words");
  const before = a.seen ?? {}, after = b.seen ?? {};
  for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (isDeepStrictEqual(before[name], after[name])) continue;
    if (name !== "rows") { reasons.push(name); continue; }
    const fields = ["value", "word", "hint", "reset", "label"].filter(k =>
      !isDeepStrictEqual(before.rows?.map(r => r[k]), after.rows?.map(r => r[k])));
    reasons.push(...(fields.length ? fields : ["row"]));
  }
  const slower = Math.max(a.ms, b.ms), faster = Math.min(a.ms, b.ms);
  if (slower > 1.5 * faster && slower - faster >= 300) {
    reasons.push((a.ms > b.ms ? "live" : "new") + " slower by " + (slower - faster) + " ms");
  }
  return reasons;
}

const ordered = [...pairs.values()].map(pair => ({
  ...pair, reasons: differences(pair.live?.row, pair.new?.row),
})).sort((a, b) => Number(!!b.reasons.length) - Number(!!a.reasons.length) || a.id.localeCompare(b.id, "en", { numeric: true }));
const changed = ordered.filter(item => item.reasons.length);
const title = item => item.id + " · " + (item.new ?? item.live).row.action;
const summary = changed.slice(0, 60).map(item =>
  (title(item) + " — " + item.reasons.join(", ")).replace(/[\r\n]+/g, " ") + "\n").join("");
writeFileSync(join(root, "different.txt"), summary);

function column(name, record) {
  if (!record) return '<div><strong>' + name + ' · Missing step</strong></div>';
  const { row, folder, raw } = record;
  const pictures = (row.images ?? []).map(image => {
    const href = link(resolve(folder, image));
    return '<a href="' + href + '"><img loading="lazy" alt="' + escape(row.action) + '" src="' + href + '"></a>';
  }).join("");
  return `<div><h3>${name} · ${escape(row.ms)} ms ${row.failed ? "<strong>Failed</strong>" : ""}</h3>
    ${pictures || "<p>Picture unavailable</p>"}<pre>${escape(raw)}</pre></div>`;
}
const sections = ordered.map(item => `<section id="${escape(item.id)}" class="${item.reasons.length ? "changed" : ""}">
  <h2><a href="#${escape(item.id)}">${escape(title(item))}</a>
  ${item.reasons.length ? "<strong>Different · " + escape(item.reasons.join(", ")) + "</strong>" : ""}</h2>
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
<h1>Editor walk</h1><p>${changed.length} different of ${ordered.length} steps · Live left, new right · Click a picture for full size · <a href="different.txt">First 60 differences</a></p>
<details><summary>Diagnostics</summary>${logs.join("")}</details>
${sections.join("\n")}</body></html>\n`);
console.log(changed.length, "different of", ordered.length, "steps in", root);
