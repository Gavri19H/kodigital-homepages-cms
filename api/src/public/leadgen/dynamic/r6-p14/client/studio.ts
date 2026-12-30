import type { registrationParts, AccountPart } from "../form";
import type { validateAccountSettings } from "../settings";
import type { drawAccount } from "./presentation";

type Section = { public_id: string; continue_mode?: string; content: { components: AccountPart[] }; dyn?: Record<string, any> };
type Studio = { state(): Section; draftSection(): Omit<Section, "public_id">; select(id: string | null): void; afterModelChange(): void;
  on(event: "before-save", fn: (save: { cancel(message: string): void }) => void): void;
  on(event: string, fn: () => void): void };
type Context = { controlId: string; config: { field: string }; quoteId: number | null };
type Widget = { populate(record: any, slot: HTMLElement, ctx: Context): void;
  collect?(record: any, slot: HTMLElement, ctx: Context): void };
type Inspector = { studio?: Studio; widget(id: string, widget: Widget): void; onInput(id: string): void;
  positionOf(move: unknown, step: number): { x: number; y: number };
  positionText(move: { x: number; y: number }, phones: boolean): string;
  refreshChanges?(): void;
  accountMembers?(): AccountPart[];
  accountBoxes?(doc: Document): HTMLElement[];
  accountHeight?(value: unknown, except?: string): boolean;
  openView(entry: string, record: object, target: object): void; on(event: string, fn: () => void): void };

