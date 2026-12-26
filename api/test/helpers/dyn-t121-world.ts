// T121 set-up: the made-up quote of the page (funnels A and Birch, five sections), one local site, one preset, A's theme as the
// step wants it, and a gate over the editor's requests: everything it writes is noted, single replies can be held. No finders here.
import { readFileSync } from "node:fs";
import type { Page } from "playwright";
import { API, EDITOR, VISITOR, openKit, type Obj } from "./t02-nothing-lost";
import app from "../../src/index";
import { ctxCapture } from "./leadgen-analytics-harness";

process.env.DESIGN_PICS ??= process.env.HAND_PICTURES;

export const A = "Walk challenge (CMS build) — Funnel A", B = "Birch", QUOTE = "Walk challenge (CMS build)", LONG = "A section with a very long name that no narrow list can ever show in one piece";
export const NAMES = { start: "Home Start", details: "Home Details", birch: "Birch Details", car: "Car Details", loan: "Loan Details" };
/** Funnel 12's theme as the live store holds it: names, not colours. */
const LIVE = JSON.parse(readFileSync(new URL("../fixtures/fbc-8a-live-themes.json", import.meta.url), "utf8")) as { id: number; theme_json: string }[];
export const F12 = JSON.parse(LIVE.find(r => r.id === 12)!.theme_json) as Obj;

export interface Write { method: string; path: string; body: Obj | null; status: number; at: number }
export interface Held { path: string; body: string; at: number; go(): void }
export interface World {
  kit: Awaited<ReturnType<typeof openKit>>; page: Page; id: string; edit: string; a: Obj; b: Obj; mainA: string; second: string; sections: Record<string, Obj>;
  /** Writes that change something stored (no preview, no check), in order. */
  writes: Write[];
  /** Preview requests of the page and of its frames. */
  previews: { method: string; path: string; body: string }[];
  /** Every request to the CMS that isn't a GET of a font or script. */
  all: string[]; held: Held[]; asked: string[];
  /** Writes that are stored while their answer gets lost. */ lose?: (path: string) => boolean;
  hold: { preview?: (path: string, body: string) => boolean; write?: (path: string, body: string) => boolean };
  /** A funnel's theme as the store holds it, without the mark of the newer engine. */
  theme(f: Obj): Obj; raw(f: Obj): string; sectionsRow(): string;
  window(): Promise<Page>; close(): Promise<void>;
}
export interface Options { theme?: Obj; second?: boolean; noPreset?: boolean; long?: boolean; many?: boolean }

