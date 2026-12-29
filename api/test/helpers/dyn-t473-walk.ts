// T83 setUpWalks and readings, keeping the saved Walk order and L12 settings.
import themes from "../fixtures/prod-config-fixture/kv/lg-funnel-themes.json";
import { markNewerEngine } from "./dyn-look-engine-marker";
import { openStage, type Obj, type Stage, type Tab } from "./t41-stage";
import { settle } from "./dyn-t473-pieces";

export type Visit = { storage: Record<string, string>; time: number };
export const day = 86400000;
export const epoch = Date.UTC(2026, 4, 1, 12);
export const here = "section[data-lg-section]:visible";
export const address = "https://one.test/lg/walk";
export async function walkStage() {
  const s = await openStage({ usVisitor: true, runtimeAssets: true, hasTouch: true });
  await s.env.CACHE.put("lg-funnel-themes", JSON.stringify(themes));
  const id = (table: string, where: string) => String(s.db.prepare("SELECT public_id FROM leadgen_" + table + " WHERE " + where).get().public_id);
  const quote = id("quotes", "id=16"), funnel = id("funnels", "quote_id=16");
  if (!(await s.send("GET", "/funnels/" + funnel + "/engine")).dyn_engine)
    await markNewerEngine({ prepare: sql => s.db.prepare(sql) }, funnel);
  const screens = new Map<number, string>();
  for (const r of s.db.prepare("SELECT public_id,section_name FROM leadgen_sections WHERE section_name LIKE 'Walk %'").all() as Obj[]) {
    const n = /^Walk (\d+)/.exec(r.section_name);
    if (n) screens.set(Number(n[1]), r.public_id);
  }
  const screen = (n: number) => {
    if (!screens.has(n)) throw Error("Missing Walk " + n);
    return screens.get(n)!;
  };
  const flow = JSON.parse(s.db.prepare("SELECT json FROM leadgen_dyn_quote_settings WHERE quote_id=16 AND area='flow'").get().json);
  flow.links = [25,29,33,34,35,36,37,38,39,40,41].map(n => ({ id: "k"+n, section: screen(n), who:"returning" }));
  s.db.prepare("UPDATE leadgen_dyn_quote_settings SET json=? WHERE quote_id=16 AND area='flow'").run(JSON.stringify(flow));
  s.db.exec("DELETE FROM leadgen_dyn_quote_settings WHERE quote_id=16 AND area='connectors'");
  s.link("one", quote, "walk");
  return { s, quote, screen };
}
export type Walk = Awaited<ReturnType<typeof walkStage>>;
export async function visit(s: Stage, width: number, query = "", previous?: Visit) {
  const p = await s.open(width, 844);
  await p.clock.setFixedTime(new Date(previous?.time ?? epoch));
  await p.addInitScript(storage => {
    if (window.top !== window) return;
    for (const [k,v] of Object.entries(storage)) localStorage.setItem(k, v);
    const w = globalThis as Obj;
    w.firstCard = "";
    const watch = () => {
      const shown = Array.from(document.querySelectorAll<HTMLElement>("section[data-lg-section]"))
        .find(el => el.getClientRects().length && getComputedStyle(el).visibility !== "hidden");
      if (shown) w.firstCard ||= shown.dataset.lgSectionId;
      if (!w.firstCard) requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
  }, previous?.storage ?? {});
  await p.goto(address + query);
  await p.locator('#lg-funnel-root[data-lg-ready="1"]').waitFor({ state: "attached" });
  await settle(p);
  return p;
}
export const saved = (p: Tab) => p.evaluate(() => ({ ...localStorage }) as Record<string,string>);
export async function returning(s: Stage, width: number) {
  const first = await visit(s, width, "?gclid=walk-first&ttclid=walk-second");
  try {
    const storage = await saved(first);
    if (!Object.keys(storage).some(k => k.startsWith("lgd:p:"))) throw Error("Opened Walk 1, expected saved L12 progress, saw " + Object.keys(storage));
    return { storage, time: epoch + day };
  } finally { await first.context().close(); }
}
