import { readFileSync } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

// The mission data is external to the public checkout. Never ship the captures.
export const mission = process.env.LM ?? join(homedir(), "a2z-workspaces/looks-mission");
export function read(...path: string[]) {
  return readFileSync(join(mission, ...path), "utf8");
}
export function requireResult(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Error(message.replace(/\s+/g, " "));
}