export function installForm(inspector: Inspector, resolve: typeof registrationParts) {
  // A page whose Studio object has no state() (a script-only host) reads no parts; never a thrown error.
  function studioState(host: { studio?: { state?: () => Section } }): Section | undefined {
    return host.studio && typeof host.studio.state === "function" ? host.studio.state() : undefined;
  }
  function studioComponents(host: { studio?: { state?: () => Section } }): AccountPart[] {
    var state = studioState(host);
    return (state && state.content && state.content.components) || [];
  }
  function form() { return resolve(studioComponents(inspector)); }
  // One height for the form's boxes. The Height control of each box (m04.ts) reads and writes the same members.
  const members = () => {
    const fresh = form();
    return fresh ? [fresh.fullName, fresh.email, fresh.password, fresh.confirm].filter(Boolean) as AccountPart[] : [];
  };
  const heightOf = (part: AccountPart) => (part as any).design_overrides?.size?.height;
  const boxesOf = (doc: Document) => {
    const boxes: HTMLElement[] = [];
    for (const part of members()) {
      const root = doc.querySelector<HTMLElement>('[data-question-id="' + CSS.escape(part.question_id) + '"]');
      if (root?.tagName === "INPUT") boxes.push(root);
      else root?.querySelectorAll<HTMLElement>("input:not([type=hidden]):not([type=checkbox])").forEach(input => { boxes.push(input); });
    }
    return boxes;
  };
  // Writes only; the caller records the Undo step. The name boxes draw dragged pixels only with the mark; pixels stored
  // without it draw as before. With `except` (one box's own panel) undefined takes only a drag away: a size picked stays.
  function writeHeight(value: unknown, except?: string) {
    let changed = false;
    const marks = !!value && typeof value === "object";
    for (const part of members()) {
      const node = part as any;
      if (except !== undefined && value === undefined && node.design_overrides?.size?.height_shown !== true) continue;
      if (part.question_id === except) continue;
      // A group edit supersedes the individual minimum even when the legacy height already matches.
      if (node.look?.input && Object.prototype.hasOwnProperty.call(node.look.input, "size.min_height")) {
        delete node.look.input["size.min_height"];
        if (!Object.keys(node.look.input).length) delete node.look.input;
        if (!Object.keys(node.look).length) delete node.look;
        changed = true;
      }
      if (JSON.stringify(heightOf(node)) === JSON.stringify(value) &&
        (!marks || node.design_overrides.size.height_shown === true)) continue;
      changed = true;
      if (value === undefined) {
        delete node.design_overrides.size.height;
        delete node.design_overrides.size.height_shown;
        if (!Object.keys(node.design_overrides.size).length) delete node.design_overrides.size;
        if (!Object.keys(node.design_overrides).length) delete node.design_overrides;
      } else {
        const size = (node.design_overrides ??= {}).size ??= {};
        size.height = marks ? { ...(value as object) } : value;
        if (marks) size.height_shown = true;
        else delete size.height_shown;
      }
    }
    return changed;
  }
  inspector.accountMembers = members;
  inspector.accountBoxes = boxesOf;
  inspector.accountHeight = writeHeight;
  function mountEntry() {
    const studio = inspector.studio;
    studio?.on?.("before-save", save => {
      const input = document.querySelector<HTMLInputElement>("[data-insp-entry]:not([hidden]) [data-account-pending]");
      if (!input) return;
      if (!input.hasAttribute("aria-invalid")) {
        input.dispatchEvent(new Event("change"));
        return;
      }
      save.cancel("");
      const tab = input.closest<HTMLElement>("[data-insp-tab]");
      if (tab?.hidden) input.closest("[data-insp-entry]")?.querySelector<HTMLButtonElement>('[data-insp-tab-btn="Content"]')?.click();
      input.closest("details")?.setAttribute("open", "");
      input.focus();
    });
    const header = document.querySelector(".studio-outline header");
    if (!studio || !header) return;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "btn btn-sm btn-outline";
    button.textContent = "Create account";
    button.setAttribute("data-create-account-open", "");
    const refresh = () => { button.hidden = !form(); };
    button.addEventListener("click", () => {
      const current = form();
      if (!current) return;
      studio.select(null);
      inspector.openView("part-create-account", current.submit ?? current.password, {});
    });
    refresh();
    header.appendChild(button);
    studio.on("change", refresh);
  }
  // Studio installs its state and its record providers after it loads the V2 widgets.
  Promise.resolve().then(mountEntry);

  function fieldEditor(slot: HTMLElement, type: string, caption: string, current: string | boolean,
    apply: (value: string | boolean) => void) {
    const input = type === "area" ? document.createElement("textarea") : document.createElement("input");
    if (type !== "area") (input as HTMLInputElement).type = type;
    input.className = type === "checkbox" ? "" : "form-input";
    input.setAttribute("aria-label", caption);
    input.setAttribute("data-account-input", "");
    if (type === "checkbox") (input as HTMLInputElement).checked = current === true;
    else input.value = String(current);
    slot.appendChild(input);
    const refusal = type === "number" ? document.createElement("div") : null;
    if (refusal) {
      input.setAttribute("step", "any");
      slot.appendChild(document.createTextNode(" "));
      const hint = slot.appendChild(document.createElement("span"));
      hint.className = "form-help";
      hint.textContent = "1–64";
      refusal.setAttribute("role", "alert");
      refusal.hidden = true;
      slot.appendChild(refusal);
    }
    // These values belong to different real components of the Studio draft. A user's edit
    // joins its ordinary content/undo/save path. Opening a panel never collects its defaults.
    const edited = (event: Event) => {
      event.stopPropagation();
      const value = type === "checkbox" ? (input as HTMLInputElement).checked : input.value;
      if (refusal) {
        // A first digit may be the prefix of an invalid number. Commit only the finished edit.
        const length = Number(value);
        const valid = Number.isInteger(length) && length >= 1 && length <= 64;
        refusal.hidden = valid;
        refusal.textContent = valid ? "" : "1 to 64.";
        if (valid) input.removeAttribute("aria-invalid");
        else input.setAttribute("aria-invalid", "true");
        const pending = !valid || (event.type === "input" && value !== current);
        if (pending) input.setAttribute("data-account-pending", "");
        else input.removeAttribute("data-account-pending");
        if (pending || value === current) {
          inspector.refreshChanges?.();
          return;
        }
      }
      if (value !== current) {
        apply(value);
        current = value;
      }
    };
    input.addEventListener("change", edited);
    input.addEventListener("input", edited);
  }

  inspector.widget("r6-p14", {
    populate(_record, slot, ctx) {
      slot.textContent = "";
      const parts = form();
      if (!parts) return;
      const field = ctx.config.field;
      const studio = inspector.studio!;
      const textOf = (part: AccountPart, key: string) => String(part.props?.[key] ?? "");
      function editText(part: AccountPart, key: string, host: HTMLElement, type: string, caption: string) {
        const id = part.question_id;
        const initiallyPresent = Object.prototype.hasOwnProperty.call(part.props ?? {}, key);
        fieldEditor(host, type, caption, textOf(part, key), value => {
          const target = Object.values(form() ?? {}).find(n => n?.question_id === id);
          if (!target || textOf(target, key) === value) return;
          if (value === "" && !initiallyPresent) delete target.props?.[key];
          else (target.props ??= {})[key] = value;
          studio.afterModelChange();
        });
      }
      if (field === "height") {
        // Height of the form's fields: design_overrides.size.height on each input question (the field size
        // language the page already draws). Custom = drag the bottom edge of a field on the canvas.
        // A size picked in the password's own panel stands in its look until Save; the older field, where set, is what is drawn.
        const least = (parts.password as any).look?.input?.["size.min_height"];
        const steps: Record<string, string> = { 44: "small", 52: "medium", 60: "large" };
        const current = heightOf(parts.password) ?? (typeof least === "number" && least > 0 ? steps[least] ?? { custom_px: least } : undefined);
        const choices: [string, unknown][] = [["Auto", undefined], ["Small", "small"], ["Medium", "medium"], ["Large", "large"],
          ["Custom (drag the edge)", "custom"]];
        const output = document.createElement("output");
        const pressed = (value: unknown) => value === undefined ? "Auto" : typeof value === "object" ? "Custom (drag the edge)" :
          choices.find(([, v]) => v === value)?.[0];
        const describe = (value: unknown) => {
          output.textContent = value && typeof value === "object" ? (value as { custom_px: number }).custom_px + " px" : "";
        };
        function write(value: unknown) {
          if (writeHeight(value)) studio.afterModelChange();
        }
        const chipRow = slot.appendChild(document.createElement("div"));
        chipRow.className = "studio-segmented lg-insp-chips";
        const buttons = choices.map(([label, value]) => {
          const el = document.createElement("button");
          el.type = "button"; el.textContent = label;
          el.setAttribute("data-account-choice", "");
          el.setAttribute("aria-pressed", String(pressed(current) === label));
          el.addEventListener("click", () => {
            for (const b of buttons) b.setAttribute("aria-pressed", String(b === el));
            if (value === "custom") { dragEdge(); return; }
            write(value);
            describe(value);
          });
          chipRow.appendChild(el);
          return el;
        });
        describe(current);
        slot.appendChild(output);
        // A handle on the bottom edge of the first field in the canvas. Only a drop with movement writes.
        function dragEdge() {
          const frame = document.getElementById("lg-studio-canvas-frame") as HTMLIFrameElement | null;
          const doc = frame?.contentDocument;
          if (!doc || !boxesOf(doc)[0]) { output.textContent = "Open the canvas to drag the field's edge."; return; }
          doc.querySelector("[data-account-height-handle]")?.remove();
          const handle = doc.createElement("div");
          handle.setAttribute("data-account-height-handle", "");
          handle.title = "Drag to set the field height";
          handle.style.cssText = "position:absolute;height:10px;cursor:ns-resize;background:rgba(37,99,235,.35);border-radius:4px;z-index:2147483647";
          // The canvas can be drawn anew at any time: the box is looked up each time, never kept.
          const place = () => {
            const first = boxesOf(doc)[0];
            if (!first) return;
            const rect = first.getBoundingClientRect();
            const win = doc.defaultView!;
            handle.style.left = rect.left + win.scrollX + "px";
            handle.style.width = rect.width + "px";
            handle.style.top = rect.bottom + win.scrollY - 5 + "px";
          };
          doc.body.appendChild(handle);
          place();
          const view = doc.defaultView!;
          const follow = () => { if (handle.isConnected) place(); else view.removeEventListener("resize", follow); };
          view.addEventListener("resize", follow);
          output.textContent = "Drag the blue edge under the first field.";
          handle.addEventListener("pointerdown", down => {
            down.preventDefault();
            const first = boxesOf(doc)[0];
            if (!first) return;
            const startY = down.clientY, startH = first.getBoundingClientRect().height;
            let px = Math.round(startH);
            const move = (event: PointerEvent) => {
              px = Math.max(4, Math.min(600, Math.round((startH + event.clientY - startY) / 4) * 4));
              for (const box of boxesOf(doc)) {
                box.style.setProperty("min-height", px + "px", "important");
                box.style.setProperty("height", px + "px", "important");
              }
              output.textContent = px + " px";
              place();
            };
            const up = (event: PointerEvent) => {
              doc.removeEventListener("pointermove", move);
              doc.removeEventListener("pointerup", up);
              handle.remove();
              if (event.clientY === startY) { output.textContent = ""; return; }
              write({ custom_px: px });
              describe({ custom_px: px });
            };
            doc.addEventListener("pointermove", move);
            doc.addEventListener("pointerup", up);
          });
        }
      } else if (field === "fields") {
        const table = document.createElement("table");
        const heading = document.createElement("tr");
        for (const text of ["Field", "Label", "Question name (the question’s Analytics label)"]) {
          const th = document.createElement("th");
          th.scope = "col";
          th.textContent = text;
          heading.appendChild(th);
        }
        const head = document.createElement("thead");
        head.appendChild(heading);
        table.appendChild(head);
        const body = table.appendChild(document.createElement("tbody"));
        const rows = [["Full name", parts.fullName], ["Email", parts.email], ["Password", parts.password],
          ["Confirm password", parts.confirm]] as const;
        for (const [name, part] of rows) {
          const tr = body.appendChild(document.createElement("tr"));
          tr.appendChild(document.createElement("td")).textContent = name;
          const label = tr.appendChild(document.createElement("td"));
          const analytics = tr.appendChild(document.createElement("td"));
          if (!part) { label.textContent = analytics.textContent = "—"; continue; }
          editText(part, part.type === "NameFieldsGroup" ? "firstLabel" : "label", label, "text", name + " label");
          const link = analytics.appendChild(document.createElement("button"));
          link.type = "button";
          link.className = "btn btn-sm btn-ghost";
          link.textContent = part.question_key || "—";
          link.setAttribute("aria-label", "Open " + name + " question");
          link.addEventListener("click", () => studio.select(part.question_id));
        }
        slot.appendChild(table);
      } else if (field === "part-id") {
        slot.appendChild(document.createElement("output")).textContent = studio.state().public_id;
      } else if (field === "password-hint") {
        const key = parts.password.props?.helper === undefined && parts.password.props?.helper_text !== undefined ? "helper_text" : "helper";
        editText(parts.password, key, slot, "text", "Password hint");
      } else if (field === "button-text" && parts.submit) {
        editText(parts.submit, "label", slot, "text", "Button text");
      } else if (field === "terms-line" && parts.terms) {
        editText(parts.terms, "yesLabel", slot, "area", "Terms line");
      } else if (field === "terms-must-be-ticked" && parts.terms) {
        const initial = parts.terms.props!.dyn.tick_box.must_tick;
        fieldEditor(slot, "checkbox", "Terms must be ticked", initial === true, value => {
          const terms = form()?.terms;
          if (!terms || terms.question_id !== parts.terms!.question_id) return;
          if (!value && initial === undefined) delete terms.props!.dyn.tick_box.must_tick;
          else terms.props!.dyn.tick_box.must_tick = value;
          studio.afterModelChange();
        });
      } else if (field === "shortest-password") {
        const initial = parts.password.props!.dyn.hidden_typing.min_length;
        let clearedMinimum: number | undefined;
        fieldEditor(slot, "number", "Shortest password", String(initial ?? 1), value => {
          const fresh = form();
          if (!fresh || fresh.password.question_id !== parts.password.question_id || fresh.confirm.question_id !== parts.confirm.question_id) return;
          const length = Number(value);
          const password = fresh.password.props!.dyn.hidden_typing, confirm = fresh.confirm.props!.dyn.hidden_typing;
          if (length === 1 && initial === undefined) delete password.min_length;
          else password.min_length = length;
          // Confirmation still has to match the primary password. An independent, stronger
          // minimum would reject every otherwise-valid password between the two lengths.
          if (typeof confirm.min_length === "number" && confirm.min_length > length) {
            clearedMinimum = confirm.min_length;
            delete confirm.min_length;
          } else if (clearedMinimum !== undefined && length >= clearedMinimum && confirm.min_length === undefined) {
            confirm.min_length = clearedMinimum;
            clearedMinimum = undefined;
          }
          studio.afterModelChange();
        });
      }
    },
  });
}

