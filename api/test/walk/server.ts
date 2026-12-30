import { AsyncLocalStorage } from "node:async_hooks";
import type { Call } from "./timing";
import admin from "../../src/admin/router";
import { leadgenPublicRouter } from "../../src/public/leadgen/runtime-routes";
import { FUNNEL, SEC, seed } from "../helpers/dyn-look-s6-apply";
import { markNewerEngine } from "../helpers/dyn-look-engine-marker";
import { ctxCapture, makeKvStub } from "../helpers/leadgen-analytics-harness";
import { addSite, call, env } from "../helpers/x06-a2-sqlite";

export const cleanPath = (address: string) => new URL(address).pathname
  .replace(/\/(?:[a-z]+_[a-z0-9]{26}|\d+)(?=\/|$)/gi, "/:id");

const editor = "https://editor.invalid";
const visitor = "https://visitor.example";
const quote = "lgq_" + "61".padStart(26, "0");
export const urls = {
  section: editor + "/admin/leadgen/sections/" + SEC.a + "/edit?quote_id=" + quote,
  funnel: editor + "/admin/leadgen/quotes/" + quote + "/edit",
  developer: editor + "/admin/leadgen/developer?section=" + SEC.a + "&quote_id=61",
  visitor: visitor + "/lg",
};

export const labels = {
  choice: "Indigo", text: "A small experiment", picture: "Triangle",
  multi: "Stripes", plain: "Plain card", saved: "Styled card",
};
export type Part = keyof typeof labels;
export type Walk = "a" | "b" | "c" | "d" | "e" | "f";
export const subjects: Record<Walk, Part[]> = {
  a: ["choice"], b: ["text"], c: ["picture", "multi"], d: ["plain", "saved"], e: ["choice"], f: ["text"],
};

function component(part: Part, checks: boolean) {
  const question_id = "q_" + part;
  if (part === "text") return {
    type: "TextBlock", question_id, props: { role: "heading", text: labels.text + (checks ? " {{missing_shape}}" : "") },
  };
  const picture = part === "picture", multi = part === "multi";
  return {
    type: picture ? "ImageCardAnswerGrid" : multi ? "MultiChoiceCardGroup" : "ButtonAnswerGroup",
    question_id, internal_field: "field_" + part, required: false, answer_type: multi ? "array" : "enum",
    props: picture ? { columns: 2 } : {},
    choices: [labels[part], picture ? "Square" : multi ? "Dots" : "Mint " + part].map((label, i) => ({
      label, value: "option_" + i, analytics_id: part + "_" + i,
      ...(picture && { imageMediaId: "walk-" + i + ".png", image_alt: label }),
    })),
    ...(part === "saved" && { look: { answer_card: {
      "box.border.style": "solid", "box.border.width": 2, "box.border.colour": "#8844AA", "size.width": "174px",
    } } }),
  };
}

function picture(path: string) {
  const shape = path.includes("walk-0")
    ? '<path d="M80 14 124 86H36Z" fill="#2961ac"/>'
    : '<rect x="44" y="14" width="72" height="72" fill="#147e70"/>';
  return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="160" height="100"><rect width="160" height="100" fill="#e7edf5"/>' + shape + '</svg>',
    { headers: { "content-type": "image/svg+xml" } });
}

// Keep a single DB binding per seed, even when requests overlap. Only actual
// trips below the editor's own read cache pay for travel.
function meter(call: Call, delay: number) {
  const queue: Array<() => void> = [];
  let active = 0, completed = 0;
  return async function round<T>(work: () => Promise<T>) {
    if (active === 6) await new Promise<void>(resume => queue.push(resume));
    else active++;
    const depth = completed + 1;
    call.rounds++;
    call.chain = Math.max(call.chain, depth);
    try {
      if (delay) await new Promise(resolve => setTimeout(resolve, delay));
      return await work();
    } finally {
      completed = Math.max(completed, depth);
      if (queue.length) queue.shift()!();
      else active--;
    }
  };
}

