// Slice S2-3.2a: a part's own look (`node.look` on LeadgenComponentNode, draw-api v1 §2) is a typed, validated,
// round-tripping field. Owner: "the sections are, in the CMS logic, a designless card, and the theme define the design
// language" — a part stores only its sparse "different here" look values; nothing changes when it stores none.
// A. Through the real sections PATCH on the seeded snapshot: a valid part look is saved and read back unchanged; an
//    invalid one is refused with a plain-English message at content.components[i].look.<role>.<key>; a save without a
//    look stores the same bytes as BASE (the stored JSON is the body's JSON, validator with no look check = BASE).
// B. Planted: with the look check removed (validateLook answering nothing) the invalid looks get through, and the
//    same refusal checker reports every one of them.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { snapshotToSql } from "../scripts/dyn-guard/seed-sql";
import admin from "../src/admin/router";
import { validateSectionContent } from "../src/public/leadgen/components/content-schema";
import { COMPONENT_CATALOG } from "../src/public/leadgen/components/registry";
import { PROD_CONFIG_DIR } from "./helpers/prod-config-fixture";
import { createDb, env as makeEnv, type SqliteDb } from "./helpers/x06-a2-sqlite";
import { ctxCapture, makeKvStub } from "./helpers/leadgen-analytics-harness";

// The planted switch: when on, validateLook answers nothing — the validator with its look check removed.
const planted = vi.hoisted(() => ({ lookCheckOff: false }));
vi.mock("../src/public/leadgen/look", async importOriginal => {
  const original = await importOriginal<typeof import("../src/public/leadgen/look")>();
  return { ...original, validateLook: (v: unknown, where: "theme" | "funnel" | "part") => planted.lookCheckOff ? [] : original.validateLook(v, where) };
});

type Row = Record<string, any>;
type Node = Record<string, unknown>;

const LOOK = { answer_card: { "box.corners.all": 12, "state.picked.fill": "#112233" } };
// [name, look, the error path under the part's look]
const INVALID: [string, unknown, string][] = [
  ["corner radius out of range", { answer_card: { "box.corners.all": 1000 } }, "look.answer_card.box.corners.all"],
  ["unknown role", { not_a_role: { "box.corners.all": 12 } }, "look.not_a_role"],
  ["unknown key", { answer_card: { "box.not_a_key": 12 } }, "look.answer_card.box.not_a_key"],
  ["custom_styling on a part", { custom_styling: "x" }, "look.custom_styling"],
];

let db: SqliteDb;
let environment: ReturnType<typeof makeEnv>;
let target: { publicId: string; id: number; original: string; index: number };

async function adminCall(method: string, path: string, data?: unknown): Promise<{ status: number; json: Row }> {
  const { ctx, promises } = ctxCapture();
  Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
  const response = await admin.request("/api/admin/leadgen" + path, {
    method, headers: { "Content-Type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data),
  }, environment, ctx);
  await Promise.all(promises);
  return { status: response.status, json: await response.json() as Row };
}

const storedContent = () =>
  (db.prepare("SELECT content_json FROM leadgen_sections WHERE id = ?").get(target.id) as Row).content_json as string;
const restore = () => db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = ?").run(target.original, target.id);
// The target section's content with `look` set on its picked part (undefined = no look key at all).
function contentWith(look: unknown): string {
  const content = JSON.parse(target.original) as { components: Node[] };
  const components = content.components.map((node, i) => {
    if (i !== target.index) return node;
    const { look: _old, ...rest } = node;
    return look === undefined ? rest : { ...rest, look };
  });
  return JSON.stringify({ ...content, components });
}
const save = (contentJson: string) => adminCall("PATCH", "/sections/" + target.publicId, { content_json: contentJson });

// The refusal checker: every invalid look must be refused (400), with a plain-English message at the exact path,
// and must leave the stored row untouched. Returns what went wrong (empty = all refused).
async function invalidLooksLetThrough(): Promise<string[]> {
  const problems: string[] = [];
  for (const [name, look, path] of INVALID) {
    const before = storedContent();
    const reply = await save(contentWith(look));
    const field = `content.components[${target.index}].${path}`;
    const message = reply.json.fields?.[field];
    if (reply.status !== 400) problems.push(`${name}: saved (${reply.status})`);
    else if (typeof message !== "string") problems.push(`${name}: no message at ${field} (${Object.keys(reply.json.fields ?? {}).join(", ")})`);
    else if (!/^[A-Z"].*[a-z0-9")]\.$/.test(message) || /[{}<>]/.test(message)) problems.push(`${name}: not a plain sentence: ${message}`);
    if (storedContent() !== before) problems.push(`${name}: stored row changed`);
    restore();
  }
  return problems;
}

