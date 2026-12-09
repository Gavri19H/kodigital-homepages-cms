import { runInNewContext } from "node:vm";
import { afterEach, expect, it, vi } from "vitest";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import { renderSectionComponents } from "../src/public/leadgen/components/presets";
import { projectSectionComponents, type PublicSectionComponent } from "../src/public/leadgen/config-dto";
import { defaultFunnelDesign } from "../src/public/leadgen/designs/default-funnel/tokens";
import { ensureDynamicRegistered } from "../src/public/leadgen/dynamic";
import type { Cell, ConnectorsArea } from "../src/public/leadgen/dynamic/l11/shared/model";
import { projectConnectorsArea, type ProjectedCell } from "../src/public/leadgen/dynamic/l11/shared/project";
import { validateConnectorsForSave } from "../src/public/leadgen/dynamic/l11/shared/validate";
import type { HiddenTyping } from "../src/public/leadgen/dynamic/l2/shared/types";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { EVENT_DYN_VARS } from "../src/public/leadgen/dynamic/shared/actions";
import { miniDocument, MiniNode } from "./helpers/mini-dom";

const base = "https://account.example.test";
const email = "visitor@example.test";
const authored = "  We couldn’t create <b>your account</b>. Check your email & try again.  ";
const fallback = "Registration failed. Please try again.";

afterEach(() => vi.unstubAllGlobals());

async function signupPage(...messages: Cell["messages"][]) {
  vi.resetModules();
  const connectorId = crypto.randomUUID();
  const area: ConnectorsArea = {
    v: 1, connectors: [{ id: connectorId, name: "Accounts", kind: "app_account", app_account: { base_url: base } }],
    plan: [{ moment: "email_given", cells: messages.map((copy, index) => ({
      key: "signup-" + index, connector_id: connectorId, op: "register", event: "", rules: {},
      fields: [{ name: "email", source: { template: "{{v:a}}", spans: { a: { var: "ready:m_email" } } } }],
      ...(copy && { messages: copy }),
    })) }],
  };
  expect(validateConnectorsForSave(area)).toEqual([]);
  const plan = projectConnectorsArea(area)!;
  const parts: LeadgenComponentNode[] = [{ type: "EmailInputQuestion", question_id: "email", internal_field: "signup_email" }];
  const doc = miniDocument('<section id="signup">' + renderSectionComponents(parts, defaultFunnelDesign) +
    '</section><section id="checkout" hidden></section>');
  const screens = doc.querySelectorAll("section");
  const input = screens[0]!.querySelector("input")!;
  input.value = email;
  const slot = screens[0]!.querySelector('[data-lg-error-for="signup_email"]')!;
  const engine = {
    config: { sections: [{ components: projectSectionComponents(parts) }, { components: [] }] },
    sectionEl: (index: number) => screens[index],
    goTo: (index: number) => screens.forEach((screen, i) => { screen.hidden = i !== index; }),
  };
  const emit = vi.fn(), publish = vi.fn();
  const win = Object.assign(new EventTarget(), { __LG_DYN__: { emit } });
  win.addEventListener(EVENT_DYN_VARS, publish);
  const fetch = vi.fn(async (_url: string, _init: RequestInit) => new Response(null, { status: 503 }));
  vi.stubGlobal("window", win);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("__LG_DYN__", true);
  vi.stubGlobal("fetch", fetch);
  const context = {
    plan, quotePublicId: "create-account", props: { email }, emit,
    values: (ref: string) => ref === "ready:m_email" ? input.value : undefined, answers: () => ({}),
  };
  const { runAccountCell, signUpRetry } = await vi.importActual<{
    runAccountCell(cell: ProjectedCell, ctx: typeof context): Promise<void>;
    signUpRetry: { boot(api: typeof engine): void; beforeNext(index: number): void };
  }>("../src/public/leadgen/dynamic/l11/client/account");
  signUpRetry.boot(engine);
  return {
    input, slot, signup: screens[0]!, engine, emit, publish, fetch, signUpRetry,
    run: (index = 0) => runAccountCell(plan.m.email_given![index]!, context),
    paymentFailed: (reason: string) => win.dispatchEvent(new CustomEvent("payment_failed", { detail: { reason } })),
  };
}

