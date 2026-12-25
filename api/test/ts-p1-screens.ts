// The screens outside the parts, by the ways in of test/ts-screens.ts.
import { CATALOGUE } from "../src/admin/leadgen/inspector/catalogue.generated";
import { EDITOR, startHost } from "./ts-p1-host";
import { press, quiet, Runner, settingsOf, type Line, type Place } from "./ts-p1-run";
import { OPEN_ONLY, openScreens, SCREENS, type Screen } from "./ts-screens";

type Say = (l: Omit<Line, "script" | "width" | "place">) => void;
export async function screens(shard: number, of: number, out: Say, over: () => boolean, times: Record<string, number>, only?: string[], workers = 3): Promise<void> {
  const panelOf = (s: Screen) => /data-insp-entry="([^"]+)"/.exec(s.open.ready)?.[1] ?? s.id;
  const entries = CATALOGUE.filter(e => e.kind === "screen").map(e => e.id).filter((e, i) => only ? only.includes(e) : i % of === shard);
  const told = new Set<string>(), why = new Map<string, string>(), queue = [...entries];
  const say: Say = l => { told.add(l.setting.split("#")[0]!); out(l); };
  let seedSays = "";
  await Promise.all(Array.from({ length: Math.min(workers, entries.length) }, async () => {
    const data = await openScreens().catch((e: Error) => { seedSays = e.message.slice(0, 200); return null; });
    if (!data) return;
    const host = await startHost(1, { db: data.db.db, environment: data.db.environment }), tab = host.tabs[0]!;
    try {
      for (let entry; (entry = queue.shift());) {
        const ways = SCREENS.filter(s => panelOf(s) === entry), t0 = Date.now(), r = new Runner(say, over);
        if (!ways.length) why.set(entry, OPEN_ONLY.some(o => o.id === entry) ? "a screen without a record: " + OPEN_ONLY.find(o => o.id === entry)!.why : "no way in: not in ts-screens.ts");
        for (const [i, s] of ways.entries()) {
          if (over()) { why.set(entry, "time was up"); break; }
          const own = !s.save.button.startsWith("["), root = `[data-insp-entry="${panelOf(s)}"]`;
          const put = (record: any) => async () => { await data.save(s, structuredClone(record)); };
          let last = await data.read(s);
          const p: Place = {
            name: s.id, root, tab, clean: put(s.example(data.ids)),
            keep: () => put(last),
            open: async () => {
              await tab.page.goto("about:blank"); // a change of only the #tab would not load the page again
              await tab.page.goto(EDITOR + "/admin/leadgen" + s.open.path(data.ids), { waitUntil: "domcontentloaded" });
              for (const click of s.open.clicks ?? []) await tab.page.locator(click).first().click();
              await tab.page.locator(s.open.ready).first().waitFor({ state: "visible", timeout: 10_000 });
              await quiet(tab);
            },
            save: async () => {
              if (own) await tab.page.evaluate(q => {
                const doc = (globalThis as any).document, box = [...doc.querySelectorAll(q)].find((e: any) => e.checkVisibility());
                doc.querySelectorAll("[data-p1-save]").forEach((e: any) => e.removeAttribute("data-p1-save"));
                [...(box?.querySelectorAll("button") ?? []), ...doc.querySelectorAll("button")].find((b: any) => b.checkVisibility() && /^\s*Save\b/.test(b.textContent))?.setAttribute("data-p1-save", "");
              }, root);
              const saved = await press(tab, own ? "[data-p1-save]" : s.save.button);
              last = await data.read(s);
              return saved;
            },
          };
          try { await (await r.all(p, { more: i === 0 }))(); } catch (e) { why.set(entry, `${s.id}: ${(e as Error).message.split("\n")[0]!.slice(0, 160)}`); }
        }
        for (const id of settingsOf(entry)) if (!told.has(id)) say({ setting: id, start: "", value: "", expected: "", got: "", contract: "", answer: "NOT CHECKED", ms: 0,
          why: r.locked[id] ? "not reached: locked, " + r.locked[id] : "not reached: " + (r.seen.has(id) ? "shown, but nothing to set on it" : why.get(entry) ?? "never came up on the panel") });
        times[entry] = Date.now() - t0;
      }
    } finally { await host.stop(); await data.close().catch(() => {}); }
  }));
  // No example could be made: told by name, never left out.
  for (const entry of queue) for (const id of settingsOf(entry)) say({ setting: id, start: "", value: "", expected: "", got: "", contract: "", answer: "NOT CHECKED", ms: 0, why: "not reached: the screens' example data could not be made: " + seedSays });
}
