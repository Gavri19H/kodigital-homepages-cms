import { readEnvSecret, type Env } from "../../../../env";
import { base64UrlDecode, base64UrlEncode } from "../shared/test-visit";

export const OFFER_TICKET_TTL_SECONDS = 7200;

export type OfferTicketClaims = {
  o: string;
  q: string;
  v: string;
  pl: string[];
  t: boolean;
  f?: boolean;
  exp: number;
};

const utf8 = new TextEncoder();

function importTicketKey(env: Env, usage: "sign" | "verify"): Promise<CryptoKey> {
  const secret = readEnvSecret(env, "LEADGEN_CONFIG_SIGNING_KEY");
  if (secret === undefined) throw new Error("signing_key_missing");
  return crypto.subtle.importKey(
    "raw",
    utf8.encode(`dynfunnel-offer-ticket-v1:${secret}`),
    { name: "HMAC", hash: "SHA-256" },
    false,
    [usage],
  );
}

function readClaims(value: unknown, nowSec: number): OfferTicketClaims | null {
  if (value === null || typeof value !== "object") return null;
  const { o, q, v, pl, t, f, exp } = value as Record<string, unknown>;
  if (typeof o !== "string" || !o || typeof q !== "string" || !q || typeof v !== "string" || !v) return null;
  if (typeof t !== "boolean" || typeof exp !== "number" || !Number.isSafeInteger(exp)) return null;
  if (f !== undefined && typeof f !== "boolean") return null;
  if (!Number.isSafeInteger(nowSec) || exp <= nowSec || exp - nowSec > OFFER_TICKET_TTL_SECONDS) return null;
  if (!Array.isArray(pl)) return null;
  const listIds: string[] = [];
  for (const id of pl) {
    if (typeof id !== "string" || !id) return null;
    listIds.push(id);
  }
  return { o, q, v, pl: listIds, t, ...(f !== undefined && { f }), exp };
}

export async function mintOfferTicket(env: Env, claims: OfferTicketClaims, nowSec: number): Promise<string> {
  const checked = readClaims(claims, nowSec);
  if (checked === null) throw new Error("Invalid offer ticket claims");
  const payload = base64UrlEncode(utf8.encode(JSON.stringify(checked)));
  const key = await importTicketKey(env, "sign");
  const signature = await crypto.subtle.sign("HMAC", key, utf8.encode(payload));
  return `${payload}.${base64UrlEncode(new Uint8Array(signature))}`;
}

export async function verifyOfferTicket(env: Env, ticket: string, nowSec: number): Promise<OfferTicketClaims | null> {
  if (typeof ticket !== "string") return null;
  const [payload, signature, extra] = ticket.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  try {
    const key = await importTicketKey(env, "verify");
    const verified = await crypto.subtle.verify("HMAC", key, base64UrlDecode(signature), utf8.encode(payload));
    if (!verified) return null;
    const json = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(base64UrlDecode(payload));
    return readClaims(JSON.parse(json), nowSec);
  } catch {
    return null;
  }
}
