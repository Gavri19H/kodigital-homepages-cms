// T246: the presses of the order page, over the rig of T234: a Save lost on the way, the ways to switch off, and the late request itself.
import { settle } from "./dyn-t117-editor";
import { LINE, ON, UNSURE, heads, listen, open, save, see, set, tab, words, type Rig, type Sent, type Site } from "./dyn-t234-rig";

export const print = (what: string, x: unknown): void => { process.stdout.write(`\n[T246 ${what}] ${JSON.stringify(x)}\n`); };
export const brief = (L: Sent[]): string[] => L.map(s => `${s.method} ${s.path.replace(/lgq_\w+/, "…")} If-Match ${s.tag || "none"} ${s.body.slice(0, 240)} -> ${s.status}`);
/** What stands in the store of a site: the fixed values are compared; the whole line is only printed. */
export interface Kept { on: boolean; address: string; settings: Record<string, unknown> }
export const whole = (r: Rig, site: Site): Record<string, unknown> | null => (r.w.kit.database.prepare("SELECT * FROM leadgen_site_quotes WHERE site_id = ?").get(site.toLowerCase()) as Record<string, unknown> | undefined) ?? null;
export function kept(r: Rig, site: Site): Kept {
  const x = whole(r, site), all = JSON.parse(String(x?.settings_overrides_json ?? "null")) as Record<string, unknown> | null;
  // A setting left empty is none.
  return { on: x?.enabled === 1, address: String(x?.slug ?? ""), settings: Object.fromEntries(Object.entries(all ?? {}).filter(([, v]) => v !== null && v !== "")) };
}
/** "" when the store holds just that, else what differs. */
export const wrong = (now: Kept, want: Kept): string => (["on", "address", "settings"] as const).filter(k => JSON.stringify(now[k]) !== JSON.stringify(want[k])).map(k => `${k} is ${JSON.stringify(now[k])} instead of ${JSON.stringify(want[k])}`).join("; ");
/** By hand in the store: the site the other way round, `look`, and back again. */
export async function flipped<T>(r: Rig, site: Site, on: boolean, look: () => T | Promise<T>): Promise<T> {
  const db = r.w.kit.database, id = site.toLowerCase(), none = !whole(r, site), put = (v: boolean) => db.prepare("UPDATE leadgen_site_quotes SET enabled = ? WHERE site_id = ?").run(v ? 1 : 0, id);
  if (none) await r.send(site, { on }); else put(on);
  const saw = await look(); if (none) db.prepare("DELETE FROM leadgen_site_quotes WHERE site_id = ?").run(id); else put(!on); return saw;
}