it.each([
  ["the operator’s text", { signup_failed: authored }, authored],
  ["the default for an unconfigured cell", undefined, fallback],
  ["the default when only a different message is set", { already_has_account: "Check your inbox." }, fallback],
] satisfies [string, Cell["messages"], string][])("shows %s in the email field on the account_missing retry", async (_case, messages, expected) => {
  const page = await signupPage(messages);
  await page.run();
  expect(page.slot.hidden).toBe(true);
  page.engine.goTo(1);
  page.paymentFailed("declined");
  expect(page.signup.hidden).toBe(true);
  expect(page.slot.textContent).toBe("");

  page.paymentFailed("account_missing");
  expect(page.signup.hidden).toBe(false);
  expect([page.slot.hidden, page.slot.textContent]).toEqual([false, expected]);
  expect(page.slot.children).toHaveLength(0);
  expect(page.input.getAttribute("aria-invalid")).toBe("true");
  expect(page.fetch).toHaveBeenCalledExactlyOnceWith(base + "/auth/register", expect.objectContaining({
    method: "POST", body: JSON.stringify({ name: "", email }),
  }));
  expect(page.publish).not.toHaveBeenCalled();
  expect(page.emit).not.toHaveBeenCalled();
  page.signUpRetry.beforeNext(0);
  expect(page.emit).toHaveBeenCalledExactlyOnceWith("email_given", { email });
});

it("keeps the failing cell’s message when a superseded registration replies late", async () => {
  const page = await signupPage({ signup_failed: "Earlier attempt." }, { signup_failed: authored }, { signup_failed: "Unused cell." });
  let finishEarlier!: (reply: Response) => void;
  page.fetch.mockReturnValueOnce(new Promise<Response>(resolve => { finishEarlier = resolve; }));
  const earlier = page.run(0);
  await vi.waitFor(() => expect(page.fetch).toHaveBeenCalledOnce());
  await page.run(1);
  finishEarlier(new Response(null, { status: 503 }));
  await earlier;
  page.paymentFailed("account_missing");
  expect(page.slot.textContent).toBe(authored);
});

function passwordPage(hiddenTyping: HiddenTyping) {
  vi.stubGlobal("__LG_DYN_LANES_OFF__", false);
  ensureDynamicRegistered();
  const password: LeadgenComponentNode = {
    type: "FreeTextQuestion", question_id: "password", question_key: "password", internal_field: "account_password",
    answer_type: "string", props: { label: "Password", dyn: { secret: true, hidden_typing: hiddenTyping } },
  };
  const doc = miniDocument('<html><head></head><body><section id="create-account" data-lg-section>' +
    renderSectionComponents([password], defaultFunnelDesign) + '</section></body></html>');
  const input = doc.querySelector('input[data-question-id="password"]')!;
  // Supply the DOM operations the pack uses to insert its stylesheet and wrap the input.
  doc.createElement = tag => {
    const node = new MiniNode(tag);
    Object.defineProperty(node, "id", { set: (value: string) => node.setAttribute("id", value) });
    return Object.assign(node, { append: (...children: MiniNode[]) => children.forEach(child => node.appendChild(child)) });
  };
  Object.assign(doc.head!, { append: (node: MiniNode) => doc.head!.appendChild(node) });
  Object.assign(input, { after(sibling: MiniNode) {
    const parent = input.parentNode!;
    parent.childNodes.splice(parent.childNodes.indexOf(input) + 1, 0, sibling);
    sibling.parentNode = parent;
  } });
  Object.assign(input.style, { removeProperty(name: string) {
    const styles = (input.getAttribute("style") ?? "").split(";").filter(rule => rule.split(":")[0]!.trim() !== name);
    input.setAttribute("style", styles.join(";"));
  } });

  const components = projectSectionComponents([password]);
  type Hooks = { boot(engine: object): void; decorateComponent(component: PublicSectionComponent, node: MiniNode): void };
  const register = vi.fn<(_lane: string, hooks: Hooks) => void>();
  runInNewContext(LG_DYN_PACKS["l2-secret"]!.js, {
    window: { __LG_DYN__: { register, actions: {} } }, document: doc, CSS: { escape: (name: string) => name },
  });
  const hooks = register.mock.calls[0]![1];
  hooks.boot({ config: { sections: [{ components }] } });
  hooks.decorateComponent(components[0]!, input);
  return { input, eye: doc.querySelector("button[data-l2-reveal]") };
}

it("shows the password eye only with show_hide and toggles both masking and the button label", () => {
  const withoutEye = passwordPage({});
  expect(withoutEye.eye).toBeNull();
  expect(withoutEye.input.getAttribute("type")).toBe("password");

  const { input, eye } = passwordPage({ show_hide: true });
  expect(eye!.querySelector("svg")).not.toBeNull();
  expect([input.getAttribute("type"), eye!.getAttribute("aria-label")]).toEqual(["password", "Show password"]);
  eye!.click();
  expect([input.getAttribute("type"), eye!.getAttribute("aria-label")]).toEqual(["text", "Hide password"]);
  eye!.click();
  expect([input.getAttribute("type"), eye!.getAttribute("aria-label")]).toEqual(["password", "Show password"]);
});
