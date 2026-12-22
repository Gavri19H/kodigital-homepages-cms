// S6 "Copy look from a page" panel (CONTRACT F3). Owner: "the editor imports it → proposes theme rules first, then
// exceptions only where a card breaks a rule → before/after comparison → nothing saved until Save".
// It shows the runner command for two addresses (it never fetches an address itself), loads proposal.json, lists the
// theme rules (same / change against the edited funnel's current look, read from POST /looks/plan), then the exceptions,
// and previews the current section Before / After through POST /sections/preview. Only Save asks for each change's
// requests and sends them in order, using the same plan route as the look panel.
// It runs in the browser: it is embedded with embedFn, so it reads nothing outside itself (fetch and the section come
// in through `o`). The DOM is typed loosely on purpose: the Worker build has no DOM types, and the test runs a fake one.
import type { LookChange } from "./save-plan";
import type { buttonSettings } from "./propose";
import type { ProposalV1 } from "./types";

type ButtonSetting = ReturnType<typeof buttonSettings>[number];
export type CopyProposal = ProposalV1 & { buttonSettings?: ButtonSetting[] };
export type CopyChange = LookChange & { button_look?: ButtonSetting["button_look"] };

export function copyLookPanel(root?: any, options?: {
  fetch(url: string, init: unknown): Promise<any>;
  /** The funnel this section is edited in (the plan route's targetId), or null. Not proposal.funnel: the runner
   *  labels the proposal with its --out folder name. */
  funnelId(): Promise<string | null>;
  /** The current section: its id and its (draft) content_json. */
  section(): { public_id: string | null; content: unknown };
  /** The Preview theme picked in the editor, or "" (the preview then draws the section's own theme). */
  themeId(): string;
  copyText(text: string): Promise<unknown>;
  /** The sentence an older-engine funnel shows (look-panel/panel.ts LOOK_PANEL_OLDER_ENGINE_TEXT). */
  olderEngine: string;
  /** The look shape's desktop suffix ("@desktop"). */
  desktopSuffix: string;
}) {
  var api = "/api/admin/leadgen";
  // Studio embeds this function alone. The operator uses the same section planner without mounting a DOM.
  if (!options) return { targetProposal, buttonRequest };
  var o = options;
  var OUT = "looks-copy-out";
  var doc = root.ownerDocument;
  var proposal: any = null, kinds: any = {}, loads = 0, previews = 0;
  var pending: (CopyChange & { funnelId?: string })[] = [];

  function el(tag: string, attrs?: Record<string, string>, text?: string): any {
    var node = doc.createElement(tag);
    Object.keys(attrs || {}).forEach(function (name) { node.setAttribute(name, (attrs as Record<string, string>)[name]); });
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function add(parent: any, tag: string, attrs?: Record<string, string>, text?: string): any {
    return parent.appendChild(el(tag, attrs, text));
  }
  function clear(node: any): void { while (node.firstChild) node.removeChild(node.firstChild); }
  function isObj(v: any): boolean { return !!v && typeof v === "object" && !Array.isArray(v); }
  function show(v: any): string { return typeof v === "string" ? v : JSON.stringify(v); }
  function quote(s: string): string { return "'" + s.replace(/'/g, "'\\''") + "'"; }

  function call(method: string, url: string, body: unknown, headers?: Record<string, string>): Promise<any> {
    return o.fetch(url, {
      method, credentials: "same-origin",
      headers: Object.assign({ "Accept": "application/json", "Content-Type": "application/json" }, headers),
      body: JSON.stringify(body),
    }).then(function (reply: any) {
      return reply.text().then(function (text: string) {
        var data: any = null;
        try { data = text ? JSON.parse(text) : null; } catch (e) { data = null; }
        if (!reply.ok) {
          var fallback = reply.status === 409 || reply.status === 412
            ? "Reload the page and review the changes before saving again."
            : "The server could not answer (HTTP " + reply.status + ").";
          throw new Error((data && data.error) || fallback);
        }
        return data;
      });
    });
  }

  // ---- 1. The runner command ----
  add(root, "h3", {}, "Copy look from a page");
  add(root, "p", {}, "Run the command below on your computer, then load the proposal.json it writes. Nothing is saved until you click Save.");
  var refLabel = add(root, "label", {}, "Page to copy from (address) ");
  var ref = add(refLabel, "input", { type: "url", "data-copy-reference": "", placeholder: "https://…" });
  var oursLabel = add(root, "label", {}, "Our page (address) ");
  var ours = add(oursLabel, "input", { type: "url", "data-copy-ours": "", placeholder: "https://…" });
  add(root, "p", {}, "Run this in the project's api folder. It writes proposal.json into the " + OUT + " folder:");
  var code = add(add(root, "pre", {}), "code", { "data-copy-command": "" });
  var copy = add(root, "button", { type: "button", "data-copy-command-copy": "" }, "Copy command");
  var copied = add(root, "output", { "data-copy-command-status": "" });
  function command(): void {
    var r = String(ref.value || "").trim(), u = String(ours.value || "").trim();
    code.textContent = "npm run looks:copy -- --reference " + (r ? quote(r) : "<address>") +
      " --ours " + (u ? quote(u) : "<ours>") + " --out " + OUT + " --hosts <hosts file>";
    copy.disabled = !(r && u);
    copied.textContent = "";
  }
  ref.addEventListener("input", command);
  ours.addEventListener("input", command);
  copy.addEventListener("click", function () {
    o.copyText(code.textContent).then(function () { copied.textContent = "Copied."; },
      function () { copied.textContent = "Could not copy: select the command and copy it by hand."; });
  });
  command();

  // ---- 2. Load proposal.json ----
  var fileLabel = add(root, "label", {}, "Load proposal.json ");
  var file = add(fileLabel, "input", { type: "file", accept: ".json,application/json", "data-copy-file": "" });
  var message = add(root, "p", { "data-copy-message": "", role: "status" });
  message.hidden = true;
  function say(text: string): void { message.textContent = text; message.hidden = !text; }

  // ---- 3. Rules, then exceptions ----
  var lists = add(root, "div", { "data-copy-lists": "" });
  lists.hidden = true;

  // ---- 4. Before / After preview ----
  var view = add(root, "div", { "data-copy-preview-box": "" });
  view.hidden = true;
  add(view, "h4", {}, "Preview of this section");
  add(view, "p", { "data-copy-theme-note": "" },
    "The preview shows only the exceptions. Theme rules show after Save, because the preview draws the saved theme.");
  var before = add(view, "button", { type: "button", "data-copy-preview": "before", "aria-pressed": "true" }, "Before");
  var after = add(view, "button", { type: "button", "data-copy-preview": "after", "aria-pressed": "false" }, "After");
  var previewStatus = add(view, "output", { "data-copy-preview-status": "" });
  var frame = add(view, "iframe", { "data-copy-frame": "", sandbox: "", title: "Section preview" });
  var save = add(view, "button", { type: "button", "data-copy-save": "" }, "Save");
  var status = add(view, "output", { "data-copy-status": "" });

  function shapeIssue(p: any): string {
    if (!isObj(p)) return "This file is not a look proposal.";
    if (p.version !== 1) {
      return "This proposal is version " + show(p.version) + ". This panel reads version 1 only: run the copy command again to make a new one.";
    }
    if (!isObj(p.theme) || Object.keys(p.theme).some(function (role) { return !isObj(p.theme[role]); })) {
      return "The theme rules in this proposal cannot be read.";
    }
    if (!Array.isArray(p.parts)) return "The exceptions in this proposal cannot be read.";
    for (var i = 0; i < p.parts.length; i++) {
      var x = p.parts[i];
      if (!isObj(x) || typeof x.section !== "string" || !x.section || typeof x.partType !== "string" || !x.partType ||
        typeof x.partIndex !== "number" || x.partIndex < 0 || x.partIndex % 1 !== 0 || typeof x.role !== "string" ||
        typeof x.key !== "string" || x.value === undefined || x.value === null) {
        return "Exception number " + (i + 1) + " in this proposal cannot be read.";
      }
    }
    return "";
  }
  // Only look settings: the key (without the desktop suffix) must be one the element kind's look panel offers.
  function keyLabel(role: string, key: string): string | null {
    var wide = key.length > o.desktopSuffix.length && key.slice(-o.desktopSuffix.length) === o.desktopSuffix;
    var label = kinds[role] && kinds[role].keys[wide ? key.slice(0, -o.desktopSuffix.length) : key];
    return label === undefined ? null : label + (wide ? " (wide screens)" : "");
  }
  function keyIssue(role: string, key: string): string {
    if (keyLabel(role, key) !== null) return "";
    return "\"" + key + "\" is not a look setting of the " + kinds[role].label.toLowerCase() +
      ", so this file was not loaded. Only look settings can be copied.";
  }

  function buttonChanges(p: CopyProposal): CopyChange[] {
    if (p.buttonSettings === undefined) return [];
    if (!Array.isArray(p.buttonSettings)) throw new Error("Cannot read the pinned button settings.");
    return p.buttonSettings.map(function (x, i) {
      var look = x?.button_look;
      if (x?.partType !== "ContinueButton" || typeof x.section !== "string" || !x.section ||
          !Number.isSafeInteger(x.partIndex) || x.partIndex < 0 || !isObj(look) || !Object.keys(look).length ||
          Object.entries(look).some(function ([key, value]) {
            return key === "fade" ? typeof value !== "boolean" :
              !["inset_px", "bottom_px", "max_width_px"].includes(key) || typeof value !== "number" || !Number.isSafeInteger(value) || value < 0;
          })) throw new Error("Invalid pinned button settings at buttonSettings[" + i + "].");
      return { scope: "part", targetId: x.section, part: { partType: x.partType, partIndex: x.partIndex },
        role: "button", changes: {}, button_look: look };
    });
  }

  // The runner's funnel label is a directory name. Resolve the source from its placements.
  // Compare every screen, including screens with no exceptions, before planning any writes.
  async function targetProposal(p: CopyProposal, funnel: string, get: (path: string) => Promise<any>, open?: string | null) {
    var buttons = buttonChanges(p);
    var ids = [...new Set(p.parts.map(x => x.section).concat(buttons.map(x => x.targetId)))];
    if (!ids.length || (open && ids.includes(open))) return { parts: p.parts, buttons };
    function mismatch(reason: string): never {
      var error = new Error("Copy structure mismatch. " + reason);
      error.name = "CopyStructureMismatch";
      throw error;
    }
    async function screens(id: string): Promise<string[]> {
      var reply = await get(api + "/dyn/looks-move/" + encodeURIComponent(id) + "/compare");
      if (!Array.isArray(reply?.cards)) mismatch("Cannot read the screen order.");
      return reply.cards.map((card: any) => card.section_public_id);
    }
    function tree(nodes: any[]): unknown[] {
      if (!Array.isArray(nodes) || nodes.some(node => typeof node?.type !== "string")) mismatch("Cannot read the parts of a screen.");
      return nodes.map(node => [node.type, tree(node.children || [])]);
    }
    var dest = await screens(funnel);
    if (ids.every(id => dest.includes(id))) return { parts: p.parts, buttons };
    var usage = await get(api + "/sections/" + encodeURIComponent(ids[0]!) + "/usage");
    var candidates = new Set<string>();
    for (var placement of usage?.usage?.variants || []) {
      if (placement.funnel_public_id) candidates.add(placement.funnel_public_id);
      else {
        var quote = await get(api + "/quotes/" + encodeURIComponent(placement.quote_public_id) + "/funnels");
        for (var item of quote?.items || []) candidates.add(item.public_id);
      }
    }
    var source: string[] | undefined;
    for (var candidate of candidates) {
      var order = await screens(candidate);
      if (!ids.every(id => order.includes(id))) continue;
      if (source) mismatch("More than one funnel uses the proposed screens.");
      source = order;
    }
    if (!source) mismatch("Cannot find the funnel that uses the proposed screens.");
    if (source.length !== dest.length) mismatch("The funnels have different numbers of screens.");
    var mapped = new Map<string, string>();
    for (var i = 0; i < source.length; i++) {
      var from = source[i]!, to = dest[i]!;
      var [a, b] = await Promise.all([from, to].map(id => get(api + "/sections/" + encodeURIComponent(id))));
      var left = a?.content_json?.components, right = b?.content_json?.components;
      if (!Array.isArray(left) || !Array.isArray(right) || JSON.stringify(tree(left)) !== JSON.stringify(tree(right))) {
        mismatch("Screen " + (i + 1) + " has different parts or part order.");
      }
      if (p.parts.some(x => x.section === from && !locate(b.content_json, x.partType, x.partIndex)) ||
          buttons.some(x => x.targetId === from && !locate(b.content_json, x.part!.partType, x.part!.partIndex))) {
        mismatch("Screen " + (i + 1) + " is missing a proposed part.");
      }
      mapped.set(from, to);
    }
    // Equal ordered trees preserve the part's ordinal among nodes of its type, including nested parts.
    return { parts: p.parts.map(x => ({ ...x, section: mapped.get(x.section)! })),
      buttons: buttons.map(x => ({ ...x, targetId: mapped.get(x.targetId)! })) };
  }

  function setButton(change: CopyChange, content: any): boolean {
    var node = locate(content, change.part!.partType, change.part!.partIndex);
    var dyn = node?.props?.dyn;
    if (!["bottom", "bottom_after_first"].includes(dyn?.stick?.to)) return false;
    dyn.button_look = Object.assign({}, dyn.button_look, change.button_look);
    return true;
  }

  function buttonRequest(change: CopyChange, section: any, revision?: string) {
    if (!revision) throw new Error("The section revision is missing.");
    var content = JSON.parse(JSON.stringify(section.content_json));
    if (!setButton(change, content)) {
      throw new Error("The pinned Continue button is missing from section " + change.targetId + ".");
    }
    return { method: "PATCH" as const, url: api + "/sections/" + encodeURIComponent(change.targetId),
      headers: { "If-Match": revision }, body: { content_json: content } };
  }

  function row(parent: any, attr: string, role: string, key: string, cells: string[]): any {
    var item = add(parent, "li", {});
    item.setAttribute(attr, role + " " + key);
    cells.forEach(function (text, n) { if (n) add(item, "span", {}, " · "); add(item, "span", {}, text); });
    return item;
  }
  function render(funnelId: string, buttons: CopyChange[]): void {
    clear(lists);
    add(lists, "h4", {}, "Rules for the whole funnel (theme)");
    var rules = add(lists, "ul", { "data-copy-rules": "" });
    Object.keys(proposal.theme).forEach(function (role) {
      Object.keys(proposal.theme[role]).forEach(function (key) {
        var value = proposal.theme[role][key];
        var item = row(rules, "data-copy-rule", role, key, [kinds[role].label, keyLabel(role, key) as string, show(value)]);
        add(item, "span", {}, " · ");
        // A saved theme or an old field can draw the same value without the funnel owning this key.
        var sources = kinds[role].sources;
        var same = (!sources || sources[key]?.from === "funnel") && JSON.stringify(kinds[role].values[key]) === JSON.stringify(value);
        add(item, "span", { "data-copy-compare": same ? "same" : "change" }, same ? "same" : "change");
        if (!same) pending.push({ scope: "funnel", targetId: funnelId, role, changes: { [key]: value } });
      });
    });
    if (!rules.firstChild) add(rules, "li", {}, "No theme rules.");
    add(lists, "h4", {}, "Exceptions (only where a card breaks a rule)");
    var exceptions = add(lists, "ul", { "data-copy-exceptions": "" });
    proposal.parts.forEach(function (x: any) {
      row(exceptions, "data-copy-exception", x.role, x.key, [
        "Card " + show(x.card), x.partType + " number " + (x.partIndex + 1) + " (section " + x.section + ")",
        kinds[x.role].label, keyLabel(x.role, x.key) as string, show(x.value),
      ]);
      pending.push({ scope: "part", targetId: x.section, funnelId, part: { partType: x.partType, partIndex: x.partIndex },
        role: x.role, changes: { [x.key]: x.value } });
    });
    buttons.forEach(function (change) {
      var labels: Record<string, string> = { inset_px: "Side inset", bottom_px: "Bottom inset", max_width_px: "Maximum width" };
      row(exceptions, "data-copy-button", change.role, "pin", [
        "Pinned Continue button " + (change.part!.partIndex + 1) + " (section " + change.targetId + ")",
        ...Object.entries(change.button_look!).map(([key, value]) =>
          key === "fade" ? (value ? "Fade on" : "Fade off") : labels[key] + " " + value + " px"),
      ]);
      pending.push(change);
    });
    if (!exceptions.firstChild) add(exceptions, "li", {}, "No exceptions.");
    lists.hidden = false;
    save.disabled = !pending.length;
  }

  // The partIndex-th node of partType in the section's components, in document (pre-)order (save-plan.ts locatePart).
  function locate(content: any, partType: string, partIndex: number): any {
    var seen = 0;
    function walk(list: any[]): any {
      for (var i = 0; i < list.length; i++) {
        var n = list[i];
        if (!isObj(n)) continue;
        if (n.type === partType && seen++ === partIndex) return n;
        if (Array.isArray(n.children)) { var hit = walk(n.children); if (hit) return hit; }
      }
      return null;
    }
    return walk(isObj(content) && Array.isArray(content.components) ? content.components : []);
  }
  function preview(mode: string): void {
    var token = ++previews;
    before.setAttribute("aria-pressed", String(mode === "before"));
    after.setAttribute("aria-pressed", String(mode === "after"));
    var sec = o.section();
    var content = JSON.parse(JSON.stringify(sec.content || { components: [] }));
    var drawn = 0, missing: string[] = [];
    if (mode === "after") {
      proposal.parts.forEach(function (x: any) {
        if (x.section !== sec.public_id) return;
        var node = locate(content, x.partType, x.partIndex);
        if (!node) { missing.push(x.partType + " number " + (x.partIndex + 1)); return; }
        if (!isObj(node.look)) node.look = {};
        if (!isObj(node.look[x.role])) node.look[x.role] = {};
        node.look[x.role][x.key] = x.value;
        drawn++;
      });
      for (var change of pending) {
        if (!change.button_look || change.targetId !== sec.public_id) continue;
        if (setButton(change, content)) drawn++;
        else missing.push("pinned Continue button");
      }
    }
    var body: any = { content_json: content, engine: "dyn" };
    var theme = o.themeId();
    if (theme) body.theme_id = theme;
    previewStatus.textContent = "Drawing…";
    call("POST", api + "/sections/preview", body).then(function (reply: any) {
      if (token !== previews) return;
      var p = (reply && reply.preview) || {};
      frame.srcdoc = "<!doctype html><style>" + (p.css || "") + "</style>" + (p.desktop || p.html || "");
      var note = mode === "before" ? "Before: the section as it is now."
        : drawn ? "After: " + drawn + (drawn === 1 ? " exception" : " exceptions") + " drawn on this section."
          : "After: no exception is for this section, so it looks the same as Before.";
      previewStatus.textContent = note + (missing.length ? " This section has no " + missing.join(", ") + "." : "");
    }).catch(function (error: Error) { if (token === previews) previewStatus.textContent = error.message; });
  }
  before.addEventListener("click", function () { if (proposal) preview("before"); });
  after.addEventListener("click", function () { if (proposal) preview("after"); });

  // ---- 5. Plan only after the preceding writes finish, so the next plan reads the latest section revision. ----
  save.addEventListener("click", async function () {
    if (!proposal || save.disabled) return;
    save.disabled = file.disabled = true;
    status.textContent = "Saving…";
    var wrote = false;
    try {
      for (var change of pending) {
        var plan;
        if (change.button_look) {
          var section = await o.fetch(api + "/sections/" + encodeURIComponent(change.targetId), { method: "GET", credentials: "same-origin" });
          if (!section.ok) throw new Error("Cannot read section " + change.targetId + ".");
          plan = { requests: [buttonRequest(change, await section.json(), section.headers.get("ETag"))] };
        } else plan = await call("POST", api + "/looks/plan", change);
        if (!plan?.requests?.length) throw new Error("No save requests were returned.");
        for (var req of plan.requests) {
          if (change.scope === "part" && !req.headers?.["If-Match"]) throw new Error("The section revision is missing.");
          await call(req.method, req.url, req.body, req.headers);
          wrote = true;
        }
      }
      status.textContent = "Saved — re-measure with the copy tool";
    } catch (error) {
      status.textContent = "Save stopped. " + (error as Error).message + (wrote ? " Earlier saves still apply." : "");
      file.value = "";
    } finally {
      file.disabled = false;
    }
  });

  file.addEventListener("change", function () {
    var f = file.files && file.files[0];
    if (!f || file.disabled) return;
    var token = ++loads;
    proposal = null;
    kinds = {};
    pending = [];
    status.textContent = "";
    clear(lists);
    lists.hidden = true;
    view.hidden = true;
    say("Reading " + f.name + "…");
    f.text().then(function (text: string) {
      var p: any;
      try { p = JSON.parse(text); } catch (e) { throw new Error("This file is not a proposal.json: it is not readable JSON."); }
      var issue = shapeIssue(p);
      if (issue) throw new Error(issue);
      var roles: string[] = [];
      var buttons: CopyChange[];
      Object.keys(p.theme).concat(p.parts.map(function (x: any) { return x.role; })).forEach(function (role) {
        if (roles.indexOf(role) < 0) roles.push(role);
      });
      var funnelId: string;
      return o.funnelId().then(async function (funnel) {
        if (!funnel) throw new Error("Open this section from a funnel to compare a proposal with the funnel's looks.");
        funnelId = funnel;
        var target = await targetProposal(p, funnel, path => call("GET", path, undefined), o.section().public_id);
        p.parts = target.parts;
        buttons = target.buttons;
        var reads = roles.map(function (role) {
          return call("POST", api + "/looks/plan", { scope: "funnel", targetId: funnel, role: role });
        });
        // Check that the edited funnel uses these sections, even for a pin-only proposal.
        for (var button of buttons) reads.push(call("POST", api + "/looks/plan",
          { scope: "part", targetId: button.targetId, part: button.part, funnelId: funnel }));
        return Promise.all(reads);
      }).then(function (replies: any[]) {
        if (token !== loads) return;
        var found: any = {};
        replies.forEach(function (reply, n) {
          if (!reply || reply.engine === "classic") throw new Error(o.olderEngine);
          if (n >= roles.length) return;
          var keys: any = {};
          ((reply.model && reply.model.tabs) || []).forEach(function (tab: any) {
            (tab.keys || []).forEach(function (k: any) { keys[k.key] = k.label; });
          });
          found[roles[n] as string] = { label: (reply.model && reply.model.label) || roles[n], keys: keys,
            values: reply.values || {}, sources: reply.sources };
        });
        kinds = found;
        Object.keys(p.theme).forEach(function (role) {
          Object.keys(p.theme[role]).forEach(function (key) { var bad = keyIssue(role, key); if (bad) throw new Error(bad); });
        });
        p.parts.forEach(function (x: any) { var bad = keyIssue(x.role, x.key); if (bad) throw new Error(bad); });
        proposal = p;
        say("");
        render(funnelId, buttons);
        view.hidden = false;
        preview("before");
      });
    }).catch(function (error: Error) {
      if (token !== loads) return;
      proposal = null;
      kinds = {};
      say(error.message);
    });
  });
}
