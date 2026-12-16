import type { LeadgenComponentNode } from "../../components/content-schema";
import { escapeHtml } from "../../../../editor/sanitize";
import { isChoiceType, L2_VALID_TICK_TYPES } from "../l2/shared/answer-label";
import { CHOICE_UNITS_KEY, type ChoiceUnits } from "../l2/shared/types";
import { unitLinksCss } from "../l2/shared/number-appearance";
import { startUnit, switchLabel, switchUnits, unitLabels } from "../l2/shared/units-math";
import { formatMoney, perUnit, productPrice, type OfferAnswer } from "../l9/client/price";
import { projectCheckout } from "../l9/model";
import { pickedProduct, shownPlans } from "../l9/product-picks";
import { renderTimerDigits } from "../timer/render";
import { dynOptionGroups, type DynPreviewContext } from "../registry";
import { validStyles } from "./css";
import { record, type Values } from "./fields";

type Roles = Record<string, Values>;

// The inert checkout has the actual offer but never boots the payment
// pack. Use the same product choice, interval and price for its extra
// editable targets. Leave the unpriced placeholder alone.
export function checkoutPreview(html: string, part: Record<string, unknown>, offers: Record<string, OfferAnswer>, version: string) {
  const dyn = record(part.props) && part.props.dyn;
  if (!record(dyn) || !validStyles(dyn.exact_style, "part")) return html;
  const props = projectCheckout(part).props;
  const key = props.source?.auction ?? props.source?.offer;
  const answer = key && offers[key];
  if (!answer) return html;
  // The surrounding preview grid isn't a second payment area.
  if (html.includes(" data-l9-pay ")) html = html.replace(' data-l9-preview-part="payment"', "");
  const money = (value: number) => formatMoney(value, answer.currency, props.mode === "one_tap" && props.plan_cards_look?.hide_zero_decimals);
  if (props.mode === "one_tap") {
    const products = new Map(answer.products.map(product => [product.key, product]));
    // The Name selector also matches a direct bold child of the card.
    html = html.replace(/<b data-l9-popular>([^<]*)<\/b>/g, '<strong data-l9-popular>$1</strong>');
    html = html.replace(/<label data-l9-plan="([^"]+)"[^>]*>[\s\S]*?<\/label>/g, (card, id) => {
      const product = products.get(id);
      if (!product) return card;
      if (props.plans_look === "tabs" && card.includes(" data-picked")) {
        card = card.replace('class="l9-row"', 'class="l9-row l9-panel"');
      }
      if (props.price_shown === "total" || product.interval.unit === "once") return card;
      const price = money(perUnit(productPrice(answer, product).cents, product.interval, props.price_shown));
      const unit = props.texts?.unit ?? (props.price_shown === "per_week" ? "per week" : "per day");
      return card.replace(/<span data-l9-price>[^<]*<\/span>/, (total: string) =>
        total + '<span data-l9-unit><b>' + escapeHtml(price) + '</b><small>' + escapeHtml(unit) + '</small></span>');
    });
  } else if (props.show.summary) {
    const selected = pickedProduct(shownPlans(answer.products, props), props, version, undefined);
    if (selected) {
      const price = productPrice(answer, selected);
      const discount = price.crossed === undefined ? "" :
        '<div data-l9-line data-l9-discount class="l9-preview-pair"><span data-l9-label>Discount</span><span data-l9-amount>−' +
        escapeHtml(money(price.crossed - price.cents)) + '</span></div>';
      // The total has its own target. Only the purchase and discount are lines.
      html = html.replace(/(<div data-l9-preview-part="summary">[\s\S]*?<\/div>)(?:<div [^>]*data-l9-discount[^>]*>[\s\S]*?<\/div>)?<div class="l9-preview-pair"><span>([^<]*)<\/span><span>/,
        (_, start, label) => start + discount + '<div data-l9-total style="display:flex;justify-content:space-between"><span data-l9-label>' +
          label + '</span><span data-l9-amount>');
    }
  }
  // Unit amounts and add-ons use the same fraction as the main price.
  if (props.plan_cards_look?.price_look === "big_digits_small_cents" && answer.currency.decimals > 0) {
    html = html.replace(/(<span data-l9-(?:price>|unit><b>))([^<]+)(?=<\/(?:b|span)>)/g, (_, tag, text: string) =>
      tag + text.replace(/([^\p{Nd}]\p{Nd}+)([^\p{Nd}]*)$/u, '<span class="l9-cents">$1</span>$2'));
  }
  return html;
}

