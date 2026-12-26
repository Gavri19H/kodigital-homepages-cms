import {
  parseSnapshot, storageKeyForAttempt, tupleMatches,
  type LgBindingTuple, type LgComponentConfig, type LgPersistedSnapshot, type LgSectionConfig,
} from "../../../runtime/state";
import { readEnv, writeEnv, type PageStorage } from "./store";

export type ProgressConfig = LgBindingTuple & {
  quote_id: string;
  sections: Pick<LgSectionConfig, "section_public_id" | "components">[];
};

export type ProgressFlow = {
  v: 1;
  remember?: { days: number };
  links?: ReadonlyArray<{ id: string; section: string; who: "returning" | "anyone" }>;
};

type SessionStore = PageStorage & Pick<Storage, "length" | "key">;
type ProgressInput = {
  config: ProgressConfig;
  flow: ProgressFlow;
  local?: PageStorage;
  session?: SessionStore;
  now: number;
};

// Only the engine owns cleanup of lg:* entries. Match its newest-snapshot rule.
function newestSessionSnapshot(session: SessionStore, matches: (tuple: LgBindingTuple) => boolean) {
  let newest: LgPersistedSnapshot | null = null;
  for (let i = 0; i < session.length; i++) {
    const key = session.key(i);
    if (!key?.startsWith("lg:")) continue;
    const snapshot = parseSnapshot(session.getItem(key));
    if (snapshot && matches(snapshot.tuple) && (!newest || snapshot.saved_at > newest.saved_at)) {
      newest = snapshot;
    }
  }
  return newest;
}

export function stripSecretAnswers(config: Pick<ProgressConfig, "sections">, snapshot: { answers: Record<string, unknown> }): void {
  const visit = ({ internal_field, dyn, children }: LgComponentConfig & { dyn?: Record<string, unknown> }): void => {
    if (internal_field && dyn && ("hidden_typing" in dyn || dyn.secret === true)) {
      delete snapshot.answers[internal_field];
    }
    children?.forEach(visit);
  };
  for (const section of config.sections) section.components.forEach(visit);
}

function readSavedProgress(local: PageStorage | undefined, config: ProgressConfig, now: number) {
  const key = "lgd:p:" + config.quote_id;
  const value = readEnv<unknown>(local, key, now);
  if (value === undefined) return null;
  const saved = parseSnapshot(JSON.stringify(value));
  if (saved && saved.tuple.section_order_hash === config.section_order_hash && saved.tuple.content_version === config.content_version) {
    return saved;
  }
  try {
    local?.removeItem(key);
  } catch {
    // An unusable entry may be read-only. An anyone link can still open.
  }
  return null;
}

// Return the screen parameter consumed by a successful handoff to the engine.
export function restoreBeforeBoot(
  { config, flow, local, session, search, now }: ProgressInput & { search: string },
): string | undefined {
  if (!session || !Array.isArray(config.sections)) return;
  const screen = flow.links?.length ? new URLSearchParams(search).get("lg_screen") : null;
  const index = screen === null ? -1 : config.sections.findIndex(section => section.section_public_id === screen);
  const link = index < 0 ? undefined : flow.links?.find(item => item.section === screen);
  if (!flow.remember && !link) return;

  try {
    if (newestSessionSnapshot(session, tuple => tuple.section_order_hash === config.section_order_hash)) return;
    const { funnel_variant_id, section_order_hash, content_version } = config;
    const tuple = { funnel_variant_id, section_order_hash, content_version };
    let snapshot = readSavedProgress(local, config, now);
    if (snapshot) {
      snapshot.tuple = tuple;
      snapshot.saved_at = now;
      stripSecretAnswers(config, snapshot);
      if (link) {
        snapshot.back_stack.push(snapshot.section_index);
        snapshot.section_index = index;
      }
    } else if (link?.who === "anyone") {
      snapshot = { v: 1, tuple, section_index: index, back_stack: [0], answers: {}, saved_at: now };
    } else {
      return;
    }
    session.setItem(storageKeyForAttempt("lgd_restore"), JSON.stringify(snapshot));
    return link?.section;
  } catch {
    // A denied scan or write leaves the URL and the engine's startup alone.
    return;
  }
}

export function mirror({ config, flow, local, session, now }: ProgressInput): void {
  if (!flow.remember || !local || !session) return;
  const key = "lgd:p:" + config.quote_id;
  try {
    const snapshot = newestSessionSnapshot(session, tuple => tupleMatches(tuple, config));
    if (!snapshot) {
      local.removeItem(key);
      return;
    }
    stripSecretAnswers(config, snapshot);
    writeEnv(local, key, snapshot, now + (flow.remember.days ?? 30) * 86_400_000);
  } catch {
    // If the session cannot be read, retain the last successful mirror.
  }
}
