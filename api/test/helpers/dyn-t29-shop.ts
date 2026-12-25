/**
 * T29: a dynamic funnel with a checkout, its real editor page, its real visitor pages, and three stand-in companies
 * (card company, PayPro, app account) that write down every request. No real address is ever called: an unknown one is
 * blocked, noted in `unknown`, and turns the test red. This part is the contract between the cases and the set-up.
 */

export type Company = "card" | "paypro" | "app";

/** One request a stand-in received. `fields` holds query, form and JSON body flattened, e.g. ["line_items[0][price]", "price_x"]. */
export interface Told {
  company: Company;
  method: string;
  path: string;
  fields: [string, string][];
}

/** A charge the card company really took (or refused). */
export interface Charge {
  cents: number;
  currency: string;
  outcome: "paid" | "declined";
}

export interface SaveAnswer {
  saved: boolean;
  /** Text the editor shows after Save, whole page. */
  page: string;
  /** Text standing inside the block of the plan or field the refusal belongs to. */
  at: string;
}

/** The offer in the real editor page; `plan` is the plan's name as the editor shows it. */
export interface OfferEditor {
  type(plan: string, field: "App plan ID" | "Intro price id (Stripe)", value: string): Promise<void>;
  read(plan: string, field: "App plan ID" | "Intro price id (Stripe)"): Promise<string>;
  planSource(value: "This offer" | "App account"): Promise<void>;
  /** Adds an extra offer: 'Add-on' on, every 4 weeks, 'Add-on route' None. */
  addExtra(name: string, cents: number, appPlanId: string): Promise<void>;
  plans(): Promise<string[]>;
  save(blockOf: string): Promise<SaveAnswer>;
  reload(): Promise<void>;
  close(): Promise<void>;
}

/** The funnel in the real editor page, for the Price country an answer sets. */
export interface FunnelEditor {
  priceCountry(answer: string): Promise<string>;
  typePriceCountry(answer: string, value: string): Promise<void>;
  save(answer: string): Promise<SaveAnswer>;
  reload(): Promise<void>;
  close(): Promise<void>;
}

export interface Visitor {
  /** Picks an answer of the question on screen and waits for the next screen. */
  pick(answer: string): Promise<void>;
  /** Fills in the email screen and waits until the checkout can be used. */
  email(): Promise<void>;
  atCheckout(): Promise<void>;
  reload(): Promise<void>;
  backToFirst(): Promise<void>;
  card(kind: "good" | "declined"): Promise<void>;
  /** The pay button's text as it stands there. */
  payText(): Promise<string>;
  planText(): Promise<string>;
  totalText(): Promise<string>;
  /** The text directly at the pay button (nothing else between), with its distance in pixels. */
  atButton(text: string): Promise<{ visible: boolean; distance: number }>;
  pay(text: string): Promise<void>;
  /** Two real presses on the same spot; the time between them in ms. */
  payTwice(text: string): Promise<number>;
  /** While the company has not answered: is there anything a visitor can press to pay? */
  payable(): Promise<boolean>;
  thankYou(): Promise<void>;
  /** Waits for PayPro's page and gives its address. */
  atPayPro(): Promise<URL>;
  /** Waits for this button and presses it. */
  press(text: string): Promise<void>;
  /** Waits until the page shows a message to the visitor, gives the whole visible text. */
  message(): Promise<string>;
  visible(text: string): Promise<boolean>;
  /** Waits until the screen after the extra offer is there. */
  afterExtra(): Promise<void>;
  picture(name: string): Promise<void>;
  close(): Promise<void>;
}

export interface Shop {
  told: Told[];
  unknown: string[];
  charges(): Charge[];
  /** PayPro orders: how often a visitor was sent to PayPro's order page. */
  payproOrders(): Told[];
  /** Purchases our own server recorded as paid. */
  purchases(): Promise<number>;
  /** Times the app account was asked to sell the extra offer. */
  extraAsked(): Told[];
  /** Resolves when the card company holds a request it has not answered yet. */
  companyBusy(company: Company): Promise<void>;
  /** The app account's next answers for the extra offer. */
  extraAnswers(status: number, body: unknown): void;
  /** What the store holds, byte for byte, read through the real route. */
  storedOffer(offer: "stripe" | "paypro"): Promise<string>;
  storedFunnel(): Promise<string>;
  offerEditor(offer: "stripe" | "paypro"): Promise<OfferEditor>;
  funnelEditor(): Promise<FunnelEditor>;
  /** `signedIn`: a buyer known to the app account who has paid plan A by card and stands at the extra offer. */
  visitor(offer: "stripe" | "paypro", options?: { signedIn?: boolean }): Promise<Visitor>;
  /** Forgets what was written down so far. */
  fresh(): void;
  close(): Promise<void>;
}

export interface ShopOptions {
  payText?: string;
  /** Milliseconds every company takes to answer a payment. */
  slow?: number;
  /** Buyer identity App account, plan A and the extra offer with App plan IDs, screen with the extra offer. */
  appAccount?: boolean;
  /** Screen 1 asks 'Where do you live?', one rate row GB / GBP / 0.80. */
  priceCountry?: boolean;
}

export async function openShop(_options: ShopOptions = {}): Promise<Shop> {
  throw new Error("The set-up is not written yet.");
}

/** Names and values of plan and price IDs that were sent empty. */
export function emptyIds(told: Told[]): string[] {
  return told.flatMap((request) =>
    request.fields
      .filter(([key, value]) => /plan|price/i.test(key) && !/cents|amount|currency|label|name|text/i.test(key) && value.trim() === "")
      .map(([key]) => `${request.company} ${request.method} ${request.path}: ${key} is empty`),
  );
}
