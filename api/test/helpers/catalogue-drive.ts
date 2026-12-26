import type { Data } from "./catalogue-edits";
import type { scenario } from "./catalogue-scenario";

// Runs in Chromium. Only collect effects a visitor could observe. Never
// compare DOM serializations, configuration, script tags or data attributes.
export async function drive(inputs: ReturnType<typeof scenario>[]) {
  const parent = globalThis as Data;
  async function visit(input: typeof inputs[number], returnDay = 0): Promise<Record<string, Data>> {
    const frame = parent.document.createElement("iframe");
    frame.width = "920";
    frame.height = "800";
    parent.document.body.append(frame);
    try {
      const w: Data = frame.contentWindow, doc = w.document;
      const path = input.path;
      const group = input.interaction;
      const addon = group === "part-addon-offer";
      const paypro = path.endsWith("paypro_wait");
      const exit = group === "part-exit-offer";
      const remember = path === "remember" || path === "remember.days";
      const frames = new Map<number, (now: number) => void>();
      const tasks = new Map<number, { due: number; repeat: number; run(): void }>();
      const returning = returnDay > 0;
      let now = returnDay * 86_400_000, seq = 0;
      const RealDate = w.Date;
      w.Date = class extends RealDate {
        constructor(...args: unknown[]) { super(...(args.length ? args : [1700000000000 + now])); }
        static now() { return 1700000000000 + now; }
      };
      w.Math.random = () => 0.23;
      if (!returning) w.localStorage.clear();
      w.console.warn = (...words: unknown[]) => { if (words.some(x => x instanceof w.Error)) errors.push(words.join(" ")); };
      w.sessionStorage.clear();
      Object.defineProperty(w.performance, "now", { value: () => now });
      w.requestAnimationFrame = (fn: (t: number) => void) => { frames.set(++seq, fn); return seq; };
      w.cancelAnimationFrame = (id: number) => frames.delete(id);
      const schedule = (loop: boolean) => (run: () => void, ms = 0) => {
        tasks.set(++seq, { due: now + ms, repeat: loop ? Math.max(1, ms) : 0, run });
        return seq;
      };
      w.setTimeout = schedule(false);
      w.setInterval = schedule(true);
      w.clearTimeout = w.clearInterval = (id: number) => tasks.delete(id);
      const errors: string[] = [];
      doc.open();
      w.addEventListener("error", (event: Data) => errors.push(event.message));
      const one = (selector: string): Data => doc.querySelector(selector);
      const all = (selector: string): Data[] => Array.from(doc.querySelectorAll(selector));
      const visible = (el: Data) => el.checkVisibility({ visibilityProperty: true }) && !el.closest("[hidden]");
      const choices = () => all("button[data-lg-choice]").filter(visible);
      const type = (el: Data, text: string) => {
        el.value = text;
        for (const event of ["input", "change"]) el.dispatchEvent(new w.Event(event, { bubbles: true }));
        el.dispatchEvent(new w.Event("blur", { bubbles: true }));
      };
      const traces: Record<string, Data> = {};
      const events: string[] = [];
      const requests: string[] = [];
      const reports: string[] = [];
      const connect = path.startsWith("plan.0.cells.") || path.startsWith("connectors.0.");
      if (connect) {
        w.gtag = (command: string, label: string, payload: Data) => requests.push(["tag", command, label, payload?.send_to].join("/"));
        w.axon = (command: string, id: string) => requests.push("axon/" + command + "/" + id);
        w.fbq = (command: string, id: string) => requests.push("fb/" + command + "/" + id);
      }
      const intersect: Array<() => void> = [];
      // Use the runtime's own threshold and watched parts. Trigger the
      // observation after scrolling the watched element into the viewport.
      if (path === "question_key") w.IntersectionObserver = class {
        constructor(private notify: (entries: Data[]) => void) {}
        observe(el: Data) {
          intersect.push(() => {
            el.scrollIntoView();
            if (visible(el)) this.notify([{ target: el, isIntersecting: true, intersectionRatio: 1 }]);
          });
        }
        disconnect() {}
        unobserve() {}
      };
      for (const event of ["popup_shown", "popup_closed", "quiz_finished", "quiz_end", "plan_picked", "price_list_applied"]) {
        w.addEventListener(event, (e: Data) => {
          events.push(event);
          if (e.detail?.popup_name) reports.push(e.detail.popup_name);
        });
      }
      const places: Array<() => void> = [];
      if (group === "part-address") {
        w.__LG_MAPS_KEY__ = "local";
        w.google = { maps: { places: { Autocomplete: class {
          addListener(name: string, listener: () => void) { if (name === "place_changed") places.push(listener); }
          getPlace() { return { address_components: ["street_number", "route", "locality"].map((type, i) =>
            ({ types: [type], long_name: ["10", "Example St", "Example City"][i] })) }; }
        } } } };
      }
      if (addon || path.endsWith("existing_fields") || path.endsWith("after_success")) {
        w.__LG_DYN_ACCOUNT__ = { userId: "member", accessToken: "local", email: "member@example.org", isReturning: true };
      }
      const pay = addon || paypro || /pay_look|after_payment|texts\.(pay|declined|processing|sign_in)|tap_action/.test(path);
      // No remote SDK or processor. Let the real checkout request its own
      // packs, mount a card/wallet and handle the processor response.
      let release: (() => void) | undefined;
      w.Stripe = () => ({
        elements: (options: Data) => ({
          // Intercept the appearance request at the same SDK boundary as
          // submit and confirm. Only record card theme, never buyer data.
          theme: options.appearance?.theme,
          create(kind: string) {
            if (kind === "payment") requests.push("card/" + (options.appearance?.theme ?? "default"));
            const handlers: Data = {};
            return {
              on(name: string, handler: unknown) { handlers[name] = handler; },
              mount(el: Data) {
                el.textContent = kind === "payment" ? "Card entry" : "Wallet entry";
                w.queueMicrotask(() => {
                  handlers.ready?.({ availablePaymentMethods: { applePay: true } });
                  handlers.change?.({ complete: true, value: { type: "card" } });
                });
              },
              destroy() {},
            };
          },
          submit: async () => ({}), update() {},
        }),
        createPaymentMethod: async () => ({ paymentMethod: { id: "local-method", card: {} } }),
        confirmPayment: async () => /declined|messages_show/.test(path)
          ? { error: { type: "card_error", code: "card_declined", decline_code: "generic_decline" } }
          : { paymentIntent: { id: "local", status: "succeeded" } },
      });
      w.fetch = async (url: string, init: Data) => {
        if (group && url.endsWith("/users/profile")) {
          const fields = Object.keys(JSON.parse(init.body)).sort();
          requests.push("profile/" + fields.join(","));
          return w.Response.json({ success: true });
        }
        if (group === "part-zip" && url.includes("zip-town")) { requests.push("town"); return { ok: true, json: async () => ({ city: "Sample City", state: "NY" }) }; }
        if (addon && url.endsWith("/stripe/one-tap")) {
          requests.push(url);
          if (path.endsWith("addon_owned")) return w.Response.json({ success: false, error: { code: "UPSELL_ALREADY_OWNED" } }, { status: 409 });
          return w.Response.json({ transactionId: "extra", status: "succeeded", amountCents: 900, currency: "usd" });
        }
        if (remember && String(url).includes("/lg/attempt")) return {
          ok: true, json: async () => ({ funnel_attempt_id: returning ? "attempt_next" : "attempt_first", signed_config_token: "example" }),
        };
        if (connect && /\/auth\/(register|forgot-password)/.test(url)) {
          requests.push(url);
          if (path.endsWith("wait_s")) return new Promise((_resolve, reject) =>
            init.signal.addEventListener("abort", () => { requests.push("timeout"); reject(new w.DOMException("aborted", "AbortError")); }));
          return w.Response.json({}, { status: path.endsWith("on_existing") ? 409 : 500 });
        }
        if (pay && url.startsWith("/lg/dyn/pay/")) {
          requests.push(url);
          const body = JSON.parse(init.body);
          if (url.endsWith("/prepare")) {
            const headers = { "X-Lg-Checkout-Pack": input.urls["l10-checkout"], "X-Lg-Form-Pack": input.urls["l10-form"] };
            if (paypro) return w.Response.json({ error: { code: "PAYPRO_PENDING" } }, { status: 409, headers });
            return w.Response.json({ provider: "stripe", mode: "test",
              ...(addon && { appApiBase: "https://catalogue.invalid", addonPackUrl: input.urls["l10-addons"] }),
              identity: body.mode === "one_tap" || path.endsWith("sign_in") ? "app_account" : "email",
              amountCents: body.mode === "one_tap" ? 900 : 500, currency: "usd", productKind: body.mode === "one_tap" ? "addon" : "subscription", productName: "Membership", appPlanId: "demo",
              publishableKey: "local", stripePackUrl: input.urls["l10-stripe"],
              wallets: { apple_pay: true, google_pay: false, ...(path.endsWith("payment_method_picked") && { layout: "choice" }) },
            }, { headers });
          }
          if (url.endsWith("/intent")) {
            if (path.endsWith("sign_in")) return w.Response.json({ error: { code: "ACCOUNT_MISSING" } }, { status: 401 });
            await new Promise<void>(resolve => { release = resolve; });
            return w.Response.json({ attemptId: body.attempt_id, subscriptionId: "local", finalize_token: "local", type: "payment",
              clientSecret: "local", amountCents: 500, currency: "usd", firstPurchase: "unknown" });
          }
          if (url.endsWith("/finalize")) return w.Response.json({
            status: "succeeded", transactionId: "local", amountCents: 500, currency: "usd", firstPurchase: "first",
          });
          throw Error("Unexpected local checkout request");
        }
        if (url === "/local-cars/2026-10-05/makes/448") {
          requests.push(url);
          return { ok: true, json: async () => ({ make_id: 448, years: Array.from({ length: 7 }, (_, i) => ({ year: 2026 - i, models: [] })) }) };
        }
        if (url === "/lg/dyn/events") {
          const event = JSON.parse(init.body);
          if (event.envelope.moment === "part_seen") reports.push(event.envelope.props.part_name);
          requests.push(event.envelope.moment + "/" + event.cells.join(","));
          return { ok: true, status: 204 };
        }
        if (url !== "/lg/dyn/l8/offer") return w.Response.json({}, { status: 404 });
        const source = JSON.parse(init.body).source;
        requests.push(source.offer ?? source.offer_id ?? source.auction);
        if (/texts.(load_error|no_offer)/.test(path)) {
          const missing = path.endsWith("no_offer");
          return { ok: false, status: missing ? 404 : 500, json: async () => ({ error: missing ? "no_offer" : "failure" }) };
        }
        const saving = /discount_line|save_line/.test(path);
        const answer = {
          offer: { id: source.offer ?? "demo", name: "Membership", mode: "test", provider: "stripe", wallets: {} },
          currency: { code: "USD", display: "USD", rate: 1, decimals: 2 },
          products: ["weekly", "monthly", "plan"].map((key, i) => ({ key, name: key, id: "plan" + i,
            regular_cents: 1300 + i * 400, first_cents: path.endsWith("only_on_discount") ? undefined : group ? 500 + 200 * i : 500, addon: addon && i === 2, kind: "subscription", interval: { unit: "week", count: 1 } })),
          price_lists: exit || path.endsWith("timed_list") ? ["sale", "intro", "timer_discount"].map((key, i) =>
            ({ key, kind: "extra", items: [{ product: "weekly", price_cents: 123 + 100 * i }] })) : path.endsWith("scratch.on_reveal") || path.includes("button_action.list")
            ? [{ key: "sale", kind: "extra", items: [{ product: "weekly", price_cents: 123 }] }] : saving
            // A sale of the offer's own: a saving that stands without waiting for the card company.
            ? [{ key: "sale", kind: "sale", name: "Sale", items: ["weekly", "monthly", "plan"].map(product => ({ product, price_cents: 500 })) }] : [], applied: saving ? { sale: "sale" } : {}, arm: "fixed", ticket: "local",
        };
        return { ok: true, status: 200, json: async () => answer };
      };
      doc.write('<!doctype html><style>:root{--lg-dyn-role-page_background:white;--lg-dyn-role-brand_primary:blue;--lg-dyn-role-brand_secondary:green;--lg-dyn-role-success:lime;--lg-dyn-role-error:red;--lg-dyn-role-button_primary_bg:purple;--lg-card:#ddd;--lg-dyn-role-text_primary:black;--lg-dyn-role-accent:purple;--lg-dyn-motion-ms:300ms;--lg-dyn-motion-ease:linear}</style><body>' +
        (input.full ? input.html : '<div id="lg-funnel-root" data-lg-preview="1">' +
        '<div class="lg-frame-header" data-frame-region="header"><header class="lg-header">Logo</header><div class="lg-frame-header-counter"></div></div>' +
        '<div data-frame-region="back"><button data-lg-back>Back</button></div><div data-frame-region="progress"><div data-lg-dyn-progress="dyn_sections"></div></div>' +
        input.html + '</div>') + '<script type="application/json" id="lg-config"></script>');
      if (group) {
        one("#lg-funnel-root").setAttribute("data-lg-preview", "1");
        if (path.endsWith("popup_part.close")) doc.documentElement.style.setProperty("--lg-dyn-popups-close-button", "none");
      }
      if (remember) one("#lg-funnel-root").removeAttribute("data-lg-preview");
      if (!returning && (path === "codes" || path === "ads")) w.history.replaceState({}, "", "/?promo=sample&utm_source=discovery");
      one("#lg-config").textContent = JSON.stringify(input.config);
      for (const key of input.names) {
        const script = doc.createElement("script");
        script.textContent = parent.scripts[key];
        doc.head.append(script);
        if (key === "engine") w.__LG_DYN__.loadPack = async (url: string) => {
          const name = Object.keys(input.urls).find(key => input.urls[key] === url);
          if ((!pay && !group) || !name) return;
          const pack = doc.createElement("script");
          pack.textContent = parent.scripts[name];
          doc.head.append(pack);
        };
      }
      doc.close();
      if (pay && one('input[type="email"]')) type(one('input[type="email"]'), "shopper@example.org");
      const tick = async (ms: number) => {
        if (pay || path.endsWith("after_success")) await new Promise(resolve => parent.setTimeout(resolve, 0));
        const to = now + ms;
        for (let count = 0; count < 2000; count++) {
          const first = [...tasks].filter(([, job]) => job.due <= to).sort((a, b) => a[1].due - b[1].due)[0];
          if (!first) break;
          const [id, task] = first;
          now = task.due;
          if (task.repeat) task.due += task.repeat; else tasks.delete(id);
          task.run();
          await Promise.resolve();
          if (count === 1999) throw Error("Unsettled clock");
        }
        now = to;
        for (const [id, fn] of [...frames]) if (frames.delete(id)) fn(now);
        for (let i = 0; i < 20; i++) await Promise.resolve();
      };
      await tick(0);
      if (pay) for (let i = 0; i < 5; i++) await tick(4);
      if (!w.__LG_ENGINE__) throw Error("Engine not ready " + errors);
      const snapshot = (step: string) => {
        const style = (el: Data) => w.getComputedStyle(el);
        const dialogs = all('[role="dialog"] > section').filter(visible);
        const current = w.__LG_ENGINE__.getState().section_index;
        const result: Data = {
          cardIcon: choices().map(el => {
            const glyph = el.querySelector(".lg-card-icon svg");
            return glyph && visible(glyph) ? glyph.querySelector("path")?.getAttribute("d") : null;
          }),
          choiceNames: choices().map(el => el.getAttribute("aria-label")),
          focusPayment: !!doc.activeElement?.closest("[data-l9-pay]"),
          reports: reports.slice(), screen: current, dialog: dialogs.map(el => el.innerText), text: doc.body.innerText,
          feedback: all("[data-lg-error-for],[data-l2-toast]").filter(visible).map(el => el.innerText),
          answer: JSON.stringify(w.__LG_ENGINE__.getAnswers()),
          inputs: all("input,button,select").filter(visible).map(el => [el.value, el.checked, el.disabled, el.getAttribute("aria-invalid"), el.getAttribute("aria-pressed")]),
          media: all("img").filter(visible).map(el => [el.src, el.alt]), requests: requests.slice(), events: events.slice(),
          animation: doc.getAnimations().filter((a: Data) => a.effect?.target && visible(a.effect.target)).map((a: Data) =>
            [a.animationName ?? "motion", a.effect.getTiming().duration, a.effect.getTiming().delay]),
          panel: dialogs.map(el => [el.offsetWidth, el.offsetHeight, style(el).backgroundColor, style(el).fontFamily, style(el.parentElement).alignItems]),
          address: w.location.search,
          links: all("a").filter(visible).map(el => [el.innerText, el.href]),
          ticks: all("[data-l2-valid-tick]").filter(visible).length,
          progress: all('[role="progressbar"]').filter(visible).map(el => [el.getAttribute("aria-valuenow"), el.getAttribute("aria-valuetext")]),
          confetti: all("[data-lg-confetti] i").filter(visible).length,
        };
        if (/fill|chart|bars|line\.|compare|limit|slider|count_up|^screens$|^counter|progress|scratch|popup_sheet|show_as|account|look\.|motion|timing/.test(path)) {
          result.visual = all("section *,[data-frame-region] *").filter(visible).map(el => {
            const s = style(el);
            return [s.width, s.height, s.color, s.backgroundColor, s.fill, s.stroke, s.strokeDashoffset, s.opacity, s.transform, s.position, s.textAlign, s.visibility, s.borderRadius];
          });
        }
        if (path.includes("compare.")) result.handle = all("[data-lg-compare-handle]").filter(visible)
          .map(el => [el.getAttribute("aria-valuenow"), style(el).backgroundColor]);
        if (path.endsWith("date_order")) result.dateOrder = all("select,input").filter(visible)
          .map(el => [el.placeholder, el.getAttribute("aria-label")]);
        if (/bar_ends|bar_end_colour/.test(path)) result.bars = all("[data-lg-step-track]").filter(visible)
          .map(el => [style(el).borderRadius, style(el.firstElementChild).backgroundImage, el.firstElementChild.getBoundingClientRect().width]);
        if (path.includes("slider_look")) {
          result.bubble = all(".lg-range-value").filter(visible).map(el => {
            const box = el.getBoundingClientRect();
            const knob = one(".lg-range-handle").getBoundingClientRect();
            return [Math.round(box.x + box.width / 2), Math.round(knob.x + knob.width / 2)];
          });
          result.slider = all(".lg-range-track").filter(visible).map(el => [style(el).height, el.getBoundingClientRect().height]);
        }
        if (input.full) {
          result.logo = all(".lg-header-inner").filter(visible).map(el => style(el).justifyContent);
          result.counter = all(".lg-frame-header-counter").filter(visible)
            .map(el => [el.innerText, el.getBoundingClientRect().left]);
        }
        if (path.endsWith("reveal_at_percent")) result.covers = all("[data-lg-scratch-cover]").filter(el => visible(el) && style(el).pointerEvents !== "none").length;
        if (path.startsWith("screens")) {
          result.backVisible = all("[data-lg-back]").filter(visible).length;
          result.pageBackground = [doc.body, one("#lg-funnel-root"), one("[data-lg-section]:not([hidden])")].filter(Boolean).map(el => style(el).backgroundColor);
        }
        if (path.includes("over_picture")) {
          result.overlay = all("[data-lg-picture-content] > *").filter(visible).map(el => [style(el).alignSelf, style(el).backgroundColor]);
        }
        result.colours = all("[data-lg-var]").filter(visible).map(el => style(el).color);
        if (path.includes("scratch.cover")) {
          result.cover = all("[data-lg-scratch-cover]").filter(visible).map(el => {
            const pixels = el.getContext("2d").getImageData(0, 0, el.width, el.height).data;
            const counts = new Map<number, number>();
            for (const pixel of new Uint32Array(pixels.buffer)) counts.set(pixel, 1 + (counts.get(pixel) ?? 0));
            return [...counts].sort((a, b) => b[1] - a[1]).slice(0, 3);
          });
        }
        if (pay) result.payment = all(".lg-dyn-pay-form,.lg-dyn-pay-submit,.lg-dyn-pay-express,.lg-dyn-pay-card,[role=alert]").filter(visible)
          .map(el => [el.className, el.offsetTop, el.offsetHeight, style(el).opacity, style(el).fontSize, style(el).backgroundColor]);
        if (group) {
          result.preloads = all('link[rel="preload"][as="script"]').map(el => el.href);
          result.geometry = all('[data-lg-inpage-fill],[data-lg-rating-fill],[data-lg-step-track]>*,[data-account-block],[data-question-id="beside"]').filter(visible)
            .map(el => [el.getBoundingClientRect().x, el.getBoundingClientRect().y, el.getBoundingClientRect().width]);
          result.pinned = all('[data-lg-dyn="Timer"],[data-component-type="Timer"]').map(el => style(el).position);
          result.paths = all("svg path").filter(visible).map(el => Math.round(el.getTotalLength()));
          result.tags = all("[data-lg-dyn-line-point-bubble] rect").filter(visible).map(el => style(el).fill);
          result.panelColour = all("figure").filter(visible).map(el => style(el).backgroundColor);
          result.scratch = all("[data-lg-scratch-cover]").map(el => el.getAttribute("aria-label"));
          result.current = all('[aria-current=step]').filter(visible).map(el => el.innerText);
          result.zoom = all("[data-lg-story-slide] img").filter(visible).map(el => style(el).animationName);
          result.svg = all("svg text").filter(visible).map(el => el.textContent);
          result.totals = all("[data-l9-total]").filter(visible).map(el => el.innerText);
        }
        traces[step] = result;
      };
      const answer = (name: string, text: string) => {
        const el = one('input[data-lg-field="' + name + '"], [data-lg-field="' + name + '"] input, [data-question-id="' + name + '"] input');
        if (el) type(el, text);
      };
      const proceed = () => all("[data-lg-continue]").filter(visible)[0]?.click();
      const close = () => doc.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      const open = (section: string) => w.__LG_DYN__.actions.open_popup({ section });
      const leave = () => doc.dispatchEvent(new w.MouseEvent("mouseleave", { clientY: -1, bubbles: true }));
      if (path === "screens-back") {
        proceed();
        await tick(500);
      }
      snapshot("enter");
      if (errors.length) throw Error(errors.join(", "));
      if (returning) return traces;
      if (path === "ads") {
        frame.remove();
        traces.retained = (await visit(input, 89)).enter!;
        traces.expired = (await visit(input, 91)).enter!;
        return traces;
      }
      if (remember) {
        answer("motivation", "community");
        await tick(500);
        proceed();
        await tick(600);
        snapshot("advance");
        w.dispatchEvent(new w.Event("pagehide"));
        if (errors.length) throw Error(errors.join(", "));
        frame.remove();
        const next = await visit(input, 5);
        traces.returning = next.enter!;
        return traces;
      }
      if (group && path.endsWith("after_success")) {
        for (const box of all('input[type="password"]')) type(box, "demo-example");
        type(one('input[type=email]'), "member@example.org");
        choices()[0]?.click();
        one('[role=checkbox],input[type=checkbox]')?.click();
        await tick(20);
        proceed();
        await tick(500);
        await tick(100);
        snapshot("created");
      }
      if (group && path.endsWith("pause_for_popup")) {
        open(input.popupId);
        await tick(500);
        snapshot("paused");
        close();
        await tick(500);
        snapshot("resumed");
      }
      if (group && path.endsWith("load_on_open")) {
        proceed();
        await tick(500);
        snapshot("checkout");
      }
      if (group === "part-address") for (const fill of places) fill();
      if (group === "part-zip") type(one("input"), "10001");
      if (group === "part-story") {
        const slide = one("[data-lg-story-slide][data-lg-slide-active]");
        for (const event of ["pointerdown","pointerup"]) slide?.dispatchEvent(new w.PointerEvent(event,
          { pointerType: "touch", pointerId: 1, isPrimary: true, button: 0, bubbles: true }));
      }
      if (group === "part-name") for (const [index, box] of all("input").entries()) type(box, index ? "River" : "Sky");
      if (group === "part-question-group" || group === "part-car" || group === "part-yes-no") choices()[0]?.click();
      if (path.includes("scratch") && group !== "part-scratch") {
        const cover = one("[data-lg-scratch-cover]");
        if (cover && path.endsWith("reveal_at_percent")) {
          const bounds = cover.getBoundingClientRect();
          cover.setPointerCapture = () => {};
          for (let i = 0; i <= 50; i++) {
            cover.dispatchEvent(new w.PointerEvent(i === 0 ? "pointerdown" : "pointermove", {
              clientX: bounds.left + i * bounds.width / 50, clientY: bounds.top + bounds.height / 2, bubbles: true, pointerId: 1,
            }));
          }
          await tick(500);
          snapshot("scratched");
        }
        if (cover) cover.dispatchEvent(new w.KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
        await tick(40);
        snapshot("reveal");
      }
      if (pay) {
        if (path.endsWith("tap_action")) all("[data-l9-plan]").filter(visible)[1]?.click();
        else one(".lg-dyn-pay-submit")?.click();
        for (let i = 0; i < 4; i++) await tick(5);
        snapshot("pay");
        release?.();
        for (let i = 0; i < 8; i++) await tick(100);
        snapshot("payment result");
        if (addon) {
          one(path.endsWith("after_skip") || path.endsWith("final_value_base") ? "[data-l9-skip]" : "[data-l9-add]")?.click();
          for (let i = 0; i < 10; i++) await tick(100);
          snapshot("decision");
        }
      } else if (path === "question_key") {
        intersect.forEach(fn => fn());
        await tick(100);
        snapshot("scroll");
      } else if (connect && input.moment) {
        const props = { transaction_id: "demo", first_purchase: "repeat", kind: "addon", part: "part_other", popup: "other" };
        if (input.moment === "email_given") type(one('input[type="email"]'), "member@example.org");
        w.__LG_DYN_READY__ ??= {};
        w.__LG_DYN_READY__["ready:already_customer"] = true;
        requests.length = 0;
        w.__LG_DYN__.emit(input.moment, props);
        await tick(100);
        snapshot("excluded");
        if (input.moment === "email_given") {
          if (path.endsWith("wait_s")) {
            await tick(16000);
            snapshot("waiting");
            await tick(3000);
            snapshot("timeout");
          }
          proceed();
          await tick(400);
          w.dispatchEvent(new w.CustomEvent("payment_failed", { detail: { reason: "account_missing" } }));
          await tick(100);
          snapshot("signup");
        }
        w.__LG_DYN_READY__["ready:already_customer"] = false;
        w.__LG_DYN__.emit(input.moment, { transaction_id: "demo2", first_purchase: "first", kind: "plan", part: "part_1", popup: input.popupId });
        await tick(100);
        snapshot("included");
      } else if (group && path.endsWith("never_right_after")) {
        leave();
        await tick(100);
        snapshot("first");
        close();
        await tick(600);
        leave();
        await tick(100);
        snapshot("second");
      } else if (input.popupRule) {
        if (path.endsWith("if_another_open")) open(input.target);
        if (path.endsWith("show_when")) leave();
        await tick(50);
        snapshot("before answer");
        answer("motivation", "community");
        await tick(500);
        snapshot("after answer");
        leave();
        await tick(50);
        snapshot("pointer exit");
        if (!path.endsWith(".once")) w.dispatchEvent(new w.PopStateEvent("popstate"));
        await tick(550);
        snapshot("back");
        await tick(5750);
        snapshot("before timeout");
        await tick(1300);
        snapshot("timeout");
        w.__LG_DYN__.actions.close_popup({ converted: true });
        await tick(600);
        answer("motivation", "repeat");
        await tick(100);
        snapshot("repeat");
      } else if (input.popupSection || exit) {
        open(input.popupId);
        await tick(40);
        snapshot("open");
        if (group && path.endsWith("popup_part.close")) one("[data-lg-dyn-popup-x]")?.click();
        else one(exit ? '[role="dialog"] button[data-question-id="claim"],[role="dialog"] button[data-question-id="advance"]' : '[role="dialog"] button[data-lg-continue]')?.click();
        await tick(20);
        snapshot("claim");
        if (exit) { await tick(310); snapshot("count"); }
        close();
        await tick(40);
        snapshot("closing");
        await tick(600);
        snapshot("closed");
      } else if (/requiredWhen|conditional|if_not_answered|wrong$|error_text|must_tick|pattern|hidden_typing|blocked_domains/.test(path)) {
        answer("age", "21");
        if (path.includes("error_text")) {
          if (choices().length) choices()[0]?.click();
          const el = all("input").filter(visible)[0];
          if (el) type(el, el.type === "date" ? "2000-01-01" : "2");
          for (const name of all("[data-component-type=NameFieldsGroup] input")) type(name, "123");
        }
        if (/pattern|hidden_typing|blocked_domains/.test(path)) {
          answer("first", "different");
          if (path === "props.pattern_preset") {
            for (const name of all("[data-component-type=NameFieldsGroup] input")) type(name, "123");
          }
          if (path.endsWith("hidden_typing.min_length")) {
            type(one('input[type="password"]'), "ninechars");
            choices()[0]?.click();
          }
          if (path === "props.dyn.hidden_typing") for (const [i, el] of all("input").entries()) type(el, i ? "42" : "different");
          answer("field_conformance", path.includes("blocked") ? "user@example.org" : "42");
        }
        await tick(100);
        snapshot("condition");
        proceed();
        await tick(20);
        snapshot("submit");
      } else {
        if (path === "props.vehicle_year_cards") choices()[0]!.click();
        if (path.includes("compare.handle_hint")) {
          one("[data-lg-compare-handle]").dispatchEvent(new w.KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
        }
        if (path.endsWith("choice_units.follow")) all("button").find(button => button.innerText === "miles")?.click();
        if (path.includes("slider_look")) {
          const slider = one('input[type="range"]');
          if (slider) {
            slider.dispatchEvent(new w.PointerEvent("pointerdown", { bubbles: true, pointerId: 1, buttons: 1, button: 0 }));
            slider.value = "3500";
            slider.dispatchEvent(new w.Event("input", { bubbles: true }));
            snapshot("drag");
            slider.dispatchEvent(new w.PointerEvent("pointerup", { bubbles: true, pointerId: 1 }));
          }
        }
        if (/plan_cards_look|total_changes/.test(path)) all("[data-l9-plan]").filter(visible)[1]?.click();
        if (path.startsWith("continue_timing")) choices()[0]?.click();
        if (group && path.endsWith("redraw")) {
          answer("age", "70");
          await tick(1100);
          snapshot("first");
        }
        if (/tap_order|bar_answer|bars.sort/.test(path)) {
          choices()[1]?.click();
          choices()[0]?.click();
        }
        if (!path.endsWith("live_line_under.shows")) answer("age", "24");
        answer("weight_kg", "72");
        answer("pace", "fast");
        answer("motivation", "community");
        if (path.endsWith("pause_while_touched")) {
          for (const el of all("[data-lg-section]:not([hidden]) *").filter(visible)) {
            el.dispatchEvent(new w.PointerEvent("pointerdown", { pointerType: "touch", pointerId: 1 }));
          }
        }
        if (path.includes("show_as")) {
          for (const button of all("[data-lg-fold-toggle]")) button.click();
        }
        if (path.includes("after_answer") || path.includes("motion.valid") || path.includes("live_line") ||
          path.includes("only_this") || path.includes("value_calc") || path.startsWith("choices.0.") || path === "answer_type") {
          const buttons = choices();
          if (buttons.length) {
            if (path.includes("only_this")) buttons[1]?.click();
            buttons[path.endsWith("popup_for") ? 1 : 0]?.click();
            if (path.includes("after_answer") && one("[data-component-type=QuestionGrid]")) buttons[2]?.click();
          }
          for (const el of all("select,input,textarea").filter(visible)) {
            if (path.endsWith("live_line_under.shows") && el.closest('[data-lg-field="age"]')) continue;
            const text = path.includes("live_line") && el.type !== "date" ? "25" : el.type === "date" ? "2000-01-02" : el.type === "email" ? "user@example.org" :
              el.type === "tel" ? "2125550123" : el.type === "select-one" ? el.options[path.endsWith("popup_for") ? 2 : 1]?.value :
              /zip/i.test(el.outerHTML) ? "10001" : /number|range/.test(el.type) ? "25" : "Sample";
            if (text !== undefined) type(el, text);
          }
        }
        await tick(10);
        snapshot("answer");
        if (path.endsWith("live_line_under.shows")) answer("age", "24");
        await tick(320);
        snapshot("early");
        await tick(600);
        snapshot("middle");
        await tick(880);
        snapshot("late");
        await tick(2400);
        snapshot("finish");
        if (group && path === "continue_timing") { await tick(1700); snapshot("last"); }
        if (path.includes("show_as")) { await tick(3500); snapshot("auto"); }
        if (path.endsWith("at_zero")) { await tick(65000); snapshot("expired"); }
        if (path === "screens-back") {
          one("[data-lg-back]").click();
          await tick(100);
          snapshot("back");
        }
        if (path === "screens") {
          w.dispatchEvent(new w.PopStateEvent("popstate"));
          await tick(20);
          snapshot("back");
        }
        if (path.includes("after_answer") || path.includes("timing") || path.includes("screens") || path.includes("show_as")) {
          proceed();
          await tick(500);
          snapshot("continue");
        }
      }
      if (errors.length) throw Error(errors.join(", "));
      return traces;
    } finally { frame.remove(); }
  }
  const control = await visit(inputs[0]!);
  const edited = await visit(inputs[1]!);
  const changes: string[] = [];
  for (const [step, state] of Object.entries(control!)) {
    for (const field of Object.keys(state)) {
      if (JSON.stringify(state[field]) !== JSON.stringify(edited![step]![field])) changes.push(step + "/" + field);
    }
  }
  return { changes, control, edited };
}
