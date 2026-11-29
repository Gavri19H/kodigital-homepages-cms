import { useEffect, useState } from "preact/hooks";
import { requestConversionsApi } from "./api-client";
import {
  completeProviderSignIn,
  isProviderSignInReturn,
  PROVIDER_SIGN_IN_RETURN_PATH,
} from "./connection-provider-sign-in";

/**
 * Mount on the Connections list screen. When the provider sends the browser
 * back with ?code=&state=, it finishes the sign-in, removes the code from the
 * address bar and, once connected, calls onConnected (open the Connection).
 */
export function ProviderSignInReturn(props: { onConnected: (connectionId: string) => void }) {
  const [message, setMessage] = useState("");
  useEffect(() => {
    const search = window.location.search;
    if (!isProviderSignInReturn(search)) return;
    window.history.replaceState(null, "", PROVIDER_SIGN_IN_RETURN_PATH);
    setMessage("Finishing the provider sign-in…");
    void completeProviderSignIn(search, {
      request: (action, path, options) => requestConversionsApi<unknown>(action, path, options),
      storage: window.sessionStorage,
      origin: window.location.origin,
    }).then((outcome) => {
      if (outcome.kind === "connected") {
        setMessage("Connected. The sign-in is saved as this Connection's credential.");
        props.onConnected(outcome.connectionId);
      } else if (outcome.kind === "failed") {
        setMessage(outcome.message);
      }
    });
  }, []);
  if (message === "") return null;
  return <p role="status" aria-live="polite">{message}</p>;
}
