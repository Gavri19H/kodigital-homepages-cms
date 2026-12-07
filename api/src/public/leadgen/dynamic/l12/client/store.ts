export type PageStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Store = PageStorage | undefined;

export function safeStorage(kind: "localStorage" | "sessionStorage"): Storage | undefined {
  try {
    return globalThis[kind];
  } catch {
    return undefined;
  }
}

export function readItem(storage: Store, key: string): string | undefined {
  try {
    return storage?.getItem(key) ?? undefined;
  } catch {
    return undefined;
  }
}

export function writeItem(storage: Store, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // A browser can expose Storage but deny writes.
  }
}

function removeItem(storage: Store, key: string): void {
  try {
    storage?.removeItem(key);
  } catch {
    // Ignore the entry even when the browser denies removal.
  }
}

export function readJson<T>(storage: Store, key: string): T | undefined {
  const raw = readItem(storage, key);
  if (raw === undefined) return undefined;
  try {
    return JSON.parse(raw) as T;
  } catch {
    removeItem(storage, key);
    return undefined;
  }
}

export function readEnv<T>(storage: Store, key: string, now: number): T | undefined {
  const entry = readJson<{ exp: number; v: T }>(storage, key);
  if (entry === undefined) return undefined;
  if (entry && Number.isFinite(entry.exp) && entry.exp > now && "v" in entry) return entry.v;
  removeItem(storage, key);
  return undefined;
}

export function writeEnv(storage: Store, key: string, v: unknown, exp: number): void {
  try {
    storage?.setItem(key, JSON.stringify({ exp, v }));
  } catch {
    // Keep the value for this page when it cannot be persisted.
  }
}
