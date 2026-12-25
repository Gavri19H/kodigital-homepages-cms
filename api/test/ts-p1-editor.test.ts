// P1, the editor script (contract 28.B): every setting is a variable. Change, save, load again, compare; empty it; reset it;
// beside an older stored value. Runs to its end and prints one list; a flag never fails the run, a run that checks nothing does.
// SHARD=i/n cuts it in parts, TS_OUT names the list, P1_ONLY=part-a,part-b picks parts, P1_CHECK=1 runs the self-check instead.
import { appendFileSync, existsSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { expect, it } from "vitest";
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { startHost, type Obj } from "./ts-p1-host";
import { bindingOf, funnelFor, items, nodeFor, older, partPlace, run, Runner, settingsOf, type Funnel, type Item, type Line } from "./ts-p1-run";
import { screens } from "./ts-p1-screens";

const [shard, of] = (process.env.SHARD ?? "0/1").split("/").map(Number) as [number, number];
const OUT = process.env.TS_OUT, TABS = Number(process.env.P1_TABS ?? 6), LIMIT = Number(process.env.P1_SECONDS ?? 240) * 1000;
// P1_CHECK=1: only the self-check, on small parts: does the script name a value that is dropped in secret?
const check = process.env.P1_CHECK === "1", only = check ? "part-divider,part-text,part-legal,part-rating".split(",") : process.env.P1_ONLY?.split(","), drops = check ? 99 : 0;
const has = existsSync(chromium.executablePath());

it.skipIf(!has)(`P1 changes, saves and reads back every setting, part ${shard} of ${of}`, async () => {
  const begin = Date.now(), lines: Line[] = [], over = () => Date.now() - begin > LIMIT, times: Record<string, number> = {};
  if (OUT) writeFileSync(OUT, "");
  const tell = (place: string) => (l: Omit<Line, "script" | "width" | "place">) => {
    const line: Line = { script: "P1", width: 1280, place, ...l };
    lines.push(line);
    if (OUT) appendFileSync(OUT, JSON.stringify(line) + "\n");
    if (line.answer !== "RIGHT") console.log("TS|" + JSON.stringify(line));
  };
  const host = await startHost(TABS), rates: string[] = [];
  try {
    // Beside the parts, so neither uses up the other's time.
    const beside = check ? null : screens(shard, of, tell("screen"), over, times, only, 2).catch((e: Error) => console.log("P1 screens ended early: " + e.message.slice(0, 200)));
    const funnels: Funnel[] = [];
    for (let i = 0; i < TABS; i++) funnels.push(await funnelFor(host, i));
    // One queue; the kinds of one part stay in one shard, one after the other, so the later kinds only do what is left.
    const entries = [...new Set(items(CATALOGUE).map(i => i.entry))].filter((e, i) => only ? only.includes(e) : i % of === shard);
    const queue = entries.map(e => items(CATALOGUE).filter(i => i.entry === e)), dropped: { item: Item; right: Set<string> }[] = [], later: (() => Promise<void>)[][] = host.tabs.map(() => []), end: (() => void)[] = [];
    await Promise.all(host.tabs.map(async (tab, n) => {
      for (let list; (list = queue.shift());) {
        const entry = list[0]!.entry, t0 = Date.now(), told = new Set<string>(), out = tell("editor"), say = (l: Parameters<typeof out>[0]) => { told.add(l.setting.split("#")[0]!); out(l); }, r = new Runner(say, over), why = new Set<string>();
        for (const item of check ? list.slice(0, 1) : list) {
          if (over()) { why.add("time was up"); break; }
          if (!item.type) { why.add("no part type opens this panel"); continue; }
          try {
            const node = nodeFor(funnels[n]!, item), p = partPlace(host, tab, funnels[n]!, item, node);
            const rest = await r.all(p, { more: item.more && !check });
            later[n]!.push(() => rest().catch(e => { why.add(`${item.type}: ${(e as Error).message.split("\n")[0]!.slice(0, 140)}`); }));
            if (item.more) {
              later[n]!.unshift(async () => { await p.clean(); await p.open(); await older(r, p, item, node, (await run(p, { mode: "read" })).fields, say, over); });
              dropped.push({ item, right: new Set([...r.done].filter(([, a]) => a === "RIGHT").map(([k]) => k)) });
            }
          } catch (e) { why.add(`${item.type}: ${(e as Error).message.split("\n")[0]!.slice(0, 140)}`); }
        }
        end.push(() => { for (const id of settingsOf(entry)) if (!told.has(id)) say({ setting: id, start: "", value: "", expected: "", got: "", contract: "", answer: "NOT CHECKED", ms: 0,
          why: r.locked[id] ? "not reached: locked, " + r.locked[id] : "not reached: " + ([...why].join("; ") || (r.seen.has(id) ? "shown, but nothing to set on it" : over() ? "time was up before its hidden choices" : "never came up on the panel")) }); });
        times[entry] = Date.now() - t0;
      }
    }));
    // The self-check: one value of each save is put back in secret. The script must name that setting.
    const picked = dropped.filter(d => d.right.size > 3).sort((a, b) => a.item.entry < b.item.entry ? -1 : 1).slice(0, drops);
    let hit = 0, tried = 0;
    await Promise.all(host.tabs.map(async (tab, n) => {
      for (let d; (d = picked.shift());) {
        if (Date.now() - begin > LIMIT + 70_000) break;
        const can = [...d.right].filter(k => { const b = bindingOf(k); return b?.kind === "scalar" && (b.owner ?? "part") === "part" && /^(props|design_overrides|layout)\./.test(b.path) && !b.typePaths; });
        const secret = can[(d.item.entry.length * 31) % Math.max(1, can.length)];
        if (!secret) continue;
        const node = nodeFor(funnels[n]!, d.item), p = partPlace(host, tab, funnels[n]!, d.item, node), path = String(bindingOf(secret)!.path).split("."), named = new Set<string>();
        let did = 0;
        tab.tamper = body => {
          const text = typeof body.content_json === "string", c: Obj | undefined = text ? JSON.parse(body.content_json) : body.content_json;
          const part = c?.components?.find((x: Obj) => x.question_id === "q_p1"), last = path.at(-1)!, parent = path.slice(0, -1).reduce((v: any, k) => v?.[k], part), was = path.reduce((v: any, k) => v?.[k], node as any);
          if (parent && JSON.stringify(parent[last]) !== JSON.stringify(was)) { did++; if (was === undefined) delete parent[last]; else parent[last] = was; }
          return text ? { ...body, content_json: JSON.stringify(c) } : body;
        };
        const quietly = new Runner(l => { if (l.answer === "WRONG") named.add(l.setting); }, () => Date.now() - begin > LIMIT + 70_000);
        await quietly.settle(p, "set", null, "as added").catch(() => null);
        tab.tamper = null;
        if (!did) continue;
        tried++;
        if (named.has(secret)) hit++;
        rates.push(`${secret}: ${named.has(secret) ? "named" : "MISSED"}, ${named.size} flagged`);
        console.log("P1 drop " + rates.at(-1));
      }
    }));
    // Then what else is asked of each setting: beside an older value, hidden choices, emptied.
    await Promise.all(later.map(async list => { for (const work of list) if (!check && !over()) await work().catch(e => console.log("P1 later: " + (e as Error).message.split("\n")[0])); }));
    await beside;
    end.forEach(tellRest => tellRest());
    console.log(`P1 self-check: ${hit} of ${tried} secretly dropped values named\n  ` + rates.join("\n  "));
    if (tried) expect(hit, "the script must see dropped values").toBeGreaterThan(0);
  } finally { await host.stop(); }
  const count: Record<string, number> = {};
  for (const l of lines) count[l.answer] = (count[l.answer] ?? 0) + 1;
  const reached = new Set(lines.filter(l => !l.why?.startsWith("not reached")).map(l => l.setting.split("#")[0])), missed = lines.filter(l => l.why?.startsWith("not reached"));
  console.log("P1 seconds per part: " + Object.entries(times).map(([k, v]) => `${k} ${Math.round(v / 1000)}`).join(", "));
  console.log(`P1 part ${shard}/${of}: ${JSON.stringify(count)}, settings reached ${reached.size}, not reached ${missed.length}, ${Math.round((Date.now() - begin) / 1000)} s`);
  expect(lines.some(l => l.answer === "RIGHT"), "nothing was checked").toBe(true);
}, LIMIT + 120_000);
