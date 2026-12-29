import { randomUUID } from "node:crypto";
import type { APIRequestContext } from "@playwright/test";
import { l1SettingsUrl } from "./dyn-l1-seed";
import { activateQuoteOnSite } from "./leadgen-e-seed";
import { createSection, json, LG_API, type Created } from "./leadgen-rework-acceptance-helpers";
import { seedSharedFirstPage } from "./leadgen-shared-page-seed";
import { retryingRequest, seedActiveSite } from "./listicles-p6-seed";

export type ScreenKey = "start" | "paywall" | "finish";
type PopupKey = "notice" | "terms";
type SectionKey = ScreenKey | PopupKey;
export type Layout = ReadonlyArray<{ screen: ScreenKey; popup?: PopupKey }>;

export interface PopupTheme {
  shape: "sheet" | "card" | "toast";
  corner: "none" | "small" | "medium" | "large";
  shadow: "none" | "soft" | "strong";
  backdrop: number;
  toast_seconds: number;
}

export type Condition = { when: string; op: string; value: unknown }
  | { match: "all" | "any"; conditions: Condition[] };
export type Trigger =
  | { kind: "after_answer"; question?: string; value?: string | number | boolean }
  | { kind: "leave" | "manual" }
  | { kind: "time_on_screen"; seconds: number }
  | { kind: "timer_end"; timer: string }
  | { kind: "condition"; condition: Condition };

export interface PopupRule {
  id: string;
  popup: string;
  trigger: Trigger;
  where: string[];
  once: boolean;
}
export type SeedRule = Omit<PopupRule, "popup" | "where"> & { popup: PopupKey; where: ScreenKey[] };

export const question = {
  key: "membership",
  field: "membership_status",
  label: "Are you already a member?",
  other: { label: "New visitor", value: "new", analytics_id: "membership_new" },
  match: { label: "Already a member", value: "member", analytics_id: "membership_returning" },
};

interface SeedOptions {
  layout?: Layout;
  autoAdvance?: boolean;
  theme?: Partial<PopupTheme>;
  rules?: SeedRule[];
  buttonOverrides?: { text: "accent"; background: "success" };
  auction?: boolean;
}

interface SeededPage extends Created {
  key: SectionKey;
  index: number;
  text: string;
}

const defaultLayout: Layout = [{ screen: "start", popup: "notice" }, { screen: "paywall" }, { screen: "finish" }];
const manualRule: SeedRule = { id: "manual", popup: "notice", trigger: { kind: "manual" }, where: ["start"], once: false };
const pageText: Record<SectionKey, string> = {
  start: question.label, paywall: "Review your offer.", finish: "Submit your quote.",
  notice: "Stay and claim your exit discount.", terms: "Read the offer terms before continuing.",
};

export const settingsUrl = (quoteId: string) => `${LG_API}/dyn/l7/settings?quote=${encodeURIComponent(quoteId)}`;

