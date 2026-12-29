// Opening harness from dyn-l11-client-account.test.ts
import { randomUUID } from "node:crypto";
import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProjectedCell, PublicConnectorsPlan } from "../../src/public/leadgen/dynamic/l11/shared/project";
import { ACTION_SECRET } from "../../src/public/leadgen/dynamic/l2/shared/secret-rules";
import { LG_DYN_PACKS } from "../../src/public/leadgen/dynamic/packs.generated";
import { DYN_ADS_GLOBAL, DYN_READY_GLOBAL, EVENT_DYN_VARS, GLOBAL_ACCOUNT } from "../../src/public/leadgen/dynamic/shared/actions";
import type { AdIds } from "../../src/public/leadgen/dynamic/shared/attribution";
import type { DynMoment } from "../../src/public/leadgen/dynamic/shared/moments";
import { miniDocument } from "./mini-dom";

type Fields = Record<string, unknown>;
type Field = NonNullable<ProjectedCell["f"]>[number];
type Op = NonNullable<ProjectedCell["op"]>;
type Context = {
  plan: PublicConnectorsPlan; props: Fields; values(ref: string): unknown; quotePublicId: string;
  answers(): Fields; emit(moment: DynMoment, props: Fields): void;
};
type Run = (cell: ProjectedCell, ctx: Context) => Promise<void>;
interface FetchOptions {
  method: string; body: string; headers: Record<string, string>; signal: AbortSignal;
  mode: string; credentials: string; redirect: string;
}

const base = "https://account.example/app";
const quote = "q_account";
const key = "lg-dyn-acct:" + quote;
const submittedEmail = "visitor@example.com";
const account = { email: "canonical@example.com", userId: "user-1", accessToken: "fixture-access", isReturning: false };
const refreshToken = "fixture-refresh";
const passwordRef = "answer:chosen-code";
const internalField = "field_739";
const config = { quote_id: quote, sections: [{ components: [{ type: "QuestionGrid", children: [
  { type: "FreeTextQuestion", question_key: "chosen-code", internal_field: internalField, dyn: { hidden_typing: { secret: true } } },
] }] }] };
const first = { at: "2026-01-01", source: "first", click_ids: {}, utm: { utm_source: "first", utm_campaign: "one" } };
const ads: AdIds = { first, latest: { ...first, utm: { utm_source: "latest" } }, fbp: "browser-id", fbc: "click-id" };

const pick = (n: string, ref: string, t?: Field["t"]): Field => ({
  n, s: { template: "{{v:a}}", spans: { a: { var: ref } } }, t,
});
const fixed = (n: string, value: string | boolean | number): Field => ({ n, s: { const: value } });
const cell = (op: Op, f: Field[] = [], r?: ProjectedCell["r"]): ProjectedCell => ({ k: op, c: "app", op, f, r });
const registration = cell("register", [pick("email", "ready:m_email", ["trim", "lower"])]);
const setPassword = cell("set_password", [pick("password", passwordRef), pick("firstName", "answer:given-name")]);
const response = (status: number, data: unknown = { success: true }) => new Response(JSON.stringify(data), { status });
function registered(id: "id" | "_id" = "id", isReturning = false) {
  return response(200, { success: true, data: { user: {
    [id]: account.userId, email: account.email, password: "ignored-response-field",
  }, accessToken: account.accessToken, refreshToken, isReturningUser: isReturning } });
}

function storage() {
  const entries = new Map<string, string>();
  return {
    getItem: (k: string) => entries.get(k) ?? null, removeItem: (k: string) => entries.delete(k),
    setItem: vi.fn((k: string, value: string) => { entries.set(k, value); }),
  };
}
class Browser extends EventTarget {
  sessionStorage = storage();
  localStorage = storage();
  location = new URL("https://quote.example/start");
  [GLOBAL_ACCOUNT]?: typeof account;
  [DYN_READY_GLOBAL]: Fields = {};
  [DYN_ADS_GLOBAL]?: AdIds;
}

async function page() {
  vi.resetModules();
  const win = new Browser();
  const doc = miniDocument('<script type="application/json" id="lg-config"></script>');
  doc.getElementById("lg-config")!.textContent = JSON.stringify(config);
  const fetch = vi.fn(async (_url: string, _init: FetchOptions) => response(200));
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("fetch", fetch);
  const changes = vi.fn((event: Event) => ({
    detail: (event as CustomEvent).detail, ready: { ...win[DYN_READY_GLOBAL] },
  }));
  win.addEventListener(EVENT_DYN_VARS, changes);
  const vars: Fields = { "ready:m_email": "  VISITOR@Example.COM  ", "answer:given-name": "Jo" };
  const answers: Fields = {};
  const ctx = {
    plan: { app: { base_url: base + "/" }, m: {} } as PublicConnectorsPlan, quotePublicId: quote,
    props: {} as Fields, values: vi.fn((ref: string) => vars[ref] ?? win[DYN_READY_GLOBAL][ref]),
    answers: vi.fn(() => answers), emit: vi.fn<Context["emit"]>(),
  };
  // The Worker typecheck uses its own standard library. The source module is
  // typechecked with the DOM library by tsconfig.runtime.json.
  const modulePath = "../../src/public/leadgen/dynamic/l11/client/account";
  const { runAccountCell }: { runAccountCell: Run } = await import(modulePath);
  const run = (entry: ProjectedCell, props = ctx.props) => runAccountCell(entry, { ...ctx, props });
  const seedSession = () => {
    win[GLOBAL_ACCOUNT] = { ...account };
    win.sessionStorage.setItem(key, JSON.stringify({ ...account, refreshToken }));
  };
  const calls = () => fetch.mock.calls.map(([url, options]) => ({
    url, ...options, body: JSON.parse(options.body), auth: options.headers.Authorization,
  }));
  return { win, doc, fetch, changes, vars, answers, ctx, run, seedSession, calls };
}
const settle = () => new Promise<void>(resolve => setImmediate(resolve));
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });
export { page, cell, fixed, pick, registered, registration, setPassword, internalField, account, response, base };
