import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import type { LeadgenComponentNode } from "../src/public/leadgen/components/content-schema";
import type {
  Cell, CellField, CellRules, Connector, ConnectorKind, ConnectorsArea, FieldSource, PresetKey, Transform, WebSpec,
} from "../src/public/leadgen/dynamic/l11/shared/model";
import { DYN_MOMENTS, type DynMoment } from "../src/public/leadgen/dynamic/shared/moments";
import type { VarRef } from "../src/public/leadgen/dynamic/shared/variables";
import { MOCK_URL } from "./dyn-l11-mock";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

export type {
  Cell, CellField, CellRules, Connector, ConnectorKind, ConnectorsArea, DynMoment, FieldSource, PresetKey, Transform, WebSpec,
};

export interface L11Quote {
  siteId: string;
  host: string;
  slug: string;
  quotePublicId: string;
  funnelPublicId: string;
  variantPublicId: string;
  sectionA: string;
  sectionB: string;
  sectionAName: string;
  sectionBName: string;
}

export const QUESTION_KEYS = {
  email: "l11_email", firstName: "l11_first_name", goal: "l11_goal", password: "l11_password",
} as const;

export const QUESTION_LABELS = {
  email: "Email", firstName: "First name", goal: "Main goal", password: "Password",
} as const;

export const GOAL_CHOICES = [
  { label: "Build strength", value: "build_strength", analytics_id: "l11_goal_build_strength" },
  { label: "Improve stamina", value: "improve_stamina", analytics_id: "l11_goal_improve_stamina" },
] as const;

export const PIXEL_IDS = ["111111111111111", "222222222222222"] as const;
export const GOOGLE_ADS_TAG = "AW-123456789";
export const GOOGLE_ADS_LABEL = "l11-test-purchase";
export const APPLOVIN_EVENT_KEY = "00000000-0000-4000-8000-000000000011";
export const GA4_MEASUREMENT_ID = "G-L11TEST01";

export const SECRET_SKIP_REASON = "needs L2 hidden typing — proven at I";

export class HiddenTypingUnavailableError extends Error {
  constructor() {
    super(SECRET_SKIP_REASON);
  }
}

export async function seedQuote(
  rawRequest: APIRequestContext,
  options: { secret?: boolean; plain?: boolean; pixelId?: string; password?: boolean } = {},
): Promise<L11Quote> {
  const slug = options.plain ? "dyn-l11-plain" : "dyn-l11";
  const name = `${slug}-${randomUUID()}`;
  // Visitor attempt IDs fall back to crypto.getRandomValues when randomUUID is unavailable.
  const host = `${name}.localhost`;
  const request = retryingRequest(rawRequest);

  const firstName = QUESTION_KEYS.firstName;
  const goal = QUESTION_KEYS.goal;
  const email = QUESTION_KEYS.email;
  const password = QUESTION_KEYS.password;
  const components: LeadgenComponentNode[] = [
    {
      type: "FreeTextQuestion", question_id: firstName, question_key: firstName, internal_field: firstName,
      answer_type: "string", required: true, props: { label: QUESTION_LABELS.firstName },
    },
    {
      type: "ButtonAnswerGroup", question_id: goal, question_key: goal, internal_field: goal,
      answer_type: "enum", required: true, choices: [...GOAL_CHOICES],
      props: { label: QUESTION_LABELS.goal, auto_advance: false },
    },
    {
      type: "EmailInputQuestion", question_id: email, question_key: email, internal_field: email,
      answer_type: "string", required: true, props: { label: QUESTION_LABELS.email },
    },
  ];
  const passwordIndex = components.length;
  if (options.secret || options.password) {
    components.push({
      type: "FreeTextQuestion", question_id: password, question_key: password, internal_field: password,
      answer_type: "string",
      props: {
        label: QUESTION_LABELS.password,
        ...(options.secret && { dyn: { hidden_typing: { min_length: 8 }, secret: true } }),
      },
    });
  }
  components.push({ type: "ContinueButton", question_id: "l11_continue", props: { label: "Continue" } });

  const sectionAName = `${name} Contact`;
  const sectionBName = `${name} Account`;
  const firstScreen = { headline_text: "Tell us about yourself", continue_mode: "button" };
  let sectionA: Created;
  if (options.secret) {
    const response = await request.post(`${LG_API}/sections`, {
      data: {
        section_name: sectionAName, activity: "quote_funnel", vertical: "life", status: "active",
        content_json: { components }, ...firstScreen,
      },
    });
    if (response.status() === 400) {
      const body = await response.json() as { fields?: Record<string, string> };
      const fields = body.fields ?? {};
      const path = `content.components[${passwordIndex}].props.dyn`;
      if (Object.keys(fields).length === 2 &&
          fields[`${path}.hidden_typing`] === "The option 'hidden_typing' isn't available on this component." &&
          fields[`${path}.secret`] === "The option 'secret' isn't available on this component.") {
        throw new HiddenTypingUnavailableError();
      }
    }
    sectionA = await json<Created>(response, `create secret section (${sectionAName})`);
  } else {
    sectionA = await createSection(request, sectionAName, components, firstScreen);
  }

  const result: LeadgenComponentNode[] = options.plain ? [{
    type: "TextBlock", question_id: "l11_plain_text", props: { role: "body", text: "Thanks" },
  }] : [{
    type: "TextBlock", question_id: "l11_account_email", props: {
      role: "body", text: "Account email: {{v:s1}}", dyn: { vars: { spans: { s1: { var: "ready:account_email" } } } },
    },
  }, {
    type: "TextBlock", question_id: "l11_already_customer", props: {
      role: "body", text: "Already a customer: {{v:s1}}",
      dyn: { vars: { spans: { s1: { var: "ready:already_customer", format: "yesno" } } } },
    },
  }];
  const sectionB = await createSection(request, sectionBName, result, { headline_text: "Your account" });

  const siteId = await seedActiveSite(rawRequest, host, name);
  const quote = await json<{
    public_id: string;
    funnels: Array<{ public_id: string; variants: Array<{ public_id: string }> }>;
  }>(await request.post(`${LG_API}/quotes`, {
    data: { quote_name: name, activity: "quote_funnel", verticals: ["life"] },
  }), `create quote ${name}`);
  const funnel = quote.funnels[0]!;
  const variantPublicId = funnel.variants[0]!.public_id;
  await json(await request.put(`${LG_API}/variants/${variantPublicId}`, {
    data: { sections: [{ section_id: sectionB.id, position: 0 }] },
  }), `place section B on variant ${variantPublicId}`);
  await seedSharedFirstPage(request, quote.public_id, [sectionA.id]);

  if (options.pixelId !== undefined) {
    await json(await request.patch(`${LG_API}/funnels/${funnel.public_id}`, {
      data: { meta_pixel_id: options.pixelId },
    }), `set pixel on funnel ${funnel.public_id}`);
  }
  await activateQuoteOnSite(request, quote.public_id, siteId, slug);
  return {
    siteId, host, slug, quotePublicId: quote.public_id, funnelPublicId: funnel.public_id, variantPublicId,
    sectionA: sectionA.public_id, sectionB: sectionB.public_id, sectionAName, sectionBName,
  };
}

