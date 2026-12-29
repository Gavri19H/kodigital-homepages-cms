import { isRecord, type CheckModel, type CheckFinding, type CheckRule } from "./traps";

type Part = Record<string, unknown>;
interface Destination { path: string; key: string; id: string; says: string; part: Part; setting: string[]; linkedWords?: string; answer?: string; ids?: string[] }

/** Every place in a part that leads to a screen or pop-up. The settings keep it in the same few names, at any depth
 *  (dynamic/check/popups.ts reads the pop-ups the same way): answers, buttons, scratch cards, linked words. */
export function destinationsOf(components: unknown): Destination[] {
  const found: Destination[] = [];
  const parts = (nodes: unknown, base: string) => {
    if (!Array.isArray(nodes)) return;
    nodes.forEach((node, i) => {
      if (!isRecord(node)) return;
      const at = `${base}[${i}]`, dyn = isRecord(node.props) ? node.props.dyn : undefined;
      const settings = (value: unknown, path: string, key: string, fields: string[]) => {
        if (typeof value !== "object" || value === null) return;
        const list = Array.isArray(value), answers = key.endsWith(".go_to");
        for (const [name, entry] of Object.entries(value)) {
          const here = list ? `${path}[${name}]` : `${path}.${name}`;
          // The entries of a list share a key, so do the answers of a question: sameDestination tells those apart.
          const same = list || answers ? key : `${key}.${name}`;
          if (typeof entry !== "string") { settings(entry, here, same, [...fields, name]); continue; }
          const popup = name === "popup" || name === "then_popup";
          if (!entry.startsWith("lgs_") || !(popup || answers || name === "screen" || name === "then_screen")) continue;
          const who = key.startsWith(".after_answer") ? "An answer" : key.startsWith(".button_action") ? "A button" : key.startsWith(".scratch") ? "A scratch card" : "A link";
          found.push({ part: node, setting: [...fields, name],
            ...(popup && isRecord(value) && typeof value.words === "string" && { linkedWords: value.words }),
            ...(answers && { answer: name, ids: answerIds(node, name) }), path: here, key: `${String(node.question_id ?? at)}${same}=${entry}`, id: entry,
            says: `${who}${name.startsWith("then_") ? " then" : ""} ${popup ? "opens a deleted pop-up" : "goes to a deleted screen"}. Choose another.` });
        }
      };
      settings(dyn, `${at}.props.dyn`, "", []);
      parts(node.children, `${at}.children`);
    });
  };
  parts(components, "components");
  return found;
}

function choicesOf(part: Part): Part[] {
  const other = isRecord(part.props) && isRecord(part.props.other) ? part.props.other.choices : undefined;
  return [part.choices, other].flatMap(list => Array.isArray(list) ? list.filter(isRecord) : []);
}

/** The IDs of the answers with this saved value, without one that an answer with another value carries too. */
function answerIds(part: Part, value: string): string[] {
  const all = choicesOf(part);
  const ids = (own: boolean) => all.filter(entry => (String(entry.value) === value) === own).map(entry => entry.analytics_id);
  const others = ids(false);
  return ids(true).filter((id): id is string => typeof id === "string" && id !== "" && !others.includes(id));
}

/** The same setting with the same target. An answer is known by its ID wherever it stands; without one, by its value,
 *  also when only its ID was changed: neither ID stands anywhere in the other part. */
export function sameDestination(a: Destination, b: Destination): boolean {
  if (a.key !== b.key) return false;
  if (a.ids?.length && b.ids?.length) {
    if (a.ids.some(id => b.ids!.includes(id))) return true;
    const stands = (ids: string[], part: Part) => choicesOf(part).some(entry => ids.includes(entry.analytics_id as string));
    if (stands(a.ids, b.part) || stands(b.ids, a.part)) return false;
  }
  return a.answer === b.answer;
}

const words = (value: unknown) => typeof value === "string" ? value.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim() : "";

/** The part by the words a person sees on it. */
function nameOf(part: Part): string {
  const props = isRecord(part.props) ? part.props : {};
  const name = [props.label, props.text, props.title].map(words).find(Boolean) ?? "";
  return name.length > 60 ? name.slice(0, 59) + "…" : name;
}

function answerOf(part: Part, value: string): string {
  if (value === "*") return "Any answer";
  const choice = Array.isArray(part.choices) ? part.choices.find(entry => isRecord(entry) && String(entry.value) === value) : undefined;
  return `The answer “${words(choice?.label) || value}”`;
}

export const deletedDestinations: CheckRule = (model, ctx) => ctx.deleted?.() ?? readDeleted(model, ctx.db);

export async function readDeleted(model: CheckModel, db: D1Database) {
  const uses = [...new Map(model.screens.map(screen => [screen.section, screen])).values()]
    .flatMap(screen => destinationsOf(screen.nodes).map(use => ({ ...use, screen })));
  if (!uses.length) return [];
  const found = await db.prepare("SELECT public_id FROM leadgen_sections WHERE (display_mode IS NOT 'popup' OR status = 'active') AND public_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify([...new Set(uses.map(use => use.id))])).all<{ public_id: string }>();
  const there = new Set(found.results.map(row => row.public_id));
  return uses.filter(use => !there.has(use.id)).map(({ path, says, part, answer, screen, id, linkedWords, setting }): CheckFinding => {
    const name = nameOf(part) || screen.sectionName;
    if (setting[0] === "button_action" && setting.at(-1)?.endsWith("popup")) {
      const short = (text: string) => text.split(/\s+/).slice(0, 4).join(" ");
      return { rule: "deleted_destination", missingId: id, setting, level: "warning", key: `deleted_destination.${screen.section}.${path}`,
        message: `“${short(screen.sectionName || "Screen")}” · “${short(nameOf(part) || "Continue")}” — missing pop-up.`,
        section: screen.section, ...(typeof part.question_id === "string" && { qid: part.question_id }), tab: "action" };
    }
    const what = answer === undefined ? says : says.replace(/^An answer/, () => answerOf(part, answer));
    return { rule: "deleted_destination", missingId: id, linkedWords, setting, level: "warning", key: `deleted_destination.${screen.section}.${path}`,
      message: (`${name ? `“${name}”: ` : ""}${what}`).split(/\s+/).length <= 12
        ? `${name ? `“${name}”: ` : ""}${what}`
        : `${answer === undefined ? "This link" : "An answer"} leads to a deleted ${says.includes("pop-up") ? "pop-up" : "screen"}.`, section: screen.section,
      ...(typeof part.question_id === "string" && { qid: part.question_id }), tab: "action" };
  });
}
