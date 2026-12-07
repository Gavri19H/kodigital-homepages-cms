function rotateLeft(word: number, bits: number): number {
  return (word << bits) | (word >>> (32 - bits));
}

// A resolver must return the answer during the same rule evaluation. Compute
// the SHA-1 prefix synchronously in both the Worker and the visitor pack.
function sha1Prefix(id: string): string {
  const bytes = new TextEncoder().encode(id);
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const blocks = new DataView(padded.buffer);
  blocks.setUint32(padded.length - 8, Math.floor(bytes.length / 0x20000000));
  blocks.setUint32(padded.length - 4, bytes.length * 8);

  const hash: [number, number, number, number, number] = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const words = new Uint32Array(80);
  for (let block = 0; block < padded.length; block += 64) {
    let [a, b, c, d, e] = hash;
    for (let i = 0; i < 80; i++) {
      words[i] = i < 16 ? blocks.getUint32(block + 4 * i)
        : rotateLeft(words[i - 3]! ^ words[i - 8]! ^ words[i - 14]! ^ words[i - 16]!, 1);
      let mix: number;
      if (i < 20) mix = ((b & c) | (~b & d)) + 0x5a827999;
      else if (i < 40) mix = (b ^ c ^ d) + 0x6ed9eba1;
      else if (i < 60) mix = ((b & c) | (b & d) | (c & d)) + 0x8f1bbcdc;
      else mix = (b ^ c ^ d) + 0xca62c1d6;
      const next = (rotateLeft(a, 5) + mix + e + words[i]!) | 0;
      e = d;
      d = c;
      c = rotateLeft(b, 30);
      b = a;
      a = next;
    }
    hash[0] = (hash[0] + a) | 0;
    hash[1] = (hash[1] + b) | 0;
    hash[2] = (hash[2] + c) | 0;
    hash[3] = (hash[3] + d) | 0;
    hash[4] = (hash[4] + e) | 0;
  }
  return (hash[0] >>> 8).toString(16).padStart(6, "0");
}

type QuestionIdentity = { question_key?: string; question_id?: string };

// The first name is offered for new picks. The id remains valid for the
// lifetime of the question, including picks made before it had a label.
export function answerRefNames({ question_key, question_id }: QuestionIdentity): string[] {
  const names = typeof question_key === "string" && question_key.trim() ? [question_key] : [];
  if (typeof question_id === "string" && question_id.trim()) {
    const safe = question_id.replace(/[^A-Za-z0-9_-]/gu, "_");
    const id = "q_" + safe + (safe === question_id ? "" : "_" + sha1Prefix(question_id));
    if (id !== question_key) names.push(id);
  }
  return names;
}

export function answerVariableKey(component: QuestionIdentity): string | undefined {
  return answerRefNames(component)[0];
}