// Editable previews are inert. Show the authored state alongside the field
// without loading validation, navigation or input handlers in the canvas.
function fieldPreview(html: string, roles: Roles, reveal: boolean | Set<string>, ownTick = false) {
  if (roles.valid) {
    // A contact or account wraps several independently configured fields.
    // Child roots already carry the projected motion attribute. The current
    // part gets its own server attributes only after previewMarkup returns.
    let tick = false;
    html = html.replace(/<[a-z][^<>]* data-component-type="[^"]+"[^<>]*>|<input\b[^<>]*>/g, tag => {
      const type = tag.match(/ data-component-type="([^"]+)"/)?.[1];
      if (type) tick = L2_VALID_TICK_TYPES.includes(type) && (ownTick || tag.includes(' data-l2-valid="tick_appears"'));
      if (!tick || !tag.startsWith("<input ") || !tag.includes("data-lg-input") ||
          tag.includes('type="hidden"') || tag.includes("data-lg-preview-ticked")) return tag;
      return '<span data-l2-valid-box style="display:grid;position:relative">' +
        tag.replace("<input ", "<input data-lg-preview-ticked ") +
        '<span data-l2-valid-tick aria-hidden="true" style="position:absolute;inset-inline-end:.75rem;align-self:center;pointer-events:none">✓</span></span>';
    });
  }
  if (roles.reveal && reveal) {
    html = html.replace(/<input [^>]*(?:type="password"|data-component-type="FreeTextQuestion")[^>]*>/g, field => {
      if (reveal !== true && !reveal.has(field.match(/ data-question-id="([^"]+)"/)?.[1] ?? "")) return field;
      return '<span class="l2-secret" style="display:flex">' + field + '<button type="button" data-l2-reveal>Show</button></span>';
    });
  }
  return html;
}

// Match the dormant date controls mounted by l1/client/inputs. Only a
// calendar or wheel exposes date options to this style group.
function datePreview(input: string, date: Record<string, unknown>) {
  const now = new Date();
  let options = "";
  if (date.look === "calendar_on_page") {
    const days = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 0)).getUTCDate();
    const month = now.toLocaleDateString("en", { month: "long", year: "numeric", timeZone: "UTC" });
    options = '<span class="l1-date-nav" style="display:grid;grid-template-columns:auto 1fr auto;text-align:center"><button type="button">‹</button><strong>' + month +
      '</strong><button type="button">›</button></span><span class="l1-date-days" style="display:grid;grid-template-columns:repeat(7,1fr)">' +
      Array.from({ length: days }, (_, i) => '<button type="button">' + (i + 1) + '</button>').join("") + '</span>';
  } else if (date.look === "scroll_wheels") {
    const wheel = (label: string, low: number, count: number) => {
      const rows = Array.from({ length: count }, (_, i) => String(low + i).padStart(2, "0"));
      rows.splice(low === 1 ? 0 : 60, 0, "");
      return '<span class="l1-wheel" style="height:134px;overflow-y:auto">' + rows.map(v => '<span style="display:grid;place-items:center;height:44px" data-value="' + v + '">' + (v || label) + '</span>').join("") + '</span>';
    };
    const day = wheel("Day", 1, 31), month = wheel("Month", 1, 12);
    options = (date.date_order === "month_day_year" ? month + day : day + month) + wheel("Year", now.getFullYear() - 60, 121);
  }
  if (options) {
    const display = date.look === "scroll_wheels" ? "grid;grid-template-columns:repeat(3,1fr)" : "block";
    input = input.replace("<input ", '<input aria-hidden="true" style="display:none" ') +
      '<span class="l1-date-look" style="display:' + display + '" data-look="' + date.look + '">' + options + '</span>';
  }
  const label = typeof date.no_date_label === "string" ? escapeHtml(date.no_date_label) : "No specific date";
  return date.add_no_specific ? '<span class="l1-date-with-option">' + input + '<label><input type="checkbox">' + label + '</label></span>' : input;
}

