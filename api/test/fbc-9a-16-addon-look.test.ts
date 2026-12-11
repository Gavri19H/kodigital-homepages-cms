import { runInNewContext } from "node:vm";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { PaymentHost } from "../src/public/leadgen/dynamic/client/hooks";
import { KEYS_9A } from "../src/public/leadgen/dynamic/keys/9a";
import type { OfferAnswer, OfferProduct } from "../src/public/leadgen/dynamic/l9/client/price";
import { projectCheckout, validateCheckout } from "../src/public/leadgen/dynamic/l9/model";
import { LG_DYN_PACKS } from "../src/public/leadgen/dynamic/packs.generated";
import { MiniNode, miniDocument } from "./helpers/mini-dom";

const source = { offer: "lgpo_01ARZ3NDEKTSV4RRFFQ69G5FAV" };
function checkout(products: string[], look?: unknown) {
  return { type: "Checkout", question_id: "addon", props: {
    mode: "one_tap", source, products, ...(look !== undefined && { addon_look: look }),
  } };
}

describe("Steps on top in a stored Checkout", () => {
  it.each(["hidden", "shown"])("projects the registered K9a-29 value %s", steps => {
    const key = KEYS_9A.find(entry => entry.id === "K9a-29")!;
    const node = checkout(["journal"], { steps_shown: steps });
    expect(key).toMatchObject({ record: "part-type:Checkout", path: "props.addon_look.steps_shown", type: "enum: hidden / shown" });
    expect(validateCheckout(node)).toEqual([]);
    expect(projectCheckout(node)).toHaveProperty(key.path, steps);
  });

  it("keeps the original projection bytes and the stored record when the group is absent", () => {
    for (const mode of ["buy", "one_tap"]) {
      const node = checkout(["journal", "audio"]);
      node.props.mode = mode;
      const stored = JSON.stringify(node);
      expect(validateCheckout(node)).toEqual([]);
      expect(JSON.stringify(projectCheckout(node))).toBe(JSON.stringify({ props: {
        mode, show: { plans: true, summary: true, payment: true, guarantee: true },
        plans_look: "theme", price_shown: "per_day", source, products: ["journal", "audio"],
      } }));
      expect(JSON.stringify(node)).toBe(stored);
    }
  });

  it("reports malformed groups and missing or invalid choices without projecting a default", () => {
    for (const look of [null, [], "shown", false]) {
      const node = checkout(["journal"], look);
      expect(validateCheckout(node)).toMatchObject([{ path: "props.addon_look", message: expect.stringMatching(/steps/i) }]);
      expect(projectCheckout(node).props).not.toHaveProperty("addon_look");
    }
    for (const look of [{ steps_shown: null }, { steps_shown: true }, { steps_shown: "Shown" }]) {
      const node = checkout(["journal"], look);
      expect(validateCheckout(node)).toMatchObject([{ path: "props.addon_look.steps_shown", message: expect.stringMatching(/Hidden or Shown/) }]);
      expect(projectCheckout(node).props).not.toHaveProperty("addon_look");
    }
    // Slice P13: every add-on setting is optional; an empty group (the last setting cleared) is accepted and projects
    // no add-on look (today's drawing).
    const empty = checkout(["journal"], {});
    expect(validateCheckout(empty)).toEqual([]);
    expect(projectCheckout(empty).props.addon_look ?? {}).toEqual({});
  });

  it("reports unknown fields and publishes only the valid stored choice", () => {
    const node = checkout(["journal"], { steps_shown: "hidden", pick_mode: "single" });
    expect(validateCheckout(node)).toMatchObject([{ path: "props.addon_look.pick_mode", message: expect.stringMatching(/unrecognized/) }]);
    expect(projectCheckout(node).props.addon_look).toEqual({ steps_shown: "hidden" });
  });
});

function product(key: string, name: string, addon: boolean): OfferProduct {
  return { id: "product-" + key, key, name, addon, kind: "one_time", interval: { unit: "once", count: 1 }, regular_cents: 1200 };
}

const answer: OfferAnswer = {
  offer: { id: source.offer, name: "Guides", provider: "stripe", mode: "test", wallets: { apple_pay: false, google_pay: false } },
  products: [product("membership", "Membership", false), product("audio", "Audio guide", true),
    product("journal", "Journal", true), product("video", "Video guide", true)],
  currency: { code: "USD", display: "USD", decimals: 2, rate: 1 }, price_lists: [], applied: {}, arm: "fixed", ticket: "fixture",
};

class CheckoutElement extends MiniNode {
  readonly dataset = new Proxy<Record<string, string>>({}, {
    set: (values, key: string, value: string) => {
      values[key] = value;
      this.setAttribute("data-" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), value);
      return true;
    },
  });
  onclick?: () => void;
  get isConnected() { return this.closest("body") !== null; }
}

