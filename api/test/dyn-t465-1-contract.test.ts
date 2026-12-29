import { describe, it } from "vitest";
import { read, requireResult } from "./helpers/dyn-t465-pack";

describe("piece 2", () => {
  it("T465.1-7 P01:R8-093 the mission pack defers to the current contract or carries its ruling and pin", () => {
    const pack = read("evidence/contract/CONTRACT.md");
    if (/superseded by[^\n]*(?:LM|looks-mission)\/contract\b/i.test(pack)) return;
    const contract = read("contract/CONTRACT.md");
    const pin = contract.match(/looks-mission-pack\.tgz[^\n]*?\b([a-f0-9]{64})\b/i)?.[1];
    const ruling = contract.match(/^\| D12 \(ruled\).*$/m)?.[0];
    const missing = [
      (!ruling || !pack.includes(ruling) || /D12 (?:is (?:still )?open|\(open\))/.test(pack)) && "D12 ruling",
      (!pin || !pack.includes(pin)) && "pack SHA-256",
      ...[22, 23].filter(n => !pack.includes("\n## " + n + ". ")).map(n => "section " + n),
    ].filter(Boolean);
    requireResult(!missing.length, "Opened mission pack contract, missing " + missing.join(", ") +
      ". Expected current contract or explicit supersession by LM/contract.");
  });

  it("T465.1-8 P01:R8-136 the final contract publishes one reconciled screen count", () => {
    const contract = read("contract/CONTRACT.md").replace(/[*_`]/g, "");
    const totals = new Set(Array.from(contract.matchAll(
      /\b(?:total (?:number of )?(?:CMS |editor )?screens?|(?:CMS |editor )?screen (?:count|total)|screens in (?:all|total))\s*(?:is|of|[:=—-])?\s*([\d,]+)\b|\b([\d,]+) (?:CMS |editor )?screens (?:in (?:all|total)|total)\b/gi
    ), m => Number((m[1] ?? m[2])!.replaceAll(",", ""))));
    requireResult(totals.size === 1 && [...totals][0]! > 0, "Read contract screen totals, found " +
      ([...totals].join(", ") || "none") + ". Expected one positive screen count, distinct from mapped controls.");
  });
});