function tickBox(html: string, props: Record<string, unknown>, dyn: Record<string, unknown>) {
  const label = typeof props.yesLabel === "string" ? props.yesLabel : "Yes";
  let copy = escapeHtml(label);
  const links = record(dyn.linked_words) && dyn.linked_words.links;
  if (Array.isArray(links)) for (const link of links) {
    if (!record(link) || typeof link.words !== "string" || !link.words) continue;
    const words = escapeHtml(link.words);
    copy = copy.replace(words, () => '<span data-l2-link>' + words + '</span>');
  }
  const toggle = record(dyn.tick_box) && dyn.tick_box.look === "switch" ? ' role="switch"' : "";
  return html.replace(/<button [^>]*data-lg-choice="true"[^>]*>[\s\S]*?<\/button>\s*<button [^>]*data-lg-choice="false"[^>]*>[\s\S]*?<\/button>/,
    () => '<label class="l2-tick-label"><input type="checkbox" data-l2-tick style="color:inherit;font:inherit;width:1em;height:1em"' + toggle + '><span>' + copy + '</span></label>');
}

export function previewStyles(value: unknown, node: Record<string, unknown>, html: string, preview?: DynPreviewContext) {
  if (!preview?.studio || preview.runtime || !validStyles(value, "part")) return html;
  const props = record(node.props) ? node.props : {};
  const dyn = record(props.dyn) ? props.dyn : {};
  for (const [entry, roles] of Object.entries(value)) {
    html = fieldPreview(html, roles, record(dyn.hidden_typing) && dyn.hidden_typing.show_hide === true,
      record(dyn.answer_motion) && dyn.answer_motion.valid === "tick_appears");
    if (entry === "part-story" && (roles.bars || roles.fill || roles.bar)) {
      // The Studio deck moves the slides into its own track. Keep the
      // visitor bar, suppress the duplicate animated preview in that track.
      html += "<style>[data-lg-exact] [data-lg-slide-track] [data-lg-story-preview-bars]{display:none!important}</style>";
    }
    if (entry === "part-story" && roles.logo) {
      html = html.replaceAll(" data-lg-story-photo-logo", " data-lg-story-photo-logo data-lg-preview-logo");
    }
    if ((roles.unit || roles.pickedUnit || roles.units) && isChoiceType(node.type) && node.internal_field && dyn.choice_units) {
      const units = dynOptionGroups().find(group => group.key === CHOICE_UNITS_KEY)?.project(dyn.choice_units, node) as ChoiceUnits | undefined;
      if (units && units.switch_look !== "hidden" && !html.includes("data-l2-choice-units")) {
        const names = unitLabels(units), active = startUnit(units);
        const links = units.switch_look === "text_links";
        const buttons = switchUnits(units).map(k =>
          '<button type="button" data-l2-unit="' + k + '" aria-pressed="' + (k === active) + '">' +
          escapeHtml(switchLabel(units, names, k, false)) + '</button>');
        const toggle = '<div data-l2-choice-units data-p01-unit-preview><span data-l2-units="' +
          (links ? "text_links" : "") + '" data-lg-preview-switch>' + buttons.join(links ? " · " : "") + '</span></div>';
        html = html.replace(/<[a-z][^<>]* data-component-type="[^"]+"[^<>]*>/, tag => toggle + tag);
        if (links) html += "<style>" + unitLinksCss + "</style>";
      }
    }
    if (entry === "part-tick-box" && record(dyn.tick_box)) html = tickBox(html, props, dyn);
    if (entry === "part-phone" && roles.country && record(dyn.phone_country) && record(dyn.phone_country.country)) {
      const countries = dyn.phone_country.country.countries_offered;
      if (dyn.phone_country.country.picker === "flag_and_code" && Array.isArray(countries)) {
        const options = countries.flatMap(c => record(c) && typeof c.iso === "string" ? ["<option>" + escapeHtml(c.iso) + "</option>"] : []);
        html = html.replace(/<input [^>]*type="tel"[^>]*>/, input =>
          '<span class="l1-phone-country"><select aria-label="Country">' + options.join("") + '</select>' + input + '</span>');
      }
    }
    if (entry === "part-date" && record(dyn.date_look) && (roles.option || roles.skip)) {
      const date = dyn.date_look;
      html = html.replace(/<input [^>]*type="date"[^>]*>/, input => datePreview(input, date));
    }
    if (entry === "part-beforeafter" && (roles.handle || roles.divider) && !html.includes("data-lg-compare-custom")) {
      html = html.replace(' data-component-type="ImageBlock"', '$& data-lg-compare-custom');
    }
    if (roles.rankValue && record(dyn.limit) && dyn.limit.ranked) {
      // Variable tokens in attributes are never a place to insert markup.
      html = html.replace(/>[^<>]+(?=<)/g, text =>
        text.replace(/\{\{v:([\w-]+)\}\}/g, (token, key) => '<span data-l1-sample-chip="' + key + '">' + token + '</span>'));
    }
    if (entry === "part-loading-steps" && roles.complete) {
      html = html.replaceAll('aria-valuenow="0"', 'aria-valuenow="100"')
        .replace(/(<span data-lg-step-status[^>]*>)[^<]*/g, (_, tag) => tag + "100%");
    }
    if (entry === "part-reviews" && roles.more && props.long_text === "more") {
      html = html.replace(/(<[^<>]+ data-lg-review-clamp[^>]*>[\s\S]*?<\/[^>]+>)/g,
        '$1<button type="button" data-lg-review-more>More</button>');
    }
    if (entry === "part-timer" && (roles.digit || roles.slot || roles.separator || roles.digits || roles.track || roles.fill)) {
      let digits = renderTimerDigits("plain","00:00");
      if (props.digits_change === "flip" || props.digits_change === "slide_down") {
        digits = digits.replace(/<span data-lg-timer-digit>\d<\/span>/g, '<span data-lg-timer-slot>$&</span>');
      }
      html = html.replace(/(data-lg-timer-face[^>]*) hidden>/, "$1>")
        .replace(/(<div data-lg-timer-digits[^>]*>)<\/div>/, "$1" + digits + "</div>");
    }
  }
  return html;
}

