import { judge, labels, twice, type Region } from "./cms-design";

export type Screen = Parameters<typeof judge>[0];

export async function design(page: Screen, region: Region) {
  const faults = await judge(page, region);
  const repeated = twice(await labels(page, region.root));
  return [...faults, ...repeated].map(f => f.rule + " " + f.says);
}

export function report(action: string, issues: string[]) {
  if (issues.length) throw new Error(action + " — " + [...new Set(issues)].join(" | ").replace(/\s+/g, " "));
}
