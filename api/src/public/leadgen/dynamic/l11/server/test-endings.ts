const defaultTestEndings = ["@example.com", "@test.com"];

// The existing setting stores comma-separated text. Old quotes can also hold
// the original default or a single anchored domain with escaped dots.
export function loopsTestEndings(setting: string | undefined): string[] {
  if (setting === undefined || setting === "@(example|test)\\.com$") return defaultTestEndings;
  return setting.split(",").map(entry => {
    const ending = entry.trim().toLowerCase();
    if (ending.startsWith("@") && ending.endsWith("$")) {
      return ending.slice(0, -1).split("\\.").join(".");
    }
    return ending;
  }).filter(Boolean);
}

// An entry with "@" is an ending; one without it is the exact domain, so
// example.com never takes in someone at notexample.com.
const addressEnding = (entry: string) => entry.includes("@") ? entry : "@" + entry;

export function matchesLoopsTestEnding(address: string, endings: string[]): boolean {
  const lower = address.toLowerCase();
  return endings.some(ending => lower.endsWith(addressEnding(ending)));
}

// Entries are literal text. Whatever can't be the end of a real address never matches: a domain needs two or
// more plain parts, and the name before the "@" holds no "@" and nothing an old expression leaves ("*", ".+").
const DOMAIN_PART = /^(?!-)[\p{L}\p{N}-]+(?<!-)$/u;
const NAME = /^[\p{L}\p{N}!#%&'+/=_`~.-]*$/u;
const NOT_A_NAME = /^\.\+|\.\.|\.\+?$/;

function canEndAnAddress(ending: string): boolean {
  const at = ending.lastIndexOf("@");
  const name = ending.slice(0, at), domain = ending.slice(at + 1).split(".");
  return domain.length > 1 && domain.every(part => DOMAIN_PART.test(part)) && NAME.test(name) && !NOT_A_NAME.test(name);
}

export function unmatchedLoopsTestEndings(setting: string | undefined): string[] {
  return loopsTestEndings(setting).filter(entry => !canEndAnAddress(addressEnding(entry)));
}