/** The request as the browser sent it, with every header. */
export interface Late { method: string; path: string; body: string; headers: Record<string, string> }
/** Switch on (and Address), SAVE; the request never arrives. */
export async function lose(r: Rig, site: Site, address?: string): Promise<Late> {
  const before = JSON.stringify(whole(r, site)), L: Late[] = [];
  const ear = (q: { method(): string; url(): string; postData(): string | null; headers(): Record<string, string> }) => { const at = new URL(q.url()); if (ON({ method: q.method(), body: q.postData() })) L.push({ method: q.method(), path: at.pathname + at.search, body: q.postData() ?? "", headers: q.headers() }); };
  await set(r.page, site, { on: true, ...(address === undefined ? {} : { address }) });
  r.page.on("request", ear); r.loseNext(); const sent = await save(r, site, { once: true }); r.page.off("request", ear);
  const late = L.find(x => /\/activation\//.test(x.path)), saw = JSON.stringify(brief(sent));
  if (!late || sent.length !== 1 || sent[0]!.status !== -1 || JSON.stringify(whole(r, site)) !== before) throw new Error(`set-up: one Save that switches ${site} on is lost and stores nothing; ${saw}; ${await words(r.page)}`);
  return late;
}
/** Exactly that request, straight to the server. `first` runs immediately before its first statement that changes the store. */
export async function arrive(r: Rig, late: Late, first?: () => Promise<void>): Promise<{ status: number; text: string; ran: boolean }> {
  let go: null | (() => Promise<void>) = null, ran = false, failed: unknown;
  if (first) { listen(r.w.kit.env, async () => { const now = go; go = null; if (now) { ran = true; await now().catch(e => { failed = e; }); } }); go = first; }
  const a = await r.w.kit.ask(late.path, { method: late.method, headers: late.headers, body: late.body }), text = await a.text(); go = null;
  if (failed) throw failed; return { status: a.status, text: text.slice(0, 300), ran };
}

async function quiet(r: Rig, from: number): Promise<Sent[]> { // every write answered, nothing new for 1.2 s
  let was = "", at = Date.now(); const end = at + 12_000;
  while (Date.now() < end) { const L = r.sent.slice(from), now = L.map(s => s.status).join(); if (now !== was) { was = now; at = Date.now(); } if (L.every(s => s.status) && Date.now() - at > 1200) break; await r.page.waitForTimeout(100); }
  await settle(r.page); return r.sent.slice(from);
}
/** Deactivate, Turn off. */
export async function turnOff(r: Rig, site: Site): Promise<Sent[]> {
  const { page } = r, from = r.sent.length; await open(page, site);
  if (!await see(page, `T234.mark(T234.button("${site}", "Deactivate"), "off")`)) throw new Error(`no Deactivate in ${site}'s row; ${await words(page)}`);
  await page.locator("[data-t234-off]").click({ timeout: 5000 });
  const yes = page.getByRole("button", { name: "Turn off", exact: true }).filter({ visible: true }).first(); await yes.waitFor({ timeout: 5000 }); await yes.click();
  return quiet(r, from);
}
export async function switchOff(r: Rig, site: Site): Promise<Sent[]> { await set(r.page, site, { on: false }); return save(r, site); }
export async function onAgain(r: Rig, site: Site): Promise<Sent[]> {
  const sent = await save(r, site); if (!kept(r, site).on || sent.at(-1)!.status >= 300) throw new Error(`set-up: SAVE again is answered and ${site} is On; ${JSON.stringify(brief(sent))}; ${await words(r.page)}`); return sent;
}
/** Launch, Activation, Status, Draft; a question about it is answered with yes. */
export async function draft(r: Rig): Promise<Sent[]> {
  const { page } = r, from = r.sent.length; if (!await tab(page, "Status")) throw new Error("no tab Status; " + await words(page));
  const chip = page.locator('[role=group][aria-label="Funnel status"], [role=radiogroup][aria-label="Funnel status"]').locator("button, [role=radio]").filter({ visible: true, hasText: /^\s*Draft\s*$/ }).first();
  if (!await chip.count()) throw new Error("no Draft at Funnel status; " + await words(page)); await chip.click();
  for (let i = 0; i < 25 && r.sent.length === from; i++) {
    const yes = page.getByRole("button", { name: /^(Turn off|Set to Draft|Switch to Draft|Change to Draft|Continue|Yes.*)$/ }).filter({ visible: true }).first();
    if (await yes.count()) { await yes.click(); break; } await page.waitForTimeout(100);
  }
  return quiet(r, from);
}

/** Row 2: on, Address next, SAVE never arrives; off, SAVE, its answer is cut off; SAVE again. */
export async function lostThenCut(r: Rig, site: Site): Promise<{ lost: string; off: string[]; again: string[]; none: string }> {
  const late = await lose(r, site, "next"); await set(r.page, site, { on: false }); await r.cutNext();
  const off = await save(r, site, { cut: true }), was = await r.wasCut(), at = r.sent.length;
  if (!was) throw new Error("set-up: no answer was cut; " + JSON.stringify(brief(off)));
  // The page may see for itself that all is stored: then this SAVE sends nothing, and only the end counts.
  const none = await save(r, site).then(() => "", e => { if (/sent nothing/.test(String(e))) return "sent nothing"; throw e; });
  return { lost: late.body, off: brief(off), again: brief(r.sent.slice(at)), none };
}
/** What stands on the screen of a site afterwards: its head's state, and how often each of the two lines stands anywhere. */
export async function told(r: Rig, site: Site): Promise<{ head: string; LINE: number; UNSURE: number }> {
  const n = async (t: string) => Number(await see(r.page, `T234.says(/^${t.replace(/[.,]/g, "\\$&")}$/).length`));
  await open(r.page, site); return { head: (await heads(r.page))[site]?.state ?? "no row", LINE: await n(LINE), UNSURE: await n(UNSURE) };
}
