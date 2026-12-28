// T279: the ways to switch East off and on again, and a new logo, over the rig of T234 and the presses of T246.
import { save, set, type Rig, type Sent } from "./dyn-t234-rig";
import { arrive, brief, draft, kept, lose, switchOff, turnOff, whole, wrong, type Kept, type Late } from "./dyn-t246-steps";

export const OLD = { ga4_measurement_id: "G-OLD" };
export const AT = (address: string, on = true): Kept => ({ on, address, settings: OLD });
export type Place = "a" | "b" | "c" | "d" | "e" | "f";
export const PLACES: Record<Place, { what: string; off(r: Rig): Promise<Sent[]> }> = {
  a: { what: "switch off, Save", off: r => switchOff(r, "East") },
  b: { what: "Deactivate", off: r => turnOff(r, "East") },
  c: { what: "Status, Draft", off: draft },
  d: { what: "reload, switch off, Save", off: async r => { await r.reload(); return switchOff(r, "East"); } },
  e: { what: "reload, Status, Draft", off: async r => { await r.reload(); return draft(r); } },
  f: { what: "Deactivate, all inside the late Save, just before its write", off: r => turnOff(r, "East") },
};
function must(ok: boolean, what: string, saw: unknown): asserts ok { if (!ok) throw new Error(`set-up: ${what}; saw ${JSON.stringify(saw)}`); }
/** East On at join with G-OLD, both its dates one hour ahead: no clock helps to tell the two apart. */
export async function ahead(r: Rig): Promise<void> {
  r.w.kit.database.prepare("UPDATE leadgen_site_quotes SET created_at = created_at + 3600, updated_at = updated_at + 3600 WHERE site_id = 'east'").run(); await r.reload();
  const bad = wrong(kept(r, "East"), AT("join")), x = whole(r, "East"), now = Date.now() / 1000;
  must(!bad && Number(x?.created_at) > now + 3000 && Number(x?.updated_at) > now + 3000, "East is On at join with G-OLD, both dates an hour ahead", { bad, x });
}
/** One site switched on again at join by hand: switch on, Address join, Save. */
export async function onAtJoin(r: Rig): Promise<string[]> {
  await set(r.page, "East", { on: true, address: "join" }); const sent = brief(await save(r, "East")), bad = wrong(kept(r, "East"), AT("join"));
  must(!bad && / -> 2\d\d$/.test(sent.at(-1)!), "the switch-on is stored On at join with G-OLD", { bad, sent }); return sent;
}
/** LATE is lost, East goes off and on again, LATE arrives. */
export async function lateAfter(r: Rig, place: Place): Promise<{ late: Late; off: string[]; on: string[]; mid: ReturnType<typeof whole>; answer: Awaited<ReturnType<typeof arrive>> }> {
  const late = await lose(r, "East", "next"); let off: string[] = [], on: string[] = [], mid: ReturnType<typeof whole> = null;
  const between = async () => { off = brief(await PLACES[place].off(r)); must(!kept(r, "East").on, `${place}: East is stored Off`, { off, east: whole(r, "East") }); on = await onAtJoin(r); mid = whole(r, "East"); };
  if (place !== "f") await between();
  const answer = await arrive(r, late, place === "f" ? between : undefined);
  if (place === "f") must(answer.ran, "f: the late Save came to a write", answer);
  return { late, off, on, mid, answer };
}
let logos = 0;
/** A new logo for East through the settings' own address. Its record's updated_at moves, created_at does not. */
export async function logo(r: Rig): Promise<{ status: number; before: unknown; after: unknown }> {
  const dates = () => { const x = whole(r, "East"); return { created_at: x?.created_at, updated_at: x?.updated_at }; }, before = dates();
  const a = await r.w.kit.ask("/api/admin/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ site_id: "east", updates: { logo_media_id: `site-media/t279-${++logos}.png` } }) });
  const after = dates(), saw = { status: a.status, before, after };
  must(a.status === 200 && before.created_at === after.created_at && before.updated_at !== after.updated_at, "the logo is stored, updated_at moves, created_at does not", { ...saw, text: (await a.text()).slice(0, 300) });
  return saw;
}
