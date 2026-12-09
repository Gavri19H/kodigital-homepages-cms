import { readEnvSecret, type Env } from "../../../../env";
import { base64UrlDecode, base64UrlEncode, type TestTokenClaims } from "./test-visit";

const MAX_TEST_VISIT_SECONDS = 7 * 24 * 60 * 60;
const utf8 = new TextEncoder();

export async function testVisitSecret(env: Env): Promise<string | null> {
  const secret = readEnvSecret(env, "LEADGEN_CONFIG_SIGNING_KEY");
  if (secret === undefined) return null;
  const key = await crypto.subtle.importKey("raw", utf8.encode(secret), "HKDF", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({
    name: "HKDF",
    hash: "SHA-256",
    salt: utf8.encode("dynfunnel.test_visit.salt.v1"),
    info: utf8.encode("dynfunnel.test_visit.hmac.v1"),
  }, key, 256);
  return base64UrlEncode(new Uint8Array(bits));
}

function importTestKey(secret: string, usage: "sign" | "verify"): Promise<CryptoKey> {
  return crypto.subtle.importKey("raw", utf8.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, [usage]);
}

type MintOptions = { test?: boolean; forceOffer?: string; fresh?: boolean };
type TestTokenPayload = Omit<TestTokenClaims, "test" | "fresh"> & { test?: boolean; fresh?: boolean };

export function mintTestToken(secret: string, quoteId: number, opts: MintOptions, nowSec: number): Promise<string>;
export function mintTestToken(secret: string, claims: TestTokenPayload): Promise<string>;
export async function mintTestToken(
  secret: string,
  ...input: [TestTokenPayload] | [number, MintOptions, number]
): Promise<string> {
  const { q, exp, test = true, force_offer, fresh } = input.length === 1
    ? input[0]
    : {
        q: input[0], exp: input[2] + MAX_TEST_VISIT_SECONDS,
        test: input[1].test, force_offer: input[1].forceOffer, fresh: input[1].fresh,
      };
  const payload = base64UrlEncode(utf8.encode(JSON.stringify({ q, exp, test, force_offer, ...(fresh === true && { fresh }) })));
  const key = await importTestKey(secret, "sign");
  const signature = await crypto.subtle.sign("HMAC", key, utf8.encode(payload));
  return `${payload}.${base64UrlEncode(new Uint8Array(signature))}`;
}

function validClaims(value: unknown, nowSec: number): value is TestTokenPayload {
  if (value === null || typeof value !== "object") return false;
  const { q, exp, test, force_offer, fresh } = value as Record<string, unknown>;
  return typeof q === "number" && Number.isSafeInteger(q) && q > 0
    && typeof exp === "number" && Number.isSafeInteger(exp)
    && exp > nowSec && exp - nowSec <= MAX_TEST_VISIT_SECONDS
    && (test === undefined || typeof test === "boolean")
    && (fresh === undefined || typeof fresh === "boolean")
    && (force_offer === undefined || typeof force_offer === "string");
}

export async function verifyTestToken(secret: string, token: string, nowSec: number): Promise<TestTokenClaims | null> {
  const [payload, signature, extra] = token.split(".");
  if (!payload || !signature || extra !== undefined) return null;
  try {
    const key = await importTestKey(secret, "verify");
    // WebCrypto performs the constant-time MAC comparison on the signed text.
    const verified = await crypto.subtle.verify("HMAC", key, base64UrlDecode(signature), utf8.encode(payload));
    if (!verified) return null;
    const json = new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(base64UrlDecode(payload));
    const claims: unknown = JSON.parse(json);
    if (!validClaims(claims, nowSec)) return null;
    const { fresh, ...rest } = claims;
    // Signed links minted before the test flag existed always marked a test visit.
    return { ...rest, test: claims.test ?? true, ...(fresh && { fresh: true }) };
  } catch {
    return null;
  }
}
