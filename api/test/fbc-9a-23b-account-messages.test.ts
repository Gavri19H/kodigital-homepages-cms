import { afterEach, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import type { Cell, Connector, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea, type ProjectedCell } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import { DYN_READY_GLOBAL, EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument } from "./helpers/mini-dom";

const base = "https://account.example.test/app";
const email = "visitor@example.test";
const message = "  Check <b>your inbox</b> & follow the link.  ";
const account: Connector = { id: crypto.randomUUID(), name: "App account", kind: "app_account", app_account: { base_url: base } };
type CellSettings = Partial<Pick<Cell, "messages" | "rules">>;

async function visit(status: number, ...settings: CellSettings[]) {
  vi.resetModules();
  const area: ConnectorsArea = { v: 1, connectors: [account], plan: [{ moment: "email_given",
    cells: settings.map((options, index) => ({
      key: "signup-" + index, connector_id: account.id, op: "register", event: "", rules: {}, ...options,
      fields: [{ name: "email", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }],
    })),
  }] };
  expect(validateConnectorsForSave(area)).toEqual([]);
  const plan = projectConnectorsArea(area)!;
  const parts: LeadgenComponentNode[] = [
    { type: "FreeTextQuestion", question_id: "notes", internal_field: "notes" },
    { type: "EmailInputQuestion", question_id: "address", internal_field: "contact_mail" },
  ];
  const doc = miniDocument('<section id="signup">' + renderSectionComponents(parts, defaultFunnelDesign) +
    '</section><section id="next" hidden></section>');
  const signup = doc.getElementById("signup")!;
  const screens = [signup, doc.getElementById("next")!];
  for (const input of signup.querySelectorAll("input")) input.value = email.toUpperCase();
  const slot = signup.querySelector('[data-lg-error-for="contact_mail"]')!;
  const originalMarkup = signup.innerHTML;
  const engine = {
    config: { sections: [{ components: parts }, { components: [] }] },
    sectionEl: (index: number) => screens[index],
    goTo: (index: number) => screens.forEach((screen, i) => { screen.hidden = i !== index; }),
  };
  const emit = vi.fn();
  const ready: Record<string, unknown> = {};
  const win = Object.assign(new EventTarget(), { __LG_DYN__: { emit }, [DYN_READY_GLOBAL]: ready });
  const publishes: unknown[] = [];
  win.addEventListener(EVENT_DYN_VARS, event => publishes.push({ detail: (event as CustomEvent).detail, ready: { ...ready } }));
  const register = vi.fn(async () => new Response(null, { status }));
  const fetch = vi.fn((url: string, _init: RequestInit) => {
    if (url === base + "/auth/register") return register();
    // Leave the link request pending. Showing the message must not depend on its reply.
    if (url === base + "/auth/forgot-password") return new Promise<Response>(() => {});
    throw new Error("Unexpected app request " + url);
  });
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("fetch", fetch);
  const context = {
    plan, quotePublicId: "signup-test", props: { email }, emit,
    values: (ref: string) => ref === "ready:m_email" ? email : undefined, answers: () => ({}),
  };
  // The browser source is typechecked in tsconfig.runtime.json.
  const { runAccountCell, signUpRetry } = await vi.importActual<{
    runAccountCell(cell: ProjectedCell, ctx: typeof context): Promise<void>;
    signUpRetry: { boot(api: typeof engine): void; beforeNext(index: number): void };
  }>("../src/public/leadgen/dynamic/l11/client/account");
  signUpRetry.boot(engine);
  return {
    signup, slot, originalMarkup, emit, publishes, engine, register, signUpRetry,
    run: (index = 0) => runAccountCell(plan.m.email_given![index]!, context),
    paymentFailed: () => win.dispatchEvent(new CustomEvent("payment_failed", { detail: { reason: "account_missing" } })),
    calls: () => fetch.mock.calls.map(([url, init]) => ({ url, ...init, signal: init.signal?.aborted })),
  };
}

afterEach(() => vi.unstubAllGlobals());

it.each<[number, Cell["rules"]]>([
  [401, {}], [409, { on_existing: "reset_password" }], [409, { on_existing: "none" }],
])("shows only authored text on HTTP %i with rules %j and preserves account side effects", async (status, rules) => {
  const plain = await visit(status, { rules });
  await plain.run();
  plain.signUpRetry.beforeNext(0);
  expect(plain.signup.innerHTML).toBe(plain.originalMarkup);
  expect(plain.slot.hidden).toBe(true);
  const expected = [{ url: base + "/auth/register", method: "POST", body: JSON.stringify({ name: "", email }) }];
  if (rules.on_existing !== "none") expected.push({ url: base + "/auth/forgot-password", method: "POST", body: JSON.stringify({ email }) });
  expect(plain.calls()).toMatchObject(expected);
  expect(plain.publishes).toEqual([{ detail: { ids: ["ready:already_customer"] }, ready: { "ready:already_customer": true } }]);
  expect(plain.emit).not.toHaveBeenCalled();

  const authored = await visit(status, { rules, messages: { already_has_account: message } });
  await authored.run();
  expect([authored.slot.hidden, authored.slot.textContent]).toEqual([false, message]);
  expect(authored.slot.children).toHaveLength(0);
  expect(authored.signup.querySelector('[data-lg-error-for="notes"]')!.hidden).toBe(true);
  authored.paymentFailed();
  authored.signUpRetry.beforeNext(0);
  expect(authored.slot.textContent).toBe(message);
  expect(authored.calls()).toEqual(plain.calls());
  expect(authored.publishes).toEqual(plain.publishes);
  expect(authored.emit).not.toHaveBeenCalled();
});

it("leaves the email screen alone when only another register message is stored", async () => {
  const p = await visit(409, { messages: { taking_too_long: "Still working." } });
  p.engine.goTo(1);
  await p.run();
  expect(p.signup.hidden).toBe(true);
  expect(p.signup.innerHTML).toBe(p.originalMarkup);
});

it("shows the responding register cell's text on the email screen and ignores a superseded 409", async () => {
  const p = await visit(409, { messages: { already_has_account: "Earlier cell." } }, { messages: { already_has_account: message } });
  let resolveEarlier!: (reply: Response) => void;
  p.register.mockReturnValueOnce(new Promise<Response>(resolve => { resolveEarlier = resolve; }));
  const earlier = p.run(0);
  await vi.waitFor(() => expect(p.register).toHaveBeenCalledOnce());
  p.engine.goTo(1);
  await p.run(1);
  expect(p.signup.hidden).toBe(false);
  expect(p.slot.textContent).toBe(message);
  resolveEarlier(new Response(null, { status: 409 }));
  await earlier;
  expect(p.slot.textContent).toBe(message);
  expect(p.calls().map(call => call.url)).toEqual([base + "/auth/register", base + "/auth/register", base + "/auth/forgot-password"]);
});

it("still uses the same email slot and retries on Continue after a failed sign-up", async () => {
  const p = await visit(503, { messages: { already_has_account: message } });
  await p.run();
  expect(p.signup.innerHTML).toBe(p.originalMarkup);
  p.engine.goTo(1);
  p.paymentFailed();
  expect(p.signup.hidden).toBe(false);
  expect([p.slot.hidden, p.slot.textContent]).toEqual([false, "Registration failed. Please try again."]);
  p.signUpRetry.beforeNext(0);
  expect(p.emit).toHaveBeenCalledExactlyOnceWith("email_given", { email: email.toUpperCase() });
});