type FormSetting = { key: string; label: string; initial?: unknown; choices?: [string, string | true | null][] };
type SettingSlot = HTMLElement & { editAccount?: (draft: { dyn?: Record<string, any> }) => void };

export function installCanvas(api: Inspector, resolve: typeof registrationParts, draw: typeof drawAccount, css: string,
  widthCss?: typeof import("../settings").accountWidthCss) {
  const frame = document.getElementById("lg-studio-canvas-frame") as HTMLIFrameElement | null;
  if (!frame || !api.studio || !resolve(api.studio.state().content.components)) return;
  let observer: MutationObserver | undefined, cleanup: (() => void) | undefined, token = "";
  // In a funnel (quote_id), the canvas also draws that funnel's default look under the form's own settings.
  let funnelLook: Record<string, unknown> | undefined;
  const quote = Number(document.querySelector("[data-insp-root]")?.getAttribute("data-insp-quote-id"));
  // FULL-FD (C-18): the funnel look is the quote area part_looks (M02), entry part-create-account.
  if (quote > 0) void fetch("/api/admin/leadgen/dyn/r6-m02/part-looks?quote=" + quote, { credentials: "same-origin" })
    .then(res => res.ok ? res.json() : null).then(body => {
      const stored = body?.funnels?.[0]?.looks?.["part-create-account"] as Record<string, unknown> | undefined;
      if (!stored) return;
      const look: Record<string, unknown> = {};
      for (const path of Object.keys(stored)) look[path.replace("dyn.create_account.", "")] = stored[path];
      funnelLook = look;
      paint(true);
    }, () => undefined);
  function paint(force: boolean) {
    const doc = frame?.contentDocument;
    const region = doc?.getElementById("lg-studio-canvas-render");
    if (!region) return;
    const draft = api.studio!.draftSection();
    const own = draft.dyn?.create_account;
    const settings = own || funnelLook ? { ...funnelLook, ...own } : undefined;
    const fingerprint = JSON.stringify(settings ?? null);
    if (!force && fingerprint === token) return;
    token = fingerprint;
    cleanup?.();
    cleanup = undefined;
    const parts = settings && resolve(draft.content.components);
    if (settings && parts) {
      const restore = draw(region, parts, settings, css, true);
      // The canvas carries the page's own sheet inside the region, after the head: the form's sheet follows it, as at the visitor's.
      const form = region.ownerDocument.getElementById("lg-account-form-style");
      if (form) region.ownerDocument.body.appendChild(form);
      const rules = widthCss?.("#lg-studio-canvas-render", settings, parts);
      const style = rules ? region.ownerDocument.createElement("style") : undefined;
      if (style && rules) { style.textContent = rules; region.ownerDocument.head.appendChild(style); }
      cleanup = () => { style?.remove(); restore(); };
    }
  }
  function attach() {
    observer?.disconnect();
    const region = frame?.contentDocument?.getElementById("lg-studio-canvas-render");
    if (!region) return;
    // The normal preview POST replaces this region's children after edits and viewport changes.
    const redraw = () => {
      observer?.disconnect();
      paint(true);
      observer?.observe(region, { childList: true });
    };
    observer = new MutationObserver(redraw);
    redraw();
  }
  frame.addEventListener("load", attach);
  attach();
  api.on("changes", () => paint(false));
}
export function installSettings(api: Inspector, resolve: typeof registrationParts, validate: typeof validateAccountSettings) {
  // A page whose Studio object has no state() (a script-only host) reads no parts; never a thrown error.
  function studioState(host: { studio?: { state?: () => Section } }): Section | undefined {
    return host.studio && typeof host.studio.state === "function" ? host.studio.state() : undefined;
  }
  function studioComponents(host: { studio?: { state?: () => Section } }): AccountPart[] {
    var state = studioState(host);
    return (state && state.content && state.content.components) || [];
  }
  type Ref = { section_public_id: string; section_name: string };
  type Tree = { shared_page?: { sections: Ref[] }; funnels: { public_id: string; funnel_name: string;
    variants: { public_id: string; sections: Ref[] }[]; active_variant_pages?: {
      slots: { candidates: { section_id: string; section_name: string }[] }[] }[] }[] };
  async function destinations(quoteId: number | null) {
    const source = api.studio!.state().public_id;
    const read = async (url: string) => {
      const res = await fetch("/api/admin/leadgen/" + url, { credentials: "same-origin" });
      if (!res.ok) throw new Error("Could not load registration screens.");
      return res.json();
    };
    const usage = await read("sections/" + encodeURIComponent(source) + "/usage");
    const uses = (usage.usage.variants as (Usage & { funnel_public_id: string | null })[]).filter(u => !quoteId || u.quote_id === quoteId);
    const quotes = [...new Set(uses.map(u => u.quote_id))];
    const groups = await Promise.all(quotes.map(async id => {
      const tree = await read("quotes/" + id + "/structure") as Tree;
      return tree.funnels.filter(f => uses.some(u => u.quote_id === id && (!u.funnel_public_id || u.funnel_public_id === f.public_id))).map(f => {
        const screens = new Map<string, string>();
        for (const s of tree.shared_page?.sections ?? []) screens.set(s.section_public_id, s.section_name);
        for (const page of f.active_variant_pages ?? []) for (const slot of page.slots)
          for (const s of slot.candidates) screens.set(s.section_id, s.section_name);
        for (const variant of f.variants) for (const s of variant.sections) screens.set(s.section_public_id, s.section_name);
        const order = [...screens.keys()], at = order.indexOf(source);
        const next = at < 0 ? undefined : screens.get(order[at + 1] ?? "");
        screens.delete(source);
        return { id: f.public_id, name: f.funnel_name, screens, next };
      });
    }));
    return groups.flat();
  }
  api.widget("r6-p14-2", {
    populate(record, slot: SettingSlot, ctx) {
      const config = ctx.config as unknown as FormSetting;
      const settings = record.dyn?.create_account;
      const key = config.key;
      if (key === "after_success") {
        slot.textContent = "";
        const selections = new Map<string, string>();
        slot.editAccount = draft => {
          if (!selections.size) return;
          const group = { ...draft.dyn?.create_account };
          const routes = { ...group.after_success };
          for (const [funnel, selected] of selections) {
            if (selected) routes[funnel] = selected;
            else delete routes[funnel];
          }
          if (Object.keys(routes).length) group.after_success = routes;
          else delete group.after_success;
          draft.dyn ??= {};
          if (Object.keys(group).length) draft.dyn.create_account = group;
          else delete draft.dyn.create_account;
        };
        const collect = slot.editAccount;
        const note = slot.appendChild(document.createElement("output"));
        note.textContent = "Loading screens…";
        void destinations(ctx.quoteId).then(funnels => {
          if (slot.editAccount !== collect) return;
          note.textContent = funnels.length ? "" : "Add this section to a funnel to choose a screen.";
          for (const funnel of funnels) {
            const label = slot.appendChild(document.createElement("label"));
            if (funnels.length > 1) label.textContent = funnel.name;
            const select = label.appendChild(document.createElement("select"));
            select.className = "form-select";
            select.setAttribute("aria-label", "After success · " + funnel.name);
            select.setAttribute("data-account-destination", funnel.id);
            function option(value: string, text: string) {
              const item = select.appendChild(document.createElement("option"));
              item.value = value; item.textContent = text;
            }
            option("", funnel.next ? "Go to: " + funnel.next + " (next screen)" : "Go to the next screen");
            for (const [id, text] of funnel.screens) option(id, "Go to: " + text);
            const saved = settings?.after_success?.[funnel.id] || "";
            if (saved && !funnel.screens.has(saved)) option(saved, "Saved screen · " + saved);
            select.value = saved;
            select.addEventListener("change", () => {
              if (select.value === saved) selections.delete(funnel.id);
              else selections.set(funnel.id, select.value);
              api.onInput(ctx.controlId);
            });
          }
        }, error => { if (slot.editAccount === collect) note.textContent = error.message; });
        return;
      }
      if (key === "saved_looks" || key === "funnel_look") {
        slot.textContent = "";
        // Keep in step with settings.ts LOOK_KEYS (this function is serialized into the Studio script).
        const lookKeys = ["field_look", "labels", "show_password", "enter", "start", "delay_s", "loop"];
        // FULL-FD (C-18): one store for every part — saved looks in the component-presets list (M01,
        // component_type part-create-account) and the funnel look in the quote area part_looks (M02).
        const base = "/api/admin/leadgen/";
        const status = document.createElement("output");
        status.setAttribute("role", "status");
        // The form's look as it stands now: the section's open edits (other controls' clicks) over its saved value.
        const ownLook = () => {
          const open = ((api as any).collectOwners?.() ?? []) as { owner: string; record: { dyn?: Record<string, any> } }[];
          const edited = open.find(change => change.owner === "section");
          const group: Record<string, unknown> = { ...(edited ? edited.record.dyn?.create_account : settings) };
          const look: Record<string, unknown> = {};
          for (const name of lookKeys) if (group[name] !== undefined) look[name] = group[name];
          return look;
        };
        const call = async (url: string, init?: RequestInit) => {
          const res = await fetch(base + url, { credentials: "same-origin", ...init,
            ...(init?.body && { headers: { "Content-Type": "application/json" } }) });
          const body = await res.json().catch(() => ({}));
          if (!res.ok) {
            const reasons = body.fields ? Object.values(body.fields as Record<string, string>)
              : Array.isArray(body.issues) ? body.issues.map((issue: { message: string }) => issue.message) : [];
            throw new Error(reasons.length ? reasons.join(" ") : body.error || "The look could not be saved.");
          }
          return body;
        };
        const action = (caption: string) => {
          const el = slot.appendChild(document.createElement("button"));
          el.type = "button"; el.className = "btn btn-sm btn-outline"; el.textContent = caption;
          el.setAttribute("data-account-look-action", "");
          return el;
        };
        // Pending section edit of this control: a look to apply, or the own look keys to clear.
        let pending: Record<string, unknown> | "clear" | undefined;
        slot.editAccount = draft => {
          if (!pending) return;
          const group: Record<string, unknown> = { ...draft.dyn?.create_account };
          if (pending === "clear") for (const name of lookKeys) delete group[name];
          else Object.assign(group, pending);
          draft.dyn ??= {};
          if (Object.keys(group).length) draft.dyn.create_account = group;
          else delete draft.dyn.create_account;
        };
        if (key === "saved_looks") {
          const apply = action("Apply a saved look"), save = action("Save this look");
          const picker = slot.appendChild(document.createElement("select"));
          picker.className = "form-select"; picker.hidden = true;
          picker.setAttribute("aria-label", "Saved look to apply");
          const name = slot.appendChild(document.createElement("input"));
          name.className = "form-input"; name.hidden = true; name.maxLength = 64;
          name.setAttribute("aria-label", "Name of this look"); name.placeholder = "Name of this look";
          const confirmSave = action("Save look"); confirmSave.hidden = true;
          let looks: { name: string; look: Record<string, unknown> }[] = [];
          apply.addEventListener("click", async () => {
            status.textContent = "Loading saved looks…";
            try {
              looks = ((await call("component-presets")).items as { name: string; component_type: string; look?: Record<string, unknown> }[])
                .filter(item => item.component_type === "part-create-account" && item.look)
                .map(item => ({ name: item.name, look: item.look! }));
            } catch (error) { status.textContent = (error as Error).message; return; }
            picker.textContent = "";
            const blank = picker.appendChild(document.createElement("option"));
            blank.value = ""; blank.textContent = looks.length ? "Pick a saved look…" : "No saved looks yet";
            for (const item of looks) {
              const option = picker.appendChild(document.createElement("option"));
              option.value = item.name; option.textContent = item.name;
            }
            picker.hidden = false; name.hidden = confirmSave.hidden = true; status.textContent = "";
          });
          picker.addEventListener("change", () => {
            const look = looks.find(item => item.name === picker.value)?.look;
            if (!look) return;
            const own = ownLook();
            if (Object.keys(look).every(k => JSON.stringify(own[k]) === JSON.stringify(look[k]))) { status.textContent = "This form already has that look."; return; }
            pending = { ...look };
            api.onInput(ctx.controlId);
            status.textContent = "Look applied. Save the section to keep it.";
          });
          save.addEventListener("click", () => { name.hidden = confirmSave.hidden = false; picker.hidden = true; name.focus(); });
          name.addEventListener("input", event => event.stopPropagation());
          confirmSave.addEventListener("click", async () => {
            const look = ownLook();
            if (!name.value.trim()) { status.textContent = "Name the look."; return; }
            if (!Object.keys(look).length) { status.textContent = "Set a field look, labels or motion on this form first."; return; }
            try {
              // One list for every part (M01): replacing a look of the same name is confirmed first.
              const taken = ((await call("component-presets")).items as { name: string }[]).some(item => item.name === name.value.trim());
              if (taken && !await (window as any).__studio.messages.confirmStep({
                title: "Replace the saved look “" + name.value.trim() + "”?", body: "The old one is gone for good.", confirm: "Replace", cancel: "Cancel"
              })) {
                status.textContent = "Not saved."; return;
              }
              await call("component-presets", { method: "POST",
                body: JSON.stringify({ name: name.value.trim(), component_type: "part-create-account", look }) });
              status.textContent = "Saved “" + name.value.trim() + "”.";
              name.value = ""; name.hidden = confirmSave.hidden = true;
            } catch (error) { status.textContent = (error as Error).message; }
          });
        } else {
          // studio-records.ts hides this row on entries without a theme funnel-default target; this form has its own.
          const row = slot.closest<HTMLElement>("[data-insp-control]");
          if (row) row.hidden = false;
          // The words of r6-m02/words.ts: this function is embedded alone, so it can't import them.
          const promote = action("Use for whole funnel"), reset = action("Reset to theme");
          const picker = slot.appendChild(document.createElement("select"));
          picker.className = "form-select"; picker.hidden = true;
          picker.setAttribute("aria-label", "Funnel to use this look");
          type Funnel = { quote_id: number; name: string; looks: Record<string, Record<string, unknown>> };
          // The funnel of the open path (quote_id) when it uses the section, else every funnel that does (C-9, S-8327dc3d).
          const funnels = async () => {
            const section = api.studio!.state().public_id;
            const query = [ctx.quoteId && "quote=" + encodeURIComponent(ctx.quoteId), (section || !ctx.quoteId) && "section=" + encodeURIComponent(section)]
              .filter(Boolean).join("&");
            const list = (await call("dyn/r6-m02/part-looks?" + query)).funnels as Funnel[];
            return list.map(funnel => [funnel.quote_id, funnel.name || "Funnel " + funnel.quote_id] as [number, string]);
          };
          async function promoteTo(quoteId: number, label: string) {
            const own = ownLook();
            if (!Object.keys(own).length) { status.textContent = "Set a field look, labels or motion on this form first."; return; }
            if (!await (window as any).__studio.messages.confirmStep({
              title: "Use this look for all account forms?", body: "Custom looks stay as they are.", confirm: "Use look", cancel: "Cancel"
            })) return;
            const look: Record<string, unknown> = {};
            for (const name of Object.keys(own)) look["dyn.create_account." + name] = own[name];
            try {
              await call("dyn/r6-m02/part-looks?quote=" + quoteId, { method: "PUT",
                body: JSON.stringify({ entry: "part-create-account", look }) });
              status.textContent = "Saved as the funnel default for " + label + ".";
            } catch (error) { status.textContent = (error as Error).message; }
          }
          promote.addEventListener("click", async () => {
            let list: [number, string][];
            try { list = await funnels(); } catch (error) { status.textContent = (error as Error).message; return; }
            if (!list.length) { status.textContent = "Add this section to a funnel first."; return; }
            if (list.length === 1) { await promoteTo(list[0]![0], list[0]![1]); return; }
            // Several use the section: the funnel chosen over the part's name counts. Without that list the person
            // picks one here; nothing is written before the pick.
            const inspector = (window as any).__LG_INSPECTOR__;
            let rows: { public_id: string; quote_id: number }[];
            try { [rows] = await Promise.all([inspector.lookFunnels(), inspector.funnelContext()]); }
            catch { status.textContent = "Could not load the funnel. Reload the page."; return; }
            const head = document.querySelector<HTMLSelectElement>("[data-insp-funnel-pick] select");
            const row = rows.find(item => rows.length === 1 || item.public_id === head?.value);
            const target = row && list.find(([id]) => String(id) === String(row.quote_id));
            if (target) { await promoteTo(target[0], target[1]); return; }
            picker.textContent = "";
            const blank = picker.appendChild(document.createElement("option"));
            blank.value = ""; blank.textContent = "Pick the funnel…";
            for (const [id, label] of list) {
              const option = picker.appendChild(document.createElement("option"));
              option.value = String(id); option.textContent = label;
            }
            picker.hidden = false;
          });
          picker.addEventListener("change", () => {
            const id = Number(picker.value);
            const label = Array.from(picker.querySelectorAll("option")).find(o => o.value === picker.value)?.textContent ?? "";
            if (id) void promoteTo(id, label).then(() => { picker.hidden = true; });
          });
          reset.addEventListener("click", () => {
            if (!Object.keys(ownLook()).length) { status.textContent = "This form already uses the funnel default."; return; }
            pending = "clear";
            api.onInput(ctx.controlId);
            status.textContent = "This form will use the funnel default after Save.";
          });
        }
        slot.appendChild(status);
        return;
      }
      if (key === "raw") {
        slot.textContent = "";
        const status = document.createElement("output");
        const preview = document.createElement("pre");
        preview.hidden = true;
        const editor = document.createElement("textarea");
        editor.className = "form-input";
        editor.rows = 10;
        editor.setAttribute("aria-label", "Raw part data");
        editor.hidden = true;
        const createButton = (caption: string) => {
          const el = slot.appendChild(document.createElement("button"));
          el.type = "button"; el.className = "btn btn-sm btn-outline"; el.textContent = caption;
          return el;
        };
        const view = createButton("View"), edit = createButton("Edit raw data…"), apply = createButton("Apply");
        apply.hidden = true;
        for (const el of [preview, editor, status]) slot.appendChild(el);
        const snapshot = () => {
          const section = api.studio!.draftSection();
          const parts = resolve(section.content.components);
          return { section: api.studio!.state().public_id, components: Object.values(parts ?? {}).filter(Boolean) as AccountPart[],
            settings: section.dyn?.create_account ?? settings ?? {} };
        };
        type Raw = ReturnType<typeof snapshot>;
        let opened: Raw;
        const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v));
        const equal = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
        const object = (v: any) => v !== null && typeof v === "object" && !Array.isArray(v);
        // Apply the differences since opening, including nested deletions. A concurrently
        // edited sibling in the Studio draft retains its current value.
        function merge(target: Record<string, any>, before: Record<string, any>, after: Record<string, any>) {
          for (const name of new Set([...Object.keys(before), ...Object.keys(after)])) {
            if (equal(before[name], after[name])) continue;
            if (!Object.prototype.hasOwnProperty.call(after, name)) delete target[name];
            else if (object(before[name]) && object(after[name]) && object(target[name])) merge(target[name], before[name], after[name]);
            else Object.defineProperty(target, name, { value: clone(after[name]), writable: true, enumerable: true, configurable: true });
          }
        }
        const changes: { before: Record<string, any>; after: Record<string, any> }[] = [];
        slot.editAccount = draft => {
          if (!changes.length) return;
          const group = { ...draft.dyn?.create_account };
          for (const change of changes) merge(group, change.before, change.after);
          draft.dyn ??= {};
          if (Object.keys(group).length) draft.dyn.create_account = group;
          else delete draft.dyn.create_account;
        };
        view.addEventListener("click", () => {
          preview.textContent = JSON.stringify(snapshot(), null, 2);
          preview.hidden = false; editor.hidden = apply.hidden = true;
        });
        edit.addEventListener("click", async () => {
          if (!await (window as any).__studio.messages.editRaw()) return;
          opened = clone(snapshot()); editor.value = JSON.stringify(opened, null, 2);
          editor.hidden = apply.hidden = false; preview.hidden = true; editor.focus();
        });
        editor.addEventListener("input", event => event.stopPropagation());
        apply.addEventListener("click", async () => {
          let parsed: Raw;
          try { parsed = JSON.parse(editor.value); } catch { status.textContent = "Enter valid JSON."; return; }
          if (!object(parsed) || parsed.section !== opened.section || !Array.isArray(parsed.components) ||
              parsed.components.length !== opened.components.length || Object.keys(parsed).some(k => !["section", "components", "settings"].includes(k))) {
            status.textContent = "Keep the section and its registration fields."; return;
          }
          const issue = validate(parsed.settings)[0];
          if (issue) { status.textContent = issue.message; return; }
          const stable = (part: AccountPart) => Object.fromEntries(Object.entries(part).filter(([key]) => !["props", "layout", "conditional"].includes(key)));
          const content = api.studio!.state().content;
          const previewContent = clone(content);
          const patchParts = (tree: typeof content) => {
            const parts = Object.values(resolve(tree.components) ?? {});
            for (const [i, before] of opened.components.entries()) {
              const after = parsed.components[i];
              const target = parts.find(part => part?.question_id === before.question_id);
              if (!after || !target || !equal(stable(before), stable(after))) return false;
              merge(target, before, after);
            }
            return true;
          };
          if (!patchParts(previewContent) || !resolve(previewContent.components)) {
            status.textContent = "Keep the part types, question identities and password confirmation."; return;
          }
          apply.disabled = true;
          try {
            const response = await fetch("/api/admin/leadgen/dyn/r6-p14/check-form", { method: "POST",
              credentials: "same-origin", headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ content: previewContent, settings: parsed.settings, continue_mode: api.studio!.state().continue_mode }) });
            const result = await response.json();
            if (!response.ok || !result.valid) { status.textContent = result.error || "Check the registration fields."; return; }
            if (!equal(opened.settings, parsed.settings)) {
              changes.push({ before: opened.settings, after: parsed.settings });
              api.onInput(ctx.controlId);
            }
            if (!equal(opened.components, parsed.components) && patchParts(api.studio!.state().content)) api.studio!.afterModelChange();
            status.textContent = ""; editor.hidden = apply.hidden = true;
            preview.textContent = JSON.stringify(parsed, null, 2); preview.hidden = false;
          } catch { status.textContent = "The registration form could not be checked."; }
          finally { apply.disabled = false; }
        });
        return;
      }
      const legacy = () => {
        const parts = resolve(studioComponents(api));
        if (key === "show_password" && parts) return parts.password.props?.dyn?.hidden_typing?.show_hide === true;
        return config.initial;
      };
      const stored = settings?.[key];
      const placement = key === "pull_up" || key === "side_by_side";
      // These two bars use null for a press that clears the key. A stored null
      // is a different state, so even a press on None or No must collect.
      const initial = placement && stored === null ? undefined : stored ?? legacy();
      const shown = key === "width_in_row" && typeof initial === "string" ?
        ({ small: "s", medium: "m", large: "l" } as Record<string, string>)[initial] ?? initial : initial;
      let value = initial;
      slot.textContent = "";
      slot.editAccount = draft => {
        if (JSON.stringify(value) === JSON.stringify(initial)) return;
        const group = { ...draft.dyn?.create_account };
        if (value == null) delete group[key];
        else group[key] = value;
        draft.dyn ??= {};
        if (Object.keys(group).length) draft.dyn.create_account = group;
        else delete draft.dyn.create_account;
      };
      const touch = (next: unknown) => {
        value = next;
        api.onInput(ctx.controlId);
      };
      // Choice chips use the inspector's own chip row, so the stored choice shows as the pressed (navy) chip.
      let chips: HTMLElement | undefined;
      function button(caption: string) {
        const el = document.createElement("button");
        el.type = "button";
        el.className = config.choices ? "" : "btn btn-sm btn-outline";
        el.textContent = caption;
        el.setAttribute("data-account-choice", "");
        if (config.choices && !chips) {
          chips = slot.appendChild(document.createElement("div"));
          chips.className = "studio-segmented lg-insp-chips";
        }
        (config.choices ? chips! : slot).appendChild(el);
        return el;
      }
      if (key === "nudge") {
        const output = document.createElement("output");
        function position() {
          return api.positionOf(value ?? undefined, 1);
        }
        function describe() { output.textContent = api.positionText(position(), true); }
        for (const [label, dx, dy] of [["← 4 px", -4, 0], ["→ 4 px", 4, 0], ["↑ 4 px", 0, -4],
          ["↓ 4 px", 0, 4], ["Reset", 0, 0]] as const) {
          button(label).addEventListener("click", () => {
            const pos = position();
            const x = Math.max(-48, Math.min(48, pos.x + dx));
            const y = Math.max(-48, Math.min(48, pos.y + dy));
            touch(label === "Reset" || (!x && !y) ? null : { x, y });
            describe();
          });
        }
        describe();
        slot.appendChild(output);
      } else if (config.choices) {
        let custom: HTMLElement | undefined;
        const buttons = config.choices.map(([label, choice]) => {
          const el = button(label);
          el.setAttribute("data-stored", String(choice ?? ""));
          el.setAttribute("aria-pressed", String(shown === choice));
          el.addEventListener("click", () => {
            for (const b of buttons) b.setAttribute("aria-pressed", String(b === el));
            custom?.remove();
            touch(key === "width_in_row" && typeof choice === "string" ?
              ({ s: "small", m: "medium", l: "large" } as Record<string, string>)[choice] ?? choice : choice);
          });
          return el;
        });
        if (placement && !config.choices.some(([, choice]) => choice === value)) {
          custom = slot.appendChild(document.createElement("p"));
          custom.className = "form-help";
          custom.textContent = "Custom (kept)";
        }
        if (key === "side_by_side") {
          // Side by side needs a part after the form on this screen (the visitor page pairs it with that part).
          const list = studioComponents(api);
          const own = resolve(list);
          const ids = own ? Object.values(own).filter(Boolean).map(part => part!.question_id) : [];
          function endsGroup(parts: AccountPart[]): boolean {
            return parts.some((part, index) => ids.includes(part.question_id) && index === parts.length - 1
              || !!part.children && endsGroup(part.children));
          }
          if (endsGroup(list)) {
            const yes = buttons[1]!;
            yes.disabled = true;
            const note = slot.appendChild(document.createElement("p"));
            note.className = "form-help";
            note.setAttribute("data-account-last-part", "");
            note.textContent = "Needs a part below";
          }
        }
      } else {
        const input = document.createElement("input");
        const toggle = key === "show_password";
        input.type = toggle ? "checkbox" : "number";
        input.setAttribute("aria-label", config.label);
        input.setAttribute("data-account-value", "");
        if (toggle) input.checked = value === true;
        else {
          input.className = "form-input"; input.min = "0"; input.max = "30"; input.step = "any";
          input.value = String(value ?? 0);
        }
        const update = () => touch(toggle ? input.checked : input.value === "" ? null : Number(input.value));
        input.addEventListener("input", update);
        input.addEventListener("change", update);
        slot.appendChild(input);
      }
    },
    collect(draft, slot: SettingSlot) { slot.editAccount?.(draft); },
  });
}

