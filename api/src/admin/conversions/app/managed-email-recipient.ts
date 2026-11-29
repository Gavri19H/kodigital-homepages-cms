// The address a partner emails reports to for one managed email Connection:
// reports+<public id>@<intake domain>. Email ingress reads the public id after
// the plus sign (Cloudflare Email Routing: one literal rule plus subaddressing).
export const MANAGED_EMAIL_INTAKE_DOMAIN = "in.kodigital.app";
export const MANAGED_EMAIL_LOCAL_PART = "reports";

const PUBLIC_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/u;

export function managedEmailAddress(publicId: string, domain: string = MANAGED_EMAIL_INTAKE_DOMAIN): string | null {
  const id = publicId.trim().toLowerCase();
  return PUBLIC_ID.test(id) ? `${MANAGED_EMAIL_LOCAL_PART}+${id}@${domain.toLowerCase()}` : null;
}
