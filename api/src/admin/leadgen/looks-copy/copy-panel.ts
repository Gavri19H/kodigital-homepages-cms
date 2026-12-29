// S6 "Copy look from a page" panel (CONTRACT F3). Owner: "the editor imports it → proposes theme rules first, then
// exceptions only where a card breaks a rule → before/after comparison → nothing saved until Save".
// It shows the runner command for two addresses (it never fetches an address itself), loads proposal.json, lists the
// theme rules (same / change against the edited funnel's current look, read from POST /looks/plan), then the exceptions,
// and previews the current section Before / After through POST /sections/preview. Only Save asks for each change's
// requests and sends them in order, using the same plan route as the look panel.
// It runs in the browser: it is embedded with embedFn, so it reads nothing outside itself (fetch and the section come
// in through `o`). The DOM is typed loosely on purpose: the Worker build has no DOM types, and the test runs a fake one.
import type { LookChange } from "./save-plan";

export function copyLookPanel(root: any, o: {
  fetch(url: string, init: unknown): Promise<any>;
  /** The funnel this section is edited in (the plan route's targetId), or null. Not proposal.funnel: the runner
   *  labels the proposal with its --out folder name. */
  funnelId(): Promise<string | null>;
  /** The current section: its id and its (draft) content_json. */
  section(): { public_id: string | null; content: unknown };
  /** The Preview theme picked in the editor, or "" (the preview then draws the section's own theme). */
  themeId(): string;
  frame?(): unknown;
  saved?(apply: (content: any, id: string) => void): void;
  copyText(text: string): Promise<unknown>;
  /** The sentence an older-engine funnel shows (look-panel/panel.ts LOOK_PANEL_OLDER_ENGINE_TEXT). */
  olderEngine: string;
  /** The look shape's desktop suffix ("@desktop"). */
  desktopSuffix: string;
}): void {
  var api = "/api/admin/leadgen";
  var OUT = "looks-copy-out";
  var doc = root.ownerDocument;
  var proposal: any = null, kinds: any = {}, loads = 0, previews = 0;
  var batch: any, version = "", uncertain = false;
  function settings(): any[] { return (proposal.buttonSettings || []).concat(proposal.answerSettings || []); }
  var pending: (LookChange & { funnelId?: string })[] = [];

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
          throw Object.assign(new Error(fallback), { status: reply.status });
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
    "Compare this section with the proposed theme and its changes.");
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
    if (role === "answer_card" && /^motion\.out\.(type|duration_ms)$/.test(key)) kinds[role].keys[key] = key.endsWith("type") ? "Exit" : "Exit time";
    if (keyLabel(role, key) !== null) return "";
    return "\"" + key + "\" is not a look setting of the " + kinds[role].label.toLowerCase() +
      ", so this file was not loaded. Only look settings can be copied.";
  }

  function row(parent: any, attr: string, role: string, key: string, cells: string[]): any {
    var item = add(parent, "li", {});
    item.setAttribute(attr, role + " " + key);
    cells.forEach(function (text, n) { if (n) add(item, "span", {}, " · "); add(item, "span", {}, text); });
    return item;
  }
  function render(funnelId: string): void {
    clear(lists);
    var whole = add(lists, "details", {});
    var wholeTitle = add(whole, "summary", {});
    var count = 0;
    var rules = add(whole, "ul", { "data-copy-rules": "" });
    Object.keys(proposal.theme).forEach(function (role) {
      Object.keys(proposal.theme[role]).forEach(function (key) {
        count++;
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
    wholeTitle.textContent = "Theme rules (" + count + ")";
    var local = add(lists, "details", {});
    add(local, "summary", {}, "Card changes (" + (proposal.parts.length + settings().length) + ")");
    var exceptions = add(local, "ul", { "data-copy-exceptions": "" });
    var cards: string[] = [];
    function cardLabel(card: string): string {
      if (!/^lgs_/.test(card)) return "Card " + show(card);
      if (cards.indexOf(card) === -1) cards.push(card);
      return "Card " + (cards.indexOf(card) + 1);
    }
    proposal.parts.forEach(function (x: any) {
      row(exceptions, "data-copy-exception", x.role, x.key, [
        cardLabel(x.card), kinds[x.role].label + " " + (x.partIndex + 1), keyLabel(x.role, x.key) as string, show(x.value),
      ]);
      pending.push({ scope: "part", targetId: x.section, funnelId, part: { partType: x.partType, partIndex: x.partIndex },
        role: x.role, changes: { [x.key]: x.value } });
    });
    settings().forEach(function (x) {
      row(exceptions, "data-copy-exception", x.partType, "settings", [
        cardLabel(x.card), (x.button_look ? "Button " : "Answers ") + (x.partIndex + 1),
        x.button_look ? "Pinned button" : "Move after " + x.after_answer.delay_ms + " ms",
      ]);
    });
    if (!exceptions.firstChild) add(exceptions, "li", {}, "No exceptions.");
    lists.hidden = false;
    save.disabled = !pending.length && !settings().length;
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
  function applyDraft(content: any, id: string | null) {
    var drawn = 0, missing: string[] = [];

      settings().forEach(function (x) {
        if (x.section !== id) return;
        var n = locate(content, x.partType, x.partIndex);
        if (!n) return;
        n.props = n.props || {};
        var dyn = n.props.dyn = n.props.dyn || {};
        if (x.button_look) {
          dyn.button_look = Object.assign({}, dyn.button_look, x.button_look);
          dyn.stick = Object.assign({}, dyn.stick, { to: "bottom" });
        } else dyn.after_answer = x.after_answer;
        drawn++;
      });
      proposal.parts.forEach(function (x: any) {
        if (x.section !== id) return;
        var node = locate(content, x.partType, x.partIndex);
        if (!node) { missing.push(kinds[x.role].label + " " + (x.partIndex + 1)); return; }
        if (x.role === "answer_list" && x.key === "place.columns" && x.value === 1)
          node.design_overrides = Object.assign({}, node.design_overrides, { columns: 1 });
        if (!isObj(node.look)) node.look = {};
        if (!isObj(node.look[x.role])) node.look[x.role] = {};
        node.look[x.role][x.key] = x.value;
        drawn++;
      });
    return { drawn, missing };
  }
  function preview(mode: string): void {
    var token = ++previews;
    before.setAttribute("aria-pressed", String(mode === "before"));
    after.setAttribute("aria-pressed", String(mode === "after"));
    var sec = o.section();
    var content = JSON.parse(JSON.stringify(sec.content || { components: [] }));
    var result = mode === "after" ? applyDraft(content, sec.public_id) : { drawn: 0, missing: [] };
    var drawn = result.drawn, missing = result.missing;
    var body: any = { content_json: content, engine: "dyn", studio_canvas: true, picture_editor: true,
      section_public_id: sec.public_id, studio_funnel: batch.funnelId };
    var context = o.frame && o.frame();
    if (context) { body.frame_context = context; body.match_live = true; }
    if (mode === "after") body.copy_looks = proposal.theme;
    var theme = o.themeId();
    if (theme) body.theme_id = theme;
    previewStatus.setAttribute("role", "status");
    previewStatus.textContent = "Drawing…";
    call("POST", api + "/sections/preview", body).then(function (reply: any) {
      if (token !== previews) return;
      var p = (reply && reply.preview) || {};
      frame.srcdoc = "<!doctype html><style>body{margin:0}" + (p.css || "") + "</style>" + (p.mobile || p.desktop || p.html || "");
      var rules = Object.keys(proposal.theme).reduce((count, role) => count + Object.keys(proposal.theme[role]).length, 0);
      var note = mode === "before" ? "Before: the section as it is now."
        : "After: " + (rules || "no") + (rules === 1 ? " theme rule" : " theme rules") + " and "
          + (drawn || "no") + (drawn === 1 ? " exception" : " exceptions") + " for this section.";
      previewStatus.textContent = note + (missing.length ? " This section has no " + missing.join(", ") + "." : "");
    }).catch(function (error: Error) { if (token === previews) { previewStatus.setAttribute("role", "alert"); previewStatus.textContent = error.message; } });
  }
  before.addEventListener("click", function () { if (proposal) preview("before"); });
  after.addEventListener("click", function () { if (proposal) preview("after"); });

  // ---- 5. Plan only after the preceding writes finish, so the next plan reads the latest section revision. ----
  save.addEventListener("click", async function () {
    if (!proposal || save.disabled) return;
    save.disabled = file.disabled = true;
    status.setAttribute("role", "status"); status.textContent = "Saving…";
    try {
      var confirmed = false;
      if (uncertain) {
        var current = await call("POST", api + "/looks/plan", batch);
        confirmed = current.same;
        if (!confirmed && current.version !== version) throw { status: 412 };
      }
      if (!confirmed) await call("PUT", api + "/looks/proposal", batch, { "If-Match": version });
      uncertain = false;
      status.textContent = "Saved — re-measure with the copy tool";
      if (o.saved) o.saved(applyDraft);
    } catch (error: any) {
      uncertain = !error.status || error.status >= 500;
      status.setAttribute("role", "alert");
      if (status.style) status.style.color = uncertain ? "#8A5A00" : "#C0392B";
      status.textContent = uncertain ? "Save not confirmed. Try again." :
        error.status === 412 ? "Changes found. Reload and review." : "Not saved. Try again.";
      save.disabled = false;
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
    message.setAttribute("role", "status");
    say("Reading " + f.name + "…");
    f.text().then(function (text: string) {
      var p: any;
      try { p = JSON.parse(text); } catch (e) { throw new Error("This file is not a proposal.json: it is not readable JSON."); }
      var issue = shapeIssue(p);
      if (issue) throw new Error(issue);
      var roles: string[] = [];
      Object.keys(p.theme).concat(p.parts.map(function (x: any) { return x.role; })).forEach(function (role) {
        if (roles.indexOf(role) < 0) roles.push(role);
      });
      var funnelId: string;
      return o.funnelId().then(function (funnel) {
        if (!funnel) throw new Error("Open this section from a funnel to compare a proposal with the funnel's looks.");
        funnelId = funnel;
        return Promise.all(roles.map(function (role) {
          return call("POST", api + "/looks/plan", { scope: "funnel", targetId: funnel, role: role });
        }));
      }).then(async function (replies: any[]) {
        if (token !== loads) return;
        var found: any = {};
        replies.forEach(function (reply, n) {
          if (!reply || reply.engine === "classic") throw new Error(o.olderEngine);
          var keys: any = {};
          ((reply.model && reply.model.tabs) || []).forEach(function (tab: any) {
            (tab.keys || []).forEach(function (k: any) { keys[k.key] = k.label; });
          });
          found[roles[n] as string] = { label: (reply.model && reply.model.label) || roles[n], keys: keys,
            values: reply.values || {}, sources: reply.sources };
        });
        // Layout and motion keys can be stored even when the current
        // editor exposes their controls through the part settings.
        var names: Record<string, string> = {
          "place.columns": "Answers per row", "size.width": "Width",
          "motion.out.type": "Exit", "motion.out.duration_ms": "Exit time", "motion.out.delay_ms": "Time before exit"
        };
        ["answer_card", "answer_list"].forEach(function (role) {
          if (found[role]) found[role].keys = Object.assign({}, names, found[role].keys);
        });
        kinds = found;
        Object.keys(p.theme).forEach(function (role) {
          Object.keys(p.theme[role]).forEach(function (key) { var bad = keyIssue(role, key); if (bad) throw new Error(bad); });
        });
        p.parts.forEach(function (x: any) { var bad = keyIssue(x.role, x.key); if (bad) throw new Error(bad); });
        var planned = await call("POST", api + "/looks/plan", { proposal: p, funnelId });
        if (token !== loads) return;
        proposal = planned.proposal;
        batch = { proposal, funnelId };
        version = planned.version;
        uncertain = false;
        say("");
        render(funnelId);
        view.hidden = false;
        preview("before");
      });
    }).catch(function (error: Error) {
      if (token !== loads) return;
      proposal = null;
      kinds = {};
      message.setAttribute("role", "alert");
      say(error.message);
    });
  });
}
