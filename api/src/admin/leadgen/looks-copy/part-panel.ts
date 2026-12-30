// Embedded only in Section Studio. Keep the actual field nodes (including lazy
// widget slots) in their original tab. A disclosure belongs to the entry, so
// neither a plan reply nor a widget redraw replaces its open state.
export function partPanel(doc: any, captions: Readonly<Record<string, string>>) {
  // The last press in a row with one control. The panel may be drawn anew after it, and the focus belongs back in that row.
  let press: { key: string; at: number; row: any } | null = null;
  const gone = (event: any) => { if (press && !press.row.contains(event.target)) press = null; };
  doc.addEventListener?.("focusin", gone, true);
  doc.addEventListener?.("pointerdown", gone, true);
  const keepFocus = (key: string, row: any, pick: any) => {
    if (press?.key !== key || Date.now() - press.at > 10000) return;
    const mine = press, frame = doc.defaultView?.requestAnimationFrame?.bind(doc.defaultView);
    if (!frame) return;
    mine.row = row;
    let left = 8;
    const look = () => {
      if (press !== mine || mine.row !== row || !row.isConnected) return;
      left--;
      const active = doc.activeElement;
      // Reset hides itself while it still has the focus.
      const lost = !active || active === doc.body || row.contains(active) && !!active.closest("[hidden]");
      if (lost) {
        // The bar is drawn from the list a moment later; a row without one keeps the list itself.
        const next = pick.nextElementSibling, bar = next?.hasAttribute("data-choice-bar") ? next : null;
        const target = typeof pick === "function" ? pick()
          : bar ? bar.querySelector('[aria-pressed="true"],[aria-checked="true"]') : left < 4 ? pick : null;
        if (target) {
          target.focus({ preventScroll: true });
          if (doc.activeElement === target) return;
        }
      }
      if (left > 0) frame(look);
    };
    frame(look);
  };
  const order = ["Size", "Colour", "Corners", "Border", "Shadow", "Spacing", "Position", "More"];
  function category(name: string) {
    if (/shadow/i.test(name)) return "Shadow";
    if (/corner|radius/i.test(name)) return "Corners";
    if (/border|outline/i.test(name)) return "Border";
    if (/colour|color|background|fill|gradient|overlay|strength/i.test(name)) return "Colour";
    if (/spacing|space|padding|gap|\.pad\.|place\.(above|below|left|right)/i.test(name)) return "Spacing";
    if (/position|placement|align|offset|place\.|stick|inset/i.test(name)) return "Position";
    if (/size|width|height|weight|font|text\./i.test(name)) return "Size";
    return "More";
  }
  function fold(tab: any, name: string) {
    let box = tab.querySelector(':scope > [data-part-fold="' + name + '"]');
    if (box) return box;
    box = doc.createElement("details");
    box.className = "lg-insp-group";
    box.setAttribute("data-part-fold", name);
    const title = doc.createElement("summary");
    title.textContent = name;
    if (name === "Size") {
      const entry = tab.closest("[data-insp-entry]")?.dataset.inspEntry;
      if (entry === "part-text") title.textContent = "Width and typography";
      if (["part-choice", "part-multi-select", "part-picture-answers"].includes(entry)) title.textContent = "Dimensions and typography";
    }
    box.appendChild(title);
    const next = Array.from<any>(tab.children).find(child => order.indexOf(child.dataset.partFold) > order.indexOf(name));
    tab.insertBefore(box, next || null);
    return box;
  }
  function place(tab: any, row: any, name: string, common: boolean) {
    if (!common) fold(tab, tab.dataset.inspTab === "Style" ? category(name) : "More").appendChild(row);
    else tab.insertBefore(row, tab.querySelector(":scope > [data-part-fold]"));
  }
  function everyday(entry: string, tab: string, name: string) {
    // Keep the six answers in view. Mapping and per-answer messages remain in More.
    if (tab === "Content" && /^part-(choice|multi-select|dropdown)$/.test(entry) &&
        /^(Saves to|Saved as|Message per answer)$/i.test(name)) return false;
    if (entry === "part-rating" && name === "Value") return false;
    if (tab === "Content" && ["part-picture-answers", "part-choice"].includes(entry) && name === "Message per answer") return false;
    if (tab === "Content" && entry === "part-number" && name === "Units") return false;
    if (tab === "Content" && name === "Question label" &&
        ["part-address", "part-picture-answers", "part-number"].includes(entry)) return false;
    if (tab === "Content") return /^(Saves to|Required|Must be answered|Question label|Question|Questions|Answers|Saved as|Units|Lowest|Highest|Boxes|Address boxes|First name|Last name|Left column|Right column|Plans shown|Visitor picks|Answers come from|Asks for|Ask for|Tick box text|Headline|Subheadline|Text|Kind|Number|Picture|Show|Left picture.*|Right picture.*|Rows|Items|Inside|Slides|Steps|Fills|Starts at|Ends at|Bars|Loop words|Centre word|Value|Stars|Reviews|Timer|Message per answer|Hidden text|Stages|Offer from|Fields|.* link|Older parts|Older types|Action|Label)$/i.test(name)
      || entry === "part-zip" && name === "Placeholder";
    if (tab === "Animation") return /^(Starts|Wait|Entrance|Loop|Count up|Count up from|Count from|Count time|Count-up.*|Several numbers|Takes|Each bar takes|All bars take|Total time|Slide change|Auto-play every|Slides move|Slide change takes|Bars fill|Line draws)$/i.test(name);
    if (entry === "part-trust" && /^(Background colour|Box colour)$/.test(name)) return true;
    if (entry === "part-card") return /^(Background|Card colour|Strength|Border|Shadow|Corners|Position|Alignment)$/i.test(name);
    if (entry === "part-button") return /^(Look|Width|Position|Corners)$/i.test(name);
    if (/^part-(choice|picture-answers|multi-select|car)$/.test(entry)) return /^(Answers per row|Answer height|Answer pictures|Picture placement|Picture place)$/i.test(name)
      || entry !== "part-choice" && name === "Look";
    if (/^part-(text|headline|subheadline)$/.test(entry)) return /^(Size|Exact size|Text size|Weight|Text weight|Alignment|Text alignment|Text colour)$/i.test(name);
    if (/^part-(picture|beforeafter)$/.test(entry)) return /^(Width|Height|Exact width|Exact height|Corners)$/i.test(name);
    return /^(Look|Number size|Exact number size|Value shown|Card around it|Space between questions|Space between boxes|Height|Columns on phones|Direction|Split|Navigation|Title size|Stick to|Background|Bar colour|Ring thickness|Line shape|Area fill|Colour|Shape|Track|Star colour|Layout|Digits look|Labels|Cover colour|Pop-up buttons|Tabs look|Plans look|Summary look|Button colour|Button width|Field look|Badge look|Alignment)$/i.test(name)
      || /^part-(email|free-text)$/.test(entry) && name === "Box fill";
  }
  const contentFolds = ["Display settings", "Answer units", "Answer message"];
  function prepare(panel: any) {
    if (!panel || panel.partPrepared) return;
    panel.partPrepared = true;
    if (panel.dataset.inspEntry === "part-button") {
      const fields = panel.querySelectorAll('[data-insp-control$="/can-be-tapped"],[data-insp-control$="/wait-after-the-button-appears"]');
      if (fields.length) {
        const jump = doc.createElement("button");
        jump.type = "button";
        jump.textContent = "Button wait › Timing";
        jump.className = "studio-timing-link";
        jump.setAttribute("data-button-timing", "");
        fields[0].before(jump);
        fields.forEach((field: any) => hold(field, true));
      }
    }
    const entry = panel.dataset.inspEntry;
    const cards = { "exact-card-width": "answer_card:size.width", "exact-card-height": "answer_card:size.height",
      "minimum-answer-height": "answer_card:size.min_height" };
    const masked: Record<string, Record<string, string>> = {
      "part-choice": { ...cards, "answer-text-size": "answer_text:text.size" },
      "part-picture-answers": cards, "part-multi-select": cards,
      "part-yes-no": { "exact-card-width": cards["exact-card-width"] },
      "part-dropdown": { "box-fill": "input:box.fill.colour", "box-text-size": "input:text.size",
        "box-text-weight": "input:text.weight", corners: "input:box.corners.all" },
      "part-email": { "exact-box-height": "input:size.height", "label-size": "field_label:text.size", "label-weight": "field_label:text.weight" },
      "part-free-text": { "box-fill": "input:box.fill.colour", "box-corner-radius": "input:box.corners.all" },
      "part-highlight": { "exact-number-size": "big_number:text.size" },
    };
    panel.maskedFields = new Map();
    for (const [id, key] of Object.entries(masked[entry] || {})) {
      const field = panel.querySelector('[data-insp-control="' + entry + '/style/' + id + '"]');
      if (field) { field.partHeld = false; panel.maskedFields.set(field, key); }
    }
    panel.querySelectorAll("[data-insp-look-held]").forEach((el: any) => { el.hidden = !!el.firstElementChild?.partHeld; });
    panel.querySelector("[data-insp-look-held-note]")?.remove();
    // The Show when switch already edits dyn.hidden.
    const hide = panel.querySelector('[data-insp-control$="/hide-on-this-screen-the-text-is-kept"]');
    if (hide && panel.querySelector("[data-part-hidden]")) hold(hide, true);
    // These catalogue aliases bind exactly the same path, even on classic.
    for (const [alias, primary] of [
      ["part-scale/content/accessibility/described-for-screen-readers-as", "part-scale/content/title"],
      ["part-legal/style/links", "part-legal/style/link-colour"],
      ["part-button/style/size", "part-button/style/more-style/height"],
      ["part-highlight/style/width", "part-highlight/style/more-placement/width-in-its-row"],
    ]) {
      const row = panel.querySelector('[data-insp-control="' + alias + '"]');
      if (row && panel.querySelector('[data-insp-control="' + primary + '"]')) hold(row, true);
    }
    if (entry === "part-question-group") {
      for (const suffix of ["per-question", "show-how-many-when"]) {
        const mirror = panel.querySelector('[data-insp-control$="/' + suffix + '"]');
        if (mirror) hold(mirror, true);
      }
    }
    if (entry === "part-highlight") {
      const width = panel.querySelector('[data-insp-control$="/width-in-its-row"] .form-label');
      if (width) width.textContent = "Width";
    }
    // The canvas height widget also offers Auto and Custom. Use it in
    // place of the three-step field, keeping the latter for plan matching.
    const height = panel.querySelector('[data-insp-control$="/more-style/height"]');
    const steps = panel.querySelector('[data-insp-control$="/style/answer-height"],[data-insp-control$="/style/box-height"]');
    if (height && steps && height.querySelector('[data-insp-widget-slot="r6-m04"]')) {
      const label = height.querySelector(".form-label");
      label.textContent = steps.querySelector(".form-label").textContent;
      (steps.closest("[data-insp-look-held]") || steps).before(height.closest("[data-insp-look-held]") || height);
      steps.heightWidget = height;
      hold(steps, true);
    }
    for (const tab of panel.querySelectorAll("[data-insp-tab]")) {
      const type = tab.dataset.inspTab;
      if (type === "Show when") continue;
      if (type === "Animation" && entry === "part-create-account") {
        for (const [suffix, caption] of [["extra-wait-before-it-starts", "Wait"], ["starts", "Starts"]]) {
          const field = tab.querySelector('[data-insp-control$="/' + suffix + '"]');
          if (!field) continue;
          const title = field.querySelector(".form-label");
          if (title) title.textContent = caption;
          tab.prepend(field);
        }
      }
      const line = type === "Animation" && !/^part-(sticky|popup|exit-offer|create-account)$/.test(entry) && tab.querySelector(":scope > [data-part-timing]");
      if (line) tab.prepend(line);
      const after = tab.querySelector(':scope > [data-insp-group$="/after"]');
      const advanced = after?.querySelector(':scope > [data-insp-group$="/advanced"]');
      const required = after?.querySelector('[data-insp-control$="/must-be-answered"]');
      if (required) after.before(required);
      // The two generic Style groups contain ordinary fields. Sort those
      // into the same disclosures as the exact look fields.
      if (type === "Style") for (const group of tab.querySelectorAll(':scope > [data-insp-group$="/more-placement"],:scope > [data-insp-group$="/more-style"]')) {
        for (const child of Array.from<any>(group.children)) if (child.tagName !== "SUMMARY") group.before(child);
      }
      for (const row of Array.from<any>(tab.children)) {
        const control = row.matches("[data-insp-look-held]") ? row.firstElementChild : row;
        if (!control?.matches("[data-insp-control],[data-insp-group]") || row === after) continue;
        // Tools can add buttons to the caption after population.
        const caption = control.querySelector(":scope > .form-label,:scope > label > .form-label,:scope > summary");
        const name = (caption?.firstChild?.textContent || "").trim();
        if (control === steps && steps.heightWidget) continue;
        if (type === "Content" && contentFolds.includes(name)) {
          control.open = false;
          continue;
        }
        if (entry === "part-name" && /^(First name|Last name)$/.test(name)) {
          const label = control.querySelector('[data-insp-control$="/label"]');
          if (label) {
            label.querySelector(".form-label").firstChild.textContent = name;
            row.before(label);
            control.open = false;
            fold(tab, "More").appendChild(row);
            continue;
          }
        }
        const fieldId = control.dataset.inspControl;
        const common = everyday(entry, type, name)
          || ["part-car/style/answers-per-row", "part-car/style/on-phones", "part-trust/content/badges", "part-trust/style/box-colour"].includes(fieldId)
          || /\/(how-it-appears|keeps-drawing-attention|text|first-name|last-name|count-up-when-shown|left-column|right-column|plans-shown|visitor-picks)$/.test(control.dataset.inspGroup || control.dataset.inspControl);
        if (common && control.tagName === "DETAILS" && /^(Answer pictures|Units)$/.test(name)) {
          const keep = name === "Units" ? "Units" : "Place";
          for (const child of Array.from<any>(control.children)) {
            if (child.tagName === "SUMMARY" || child.querySelector(".form-label")?.textContent === keep) continue;
            place(tab, child, name, false);
          }
        }
        if (control.tagName === "DETAILS") control.open = common;
        if (after && name === "Action settings") {
          control.open = true;
          after.querySelector("summary").after(row);
        }
        else if (entry === "part-grid" && /\/columns-on-(phones|tablets|desktop)$/.test(control.dataset.inspControl || "")) {
          fold(tab, "Columns").appendChild(row);
        } else if (entry === "part-button" && name === "Corners") {
          if (caption) caption.firstChild.textContent = "All corners";
          fold(tab, "Corners").appendChild(row);
        } else if (!common) place(tab, row, name, false);
      }
      if (type === "Content") {
        if (entry === "part-rating") {
          const avatar = tab.querySelector('[data-insp-control$="/avatar-shows"]');
          const value = tab.querySelector('[data-insp-control$="/value"]');
          if (avatar && value) avatar.after(value);
        }
        const more = tab.querySelector(':scope > [data-part-fold="More"]');
        for (const name of contentFolds) {
          const group = Array.from<any>(tab.querySelectorAll("[data-insp-group]")).find(g => g.querySelector("summary")?.textContent === name);
          if (group) {
            group.open = false;
            tab.insertBefore(group, more);
          }
        }
      }
      if (after) { after.open = false; tab.appendChild(after); }
      if (advanced) { advanced.open = false; tab.appendChild(advanced); }
      // Before a plan arrives (and on classic), keep the named step with
      // its pixel field. Neither binding moves inside the other's control.
      if (type === "Style") for (const [step, pixels] of [
        ["size", "exact-size"], ["answer-text-size", "exact-answer-text-size"],
        ["answer-height", "exact-card-height"], ["number-size", "exact-number-size"],
      ] as const) {
        const field = (suffix: string) => tab.querySelector('[data-insp-control="' + entry + '/style/' + suffix + '"]');
        const named = field(step)?.heightWidget || field(step), exact = field(pixels);
        if (!named || !exact) continue;
        const owner = (node: any) => node.closest("[data-insp-look-held]") || node;
        owner(named).after(owner(exact));
        exact.setAttribute("data-part-pixels", "");
        if (pixels === "exact-card-height") {
          const label = exact.querySelector(".form-label");
          if (label) {
            label.hidden = false;
            label.textContent = "Card height";
          }
        }
      }
    }
  }
  function hold(field: any, permanent = false) {
    if (field.partHeld === false) return;
    let box = field.parentElement;
    if (!box.hasAttribute("data-insp-look-held")) {
      box = doc.createElement("div");
      box.setAttribute("data-insp-look-held", "");
      field.before(box);
      box.appendChild(field);
    }
    box.hidden = true;
    if (!permanent) held.push(box);
  }
  const held: any[] = [], moved: any[] = [], restore: (() => void)[] = [];
  function release(keepMaskFor?: any) {
    restore.splice(0).forEach(putBack => putBack());
    held.splice(0).forEach(box => {
      if (keepMaskFor?.maskedFields?.has(box.firstElementChild)) held.push(box);
      else box.hidden = false;
    });
    moved.splice(0).forEach(row => row.remove());
  }
  function active() {
    const panel = doc.querySelector?.('[data-builder-studio] [data-insp-entry^="part-"]:not([hidden])');
    if (!panel?.dataset?.inspEntry) return null;
    prepare(panel);
    // The older field and the list or bar made from it are read out by the name they are shown with. Its box is filled later.
    for (const [older, name] of [["How it appears", "Entrance"], ["Keeps drawing attention", "Loop"]])
      panel.querySelectorAll('[data-insp-tab="Animation"] [aria-label="' + older + '"]').forEach((el: any) => el.setAttribute("aria-label", name));
    return panel;
  }
  function reveal(key: string) {
    const row = moved.find(r => r.dataset.lookKey === key.split("@")[0]);
    if (!row) return;
    const panel = row.closest("[data-insp-entry]");
    panel.querySelector('[data-insp-tab-btn="' + row.closest("[data-insp-tab]").dataset.inspTab + '"]')?.click();
    for (let el = row.parentElement; el !== panel; el = el.parentElement) if (el.tagName === "DETAILS") el.open = true;
    const desktop = row.querySelector("[data-look-desktop]");
    if (desktop && key.endsWith("@desktop") !== (desktop.getAttribute("aria-pressed") === "true")) desktop.click();
    row.scrollIntoView?.({ block: "nearest" });
  }
  // A weight, for example, is mapped as a number but also has named
  // shortcuts. Let the shell draw and update both from that same number.
  function shortcuts(panel: any, data: any, look?: Record<string, Record<string, unknown>>) {
    for (const [field, target] of panel.maskedFields || []) {
      const [role, key] = target.split(":");
      if (look?.[role]?.[key] == null && !data.inheritedKeys?.includes(target)) continue;
      field.partHeld = true;
      hold(field);
      restore.push(() => { field.partHeld = false; });
    }
    // Some old editors supply a relative choice or a separate pixel value
    // without a reversible map. Keep their handlers next to the exact field.
    const controls = data.controls ??= [];
    // Keep one preset together with its exact editor when several mapped
    // controls for this role write only that same key.
    for (const tab of data.model.tabs) {
      // A phone-only preset has no exact row to take over its source.
      // Keep the part's own conditional chips, which also write the phone map.
      tab.presets = tab.presets.filter((p: any) => {
        const source = controls.find((m: any) => m.id === p.control);
        return !source?.keys.length || !source.keys.every((k: string) => k.endsWith("@phone")) ||
          !panel.querySelector('[data-insp-control="' + p.control + '"] [data-insp-option]');
      });
      const corners = tab.presets.filter((p: any) => p.options.some((o: any) => Object.hasOwn(o.values, "box.corners.all"))
        && p.options.every((o: any) => Object.keys(o.values).every(k => k === "box.corners.all")));
      const primary = corners.find((p: any) => p.control === panel.dataset.inspEntry + "/style/corners") || corners[0];
      if (!primary || !tab.keys.some((k: any) => k.key === "box.corners.all")) continue;
      primary.field = "box.corners.all";
      for (const other of corners) if (other !== primary) {
        for (const choice of other.options) if (!primary.options.some((o: any) => o.values[primary.field] === choice.values[primary.field])) primary.options.push(choice);
      }
      tab.presets = tab.presets.filter((p: any) => !corners.includes(p) || p === primary);
    }
    function beside(entry: string, role: string, suffix: string, key: string) {
      const id = entry + "/style/" + suffix;
      if (panel.dataset.inspEntry === entry && data.role === role && !controls.some((m: any) => m.id === id))
        controls.push({ id, keys: [key], compound: true });
    }
    beside("part-email", "field_label", "label-size", "text.size");
    beside("part-email", "field_label", "label-weight", "text.weight");
    beside("part-highlight", "big_number", "number-size", "text.size");
    if (panel.dataset.inspEntry === "part-text" && controls.some((m: any) => m.id === "part-text/style/size"))
      beside("part-text", data.role, "weight", "text.weight");
    beside("part-highlight", "big_number", "exact-number-size", "text.size");
    for (const map of controls) {
      if (!map.choices?.length) continue;
      const key = map.keys[0];
      const tab = data.model.tabs.find((t: any) => t.keys.some((k: any) => k.key === key && k.control.kind === "number"));
      if (!tab || tab.presets.some((p: any) => p.field === key)) continue;
      const label = panel.querySelector('[data-insp-control="' + map.id + '"] .form-label')?.textContent;
      if (label) tab.presets.push({ control: map.id, label, field: key,
        options: map.choices.map((c: any) => ({ label: c.label, values: { [key]: c.value } })) });
    }
    // An enum and its named shortcuts are one choice. Include any values
    // offered only by the exact list (e.g. Justify) in the same bar/list.
    for (const tab of data.model.tabs) for (const preset of tab.presets) {
      // The shell's empty preset clears the border keys together. Forwarding Theme to the
      // original instead leaves a touched clear that the inspector replays on the next pick.
      if (preset.options.some((o: any) => Object.hasOwn(o.values, "box.border.colour")) &&
          !preset.options.some((o: any) => o.label === "Theme") &&
          panel.querySelector('[data-insp-control="' + preset.control + '"] [data-insp-option="Theme"]')) {
        preset.options.push({ label: "Theme", values: {} });
      }
      const key = preset.field;
      const exact = tab.keys.find((k: any) => k.key === key);
      // The unit list already offers every named gap as well as exact px.
      // Keep the list and its number field together, without a second pick.
      if (key === "place.gap" && exact?.control.kind === "switch" &&
          preset.options.every((o: any) => Object.keys(o.values).length === 1 &&
            exact.control.alts.some((a: any) => a.options?.includes(o.values[key])))) preset.useUnits = true;
      if (exact?.control.kind !== "select" || !preset.options.every((o: any) => Object.keys(o.values).length <= 1)) continue;
      for (const value of exact.control.options) {
        if (preset.options.some((o: any) => o.values[key] === value)) continue;
        const name = value === "center" ? "Centre" : value.replace(/_/g, " ");
        preset.options.push({ label: name.charAt(0).toUpperCase() + name.slice(1), values: { [key]: value } });
      }
      preset.singleChoice = true;
    }
  }
  function arrange(panel: any, host: any, data: any) {
    const entry = panel.dataset.inspEntry;
    const style = panel.querySelector('[data-insp-tab="Style"]');
    const animation = panel.querySelector('[data-insp-tab="Animation"]');
    const previousRoles = data.previousRoles || new Set<string>();
    const keys = new Map<string, any>(), presets = new Map<string, any>();
    const rows = host.querySelectorAll("[data-look-key],[data-look-preset]");
    for (const row of rows) {
      if (row.dataset.lookKey) for (const key of (row.dataset.lookEditing || row.dataset.lookKey).split(" ")) keys.set(key, row);
      if (row.dataset.lookPreset) presets.set(row.dataset.lookPreset, row);
    }
    // These elements draw no words themselves; in a list the mark follows the card's size. A value of its own stays, to be reset.
    const idle = new Set<any>(), element = entry + " " + data.role;
    const card = /^part-(multi-select|picture-answers) answer_card$/.test(element);
    // Rows of the same name that do another job: the older fields for the answers' words stay.
    const otherJob = new Set(card ? ["text.size", "text.scale", "text.colour"] : []);
    if (card ? !data.mark : ["part-slider slider", "part-picture picture", "part-in-page-progress slot", "part-in-page-progress progress_track"].includes(element))
      for (const key of ["text.size", "text.scale"]) {
        if (!keys.has(key) || ["", "@phone", "@desktop"].some(width => data.values[key + width] !== undefined)) continue;
        idle.add(keys.get(key));
        keys.delete(key);
      }
    const original = (id: string) => {
      const field = panel.querySelector('[data-insp-control="' + id + '"]');
      return field?.heightWidget || field;
    };
    const pixels = (suffix: string) => original(entry + "/style/" + suffix)?.querySelector('input[type="number"]')?.value;
    // An older exact value can be outside the look's keys.
    const exactHeight = () => pixels("exact-card-height") || pixels("minimum-answer-height") || pixels("exact-box-height")
      || data.values["size.height"] != null || data.values["size.min_height"] != null;
    if (entry === "part-highlight" && data.role === "big_number") {
      const size = original(entry + "/style/number-size");
      const row = keys.get("text.size");
      if (size && row) {
        row.partSync = () => {
          const typed = pixels("exact-number-size");
          const selected = size.querySelector('[data-insp-option][aria-pressed=true]');
          if (!typed || !selected) return;
          const cfg = size.querySelector('[data-insp-widget-slot="r6-p05"]')?.p05?.ctx.config;
          if (cfg?.exact.px[cfg.choices[selected.dataset.inspOption]] !== Number(typed))
            selected.setAttribute("aria-pressed", "false");
        };
        row.partSync();
      }
    }
    const single = new Set<any>(); // older fields that stand behind the one control of a Text
    function attachShortcut(field: any, exact: any) {
      if (single.has(field) || field.partHeld) return;
      const marker = doc.createComment("original field");
      const owner = field.parentElement.hasAttribute("data-insp-look-held") ? field.parentElement : field;
      owner.before(marker);
      exact.appendChild(owner);
      const number = field.querySelector('input[type="number"][data-insp-input]');
      // The original pixel field may have a different range. If it
      // supplied the current value, let it keep collecting until cleared.
      const numeric = number && field.dataset.inspType === "num";
      field.setAttribute("data-part-shortcut", numeric ? (number.value ? "original" : "empty") : "choices");
      restore.push(() => { marker.replaceWith(owner); field.removeAttribute("data-part-shortcut"); });
    }
    const names = new Map<any, string>();
    for (const tab of data.model.tabs) for (const preset of tab.presets) {
      if (preset.useUnits) {
        const bar = presets.get(preset.control)?.querySelector('[data-look-control="chips"]');
        if (bar) bar.style.setProperty("display", "none", "important");
      }
      if (preset.singleChoice) presets.get(preset.control)?.setAttribute("data-single-choice", "");
    }
    // Do not bring a second copy of a mapped field back into the same
    // fold on a role change. Its own role supplies the stored value, exact
    // editor, desktop twin and reset. Leave unmapped legacy controls alone.
    const available = new Set(Array.from<any>(panel.querySelectorAll("[data-here-role] option")).map(o => o.value));
    for (const map of data.otherControls || []) {
      const field = original(map.id);
      if (!available.has(map.role) || !field?.closest("[data-part-fold]")) continue;
      if (map.keys.some((key: string) => keys.has(key) && !otherJob.has(key) && ["box.border.width", "box.border.colour",
          "text.size", "text.line_height", "text.colour", "box.corners.all"].includes(key))) hold(field);
    }
    // Use one alignment list. The legacy layout buttons supply the
    // selection until an explicit element or desktop override takes over.
    if ((entry === "part-card" && data.role === "info_card") ||
        /^part-(choice|multi-select|picture-answers|picture|car|button)$/.test(entry)) {
      const field = original(entry + "/style/more-placement/alignment") || original(entry + "/style/more-style/alignment") ||
        original(entry + "/style/alignment");
      const row = keys.get("place.align");
      if (field && row && !presets.has(field.dataset.inspControl) && field.querySelector("[data-insp-option]")) {
        const sync = () => {
          const select = row.querySelector("select");
          if (!select || select.partOptions) return;
          select.partOptions = true;
          const buttons = new Map<string, any>();
          for (const option of select.options) {
            const word = ({ start: "Left", center: "Centre", end: "Right" } as Record<string, string>)[option.value];
            if (!word) continue;
            option.textContent = word;
            const button = field.querySelector('[data-insp-option="' + word + '"]');
            if (button) buttons.set(option.value, button);
          }
          if (row.dataset.lookEditing.endsWith("@desktop") || row.querySelector("[data-here-dot]")) return;
          for (const [value, button] of buttons) if (button.getAttribute("aria-pressed") === "true") select.value = value;
          if (entry !== "part-card") return;
          select.addEventListener("change", (event: any) => {
            const button = buttons.get(select.value);
            if (!button) return;
            event.stopImmediatePropagation();
            button.click();
          }, true);
        };
        row.partSync = sync;
        row.querySelector("[data-look-desktop]")?.addEventListener("click", sync);
        sync();
        hold(field);
      }
    }
    const compact: Record<string, string> = {
      "text.balance": "Balance lines", "place.left": "Left space", "place.right": "Right space",
      "box.shadow.x": "Horizontal offset", "box.shadow.y": "Vertical offset",
      "motion.in.duration_ms": "Entrance time", "motion.loop.duration_ms": "Loop time",
      "motion.count.duration_ms": "Count-up time", "motion.in.stagger_ms": "Item gap",
    };
    // These parts' looks lie on an element inside them, and a visitor's page plays the part's own box alone (l5/client/motion.ts).
    const inner = /^part-(name|address|amount|table|iconlist|trust|story|get-app|car|contact)$/.test(entry);
    // A pinned bar's look also moves it when it sticks (l3/client/stick.ts), so it keeps its two places.
    const pinned = entry === "part-sticky" || data.role === "pinned_bar";
    // The older field belongs to the part itself: beside an element that is not the part, the look has a place of its own.
    const apart = pinned || !data.own;
    // The older horizontal slide is distinct from the vertical look slide.
    // Keep that action, and the original default, in the same entrance list.
    for (const [key, suffix, name] of [
      ["motion.in.type", "how-it-appears", "Entrance"],
      ["motion.loop.effect", "keeps-drawing-attention", "Loop"],
    ] as const) {
      const row = keys.get(key), field = original(entry + "/animation/" + suffix);
      if (inner || !row || !field?.querySelector("[data-insp-option]")) continue;
      names.set(row, name);
      const themed = data.grey?.[key] != null, reset = row.querySelector("[data-look-reset]");
      const onDesktop = () => row.dataset.lookEditing.endsWith("@desktop");
      // A choice has two places: the look and the older field. Only one may hold it, else the look wins for the visitor.
      let look = false, moving = false;
      const none = field.querySelector('[data-insp-option="Funnel default"],[data-insp-option="No"]');
      const older = () => Array.from<any>(field.querySelectorAll('[data-insp-option][aria-pressed="true"]')).some(b => b !== none);
      const write = (button: any) => {
        if (!button || button.getAttribute("aria-pressed") === "true") return;
        button.click();
        data.join?.(); // what the look then takes or gives back is the same Undo step
      };
      const empty = () => { if (!apart && older()) write(none); };
      const mark = () => {
        if (apart) return;
        const dot = row.querySelector("[data-here-dot]"), held = look || older();
        reset.hidden = !held;
        if (!held) dot?.remove();
        else if (!dot) {
          const extra = doc.createElement("span");
          extra.setAttribute("data-here-dot", "");
          extra.setAttribute("title", "Different here");
          extra.textContent = "●";
          row.prepend(extra);
        }
      };
      const sync = () => {
        const select = row.querySelector("select");
        if (!select || select.partOptions) return;
        select.partOptions = true;
        select.setAttribute("aria-label", name);
        select.style.setProperty("color", "#1A1F36", "important");
        look = !reset.hidden; // the shell has just drawn it, for the look alone
        // Slide plays as Fade up, Scale as Pop, and None beside No only says something against a loop from elsewhere.
        const twice = pinned ? [] : key === "motion.in.type" ? ["slide", "scale"]
          : onDesktop() || themed && data.grey[key] !== "none" ? [] : ["none"];
        for (const option of Array.from<any>(select.options)) {
          if (twice.includes(option.value) && select.value !== option.value) { option.remove(); continue; }
          const word = option.textContent;
          if (option.value) option.textContent = word.charAt(0).toUpperCase() + word.slice(1);
        }
        if (onDesktop()) return;
        const shortcuts = new Map<string, any>();
        for (const button of field.querySelectorAll("[data-insp-option]")) {
          const text = button.dataset.inspOption;
          let value = text.toLowerCase().replace(/ /g, "_");
          if (text === "Slide in") {
            if (themed && !pinned) continue; // the theme's look would play instead
            const extra = doc.createElement("option");
            extra.value = value;
            extra.textContent = text;
            select.insertBefore(extra, !pinned && Array.from<any>(select.options).find(o => o.value === "pop") || null);
          } else if (text === "Funnel default" || text === "No") {
            value = "";
            if (!themed) select.options[0].textContent = text;
          }
          shortcuts.set(value, button);
          if (!look && !themed && button.getAttribute("aria-pressed") === "true") select.value = value;
        }
        mark();
        select.addEventListener("change", (event: any) => {
          const value = select.value, button = shortcuts.get(value);
          if (!button || (value !== "slide_in" && (look || themed))) {
            empty();
            look = !!value;
            return; // the shell writes the look
          }
          event.stopImmediatePropagation();
          write(button);
          if (look) {
            moving = true;
            reset.click();
            moving = look = false;
          }
          mark();
        }, true);
      };
      reset.addEventListener("click", () => {
        if (moving || apart || onDesktop()) return;
        empty();
        look = false;
        row.querySelector("select").value = "";
        mark();
      }, true);
      row.querySelector("[data-look-desktop]")?.addEventListener("click", sync);
      row.partSync = sync;
      sync();
      hold(field);
    }
    // A Text shows one control for each setting: the look's value and the older field stand behind one list or bar.
    // What the visitor sees decides what it says; a choice is stored in one place and the other is given back.
    function oneControl(key: string, name: string, wordId: string, numberId: string) {
      const row = keys.get(key), words = wordId && original(entry + "/style/" + wordId);
      const number = numberId && original(entry + "/style/" + numberId);
      if (!row || wordId && !words || numberId && !number) return;
      names.set(row, name);
      for (const field of [words, number]) if (field) { single.add(field); hold(field); }
      row.setAttribute("data-one-control", "");
      const holder = row.querySelector("[data-look-input]"), reset = row.querySelector("[data-look-reset]");
      const direct = key === "text.weight" || key === "text.font"; // every word is a value of the look
      const weights: [string, string][] = [["100", "Thin"], ["200", "Extra light"], ["300", "Light"], ["400", "Regular"], ["500", "Medium"],
        ["600", "Semi-bold"], ["700", "Bold"], ["800", "Extra bold"], ["900", "Black"]];
      const first = key === "text.size" || key === "text.weight" ? "Role" : key === "text.font" ? "Theme"
        : key === "text.line_height" ? "Not set" : key === "size.min_height" ? "Auto" : "Full";
      const pick = doc.createElement("select");
      pick.setAttribute("aria-label", name);
      // Beside the holder, not in it: the bar drawn for this list stays while the shell's own fields in the holder are hidden.
      holder.before(pick);
      row.querySelector(':scope > [data-look-control="chips"]')?.remove(); // the preset's words: the same setting again
      const onDesktop = () => row.dataset.lookEditing.includes("@desktop");
      const stored = () => data.values[key + (onDesktop() ? "@desktop" : "")];
      const box = () => holder.querySelector("input");
      const own = () => holder.querySelector("select");
      const buttons = () => words ? Array.from<any>(words.querySelectorAll("[data-insp-option]")) : [];
      const custom = (b: any) => b.dataset.inspOption.startsWith("Custom");
      const pressed = () => buttons().find(b => b.getAttribute("aria-pressed") === "true" && b.dataset.inspOption !== first);
      const olderBox = () => (number || words)?.querySelector('input[type="number"]');
      const olderNumber = () => number ? olderBox().value : pressed() && custom(pressed()) ? olderBox()?.value || "" : "";
      // The look's value may only be read out of the older field. That is the phone's: a change on the computer leaves it.
      let old = data.sources?.[key]?.from === "old", look = false, moving = false, asked = "", seen: any = null;
      const fire = (field: any, value: string) => {
        field.value = value;
        field.dispatchEvent(new doc.defaultView.Event("change", { bubbles: true }));
      };
      const slotName = '[data-insp-widget-slot="r6-m05"]';
      const widthSlot: any = key === "size.max_width" && words
        ? words.closest(slotName) || words.querySelector(slotName) : null;
      // At Save the older field's word moves into the look, which then holds that word and no number.
      const lookWord = () => {
        if (key !== "size.min_height" && key !== "size.max_width" || box()?.value) return "";
        const value = stored(), list = own(), option = list?.selectedOptions[0];
        if (typeof value !== "string" || list?.value && list.value !== value && !unitOf(option)) return "";
        const words: Record<string, string> = { s: "Small", small: "Small", m: "Medium", medium: "Medium",
          l: "Large", large: "Large", full: "Full", auto: "Auto" };
        return Object.hasOwn(words, value) ? words[value] : "";
      };
      // The older field takes a word, or gives back what it holds. What the look then writes is the same Undo step.
      const olderTakes = (word: string) => {
        const write = () => {
          if (number && olderBox().value) { fire(olderBox(), ""); data.join?.(); }
          if (widthSlot && word === first) {
            // Its own word Full would be stored, and win over the look at Save: the field is emptied instead.
            const held = widthSlot.r6m05;
            if (held.width !== undefined || held.edge) { widthSlot.setPicturePixels(undefined); data.join?.(); }
            return;
          }
          const button = buttons().find(b => b.dataset.inspOption === word);
          if (button && button.getAttribute("aria-pressed") !== "true") { button.click(); data.join?.(); }
        };
        if (data.oneStep) data.oneStep(write); else write();
      };
      const lookGives = () => {
        if (!look && !old && !asked) return;
        moving = true;
        reset.click();
        moving = look = false;
        if (!onDesktop()) old = false;
      };
      const unitOf = (option: any) => option.value.startsWith("a:") ? option.textContent.trim().replace(/^x$/, "×") : "";
      const counts = () => {
        const word = onDesktop() ? null : pressed(), older = word && !custom(word) ? word.dataset.inspOption : "";
        if (asked) return "unit:" + asked;
        if (look && !(old && older && !onDesktop())) {
          const held = lookWord();
          if (held) return held === first ? "" : "older:" + held;
          if (key === "size.min_height") return "unit:px";
          const list = own(), option = list?.selectedOptions[0];
          if (!direct && option && unitOf(option)) return "unit:" + unitOf(option);
          return "look:" + ((list || box())?.value || stored() || "");
        }
        if (older) return key === "text.weight" ? "look:" + weights.find(w => w[1] === older)?.[0] : "older:" + older;
        if (!onDesktop() && (word || olderNumber())) return key === "text.line_height" ? "unit:×" : "unit:px";
        return "";
      };
      const mark = () => {
        if (onDesktop()) return;
        const dot = row.querySelector("[data-here-dot]"), held = !!(look || pressed() || olderNumber());
        reset.hidden = !held;
        if (!held) dot?.remove();
        else if (!dot) {
          const extra = doc.createElement("span");
          extra.setAttribute("data-here-dot", "");
          extra.setAttribute("title", "Different here");
          extra.textContent = "●";
          row.prepend(extra);
        }
      };
      const sync = () => {
        const drawn = holder.firstElementChild;
        if (drawn !== seen) { seen = drawn; look = !reset.hidden; } // the shell has just drawn it, for the look alone
        const value = counts();
        let hint = first;
        if (!value && entry === "part-text" && (key === "text.size" || key === "text.weight")) {
          const frame = doc.getElementById("lg-studio-canvas-frame")?.contentDocument;
          const part = frame?.querySelector('[data-question-id="' + doc.defaultView.CSS.escape(data.qid) + '"]');
          const leaf = part?.querySelector(".lg-text-body,h1,h2,h3,p") || part;
          const style = leaf && frame.defaultView.getComputedStyle(leaf);
          if (style) hint += " (" + (key === "text.size" ? parseFloat(style.fontSize) + " px" : style.fontWeight) + ")";
        }
        const options: [string, string][] = [["", hint]];
        if (!onDesktop() && key !== "text.weight") for (const b of buttons())
          if (!custom(b) && b.dataset.inspOption !== first) options.push(["older:" + b.dataset.inspOption, b.dataset.inspOption]);
        if (key === "text.weight") for (const [weight, word] of weights) options.push(["look:" + weight, word]);
        else if (key === "text.size") for (const unit of ["px", "rem", "em"]) options.push(["unit:" + unit, unit]);
        else if (key === "size.min_height") options.push(["unit:px", "px"]);
        else {
          const units: [string, string][] = [];
          for (const option of own()?.options || []) {
            if (!option.value) continue;
            if (!direct && unitOf(option)) { units.push(["unit:" + unitOf(option), unitOf(option)]); continue; }
            const word = option.textContent.trim();
            // Without a width from elsewhere None is the same as Full.
            if (word.toLowerCase() === "none" && data.grey?.[key] == null && value !== "look:" + option.value) continue;
            options.push(["look:" + option.value, word.charAt(0).toUpperCase() + word.slice(1)]);
          }
          options.push(...units);
        }
        if (!options.some(o => o[0] === value)) options.push([value, value.slice(value.indexOf(":") + 1)]);
        if (Array.from<any>(pick.options).map(o => o.value + o.textContent).join("|") !== options.map(o => o.join("")).join("|")) {
          pick.replaceChildren(...options.map(([v, word]) => {
            const option = doc.createElement("option");
            option.value = v;
            option.textContent = word;
            return option;
          }));
        }
        pick.value = value;
        const unit = value.startsWith("unit:"), input = box();
        for (const child of holder.children) child.hidden = !(unit && input && child.contains(input));
        for (const other of holder.querySelectorAll('select,[data-look-control="chips"]')) other.hidden = true;
        if (input) {
          input.hidden = !unit;
          if (unit && !look && !asked && !input.value) {
            const n = olderNumber();
            if (n) input.value = key === "text.line_height" ? String(Number(n) / 100) : n;
          }
        }
        mark();
      };
      pick.addEventListener("input", (event: any) => event.stopPropagation());
      const pressedHere = () => {
        press = { key, at: Date.now(), row };
        keepFocus(key, row, pick);
      };
      pick.addEventListener("change", (event: any) => {
        event.stopPropagation();
        pressedHere();
        const value = pick.value, at = value.indexOf(":"), kind = value.slice(0, at), word = value.slice(at + 1);
        if (kind === "unit") {
          asked = word;
          const list = own();
          if (list) {
            const option = Array.from<any>(list.options).find(o => unitOf(o) === word);
            if (option && list.value !== option.value) fire(list, option.value);
          } else if (!look && box()) box().value = "";
          sync();
          box()?.focus();
          return;
        }
        if (kind === "look") {
          if (!onDesktop()) {
            olderTakes(first);
            old = false;
          }
          asked = "";
          fire(own() || box(), word);
        } else {
          if (!onDesktop()) olderTakes(kind ? word : first);
          lookGives();
          asked = "";
        }
        sync();
      });
      // A number typed goes to the look; the older field gives its own back first.
      row.addEventListener("change", (event: any) => {
        const input = event.target;
        if (input !== box() || direct || !input.value || !input.checkValidity()) return;
        if (!onDesktop()) {
          olderTakes(first);
          old = false;
        }
        asked = "";
      }, true);
      reset.addEventListener("click", () => {
        if (moving) return;
        pressedHere();
        asked = "";
        if (!onDesktop()) {
          olderTakes(first);
          old = false;
        }
      }, true);
      reset.addEventListener("click", () => { if (!moving) sync(); });
      row.querySelector("[data-look-desktop]")?.addEventListener("click", () => { pressedHere(); asked = ""; sync(); });
      row.partSync = sync;
      restore.push(() => {
        const bar = pick.nextElementSibling;
        if (bar?.hasAttribute("data-choice-bar")) bar.remove();
        pick.remove();
      });
      sync();
      keepFocus(key, row, pick);
    }
    if (entry !== "part-text" && keys.has("text.weight"))
      oneControl("text.weight", "Text weight", "", "");
    if (entry === "part-text" && data.kind) {
      oneControl("text.size", "Text size", "size", "exact-size");
      oneControl("text.weight", "Weight", "weight", "");
      oneControl("text.font", "Font", "font", "");
      oneControl("text.line_height", "Line height", "", "line-height");
      oneControl("size.min_height", "Minimum height", "more-placement/height", "");
      oneControl("size.max_width", "Maximum width", "width", "");
    }
    // When both the preset and the literal value map to the same shell
    // row, that row already owns the shortcut, exact input and reset.
    const combined = new Set<string>();
    // Changing "Different here" releases the previous role's shell. Do
    // not expose its two old writers again while another role is selected.
    const owner = /^part-(email|free-text)$/.test(entry) ? "input"
      : /^part-(choice|picture-answers|multi-select)$/.test(entry) ? "answer_card" : entry === "part-picture" ? "picture" : "";
    if (owner && owner !== data.role && panel.querySelector('[data-here-role] option[value="' + owner + '"]')) {
      const aliases = owner === "input" ? ["corners", "box-corner-radius", "border", "border-colour"] : ["corners", "corner-radius"];
      for (const alias of aliases) {
        const field = original(entry + "/style/" + alias);
        if (field) hold(field);
      }
    }
    for (const key of ["box.corners.all", "box.border.colour"]) {
      const row = keys.get(key);
      if (!row?.dataset.lookPreset) continue;
      for (const map of data.controls || []) {
        if (map.keys.length === 1 && map.keys[0] === key && !map.choices?.length && (!map.preset || key === "box.corners.all" && !presets.has(map.id))) combined.add(map.id);
      }
    }
    // T335.3: Yes / No, Tick box and Car: the last height chosen stands. One picked or dragged takes the exact height away,
    // an exact one typed takes the picked one and its mark away; both in the same Undo step.
    const heightSlot: any = Array.from<any>(panel.querySelectorAll('[data-insp-widget-slot="r6-m04"]')).find(slot => slot.m04Stands);
    // Only while the exact row is of the element that Height sizes: a tick, an icon or a picture has a height of its own.
    const exactRow = keys.get("size.height");
    if (heightSlot) {
      const sized = data.role === (entry === "part-car" ? "input" : "answer_card");
      const takeExact = () => {
        if (!sized) return;
        data.join?.();
        data.takeHeight?.("size.height");
        // The row shows it at once.
        if (exactRow?.querySelector("[data-here-dot]")) exactRow.querySelector("[data-look-reset]")?.click();
      };
      heightSlot.takeExact = takeExact;
      if (!heightSlot.exactHeard) {
        heightSlot.exactHeard = true;
        // The panel is arranged again after every answer: always the newest one.
        heightSlot.addEventListener("m04-picked", () => heightSlot.takeExact());
      }
      exactRow?.addEventListener("change", (event: any) => {
        if (event.target.tagName !== "INPUT" || !event.target.value || !sized || !heightSlot.m04Stands) return;
        if (heightSlot.m04Shown) { heightSlot.setPicturePixels(undefined); data.join?.(); }
        else if (heightSlot.m04Value !== undefined) return;
        // Nothing taken away: the typed height is a step of its own.
        if (data.takeHeight?.("size.min_height")) data.join?.();
      }, true);
    }
    for (const map of data.controls || []) {
      const field = original(map.id);
      if (single.has(field)) continue;
      if (field && combined.has(map.id)) { hold(field); continue; }
      if (!field || !map.keys.length || !map.keys.every((key: string) => {
        const row = keys.get(key.split("@")[0]!);
        return row && (!key.includes("@") || key.endsWith("@desktop") && row.querySelector("[data-look-desktop]"));
      })) continue;
      const preset = presets.get(map.id);
      if (map.preset && !preset) continue;
      // Compound editors have independent actions/ranges. Keep those unless
      // the panel supplies the complete widget, including all of its choices.
      const exact = keys.get(map.keys[0].split("@")[0]);
      if (!(preset || exact).querySelector("[data-look-chip],[data-look-input] input,[data-look-input] select,[data-look-input] button")) continue;
      const caption = field.querySelector(".form-label")?.textContent;
      if (map.compound && !preset && !map.choices?.length && !map.id.includes("/animation/")) {
        // A drag range, row action or a relative size cannot be replaced by
        // a pixel field. Keep the live widget with its exact counterpart.
        attachShortcut(field, exact);
        if (caption && !names.has(exact)) names.set(exact, caption);
        continue;
      }
      if (map.choices?.length && !preset) {
        exact.partSync = () => {
          const select = exact.querySelector("select");
          if (!select || select.partOptions) return;
          select.partOptions = true;
          for (const option of select.options) {
            const choice = map.choices.find((c: any) => c.value === option.value);
            if (choice) option.textContent = choice.label;
          }
        };
        exact.partSync();
        exact.querySelector("[data-look-desktop]")?.addEventListener("click", exact.partSync);
      }
      // The button fields also set companion keys (box sizing, padding and
      // contrast). Their first destination is still the editable value.
      if (caption && !names.has(exact) && !exact.dataset.lookPreset &&
          (map.keys.length === 1 || entry === "part-addon-offer" && map.id.includes("/style/button-"))) names.set(exact, caption);
      if (preset) {
        const bar = preset.querySelector('[data-look-control="chips"]');
        if (!bar) continue;
        const theme = bar.querySelector('[data-look-chip="Theme"]');
        if (theme && preset.dataset.lookKey === "box.border.colour") {
          preset.querySelector("[data-look-desktop]")?.addEventListener("click", () => {
            theme.hidden = preset.dataset.lookEditing.endsWith("@desktop");
          });
        }
        const height: any = field.querySelector('[data-insp-widget-slot="r6-m04"]');
        if (height && !bar.heightChips) {
          bar.heightChips = true;
          // A size picked over a dragged height takes the drag away first, in the same Undo step. On Create account it
          // goes from every box (m04.ts), and the size is this box's alone.
          bar.addEventListener("click", (event: any) => {
            const chip = event.target.closest("[data-look-chip]");
            if (!chip || chip.disabled || !height.m04Value || typeof height.m04Value !== "object" || preset.dataset.lookEditing?.includes("@desktop")) return;
            height.setPicturePixels(undefined);
            data.join?.();
          }, true);
          // These sizes are written into the look, past the older field.
          bar.addEventListener("click", (event: any) => {
            const chip = event.target.closest("[data-look-chip]");
            if (chip && !chip.disabled && height.m04Stands && !preset.dataset.lookEditing?.includes("@desktop")) height.takeExact?.();
          });
          height.addEventListener("m04-dragged", () => {
            for (const chip of Array.from<any>(bar.children)) chip.partSync?.();
          });
        }
        const plain = data.partType === "IconCardAnswerGrid" ? "Icon cards" : "Buttons";
        for (const option of field.querySelectorAll("button[data-insp-option]")) {
          const label = option.dataset.inspOption;
          const plainChoice = map.id === "part-choice/style/look" && (label === "Buttons" || label === "Icon cards");
          if (Array.from<any>(bar.children).some(b => b.dataset.lookChip === label)) continue;
          const extra = doc.createElement("button");
          extra.type = "button";
          extra.textContent = option.dataset.inspOption;
          extra.disabled = option.disabled;
          if (label === "Left" && option.disabled && !preset.querySelector("[data-left-reason]")) {
            const hint = doc.createElement("small");
            hint.setAttribute("data-left-reason", "");
            hint.className = "form-help";
            hint.textContent = option.title || "Left is unavailable for this layout.";
            preset.appendChild(hint);
          }
          const refresh = () => {
            if (label === "Custom (drag the edge)") {
              extra.disabled = option.disabled;
              extra.title = option.disabled && option.title ? option.title : label;
            }
            const desktop = preset.dataset.lookEditing?.includes("@desktop");
            extra.hidden = !!desktop;
            // With the look cleared, the part type decides the plain choice. The
            // hidden widget can still show the old look until the plan returns.
            if (plainChoice) {
              extra.setAttribute("aria-pressed", String(label === plain && !desktop &&
                !preset.querySelector("[data-look-chip][aria-pressed=true]") && preset.querySelector("[data-look-reset]")?.hidden));
              return;
            }
            extra.setAttribute("aria-pressed", String(!desktop && !(height && label === "Auto" && exactHeight()) && !preset.querySelector("[data-here-dot],[data-look-chip][aria-pressed=true]") &&
              !map.keys.some((k: string) => data.values[k] !== undefined) && option.getAttribute("aria-pressed") === "true"));
          };
          refresh();
          preset.querySelector("[data-look-desktop]")?.addEventListener("click", refresh);
          extra.partSync = refresh;
          extra.addEventListener("click", () => {
            if (plainChoice) {
              const reset = preset.querySelector("[data-look-reset]");
              const pick = () => {
                if (label !== plain) option.click();
                if (reset && !reset.hidden) reset.click();
              };
              if (data.oneStep) data.oneStep(pick); else pick();
              return;
            }
            // The visible preset owns the minimum and its companion padding.
            // Clearing just the hidden widget would leave those values in the draft.
            const own: any = label === "Auto" && field.querySelector('[data-insp-widget-slot="r6-m04"]');
            const reset = own &&
              preset.querySelector('[data-look-chip][aria-pressed=true]') && preset.querySelector("[data-look-reset]");
            if (!reset) {
              option.click();
              for (const chip of Array.from<any>(bar.children)) chip.partSync?.();
              return;
            }
            // A height dragged over the saved size stands in the hidden field: both go, in one Undo step.
            if (own.m04Value !== undefined) { option.click(); data.join?.(); }
            reset.click();
            // The hidden field is repopulated only when the plan returns.
            extra.setAttribute("aria-pressed", "true");
          });
          bar.appendChild(extra);
        }
      }
      hold(field);
    }
    for (const row of rows) {
      if (idle.has(row)) { row.remove(); continue; }
      const key = row.dataset.lookKey || "", id = row.dataset.lookPreset || "";
      const motion = key.startsWith("motion.") || id.includes("/animation/");
      if (key === "motion.in.start" ||
          inner && /^motion\.(in|loop)\./.test(key) && key !== "motion.in.stagger_ms") {
        row.remove(); // the selected timeline row owns the first two; the others would never play
        continue;
      }
      const label = row.querySelector(":scope > span:not([data-here-dot],[data-look-control],[data-look-input])");
      const presetCaption = id && original(id)?.querySelector(".form-label")?.textContent;
      const name = (presetCaption || names.get(row) || compact[key] || label?.textContent || "").trim();
      if (label) {
        label.setAttribute("data-part-caption", "");
        const words = key.startsWith("place.above_after.") ? name.replace(/^Space above after (an? )?/i, "") : captions[name] || name;
        label.textContent = words.charAt(0).toUpperCase() + words.slice(1);
      }
      const tab = motion ? animation : style;
      // The part's stepped dimensions and the look's CSS limits can coexist.
      const dimensions: Record<string, string> = {
        "size.width": "Element width", "size.height": "Element height",
        "size.min_height": "Minimum height", "size.max_width": "Maximum width",
      };
      if (label && dimensions[key] && /^(Width|Height)$/i.test(name)) label.textContent = dimensions[key];
      // A preset can be named after its whole group. The exact row
      // still needs a visible caption, including when Reset is present.
      const specific: Record<string, string> = {
        "box.fill.colour": "Fill colour", "box.border.colour": "Border colour",
        "size.height": "Element height", "size.min_height": "Minimum height",
        "place.align": "Element alignment", "place.offset_x": "Move across", "place.offset_y": "Move down",
        "place.self": "Place in row", "place.content_align": "Content alignment", "place.bleed": "Edge to edge",
      };
      if (label && specific[key] && (key.startsWith("place.") || !name || order.includes(label.textContent))) label.textContent = specific[key];
      if (label && !label.textContent.trim()) label.textContent = data.model.tabs
        .flatMap((t: any) => t.keys).find((setting: any) => setting.key === key)?.label || name;
      const common = ((!!id || names.has(row)) && everyday(entry, tab.dataset.inspTab, name))
        || entry === "part-trust" && (key === "box.fill.colour" || name === "Background colour")
        || entry === "part-car" && key === "place.columns"
        || /\/(answer-height|answers-per-row)$/.test(id) || (entry === "part-card" && data.role === "info_card" && key === "place.align")
        || key === "motion.in.type" || key === "motion.loop.effect" || key.startsWith("motion.count.");
      if (entry === "part-picture" && key === "box.corners.all") {
        if (label) label.textContent = "Corners";
        place(tab, row, name, true);
        moved.push(row);
        continue;
      }
      if (label && !common && (key === "box.corners.all" || name === "Corners")) label.textContent = "All corners";
      if (entry === "part-card" && key === "place.align" && data.role !== "info_card" && label) label.textContent = "Element alignment";
      if (key.startsWith("place.above_after.")) {
        const spacing = fold(style, "Spacing");
        const gaps = fold(spacing, "Gap after");
        const more = fold(gaps, "Other parts");
        if (previousRoles.has(key.slice("place.above_after.".length))) gaps.insertBefore(row, more);
        else more.appendChild(row);
      } else if (entry === "part-button" && key.startsWith("box.corners.")) {
        if (label && key === "box.corners.all") label.textContent = "All corners";
        fold(style, "Corners").appendChild(row);
      }
      else place(tab, row, key + " " + name, common);
      moved.push(row);
    }
    const commonCorner = keys.get("box.corners.all");
    const corners = ["tl", "tr", "br", "bl"].map(side => keys.get("box.corners." + side));
    if (commonCorner?.parentNode && corners.every(Boolean)) {
      const toggle = doc.createElement("button");
      toggle.type = "button";
      toggle.textContent = "Each corner";
      toggle.setAttribute("role", "switch");
      const switches = doc.createElement("div");
      switches.setAttribute("data-studio-switches", "");
      switches.appendChild(toggle);
      commonCorner.after(switches);
      const disclose = (open: boolean) => {
        toggle.setAttribute("aria-checked", String(open));
        for (const field of corners) field.hidden = !open;
      };
      toggle.onclick = () => disclose(toggle.getAttribute("aria-checked") !== "true");
      switches.after(...corners);
      disclose(corners.some(field => data.values[field.dataset.lookKey] != null));
      restore.push(() => { switches.remove(); for (const field of corners) field.hidden = false; });
    }
    animation?.querySelector("[data-phase-bar]")?.remove();
    if (animation && keys.has("motion.in.type") && keys.has("motion.out.type")) {
      const bar = doc.createElement("div");
      bar.setAttribute("data-phase-bar", "");
      const phases = [["in", "Entrance"], ["out", "Exit"]] as const;
      const showPhase = (phase: string) => {
        animation.dataset.phase = phase;
        for (const button of bar.children) button.setAttribute("aria-pressed", String(button.dataset.phase === phase));
        for (const [key, row] of keys) {
          if (!/^motion\.(in|out)\./.test(key) || !animation.contains(row)) continue;
          if (key === "motion.in.start") continue;
          row.hidden = !key.startsWith("motion." + phase + ".");
        }
      };
      const anchor = animation.querySelector("[data-part-timing]");
      if (anchor) anchor.after(bar); else animation.prepend(bar);
      for (const [phase, label] of phases) {
        const button = doc.createElement("button");
        button.type = "button";
        button.dataset.phase = phase;
        button.textContent = label;
        button.addEventListener("click", () => showPhase(phase));
        bar.appendChild(button);
      }
      let previous = bar;
      for (const [key, row] of keys) {
        if (!/^motion\.(in|out)\./.test(key) || !animation.contains(row) || key === "motion.in.start") continue;
        if (row === previous) continue;
        previous.after(row);
        previous = row;
        if (key === "motion.out.type") {
          const option = row.querySelector('option[value="slide"]');
          if (option) option.textContent = "Slide in";
        }
      }
      showPhase(animation.dataset.phase || "in");
    }
    // Unmapped relative choices have no lossless conversion to pixels
    // (e.g. a fluid slide title). Keep them with the exact editor under
    // one heading, using the same shortcut lifecycle as mapped widgets.
    for (const row of moved) {
      const group = row.closest("[data-part-fold]");
      const label = row.querySelector("[data-part-caption]");
      if (!group || !label || !row.dataset.lookKey) continue;
      for (const field of group.querySelectorAll(":scope > [data-insp-control],:scope > [data-insp-look-held]:not([hidden]) > [data-insp-control]")) {
        const caption = field.querySelector(":scope > .form-label")?.textContent.trim();
        if (!caption || caption !== label.textContent.trim()) continue;
        const id = field.dataset.inspControl;
        const mapping = data.controls?.find((m: any) => m.id === id);
        if (mapping?.keys.includes(row.dataset.lookKey) && !mapping.compound) { hold(field); continue; }
        attachShortcut(field, row);
      }
    }
    // Relative answer sizes and exact pixels have separate storage and
    // resets. Keep both writers together under a single caption.
    if (data.role === "answer_text" && keys.has("text.scale") && keys.has("text.size")) {
      const scale = keys.get("text.scale"), size = keys.get("text.size");
      const title = scale.querySelector("[data-part-caption]");
      if (title) title.textContent = "Answer text size";
      size.setAttribute("data-size-pixels", "");
      scale.after(size);
    }
    host.hidden = true;
    // The shell defers a redraw until the pressed field has been released.
    for (const row of moved) {
      const chips = row.querySelector('[data-look-control="chips"]');
      if (chips) chips.setAttribute("aria-label", row.querySelector("[data-part-caption]")?.textContent || "Choose");
      const key = row.dataset.lookKey;
      if (panel.isAnswerHeight?.(data.role, key)) {
        const picked = () => {
          const fields = Array.from<any>(row.querySelectorAll("button, select, input"))
            .filter(el => !el.disabled && !el.matches("[data-look-reset],[data-look-desktop]") && el.getClientRects().length);
          return fields.find(el => el.getAttribute("aria-pressed") === "true") || fields[0];
        };
        row.addEventListener("click", (event: any) => {
          if (!event.target.closest("button") || !row.contains(doc.activeElement)) return;
          press = { key, at: Date.now(), row };
          keepFocus(key, row, picked);
        }, true);
        keepFocus(key, row, picked);
      }
      row.onpointerdown = host.parentElement.onpointerdown;
      row.onkeydown = host.onkeydown;
    }
  }
  function sync() {
    for (const row of moved) {
      row.partSync?.();
      row.querySelectorAll("[data-look-control=chips] > button").forEach((button: any) => button.partSync?.());
    }
  }
  return { active, shortcuts, arrange, release, reveal, sync };
}
