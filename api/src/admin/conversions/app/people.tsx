import { useCallback, useEffect, useState } from "preact/hooks";
import { ShellFrame } from "./shell";

// People (FIXES-NEEDED #14): the owner adds, lists and removes Conversions
// team members. CMS-local JSON routes (api/src/admin/conversions/people.ts);
// they are not Core routes, so this screen calls them directly.
const PEOPLE_PATH = "/api/admin/conversions/people";
const KODIGITAL_EMAIL = /^[a-z0-9]+(?:[._+-][a-z0-9]+)*@kodigital\.io$/u;
const OWNER_ONLY = "You don't have permission to add or remove people.";

type Role = "administrator" | "reporter";

interface Person {
  principal_id: string;
  email: string;
  display_name: string;
  role: string;
  status: "active" | "disabled";
  is_accountable_owner: boolean;
  subject_bound: boolean;
  is_you: boolean;
}

class PeopleRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
    this.name = "PeopleRequestError";
  }
}

async function requestPeople<T>(path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? "GET" : "POST",
      headers: body === undefined
        ? { Accept: "application/json" }
        : { Accept: "application/json", "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: "same-origin",
      redirect: "error",
      signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") throw error;
    throw new PeopleRequestError(0, "The service could not be reached. Try again.");
  }
  let payload: unknown = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = payload && typeof payload === "object" ? (payload as { error?: unknown }).error : null;
    const message = error && typeof error === "object" && typeof (error as { message?: unknown }).message === "string"
      ? (error as { message: string }).message
      : response.status === 403 ? OWNER_ONLY : "Something went wrong. Try again.";
    throw new PeopleRequestError(response.status, message);
  }
  return payload as T;
}

function isPerson(value: unknown): value is Person {
  if (!value || typeof value !== "object") return false;
  const item = value as Record<string, unknown>;
  return typeof item.principal_id === "string" && typeof item.email === "string"
    && typeof item.display_name === "string" && typeof item.role === "string"
    && (item.status === "active" || item.status === "disabled");
}

function roleLabel(role: string): string {
  return role === "accountable_owner" ? "Owner" : role === "administrator" ? "Administrator" : role === "reporter" ? "Reporter" : role;
}

function errorText(error: unknown): string {
  return error instanceof PeopleRequestError ? error.message : "Something went wrong. Try again.";
}

function canRemove(person: Person): boolean {
  return person.status === "active" && !person.is_accountable_owner && !person.is_you;
}

