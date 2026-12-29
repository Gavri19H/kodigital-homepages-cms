import { describe, expect, it } from "vitest";
import admin from "../src/admin/router";
import type { Env } from "../src/env";
import { buildEnv } from "./helpers/admin-test-kit";
import { createDb, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { loadSharedPages } from "../src/public/leadgen/resolver";

const API = "/api/admin/leadgen";

function d1(sdb: SqliteDb): D1Database {
  const sqlRun = (s: string): void => (sdb["exec"] as (q: string) => void)(s);
  function stmtFor(sql: string) {
    let binds: unknown[] = [];
    const stmt = {
      bind(...a: unknown[]) {
        binds = a;
        return stmt;
      },
      async first<T = unknown>(): Promise<T | null> {
        return (sdb.prepare(sql).get(...binds) ?? null) as T | null;
      },
      async all<T = unknown>() {
        return { results: sdb.prepare(sql).all(...binds) as T[], success: true, meta: {} };
      },
      async run() {
        const r = sdb.prepare(sql).run(...binds) as { changes?: number; lastInsertRowid?: number };
        return { success: true, meta: { changes: Number(r?.changes ?? 0), last_row_id: Number(r?.lastInsertRowid ?? 0) } };
      },
    };
    return stmt;
  }
  return {
    prepare: stmtFor,
    async batch(statements: Array<{ run(): Promise<unknown> }>) {
      sqlRun("BEGIN");
      const out: unknown[] = [];
      try {
        for (const s of statements) out.push(await s.run());
        sqlRun("COMMIT");
      } catch (err) {
        sqlRun("ROLLBACK");
        throw err;
      }
      return out;
    },
  } as unknown as D1Database;
}

function mapKv(store: Map<string, string>): KVNamespace {
  return {
    async get(k: string) {
      return store.has(k) ? store.get(k)! : null;
    },
    async put(k: string, v: string) {
      store.set(k, v);
    },
    async delete(k: string) {
      store.delete(k);
    },
    async list() {
      return { keys: [...store.keys()].map((name) => ({ name })), list_complete: true, cacheStatus: null };
    },
  } as unknown as KVNamespace;
}

interface H {
  sdb: SqliteDb;
  db: D1Database;
  env: Env;
  kv: Map<string, string>;
}

function harness(): H {
  const sdb = createDb();
  const db = d1(sdb);
  const kv = new Map<string, string>();
  return { sdb, db, env: buildEnv(db, mapKv(kv)), kv };
}

async function call(h: H, method: string, path: string, body?: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const res = await admin.request(
    path,
    { method, headers: { "content-type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) },
    h.env,
  );
  const text = await res.text();
  return { status: res.status, json: text.startsWith("{") ? (JSON.parse(text) as Record<string, unknown>) : { text } };
}

function seedSection(h: H, publicId: string, name: string, q: string): void {
  h.sdb
    .prepare(
      "INSERT INTO leadgen_sections (public_id, section_name, activity, vertical, headline_text, content_json, continue_mode, status) VALUES (?, ?, 'quote_funnel', 'life', ?, ?, 'button', 'active')",
    )
    .run(
      publicId,
      name,
      name,
      JSON.stringify({ components: [{ type: "TwoButtonYesNo", question_id: q, internal_field: "insured", props: { yesLabel: "Yes", noLabel: "No" } },
        { type: "ContinueButton", question_id: q + "_next", props: { label: "Continue" } }] }),
    );
}

type Problem = { path: string; severity: string; message: string };
type Verdict = { ok: boolean; blocks: unknown[]; problems: Problem[] };

const S1 = "lgs_01T11AAAAAAAAAAAAAAAAAAAA1";
const S2 = "lgs_01T11AAAAAAAAAAAAAAAAAAAA2";

// The walk build: quote -> its default funnel/variant with its own page (the
// variant save STORES the advisory verdict, which still has no shared page).
async function seedQuote(h: H): Promise<{ quote: string; quoteId: number; variant: string }> {
  const created = await call(h, "POST", `${API}/quotes`, { quote_name: "Walk T11", activity: "quote_funnel", verticals: ["life"] });
  expect(created.status, JSON.stringify(created.json)).toBe(201);
  const quote = created.json["public_id"] as string;
  const quoteId = created.json["id"] as number;
  const variant = (created.json["funnels"] as Array<{ variants: Array<{ public_id: string }> }>)[0]!.variants[0]!.public_id;
  seedSection(h, S1, "Walk 01 motivation", "q_a");
  seedSection(h, S2, "Walk 02 motivation", "q_b");
  const put = await call(h, "PUT", `${API}/variants/${variant}`, { sections: [{ section_id: S2, position: 0 }] });
  expect(put.status, JSON.stringify(put.json)).toBe(200);
  const saved = put.json["activation_preflight"] as Verdict;
  expect(saved.problems.map((p) => p.path)).toContain("activation.shared_page");
  expect(h.kv.has(`lg-preflight:v2:${variant}`), "variant save stored the advisory verdict").toBe(true);
  return { quote, quoteId, variant };
}

const errorPaths = (v: Verdict): string[] => v.problems.filter((p) => p.severity === "error").map((p) => p.path);
const storedPath = (quote: string, variant: string): string =>
  `${API}/quotes/${quote}/activation?preflight=stored&variant=${encodeURIComponent(variant)}`;
// The board's exact shared-slot save body (quotes-tabs/funnel.ts addSectionToShared -> saveSharedSlots).
const boardSharedSave = { slots: [{ kind: "fixed", section_id: S1 }] };
import { publishChecks, type Id } from "./helpers/publish-checks";
import { verify } from "./helpers/dyn-t448-cases";

describe("piece 6",()=>{
  const t=publishChecks();
  it("T448.1-12 S0:MOVE-PAGE-OTHER-VERSION reachable order advice",async()=>{
  const rows = () => t.rows("order_differs");
  const age = await t.section("Age"), plans = await t.section("Plans"), end = await t.section("End");
  await t.place([age, plans, end]);
  const test = await t.save<Id>("POST", `/funnels/${t.funnel.public_id}/experiments`, { name: "Order" }, 201);
  await t.save("POST", `/experiments/${test.public_id}/start`, {});
  expect(await rows()).toEqual([]);
  const b = await t.save<Id>("POST", `/variants/${t.variant.public_id}/fork`, {}, 201);
  expect(await rows()).toEqual([]);
  await t.place([plans, age, end]);
    const findings=await rows(), text=findings.map(f=>f.message).join(" ");
    verify(findings.length===1 && /Plans.*Age.*variant A.*variant B/.test(text) &&
      !/move the page in the other variant/i.test(text) && /restore|undo|move .*variant A|change .*variant A|move .*back|put .*back|stop the test/i.test(text),
      "Move Plans ahead of Age while B runs",text,"explain the difference and give a reachable action such as restoring A");
    await t.place([age,plans,end]);
    expect(await rows()).toEqual([]);
  });
  for(const copy_sections of [false,true]) it("T448.2-13 P07:R6B-27 shared page, own screens "+copy_sections,async()=>{
    const h=harness();
    try {
      const {quote,quoteId}=await seedQuote(h);
      expect((await call(h,"PUT",API+"/quotes/"+quote+"/shared-page",boardSharedSave)).status).toBe(200);
      const res=await call(h,"POST",API+"/quotes/"+quote+"/duplicate",{quote_name:"Walk copy",copy_sections});
      const row=h.sdb.prepare("SELECT q.id,q.public_id,v.public_id AS version FROM leadgen_quotes q JOIN leadgen_funnels f ON f.quote_id=q.id JOIN leadgen_funnel_variants v ON v.funnel_id=f.id WHERE q.quote_name=?").get("Walk copy") as {id:number;public_id:string;version:string};
      verify(row,"Duplicate",res,"stored copy");
      const slots=async(id:number)=>(await loadSharedPages(h.db,id)).flatMap(p=>p.slots.flatMap(s=>s.candidates.map(c=>c.section.public_id)));
      const pages=await slots(row.id);
      const verdict=await call(h,"GET",storedPath(row.public_id,row.version));
      const after=await admin.request("/admin/leadgen/quotes/"+row.public_id+"/edit",{method:"GET"},h.env);
      const html=await after.text();
      verify(pages.length===1 && (copy_sections?pages[0]!==S1:pages[0]===S1) && verdict.status===200 && !JSON.stringify(verdict.json).includes("activation.shared_page") && html.includes('data-publish-verdict="ok"') && !html.includes("The shared first page needs at least one section."),
        "Duplicate then open",{pages,verdict,blocked:html.includes('data-publish-verdict="blocked"')},"one visitor section and unblocked activation");
      expect(await slots(quoteId)).toEqual([S1]);
    }finally{h.sdb.close();}
  });
  it("T448.2-16 S0:NEW-FUNNEL-TWO-REQUESTS overlap and lost response",async()=>{
    const h=harness();
    try{
      const create=(key:string)=>admin.request(API+"/quotes",{method:"POST",headers:{"content-type":"application/json","Idempotency-Key":key},body:JSON.stringify({quote_name:"Winter",activity:"quote_funnel",verticals:["life"]})},h.env);
      const key="11111111-1111-4111-8111-111111111111";
      const responses=await Promise.all([create(key),create(key)]);
      const retry=await create(key);
      const ids=h.sdb.prepare("SELECT public_id FROM leadgen_quotes WHERE quote_name='Winter'").all() as {public_id:string}[];
      const body=await retry.text();
      verify(ids.length===1 && retry.ok && body.includes(ids[0]!.public_id),"Press Create twice, lose response, retry",{ids,status:responses.map(r=>r.status),retry:retry.status},"one stored quote and the same id on retry");
      const another=await create("22222222-2222-4222-8222-222222222222");
      verify(another.ok && !(await another.text()).includes(ids[0]!.public_id),"new press with same name",another.status,"independent new funnel");
    }finally{h.sdb.close();}
  });
});
