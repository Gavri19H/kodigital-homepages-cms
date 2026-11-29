import { managedEmailAddress } from "./managed-email-recipient";

export function ManagedEmailRecipientPanel(props: { publicId: string }) {
  const address = managedEmailAddress(props.publicId);
  return (
    <section class="ko-generated-endpoint" aria-labelledby="managed-email-recipient-heading">
      <h3 id="managed-email-recipient-heading">Partner email address</h3>
      {address === null ? <p>The email address appears after the draft is saved.</p> : <>
        <code>{address}</code>
        <p>Ask the partner to send the report to this address. Only the allowed senders and matching subjects below are accepted; every refused email is listed in run history with the reason.</p>
      </>}
    </section>
  );
}