beforeAll(async () => {
  vi.stubGlobal("fetch", () => { throw new Error("No external requests"); });
  db = createDb();
  (db.exec as (sql: string) => void)(snapshotToSql(PROD_CONFIG_DIR));
  environment = makeEnv(db);
  const { kv, store } = makeKvStub();
  environment.CACHE = Object.assign(kv, {
    async getWithMetadata(key: string) { return { value: store.get(key) ?? null, metadata: null }; },
    async list(options?: { prefix?: string }) {
      const keys = [...store.keys()].filter(name => name.startsWith(options?.prefix ?? "")).map(name => ({ name }));
      return { keys, list_complete: true, cursor: "" };
    },
  });
  // The first stored section that saves cleanly as it is, and its first Section-scope part (not a frame part).
  const rows = db.prepare("SELECT id, public_id, content_json FROM leadgen_sections WHERE status = 'active' ORDER BY id").all() as Row[];
  for (const row of rows) {
    const content = JSON.parse(String(row.content_json ?? "null")) as { components?: Node[] } | null;
    const index = (content?.components ?? []).findIndex(node =>
      typeof node.type === "string" && Object.hasOwn(COMPONENT_CATALOG, node.type)
      && COMPONENT_CATALOG[node.type as keyof typeof COMPONENT_CATALOG].scope !== "frame");
    if (index < 0) continue;
    if ((await adminCall("PATCH", "/sections/" + row.public_id, { content_json: row.content_json })).status !== 200) continue;
    target = { publicId: row.public_id, id: row.id, original: row.content_json, index };
    break;
  }
}, 120_000);
afterAll(() => { db.close(); vi.unstubAllGlobals(); });

describe("behaviour", () => {
  it("picks a stored section that saves as it is", () => {
    expect(target?.publicId).toBeTypeOf("string");
    expect(JSON.parse(target.original).components[target.index].look).toBeUndefined();
  });

  it("a valid part look is saved through the sections PATCH and read back unchanged", async () => {
    const sent = contentWith(LOOK);
    const reply = await save(sent);
    expect(reply.status, JSON.stringify(reply.json.fields ?? {})).toBe(200);
    expect(storedContent()).toBe(JSON.stringify(JSON.parse(sent)));
    expect(JSON.parse(storedContent()).components[target.index].look).toEqual(LOOK);
    const read = await adminCall("GET", "/sections/" + target.publicId);
    expect(read.status).toBe(200);
    expect(read.json.content_json.components[target.index].look).toEqual(LOOK);
    // Saving the same body again changes nothing.
    expect((await save(sent)).status).toBe(200);
    expect(storedContent()).toBe(JSON.stringify(JSON.parse(sent)));
    restore();
  });

  it("an invalid part look is refused with a plain-English message at its path", async () => {
    expect(await invalidLooksLetThrough()).toEqual([]);
  });

  it("a look on a frame-scope component is refused, like layout", () => {
    expect(COMPONENT_CATALOG.HeaderBar.scope).toBe("frame");
    const verdict = validateSectionContent({ components: [{ type: "HeaderBar", question_id: "q_frame", look: LOOK }] });
    expect(verdict.ok).toBe(false);
    expect(verdict.errors.filter(e => e.path === "components[0].look").map(e => e.code)).toEqual(["invalid_look"]);
  });

  it("a save without a look stores the same bytes as BASE (same body -> same stored JSON)", async () => {
    // Write path: a stored look is replaced by the look-free original body.
    const stored: string[] = [];
    for (const lookCheckOff of [false, true]) {
      planted.lookCheckOff = lookCheckOff; // true = the validator without the look check, i.e. BASE validation
      expect((await save(contentWith(LOOK))).status).toBe(200);
      expect((await save(target.original)).status).toBe(200);
      stored.push(storedContent());
      restore();
    }
    planted.lookCheckOff = false;
    expect(stored[0]).toBe(JSON.stringify(JSON.parse(target.original)));
    expect(stored[1]).toBe(stored[0]);
  });

  it("absent look: validation output of every stored section is unchanged by the look check", () => {
    const rows = db.prepare("SELECT content_json FROM leadgen_sections ORDER BY id").all() as Row[];
    const verdicts = (off: boolean) => {
      planted.lookCheckOff = off;
      try { return rows.map(row => JSON.stringify(validateSectionContent(JSON.parse(String(row.content_json ?? "null"))))); }
      finally { planted.lookCheckOff = false; }
    };
    const withLook = (nodes: unknown): boolean => Array.isArray(nodes) && nodes.some(node =>
      typeof node === "object" && node !== null && (Object.hasOwn(node, "look") || withLook((node as Node).children)));
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.filter(row => withLook(JSON.parse(String(row.content_json ?? "null"))?.components))).toEqual([]);
    expect(verdicts(false)).toEqual(verdicts(true));
  });
});

describe("planted", () => {
  it("the validator with the look check removed lets the invalid looks through, and the checker catches it", async () => {
    planted.lookCheckOff = true;
    try {
      const problems = await invalidLooksLetThrough();
      expect(problems).toHaveLength(INVALID.length * 2); // each one saved, and each one changed the stored row
      expect(problems.filter(p => p.includes(": saved (200)"))).toHaveLength(INVALID.length);
    } finally {
      planted.lookCheckOff = false;
    }
  });
});
