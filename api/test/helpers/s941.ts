type Asked = { failure(): { errorText: string } | null };
interface Hold { name: string; at: number; forced: number; asked: Asked[] }
const holds = new Map<unknown, Hold>();
/** A request is held from here on. The first one of a key sets the clock. */
export function held(key: unknown, name: string, request: Asked) {
  const hold = holds.get(key);
  if (hold) hold.asked.push(request); else holds.set(key, { name, at: Date.now(), forced: 0, asked: [request] });
}
export async function slow(key: unknown) {
  const hold = holds.get(key), ms = Number(process.env.S941_SLOW_MS || 0), from = Date.now();
  if (!hold || !(ms > 0)) return;
  await new Promise(done => { setTimeout(done, ms); });
  hold.forced += Date.now() - from;
}
/** Once per hold, just before the release. */
export function said(key: unknown) {
  const hold = holds.get(key); if (!hold) return; holds.delete(key);
  const lost = hold.asked.map(r => r.failure()?.errorText).filter(Boolean);
  console.log("S941 " + hold.name + " held ms: " + (Date.now() - hold.at - hold.forced) + " (forced " + hold.forced + " more), given up: " + (lost.join(", ") || "no"));
}