type FlowField = "report_name" | "show_when";
type AccountFlow = Record<FlowField, Record<string, unknown>>;
type Usage = { quote_id: number; quote_name: string; funnel_name: string | null };
type FlowView = { id: number; label: string; body: { settings: { screens?: Record<string, any>[] }; screens: object[]; rule_fields: object[] } };
type FlowInspector = Inspector & {
  records(owner: string, provider: { label: string; read(): Promise<AccountFlow>; write(record: AccountFlow, paths: string[]): Promise<void> }): void;
  rememberFlowChoices(id: number, body: FlowView["body"]): void;
};
type FlowSlot = HTMLElement & { fieldSlots?: { id: number; el: HTMLElement }[]; template?: Element };
export function installFlow(api: FlowInspector, flow: Widget) {
  // A page whose Studio object has no state() (a script-only host) reads no parts; never a thrown error.
  function studioState(host: { studio?: { state?: () => Section } }): Section | undefined {
    return host.studio && typeof host.studio.state === "function" ? host.studio.state() : undefined;
  }
  function studioComponents(host: { studio?: { state?: () => Section } }): AccountPart[] {
    var state = studioState(host);
    return (state && state.content && state.content.components) || [];
  }
  let opened: AccountFlow, views: FlowView[] = [], section: string, request: Promise<AccountFlow> | undefined;
  async function get(url: string) {
    const res = await fetch("/api/admin/leadgen/" + url, { credentials: "same-origin" });
    if (!res.ok) throw new Error("Could not load the funnels using the registration section.");
    return res.json();
  }
  async function load() {
    section = api.studio!.state().public_id;
    const root = document.querySelector("[data-insp-root]");
    const quote = Number(root?.getAttribute("data-insp-quote-id"));
    const result = await get("sections/" + encodeURIComponent(section) + "/usage");
    const byQuote = new Map<number, Set<string>>();
    for (const use of result.usage.variants as Usage[]) {
      if (quote && quote !== use.quote_id) continue;
      if (!byQuote.has(use.quote_id)) byQuote.set(use.quote_id, new Set());
      byQuote.get(use.quote_id)!.add(use.funnel_name || use.quote_name);
    }
    views = await Promise.all(Array.from(byQuote, async ([id, names]) => {
      const body = await get("dyn/l12/flow?quote_id=" + id);
      api.rememberFlowChoices(id, body);
      return { id, label: [...names].join(", "), body };
    }));
    opened = { report_name: {}, show_when: {} };
    for (const { id, body } of views) {
      const row = body.settings.screens?.find(item => item.section === section);
      for (const field of ["report_name", "show_when"] as const) if (row?.[field] !== undefined) opened[field][id] = row[field];
    }
    return JSON.parse(JSON.stringify(opened));
  }
  // Lazy provider: other section and host pages do not read usage, flow settings or rule choices.
  Promise.resolve().then(() => {
    if (!studioState(api)?.public_id) return;
    api.records("quote-area:r6-p14", { label: "Registration flow",
      read() { return request ??= load().catch(error => { request = undefined; throw error; }); },
      async write(record, paths) {
        for (const { id } of views) {
          const changes: Record<string, { before: unknown; after: unknown }> = {};
          for (const field of ["report_name", "show_when"] as const) {
            if (!paths.includes(field)) continue;
            const before = opened[field][id] ?? null, after = record[field][id] ?? null;
            if (JSON.stringify(before) !== JSON.stringify(after)) changes[field] = { before, after };
          }
          if (!Object.keys(changes).length) continue;
          const reply = await fetch("/api/admin/leadgen/dyn/r6-p14/flow?quote_id=" + id + "&section=" + encodeURIComponent(section), {
            method: "PATCH", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(changes),
          });
          if (!reply.ok) throw new Error((await reply.json() as { error?: string }).error || "Could not save registration flow.");
          for (const field of Object.keys(changes) as FlowField[]) {
            if (changes[field]!.after === null) delete opened[field][id];
            else opened[field][id] = changes[field]!.after;
          }
        }
      },
    });
  });
  api.widget("r6-p14-3", {
    populate(record: AccountFlow, slot: FlowSlot, ctx: Context) {
      slot.template ??= slot.querySelector("[data-screen-controls]") ?? undefined;
      slot.textContent = "";
      const field = ctx.config.field as FlowField;
      slot.fieldSlots = [];
      for (const view of views) {
        const host = slot.appendChild(document.createElement("fieldset"));
        if (views.length > 1) host.appendChild(document.createElement("legend")).textContent = view.label;
        const inner = host.appendChild(document.createElement("div"));
        const value = record[field]?.[view.id];
        if (field === "report_name") {
          const input = inner.appendChild(document.createElement("input"));
          input.className = "form-input";
          input.maxLength = 64;
          input.setAttribute("aria-label", "Name in reports");
          input.value = typeof value === "string" ? value : "";
        } else if (slot.template) {
          inner.appendChild(slot.template.cloneNode(true));
          flow.populate({ screens: [{ section, [field]: value }] }, inner, { ...ctx, quoteId: view.id });
        }
        slot.fieldSlots.push({ id: view.id, el: inner });
      }
      if (!views.length) slot.textContent = "Add this section to a funnel to set its registration flow.";
    },
    collect(record: AccountFlow, slot: FlowSlot, ctx: Context) {
      const field = ctx.config.field as FlowField;
      for (const { id, el } of slot.fieldSlots ?? []) {
        const draft: { screens?: Record<string, unknown>[] } = { screens: [{ section, [field]: record[field][id] }] };
        let val: unknown;
        if (field === "report_name") val = el.querySelector("input")!.value.trim() || undefined;
        else {
          flow.collect!(draft, el, { ...ctx, quoteId: id });
          val = draft.screens?.[0]?.[field];
        }
        if (val === undefined) delete record[field][id];
        else record[field][id] = val;
      }
    },
  });
}
