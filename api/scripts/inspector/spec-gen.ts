import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createContext, runInContext } from "node:vm";
import type { CatalogueControl, CatalogueEntry, CatalogueOption } from "../../src/admin/leadgen/inspector/types";

// Script order in catalogue/index.html. The first file wraps CAT.add for every later chapter.
const chapters = [
  "0-shared.js", "00-sample.js", "10-questions.js", "20-content.js", "30-dynamic.js",
  "40-theme.js", "50-funnel.js", "60-offers.js", "70-auction.js",
];

type SpecOption = string | { n: string; new?: boolean; m?: string; html?: string };
type SpecControl = { label?: string; new?: boolean; unit?: string; suffix?: string; ph?: string } & (
  | { t: "chips" | "pics"; opts: SpecOption[]; on: string | string[] }
  | { t: "btns"; items: string[] }
  | { t: "toggle"; on: boolean }
  | { t: "text" | "area" | "select" | "num" | "rule"; value?: string | number }
  | { t: "color"; value?: string | number; swatch?: string }
  | { t: "table"; cols: string[]; rows: unknown[][]; add?: string }
  | { t: "list"; items: unknown[]; add?: string }
  | { t: "note"; text: string }
  | { t: "group"; items: SpecControl[]; open?: boolean }
);
type SpecEntry = Pick<CatalogueEntry, "id" | "kind" | "name" | "group" | "find" | "what"> & {
  readOnly?: boolean; inside?: boolean; tabs: Record<string, SpecControl[]>;
};

function slug(label: string): string {
  return label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);
}

function option(item: SpecOption): CatalogueOption {
  return typeof item === "string" ? { label: item, isNew: false } : { label: item.n, isNew: !!item.new };
}

export function generateCatalogue(specsDir: string): { entries: CatalogueEntry[]; sha: string; text: string } {
  const source: SpecEntry[] = [];
  const CAT = { items: source, add(entry: SpecEntry) { this.items.push(entry); } };
  const context = createContext({ CAT, console });
  context.window = context;
  const hash = createHash("sha256");
  for (const chapter of chapters) {
    const filename = join(specsDir, chapter);
    const bytes = readFileSync(filename);
    hash.update(bytes);
    runInContext(bytes.toString("utf8"), context, { filename });
  }

  const used = new Set<string>();
  const occurrences = new Map<string, number>();
  function claim(id: string): string {
    if (used.has(id)) throw new Error(`Duplicate catalogue id "${id}"`);
    used.add(id);
    return id;
  }

  function controlsOf(list: SpecControl[], tab: string, parent: string, groupPath: string[]): CatalogueControl[] {
    return list.map((spec, index) => {
      const label = (spec.t === "note" ? spec.text : spec.label) ?? "";
      const base = `${parent}/${slug(label) || `${spec.t}-${index + 1}`}`;
      const count = (occurrences.get(base) ?? 0) + 1;
      occurrences.set(base, count);
      const id = claim(count === 1 ? base : `${base}-${count}`);
      const control: CatalogueControl = { id, t: spec.t, label, tab, groupPath, isNew: !!spec.new };
      if (spec.unit !== undefined) control.unit = spec.unit;
      if (spec.suffix !== undefined) control.suffix = spec.suffix;
      if (spec.ph !== undefined) control.placeholder = spec.ph;
      switch (spec.t) {
        case "chips": case "pics":
          control.options = spec.opts.map(item => {
            const choice = option(item);
            if (spec.t === "pics" && typeof item !== "string") {
              if (item.m !== undefined) choice.m = item.m;
              if (item.html !== undefined) choice.html = item.html;
            }
            return choice;
          });
          // CardPanel also accepts the original faint fill. Keep it selectable
          // beside the other background pictures, including on newly added cards.
          if (id === "part-card/style/background" && !control.options.some(item => item.label === "Faint fill")) {
            control.options = [...control.options, { label: "Faint fill", isNew: false, m: "m-card" }];
          }
          if ((id === "part-exit-offer/style/shape" || id === "part-popup/style/shape") &&
              !control.options.some(item => item.label === "Side drawer")) {
            control.options.push({ label: "Side drawer", isNew: false });
          }
          control.drawn = spec.on;
          break;
        case "btns":
          control.options = spec.items.map(option);
          break;
        case "toggle":
          control.drawn = spec.on;
          break;
        case "text": case "area": case "select": case "num": case "color": case "rule":
          if (spec.value !== undefined) control.drawn = spec.value;
          if (spec.t === "color" && spec.swatch !== undefined) control.swatch = spec.swatch;
          break;
        case "table": case "list": {
          const data = spec.t === "table" ? { rows: spec.rows } : { items: spec.items };
          if (spec.t === "table") control.cols = spec.cols;
          control.drawn = spec.add === undefined ? data : { ...data, add: spec.add };
          break;
        }
        case "group":
          if (spec.open !== undefined) control.open = spec.open;
          control.items = controlsOf(spec.items, tab, base, [...groupPath, label]);
          break;
        case "note":
          break;
        default:
          throw new Error(`Unknown catalogue control type at "${id}"`);
      }
      return control;
    });
  }

  const entries = source.map(({ id, kind, name, group, find, what, readOnly, inside, tabs }) => ({
    id: claim(id), kind, name, group, find, what, readOnly: !!readOnly, inside: !!inside,
    tabs: Object.keys(tabs),
    controls: Object.entries(tabs).flatMap(([tab, list], index) =>
      controlsOf(list, tab, `${id}/${slug(tab) || `tab-${index + 1}`}`, [])),
  }));
  const sha = hash.digest("hex");
  const text = [
    "// Generated by scripts/inspector/spec-gen.ts. Do not edit.",
    'import type { CatalogueEntry } from "./types";',
    "",
    "export const CATALOGUE: readonly CatalogueEntry[] = [",
    ...entries.map(entry => `  ${JSON.stringify(entry)},`),
    "];",
    `export const CATALOGUE_SHA: string = "${sha}";`,
    "",
  ].join("\n");
  return { entries, sha, text };
}

function main(args: string[]): void {
  const [specsDir, outFlag, out, check] = args;
  if (!specsDir || outFlag !== "--out" || !out || (check !== undefined && check !== "--check") || args.length > 4) {
    throw new Error("Usage: spec-gen.ts <specs dir> --out <output file> [--check]");
  }
  const { text } = generateCatalogue(specsDir);
  if (!check) {
    writeFileSync(out, text);
    return;
  }
  const actual = readFileSync(out);
  if (actual.equals(Buffer.from(text))) return;
  const stored = actual.toString("utf8").split("\n");
  const generated = text.split("\n");
  let line = 0;
  while (line < Math.min(stored.length, generated.length) && stored[line] === generated[line]) line++;
  throw new Error(`${out} is stale at line ${line + 1}\n- ${stored[line] ?? "<EOF>"}\n+ ${generated[line] ?? "<EOF>"}`);
}

if (fileURLToPath(import.meta.url) === resolve(process.argv[1] ?? "")) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}
