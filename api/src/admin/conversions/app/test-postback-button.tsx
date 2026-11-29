// FIXES #12: "Send test postback" sends the partner link from the CMS server,
// so the admin page's security rules no longer block it and the token never
// lands in the browser's history. Mount with the full test link (or null).
import { useState } from "preact/hooks";
import { ConversionsApiError, requestConversionsApi } from "./api-client";
import { testPostbackResultText } from "./test-postback-result";

export function TestPostbackButton(props: { url: string | null; method?: "GET" | "POST" }) {
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  async function send() {
    if (props.url === null) return;
    setWorking(true);
    setMessage("Sending the test postback…");
    try {
      const result = await requestConversionsApi<unknown>(
        `connections.test-postback:${Date.now()}`,
        "/api/admin/conversions/test-postback",
        { method: "POST", body: { url: props.url, method: props.method ?? "GET" } },
      );
      setMessage(testPostbackResultText(result));
    } catch (error) {
      setMessage(error instanceof ConversionsApiError ? error.message : "The test postback could not be sent. Try again.");
    } finally {
      setWorking(false);
    }
  }
  return <div class="ko-button-row">
    <button class="ko-button ko-button--primary" type="button" disabled={working || props.url === null} onClick={() => void send()}>
      {working ? "Sending…" : "Send test postback"}
    </button>
    <p role="status" aria-live="polite">{message}</p>
  </div>;
}
