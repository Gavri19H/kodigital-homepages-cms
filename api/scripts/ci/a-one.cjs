// prints RED<tab>file<tab>case<tab>message<tab>places and FILE<tab>file<tab>exit<tab>passed<tab>failed<tab>skipped<tab>seconds
const fs = require("fs"); const [f, j, l, x, s] = process.argv.slice(2);
const clean = t => String(t || "").replace(/\x1b\[[0-9;]*m/g, "").replace(/\s+/g, " ").trim(); const at = t => { const m = [...String(t || "").matchAll(/((?:src|test|scripts)\/[\w./-]+\.\w+):(\d+)/g)].map(a => a[1] + ":" + a[2]); return [...new Set([...m.filter(a => a.startsWith("src")).slice(0, 2), ...m.filter(a => a.startsWith("test")).slice(0, 1)])].join(" "); }; let p = 0, r = 0, k = 0, out = [];
try {
  for (const t of JSON.parse(fs.readFileSync(j, "utf8")).testResults) {
    if (!t.assertionResults.length && t.status === "failed") { r++; out.push(["RED", f, "(file)", clean(t.message).slice(0, 400), at(t.message)]); }
    for (const a of t.assertionResults) {
      if (a.status === "passed") p++; else if (a.status === "failed") { r++; out.push(["RED", f, clean([...a.ancestorTitles, a.title].join(" > ")), clean((a.failureMessages || [])[0]).slice(0, 400), at((a.failureMessages || [])[0])]); } else k++;
    }
  }
} catch {
  const log = fs.existsSync(l) ? clean(fs.readFileSync(l, "utf8").replace(/\n/g, " \u2028 ")).split("\u2028") : [];
  for (const a of log) { if (/^ ?✓/.test(a)) p++; else if (/^ ?×/.test(a)) { r++; out.push(["RED", f, a.trim().slice(2), "(no report: ended early)"]); } }
  out.push(["RED", f, "(file)", (x === "124" || x === "137" ? "TIMED OUT; last: " : "NO REPORT; last: ") + log.slice(-3).join(" / ").slice(0, 300)]);
}
process.stdout.write([...out, ["FILE", f, x, p, r, k, s]].map(a => a.join("\t")).join("\n") + "\n");