/** Each screen has its own page. Pop-ups attach to the quote through rules (D5). */
export async function seedPopupQuote(rawRequest: APIRequestContext, options: SeedOptions = {}) {
  const slug = `l7-${randomUUID()}`;
  const host = `${slug}.e2e.test`;
  const siteId = await seedActiveSite(rawRequest, host, slug);
  const request = retryingRequest(rawRequest);
  const quote = await json<Created & { funnels: Array<{ public_id: string; variants: Created[] }> }>(
    await request.post(`${LG_API}/quotes`, {
      data: { quote_name: slug, activity: "quote_funnel", verticals: ["life"] },
    }), "create pop-up quote",
  );
  const funnelId = quote.funnels[0]!.public_id;
  const variantId = quote.funnels[0]!.variants[0]!.public_id;

  const theme: PopupTheme = { shape: "sheet", corner: "medium", shadow: "soft", backdrop: 40, toast_seconds: 5, ...options.theme };
  const roles = {
    brand_primary: "#1B3A5C", accent: "#D48A27", page_bg: "#F4F6F9", card: "#FFFFFF",
    text: "#1A1F36", success: "#0E7C3A", error: "#B23A2C",
  };
  const { item: { id: themeId } } = await json<{ item: { id: string } }>(
    await request.post(`${LG_API}/themes`, {
      data: {
        name: slug, roles, typography: { headline_font: "Newsreader", body_font: "Inter", base_px: 16 },
        controls: { field_height: "medium", button_size: "m", corners: "rounded" },
      },
    }), "create fixture theme",
  );
  await json(await request.patch(`${LG_API}/themes/${themeId}`, { data: { dyn: { popups: theme } } }), "set pop-up theme");
  await json(await request.put(`${LG_API}/funnels/${funnelId}/theme`, { data: { theme_json: { theme_id: themeId } } }), "assign theme");
  await json(await request.put(`${LG_API}/funnels/${funnelId}/frame`, {
    data: { frame_config_json: { template: "centered", back: { style: "text", position: "in_card", history_fallback: false } } },
  }), "place the frame Back button");

  const layout = options.layout ?? defaultLayout;
  const seedRules = options.rules ?? [manualRule];
  const layoutPopups = new Map<PopupKey, Omit<SeededPage, "index">>();
  async function createFixtureSection(key: SectionKey, popup: boolean) {
    const text = pageText[key];
    const button = popup ? options.buttonOverrides : undefined;
    const components: Record<string, unknown>[] = key === "start" ? [{
      type: "ButtonAnswerGroup", question_id: "membership_question", question_key: question.key,
      internal_field: question.field, answer_type: "enum", required: true,
      props: { label: question.label }, choices: [question.other, question.match],
    }] : [{ type: "TextBlock", question_id: `${key}_text`, props: { role: "body", text } }];
    // A manual rule needs an actual opener on a placed screen. Linked words
    // leave the membership question as the sole auto-advance question.
    for (const rule of seedRules) {
      if (popup || rule.trigger.kind !== "manual" || (rule.where[0] ?? "start") !== key) continue;
      const words = rule.popup === "terms" ? "Offer terms" : "Exit discount";
      const links = [{ words, popup: layoutPopups.get(rule.popup)!.public_id }];
      components.push({
        type: "TextBlock", question_id: `open_${rule.popup}`,
        props: { role: "body", text: words, dyn: { linked_words: { links } } },
      });
    }
    const autoAdvance = key === "start" && options.autoAdvance;
    if (!autoAdvance) {
      components.push({
        type: "ContinueButton", question_id: `${key}_continue`, props: { label: "Continue" },
        ...(button && { design_overrides: { buttonText: button.text } }),
      });
    }
    const section = await createSection(request, `${slug} ${key}`, components, {
      headline_text: key === "start" ? question.label : key, continue_mode: autoAdvance ? "auto_advance" : "button",
      ...(button && { design_overrides_json: { palette: { button_primary_bg: button.background } } }),
    });
    if (popup) {
      await json(await request.patch(`${LG_API}/sections/${section.public_id}`, {
        data: { display_mode: "popup" },
      }), `mark ${key} as a pop-up`);
    }
    return { ...section, key, text };
  }
  for (const { popup } of layout) {
    if (popup && !layoutPopups.has(popup)) layoutPopups.set(popup, await createFixtureSection(popup, true));
  }
  const screens = [];
  for (const { screen } of layout) screens.push(await createFixtureSection(screen, false));
  const referenced = seedRules.map(rule => layoutPopups.get(rule.popup)).filter(popup => popup !== undefined);
  const popups = new Set([...referenced, ...layoutPopups.values()]);
  const pages = [...screens, ...popups].map((section, index) => ({ ...section, index }));

  function section(key: SectionKey): SeededPage {
    const found = pages.find(page => page.key === key);
    if (!found) throw new Error(`Missing fixture section ${key}`);
    return found;
  }

  // With no attached auction /lg/auction returns a successful "no_auction" shortcut.
  // DR-05 attaches a local auction with no participating offers to exercise the real unfilled result.
  const auction = options.auction ? await json<Created>(await request.post(`${LG_API}/auctions`, {
    data: { auction_name: slug, quote_id: quote.id, auction_type: "static", status: "active" },
  }), "create quote auction") : undefined;
  await json(await request.put(`${LG_API}/variants/${variantId}`, {
    data: {
      sections: screens.slice(1).map((screen, position) => ({ section_id: screen.id, position })),
      ...(auction && { auction_id: auction.id }),
    },
  }), "place one section on each later page");
  await seedSharedFirstPage(request, quote.public_id, [screens[0]!.id]);

  // The timer hook controls the observed countdown, but activation also
  // checks that the named timer exists on this quote.
  const timers = seedRules.flatMap(({ trigger, where }) => trigger.kind === "timer_end" ? [{
    id: trigger.timer.slice("timer:".length), label: "Offer timer", start: section(where[0] ?? "start").public_id, seconds: 60,
  }] : []);
  if (timers.length) {
    await json(await request.put(l1SettingsUrl(quote.public_id), {
      data: { v: 1, calcs: [], timers, samples: {} },
    }), "create the offer timer");
  }
  const rules: PopupRule[] = seedRules.map(rule => ({
    ...rule, popup: section(rule.popup).public_id, where: rule.where.map(key => section(key).public_id),
  }));
  await json(await request.put(settingsUrl(quote.public_id), { data: { rules } }), "save pop-up rules");
  await activateQuoteOnSite(request, quote.public_id, siteId, slug);
  return { slug, host, siteId, quoteId: quote.public_id, variantId, themeId, theme, roles, rules, pages, section };
}

export type PopupQuote = Awaited<ReturnType<typeof seedPopupQuote>>;
