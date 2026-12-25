// Runs inside the editor page. Everything a person can set in the open panel is a "field", found by what it is
// (list, tick box, box to type in, row of choices), never by the name of a setting.
/* eslint-disable @typescript-eslint/no-explicit-any */
export type Job = { mode: "read" | "set" | "empty" | "openers" | "press" | "reset"; root: string; only?: string[] | null; skip?: string[]; first?: Opener[]; limits?: Record<string, [number | null, number | null]> };
export type Opener = { key: string; option: string };
export type Field = { key: string; id: string; kind: string; tab: string; value: string; words: string; limits: boolean };
export type Change = { before: string; wanted: string; set: string | null; words: string; skip?: string; kind: string; limits: boolean; tab: string; opened?: number };
export type Panel = { fields: Record<string, Field>; locked: Record<string, string>; controls: string[]; changes: Record<string, Change>; openers: (Opener & { shows: string[] })[]; swaps: string[]; said: string };

export async function panel(job: Job): Promise<Panel> {
  const w = globalThis as any, doc = w.document;
  const nap = (ms: number) => new Promise(r => setTimeout(r, ms));
  // Some picks turn the part into another kind with a panel of its own; its settings keep the names of the first panel here.
  const own = /data-insp-entry="([^"]+)"/.exec(job.root)?.[1] ?? "", isPart = own.startsWith("part-");
  const root = () => ([...doc.querySelectorAll(job.root)].find((e: any) => e.checkVisibility()) ?? (isPart ? [...doc.querySelectorAll('[data-insp-entry^="part-"]')].find((e: any) => e.checkVisibility()) : undefined)) as any;
  const kind = () => root()?.dataset.inspEntry as string | undefined;
  let k: string | undefined = own; // the open panel, looked up once per reading
  const nameOf = (c: any) => { const id = (c.dataset.inspControl ?? c.dataset.colourControl) as string; return k && k !== own && id.startsWith(k + "/") ? own + id.slice(k.length) : id; };
  const at = (id: string) => { k = kind(); return `[data-insp-control="${k && k !== own ? k + id.slice(own.length) : id}"],[data-colour-control="${id}"]`; };
  const CTRL = "[data-insp-control],[data-colour-control]"; // the theme's colours carry a name of their own
  const seen = (e: any) => e.checkVisibility({ visibilityProperty: true });
  const free = (e: any) => seen(e) && !e.disabled && !e.readOnly && e.getAttribute("aria-disabled") !== "true";
  /** A pick can also select another part; the tested one is selected again, or the next change would go into the wrong part. */
  const stay = async () => {
    if (!isPart || w.__LG_INSPECTOR__?.studio?.selected?.()?.question_id === "q_p1") return;
    doc.querySelector('.studio-outline-line[data-outline-qid="q_p1"] .studio-outline-name')?.click(); await nap(80);
  };
  const tidy = (s: any) => String(s ?? "").replace(/\s+/g, " ").trim();
  const unfold = () => root()?.querySelectorAll("details").forEach((d: any) => { if (!d.matches(".builder-menu") && !d.open) d.open = true; });
  const tabs = () => [...(root()?.querySelectorAll("[data-insp-tab-btn]") ?? [])].filter(seen) as any[];
  const go = async (name: string) => { const b = tabs().find(t => t.dataset.inspTabBtn === name); if (b && b.getAttribute("aria-selected") !== "true") { b.click(); await nap(30); } unfold(); await nap(10); };
  const label = (e: any) => tidy(e.getAttribute("aria-label") || e.closest("label")?.querySelector("span")?.textContent || e.id || e.name || e.placeholder);
  const pressed = (b: any) => b.getAttribute("aria-pressed") === "true" || b.getAttribute("aria-checked") === "true";
  const named = (b: any) => tidy(b.dataset.inspOption || b.getAttribute("aria-label") || b.textContent);
  const wordsAt = (c: any) => [...c.querySelectorAll('[role=alert],.form-error,[data-insp-inline-refusal],[aria-invalid="true"]')].filter(seen).map((e: any) => tidy(e.textContent || e.validationMessage || "not valid")).filter(Boolean).join(" ").slice(0, 160);

  type Atom = { key: string; id: string; kind: string; el: any; buttons: any[]; ctrl: any };
  function atoms(one?: string): Atom[] {
    const out: Atom[] = [], r = root();
    if (!r) return out;
    k = r.dataset.inspEntry;
    for (const ctrl of [...r.querySelectorAll(one ? at(one) : CTRL)].filter(seen) as any[]) {
      const id = nameOf(ctrl), mine = (e: any) => e.closest(CTRL) === ctrl, list: Atom[] = [], used = new Map<string, number>();
      const add = (name: string, kind: string, el: any, buttons: any[] = []) => {
        const n = used.get(name) ?? 0; used.set(name, n + 1);
        list.push({ key: id + "#" + name + (n ? "~" + n : ""), id, kind, el, buttons, ctrl });
      };
      if (ctrl.dataset.inspType === "color") {
        const hex = [...ctrl.querySelectorAll("[data-insp-hex]")].find(e => mine(e) && free(e)) as any, sel = [...ctrl.querySelectorAll("select")].find(e => mine(e) && free(e)) as any;
        if (hex || sel) add("colour", "colour", ctrl);
      } else {
        const groups = new Set<any>(), radios = new Set<string>();
        for (const e of [...ctrl.querySelectorAll("select,input,textarea,button[aria-pressed],button[aria-checked],[role=radio]")].filter(mine).filter(free) as any[]) {
          if (e.matches("button,[role=radio]:not(input)")) {
            const g = e.parentElement;
            if (groups.has(g)) continue;
            groups.add(g);
            add(tidy(g.getAttribute("aria-label")) || "choices", "choice", g, [...g.children].filter((b: any) => b.matches("[aria-pressed],[aria-checked]") && free(b)));
          } else if (e.type === "radio") { if (!radios.has(e.name)) { radios.add(e.name); add("radio " + label(e), "radio", e); } }
          else if (["hidden", "color", "file", "search", "submit", "button"].includes(e.type)) continue;
          else add(label(e), e.tagName === "SELECT" ? "list" : e.type === "checkbox" ? "tick" : e.type === "number" || /numeric|decimal/.test(e.inputMode) || ctrl.dataset.inspType === "num" ? "number" : "text", e);
        }
      }
      if (list.length === 1) list[0]!.key = id;
      out.push(...list);
    }
    return out;
  }
  const hexOf = (c: any) => [...c.querySelectorAll("[data-insp-hex]")].find(free) as any;
  const read = (a: Atom): string => {
    if (a.kind === "colour") { const h = hexOf(a.ctrl); return tidy(h?.value || a.ctrl.querySelector("select")?.value).toLowerCase(); }
    if (a.kind === "choice") return a.buttons.filter(pressed).map(named).join(" | ");
    if (a.kind === "tick") return String(a.el.checked);
    if (a.kind === "radio") return String(([...doc.getElementsByName(a.el.name)].find((r: any) => r.checked) as any)?.value ?? "");
    return a.kind === "number" ? tidy(a.el.value) : a.el.value.replace(/\r/g, "");
  };
  const fire = (x: any, ...ev: string[]) => ev.forEach(n => x.dispatchEvent(new w.Event(n, { bubbles: true })));
  const type = (x: any, v: string) => {
    const proto = x.tagName === "TEXTAREA" ? w.HTMLTextAreaElement : x.tagName === "SELECT" ? w.HTMLSelectElement : w.HTMLInputElement;
    x.focus(); Object.getOwnPropertyDescriptor(proto.prototype, "value")!.set!.call(x, v); fire(x, "input", "change"); x.blur();
  };
  /** The limits a number states itself: on the box, or in words beside it such as "2–10". */
  const range = (a: Atom): [number, number, boolean] => {
    let lo = parseFloat(a.el.min), hi = parseFloat(a.el.max);
    const near = tidy(a.el.closest("label")?.textContent ?? "") + " " + (a.key === a.id ? tidy(a.ctrl.textContent) : "");
    const m = /(-?\d+(?:\.\d+)?)\s*(?:–|-|to)\s*(\d+(?:\.\d+)?)/.exec(near);
    if (m) { lo = Number.isNaN(lo) ? +m[1]! : Math.max(lo, +m[1]!); hi = Number.isNaN(hi) ? +m[2]! : Math.min(hi, +m[2]!); }
    const own = a.key === a.id ? job.limits?.[a.id] : undefined;
    if (own?.[0] != null) lo = Number.isNaN(lo) ? own[0] : Math.max(lo, own[0]);
    if (own?.[1] != null) hi = Number.isNaN(hi) ? own[1] : Math.min(hi, own[1]);
    return [lo, hi, !Number.isNaN(lo) || !Number.isNaN(hi)];
  };
  const asks = /^(custom|new|add|choose|pick|select|more|\+|—|-)|…$/i;
  const optionsOf = (a: Atom): string[] => a.kind === "list" ? [...a.el.options].filter((o: any) => !o.disabled && o.value !== "" && !asks.test(tidy(o.textContent))).map((o: any) => o.value)
    : a.kind === "choice" ? a.buttons.map(named).filter(n => !/^(custom|drag|more)|…$/i.test(n)) : a.kind === "tick" ? ["true", "false"]
      : a.kind === "radio" ? [...doc.getElementsByName(a.el.name)].filter(free).map((r: any) => r.value) : [];
  function apply(a: Atom, v: string): void {
    if (a.kind === "choice") a.buttons.find(b => named(b) === v)?.click();
    else if (a.kind === "tick") { if (String(a.el.checked) !== v) a.el.click(); }
    else if (a.kind === "radio") ([...doc.getElementsByName(a.el.name)].find((r: any) => r.value === v) as any)?.click();
    else if (a.kind === "colour") { const h = hexOf(a.ctrl), s = a.ctrl.querySelector("select"); if (h) type(h, v); else type(s, v); }
    else type(a.el, v);
  }
  function another(a: Atom, now: string): string | null {
    if (a.kind === "colour") {
      if (hexOf(a.ctrl)) return now === "#c2185b" ? "#1b5ec2" : "#c2185b";
      return ([...a.ctrl.querySelector("select").options].filter((o: any) => o.value && !o.disabled && o.value !== now && !asks.test(tidy(o.textContent)))[1] as any)?.value ?? null;
    }
    if (a.kind === "number") {
      const [lo, hi] = range(a), step = parseFloat(a.el.step);
      let v = 9;
      if (!Number.isNaN(lo) && v <= lo) v = lo + (step || 1);
      if (!Number.isNaN(hi) && v > hi) v = hi;
      if (step) { const from = Number.isNaN(lo) ? 0 : lo; v = from + Math.round((v - from) / step) * step; }
      if (String(v) === now) v = !Number.isNaN(lo) && v - (step || 1) < lo ? v + (step || 1) : v - (step || 1);
      return String(+v.toFixed(4));
    }
    if (a.kind === "text") {
      const about = [a.id, label(a.el), a.el.type].join(" ").toLowerCase(), eg = /e\.g\.\s*(\S+)/.exec(a.el.placeholder ?? "")?.[1], max = a.el.maxLength > 0 ? a.el.maxLength : 999;
      const v = eg && eg !== now ? eg.replace(/[,;]$/, "") : /mail/.test(a.el.type) ? "someone@example.com" : /url|link|address/.test(about) ? "https://example.com/a" : /^#/.test(now) || /colour value/.test(about) ? "#c2185b"
        : /save-the-answer|saves to|\bfield\b|\bkey\b|analytics|answer id|\bvalue\b/.test(about) ? "trial_words" : a.el.tagName === "TEXTAREA" && /^\s*[[{]/.test(now) ? now : "Trial words";
      return v.slice(0, max) === now ? "Other words".slice(0, max) : v.slice(0, max);
    }
    const opts = optionsOf(a).filter(o => o !== now && !(a.kind === "choice" && now.split(" | ").includes(o)));
    return opts.pop() ?? null;
  }
  const out: Panel = { fields: {}, locked: {}, controls: [], changes: {}, openers: [], swaps: [], said: "" };
  const names = tabs().map(t => t.dataset.inspTabBtn as string), rounds = names.length ? names : [""];
  const find = (key: string) => atoms(key.split("#")[0]).find(a => a.key === key);
  async function snapshot() {
    out.fields = {}; const all = new Set<string>();
    for (const tab of rounds) {
      await go(tab);
      for (const c of [...(root()?.querySelectorAll(CTRL) ?? [])].filter(seen) as any[]) {
        all.add(nameOf(c));
        if (c.dataset.inspUnavailable) out.locked[nameOf(c)] = tidy(c.dataset.inspUnavailable);
      }
      for (const a of atoms()) out.fields[a.key] ??= { key: a.key, id: a.id, kind: a.kind, tab, value: read(a), words: wordsAt(a.ctrl), limits: a.kind === "number" ? range(a)[2] : a.kind !== "text" };
    }
    out.controls = [...all];
  }
  const everywhere = async (key: string) => { for (const tab of rounds) { await go(tab); const a = find(key); if (a) return a; } return undefined; };
  for (const o of job.first ?? []) {
    const a = o.option.startsWith("press:") ? undefined : await everywhere(o.key);
    if (a) { if (read(a) !== o.option) apply(a, o.option); }
    else if (o.option.startsWith("press:")) for (const tab of rounds) {
      await go(tab);
      const b = [...(root()?.querySelectorAll(`:is(${at(o.key)}) button`) ?? [])].find((x: any) => free(x) && named(x) === o.option.slice(6)) as any;
      if (b) { b.click(); break; }
    }
    await nap(60);
  }
  const asked = (key: string) => (!job.only || job.only.includes(key)) && !job.skip?.includes(key);
  if (job.mode === "set" || job.mode === "empty") for (const tab of rounds) {
    await go(tab);
    // A change can draw the panel again, so each field is looked up afresh; fields that come up on the way are taken too.
    const few = (job.only?.length ?? 99) <= 6; let had = few ? atoms().length : 0;
    for (let again = 0; again < 2; again++) for (const key of atoms().map(a => a.key).filter(asked)) {
      if (out.changes[key] || out.swaps.includes(key)) continue;
      const a = find(key);
      if (!a) continue;
      const before = read(a), base = { before, kind: a.kind, tab, limits: a.kind === "number" ? range(a)[2] : a.kind !== "text", words: "", set: null as string | null };
      let to = job.mode === "set" ? another(a, before) : "";
      if (job.mode === "empty") {
        if (a.kind === "tick" || a.kind === "radio" || a.kind === "colour") continue;
        if (a.kind === "list" && ![...a.el.options].some((o: any) => o.value === "" && !o.disabled)) continue;
        if (a.kind === "choice" || before === "") continue;
      }
      if (to === null) { out.changes[key] = { ...base, wanted: "", skip: "one choice" }; continue; }
      const was = kind();
      apply(a, to); await nap(35); await stay();
      const now = find(key);
      if (kind() !== was && job.only?.length !== 1) { if (now) apply(now, before); await nap(60); out.swaps.push(key); continue; }
      out.changes[key] = { ...base, wanted: to, set: now ? read(now) : null, words: now ? wordsAt(now.ctrl) : "", opened: 0 };
      if (!few) continue;
      const have = atoms().length; out.changes[key]!.opened = have - had; had = have;
    }
  }
  if (job.mode === "openers") for (const tab of rounds) {
    await go(tab);
    const known = new Set(atoms().map(a => a.key));
    for (const key of [...known]) {
      let a = find(key);
      if (!a || !["list", "choice", "tick", "radio"].includes(a.kind)) continue;
      const start = read(a), options = optionsOf(a).filter(o => o !== start);
      if (options.length > 8) options.length = 8;
      for (const option of options) {
        a = find(key); if (!a) break;
        const was = kind();
        apply(a, option); await nap(15); await stay(); unfold();
        if (kind() !== was) { out.swaps.push(key); break; }
        const shows = atoms().map(x => x.key).filter(k => !known.has(k));
        if (shows.length) out.openers.push({ key, option, shows });
      }
      a = find(key);
      if (a && read(a) !== start) { if (a.kind === "choice" && !start) a.buttons.filter(pressed).forEach((b: any) => b.click()); else apply(a, start); await nap(15); }
    }
    for (const c of [...(root()?.querySelectorAll(CTRL) ?? [])].filter(seen) as any[]) {
      const id = nameOf(c);
      for (const name of [...c.querySelectorAll("button")].filter((b: any) => b.closest(CTRL) === c && free(b) && /^(\+(?!$)|add\b)/i.test(tidy(b.textContent))).map(named)) {
        const b = [...c.querySelectorAll("button")].find((x: any) => free(x) && named(x) === name) as any;
        if (!b || /variable|picture|image|media/i.test(name)) continue;
        const had = new Set(atoms().map(x => x.key));
        b.click(); await nap(40); await stay(); unfold();
        const shows = atoms().map(x => x.key).filter(k => !had.has(k));
        if (shows.length) out.openers.push({ key: id, option: "press:" + name, shows });
      }
    }
  }
  if (job.mode === "press") for (const tab of rounds) {
    await go(tab);
    const list = [...(root()?.querySelectorAll(`:is(${CTRL}) button`) ?? [])].filter((b: any) => free(b) && !b.matches("[aria-pressed],[aria-checked],[data-dyn-var-target],[data-m02-reset]"))
      .map((b: any) => ({ id: nameOf(b.closest(CTRL)), name: named(b) }));
    const done = new Set<string>();
    for (const { id, name } of list as { id: string; name: string }[]) {
      const key = id + "#[" + name + "]";
      if (done.has(key) || !asked(key)) continue;
      done.add(key);
      const b = [...(root()?.querySelectorAll(`:is(${at(id)}) button`) ?? [])].find((x: any) => free(x) && named(x) === name) as any;
      if (!b) continue;
      const base = { before: "", kind: "button", tab, limits: true, words: "", set: null as string | null, wanted: "something happens" };
      if (/delete|remove|archive|open|preview|play|picture|image|media|upload|raw|test/i.test(name)) { out.changes[key] = { ...base, skip: "leaves the panel or takes something away" }; continue; }
      let hits = 0; const eye = new w.MutationObserver((l: any[]) => { hits += l.length; });
      eye.observe(doc.body, { subtree: true, childList: true, attributes: true, characterData: true });
      b.click(); await nap(90); eye.disconnect(); await stay();
      out.changes[key] = { ...base, set: hits ? "something happens" : "nothing", opened: hits };
      doc.querySelectorAll("dialog[open]").forEach((d: any) => d.close());
      if (hits) await go(tab);
    }
  }
  if (job.mode === "reset") for (const tab of rounds) {
    await go(tab);
    const b = [...(root()?.querySelectorAll("[data-m02-reset]") ?? [])].find(free) as any;
    if (!b) continue;
    b.click(); await nap(200);
    const sure = [...doc.querySelectorAll("button")].find((x: any) => free(x) && x !== b && /^(reset|yes|continue|confirm)/i.test(tidy(x.textContent)) && x.closest("dialog,[role=dialog],[role=alertdialog]")) as any;
    if (sure) { sure.click(); await nap(200); }
    out.changes["reset"] = { before: "", wanted: "", set: "pressed", words: "", kind: "button", limits: true, tab };
    break;
  }
  await nap(30);
  await snapshot();
  out.said = [...doc.querySelectorAll("[role=alert],.form-error,[data-insp-host-status],#lg-section-status")].filter(seen).map((e: any) => tidy(e.textContent)).filter(Boolean).join(" ").slice(0, 300);
  return out;
}
