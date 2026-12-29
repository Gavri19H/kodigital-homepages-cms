import { readFileSync } from "node:fs";
import type { Obj } from "./t02-nothing-lost";

const rows: Obj[] = JSON.parse(readFileSync(new URL("../fixtures/prod-config-fixture/leadgen_sections.json", import.meta.url), "utf8"));
export function walk(id: number) {
  const s = rows.find(s => s.id === id)!;
  const parts: Obj[] = JSON.parse(s.content_json).components;
  for (const part of parts) if (part.internal_field) part.question_key ??= part.internal_field;
  return { name: s.section_name as string, parts, fields: { headline_text: s.headline_text, subheadline_text: s.subheadline_text, continue_mode: s.continue_mode } };
}