export function connectorsPath(quote: Pick<L11Quote, "quotePublicId">): string {
  return `${LG_API}/dyn/l11/quotes/${encodeURIComponent(quote.quotePublicId)}/connectors`;
}

export function vaultPath(connectorId: string): string {
  return `${LG_API}/dyn/vault/connector/${encodeURIComponent(connectorId)}`;
}

export async function seedConnectors(request: APIRequestContext, quote: L11Quote, area: ConnectorsArea): Promise<void> {
  const response = await retryingRequest(request).put(connectorsPath(quote), { data: area });
  if (!response.ok()) throw new Error(`save connector area HTTP ${response.status()}`);
}

export async function saveKey(request: APIRequestContext, connectorId: string, keyName: string, value: string): Promise<void> {
  const response = await retryingRequest(request).put(`${vaultPath(connectorId)}/${encodeURIComponent(keyName)}`, {
    data: { value },
  });
  if (!response.ok()) throw new Error(`save connector key ${keyName} HTTP ${response.status()}`);
}

export type ConnectorFixture = ConnectorKind | PresetKey;

const connectorNames: Record<ConnectorFixture, string> = {
  web: "Send to a web address", amplitude: "Amplitude", facebook: "Facebook", facebook_server: "Facebook",
  ga4_server: "Google Analytics (server)", loops: "Loops", app_account: "App account",
  google_ads: "Google Ads", applovin: "AppLovin",
};

function mockWeb(path: string): WebSpec {
  return { method: "POST", url: `${MOCK_URL}${path}`, headers: [], body: "json" };
}

export function connector(presetOrKind: ConnectorFixture, name = connectorNames[presetOrKind]): Connector {
  const id = randomUUID();
  const base = { id, name };
  switch (presetOrKind) {
    case "web":
      return { ...base, kind: "web", web: mockWeb(`/hook/${id}`) };
    case "amplitude":
      return { ...base, kind: "web", preset: "amplitude", web: mockWeb("/amp/2/httpapi") };
    case "facebook":
    case "facebook_server":
      return {
        ...base, kind: "facebook", preset: "facebook_server", web: mockWeb("/graph"),
        facebook: { pixel_ids: [...PIXEL_IDS], browser: presetOrKind === "facebook", server: true, api_version: "v20.0" },
      };
    case "ga4_server":
      return { ...base, kind: "web", preset: "ga4_server", web: { ...mockWeb("/g/collect"), method: "GET", body: "query" } };
    case "loops":
      return { ...base, kind: "web", preset: "loops", web: {
        ...mockWeb("/loops/api/v1/events/send"), headers: [{ name: "Authorization", value: "Bearer {{vault:api_key}}" }],
      } };
    case "app_account":
      return { ...base, kind: "app_account", preset: "app_account", app_account: { base_url: `${MOCK_URL}/app` } };
    case "google_ads":
      return { ...base, kind: "google_ads", google_ads: { tag_id: GOOGLE_ADS_TAG } };
    case "applovin":
      return { ...base, kind: "applovin", applovin: { event_key: APPLOVIN_EVENT_KEY } };
  }
}

export function field(name: string, ref: VarRef, group?: CellField["group"], format?: string): CellField {
  return {
    name, ...(group && { group }),
    source: { template: "{{v:s1}}", spans: { s1: { var: ref, ...(format && { format }) } } },
  };
}

export function fixed(name: string, value: Extract<FieldSource, { const: unknown }>["const"], group?: CellField["group"]): CellField {
  return { name, source: { const: value }, ...(group && { group }) };
}

export function cell(
  connector: Connector,
  event: string,
  fields: CellField[] = [],
  { op, rules = {} }: { op?: Cell["op"]; rules?: CellRules } = {},
): Cell {
  return { key: randomUUID(), connector_id: connector.id, event, ...(op && { op }), fields, rules };
}

export function area(connectors: Connector[], rows: Partial<Record<DynMoment, Cell[]>>): ConnectorsArea {
  return {
    v: 1, connectors,
    plan: DYN_MOMENTS.flatMap((moment) => {
      const cells = rows[moment];
      return cells?.length ? [{ moment, cells }] : [];
    }),
  };
}
