// #14: the one ZIP → town lookup (dynamic/l1/visitor-route.ts). l1-inputs ("Show the town")
// and l1-prior (the ZIP fills) share one request per ZIP through window.__LG_DYN__.zipTowns, only where l1-prior loads.
export type ZipTown = { city: string; state: string };

async function lookup(zip: string): Promise<ZipTown | null> {
  try {
    const response = await fetch("/lg/dyn/l1/zip-town?zip=" + zip, { cache: "no-store" });
    if (!response.ok) return null;
    const town = await response.json();
    if (typeof town?.city !== "string" || typeof town.state !== "string") return null;
    const city = town.city.trim();
    const state = town.state.trim();
    return city && state ? { city, state } : null;
  } catch {
    return null;
  }
}

export function zipTown(zip: string): Promise<ZipTown | null> {
  if (!/^\d{5}$/.test(zip)) return Promise.resolve(null);
  // l1-prior's boot creates the shared list; without it (every funnel with the setting off) each call asks on its own, as before #14.
  const towns = (window as unknown as { __LG_DYN__?: { zipTowns?: Map<string, Promise<ZipTown | null>> } }).__LG_DYN__?.zipTowns;
  if (!towns) return lookup(zip);
  let town = towns.get(zip);
  if (!town) {
    // ponytail: a found town is kept for the visit (one request per ZIP, whatever the timing); a failed one is retried.
    towns.set(zip, town = lookup(zip));
    void town.then(found => { if (!found) towns.delete(zip); });
  }
  return town;
}