// These are screen-level controls, so there is no individual option group
// on the email, password or action to supply their extra preview markup.
export function screenPreview(html: string, screen: unknown, theme: unknown, popup: boolean, logo?: string | null, nodes: LeadgenComponentNode[] = []) {
  const settings = validStyles(screen, "section") ? screen : {};
  const account = settings["part-create-account"];
  if (account) {
    const reveal = new Set<string>();
    function visit(parts: LeadgenComponentNode[]) {
      for (const part of parts) {
        const dyn = part.props?.dyn;
        if (part.question_id && record(dyn) && record(dyn.hidden_typing) && dyn.hidden_typing.show_hide === true) {
          reveal.add(escapeHtml(part.question_id));
        }
        if (part.children) visit(part.children);
      }
    }
    if (account.reveal) visit(nodes);
    html = fieldPreview(html, account, reveal);
  }
  if (nodes.some(node => {
    const dyn = node.props?.dyn;
    return record(dyn) && record(dyn.tick_box) && dyn.tick_box.must_tick === true && node.props?.defaultValue !== true;
  })) {
    html = html.replace(/<button [^>]*data-lg-continue\b[^>]*>/g, tag =>
      tag.includes("data-lg-exact=") ? tag.replace("<button ", '<button aria-disabled="true" ') : tag);
  }
  if (html.includes("data-lg-preview-logo")) {
    const art = logo ? ' src="' + escapeHtml(logo) + '"' : "";
    html = html.replace(/<div [^>]*data-lg-preview-logo[^>]*>/g,
      tag => tag + '<img data-lg-story-logo' + art + ' alt="Site logo" style="position:absolute;top:0;justify-self:center;max-width:100%">');
  }
  const exit = settings["part-exit-offer"];
  if (!popup || !(exit || settings["part-popup"] || validStyles(theme, "theme") && theme["theme-popups"])) return html;
  if (exit?.decline) html = html.replace(/<button [^>]*data-lg-continue[ >]/, tag => tag.replace("<button ", "<button data-lg-dyn-close "));
  if (exit?.price) html = html.replace(/<button [^>]*data-lg-continue[ >]/, tag => '<span data-l9-exit-price><b>—</b></span>' + tag);
  return '<div class="lg-dyn-popup-host" style="position:relative;display:grid;justify-items:center;padding:1rem">' +
    '<div class="lg-dyn-popup-backdrop" style="position:absolute;inset:0;background:rgba(0,0,0,.35)"></div>' +
    '<section data-lg-section style="position:relative;width:100%;background:var(--lg-card)">' +
    '<button type="button" aria-label="Close" data-lg-dyn-popup-x style="position:absolute;inset-inline-end:0;z-index:1">×</button>' +
    html + '</section></div>';
}
