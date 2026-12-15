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
