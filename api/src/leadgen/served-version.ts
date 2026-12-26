// Active versions only. Keep running bucket order and editor selection independent.
export function servedVersion<T extends { id: number; traffic_allocation_bp: number }>(versions: readonly T[]): T | null {
  let best: T | null = null;
  for (const v of versions) {
    if (!best || v.traffic_allocation_bp > best.traffic_allocation_bp ||
        (v.traffic_allocation_bp === best.traffic_allocation_bp && v.id < best.id)) best = v;
  }
  return best;
}

export function servedFirstSql(prefix: "" | "v." = ""): string {
  return `${prefix}traffic_allocation_bp DESC, ${prefix}id ASC`;
}