function AddPersonForm(props: {
  initial: { email: string; name: string };
  onDone: (message: string) => void;
  onCancel: () => void;
}) {
  const [email, setEmail] = useState(props.initial.email);
  const [name, setName] = useState(props.initial.name);
  const [role, setRole] = useState<Role>("reporter");
  const [saving, setSaving] = useState(false);
  const [problem, setProblem] = useState("");
  const cleanEmail = email.trim().toLowerCase();
  const emailProblem = cleanEmail.length > 0 && !KODIGITAL_EMAIL.test(cleanEmail)
    ? "Only @kodigital.io email addresses can be added." : "";

  async function submit(event: Event) {
    event.preventDefault();
    if (emailProblem || cleanEmail.length === 0 || name.trim().length === 0) return;
    setSaving(true);
    setProblem("");
    try {
      const payload = await requestPeople<{ result?: unknown }>(PEOPLE_PATH, {
        email: cleanEmail, display_name: name.trim(), role,
      });
      props.onDone(payload.result === "reactivated"
        ? `${name.trim()} has access again as ${roleLabel(role)}.`
        : `${name.trim()} was added as ${roleLabel(role)}. They can sign in now with ${cleanEmail}.`);
    } catch (error) {
      setProblem(errorText(error));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form class="ko-product-form" onSubmit={submit} aria-labelledby="ko-people-add-title" noValidate>
      <h3 id="ko-people-add-title">Add person</h3>
      <label>
        Work email
        <input
          type="email"
          value={email}
          placeholder="name@kodigital.io"
          autocomplete="off"
          maxLength={254}
          required
          aria-invalid={emailProblem ? "true" : "false"}
          aria-describedby="ko-people-email-help"
          onInput={(event) => setEmail(event.currentTarget.value)}
        />
      </label>
      <p id="ko-people-email-help" class={emailProblem ? "ko-inline-error" : "ko-form-help"}>
        {emailProblem || "Only @kodigital.io addresses. The person signs in with this address."}
      </p>
      <label>
        Name
        <input value={name} maxLength={128} required onInput={(event) => setName(event.currentTarget.value)} />
      </label>
      <label>
        Role
        <select value={role} aria-describedby="ko-people-role-help" onChange={(event) => setRole(event.currentTarget.value as Role)}>
          <option value="reporter">Reporter</option>
          <option value="administrator">Administrator</option>
        </select>
      </label>
      <p id="ko-people-role-help" class="ko-form-help">
        {role === "reporter"
          ? "A reporter can only look at results and reports."
          : "An administrator can change everything except who the owner is."}
      </p>
      {problem && <p class="ko-inline-error" role="alert">{problem}</p>}
      <div class="ko-button-row">
        <button
          class="ko-button ko-button--primary"
          type="submit"
          disabled={saving || cleanEmail.length === 0 || emailProblem !== "" || name.trim().length === 0}
        >
          {saving ? "Adding…" : "Add person"}
        </button>
        <button class="ko-button" type="button" disabled={saving} onClick={props.onCancel}>Cancel</button>
      </div>
    </form>
  );
}

export function PeopleApp(props: { bootstrapActive: boolean }) {
  const [people, setPeople] = useState<ReadonlyArray<Person>>([]);
  const [state, setState] = useState<"loading" | "ready" | "not_owner" | "error">("loading");
  const [loadProblem, setLoadProblem] = useState("");
  const [message, setMessage] = useState("");
  const [form, setForm] = useState<{ email: string; name: string } | null>(null);
  const [confirm, setConfirm] = useState<Person | null>(null);
  const [removing, setRemoving] = useState(false);
  const [removeProblem, setRemoveProblem] = useState("");

  const load = useCallback(async (signal?: AbortSignal) => {
    setState("loading");
    try {
      const payload = await requestPeople<{ people?: unknown }>(PEOPLE_PATH, undefined, signal);
      const list = Array.isArray(payload.people) ? payload.people.filter(isPerson) : [];
      setPeople(list);
      setState("ready");
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      if (error instanceof PeopleRequestError && error.status === 403) {
        setState("not_owner");
        return;
      }
      setLoadProblem(errorText(error));
      setState("error");
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  async function remove() {
    if (!confirm) return;
    setRemoving(true);
    setRemoveProblem("");
    try {
      await requestPeople(`${PEOPLE_PATH}/${encodeURIComponent(confirm.principal_id)}/disable`, {});
      setMessage(`${confirm.display_name} can no longer open Conversions.`);
      setConfirm(null);
      await load();
    } catch (error) {
      setRemoveProblem(errorText(error));
    } finally {
      setRemoving(false);
    }
  }

  function actionFor(person: Person) {
    if (canRemove(person)) {
      return (
        <button class="ko-button ko-button--small ko-button--danger" type="button" onClick={() => { setRemoveProblem(""); setConfirm(person); }}>
          Remove access
        </button>
      );
    }
    if (person.status === "disabled") {
      return (
        <button class="ko-button ko-button--small" type="button" onClick={() => { setMessage(""); setForm({ email: person.email, name: person.display_name }); }}>
          Give access again
        </button>
      );
    }
    return <span class="ko-form-help">{person.is_you ? "You" : "Owner"}</span>;
  }

  function cells(person: Person): ReadonlyArray<[string, string]> {
    return [
      ["Name", person.display_name],
      ["Email", person.email],
      ["Role", roleLabel(person.role)],
      ["Access", person.status === "active" ? "Active" : "Removed"],
      ["Signed in yet", person.subject_bound ? "Yes" : "Not yet"],
    ];
  }

  return (
    <ShellFrame section="people" bootstrapActive={props.bootstrapActive}>
      <p class="ko-form-help" style="margin-top:12px;max-width:75ch">
        Everyone on this list can open Conversions. Administrators can change everything except who the owner is.
        Reporters can only look at results and reports.
      </p>

      {state === "not_owner" && (
        <div class="ko-conversions-state" role="status" style="margin-top:20px">
          <h3>{OWNER_ONLY}</h3>
          <p>If someone needs access, or should lose it, ask the owner.</p>
        </div>
      )}

      {state !== "not_owner" && (
        <div class="ko-product-toolbar">
          <div class="ko-button-row">
            <button
              class="ko-button ko-button--primary"
              type="button"
              disabled={state !== "ready" || form !== null}
              onClick={() => { setMessage(""); setForm({ email: "", name: "" }); }}
            >
              Add person
            </button>
            <button class="ko-button" type="button" disabled={state === "loading"} onClick={() => void load()}>Refresh</button>
          </div>
        </div>
      )}

      {form && state === "ready" && (
        <AddPersonForm
          key={form.email}
          initial={form}
          onCancel={() => setForm(null)}
          onDone={(text) => { setForm(null); setMessage(text); void load(); }}
        />
      )}

      <p class="ko-product-live" role="status" aria-live="polite">{message}</p>

      {state === "loading" && (
        <div class="ko-loading" aria-busy="true" role="status"><span class="ko-spinner" />Loading people…</div>
      )}

      {state === "error" && (
        <div class="ko-conversions-state ko-conversions-state--error" role="alert">
          <h3>The list could not be loaded</h3>
          <p>{loadProblem}</p>
          <button class="ko-button" type="button" onClick={() => void load()}>Try again</button>
        </div>
      )}

      {state === "ready" && (
        <div class="ko-resource-list">
          <table class="ko-resource-table">
            <caption class="ko-conversions-sr-only">People who can open Conversions</caption>
            <thead>
              <tr>
                <th scope="col">Name</th><th scope="col">Email</th><th scope="col">Role</th>
                <th scope="col">Access</th><th scope="col">Signed in yet</th><th scope="col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {people.map((person) => {
                const row = cells(person);
                return (
                  <tr key={person.principal_id}>
                    <th scope="row">{row[0]![1]}</th>
                    {row.slice(1).map(([label, value]) => <td key={label}>{value}</td>)}
                    <td>{actionFor(person)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div class="ko-resource-cards" aria-label="People">
            {people.map((person) => (
              <article class="ko-resource-card" key={person.principal_id}>
                {cells(person).map(([label, value]) => <p key={label}><strong>{label}</strong><span style="min-width:0;overflow-wrap:anywhere">{value}</span></p>)}
                <div class="ko-button-row" style="margin-top:8px">{actionFor(person)}</div>
              </article>
            ))}
          </div>
        </div>
      )}

      {confirm && (
        <div class="ko-modal-backdrop" role="presentation">
          <section class="ko-confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="ko-people-confirm-title">
            <h3 id="ko-people-confirm-title">Remove access for {confirm.display_name}?</h3>
            <p>
              {confirm.email} will no longer be able to open Conversions. You can give them access again later
              with "Add person".
            </p>
            {removeProblem && <p class="ko-inline-error" role="alert">{removeProblem}</p>}
            <div class="ko-button-row">
              <button class="ko-button ko-button--danger" type="button" disabled={removing} onClick={() => void remove()}>
                {removing ? "Removing…" : "Remove access"}
              </button>
              <button class="ko-button" type="button" disabled={removing} onClick={() => setConfirm(null)}>Cancel</button>
            </div>
          </section>
        </div>
      )}
    </ShellFrame>
  );
}
