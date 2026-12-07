import type { Env } from "../../../../../env";
import { vaultGet } from "../../../../../leadgen/dyn-vault";
import { MissingKeyError, resolveSecrets, type BuiltRequest } from "./build";

const BODY_EXCERPT_LENGTH = 200;
const MAX_ERROR_LENGTH = 500;
const KEY_MASK = "[key]";

interface SendResult {
  ok: boolean;
  status?: number;
  error?: string;
  permanent?: boolean;
}

function keyRedactor(keys: ReadonlySet<string>) {
  const variants = new Set<string>();
  for (const key of keys) {
    variants.add(key);
    variants.add(JSON.stringify(key).slice(1, -1));
    variants.add(encodeURIComponent(key));
    variants.add(new URLSearchParams([["v", key]]).toString().slice(2));
  }
  // Only percent-escape digits may vary in case. Both spellings retain the
  // original offsets, including when the stream stops midway through an escape.
  const spellings = [...variants].sort((a, b) => b.length - a.length).map(value => ({
    upper: value.replace(/%[0-9a-f]{2}/gi, hex => hex.toUpperCase()),
    lower: value.replace(/%[0-9a-f]{2}/gi, hex => hex.toLowerCase()),
  }));

  return {
    lookahead: Math.max(0, (spellings[0]?.upper.length ?? 0) - 1),
    excerpt(text: string, limit: number, interrupted = false): string {
      if (spellings.length === 0) return text.slice(0, limit);
      let output = "";
      for (let at = 0; at < Math.min(limit, text.length) && output.length < limit;) {
        const key = spellings.find(({ upper, lower }) => {
          const length = Math.min(upper.length, text.length - at);
          if (!interrupted && length < upper.length) return false;
          for (let i = 0; i < length; i++) {
            if (text[at + i] !== upper[i] && text[at + i] !== lower[i]) return false;
          }
          return true;
        });
        if (key === undefined) {
          output += text[at++];
          continue;
        }
        if (at + key.upper.length > text.length || output.length + KEY_MASK.length > limit) break;
        output += KEY_MASK;
        at += key.upper.length;
      }
      return output;
    },
  };
}

function cancelBody(stream: { cancel(): Promise<void> } | null): void {
  void stream?.cancel().catch(() => undefined);
}

async function readErrorExcerpt(
  response: Response, signal: AbortSignal, redactor: ReturnType<typeof keyRedactor>,
): Promise<string> {
  const reader = response.body?.getReader();
  if (reader === undefined) return "";
  // Look past the excerpt boundary to mask any key that crosses it.
  const limit = BODY_EXCERPT_LENGTH + redactor.lookahead;
  const decoder = new TextDecoder();
  const cancel = () => cancelBody(reader);
  signal.addEventListener("abort", cancel, { once: true });
  let text = "";
  try {
    while (text.length < limit) {
      const { done, value } = await reader.read();
      if (done) return redactor.excerpt(text + decoder.decode(), BODY_EXCERPT_LENGTH);
      // A UTF-8 character takes at most four bytes. Bound decoding even if
      // the entire response arrives as one large chunk.
      text += decoder.decode(value.subarray(0, 4 * (limit - text.length) + 3), { stream: true });
    }
    return redactor.excerpt(text, BODY_EXCERPT_LENGTH);
  } catch {
    return redactor.excerpt(text, BODY_EXCERPT_LENGTH, true);
  } finally {
    signal.removeEventListener("abort", cancel);
    cancel();
    reader.releaseLock();
  }
}

function httpFailure(status: number, error: string): SendResult {
  return {
    ok: false,
    status,
    error,
    ...(status >= 400 && status < 500 && status !== 408 && status !== 429 ? { permanent: true } : {}),
  };
}

export async function sendBuilt(
  env: Env,
  req: BuiltRequest,
  owner: { connectorId: string },
  opts?: { fetchImpl?: typeof fetch; timeoutMs?: number },
): Promise<SendResult> {
  const keys = new Set<string>();
  let request: BuiltRequest;
  try {
    request = await resolveSecrets(req, async name => {
      const value = await vaultGet(env.DB, env, { kind: "connector", id: owner.connectorId }, name);
      if (value) keys.add(value);
      return value;
    });
  } catch (error) {
    const missing = error instanceof MissingKeyError;
    const message = missing ? error.message : "Could not resolve connector keys";
    return {
      ok: false,
      error: keyRedactor(keys).excerpt(message, MAX_ERROR_LENGTH),
      ...(missing ? { permanent: true } : {}),
    };
  }

  const redactor = keyRedactor(keys);
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let status: number | undefined;
  let statusLine = "";

  const send = async (): Promise<SendResult> => {
    const fetchImpl = opts?.fetchImpl ?? fetch;
    const headers = new Headers(request.headers);
    if (request.contentType !== undefined && !headers.has("content-type")) {
      headers.set("content-type", request.contentType);
    }
    const response = await fetchImpl(request.url, {
      method: request.method,
      headers,
      body: request.body,
      redirect: "manual",
      signal: controller.signal,
    });
    if (controller.signal.aborted) {
      cancelBody(response.body);
      controller.signal.throwIfAborted();
    }
    status = response.status;
    if (response.ok) {
      cancelBody(response.body);
      return { ok: true, status };
    }
    statusLine = redactor.excerpt(
      ("HTTP " + status + " " + response.statusText).trimEnd(),
      MAX_ERROR_LENGTH - BODY_EXCERPT_LENGTH - 2,
    );
    const excerpt = await readErrorExcerpt(response, controller.signal, redactor);
    return httpFailure(status, excerpt ? statusLine + ": " + excerpt : statusLine);
  };

  try {
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error("Request timed out"));
        controller.abort();
      }, opts?.timeoutMs ?? 8_000);
    });
    return await Promise.race([send(), timeout]);
  } catch {
    if (status !== undefined) return httpFailure(status, statusLine);
    const message = controller.signal.aborted ? "Request timed out" : "Request failed";
    return { ok: false, error: redactor.excerpt(message, MAX_ERROR_LENGTH) };
  } finally {
    clearTimeout(timer);
  }
}
