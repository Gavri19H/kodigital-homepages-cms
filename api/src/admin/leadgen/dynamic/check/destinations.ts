import { isRecord, type CheckFinding, type CheckRule } from "./traps";

type Part = Record<string, unknown>;
interface Destination { path: string; key: string; id: string; says: string; part: Part; answer?: string }

/** Every place in a part that leads to a screen or pop-up. The settings keep it in the same few names, at any depth
 *  (dynamic/check/popups.ts reads the pop-ups the same way): answers, buttons, scratch cards, linked words. */
export function destinationsOf(components: unknown): Destination[] {
  const found: Destination[] = [];
  const parts = (nodes: unknown, base: string) => {
    if (!Array.isArray(nodes)) return;
    nodes.forEach((node, i) => {
      if (!isRecord(node)) return;
      const at = `${base}[${i}]`, dyn = isRecord(node.props) ? node.props.dyn : undefined;
      const settings = (value: unknown, path: string, key: string) => {
        if (typeof value !== "object" || value === null) return;
        const list = Array.isArray(value), answers = key.endsWith(".go_to");
        for (const [name, entry] of Object.entries(value)) {
          const here = list ? `${path}[${name}]` : `${path}.${name}`;
          // The answers of a question and the entries of a list share a key: a renamed or moved one is still the stored one.
          const same = list || answers ? key : `${key}.${name}`;
          if (typeof entry !== "string") { settings(entry, here, same); continue; }
          const popup = name === "popup" || name === "then_popup";
          if (!entry.startsWith("lgs_") || !(popup || answers || name === "screen" || name === "then_screen")) continue;
          const who = key.startsWith(".after_answer") ? "An answer" : key.startsWith(".button_action") ? "A button" : key.startsWith(".scratch") ? "A scratch card" : "A link";
          found.push({ part: node, ...(answers && { answer: name }), path: here, key: `${String(node.question_id ?? at)}${same}=${entry}`, id: entry,
            says: `${who}${name.startsWith("then_") ? " then" : ""} ${popup ? "opens a pop-up" : "goes to a screen"} that no longer exists. Choose another one.` });
        }
      };
      settings(dyn, `${at}.props.dyn`, "");
      parts(node.children, `${at}.children`);
    });
  };
  parts(components, "components");
  return found;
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

/** Every setting of a placed part that leads to a deleted screen or pop-up. A warning: the funnel stays publishable. */
export const deletedDestinations: CheckRule = async (model, { db }) => {
  const uses = [...new Map(model.screens.map(screen => [screen.section, screen])).values()]
    .flatMap(screen => destinationsOf(screen.nodes).map(use => ({ ...use, screen })));
  if (!uses.length) return model.screens.slice(0, 1).map((s): CheckFinding => ({ rule: "deleted_destination", level: "warning", key: "x", message: "A link opens a pop-up that no longer exists.", section: s.section, tab: "action" }));
  const found = await db.prepare("SELECT public_id FROM leadgen_sections WHERE public_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify([...new Set(uses.map(use => use.id))])).all<{ public_id: string }>();
  const there = new Set(found.results.map(row => row.public_id));
  return uses.filter(use => !there.has(use.id)).map(({ path, says, part, answer, screen }): CheckFinding => {
    const name = nameOf(part) || screen.sectionName;
    const what = answer === undefined ? says : says.replace(/^An answer/, () => answerOf(part, answer));
    return { rule: "deleted_destination", level: "warning", key: `deleted_destination.${screen.section}.${path}`,
      message: `${name ? `“${name}”: ` : ""}${what}`, section: screen.section,
      ...(typeof part.question_id === "string" && { qid: part.question_id }), tab: "action" };
  });
};
