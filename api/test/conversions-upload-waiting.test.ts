import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import {
  confirmQueueDown,
  confirmSucceeded,
  UPLOAD_WAITING_LABEL,
  uploadIsWaiting,
  uploadWaitingLabel,
  withoutResentWaiting,
} from "../src/admin/conversions/app/upload-waiting";
import { CONVERSIONS_CORE_ROOT, HAS_CONVERSIONS_CORE } from "./helpers/conversions-core-root";

// Uploads left waiting after a failed queue send (engine fixer G1, field
// waiting_to_be_sent) show as "Waiting to be sent — confirm again", with a
// Confirm again button.
describe("uploads left waiting to be sent", () => {
  it("is waiting only for a sent upload the engine marks waiting_to_be_sent: true", () => {
    expect(uploadIsWaiting({ state: "sent", waiting_to_be_sent: true })).toBe(true);
    expect(uploadIsWaiting({ state: "sent", waiting_to_be_sent: false })).toBe(false);
    expect(uploadIsWaiting({ state: "sent", waiting_to_be_sent: "true" })).toBe(false);
    expect(uploadIsWaiting({ state: "sent" })).toBe(false);
    expect(uploadIsWaiting({ state: "checked", waiting_to_be_sent: true })).toBe(false);
    expect(uploadIsWaiting(null)).toBe(false);
  });

  it("labels only a waiting upload; every other upload keeps its usual label", () => {
    expect(UPLOAD_WAITING_LABEL).toBe("Waiting to be sent — confirm again");
    expect(uploadWaitingLabel({ state: "sent", waiting_to_be_sent: true })).toBe(UPLOAD_WAITING_LABEL);
    expect(uploadWaitingLabel({ state: "sent", waiting_to_be_sent: false })).toBeNull();
    const source = readFileSync(new URL("../src/admin/conversions/app/uploads.tsx", import.meta.url), "utf8");
    expect(source).toContain("const waitingLabel = uploadWaitingLabel(item);");
  });

  it("offers Confirm again for a waiting upload, and the history uses the same status text", () => {
    const source = readFileSync(new URL("../src/admin/conversions/app/uploads.tsx", import.meta.url), "utf8");
    expect(source).toContain("const waiting = uploadIsWaiting(current);");
    expect(source).toContain("{waiting && props.canManage && <button");
    expect(source).toContain("<td>{uploadStatusText(withoutResentWaiting(item, resentIds))}</td>");
  });
});

// Core's test database needs node:sqlite's setAuthorizer (newer Node than the
// CMS runs on). Use CONVERSIONS_CORE_NODE, this Node, or an installed newer one.
function coreNode(): string | null {
  const supports = (node: string) => {
    try {
      execFileSync(node, ["-e", "process.exit(require('node:sqlite').DatabaseSync.prototype.setAuthorizer ? 0 : 1)"], { stdio: "ignore" });
      return true;
    } catch {
      return false;
    }
  };
  const candidates = [process.env.CONVERSIONS_CORE_NODE, process.execPath];
  try {
    const nvm = join(homedir(), ".nvm/versions/node");
    for (const version of readdirSync(nvm).sort().reverse()) candidates.push(join(nvm, version, "bin/node"));
  } catch {
    // no nvm installs
  }
  return candidates.find((node): node is string => typeof node === "string" && node !== "" && supports(node)) ?? null;
}
const CORE_NODE = HAS_CONVERSIONS_CORE ? coreNode() : null;

// Skipped without a Core checkout or a Node new enough for Core's test database.
// Cost of the skip: the screen is not checked against Core's real upload replies.
describe.skipIf(CORE_NODE === null)("Confirm again against Core's real upload replies", () => {
  type Reply = { status: number; body: { result?: Record<string, unknown>; error?: { code: string; reason: string } } };
  const replies = (): Record<"checked" | "firstSend" | "waiting" | "reconfirm" | "afterRuns", Reply> & { queued: number } =>
    JSON.parse(execFileSync(CORE_NODE as string, [
      "--no-warnings", new URL("./helpers/engine-upload-reconfirm.mjs", import.meta.url).pathname, CONVERSIONS_CORE_ROOT as string,
    ], { encoding: "utf8" }));

  it("treats Core's 202 re-confirm reply as success although it still says waiting, and a 503 queue_unavailable first send as saved and waiting", () => {
    const core = replies();
    // The first send hit a queue outage after the rows were saved.
    expect(core.firstSend.status).toBe(503);
    expect(core.firstSend.body.error?.reason).toBe("queue_unavailable");
    const checked = core.checked.body.result as Record<string, unknown>;
    const afterFirst = confirmQueueDown(checked, core.firstSend.status, core.firstSend.body.error?.reason ?? "");
    expect(afterFirst).toMatchObject({ state: "sent", waiting_to_be_sent: true });
    expect(uploadWaitingLabel(afterFirst)).toBe(UPLOAD_WAITING_LABEL);
    // Later the upload reads as waiting; Confirm again succeeds (202, the queue got it)...
    const waiting = core.waiting.body.result as Record<string, unknown>;
    expect(uploadIsWaiting(waiting)).toBe(true);
    expect(core.reconfirm.status).toBe(202);
    expect(core.queued).toBe(1);
    // ...but Core's reply is the upload as it was before the re-send: still waiting.
    const reply = core.reconfirm.body.result as Record<string, unknown>;
    expect(reply.waiting_to_be_sent).toBe(true);
    const { view, resent } = confirmSucceeded(waiting, reply);
    expect(resent).toBe(true);
    expect(uploadIsWaiting(view)).toBe(false);
    // A reloaded history row keeps Core's stale flag until a worker moves the run; the screen hides it.
    expect(uploadIsWaiting(withoutResentWaiting(reply, new Set([String(reply.upload_id)])))).toBe(false);
    expect(uploadIsWaiting(withoutResentWaiting(reply, new Set()))).toBe(true);
    // Once the run moved on, Core itself stops saying waiting.
    expect(core.afterRuns.body.result?.waiting_to_be_sent).toBe(false);
    // A first send of a checked upload is not a re-send.
    expect(confirmSucceeded(checked, { ...checked, state: "sent" }).resent).toBe(false);
    expect(confirmQueueDown(checked, 503, "other")).toBeNull();
  });
});
