import type { CDPSession, Page } from "playwright";

const counters = ["RecalcStyleCount", "RecalcStyleDuration", "LayoutCount", "LayoutDuration", "ScriptDuration", "TaskDuration"];
const names = [...counters, "Nodes", "JSEventListeners"];
type Reading = Record<string, number>;
const stop = (cdp: CDPSession) => cdp.send("Profiler.stop");
type Source = { url: string; startLine: number; startColumn: number; lines: Promise<string[]> };
type Profile = Awaited<ReturnType<typeof stop>>["profile"] & { sources: Map<string, Source> };
const round = (n: number) => Math.round(n * 100) / 100;

async function functionsByTime(profiles: Profile[], notes: string[]) {
  type Entry = { name: string; url: string; line: number; column: number; source?: string; selfMs: number; totalMs: number };
  const functions = new Map<string, Entry>();
  const special: Reading = { "(program)": 0, "(garbage collector)": 0, "(idle)": 0 };
  for (const { nodes, samples, timeDeltas, sources } of profiles) {
    if (!samples?.length || samples.length !== timeDeltas?.length) {
      notes.push("Missing CPU samples or intervals");
      continue;
    }
    const parent = new Map<number, number>(), byId = new Map<number, Entry>();
    for (const { id, children, callFrame: frame } of nodes) {
      for (const child of children ?? []) parent.set(child, id);
      const { scriptId, lineNumber, columnNumber, functionName } = frame;
      const script = sources.get(scriptId);
      const name = functionName || "(anonymous)";
      const url = frame.url || script?.url || (script ? "inline #" + scriptId : "(native)");
      const line = lineNumber + 1, column = columnNumber + 1;
      const key = JSON.stringify([name, url, line, column]);
      if (!functions.has(key)) {
        let source;
        if (script && lineNumber >= 0) {
          const index = lineNumber - script.startLine;
          const text = (await script.lines)[index];
          const offset = Math.max(0, columnNumber - (index === 0 ? script.startColumn : 0) - 25);
          const start = Math.min(offset, Math.max(0, (text?.length ?? 0) - 80));
          source = text?.slice(start, start + 80);
          if (source === undefined) source = "[inline source unavailable]";
        }
        functions.set(key, { name, url, line, column, source, selfMs: 0, totalMs: 0 });
      }
      byId.set(id, functions.get(key)!);
    }
    // The same function can occur below several callers, or recursively on one stack.
    samples.forEach((leaf, i) => {
      const ms = timeDeltas[i]! / 1000;
      const seen = new Set<Entry>();
      for (let id: number | undefined = leaf; id !== undefined; id = parent.get(id)) {
        const fn = byId.get(id)!;
        if (seen.has(fn)) continue;
        seen.add(fn);
        if (id === leaf) fn.selfMs += ms;
        fn.totalMs += ms;
      }
    });
  }
  const rows = [...functions.values()].filter(fn => {
    if (!Object.hasOwn(special, fn.name)) return fn.name !== "(root)" && fn.totalMs > 0;
    special[fn.name]! += fn.selfMs;
    return false;
  });
  for (const key of Object.keys(special)) special[key] = round(special[key]!);
  for (const fn of rows) {
    fn.selfMs = round(fn.selfMs);
    fn.totalMs = round(fn.totalMs);
  }
  const top = (field: "selfMs" | "totalMs") => rows.filter(fn => fn[field] > 0)
    .sort((a, b) => b[field] - a[field]).slice(0, 25);
  const self = top("selfMs"), total = top("totalMs");
  // A hot function on one tree may be outside both top lists on the other.
  const other = rows.filter(fn => !self.includes(fn) && !total.includes(fn));
  return { profiles: profiles.length, special, self, total, other };
}

export async function pageWork(page: Page, width: number) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  let notes: string[] = [], before: Reading | undefined, leaving: Reading | undefined, arrived: Promise<Reading> | undefined;
  let profiling = false;
  const sources = new Map<string, Source>(), profiles: Profile[] = [];
  const missed = (error: unknown) => { notes.push(String(error).split("\n")[0]!); };
  async function read(): Promise<Reading> {
    const result = await cdp.send("Performance.getMetrics").catch(missed);
    return Object.fromEntries((result?.metrics ?? []).filter(m => names.includes(m.name))
      .map(m => [m.name, m.name.endsWith("Duration") ? m.value * 1000 : m.value]));
  }
  page.on("framenavigated", frame => {
    if (before && frame === page.mainFrame()) arrived = read();
  });
  if (process.env.WALK_PROFILE && width === 1280) cdp.on("Debugger.scriptParsed", ({ scriptId, url, startLine, startColumn }) => {
    if (!startLine && !startColumn && url && url !== "about:srcdoc") return;
    // Script ids from the departing document may be gone by Profiler.stop.
    const lines = cdp.send("Debugger.getScriptSource", { scriptId })
      .then(r => r.scriptSource.split(/\r?\n/), () => []);
    sources.set(scriptId, { url, startLine, startColumn, lines });
  });
  async function begin(action: string) {
    profiling = !!process.env.WALK_PROFILE && width === 1280 && /^(Save|Reload section|Open section)( · |$)/.test(action);
    if (profiling) {
      await cdp.send("Debugger.enable").catch(missed);
      await cdp.send("Debugger.setSkipAllPauses", { skip: true }).catch(missed);
      await cdp.send("Profiler.enable").catch(missed);
      await cdp.send("Profiler.setSamplingInterval", { interval: 1000 }).catch(missed);
      await cdp.send("Profiler.start").catch(missed);
    }
    before = await read();
  }
  async function saveProfile() {
    const result = await stop(cdp).catch(missed);
    if (result) profiles.push({ ...result.profile, sources: new Map(sources) });
  }
  // Hold the main document response until the old renderer has answered.
  async function beforeCommit() {
    if (!before) return;
    leaving = await read();
    if (profiling && page.url() !== "about:blank") {
      // A renderer swap can discard the old profile. Split while the response is held.
      await saveProfile();
      await cdp.send("Profiler.start").catch(missed);
    }
  }
  async function finish() {
    if (!before) return { notes: ["Step did not reach the press"] };
    const after = await read();
    if (profiling) {
      await saveProfile();
      await cdp.send("Profiler.disable").catch(missed);
      await cdp.send("Debugger.disable").catch(missed);
    }
    const first = await arrived;
    const metrics: Reading = {};
    if (!!leaving !== !!first) notes.push("Missed a navigation boundary, counters may be partial");
    // Chrome can carry cumulative counters across a reload. Check at commit
    // before new work can hide a reset. Nodes and listeners are gauges.
    const reset = leaving && counters.some(k => Math.min(first?.[k] ?? Infinity, after[k]!) < leaving![k]!);
    if (reset) notes.push("Counters restarted, unload work after the old reading may be missing");
    for (const key of names) {
      const delta = after[key]! - before[key]! + (reset && counters.includes(key) ? leaving![key]! : 0);
      if (!Number.isFinite(delta) || (delta < 0 && counters.includes(key))) notes.push("Missing or reset " + key);
      else metrics[key] = round(delta);
    }
    const cpu = profiling ? await functionsByTime(profiles, notes) : undefined;
    const result = { metrics, readings: { before, leaving, first, after }, cpu, notes };
    before = leaving = arrived = undefined;
    notes = [];
    profiles.length = 0;
    sources.clear();
    return result;
  }
  return { begin, beforeCommit, finish };
}
