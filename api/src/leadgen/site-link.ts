// Draft makes an off row for every site: one that was never on (both dates alike, see deleteActivationHandler) and
// holds no address or settings is not history, and changes nothing an operator sees. Every reader that asks more than
// "is there a row" uses this one condition, on leadgen_site_quotes as `sq`.
export const SITE_LINK_IS_HISTORY = `(sq.enabled = 1 OR sq.updated_at > sq.created_at
  OR sq.slug IS NOT NULL OR sq.settings_overrides_json IS NOT NULL)`;
