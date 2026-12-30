import { onTestFinished } from "vitest";
import { ask, store, type Answer, type Read, type Row } from "./preview-world";

type Lookup = "section" | "funnel" | "version" | "identity" | "bundle" | "default" | "theme" | "count"
  | "shared rows" | "own rows" | "direct" | "serial pages";
type Fault = { missing?: Lookup; fail?: readonly Lookup[]; once?: boolean };
type Drawing = { reply: Answer; times: (name: Lookup) => number };

// Match the owner in the predicate. Both owner columns appear in the projection.
function lookup({ tables, words }: Read): Lookup | undefined {
  const source = tables.join();
  if (source === "leadgen_sections" && !words.includes("display_mode")) return "section";
  if (source === "leadgen_funnels" && /WHERE public_id/i.test(words)) return "funnel";
  if (source === "leadgen_funnel_variants" && /WHERE public_id/i.test(words)) return "version";
  if (source === "leadgen_quotes") return "identity";
  if (source === "leadgen_dyn_quote_settings,leadgen_quotes") return "bundle";
  if (tables.includes("leadgen_quote_default_template")) return "default";
  if (source === "KV lg-funnel-themes") return "theme";
  if (source === "leadgen_funnel_variant_sections" && /COUNT\(/i.test(words)) return "count";
  if (source === "leadgen_funnel_pages") return "serial pages";
  if (tables.includes("leadgen_funnel_variant_sections") && tables.includes("leadgen_sections")) {
    if (/WHERE (?:\w+\.)?quote_id\b/i.test(words)) return "shared rows";
    if (/WHERE (?:\w+\.)?variant_id\b/i.test(words)) return "own rows";
    if (/WHERE (?:\w+\.)?page_id\b/i.test(words)) return "direct";
  }
}

export async function draw(body: Row, fault: Fault = {}): Promise<Drawing> {
  const calls: Lookup[] = [];
  const times = (name: Lookup): number => calls.filter(call => call === name).length;
  const reply = await ask(body, {
    gate(read: Read): void {
      const name = lookup(read);
      if (!name) return;
      calls.push(name);
      if (fault.fail?.includes(name) && (!fault.once || times(name) === 1)) throw Error("fault " + name);
    },
    empty(read: Read): boolean {
      return !!fault.missing && lookup(read) === fault.missing && (!fault.once || times(fault.missing) === 1);
    },
  });
  return { reply, times };
}

// The shared page keeps its attachment when the slot goes away.
export function slotless(): void {
  const sql = (query: string): void => { store.sdb.prepare(query).run(); };
  sql("SAVEPOINT slotless");
  onTestFinished(() => {
    sql("ROLLBACK TO slotless");
    sql("RELEASE slotless");
  });
  sql(`UPDATE leadgen_dyn_quote_settings
       SET json='{"counter":{"hide_on":[],"place":"header","format":"step_words","start_offset":0}}'
       WHERE quote_id=1 AND area='progress'`);
  sql("UPDATE leadgen_funnel_variant_sections SET slot_id=NULL WHERE quote_id=1");
  sql("DELETE FROM leadgen_funnel_page_slots WHERE page_id IN (SELECT id FROM leadgen_funnel_pages WHERE quote_id=1)");
}
