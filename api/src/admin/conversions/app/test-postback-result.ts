// FIXES #12: plain-English text for the server's answer to "Send test postback".
import { isRecord } from "./product-state";

export function testPostbackResultText(result: unknown): string {
  if (!isRecord(result) || typeof result.status !== "number") return "The test postback gave an unreadable answer.";
  const summary = typeof result.summary === "string" && result.summary.trim() !== "" ? ` It said: ${result.summary.trim()}` : "";
  return result.ok === true
    ? `Sent. The link accepted the test postback (answer ${result.status}).${summary}`
    : `Sent, but the link refused it (answer ${result.status}).${summary}`;
}
