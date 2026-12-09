export type TestTokenClaims = {
  q: number;
  exp: number;
  test: boolean;
  force_offer?: string;
  fresh?: true;
};

export function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(encoded: string): Uint8Array<ArrayBuffer> {
  const binary = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  // atob accepts padding, whitespace, and nonzero trailing pad bits. A token
  // segment has exactly one unpadded base64url spelling for its bytes.
  if (base64UrlEncode(bytes) !== encoded) throw new Error("Invalid base64url encoding");
  return bytes;
}
