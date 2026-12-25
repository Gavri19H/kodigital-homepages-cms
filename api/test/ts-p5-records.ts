// P5: every record the editor saves outside the parts (ts-screens.ts): saved, reloaded, one value changed, set back, copied, deleted.
import { openScreens, SCREENS } from "./ts-screens";
import { diff, flow, put, same, type Obj } from "./ts-p5-kit";
import { L } from "./ts-p5-money";
import * as way from "./ts-screens";

const NOISE = /(^|\.)(updated_at|created_at|content_version|version|section_mapping_version|revision|conditions_hash|deleted_at|frame_version|etag|usage|slot_revision|last_[a-z_]+)(\.|:|$)/;
const quiet = (list: string[]) => list.filter(x => !NOISE.test(x.split(": ")[0]! + ":")).slice(0, 4);

/** Items of a list that is saved as a whole. */
const NEW_ID = /^(products|price_lists)\.\d+\.id: /;

export async function records() {
  const w = await openScreens(), go = w.db.request as (m: string, p: string, b?: unknown) => Promise<any>, { ids } = w;
  for (const r of w.refused) put(`record/${r.split(":")[0]}`, "NOT CHECKED", { line: L.keep, why: "its example was refused: " + r.slice(0, 200) });
  for (const x of SCREENS) await flow(`record/${x.id}`, L.keep, async () => {
    const example = x.example(ids), before = await w.save(x, example);
    same(`save/${x.id}: what is sent stands after a reload`, L.keep, [], way.lost(example, before).slice(0, 4));
    if (x.change.value === null) return put(`change/${x.id}`, "NOT CHECKED", { line: L.keep, why: "the example names no other value" });
    const value = typeof x.change.value === "function" ? (x.change.value as (i: unknown) => unknown)(ids) : x.change.value;
    const other = way.put(example, x.change.path, value), after = await w.save(x, other);
    same(`change/${x.id}: ${x.change.path} is kept`, L.keep, [], way.lost(other, after).slice(0, 4), { value });
    const tail = x.change.path.split(".").pop()!;
    same(`change/${x.id}: nothing else moves`, L.keep, [], quiet(diff(before, after)).filter(d => !NEW_ID.test(d) && !d.split(": ")[0]!.split(".").includes(tail) && !(typeof value === "string" && d.includes(value))));
    const back = await w.save(x, example);
    same(`set back/${x.id}`, L.back, [], quiet(diff(before, back)).filter(d => !NEW_ID.test(d)));
    if (diff(before, back).some(d => NEW_ID.test(d))) put(`set back/${x.id}: the ids inside its lists`, "NOT CHECKED", { line: "no contract line", why: "every save of this record gives its list items new ids; the contract has no text on it" });
  });
  // add, copy, delete of whole records: the copy holds the same, the source is untouched, deleting takes only the copy
  const kinds: { name: string; one: string; list: string; copy: string; body?: Obj; gone?: string }[] = [
    { name: "screen", one: `/sections/${ids.section}`, list: "/sections", copy: `/sections/${ids.section}/duplicate`, gone: "/sections/" },
    { name: "offer", one: `/offers/${ids.offer}`, list: "/offers", copy: `/offers/${ids.offer}/duplicate`, body: { default_placement_id: "example-copy" }, gone: "/offers/" },
    { name: "funnel", one: `/funnels/${ids.funnel}`, list: `/quotes/${ids.quote}/funnels`, copy: `/funnels/${ids.funnel}/duplicate`, gone: "/funnels/" },
    { name: "quote", one: `/quotes/${ids.quote}`, list: "/quotes", copy: `/quotes/${ids.quote}/duplicate`, gone: "/quotes/" },
    { name: "routing rule", one: "", list: `/quotes/${ids.quote}/routing-rules`, copy: `/routing-rules/${ids.rule}/duplicate`, gone: "/routing-rules/" },
  ];
  const items = (j: any): Obj[] => Array.isArray(j) ? j : j.items ?? j.rules ?? j.funnels ?? Object.values(j).find(Array.isArray) ?? [];
  const OWN = /(^|\.)(id|public_id|\w*_public_id|\w*_name|name|display_order|priority|default|is_default|quote_id|funnel_id|variant_id|page_id|status|enabled|\w*_id|duplicated_from|slug|position|\w*count\w*)(\.|:|$)/;
  for (const k of kinds) await flow(`copy/${k.name}`, "28.B B1 P5: copy, delete", async () => {
    const all = items(await go("GET", k.list)), src = k.one ? await go("GET", k.one) : null, made = await go("POST", k.copy, k.body ?? {}), id = made.public_id ?? made.offer?.public_id ?? made.offer_public_id ?? made.item?.public_id ?? made.funnel?.public_id;
    const more = items(await go("GET", k.list));
    same(`copy/${k.name}: one more in the list`, "28.B B1 P5: copy", [Math.min(all.length + 1, 25), true], [Math.min(more.length, 25), more.some(x => x.public_id === id)]);
    const from = k.one ? src : all.find(x => x.public_id === ids.rule), to = k.one ? await go("GET", k.gone + id) : more.find(x => x.public_id === id);
    same(`copy/${k.name}: holds the same`, "28.B B1 P5: copy", [], quiet(diff(from, to)).filter(d => !OWN.test(d.split(": ")[0]! + ":")));
    await go("DELETE", k.gone + id);
    const less = items(await go("GET", k.list));
    same(`delete/${k.name}: only the copy goes, the rest as before`, "28.B B1 P5: delete", [], quiet(diff(all, less.filter(x => x.public_id !== id || x.status !== "archived"))));
    if (src) same(`delete/${k.name}: the source is untouched`, "28.B B1 P5: delete", [], quiet(diff(src, await go("GET", k.one))));
  });
  await flow("delete/theme in use", L.used, async () => {
    await go("PUT", `/funnels/${ids.funnel}/theme`, { theme_json: { theme_id: ids.theme } });
    const said = await go("DELETE", `/themes/${ids.theme}`).then(() => "", e => String(e.message)), still = await go("GET", `/themes/${ids.theme}`).then(() => true, () => false);
    same("delete/a theme in use is refused and names where", L.used, [true, true], [said !== "" && /funnel|example/i.test(said), still]);
  });
  await w.close();
}