const requestMeter = new AsyncLocalStorage<ReturnType<typeof meter>>();
function measuredDB(db: D1Database): D1Database {
  const original = new WeakMap<D1PreparedStatement, D1PreparedStatement>();
  const round = <T>(work: () => Promise<T>) => requestMeter.getStore()!(work);
  function wrap(stmt: D1PreparedStatement): D1PreparedStatement {
    const wrapped = {
      bind: (...values: unknown[]) => wrap(stmt.bind(...values)),
      first: (column?: string) => round(() => column === undefined ? stmt.first() : stmt.first(column)),
      all: () => round(() => stmt.all()),
      run: () => round(() => stmt.run()),
      raw: (options?: { columnNames?: boolean }) => round(async () => {
        if (stmt.raw) return options?.columnNames ? stmt.raw({ columnNames: true }) : stmt.raw();
        // The walk's SQLite shim only supplies all().
        const { results } = await stmt.all();
        const rows = results.map(row => Object.values(row));
        return options?.columnNames ? [Object.keys(results[0] ?? {}), ...rows] : rows;
      }),
    } as D1PreparedStatement;
    original.set(wrapped, stmt);
    return wrapped;
  }
  return {
    ...db, prepare: sql => wrap(db.prepare(sql)),
    // The SQLite batch calls run() internally. Give it unmetered statements.
    batch: statements => round(() => db.batch(statements.map(s => original.get(s) ?? s))),
  } as D1Database;
}

// Same in-process Worker routes and fresh visitor cache as dyn-look-editor-page.
// One SQLite database per walk and width. No browser request leaves this process.
export async function server(walk: Walk) {
  const db = seed();
  await markNewerEngine(db, FUNNEL);
  addSite(db, "visitor", "Example", "finance");
  db.prepare("INSERT INTO domains (site_id, hostname, status) VALUES ('visitor','visitor.example','active')").run();
  db.prepare("INSERT INTO leadgen_site_quotes (site_id, quote_id, enabled) VALUES ('visitor',61,1)").run();
  const components = [
    ...subjects[walk].map(part => component(part, walk === "f")),
    { type: "ContinueButton", question_id: "q_next", props: { label: "Next" } },
  ];
  const content_json = { components };
  const setup = await call(db, "PATCH", "/api/admin/leadgen/sections/" + SEC.a, { content_json });
  if (setup.status !== 200) {
    // Checks needs a faulty draft even on a tree that refuses to save one.
    db.prepare("UPDATE leadgen_sections SET content_json = ? WHERE id = 61").run(JSON.stringify(content_json));
  }
  const bindings = env(db);
  bindings.DB = measuredDB(bindings.DB);
  const delay = Number(process.env.WALK_ROUND_MS ?? 0);
  const calls: Call[] = [];
  async function request(address: string, init: RequestInit = {}) {
    const call: Call = { path: cleanPath(address), method: init.method ?? "GET", start: performance.now(), rounds: 0, chain: 0 };
    calls.push(call);
    try { return await requestMeter.run(meter(call, delay), handle, address, init); }
    finally { call.end = performance.now(); }
  }
  async function handle(address: string, init: RequestInit) {
    const url = new URL(address), path = url.pathname + url.search;
    if (/\/media\/|walk-[01]\.png/.test(url.pathname)) return picture(url.pathname);
    const { ctx, promises } = ctxCapture();
    Object.assign(ctx, { exports: { PublicPage: { purgeTags: async () => ({ success: true }) } } });
    const data = { ...bindings, CACHE: makeKvStub().kv };
    let reply: Response;
    if (url.origin === editor && /^\/(api\/)?admin\//.test(path)) {
      reply = await admin.request(path, init, data, ctx);
    } else if ((url.origin === visitor || url.origin === editor) && url.pathname.startsWith("/lg")) {
      reply = await leadgenPublicRouter.request(visitor + path, { ...init, headers: { Cookie: "ko_sid=test" } },
        { ...data, EDGE_INNER: "1" }, ctx);
    } else return new Response("Outside the walk", { status: 404 });
    await Promise.all(promises);
    return reply;
  }
  function stored() {
    const row = db.prepare("SELECT content_json FROM leadgen_sections WHERE id = 61").get() as { content_json: string };
    return JSON.parse(row.content_json);
  }
  return { request, calls, stored, setup, content_json, close: () => db.close() };
}