export async function startWorld(width: number, o: Options = {}): Promise<World> {
  const kit = await openKit({ seedOffers: false }), db = kit.database;
  const make = (name: string, activity: string, vertical: string) => kit.send("POST", "/sections", { section_name: name, headline_text: name, activity, vertical, status: "active", continue_mode: "button",
    content_json: { components: [{ type: "QuestionHeadline", question_id: "t_" + name.toLowerCase().replace(/\W+/g, "_"), bind: "section_headline" }, { type: "ContinueButton", question_id: "go_" + name.toLowerCase().replace(/\W+/g, "_"), props: { label: "Continue" } }] } });
  const q = await kit.send("POST", "/quotes", { quote_name: QUOTE, funnel_name: A, activity: "Insurance", verticals: ["Home"], status: "active" }), id = String(q.public_id);
  const s: Record<string, Obj> = {};
  if (o.many) for (let i = 1; i <= 40; i++) await make(`Stock ${i}`, "Walk challenge", "Walking");
  s.details = await make(NAMES.details, "Insurance", "Home"); s.birch = await make(NAMES.birch, "Insurance", "Home");
  s.car = await make(NAMES.car, "Insurance", "Car"); s.loan = await make(NAMES.loan, "leadgen", "Business Loans");
  if (o.long) s.long = await make(LONG, "Insurance", "Home");
  s.start = await make(NAMES.start, "Insurance", "Home");
  // Home Start is the newest one, whatever kind of time the store keeps.
  db.prepare("UPDATE leadgen_sections SET updated_at = CASE typeof(updated_at) WHEN 'text' THEN '2026-01-01T00:00:00Z' ELSE updated_at - 86400 END, created_at = CASE typeof(created_at) WHEN 'text' THEN '2026-01-01T00:00:00Z' ELSE created_at - 86400 END WHERE public_id <> ?").run(s.start!.public_id);
  await kit.send("PUT", `/quotes/${id}/shared-page`, { slots: [{ kind: "fixed", section_id: s.start!.id }] });
  const f = await kit.send("POST", `/quotes/${id}/funnels`, { funnel_name: B }), a = q.funnels[0] as Obj, b = (f.public_id ? f : f.funnel) as Obj, mainA = String(a.variants[0].public_id);
  await kit.send("PUT", `/variants/${mainA}`, { pages: [{ slots: [{ kind: "fixed", section_id: s.details!.id }] }] });
  await kit.send("PUT", `/variants/${b.variants[0].public_id}`, { pages: [{ slots: [{ kind: "fixed", section_id: s.birch!.id }] }] });
  for (const x of [a, b]) { const { token } = await kit.send("GET", `/dyn/looks-move/${x.public_id}/compare`); await kit.send("POST", `/dyn/looks-move/${x.public_id}`, { token }); }
  kit.live({ id });
  if (!o.noPreset) await kit.send("POST", "/themes", { name: "Navy", roles: { brand_primary: "#1B3A5C", accent: "#E85D26", page_bg: "#F5F7FA", card: "#FFFFFF", text: "#1A1F36", success: "#0E7C3A", error: "#D32F2F" },
    typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 }, controls: { field_height: "medium", button_size: "m", corners: "rounded" } }, { "X-Look-Version": "1" });
  const raw = (x: Obj) => String((db.prepare("SELECT theme_json AS t FROM leadgen_funnels WHERE public_id = ?").get(x.public_id) as Obj).t ?? "");
  if (o.theme) db.prepare("UPDATE leadgen_funnels SET theme_json = ? WHERE public_id = ?").run(JSON.stringify({ ...JSON.parse(raw(a) || "{}"), ...o.theme }), a.public_id);
  const second = o.second ? String((await kit.send("POST", `/variants/${mainA}/fork`, { arm: { start: true, share_bp: 0 } })).public_id ?? "") : "";

  const w = { kit, id, a, b, mainA, second, sections: s, edit: `${EDITOR}/admin/leadgen/quotes/${id}/edit`, writes: [], previews: [], all: [], held: [], asked: [], hold: {}, raw, window,
    theme: (x: Obj) => { const { engine: _e, ...t } = JSON.parse(raw(x) || "{}") as Obj; return t; },
    sectionsRow: () => JSON.stringify(db.prepare("SELECT public_id, section_name, content_json FROM leadgen_sections ORDER BY id").all()),
    async close() { for (const h of w.held) h.go(); await kit.close(); } } as unknown as World;
  async function window() {
    const page = await kit.open(width, width < 800 ? 844 : 900);
    page.removeAllListeners("dialog");
    page.on("dialog", d => { w.asked.push(d.type() + ": " + d.message()); d.accept(d.defaultValue()).catch(() => {}); });
    page.on("pageerror", e => { if (!/serviceWorker/.test(e.message)) process.stdout.write("[page error] " + e.message + "\n"); });
    await page.route("**/*", async route => {
      const r = route.request(), url = new URL(r.url()), path = url.pathname + url.search, method = r.method(), body = r.postData() ?? "";
      if (url.origin !== EDITOR) return route.fallback();
      if (!/^\/(api\/)?admin\//.test(url.pathname)) { // fonts and page scripts: the whole worker, as an operator's browser meets it
        const res = await app.fetch(new Request(url.href, { headers: r.headers() }), { ...kit.env, ADMIN_HOST: url.hostname } as never, ctxCapture().ctx as never);
        return route.fulfill({ status: res.status, headers: Object.fromEntries(res.headers), body: Buffer.from(await res.arrayBuffer()) }).catch(() => {});
      }
      const preview = /preview/i.test(path); w.all.push(`${method} ${path}`);
      if (preview) w.previews.push({ method, path, body });
      if (!preview && (method === "GET" || /check|validate|compare|\/plan\b/.test(path))) return route.fallback();
      const one: Write = { method, path, body: null, status: 0, at: Date.now() }; try { one.body = JSON.parse(body); } catch { /* not JSON */ }
      if (!preview) w.writes.push(one);
      const res = await kit.ask(path, { method, headers: r.headers(), body: method === "GET" ? undefined : body }); one.status = res.status;
      const bytes = Buffer.from(await res.arrayBuffer()), headers = Object.fromEntries(res.headers); delete headers["content-length"];
      if ((preview ? w.hold.preview : w.hold.write)?.(path, body)) await new Promise<void>(go => w.held.push({ path, body, at: Date.now(), go }));
      if (!preview && w.lose?.(path)) return route.abort().catch(() => {});
      return route.fulfill({ status: res.status, headers, body: bytes }).catch(() => {});
    });
    return page;
  }
  w.page = await window();
  return w;
}
export { API, EDITOR, VISITOR, type Obj };
