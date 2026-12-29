// T18 set-up: the real admin router over an in-memory database (the T02 kit), one section in two live funnels, with configurable width
import type { Page } from "playwright";
import { EDITOR, openKit, type Obj } from "./t02-nothing-lost";
type Kit = Awaited<ReturnType<typeof openKit>>;
const text = (id: string, words: string): Obj => ({ type: "TextBlock", question_id: id, props: { role: "body", text: words } });
const go = (id: string): Obj => ({ type: "ContinueButton", question_id: id, props: { label: "Continue" } });
export async function startEditor() {
  const kit: Kit = await openKit({seedOffers:false});
  const db = kit.database;
  const all = (sql: string, ...values: unknown[]) => db.prepare(sql).all(...values) as Obj[];
  const tables = all("SELECT name FROM sqlite_master WHERE type='table'").map(t => String(t.name));
  const columns = new Map(tables.map(t => [t, all(`PRAGMA table_info("${t}")`).map(c => String(c.name))]));
  // content_version only says "draw again": the quote's settings name the copy too, so a save of the copy also counts there.
  const DROP = new Set(["updated_at", "content_version"]);
  const plain = (row: Obj) => Object.fromEntries(Object.entries(row).filter(([k]) => !DROP.has(k)));

  /** Every row of a funnel: its own, its versions', and whatever hangs on either. */
  function funnelRows(publicId: string): Obj {
    const out: Obj = { leadgen_funnels: all("SELECT * FROM leadgen_funnels WHERE public_id = ?", publicId).map(plain) };
    const id = out.leadgen_funnels[0].id, versions = all("SELECT * FROM leadgen_funnel_variants WHERE funnel_id = ?", id);
    out.leadgen_funnel_variants = versions.map(plain);
    for (const [table, names] of columns) {
      if (table === "leadgen_funnel_variants") continue;
      const rows = [...(names.includes("funnel_id") ? all(`SELECT * FROM "${table}" WHERE funnel_id = ?`, id) : []),
        ...(names.includes("variant_id") ? versions.flatMap(v => all(`SELECT * FROM "${table}" WHERE variant_id = ?`, v.id)) : [])];
      if (rows.length) out[table] = rows.map(plain);
    }
    return out;
  }
  const words = (row: Obj) => ({ head: row.headline_text as string,
    sub: JSON.parse(row.content_json).components.find((c: Obj) => c.question_id === "q_text")?.props.text as string });

  let made = 0;
  async function open(width: number) {
    made++;
    const names = { a: `Harbour${made} ${"Coastal insurance and residential property ".repeat(2).trim()}`, b: `Meadow${made}` };
    const section = async (section_name: string, headline_text: string) => (await kit.send("POST", "/sections", { section_name, headline_text,
      activity: "quote_funnel", vertical: "life", status: "active", continue_mode: "button",
      content_json: { components: [{ type: "QuestionHeadline", question_id: "q_title", bind: "section_headline" }, text("q_text", "The words at first"), go("q_next")] } })).public_id as string;
    const original = await section(`Shared ${made}`, "The headline at first");
    const quote = await kit.send("POST", "/quotes", { quote_name: `Boats ${made}`, funnel_name: names.a, activity: "quote_funnel", verticals: ["life"], status: "active" });
    const funnels = [quote.funnels[0], await kit.send("POST", `/quotes/${quote.public_id}/funnels`, { funnel_name: names.b })] as Obj[];
    const starts: string[] = [], ends: string[] = [];
    for (const [i, f] of funnels.entries()) {
      const start = await section(`Start ${made}.${i}`, "Start"), end = await section(`End ${made}.${i}`, "End"); // the first page of a funnel has no Back
      starts.push(start); ends.push(end);
      await kit.send("PUT", `/variants/${f.variants[0].public_id}`, { pages: [start, original, end].map((section_id, n) => ({ name: `Page ${n + 1}`, slots: [{ kind: "fixed", section_id }] })) });
      await kit.send("PUT", `/funnels/${f.public_id}/frame`, { frame_config_json: { version: 1, template: "centered", section_slot: { continue_placement: "below_unit" }, back: { style: "text", position: "in_card", label: "Back", history_fallback: false } } });
      const { token } = await kit.send("GET", `/dyn/looks-move/${f.public_id}/compare`);
      await kit.send("POST", `/dyn/looks-move/${f.public_id}`, { token });
    }
    // What the quote already holds about the original's screen: funnel B shows it, so all of this is funnel B's too.
    await kit.send("PUT", `/dyn/l12/flow?quote_id=${quote.public_id}`, { v: 1, screens: [
      { section: original, counter_number: 2, logo_align: "left", report_name: "Roof" }, { section: ends[1]!, back: original, report_name: "End of B" }] });
    await kit.send("PUT", `/dyn/l6/progress?quote=${quote.id}`, { sections: { hide_unmapped: false, hide_on: [ends[1]!],
      segments: [{ label: "Begin", screens: starts }, { label: "Roof", screens: [original] }, { label: "End", screens: ends }] } });
    kit.live({ id: quote.public_id });
    const usage = await kit.send("GET", `/sections/${original}/usage`);
    if (usage.live_funnels !== 2) throw new Error("set-up: not two live funnels: " + JSON.stringify(usage).slice(0, 400));
    const last = Number(all("SELECT MAX(id) AS n FROM leadgen_sections")[0]!.n);

    // The quote's settings are stored by section, one record per area. Funnel B shows the original section, so every entry that
    // names it is funnel B's too. Only what belongs to the copy itself is left out: its own entries and its place in a list.
    const settings = (copyId?: string): Obj => {
      const without = (v: any): any => Array.isArray(v) ? v.filter(x => !copyId || x !== copyId && x?.section !== copyId).map(without)
        : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, without(x)])) : v;
      return Object.fromEntries(all("SELECT s.area, s.json FROM leadgen_dyn_quote_settings s JOIN leadgen_quotes q ON q.id = s.quote_id WHERE q.public_id = ?", quote.public_id)
        .map(s => [s.area, without(JSON.parse(s.json))]));
    };
    const stored = async () => {
      const row = all("SELECT * FROM leadgen_sections WHERE public_id = ?", original)[0]!, copy = (await copies())[0];
      const copyScreen: Obj | null = copy ? (settings().flow?.screens ?? []).find((s: Obj) => s.section === copy.id) ?? null : null;
      return { original: plain(row), originalHead: words(row).head, funnelB: funnelRows(funnels[1]!.public_id), settings: settings(copy?.id),
        copyScreen, frameA: String(copyScreen?.counter_number ?? "") };
    };
    const copies = async () => all("SELECT * FROM leadgen_sections WHERE id > ? ORDER BY id", last).map(row => ({ id: row.public_id as string, ...words(row) }));

    // ---- the page and its writes
    const page: Page = await kit.open(width, width === 390 ? 844 : 1000);
    await page.goto(`${EDITOR}/admin/leadgen/sections/${original}/edit?quote_id=${quote.public_id}&funnel=${funnels[0]!.public_id}`);
    await page.locator("[data-insp-edit-copy]").waitFor();
    const variant = funnels[0]!.variants[0].public_id;
    const change = () => kit.send("PUT", "/variants/"+variant, {pages:[ends[0], original, starts[0]].map((section_id,n) =>
      ({name:"Changed page "+(n+1),slots:[{kind:"fixed",section_id}]}))});
    return {page, names, copies, stored, change, variant, funnel:funnels[0]!.public_id};
  }
  return { open, stop: () => kit.close() };
}
