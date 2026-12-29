import "../../src/admin/leadgen/inspector/binder";
// The real editor over the P05 fixture funnel, in one process: a fresh database, the admin router and Chromium.
// Every request of the page is answered here; nothing leaves this machine.
import { readFileSync } from "node:fs";
import { chromium, type Browser, type Page } from "playwright";
import admin from "../../src/admin/router";
import { markOlderEngine } from "./dyn-look-engine-marker";
import { loadFixture, type AdminCall, type Fixture, type FixtureIds } from "./dyn-look-p05-fixture-load";
import { makeKvStub } from "./leadgen-analytics-harness";
import { saveSection } from "./dyn-look-section-save";
import { createDb, env, type SqliteDb } from "./x06-a2-sqlite";

const ORIGIN = "https://studio.test";
const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="320"><rect width="480" height="320" fill="#ccc"/></svg>';
export type Obj = Record<string, any>;
export const fixture = () => JSON.parse(readFileSync(new URL("../fixtures/dyn-look-p05-allparts.json", import.meta.url), "utf8")) as Fixture;

export interface Editor {
  db: SqliteDb;
  ids: FixtureIds;
  page: Page;
  /** Every write the page sent, in order. */
  writes: { method: string; path: string; body: string }[];
  errors: string[];
  call: AdminCall;
  /** The screen of a part's map entry, with that part picked; fails when the editor shows another part's settings.
   *  `from` = the quote it is opened from (the fixture's own when not given); null = from the Sections list. */
  open(entry: string, width: number, from?: string | null): Promise<void>;
  tab(name: string): Promise<void>;
  /** Save in the top bar, with the question it asks when a live funnel uses the section. */
  save(): Promise<void>;
  /** The stored part of a map entry's screen. */
  part(entry: string): Obj;
  /** Puts another part in its place; it keeps the question id, so `open` finds it. */
  setPart(entry: string, part: Obj): void;
  stop(): Promise<void>;
}

export async function startEditor(): Promise<Editor> {
  const db = createDb(), { kv, store } = makeKvStub();
  // A theme save empties whole groups of cached pages, found through this list.
  kv.list = async ({ prefix } = {}) => ({ keys: [...store.keys()].filter(n => n.startsWith(prefix ?? "")).map(name => ({ name })), list_complete: true, cacheStatus: null });
  const bindings = { ...env(db), CACHE: kv };
  const request = async (path: string, init: RequestInit) => {
    const later: Promise<unknown>[] = [];
    const res = await admin.request(path, init, bindings, { waitUntil: (p: Promise<unknown>) => { later.push(p); }, passThroughOnException() {}, props: {},
      exports: { PublicPage: { purgeTags: async () => ({ success: true, errors: [] }) } } } as never);
    await Promise.all(later);
    return res;
  };
  const call: AdminCall = async (method, path, body) => {
    const res = await request(`/api/admin/leadgen${path}`, { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) });
    return { status: res.status, text: await res.text() };
  };
  const ids = await loadFixture(call, fixture(), id => markOlderEngine(db, id));
  const id = ids.sections['part-email'];
  const data = JSON.parse((await call('GET','/sections/'+id)).text);
  for (const framed of [true,false]) for(const canvas of [true,false]){
    const body={section_public_id:id,viewport:"desktop",look_read_back:true,content_json:JSON.stringify(data.content_json),headline:data.headline_text,subheadline:data.subheadline_text,continue_mode:data.continue_mode,
    ...framed && {match_live:true,frame_context:{funnel_public_id:ids.funnel,variant_public_id:ids.variant}},
    ...canvas && {picture_editor:true,picture_quote:ids.quote,sim:{state:'selected',answers:{}},studio_hidden_buttons:true}};
    const res=await call('POST','/sections/preview',body);
    const p=JSON.parse(res.text).preview;
    console.log(framed,canvas,res.status,p?.html.slice(0,130),p?.css.length);
    if (!p)console.log(res.text.slice(0,300));
    else require('node:fs').writeFileSync('/private/tmp/b5-w-probe-'+framed+canvas,p.html+'\n'+p.css.replaceAll('}','}\n'));
  }
  db.close();
}
import {it} from 'vitest';
it('probe',startEditor,90000);