// Boot the real Checkout and one-tap packs with the server's projection and an in-process offer.
async function visit(products: string[], steps?: "hidden" | "shown", pack: "source" | "shipped" = "source") {
  vi.resetModules();
  const document = miniDocument("<html><head></head><body></body></html>");
  document.createElement = tag => new CheckoutElement(tag);
  const section = new CheckoutElement("section");
  section.dataset.lgSection = "";
  section.dataset.lgIndex = "0";
  document.body!.appendChild(section);
  const host = new CheckoutElement("div");
  host.dataset.lgDyn = "Checkout";
  host.dataset.lgDynId = "addon";
  section.appendChild(host);
  const mount = vi.fn<PaymentHost["mount"]>();
  type Runtime = { c(name: "boot", api: unknown): void; emit: () => void; payment?: PaymentHost };
  const page = Object.assign(new EventTarget(), { __LG_DYN__: undefined as Runtime | undefined });
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", document);
  vi.stubGlobal("CSS", { escape: (id: string) => id });
  vi.stubGlobal("location", new URL("https://example.test/lg/addon"));
  vi.stubGlobal("getComputedStyle", () => ({ getPropertyValue: () => "" }));
  vi.stubGlobal("fetch", async (url: string) => {
    if (url !== "/lg/dyn/l8/offer") throw new Error("Unexpected request " + url);
    return Response.json(answer);
  });

  const client = "../src/public/leadgen/dynamic/l9/client/";
  await vi.importActual("../src/public/leadgen/dynamic/client/registry");
  await vi.importActual(client + "pack-payment");
  await vi.importActual(client + "pack");
  if (pack === "shipped") runInNewContext(LG_DYN_PACKS["l9-onetap"]!.js, { window: page, document });
  else await vi.importActual(client + "pack-onetap");
  const node = checkout(products, steps && { steps_shown: steps });
  const component = { ...node, ...projectCheckout(node), dyn_id: host.dataset.lgDynId };
  const runtime = page.__LG_DYN__!;
  runtime.emit = vi.fn();
  runtime.payment = { mount };
  runtime.c("boot", {
    config: { quote_id: "addon-quote", variant_label: "A", sections: [{ components: [component] }] },
    sectionEl: () => section, current: () => 0, next: vi.fn(),
  });
  const { loadOffer } = await vi.importActual<{ loadOffer(input: typeof source): Promise<OfferAnswer> }>(client + "offer");
  await loadOffer(source);
  return { host, mount };
}

afterEach(() => vi.unstubAllGlobals());

describe("the visitor's add-on part", () => {
  it.each([["journal"], ["journal", "audio"]].map(products => ({ products })))(
    "keeps the shipped host bytes with steps absent or hidden for $products", async ({ products }) => {
      const shipped = (await visit(products, undefined, "shipped")).host;
      expect(shipped.querySelectorAll("[data-l9-plan]")).toHaveLength(products.length);
      for (const setting of [undefined, "hidden"] as const) {
        const { host } = await visit(products, setting);
        expect(host.querySelector("ol")).toBeNull();
        expect(host.innerHTML).toBe(shipped.innerHTML);
      }
    },
  );

  it("draws the walk's three labelled, numbered steps above the offer using the theme", async () => {
    const { host } = await visit(["journal"], "shown");
    const row = host.firstChild!;
    expect(row.tagName).toBe("OL");
    expect(row.hasAttribute("data-l9-steps")).toBe(true);
    const steps = row.querySelectorAll("li");
    expect(steps.map(step => step.firstChild?.textContent)).toEqual(["Create account", "Add offer", "Get the app"]);
    expect(steps.map(step => step.getAttribute("aria-current"))).toEqual([null, "step", null]);
    const markers = steps.map(step => step.querySelector("b")!);
    expect(markers.map(marker => marker.textContent)).toEqual(["1", "2", "3"]);
    const brand = "var(--lg-role-brand_primary,var(--lg-dyn-role-brand_primary))";
    const track = "var(--lg-role-border,var(--lg-dyn-role-border))";
    expect(markers.map(marker => marker.style.backgroundColor)).toEqual([brand, brand, track]);
    expect(markers[0]!.style.width).toBe("var(--lg-space-lg)");
    expect(row.querySelectorAll('span[aria-hidden="true"]').map(line => line.style.backgroundColor)).toEqual([brand, track]);
    host.removeChild(row);
    expect(host.innerHTML).toBe((await visit(["journal"])).host.innerHTML);
  });

  it("offers the sole stored add-on immediately, without a pick", async () => {
    const { host, mount } = await visit(["journal"]);
    const choices = host.querySelectorAll("[data-l9-plan]");
    expect(choices.map(choice => choice.getAttribute("data-l9-plan"))).toEqual(["journal"]);
    expect(choices[0]!.getAttribute("aria-checked")).toBe("true");
    (host.querySelector("[data-l9-add]") as CheckoutElement).onclick!();
    expect(mount).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ planId: "product-journal" }), expect.anything());
  });

  it("offers several add-ons in stored order and uses the visitor's new selection", async () => {
    const { host, mount } = await visit(["journal", "audio"], "shown");
    const choices = host.querySelectorAll("[data-l9-plan]");
    expect(choices.map(choice => choice.querySelector("[data-l9-name]")?.textContent)).toEqual(["Journal", "Audio guide"]);
    expect(choices.map(choice => choice.getAttribute("aria-checked"))).toEqual(["true", "false"]);
    (choices[1] as CheckoutElement).onclick!();
    expect(host.querySelector('[aria-checked="true"]')?.getAttribute("data-l9-plan")).toBe("audio");
    expect(host.querySelectorAll("[data-l9-steps]")).toEqual([host.firstChild]);
    (host.querySelector("[data-l9-add]") as CheckoutElement).onclick!();
    expect(mount).toHaveBeenCalledExactlyOnceWith(expect.anything(), expect.objectContaining({ planId: "product-audio" }), expect.anything());
  });
});
