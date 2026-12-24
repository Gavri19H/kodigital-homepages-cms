// What Google Analytics never gets: a value that comes from a personal answer (S0-0145). Reporting's own rule says which
// answers are personal (analytics/leadgen-enrich.ts), so both hide the same ones.
import { personalRule } from "../../../personal-address";
import { PERSONAL_READY, type PersonalValues } from "../../../personal-answers";
import type { Cell, CellField, Connector, ConnectorsArea } from "../shared/model";
import { isGoogleAnalytics, isGoogleHash } from "../shared/google";
import type { EventContext } from "./build";

const GIVEN_ANSWER = new Set(["ready:m_answer", "ready:m_answer_words"]);

export function usesGoogleAnalytics(area: ConnectorsArea): boolean {
  return area.connectors.some(isGoogleAnalytics);
}

function isPersonal(field: CellField, { personal, known }: PersonalValues, ctx: EventContext): boolean {
  if (!("template" in field.source) || isGoogleHash(field)) return false;
  const asked = ctx.envelope.moment === "answer" && ctx.envelope.props.question_key;
  return Object.values(field.source.spans).some(({ var: ref }) => {
    if (personal.has(ref)) return true;
    if (GIVEN_ANSWER.has(ref)) return typeof asked !== "string" || personal.has("answer:" + asked);
    if (known.has(ref)) return false;
    // Nobody can say what a question or calculation asked that this funnel no longer has.
    return ref.startsWith("calc:") || ref.startsWith("answer:");
  });
}

/** The cell as Google Analytics may have it. Unread screens (null) leave out every answer and calculation. */
export function withoutPersonal(connector: Connector, cell: Cell, values: PersonalValues | null | undefined, ctx: EventContext): Cell {
  if (!isGoogleAnalytics(connector)) return cell;
  const fields = cell.fields.filter(field => values ? !isPersonal(field, values, ctx)
    : !("template" in field.source) || Object.values(field.source.spans).every(({ var: ref }) => ref.startsWith("ready:") && !PERSONAL_READY.includes(ref) && !GIVEN_ANSWER.has(ref)));
  return fields.length === cell.fields.length ? cell : { ...cell, fields };
}

type Clean = (address: string) => string;

function cleaned(value: unknown, clean: Clean): unknown {
  if (typeof value === "string") return /^\S*[:/?#]\S*$/.test(value) ? clean(value) : value;
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(item => cleaned(item, clean));
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, cleaned(item, clean)]));
}

/** The event as a partner may have it: the page address and where the visitor came from without their personal parameters
 *  (S0-0193). For Google Analytics every other link in it too: whole, relative or an app's. */
export function withoutPersonalAddresses(connector: Connector, ctx: EventContext, parameters: readonly string[] = []): EventContext {
  const { clean } = personalRule(parameters), google = isGoogleAnalytics(connector);
  const values = (google ? cleaned(ctx.values, clean) : { ...ctx.values }) as EventContext["values"];
  for (const ref of ["ready:page_url", "ready:referrer"]) {
    const value = values[ref];
    if (typeof value === "string") values[ref] = clean(value);
  }
  const { url, referrer } = ctx.page;
  return {
    ...ctx, values, ...(google && { envelope: { ...ctx.envelope, props: cleaned(ctx.envelope.props, clean) as typeof ctx.envelope.props } }),
    page: { ...ctx.page, ...(url !== undefined && { url: clean(url) }), ...(referrer !== undefined && { referrer: clean(referrer) }) },
  };
}
